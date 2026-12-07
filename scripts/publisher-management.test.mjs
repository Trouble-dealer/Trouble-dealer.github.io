import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,readdir,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {normalizeRequest,readArticle,parseArticle,articleView,prepareArticleChange,listArticles} from './publisher/articles.mjs';
import {createPublisherServer} from './publisher/server.mjs';
import {publish,run,verifyPublication,pendingStatus} from './publisher/publish.mjs';
import {JSDOM} from 'jsdom';

const original=`---
# 自己写的备注
title: '原来的标题'
description: '原来的简介'
published: 2026-10-25T08:30:00+08:00
category: 技术笔记
tags: [旧标签]
color: sage
cover: /images/own-cover.jpg
pinned: true
slug: stable-url
custom:
  keep: true
---

## 原来的正文

这一段需要保留。
`;
const publicSite='https://jy.xn--wut303ivvd.space';
async function fixture({git=false}={}){
  const root=await mkdtemp(join(tmpdir(),'elio-publisher-'));
  await mkdir(join(root,'src/content/posts'),{recursive:true});await mkdir(join(root,'src/data'),{recursive:true});await mkdir(join(root,'supabase'),{recursive:true});
  await writeFile(join(root,'src/content/posts/original.md'),original);await writeFile(join(root,'src/content/posts/other.md'),original.replace('原来的标题','另一篇').replace('slug: stable-url','slug: other'));
  await writeFile(join(root,'src/data/daily-note.json'),JSON.stringify({text:'测试便利贴',date:'2026-12-08'}));await writeFile(join(root,'supabase/seed-posts.sql'),'original seed\n');
  await writeFile(join(root,'.gitignore'),'.publisher/\n');await writeFile(join(root,'unrelated.txt'),'keep\n');
  const g=args=>run('git',args,{cwd:root});
  if(git){await g(['init','-b','main']);for(const [key,value] of [['user.name','Writer Tests'],['user.email','writer-tests@local.invalid'],['commit.gpgsign','false'],['core.autocrlf','false'],['core.hooksPath','.no-hooks']])await g(['config',key,value]);await g(['add','.']);await g(['commit','-m','fixture']);await g(['remote','add','origin','https://github.com/Trouble-dealer/Trouble-dealer.github.io.git']);await g(['update-ref','refs/remotes/origin/main','HEAD']);}
  return {root,g,async close(){assert.ok(resolve(root).startsWith(resolve(tmpdir())+sep+'elio-publisher-'));await rm(root,{recursive:true,force:true});}};
}
const request=(article,action='update',extra={})=>({...articleView(article,{body:true}),kind:'article',action,articleId:article.id,title:'修改后的标题',body:'## 新正文\n\n修改后的文字。',tags:'新标签',...extra});
const job=()=>({state:'running',phase:'',logs:'',log(text){this.logs+=text;}});
async function buildFixture({root}){const {articles}=await listArticles(root);await writeFile(join(root,'supabase/seed-posts.sql'),JSON.stringify(articles.filter(a=>a.status==='published').map(a=>a.postId)));}
function transport(f){
  const state={pushes:0,fail:false};
  const gitRunner=async(file,args,options)=>{
    if(args.includes('push')){state.pushes++;if(state.fail)throw new Error('synthetic network failure');await f.g(['update-ref','refs/remotes/origin/main','HEAD']);return '';}
    return run(file,args,options);
  };
  const fetcher=async(url)=>{
    const sha=await f.g(['rev-parse','HEAD']),{articles}=await listArticles(f.root),live=articles.filter(a=>a.status==='published'),path=new URL(url).pathname;
    if(url.includes('/functions/v1/sync-blog-posts'))return Response.json({registered:live.map(a=>a.postId)});
    if(path==='/search-index.json')return Response.json(live.map(a=>({url:'/posts/'+a.postId+'/'})));
    if(path.startsWith('/posts/')&&!live.some(a=>path==='/posts/'+a.postId+'/'))return new Response('not found',{status:404});
    return new Response(`<meta name="blog-revision" content="${sha}">`);
  };
  return {state,gitRunner,fetcher,options:{root:f.root,gitRunner,fetcher,build:buildFixture,wait:async()=>{},verifyAttempts:1}};
}

test('读取文章并修改原文件，保留封面、置顶、额外信息、注释与原网址',async()=>{
  const f=await fixture();try{
    const article=await readArticle(f.root,'original.md');assert.equal(article.postId,'stable-url');assert.equal(article.date,'2026-10-25');
    const change=await prepareArticleChange(f.root,request(article),new Date('2026-12-08T08:00:00Z'));
    assert.equal(change.file,'src/content/posts/original.md');const result=parseArticle(change.after,'original.md');
    assert.equal(result.title,'修改后的标题');assert.equal(result.data.pinned,true);assert.equal(result.data.cover,'/images/own-cover.jpg');assert.deepEqual(result.data.custom,{keep:true});assert.equal(result.data.published,article.data.published);assert.equal(result.data.updated,'2026-12-08T08:00:00.000Z');assert.equal(result.postId,article.postId);assert.match(change.after.toString(),/# 自己写的备注/);assert.equal((await readFile(join(f.root,change.file),'utf8')),original);
    assert.equal(parseArticle(Buffer.from(original.replace('slug: stable-url\n','')),'Folder/My Post/index.md').postId,'folder/my-post');
    await assert.rejects(prepareArticleChange(f.root,request(article,'update',{...articleView(article,{body:true}),articleId:article.id,kind:'article',action:'update'})),/没有变化/);
  }finally{await f.close();}
});
test('删除进入回收站，恢复保留原文、日期和网址；普通源码草稿不冒充已发布文章',async()=>{
  const f=await fixture();try{
    const article=await readArticle(f.root,'original.md');const change=await prepareArticleChange(f.root,request(article,'delete'));
    await writeFile(join(f.root,change.file),change.after);let result=await readArticle(f.root,'original.md');assert.equal(result.status,'trash');assert.equal(result.body,article.body);
    const list=await listArticles(f.root);assert.equal(list.articles.filter(a=>a.status==='published').length,1);assert.equal(list.articles.filter(a=>a.status==='trash').length,1);
    const restored=await prepareArticleChange(f.root,request(result,'restore'));result=parseArticle(restored.after,'original.md');assert.equal(result.status,'published');assert.equal(result.postId,article.postId);assert.equal(result.body,article.body);assert.equal(result.data.publisherDeletedAt,undefined);assert.equal(result.data.pinned,true);
    await writeFile(join(f.root,'src/content/posts/draft.md'),original.replace('slug: stable-url','slug: draft\ndraft: true'));assert.equal((await listArticles(f.root)).articles.some(a=>a.id==='draft.md'),false);
  }finally{await f.close();}
});
test('拒绝旧版本、越界路径和链接目录，避免覆盖新内容或读取项目外文件',async()=>{
  const f=await fixture();try{
    const article=await readArticle(f.root,'original.md');await writeFile(join(f.root,'src/content/posts/original.md'),original+'外部编辑\n');await assert.rejects(prepareArticleChange(f.root,request(article)),/其他窗口或程序修改/);
    for(const id of ['../secret.md','/secret.md','a/../../secret.md','a\\secret.md','C:/secret.md'])assert.throws(()=>normalizeRequest({kind:'article',action:'delete',articleId:id,revision:article.revision}));
    await mkdir(join(f.root,'outside'));await writeFile(join(f.root,'outside/secret.md'),original);await symlink(join(f.root,'outside'),join(f.root,'src/content/posts/linked'),process.platform==='win32'?'junction':'dir');await assert.rejects(readArticle(f.root,'linked/secret.md'),/链接/);assert.equal((await listArticles(f.root)).articles.some(a=>a.id.includes('linked')),false);
  }finally{await f.close();}
});
test('文章管理接口需要本机令牌，编辑草稿保留文章编号和版本',async()=>{
  const f=await fixture();const calls=[];const server=createPublisherServer({root:f.root,publishContent:async(content,worker)=>{calls.push(content);worker.state='success';worker.phase='fixture';}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+server.address().port;
  try{
    const html=await(await fetch(url)).text(),token=html.match(/const token='([a-f0-9]+)'/)[1],headers={'X-Publisher-Token':token,'Content-Type':'application/json'};
    assert.equal((await fetch(url+'/api/articles')).status,403);assert.equal((await fetch(url+'/api/articles',{headers:{...headers,Origin:'https://other.test'}})).status,403);
    const list=await(await fetch(url+'/api/articles',{headers})).json();assert.equal(list.articles.length,2);assert.equal(list.articles[0].raw,undefined);
    const article=await(await fetch(url+'/api/article?id=original.md',{headers})).json();assert.ok(article.body.includes('原来的正文'));assert.equal(article.doc,undefined);
    const value=request(article);assert.equal((await fetch(url+'/api/drafts',{method:'POST',headers,body:JSON.stringify(value)})).status,200);
    const config=await(await fetch(url+'/api/config')).json();assert.equal(config.drafts[0].articleId,'original.md');assert.equal(config.drafts[0].action,'update');assert.equal(config.drafts[0].revision,article.revision);
    assert.equal((await fetch(url+'/api/publish',{method:'POST',headers,body:JSON.stringify(value)})).status,202);await new Promise(resolve=>setTimeout(resolve,10));assert.equal(calls[0].action,'update');assert.equal(calls[0].articleId,'original.md');
    assert.equal((await fetch(url+'/api/publish',{method:'POST',headers,body:JSON.stringify({...value,action:'delete',revision:''})})).status,400);
  }finally{await new Promise(resolve=>server.close(resolve));await f.close();}
});
test('修改或删除检查失败时恢复原文和评论索引，不留下待上传提交',async()=>{
  for(const action of ['update','delete']){
    const f=await fixture({git:true});try{
      const article=await readArticle(f.root,'original.md'),head=await f.g(['rev-parse','HEAD']),t=transport(f);
      await assert.rejects(publish(request(article,action),job(),{...t.options,build:async()=>{await writeFile(join(f.root,'supabase/seed-posts.sql'),'changed');throw new Error('synthetic build failure');}}),/synthetic build failure/);
      assert.equal(await readFile(join(f.root,'src/content/posts/original.md'),'utf8'),original);assert.equal(await readFile(join(f.root,'supabase/seed-posts.sql'),'utf8'),'original seed\n');assert.equal(await f.g(['rev-parse','HEAD']),head);assert.equal(await f.g(['status','--porcelain']),'');assert.equal(await pendingStatus(join(f.root,'.publisher')),null);assert.equal(t.state.pushes,0);
      const files=await readdir(join(f.root,'.publisher/history'));assert.equal(files.length,1);assert.equal(JSON.parse(await readFile(join(f.root,'.publisher/history',files[0]),'utf8')).before,original);
    }finally{await f.close();}
  }
});
test('修改仅提交目标文章与索引，真实 Git 提交保留原路径和无关本地代码',async()=>{
  const f=await fixture({git:true});try{
    const t=transport(f);await writeFile(join(f.root,'unrelated.txt'),'local work\n');const j=job();await publish(request(await readArticle(f.root,'original.md')),j,t.options);
    assert.equal(j.state,'success');assert.equal(j.url,publicSite+'/posts/stable-url/');assert.equal(t.state.pushes,1);
    const changed=(await f.g(['show','--format=','--name-only','HEAD'])).split('\n').filter(Boolean);assert.deepEqual(changed.sort(),['src/content/posts/original.md','supabase/seed-posts.sql']);assert.match(await f.g(['status','--porcelain']),/unrelated.txt/);assert.equal((await readArticle(f.root,'original.md')).title,'修改后的标题');
  }finally{await f.close();}
});
test('删除上传失败后重试同一个提交，随后可按原网址恢复；没有重复变更或发布',async()=>{
  const f=await fixture({git:true});try{
    const t=transport(f);t.state.fail=true;let builds=0;const options={...t.options,build:async v=>{builds++;await buildFixture(v);}};
    await assert.rejects(publish(request(await readArticle(f.root,'original.md'),'delete'),job(),options),/上传失败/);const pending=await pendingStatus(join(f.root,'.publisher'));assert.equal(pending.action,'delete');assert.equal(pending.postId,'stable-url');const head=await f.g(['rev-parse','HEAD']);assert.equal(builds,1);
    t.state.fail=false;const j=job();await publish(null,j,{...options,retry:true});assert.equal(j.state,'success');assert.match(j.phase,/已删除/);assert.equal(await f.g(['rev-parse','HEAD']),head);assert.equal(builds,1);assert.equal(await pendingStatus(join(f.root,'.publisher')),null);assert.equal((await readArticle(f.root,'original.md')).status,'trash');
    const restore=job();await publish(request(await readArticle(f.root,'original.md'),'restore'),restore,options);assert.equal(restore.state,'success');assert.equal(restore.url,publicSite+'/posts/stable-url/');assert.equal((await readArticle(f.root,'original.md')).status,'published');assert.equal(builds,2);
  }finally{await f.close();}
});
test('删除成功需要新版页面、索引移除和旧网址 404，不能只看到新版本号就报成功',async()=>{
  const pending={kind:'article',action:'delete',sha:'a'.repeat(40),url:publicSite+'/archive/',postId:'stable-url',postUrl:publicSite+'/posts/stable-url/'};
  let inIndex=true,oldStatus=200,oldRevision=false;
  const fetcher=async url=>new URL(url).pathname==='/search-index.json'?Response.json(inIndex?[{url:'/posts/stable-url/'}]:[]):new URL(url).pathname==='/posts/stable-url/'?new Response('',{status:oldStatus}):new Response(`<meta name="blog-revision" content="${oldRevision?'b'.repeat(40):pending.sha}">`);
  assert.equal(await verifyPublication(pending,{fetcher}),false);inIndex=false;assert.equal(await verifyPublication(pending,{fetcher}),false);oldStatus=404;oldRevision=true;assert.equal(await verifyPublication(pending,{fetcher}),false);oldRevision=false;assert.equal(await verifyPublication(pending,{fetcher}),true);
});
test('原有的新文章与便利贴发布仍可上传并验证，不会误走覆盖或删除流程',async()=>{
  const f=await fixture({git:true});try{
    const t=transport(f),j=job();await publish({kind:'article',title:'新文章',body:'这是新增的文章。',date:'2026-12-08',tags:''},j,t.options);assert.equal(j.state,'success');assert.match(j.url,/\/posts\/2026-12-08-[a-f0-9]{8}\/$/);
    const articles=(await listArticles(f.root)).articles;assert.equal(articles.length,3);assert.deepEqual(articles.find(a=>a.title==='新文章').tags,[]);
    const note=job();await publish({kind:'note',body:'第一行\n第二行',date:'2026-12-08'},note,t.options);assert.equal(note.state,'success');assert.equal(note.url,publicSite+'/');assert.equal(JSON.parse(await readFile(join(f.root,'src/data/daily-note.json'),'utf8')).text,'第一行\n第二行');assert.equal(await readFile(join(f.root,'src/content/posts/original.md'),'utf8'),original);
  }finally{await f.close();}
});
test('管理另一篇文章后不会覆盖当前编辑草稿；只有当前文章更新后才重新载入',async()=>{
  const f=await fixture(),server=createPublisherServer({root:f.root});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+server.address().port;let dom;
  try{
    const html=await(await fetch(url)).text();dom=new JSDOM(html,{url,runScripts:'outside-only'});const w=dom.window;
    w.fetch=(path,options)=>fetch(new URL(path,url),options);w.eval(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
    for(let i=0;i<50&&!w.document.querySelector('#date').value;i++)await new Promise(resolve=>setTimeout(resolve,10));
    await w.openArticle('original.md');w.document.querySelector('#body').value='尚未上传的编辑草稿';await w.afterJob({kind:'article',action:'delete',articleId:'other.md'});assert.equal(w.document.querySelector('#body').value,'尚未上传的编辑草稿');
    await writeFile(join(f.root,'src/content/posts/original.md'),original+'当前文章的新内容\n');await w.afterJob({kind:'article',action:'update',articleId:'original.md'});assert.ok(w.document.querySelector('#body').value.includes('当前文章的新内容'));
  }finally{dom?.window.close();await new Promise(resolve=>server.close(resolve));await f.close();}
});
