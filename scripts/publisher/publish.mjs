import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdir,open,unlink,access} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {articleFile,articleMarkdown,noteJSON} from './content.mjs';
import {normalizeRequest,prepareArticleChange} from './articles.mjs';
import {communityConfig} from '../../community.config.mjs';
export const ROOT=fileURLToPath(new URL('../../',import.meta.url));
export const STATE=join(ROOT,'.publisher');
const REMOTE=/^(?:https:\/\/github\.com\/Trouble-dealer\/Trouble-dealer\.github\.io(?:\.git)?\/?|git@github\.com:Trouble-dealer\/Trouble-dealer\.github\.io(?:\.git)?)$/i;
const site='https://jy.xn--wut303ivvd.space';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const postURL=id=>site+'/posts/'+id.split('/').map(encodeURIComponent).join('/')+'/';
export function run(file,args,{cwd=ROOT,timeout=180000,log=()=>{}}={}){
  return new Promise((resolve,reject)=>{
    const child=spawn(file,args,{cwd,windowsHide:true,shell:false,env:{...process.env,ASTRO_TELEMETRY_DISABLED:'1',GIT_TERMINAL_PROMPT:'0'}});
    let output='',settled=false;
    const timer=setTimeout(()=>{if(process.platform==='win32'&&child.pid)spawn('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});else child.kill();finish(new Error('操作超时；草稿已保留，可稍后重试。'));},timeout);
    function finish(error){if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(output.trim());}
    for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{const text=chunk.toString();output=(output+text).slice(-30000);log(text);});
    child.on('error',error=>finish(new Error(`无法运行 ${file}：${error.message}`)));
    child.on('close',code=>finish(code===0?null:new Error(output.trim()||`命令退出码 ${code}`)));
  });
}
async function readPending(storage){
  try{return JSON.parse(await readFile(join(storage,'pending.json'),'utf8'));}
  catch(error){if(error.code==='ENOENT')return null;throw new Error('待上传记录无法读取，请先备份 .publisher/pending.json 并检查记录。');}
}
async function npmCLI(){
  for(const candidate of [process.env.npm_execpath,join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js')].filter(Boolean)){
    try{await access(candidate);return candidate;}catch{}
  }
  throw new Error('请双击“快速发布.cmd”启动；没有找到 npm，请安装 Node.js 24。');
}
export async function verifyPublication(pending,{fetcher=fetch}={}){
  const get=url=>fetcher(url+(url.includes('?')?'&':'?')+'published='+pending.sha,{signal:AbortSignal.timeout(12000),headers:{'Cache-Control':'no-cache'},cache:'no-store'});
  if(!/^[a-f0-9]{40}$/.test(pending.sha)||!pending.url.startsWith(site+'/'))throw new Error('待上传记录无效。');
  const response=await get(pending.url);
  if(!response.ok||!(await response.text()).includes(`<meta name="blog-revision" content="${pending.sha}">`))return false;
  if(pending.kind!=='article')return true;
  if(pending.action==='delete'){
    // Also check the public index and old URL; a new archive revision alone cannot prove deletion.
    if(!pending.postId||pending.postUrl!==postURL(pending.postId))return false;
    const index=await get(site+'/search-index.json');if(!index.ok)return false;
    const entries=await index.json();
    if(!Array.isArray(entries)||entries.some(entry=>decodeURIComponent(new URL(entry.url,site).pathname)===decodeURIComponent(new URL(pending.postUrl).pathname)))return false;
    return (await get(pending.postUrl)).status===404;
  }
  const sync=await fetcher(communityConfig.url+'/functions/v1/sync-blog-posts',{method:'POST',headers:{apikey:communityConfig.publishableKey,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(20000)});
  if(!sync.ok)return false;
  const result=await sync.json();
  const id=pending.postId||decodeURIComponent(new URL(pending.url).pathname).split('/').filter(Boolean).at(-1);
  return Array.isArray(result.registered)&&result.registered.includes(id);
}
export async function publish(input,job,{retry=false,root=ROOT,storage=join(root,'.publisher'),runner=run,gitRunner=run,fetcher=fetch,wait=sleep,verifyAttempts=20,build}={}){
  const git=(args,options={})=>gitRunner('git',['-c','core.quotepath=false','--literal-pathspecs',...args],{...options,cwd:root});
  await mkdir(storage,{recursive:true});
  let lock;
  try{lock=await open(join(storage,'publish.lock'),'wx');}catch{
    let stale=false;
    try{const previous=JSON.parse(await readFile(join(storage,'publish.lock'),'utf8'));if(Number.isSafeInteger(previous.pid)&&previous.pid>0){try{process.kill(previous.pid,0);}catch(error){if(error.code==='ESRCH')stale=true;}}}catch{}
    if(!stale)throw new Error('另一个发布正在运行，请等待完成后重试。');
    await unlink(join(storage,'publish.lock'));lock=await open(join(storage,'publish.lock'),'wx');
  }
  await lock.writeFile(JSON.stringify({pid:process.pid,startedAt:new Date().toISOString()}));
  try{
    job.phase='检查仓库';
    if(await git(['branch','--show-current'])!=='main')throw new Error('当前不是 main 分支，请先切回 main 后使用发布工具。');
    if(!REMOTE.test(await git(['remote','get-url','origin'])))throw new Error('origin 不是你的博客仓库，已停止上传。');
    let pending=await readPending(storage);
    if(pending&&!retry)throw new Error('有一份已提交、尚未上传的内容。请先点“重试上次上传”，防止重复发布。');
    if(retry){
      if(!pending)throw new Error('没有待重试的上传。');
      if(await git(['rev-parse','HEAD'])!==pending.sha)throw new Error('待重试提交后仓库又有变动。为避免上传其他改动，请先手动检查仓库。');
    }else{
      const content=normalizeRequest(input);
      if(await git(['diff','--cached','--name-only']))throw new Error('Git 暂存区有其他改动，请先处理暂存区。工具不会把它们一起上传。');
      if(await git(['rev-list','--count','origin/main..HEAD'])!=='0')throw new Error('有其他尚未上传的 Git 提交，请先处理后再发布新内容。');
      await git(['config','user.name']);await git(['config','user.email']);
      if(await git(['status','--porcelain','--','src/content/posts','supabase/seed-posts.sql']))throw new Error('文章目录或评论索引已有未提交修改，请先处理，避免与这次发布混在一起。');
      let change;
      if(content.kind==='article'&&content.action!=='create')change=await prepareArticleChange(root,content);
      else{
        const file=content.kind==='note'?'src/data/daily-note.json':articleFile(content);
        if(content.kind==='note'&&await git(['status','--porcelain','--',file]))throw new Error('便利贴文件已有本地改动，请先处理，避免覆盖。');
        change={file,before:content.kind==='note'?await readFile(join(root,file)):null,after:Buffer.from(content.kind==='note'?noteJSON(content):articleMarkdown(content)),title:content.kind==='note'?'便利贴':content.title,action:'create',postId:content.kind==='article'?file.split('/').at(-1).replace(/\.md$/,''):null};
      }
      const {file,before,after,action}=change,paths=[file,'supabase/seed-posts.sql'];
      const seed=await readFile(join(root,'supabase/seed-posts.sql'));
      let wrote=false,stagedOwn=false,committed=false;
      try{
        if(content.kind==='article'&&action!=='create'){
          const folder=join(storage,'history');await mkdir(folder,{recursive:true});
          await writeFile(join(folder,Date.now()+'-'+randomBytes(6).toString('hex')+'.json'),JSON.stringify({articleId:change.articleId,action,title:change.title,before:before.toString('utf8'),at:new Date().toISOString()}),{flag:'wx'});
          if(!(await readFile(join(root,file))).equals(before))throw new Error('文章刚刚发生了变化，请重新打开后操作。');
        }
        await mkdir(dirname(join(root,file)),{recursive:true});
        await writeFile(join(root,file),after,before?{}:{flag:'wx'});wrote=true;
        job.phase='检查与排版';
        if(build)await build({root,job});
        else await runner(process.execPath,[await npmCLI(),'run','build'],{cwd:root,log:text=>job.log(text),timeout:300000});
        if(!(await readFile(join(root,file))).equals(after))throw new Error('检查期间文章又被其他程序修改，已停止上传。');
        if(content.kind==='article')job.log(action==='delete'?'文章已移入回收站；公开列表、搜索、RSS 和站点地图会随部署更新。\n':'文章采用原有站内模板排版；原网址与评论归属保持一致。\n');
        await git(['add','--',...paths]);stagedOwn=true;
        const staged=(await git(['diff','--cached','--name-only','-z'])).split('\0').filter(Boolean);
        if(!staged.length)throw new Error('内容没有变化，无需再次上传。');
        if(staged.some(path=>!paths.includes(path)))throw new Error('检测到无关暂存文件，已停止提交。');
        const verbs={create:'Publish article',update:'Update article',delete:'Move article to recycle bin',restore:'Restore article'};
        const message=content.kind==='note'?`Update daily note ${content.date}`:`${verbs[action]}: ${change.title}`;
        job.phase='保存 Git 提交';
        await git(['commit','-m',message,'--',...staged],{log:text=>job.log(text)});committed=true;
        const sha=await git(['rev-parse','HEAD']),articleURL=change.postId?postURL(change.postId):null;
        pending={sha,kind:content.kind,action,title:change.title,articleId:change.articleId||null,postId:change.postId,postUrl:articleURL,url:action==='delete'?site+'/archive/':articleURL||site+'/',at:Date.now()};
        await writeFile(join(storage,'pending.json'),JSON.stringify(pending));
      }catch(error){
        if(!committed&&wrote){
          if(stagedOwn)await git(['restore','--staged','--',...paths]).catch(()=>{});
          const current=await readFile(join(root,file)).catch(()=>null);
          if(current?.equals(after)){if(before)await writeFile(join(root,file),before);else await unlink(join(root,file));}
          else job.log('文章被其他程序改动，已保留这些改动；原文另有本机历史备份。\n');
          await writeFile(join(root,'supabase/seed-posts.sql'),seed);
          job.log('检查未通过，本次修改已撤回；编辑草稿与历史备份保留在本机。\n');
        }
        throw error;
      }
    }
    job.url=pending.url;job.phase='上传到 GitHub';
    let pushed=false;
    for(let attempt=0;attempt<3;attempt++){
      try{await git(['-c','http.version=HTTP/1.1','-c','credential.interactive=never','push','origin','main'],{timeout:55000,log:text=>job.log(text)});pushed=true;break;}
      catch(error){job.log(`第 ${attempt+1} 次上传未完成。\n${error.message}\n`);if(attempt<2)await wait(2500);}
    }
    if(!pushed)throw new Error('内容已保存并提交，但上传失败。检查网络或 GitHub 登录后，点“重试上次上传”即可，不需要重写。');
    await unlink(join(storage,'pending.json'));
    job.sha=pending.sha;job.phase='等待网站部署';
    job.actions='https://github.com/Trouble-dealer/Trouble-dealer.github.io/actions';
    for(let attempt=0;attempt<verifyAttempts;attempt++){
      await wait(8000);
      try{
        if(!await verifyPublication(pending,{fetcher}))continue;
        job.phase=pending.action==='delete'?'已删除，可在回收站恢复':pending.action==='update'?'修改已上线':pending.action==='restore'?'文章已恢复上线':'已发布';
        job.state='success';return;
      }catch{ /* Uploaded content is retained through a temporary network failure. */ }
    }
    job.state='uploaded';job.phase='已上传，部署状态暂未确认';job.log('GitHub 已收到本次操作。可打开部署记录查看进度，稍后刷新网站。\n');
  }finally{await lock.close();await unlink(join(storage,'publish.lock')).catch(()=>{});}
}
export async function pendingStatus(storage=STATE){return readPending(storage);}
