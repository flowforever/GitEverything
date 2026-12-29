// Linux hosted exact owned Chromium startup. No general browser connector.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, lstat, readFile, readdir, readlink, realpath } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const parseStat = (raw) => {
 const end=raw.lastIndexOf(") ");
 const f=raw.slice(end+2).split(" ");
 return {pid:Number(raw.slice(0,raw.indexOf(" "))),state:f[0],ppid:Number(f[1]),pgid:Number(f[2]),sid:Number(f[3]),start:Number(f[19])};
};
async function statPid(pid) {
 try{return parseStat(await readFile(`/proc/${pid}/stat`,"utf8"))}catch(e){if(e.code==="ENOENT"||e.code==="ESRCH")return null;throw e}
}
const same=(a,b)=>a&&b&&a.pid===b.pid&&a.pgid===b.pgid&&a.sid===b.sid&&a.start===b.start;
async function ownerUid(pid){const row=(await readFile(`/proc/${pid}/status`,"utf8")).match(/^Uid:\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)$/m);assert.ok(row);return row.slice(1).every(x=>Number(x)===process.getuid())}
async function ownedSocket(pid,port,root) {
 const exact=await statPid(pid);assert.ok(same(exact,root)&&await ownerUid(pid),"Chrome owner changed");
 const hex=port.toString(16).toUpperCase().padStart(4,"0");
 const listening=(await readFile("/proc/net/tcp","utf8")).split("\n").slice(1).map(x=>x.trim().split(/\s+/)).filter(f=>f[1]==="0100007F:"+hex&&f[3]==="0A");
 if(listening.length!==1||!/^\d+$/.test(listening[0][9]??""))return false;
 const inode="socket:["+listening[0][9]+"]";
 const candidates=[{pid,parent:null}],seen=new Set();
 while(candidates.length){
  const {pid:child,parent}=candidates.shift();assert.ok(!seen.has(child)&&seen.size<64,"owned Chrome descendants exceeded bound");seen.add(child);
  const c=await statPid(child);if(!c)continue;
  if(c.pgid!==root.pgid||c.sid!==root.sid|| (parent!==null&&c.ppid!==parent)||!await ownerUid(child))continue;
  for(const fd of await readdir(`/proc/${child}/fd`)){
   let link;try{link=await readlink(`/proc/${child}/fd/${fd}`)}catch(e){if(e.code==="ENOENT")continue;throw e}
   if(link===inode){
    assert.ok(same(c,await statPid(child))&&same(root,await statPid(pid)),"socket owner changed");
    return true;
   }
  }
  const kids=(await readFile(`/proc/${child}/task/${child}/children`,"utf8")).trim();
  if(kids)for(const k of kids.split(/\s+/)){assert.ok(/^\d+$/.test(k));candidates.push({pid:Number(k),parent:child});}
 }
 return false;
}
function diagnostic(stderr,phase,chrome,spawnError) {
 return {phase,exitCode:chrome?.exitCode??null,signal:chrome?.signalCode??null,spawnError:spawnError?.code??null,stderrBytes:Buffer.byteLength(stderr),categories:{singleton:/singleton|socket|unix domain/i.test(stderr),crashpad:/crashpad|crash.report/i.test(stderr),sandbox:/sandbox/i.test(stderr),dbus:/dbus|d-bus/i.test(stderr),devtools:/devtools|debugging/i.test(stderr),profile:/profile|user.data.dir/i.test(stderr),display:/display|x11|ozone/i.test(stderr)}};
}
export function assertPageEndpoint(endpoint,port){
 const u=new URL(endpoint);assert.ok(u.protocol==="ws:"&&u.hostname==="127.0.0.1"&&Number(u.port)===port&&/^\/devtools\/page\/[A-Fa-f0-9]+$/.test(u.pathname)&&!u.username&&!u.password&&!u.search&&!u.hash,"foreign page endpoint");
 return endpoint;
}
export async function startOwnedChrome(profile,onSpawn=()=>{}){
 assert.ok(path.isAbsolute(profile)&&profile.length<84,"private Chrome profile path too long");
 const me=await statPid(process.pid);assert.ok(me&&me.pgid===me.sid,"runner not in exact owned group");
 // A new path beneath the exact private scratch; no existing browser/profile.
 try{await lstat(profile);throw Error("existing Chrome profile")}catch(e){assert.equal(e.code,"ENOENT")}
 const chrome=spawn(process.env.CHROME_BIN||"google-chrome",[
 "--headless","--no-sandbox","--no-zygote","--disable-gpu","--disable-dev-shm-usage","--no-proxy-server","--disable-background-networking","--disable-component-update","--disable-sync","--no-first-run","--no-default-browser-check","--disable-breakpad","--disable-crash-reporter",
 "--remote-debugging-address=127.0.0.1","--remote-debugging-port=0",`--user-data-dir=${profile}`,"about:blank"
 ],{stdio:["ignore","ignore","pipe"]});
 onSpawn(chrome);
 let stderr="",spawnError,phase="await-owned-chrome";chrome.on("error",e=>spawnError=e);chrome.stderr.on("data",x=>{stderr=(stderr+x).slice(-16384)});
 const end=Date.now()+20000;
 try{
  let identity;
  while(Date.now()<end){
   if(spawnError)throw spawnError;
   if(chrome.exitCode!==null||chrome.signalCode!==null)throw Error("Chrome retired before debugger");
   identity??=await statPid(chrome.pid);if(!identity){await delay(50);continue}
   assert.ok(identity.ppid===process.pid&&identity.pgid===me.pgid&&identity.sid===me.sid&&await ownerUid(identity.pid),"foreign Chrome child");
   phase="owned-profile-port";
   const f=path.join(profile,"DevToolsActivePort");
   let st;try{st=await lstat(f)}catch(e){if(e.code!=="ENOENT")throw e;await delay(50);continue}
   assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&st.size>0&&st.size<=512&&await realpath(f)===f,"foreign debugger port file");
   const match=(await readFile(f,"utf8")).match(/^([1-9]\d{0,4})\r?\n(\/devtools\/browser\/[a-f0-9-]+)\r?\n?$/i);
   if(!match){await delay(50);continue}
   const port=Number(match[1]);assert.ok(port<=65535,"invalid debugger port");
   const expected=`ws://127.0.0.1:${port}${match[2]}`;
   phase="owned-listener";
   if(!await ownedSocket(chrome.pid,port,identity)){await delay(50);continue}
   phase="exact-loopback-version";
   let r;try{r=await fetch(`http://127.0.0.1:${port}/json/version`,{redirect:"error",signal:AbortSignal.timeout(1000)});}catch(e){await delay(50);continue}
   if(!r.ok){await delay(50);continue}
   const raw=await r.text();assert.ok(raw.length<=8192,"oversize debugger metadata");const version=JSON.parse(raw);
   assert.equal(version.webSocketDebuggerUrl,expected,"foreign debugger version endpoint");
   const marker=stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];
   if(marker)assert.equal(marker,expected,"stderr debugger endpoint differs");
   assert.ok(await ownedSocket(chrome.pid,port,identity),"owned listener not retained");
   console.log("OWNED_CHROME_READY "+JSON.stringify({profilePortFile:true,loopbackVersion:true,ownedListener:true,ownerPid:identity.pid,pgid:identity.pgid,sid:identity.sid,port}));
   return {chrome,debuggerUrl:expected,port};
  }
  throw Error("owned Chrome startup not verified");
 }catch(e){console.error("CHROME_STARTUP_DIAGNOSTIC "+JSON.stringify(diagnostic(stderr,phase,chrome,spawnError)));throw e;}
}
if(process.argv[1]&&path.resolve(process.argv[1])===new URL(import.meta.url).pathname){
 assert.deepEqual(process.argv.slice(2),["--preflight"]);
 const scratch=await mkdtemp(path.join(process.env.TMPDIR,"ge-chrome-"));
 let chrome,primary;
 try{const r=await startOwnedChrome(path.join(scratch,"profile"),x=>chrome=x);assert.ok(r.port)}
 catch(e){primary=e;throw e}
 finally{
  const gone=()=>!chrome||chrome.exitCode!==null||chrome.signalCode!==null;
  if(!gone()){chrome.kill();await Promise.race([new Promise(r=>chrome.once("exit",r)),delay(1500)]);}
  if(!gone()&&!primary)throw Error("owned preflight Chrome exit not confirmed");
 }
}
