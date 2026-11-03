import {readFile,writeFile} from 'node:fs/promises';
import {siteConfig} from '../site.config.mjs';
import {collectFeeds} from './friend-feeds.mjs';
let previous={};try{previous=JSON.parse(await readFile('src/data/friend-feed.json','utf8'));}catch{}
const result=await collectFeeds(siteConfig.friends,previous);
await writeFile('src/data/friend-feed.json',JSON.stringify(result,null,2)+'\n');
console.log(result.sources.map(s=>s.name+': '+s.status+' / '+s.items.length+' articles').join('\n'));
