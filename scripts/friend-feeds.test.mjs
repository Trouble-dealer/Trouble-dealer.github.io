import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFeed,normalizeItems,collectFeeds} from './friend-feeds.mjs';
const friend={name:'Friend',url:'https://friend.test/',rss:'https://friend.test/rss.xml',kind:'friend'};
test('RSS 与 Atom 解析为有来源的文章，HTML 仅保留为短文本',async()=>{
 const rss=await parseFeed('<rss version="2.0"><channel><title>T</title><item><title>Title</title><link>https://friend.test/post</link><description><![CDATA[<b>Hello</b><img src="x">]]></description><pubDate>Sun, 01 Nov 2026 00:00:00 GMT</pubDate></item></channel></rss>',friend);
 assert.equal(rss[0].title,'Title');assert.equal(rss[0].summary,'Hello');
 const atom=await parseFeed('<feed xmlns="http://www.w3.org/2005/Atom"><title>T</title><entry><title>Atom</title><id>one</id><link href="https://friend.test/a"/><updated>2026-11-02T00:00:00Z</updated></entry></feed>',friend);assert.equal(atom[0].link,'https://friend.test/a');
});
test('文章去重、限制数量，并拒绝缺失链接、危险协议与外站链接',()=>{
 const list=normalizeItems([{title:'bad'},{title:'bad',link:'javascript:alert(1)'},{title:'offsite',link:'https://other.test/'},...Array.from({length:15},(_,i)=>({title:'Title '+i,link:'/p/'+i,content:'x'.repeat(400)})),{title:'duplicate',link:'/p/0#hash'}],friend);
 assert.equal(list.length,12);assert.equal(list[0].summary.length,180);assert.equal(new Set(list.map(x=>x.link)).size,12);
});
test('迁移后的订阅源可链接到原站或订阅源站，拒绝其他域名和嵌入凭据',()=>{
 const moved={...friend,rss:'https://new-friend.test/rss.xml'};
 const items=normalizeItems([{title:'Relative',link:'/new'},{title:'Original',link:'https://friend.test/old'},{title:'Unrelated',link:'https://unrelated.test/post'},{title:'Credentials',link:'https://user:pass@new-friend.test/post'}],moved);
 assert.deepEqual(items.map(item=>item.link),['https://new-friend.test/new','https://friend.test/old']);
});
test('源失败保留之前文章和真实成功时间，成功的空订阅源清空旧文章',async()=>{
 const previous={sources:[{...friend,lastSuccess:'2026-11-01T00:00:00Z',items:[{title:'Old',link:'https://friend.test/p',date:null,summary:'saved'}]}]};
 const stale=await collectFeeds([friend],previous,async()=>new Response('',{status:503}),'2026-11-03T00:00:00Z');
 assert.equal(stale.sources[0].status,'stale');assert.equal(stale.sources[0].items[0].summary,'saved');assert.equal(stale.sources[0].lastSuccess,previous.sources[0].lastSuccess);
 const empty=await collectFeeds([friend],previous,async()=>new Response('<rss version="2.0"><channel><title>T</title></channel></rss>'));
 assert.equal(empty.sources[0].status,'ok');assert.equal(empty.sources[0].items.length,0);
 await assert.rejects(parseFeed('<!DOCTYPE x><rss/>',friend),/declaration/);
});
