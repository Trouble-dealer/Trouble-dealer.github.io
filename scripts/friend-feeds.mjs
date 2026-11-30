import Parser from 'rss-parser';
const parser=new Parser();
const text=(v,n)=>String(v||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
export function normalizeItems(items,friend){
  // A friend can move their feed to a new domain before moving their homepage.
  const seen=new Set(),hosts=new Set([friend.url,friend.rss].filter(Boolean).map(value=>new URL(value).hostname.toLowerCase().replace(/^www\./,'')));
  return items.flatMap(item=>{
    if(typeof item.link!=='string'||!item.link.trim())return [];
    let link;try{link=new URL(item.link,friend.rss||friend.url);if(link.protocol!=='https:'||link.username||link.password||!hosts.has(link.hostname.toLowerCase().replace(/^www\./,'')))return [];}catch{return [];}
    link.hash='';const title=text(item.title,200);if(!title||seen.has(link.href))return [];seen.add(link.href);
    const date=Date.parse(item.isoDate||item.pubDate||item.date||'');
    return [{title,link:link.href,date:Number.isFinite(date)?new Date(date).toISOString():null,summary:text(item.contentSnippet||item.summary||item.content||'',180)}];
  }).sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0)).slice(0,12);
}
export async function parseFeed(xml,friend){
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw new Error('Unsupported XML declaration');
  const feed=await parser.parseString(xml);return normalizeItems(feed.items||[],friend);
}
export async function collectFeeds(friends,previous={},fetcher=fetch,now=new Date().toISOString()){
  const sources=await Promise.all(friends.filter(f=>f.kind==='friend'&&f.rss).map(async friend=>{
    const old=previous.sources?.find(s=>s.rss===friend.rss);
    const base={name:friend.name,url:friend.url,rss:friend.rss,checkedAt:now};
    try{
      const response=await fetcher(friend.rss,{signal:AbortSignal.timeout(18000),headers:{Accept:'application/rss+xml, application/atom+xml, application/xml, text/xml','User-Agent':'Elio-Juye-RSS/1.0'}});
      if(!response.ok)throw new Error('Feed HTTP '+response.status);
      let bytes=0;const chunks=[];for await(const chunk of response.body){bytes+=chunk.byteLength;if(bytes>2_000_000)throw new Error('Feed too large');chunks.push(chunk);}
      const items=await parseFeed(Buffer.concat(chunks).toString('utf8'),friend);
      return {...base,status:'ok',lastSuccess:now,items};
    }catch(error){
      console.warn(friend.name+': '+error.message);
      return {...base,status:old?.lastSuccess?'stale':'unavailable',lastSuccess:old?.lastSuccess||null,items:normalizeItems(old?.items||[],friend)};
    }
  }));
  return {version:1,checkedAt:now,sources};
}
