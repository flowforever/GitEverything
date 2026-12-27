// Actual WebDriver functional journey on isolated product-equivalent test build.
// Not a packaged release claim, not a renderer mock and never mutates a forge.
import assert from 'node:assert/strict';
import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {GL} from './e2e-native-forge-fixture.mjs';
export const watchUrl=id=>'https://'+GL+'/team/project/-/merge_requests/'+id;
const emptyText='No watched merge requests in this status. Use Add Watch to add a GitLab MR.';
export const WATCH_MARKERS=[
 'manual Watch preview and Cancel leaves exact persisted list empty',
 'explicit Watch adds exact open MR once',
 'merged Watch listed in Merged status only',
 'closed Watch refused and prior saved links unchanged',
 'Stop watching removes exact open link only'
];
export function readNativeWatches(root){
 assert.equal(realpathSync(root),root);
 assert.match(path.basename(root),/^ge-native-e2e\.[A-Za-z0-9]+$/);
 const rootStat=lstatSync(root);assert.ok(rootStat.isDirectory()&&rootStat.uid===process.getuid()&&(rootStat.mode&0o077)===0);
 const data=path.join(root,'data');assert.equal(realpathSync(data),data);
 const dir=path.join(data,'io.github.flowforever.giteverything.e2e'),file=path.join(dir,'settings.json');
 const statOrAbsent=p=>{try{return lstatSync(p);}catch(e){if(e.code==='ENOENT')return null;throw e;}};
 const dirStat=statOrAbsent(dir);if(!dirStat)return [];
 assert.ok(dirStat.isDirectory()&&!dirStat.isSymbolicLink());
 assert.equal(realpathSync(dir),dir);
 const fileStat=statOrAbsent(file);if(!fileStat)return [];
 assert.equal(realpathSync(file),file);
 assert.equal(realpathSync(dir),dir);
 const st=lstatSync(file);
 assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&st.size<4*1024*1024);
 const persisted=JSON.parse(readFileSync(file,'utf8'));
 const urls=persisted.settings?.myWorkWatchedMergeRequests??[];
 assert.ok(Array.isArray(urls)&&new Set(urls).size===urls.length&&urls.every(x=>[watchUrl(4),watchUrl(264)].includes(x)));
 return urls;
}
export function verifyWatchResult(checks,requests,beforeGit,afterGit){
 assert.deepEqual(checks.map(x=>x.name),WATCH_MARKERS);
 assert.ok(checks.every(x=>x.result==="passed"));
 assert.deepEqual(checks.map(x=>x.saved),[[],[watchUrl(4)],[watchUrl(4),watchUrl(264)],[watchUrl(4),watchUrl(264)],[watchUrl(264)]]);
 assert.deepEqual(beforeGit,afterGit);
 assert.ok(requests.every(r=>r.method==='GET'||r.method==='POST'&&r.path==='/api/graphql'));
 for(const iid of [4,264,272]){
   assert.ok(requests.filter(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/projects/team%2Fproject/merge_requests/'+iid&&r.processes?.length>0).length>=(iid===272?1:2),'missing app-owned exact Watch verification request '+iid);
 }
}
const button=t=>'//button[normalize-space(.)='+JSON.stringify(t)+']';
const dialogButton=t=>'//*[@role="dialog"]//button[normalize-space(.)='+JSON.stringify(t)+']';
const status=t=>'//*[@aria-label="MR status"]//button[normalize-space(.)='+JSON.stringify(t)+']';
const row=id=>'[data-my-work-url='+JSON.stringify(watchUrl(id))+']';
export async function runNativeWatchJourney({dom,click,rightClick,typeText,until,screenshot,root}){
 const checks=[];
 const visibleCount=selector=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0).length;',[selector]);
 const visible=async selector=>(await visibleCount(selector))===1;
 const exactText=text=>dom('return document.body.innerText.includes(arguments[0]);',[text]);
 const waitSaved=expected=>until(async()=>JSON.stringify(readNativeWatches(root))===JSON.stringify(expected),'exact persisted Watch URLs');
 const visibleRows=()=>dom('return [...document.querySelectorAll("[data-my-work-url]")].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.myWorkUrl);');
 const waitRows=expected=>until(async()=>JSON.stringify((await visibleRows()).sort())===JSON.stringify(expected.slice().sort()),'exact visible Watch rows');
 const verify=async(iid,state)=>{
   await click('css selector','button[aria-label="Add Watch"]');
   await until(()=>visible('[role="dialog"] input[aria-label="Merge request URL"]'),'actual Add Watch dialog');
   await click('css selector','[role="dialog"] input[aria-label="Merge request URL"]');
   await typeText(watchUrl(iid));
   await until(()=>dom('return document.querySelector(arguments[0])?.value===arguments[1];',['[role="dialog"] input[aria-label="Merge request URL"]',watchUrl(iid)]),'exact typed synthetic link');
   await click('xpath',dialogButton('Verify link'));
   if(state==='Closed'){
     await until(()=>dom('return document.querySelector("[role=dialog] [role=alert]")?.innerText.includes("This merge request is closed")===true;'),'actual exact closed rejection');
   }else await until(()=>dom('const x=document.querySelector("[data-watch-preview]");return x?.innerText.includes(arguments[0])&&x.innerText.includes(arguments[1])&&x.innerText.includes("team/project")&&x.innerText.includes(arguments[2]);',['Synthetic change '+iid,state,GL]),'exact real Watch preview');
 };
 const close=async label=>{
   await click('xpath',dialogButton(label));
   await until(async()=>(await visibleCount('[role="dialog"]'))===0,'actual Watch dialog dismissed');
 };
 const record=async(index,saved)=>{await waitSaved(saved);await screenshot('forge-watch-'+(index+1)+'.png');checks.push({name:WATCH_MARKERS[index],result:'passed',saved:readNativeWatches(root)});};
 await click('xpath',button('Watch MR'));
 await until(()=>visible('button[aria-label="Add Watch"]'),'actual dedicated Watched queue');
 await until(()=>exactText(emptyText),'positive empty Watched state');await waitSaved([]);
 await verify(4,'Open');await close('Cancel');await until(()=>exactText(emptyText),'positive empty state after cancel');await record(0,[]);
 await verify(4,'Open');await close('Watch MR');await waitRows([watchUrl(4)]);await record(1,[watchUrl(4)]);
 await verify(264,'Merged');await close('Watch MR');await waitRows([watchUrl(4)]);
 await click('xpath',status('Merged'));await waitRows([watchUrl(264)]);await record(2,[watchUrl(4),watchUrl(264)]);
 await verify(272,'Closed');await record(3,[watchUrl(4),watchUrl(264)]);await close('Cancel');
 await click('xpath',status('Open'));await waitRows([watchUrl(4)]);
 await rightClick('css selector',row(4));
 await click('xpath','//*[@role="menuitem" and normalize-space(.)="Stop watching"]');
 await until(()=>exactText(emptyText),'positive empty Open Watched state after Stop watching');
 await click('xpath',status('Merged'));await waitRows([watchUrl(264)]);await record(4,[watchUrl(264)]);
 return checks;
}
