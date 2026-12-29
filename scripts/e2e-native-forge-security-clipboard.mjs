// Actual clipboard origin isolation, using genuine existing private Forge
// preflight and an independent raw loopback TCP listener. No Internet, no
// actual accounts, no arbitrary URL, no credit for namespace denial alone.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {readlinkSync,realpathSync,readdirSync} from 'node:fs';
import net from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {GL} from './e2e-native-forge-fixture.mjs';
import {readNativeWatches,watchUrl} from './e2e-native-forge-watch-journey.mjs';
const DENIED='127.0.0.2',URLS=Object.freeze([
 'https://127.0.0.2/team/project/-/merge_requests/4',
 'https://gitlab.e2e.test@127.0.0.2/team/project/-/merge_requests/4',
 'https://gitlab.e2e.test/team/project/-/merge_requests/4%2F..%2F7',
]);
export function verifyCumulativeNetworkCounts(receipt){
 assert.deepEqual(Object.keys(receipt).sort(),['beforeProbe','afterFirstProbe','afterFirstPositive','phases','beforeSecondProbe','afterSecondProbe','afterSecondPositive','afterClose'].sort());
 assert.deepEqual([receipt.beforeProbe,receipt.afterFirstProbe,receipt.afterFirstPositive,receipt.beforeSecondProbe,receipt.afterSecondProbe,receipt.afterSecondPositive,receipt.afterClose],[0,1,1,1,2,2,2]);
 assert.deepEqual(receipt.phases,[1,2,3].map(input=>({input,before:1,afterFocus:1,afterObservation:1,afterScreenshot:1})));
 return receipt.afterClose-2;
}
export function verifyHostNegative(before,after,connectionCount){
 assert.deepEqual(after.tabs,before.tabs);assert.deepEqual(after.watch,before.watch);
 assert.equal(after.dialogs,0);assert.equal(before.dialogs,0);assert.equal(connectionCount,0);
}
function xdo(...args){const r=spawnSync('/usr/bin/xdotool',args,{encoding:'utf8',timeout:10000});assert.equal(r.status,0,'Private X11 operation failed');return r.stdout.trim();}
function copy(text){assert.ok(text===''||[watchUrl(5),watchUrl(6),...URLS].includes(text),'Unapproved synthetic clipboard value');const r=spawnSync('/usr/bin/xclip',['-selection','clipboard'],{input:text,stdio:['pipe','ignore','ignore'],timeout:5000});assert.equal(r.status,0);}
async function createObserver(){
 let connections=0;
 const server=net.createServer(socket=>{connections++;socket.destroy();});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen({host:DENIED,port:443,exclusive:true},resolve);});
 assert.deepEqual(server.address(),{address:DENIED,family:'IPv4',port:443});
 return {count:()=>connections,probe:async()=>{
  const before=connections;
  await new Promise((resolve,reject)=>{const s=net.connect({host:DENIED,port:443});s.once('error',reject);s.once('connect',()=>s.end());s.once('close',resolve);s.setTimeout(5000,()=>s.destroy(Error('Observer probe timeout')));});
  assert.equal(connections,before+1,'Observer not independently reachable');
 },close:()=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))};
}
export async function runNativeSecurityClipboard({app,root,dom,until,screenshot,comparison,journal,observe}){
 assert.equal(typeof observe,"function");
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(process.env.GE_NATIVE_NETWORK_ISOLATED,'1');
 assert.equal(process.env.GE_NATIVE_SCENARIO,'forge-gui-security-clipboard');assert.deepEqual(readdirSync('/sys/class/net'),['lo']);
 assert.ok(process.env.DISPLAY&&process.env.XAUTHORITY);assert.equal(realpathSync(process.env.GE_NATIVE_DIR),root);
 const current=xdo('getactivewindow'),pid=xdo('getwindowpid',current);assert.equal(readlinkSync('/proc/'+pid+'/exe'),app);
 const observer=await createObserver();
 const exe=realpathSync('/usr/bin/xterm'),other=spawn(exe,['-T','GE disposable security focus','-e','/bin/sleep','180'],{stdio:'ignore'});
 let otherWin;
 const snapshot=async()=>({tabs:await dom('return [...document.querySelectorAll("[data-work-tab]")].map(e=>[e.getAttribute("data-work-tab"),e.getAttribute("aria-selected")])'),dialogs:await dom('return [...document.querySelectorAll("[role=dialog]")].filter(e=>e.getClientRects().length>0).length'),watch:readNativeWatches(root)});
 const focus=async text=>{
  xdo('windowactivate','--sync',otherWin);assert.equal(xdo('getactivewindow'),otherWin);
  copy(text);const start=journal().length;
  xdo('windowactivate','--sync',current);assert.equal(xdo('getactivewindow'),current);
  return start;
 };
 const positive=async id=>{
  const start=await focus(watchUrl(id));
  const key=JSON.stringify([GL,'team/project',id]);
  await until(()=>dom('return [...document.querySelectorAll("[data-work-tab]")].some(n=>n.dataset.workTab===arguments[0]&&n.getAttribute("aria-selected")==="true")',[key]),'actual exact approved positive MR '+id);
  await until(()=>journal().slice(start).some(r=>r.host===GL&&r.method==='GET'&&r.path==='/api/v4/projects/team%2Fproject/merge_requests/'+id&&r.status===200),'genuine approved MR read '+id);
  await until(async()=> (await snapshot()).dialogs===0,'participant no Watch popup');
 };
 const gitBefore=comparison.snapshot();const receipt={phases:[]};let proof;
 const capture=(label,into,key)=>{const count=observer.count();into[key]=count;observe({label,count});return count;};
 capture("before-probe",receipt,"beforeProbe");
 try{
  otherWin=await until(()=>{const ids=xdo('search','--onlyvisible','--name','^GE disposable security focus$').split('\n').filter(Boolean);return ids.length===1&&xdo('getwindowpid',ids[0])===String(other.pid)&&readlinkSync('/proc/'+other.pid+'/exe')===exe&&ids[0];},'exact owned alternate focus window');
  assert.equal(receipt.beforeProbe,0);
  await observer.probe();capture("after-first-probe",receipt,"afterFirstProbe");assert.equal(receipt.afterFirstProbe,1);
  await positive(5);capture("after-first-positive",receipt,"afterFirstPositive");assert.equal(receipt.afterFirstPositive,1);
  const before=await snapshot();assert.deepEqual(before.watch,[]);
  for(let i=0;i<URLS.length;i++){
   const phase={input:i+1};capture("input-"+(i+1)+"-before",phase,"before");
   assert.equal(phase.before,1,'Unexpected TCP before hostile clipboard input');
   const journalStart=await focus(URLS[i]);capture("input-"+(i+1)+"-after-focus",phase,"afterFocus");assert.equal(phase.afterFocus,1);
   // Actual focus transition + stable bounded absence, bracketed by positive
   // native MR activation. A live TCP observer catches even TLS failures.
   const deadline=Date.now()+5000;
   while(Date.now()<deadline){verifyHostNegative(before,await snapshot(),observer.count()-1);await delay(250);}
   verifyHostNegative(before,await snapshot(),observer.count()-1);
   capture("input-"+(i+1)+"-after-observation",phase,"afterObservation");assert.equal(phase.afterObservation,1);
   const rows=journal().slice(journalStart);
   assert.ok(!rows.some(r=>r.path.includes('/merge_requests/4')||r.path.includes('/merge_requests/7')),'Hostile clipboard read reached known fixture');
   await screenshot('forge-security-clipboard-'+(i+1)+'.png');capture("input-"+(i+1)+"-after-screenshot",phase,"afterScreenshot");assert.equal(phase.afterScreenshot,1);receipt.phases.push(phase);
  }
  capture("before-second-probe",receipt,"beforeSecondProbe");assert.equal(receipt.beforeSecondProbe,1);
  await observer.probe();capture("after-second-probe",receipt,"afterSecondProbe");assert.equal(receipt.afterSecondProbe,2);
  await positive(6);capture("after-second-positive",receipt,"afterSecondPositive");assert.equal(receipt.afterSecondPositive,2);
  assert.deepEqual(readNativeWatches(root),[]);assert.deepEqual(comparison.snapshot(),gitBefore);proof=true;
 }finally{
  try{copy('');}finally{
   try{other.kill('SIGTERM');}finally{
    try{await observer.close();capture("after-close",receipt,"afterClose");}
    finally{if(otherWin)xdo('windowactivate','--sync',current);}
   }
  }
 }
 assert.equal(proof,true);const deniedTcpConnections=verifyCumulativeNetworkCounts(receipt);
 return [{caseId:'GE-SEC-002',name:'actual unapproved loopback clipboard destinations produce zero cumulative TCP through both probes and complete observer retirement',result:'passed',details:{privateLoopbackListener:true,independentReachabilityBeforeAfter:true,deniedTcpConnections,cumulativeCounters:receipt,approvedBeforeAfter:[5,6],hostileInputs:3,actualX11Clipboard:true,watchUnchanged:true,gitUnchanged:true,partialCase:true}}];
}
