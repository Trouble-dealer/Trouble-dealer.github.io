import {readFile,readdir,realpath,lstat} from 'node:fs/promises';
import {resolve,relative,isAbsolute,sep,join,posix} from 'node:path';
import {createHash} from 'node:crypto';
import {parseDocument,isMap} from 'yaml';
import {slug} from 'github-slugger';
import {beijingDate,normalizeContent} from './content.mjs';

export const revisionOf=raw=>createHash('sha256').update(raw).digest('hex');
const within=(base,path)=>path===base||(!isAbsolute(relative(base,path))&&!relative(base,path).split(sep).includes('..'));
export function validateArticleId(id){
  if(typeof id!=='string'||!id.endsWith('.md')||id.length>500||/[\\\0\r\n:]/.test(id)||id.startsWith('/')||id.split('/').some(p=>!p||p==='.'||p==='..'))throw new Error('文章编号无效，请从文章管理列表重新打开。');
  return id;
}
export function normalizeRequest(input,now=new Date()){
  const action=input?.action||'create';
  if(action==='create')return {...normalizeContent(input,now),action};
  if(input?.kind!=='article'||!['update','delete','restore'].includes(action))throw new Error('文章操作无效。');
  const articleId=validateArticleId(input.articleId);
  if(!/^[a-f0-9]{64}$/.test(input.revision||''))throw new Error('文章版本缺失，请重新打开文章后操作。');
  return {...(action==='update'?normalizeContent(input,now):{kind:'article'}),action,articleId,revision:input.revision};
}
function dateInput(value){
  const text=String(value||'');
  if(/^\d{4}-\d{2}-\d{2}$/.test(text))return text;
  const time=new Date(text);if(Number.isNaN(time.valueOf()))throw new Error('文章日期无法读取。');
  return beijingDate(time);
}
export function parseArticle(raw,id){
  const text=raw.toString('utf8');
  const match=text.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/);
  if(!match)throw new Error('文章缺少有效的头部信息：'+id);
  const doc=parseDocument(match[1]);
  if(doc.errors.length||!isMap(doc.contents))throw new Error('文章头部信息无法解析：'+id);
  const data=doc.toJS({maxAliasCount:50});
  if(typeof data.title!=='string'||!data.title.trim())throw new Error('文章缺少标题：'+id);
  const postId=data.slug||id.replace(/\.md$/,'').split('/').map(part=>slug(part)).join('/').replace(/\/index$/,'');
  if(typeof postId!=='string'||postId.split('/').some(p=>!p||p==='.'||p==='..')||/[\\?#\0\r\n]/.test(postId))throw new Error('文章网址无效：'+id);
  return {doc,data,raw:Buffer.from(raw),id,postId,revision:revisionOf(raw),title:data.title,
    body:match[2].replace(/^\r?\n/,''),date:dateInput(data.published),updated:data.updated?dateInput(data.updated):null,
    category:data.category||'随笔',tags:Array.isArray(data.tags)?data.tags:[],description:data.description||'',color:data.color||'sage',
    status:data.draft===true?(data.publisherDeletedAt?'trash':'draft'):'published',deletedAt:data.publisherDeletedAt||null,
    newline:text.includes('\r\n')?'\r\n':'\n',bom:text.startsWith('\uFEFF')?'\uFEFF':''};
}
async function articlePath(root,id){
  validateArticleId(id);
  const base=resolve(root,'src/content/posts'),path=resolve(base,...id.split('/'));
  if(!within(base,path))throw new Error('文章路径无效。');
  if(!within(await realpath(root),await realpath(base)))throw new Error('文章目录超出项目范围。');
  // Reject symbolic links and directory junctions, including a linked posts directory.
  let cursor=base;
  if((await lstat(cursor)).isSymbolicLink())throw new Error('文章目录不能是符号链接。');
  for(const part of id.split('/')){cursor=join(cursor,part);if((await lstat(cursor)).isSymbolicLink())throw new Error('不能操作链接到其他位置的文章。');}
  if(!within(await realpath(base),await realpath(path)))throw new Error('文章超出项目目录。');
  if(!(await lstat(path)).isFile()||(await lstat(path)).size>2_000_000)throw new Error('文章文件无效或过大。');
  return path;
}
export async function readArticle(root,id){
  const path=await articlePath(root,id);
  return parseArticle(await readFile(path),id);
}
export function articleView(article,{body=false}={}){
  const {id,postId,revision,title,date,updated,category,tags,description,color,status,deletedAt}=article;
  return {id,postId,revision,title,date,updated,category,tags,description,color,status,deletedAt,...(body?{body:article.body}:{} )};
}
export async function listArticles(root){
  const base=resolve(root,'src/content/posts'),articles=[],errors=[];
  if(!within(await realpath(root),await realpath(base)))throw new Error('文章目录超出项目范围。');
  async function walk(folder,prefix=''){
    for(const entry of await readdir(folder,{withFileTypes:true})){
      if(entry.isSymbolicLink())continue;
      const id=prefix+entry.name;
      if(entry.isDirectory())await walk(join(folder,entry.name),id+'/');
      else if(entry.isFile()&&entry.name.endsWith('.md')){
        try{const article=await readArticle(root,id);if(article.status!=='draft')articles.push(articleView(article));}
        catch(error){errors.push({id,error:error.message});}
      }
    }
  }
  if((await lstat(base)).isSymbolicLink())throw new Error('文章目录不能是符号链接。');
  await walk(base);articles.sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
  return {articles,errors};
}
const editable=article=>({title:article.title,body:article.body.trim().replaceAll('\r\n','\n'),date:article.date,category:article.category,tags:article.tags,description:article.description,color:article.color});
export async function prepareArticleChange(root,input,now=new Date()){
  const content=normalizeRequest(input,now),article=await readArticle(root,content.articleId);
  if(article.revision!==content.revision)throw new Error('文章已被其他窗口或程序修改，请重新打开最新版本，避免覆盖。你的编辑草稿仍在本机。');
  if(content.action==='restore'&&article.status!=='trash')throw new Error('这篇文章不在回收站中，请刷新列表。');
  if(content.action!=='restore'&&article.status!=='published')throw new Error('这篇文章已下架或未发布，请先恢复，再修改。');
  const {doc}=article;
  if(content.action==='update'){
    if(JSON.stringify(editable(article))===JSON.stringify(editable(content)))throw new Error('文章内容没有变化，无需再次上传。');
    for(const key of ['title','description','category','tags','color'])doc.set(key,content[key]);
    if(article.date!==content.date)doc.set('published',content.date);
    doc.set('updated',now.toISOString());
  }else if(content.action==='delete'){
    doc.set('draft',true);doc.set('publisherDeletedAt',now.toISOString());
  }else{
    doc.set('draft',false);doc.delete('publisherDeletedAt');
  }
  const body=content.action==='update'?content.body+'\n':article.body;
  const after=article.bom+'---\n'+doc.toString({lineWidth:0})+'---\n\n'+body.replaceAll('\r\n','\n');
  return {file:posix.join('src/content/posts',article.id),before:article.raw,
    after:Buffer.from(after.replaceAll('\n',article.newline)),postId:article.postId,articleId:article.id,
    title:content.action==='update'?content.title:article.title,action:content.action};
}
