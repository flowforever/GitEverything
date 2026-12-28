// Shared actual Windows picker ingress for scenarios that must start the
// historical instrumented binary with a completely empty profile.
import assert from "node:assert/strict";
import path from "node:path";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {existsSync,readFileSync,writeFileSync,realpathSync,lstatSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {normalizeFixturePath,decodeScreenshot} from "./e2e-native-app-preferences-winmac.mjs";
const norm=p=>normalizeFixturePath(p,"win32");
// Canonicalize only the exact DOS-drive form emitted by Windows Rust
// canonicalize; never accept UNC, GLOBALROOT, device paths or traversal.
export function canonicalLocalWindowsPath(value){
 if(typeof value!=="string"||value.includes("\0")||/[\r\n]/.test(value))return null;
 let p=value.replaceAll("/","\\");
 if(p.startsWith("\\\\?\\"))p=p.slice(4);
 if(!/^[A-Za-z]:\\/.test(p)||p.slice(3).split("\\").some(x=>x==="."||x===".."||/[<>:"|?*]/.test(x)))return null;
 return path.win32.normalize(p).replace(/\\+$/,"").toLowerCase();
}
export function exactWindowsProfileMarker(raw,expected){
 const prefix="GE_NATIVE_RUNTIME_PROFILE_APPLIED=";
 const lines=String(raw).split(/\r?\n/).filter(x=>x.startsWith(prefix));
 if(lines.length!==1)return null;
 const emitted=lines[0].slice(prefix.length),actual=canonicalLocalWindowsPath(emitted),want=canonicalLocalWindowsPath(expected);
 if(!actual||!want||actual!==want)return null;
 return {emitted,canonicalPath:actual,canonicalExpected:want};
}
function verifyProfileMarkerFile(log){
 assert.equal(process.platform,"win32");assert.equal(process.env.GITHUB_ACTIONS,"true");assert.equal(process.env.RUNNER_ENVIRONMENT,"github-hosted");
 assert.equal(process.env.GE_FROZEN_DESKTOP_RUNTIME,"1");assert.equal(process.env.GE_FROZEN_DESKTOP_SCENARIO,"desktop-repo-ingress");
 const root=realpathSync(process.env.GE_NATIVE_DIR),profile=process.env.GE_NATIVE_PROFILE,out=process.env.GE_E2E_OUTPUT_DIR;
 assert.equal(canonicalLocalWindowsPath(path.dirname(root)),canonicalLocalWindowsPath(realpathSync(process.env.RUNNER_TEMP)));
 assert.equal(canonicalLocalWindowsPath(profile),canonicalLocalWindowsPath(path.join(root,"profile")));
 assert.equal(canonicalLocalWindowsPath(log),canonicalLocalWindowsPath(path.join(out,"app-fresh-err.log")));
 const stat=lstatSync(log);assert.ok(stat.isFile()&&!stat.isSymbolicLink());
 const proof=exactWindowsProfileMarker(readFileSync(log,"utf8"),profile);assert.ok(proof,"Runtime profile marker does not identify exact fixture");
 for(const p of [profile,proof.emitted]){const st=lstatSync(p);assert.ok(st.isDirectory()&&!st.isSymbolicLink());assert.equal(canonicalLocalWindowsPath(realpathSync(p)),proof.canonicalExpected)}
 writeFileSync(path.join(out,"runtime-profile-marker-proof.json"),JSON.stringify({...proof,realpathMatched:true},null,2)+"\n");
}

export function exactFreshWindowsRepository(s,repo,scenario=""){
 const tab=JSON.stringify(["repository",norm(repo)]);
 const rows=scenario==="desktop-repo-edge-native"?["unstaged:a-edge.txt","unstaged:b-edge.txt","unstaged:c-edge.txt"]:["unstaged:e2e-file.txt"];
 return s?.active?.length===1&&s.active[0]===tab&&s?.repoTabs===1&&Array.isArray(s.rows)&&JSON.stringify([...s.rows].sort())===JSON.stringify(rows);
}
export function exactFreshWindowsRegistration(rows,repo){
 return Array.isArray(rows)&&rows.length===1&&typeof rows[0]?.path==="string"&&path.win32.isAbsolute(rows[0].path)&&norm(rows[0].path)===norm(repo);
}
export async function openWindowsFreshRepo({api,dom,until,click,repo,out,profile,guard}){
 assert.equal(process.platform,"win32");assert.equal(process.env.GITHUB_ACTIONS,"true");assert.equal(process.env.RUNNER_ENVIRONMENT,"github-hosted");
 assert.equal(process.env.GE_FROZEN_DESKTOP_RUNTIME,"1");
 assert.ok(["desktop-repo-external","desktop-repo-menu","desktop-repo-ingress","desktop-repo-file-manager","desktop-repo-edge-native"].includes(process.env.GE_FROZEN_DESKTOP_SCENARIO));
 assert.equal(norm(repo),norm(process.env.GE_NATIVE_REPO));assert.equal(norm(profile),norm(process.env.GE_NATIVE_PROFILE));
 assert.ok(!process.env.GE_NATIVE_PICKER_GAP_MODE&&!process.env.GE_NATIVE_SCAN_PICKER_MODE);
 guard();
 await until(()=>dom("return document.querySelector('[data-work-tab=repositories]')?.getAttribute('aria-selected')==='true'&&[...document.querySelectorAll('button')].some(x=>x.textContent.trim()==='Open repository'&&!x.disabled)"),"actual fresh Repositories");
 assert.equal(await dom("return document.querySelectorAll('[data-repo-path]').length"),0);
 const settings=path.join(profile,"settings.json");
 const recent=()=>existsSync(settings)?JSON.parse(readFileSync(settings,"utf8")).settings.recentRepos??[]:[];
 assert.deepEqual(recent(),[],"No seeded repository registration in empty Windows fixture");
 writeFileSync(path.join(out,"windows-fresh-repository-before.png"),decodeScreenshot(await api("GET","/screenshot")));
 const opening=click("xpath","//button[normalize-space(.)='Open repository']");opening.catch(()=>{});
 const p=await promisify(execFile)("powershell.exe",["-NoProfile","-STA","-NonInteractive","-File","scripts/e2e-native-picker-windows.ps1"],{encoding:"utf8",timeout:60000}).then(r=>({status:0,...r}),e=>({status:e.code,stdout:e.stdout,stderr:e.stderr??e.message}));
 const log=(p.stdout??"")+(p.stderr??"");writeFileSync(path.join(out,"windows-fresh-repository-picker.log"),log);
 assert.equal(p.status,0,"Actual unique owned native picker failed");
 assert.match(log,/Verified native dialog HWND \d+ PID \d+/);
 assert.match(log,/Verified native Folder edit ID=1152 HWND=/);assert.match(log,/Windows native folder picker accepted exact fixture path/);
 await opening;
 const snap=()=>dom("const q=arguments[0];const v=n=>n.getClientRects().length>0&&!n.closest('[hidden]');return {active:[...document.querySelectorAll('[data-work-tab][aria-selected=true]')].filter(v).map(n=>n.dataset.workTab),repoTabs:[...document.querySelectorAll('[data-work-tab][role=tab]')].filter(n=>v(n)&&n.dataset.workTab===q).length,rows:[...document.querySelectorAll('[data-row]')].filter(n=>v(n)&&n.getAttribute('data-row').startsWith('unstaged:')).map(n=>n.getAttribute('data-row'))}",[JSON.stringify(["repository",norm(repo)])]);
 await until(async()=>exactFreshWindowsRepository(await snap(),repo,process.env.GE_FROZEN_DESKTOP_SCENARIO),"actual uniquely selected exact checkout and dirty row");
 await until(()=>exactFreshWindowsRegistration(recent(),repo),"actual native picker persisted exact checkout");
 guard();writeFileSync(path.join(out,"windows-fresh-repository-after.png"),decodeScreenshot(await api("GET","/screenshot")));
 return {registrationMode:"actual-windows-native-picker",seededRegistrationOnly:false,selectedCheckout:repo,gitUnchanged:true};
}

if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(fileURLToPath(import.meta.url))){assert.equal(process.argv[2],"verify-profile-marker");verifyProfileMarkerFile(process.argv[3]);}
