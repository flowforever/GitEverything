// Actual native W3C user menu dispatch into disposable synthetic executables.
// Mac seed registers the fixture only; Windows uses a fresh native picker.
// Editor/terminal configuration and dispatch are user
// actions. No live provider, shell association mutation, IDE or folder claim.
import assert from "node:assert/strict";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {randomBytes,createHash} from "node:crypto";
import {readFileSync,writeFileSync,realpathSync,existsSync,mkdirSync,lstatSync,readdirSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {setTimeout as delay} from "node:timers/promises";
import {fixtureSnapshot,fixtureGit} from "./e2e-native-git-gap-fixtures.mjs";
import {createNativeClick} from "./e2e-native-click.mjs";
import {assertExactIsolatedProfile,decodeScreenshot,normalizeFixturePath} from "./e2e-native-app-preferences-winmac.mjs";
import {verifyDesktopInstrumentation} from "./e2e-native-desktop-frozen-proof.mjs";
import {sourceIdentity} from "./e2e-source-identity.mjs";
import {openWindowsFreshRepo,canonicalLocalWindowsPath} from "./e2e-native-windows-fresh-repo.mjs";
const scenario="desktop-repo-external";
const hash=p=>createHash("sha256").update(readFileSync(p)).digest("hex");
const norm=(p,platform=process.platform)=>normalizeFixturePath(p,platform);
const exact=(p,dir=true)=>{
 const s=lstatSync(p);assert.ok(!s.isSymbolicLink()&&(dir?s.isDirectory():s.isFile()));
 assert.equal(norm(realpathSync(p)),norm(path.resolve(p)));
};
// The #136 actual native receipt used RUNNER~1 for argv/executable but
// runneradmin for .NET CurrentDirectory. Never infer an 8.3 alias from text:
// both paths must resolve to one actual non-reparse filesystem object.
export function nativeWindowsPathProof(actual,expected,{directory,observer}){
 const trace={matches:false,stage:"platform",directory,actual:{},expected:{}};
 if(process.platform!=="win32"||typeof directory!=="boolean")return trace;
 function identity(value,side){
  const proof=trace[side];proof.stage="local-drive";
  if(!canonicalLocalWindowsPath(value))throw Error("Not exact local drive path");
  proof.input=value;
  let p=value.replaceAll("/","\\");if(p.startsWith("\\\\?\\"))p=p.slice(4);
  p=path.win32.normalize(p);
  const components=[];for(let current=p;;){components.push(current);const parent=path.win32.dirname(current);if(parent===current)break;current=parent}
  // Exact synthetic fixture roots only, plus their enumerated ancestors.
  // The same compiled fixed fixture exposes GetFileAttributesW read-only;
  // avoid PowerShell's provider/quoting ambiguity observed in #140.
  proof.stage="observer-scope";
  const roots=observer?.roots?.map(canonicalLocalWindowsPath);
  const within=q=>{const x=canonicalLocalWindowsPath(q);return !!x&&Array.isArray(roots)&&roots.length>0&&roots.every(Boolean)&&roots.some(r=>x===r||x.startsWith(r+"\\"))};
  if(!within(p)||!within(observer?.program)||!/^[a-f0-9]{48}$/.test(observer?.nonce??"")||!/^[a-f0-9]{64}$/.test(observer?.sha256??""))throw Error("Unknown native fixture observer scope");
  const observedProgram=lstatSync(observer.program);
  if(!observedProgram.isFile()||observedProgram.isSymbolicLink()||hash(observer.program)!==observer.sha256)throw Error("Unverified native fixture observer");
  if(components.length<2||components.length>32)throw Error("Unexpected fixture ancestors");
  proof.stage="win32-attributes";
  const inspection=spawnSync(observer.program,["--fixture-attributes",observer.nonce,...components],{encoding:"utf8",timeout:10000,windowsHide:true});
  proof.reparseInspection={status:inspection.status,signal:inspection.signal,errorCode:inspection.error?.code??null};
  if(inspection.status!==0)throw Error("Native GetFileAttributesW observer failed");
  const rows=JSON.parse(inspection.stdout);
  if(!Array.isArray(rows)||rows.length!==components.length)throw Error("Native attribute response cardinality mismatch");
  proof.attributes=rows;
  for(let i=0;i<rows.length;i++){
   const row=rows[i];proof.ancestorIndex=i;proof.stage="win32-attribute-record";
   if(!row||Object.keys(row).sort().join(",")!=="attributes,path,win32Error"||row.path!==components[i]||!Number.isInteger(row.attributes)||row.attributes<0||row.attributes>0xffffffff||!Number.isInteger(row.win32Error)||row.win32Error<0||row.win32Error>0xffffffff)throw Error("Unknown native attribute record");
   proof.stage="win32-attribute-error";
   if(row.attributes===0xffffffff||row.win32Error!==0)throw Error("Win32 attribute error");
   proof.stage="win32-reparse";
   if((row.attributes&0x400)||(row.attributes&0x40))throw Error("Reparse or device refused");
   proof.stage="win32-type";
   if(Boolean(row.attributes&0x10)!==(i>0||directory))throw Error("Unexpected native file type");
   proof.stage="ancestor-lstat";
   const stat=lstatSync(components[i],{bigint:true});proof.stage="ancestor-type";
   if(stat.isSymbolicLink()||((i>0||directory)?!stat.isDirectory():!stat.isFile()))throw Error("Unexpected fixture path shape");
  }
  proof.stage="native-realpath";
  const resolved=realpathSync.native(p),canonical=canonicalLocalWindowsPath(resolved);
  if(!canonical)throw Error("Resolved path not local DOS drive");
  proof.resolved=resolved;proof.stage="native-identity-stat";
  const a=lstatSync(p,{bigint:true}),b=lstatSync(resolved,{bigint:true});
  proof.inode=a.ino.toString();proof.device=a.dev.toString();proof.resolvedInode=b.ino.toString();proof.resolvedDevice=b.dev.toString();
  if(a.ino<=0n||a.dev<0n||a.ino!==b.ino||a.dev!==b.dev||b.isSymbolicLink()||(directory?!b.isDirectory():!b.isFile()))throw Error("Unknown fixture filesystem identity");
  proof.stage="verified-native-identity";return {canonical,ino:a.ino,dev:a.dev};
 }
 try{trace.stage="actual";const a=identity(actual,"actual");trace.stage="expected";const b=identity(expected,"expected");trace.stage="same-native-object";trace.matches=a.canonical===b.canonical&&a.ino===b.ino&&a.dev===b.dev;return trace}catch(e){trace.errorCode=typeof e?.code==="string"?e.code:null;return trace}
}
export function sameNativeWindowsPath(actual,expected,options){return nativeWindowsPathProof(actual,expected,options).matches}

export function dispatchReceiptChecks(value,{mode,repo,program,nonce,parentPid,platform=process.platform,nativeWindowsIdentity=false,nativeWindowsObserver}){
 const obj=value&&typeof value==="object"&&!Array.isArray(value)?value:{};
 // Windows Rust canonicalization can expose a local drive verbatim spelling
 // (actual #129). Accept only strict equivalent local DOS-drive paths; reject
 // UNC, device namespaces, traversal, and any different resolved target.
 const shape=p=>typeof p==="string"?(platform==="win32"?canonicalLocalWindowsPath(p):path.posix.isAbsolute(p)?norm(p,platform):null):null;
 const equal=(x,y,directory)=>shape(x)!==null&&shape(y)!==null&&(nativeWindowsIdentity?platform==="win32"&&sameNativeWindowsPath(x,y,{directory,observer:nativeWindowsObserver}):shape(x)===shape(y));
 const argv=Array.isArray(obj.argv)&&obj.argv.every(x=>typeof x==="string")?obj.argv:[];
 return {
  mode:["Editor","Terminal"].includes(mode),
  keys:Object.keys(obj).sort().join(",")==="argv,cwd,executable,nonce,parentPid,pid",
  nonce:obj.nonce===nonce,
  parent:Number.isSafeInteger(parentPid)&&parentPid>0&&obj.parentPid===parentPid,
  child:Number.isSafeInteger(obj.pid)&&obj.pid>0&&obj.pid!==parentPid,
  executable:equal(obj.executable,program,false),
  cwd:shape(obj.cwd)!==null&&(mode==="Editor"||equal(obj.cwd,repo,true)),
  argv:mode==="Editor"?argv.length===1&&equal(argv[0],repo,true):argv.length===2&&argv[0]==="--fixture-target"&&equal(argv[1],repo,true)
 };
}
export function validateDispatchReceipt(value,expected){return Object.values(dispatchReceiptChecks(value,expected)).every(Boolean)}
function scope(env=process.env,platform=process.platform){
 assert.ok(["win32","darwin"].includes(platform));assert.equal(env.GITHUB_ACTIONS,"true");assert.equal(env.RUNNER_ENVIRONMENT,"github-hosted");
 assert.equal(env.RUNNER_OS,platform==="win32"?"Windows":"macOS");assert.equal(env.GITHUB_REF,"refs/heads/test/e2e-native-functional-frozen");
 assert.equal(env.GITHUB_EVENT_NAME,"workflow_dispatch");assert.equal(env.GE_FROZEN_DESKTOP_SCENARIO,scenario);
 assert.equal(env.GIT_ALLOW_PROTOCOL,"file");assert.equal(env.GIT_CONFIG_NOSYSTEM,"1");
 for(const k of ["GH_TOKEN","GITHUB_TOKEN","GLAB_TOKEN","GITLAB_TOKEN","GH_ENTERPRISE_TOKEN","GITHUB_ENTERPRISE_TOKEN","GITLAB_ACCESS_TOKEN","GLAB_ACCESS_TOKEN","GH_HOST","GL_HOST","GIT_DIR","GIT_WORK_TREE","GIT_COMMON_DIR","GIT_INDEX_FILE","GIT_OBJECT_DIRECTORY","GIT_ALTERNATE_OBJECT_DIRECTORIES","GIT_CONFIG","GIT_CONFIG_COUNT","GIT_CONFIG_PARAMETERS","GIT_CONFIG_SYSTEM"])assert.ok(!env[k],k);
 const root=realpathSync(env.GE_NATIVE_DIR),repo=path.join(root,"home","FixtureCheckout"),profile=path.join(root,"profile");
 assert.equal(norm(path.dirname(root)),norm(realpathSync(env.RUNNER_TEMP)));
 assert.match(path.basename(root),platform==="win32"?/^ge-native-e2e-[a-f0-9]{32}$/:/^ge-native-mac\.[a-zA-Z0-9]+$/);
 assert.equal(norm(repo),norm(env.GE_NATIVE_REPO));assert.equal(norm(profile),norm(env.GE_NATIVE_PROFILE));
 for(const d of [root,repo,profile,path.join(root,"gh-config"),path.join(root,"glab-config")])exact(d);
 assert.equal(norm(env.GH_CONFIG_DIR),norm(path.join(root,"gh-config")));assert.equal(norm(env.GLAB_CONFIG_DIR),norm(path.join(root,"glab-config")));
 assert.ok(!existsSync(path.join(env.GH_CONFIG_DIR,"hosts.yml")));
 const cfg=platform==="win32"?path.join(root,"gitconfig"):"/dev/null";assert.equal(norm(env.GIT_CONFIG_GLOBAL),norm(cfg));if(platform==="win32")assert.equal(readFileSync(cfg).length,0);
 assert.equal(env.HTTP_PROXY,"http://127.0.0.1:1");assert.equal(env.HTTPS_PROXY,env.HTTP_PROXY);assert.equal(env.ALL_PROXY,env.HTTP_PROXY);assert.equal(env.NO_PROXY,"127.0.0.1,localhost");
 assert.equal(fixtureGit(repo,"remote"),"");
 return {root,repo,profile};
}
export const csharpHelper=(receipt,nonce)=>`using System;using System.Diagnostics;using System.Globalization;using System.IO;using System.Runtime.InteropServices;using System.Text;
public static class FixtureDispatch {
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct Entry {public uint size,usage,pid; public UIntPtr heap; public uint module,threads,parent; public int priority; public uint flags; [MarshalAs(UnmanagedType.ByValTStr,SizeConst=260)] public string exe;}
 [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr CreateToolhelp32Snapshot(uint flags,uint pid);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,EntryPoint="Process32FirstW",ExactSpelling=true,SetLastError=true)] static extern bool Process32FirstW(IntPtr h,ref Entry e);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,EntryPoint="Process32NextW",ExactSpelling=true,SetLastError=true)] static extern bool Process32NextW(IntPtr h,ref Entry e);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,EntryPoint="GetFileAttributesW",ExactSpelling=true,SetLastError=true)] static extern uint GetFileAttributesW(string name);
 static int Observe(string[] args){
  if(args.Length<4||args.Length>34||args[1]!=${JSON.stringify(nonce)})return 4;
  string[] rows=new string[args.Length-2];
  for(int k=2;k<args.Length;k++){
   string name=args[k];
   if(name.Length<3||name.Length>32767||!char.IsLetter(name[0])||name[1]!=':'||name[2]!=(char)92||name.IndexOf((char)0)>=0)return 5;
   uint attributes=GetFileAttributesW(name);int error=attributes==0xffffffff?Marshal.GetLastWin32Error():0;
   rows[k-2]="{"+J("path")+":"+J(name)+","+J("attributes")+":"+attributes.ToString(CultureInfo.InvariantCulture)+","+J("win32Error")+":"+error.ToString(CultureInfo.InvariantCulture)+"}";
  }
  Console.Write("["+String.Join(",",rows)+"]");return 0;
 }

 static uint Parent(uint pid){IntPtr h=CreateToolhelp32Snapshot(2,0);if(h==new IntPtr(-1))throw new Exception("snapshot");try{Entry e=new Entry();e.size=(uint)Marshal.SizeOf(typeof(Entry));if(Process32FirstW(h,ref e)){do{if(e.pid==pid)return e.parent;}while(Process32NextW(h,ref e));}throw new Exception("own process missing");}finally{CloseHandle(h);}}
 static string J(string file){StringBuilder b=new StringBuilder();b.Append((char)34);foreach(char c in file){b.Append((char)92).Append('u').Append(((int)c).ToString("x4",CultureInfo.InvariantCulture));}b.Append((char)34);return b.ToString();}
 public static int Main(string[] args){if(args.Length>0&&args[0]=="--fixture-attributes")return Observe(args);using(Process p=Process.GetCurrentProcess()){uint pid=(uint)p.Id;uint parent=Parent(pid);if(parent==0)return 1;string[] words=Array.ConvertAll<string,string>(args,J);string data="{"+J("argv")+":["+String.Join(",",words)+"],"+J("cwd")+":"+J(Directory.GetCurrentDirectory())+","+J("executable")+":"+J(p.MainModule.FileName)+","+J("nonce")+":"+J(${JSON.stringify(nonce)})+","+J("parentPid")+":"+parent.ToString(CultureInfo.InvariantCulture)+","+J("pid")+":"+pid.ToString(CultureInfo.InvariantCulture)+"}";using(FileStream f=new FileStream(${JSON.stringify(receipt)},FileMode.CreateNew,FileAccess.Write,FileShare.None)){byte[] bytes=new UTF8Encoding(false).GetBytes(data);f.Write(bytes,0,bytes.Length);}return 0;}}
}`;
export function pythonHelper({python,receipt,nonce}){
 assert.ok(path.isAbsolute(python)&&!/[\s\r\n]/.test(python));
 return "#!"+python+"\nimport os,sys,json\nfd=os.open("+JSON.stringify(receipt)+",os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)\nwith os.fdopen(fd,'w',encoding='utf-8') as f: json.dump({'argv':sys.argv[1:],'cwd':os.getcwd(),'executable':os.path.realpath(__file__),'nonce':"+JSON.stringify(nonce)+",'parentPid':os.getppid(),'pid':os.getpid()},f)\n";
}
function prepareHandlers(root){
 const base=path.join(root,"private-dispatch-handlers");assert.ok(!existsSync(base));mkdirSync(base,{mode:0o700});exact(base);
 const win=process.platform==="win32",handlers={};
 let compiler,python;
 if(win){compiler=path.join(process.env.WINDIR,"Microsoft.NET","Framework64","v4.0.30319","csc.exe");exact(compiler,false)}
 else {const q=spawnSync("/usr/bin/which",["python3"],{encoding:"utf8",timeout:10000});assert.equal(q.status,0,q.stderr);python=realpathSync(q.stdout.trim());exact(python,false)}
 for(const mode of ["Editor","Terminal"]){
  const program=path.join(base,"Fixture"+mode+(win?".exe":"")),receipt=path.join(base,mode+".json"),nonce=randomBytes(24).toString("hex");
  assert.ok(!existsSync(program)&&!existsSync(receipt));
  if(win){const src=path.join(base,mode+".cs");writeFileSync(src,csharpHelper(receipt,nonce),{flag:"wx"});const r=spawnSync(compiler,["/nologo","/target:exe","/out:"+program,src],{encoding:"utf8",timeout:30000,windowsHide:true});assert.equal(r.status,0,r.stdout+r.stderr)}
  else writeFileSync(program,pythonHelper({python,receipt,nonce}),{flag:"wx",mode:0o700});
  exact(program,false);handlers[mode]={program,receipt,nonce,sha256:hash(program)};
 }
 return handlers;
}
export function prepareExternalRegistration({profile,repo,platform=process.platform}){
 assert.ok(["win32","darwin"].includes(platform));
 assert.deepEqual(readdirSync(profile),[],"Frozen profile must be completely fresh");
 // Historical Win producer asserts empty profile before WebView2 bootstrap.
 // Mac fixture pre-registration remains permitted for this menu-only journey.
 if(platform==="darwin"){
  writeFileSync(path.join(profile,"settings.json"),JSON.stringify({settings:{recentRepos:[{path:repo,name:"FixtureCheckout",lastOpenedAt:"2026-01-01T00:00:00.000Z"}]}}),{flag:"wx"});
  return {registrationMode:"seeded-macos-registration",seededRegistrationOnly:true};
 }
 assert.deepEqual(readdirSync(profile),[],"Never preseed Windows profile");
 return {registrationMode:"actual-windows-native-picker",seededRegistrationOnly:false};
}
export function seedDesktopExternal(){
 const f=scope();assert.deepEqual(readdirSync(f.profile),[]);
 const handlers=prepareHandlers(f.root),snapshot=fixtureSnapshot(f.repo,"e2e-file.txt");
 const registration=prepareExternalRegistration({profile:f.profile,repo:f.repo});
 writeFileSync(path.join(f.root,"external-seed.json"),JSON.stringify({handlers,snapshot,...registration}),{flag:"wx"});
}
function readSeed(f){
 const seedFile=path.join(f.root,"external-seed.json");exact(seedFile,false);
 const s=JSON.parse(readFileSync(seedFile,"utf8"));assert.equal(s.seededRegistrationOnly,process.platform==="darwin");assert.equal(s.registrationMode,process.platform==="win32"?"actual-windows-native-picker":"seeded-macos-registration");
 const base=path.join(f.root,"private-dispatch-handlers");exact(base);
 for(const mode of ["Editor","Terminal"]){const h=s.handlers[mode],win=process.platform==="win32";assert.equal(h.program,path.join(base,"Fixture"+mode+(win?".exe":"")));assert.equal(h.receipt,path.join(base,mode+".json"));assert.match(h.nonce,/^[a-f0-9]{48}$/);exact(h.program,false);assert.equal(hash(h.program),h.sha256)}
 return s;
}
export async function runDesktopExternal({api,dom,until,repo,out,record,runtime}){
 const f=scope();assert.equal(norm(repo),norm(f.repo));assert.equal(process.env.GE_FROZEN_DESKTOP_RUNTIME,"1");
 const instrumentation=JSON.parse(readFileSync(path.join(out,"test-instrumentation.json"),"utf8"));
 verifyDesktopInstrumentation(out,instrumentation);const provenance=JSON.parse(readFileSync(path.join(out,"frozen-desktop-provenance.json"),"utf8"));assert.equal(provenance.scenario,scenario);
 assert.equal(runtime.pid,Number(process.env.GE_NATIVE_PID));assert.equal(runtime.sha256,provenance.historicalBuild.binarySha256);assert.equal(runtime.listener,"127.0.0.1:4444");
 const s=readSeed(f),h=s.handlers;
 for(const mode of ["Editor","Terminal"])assert.ok(!existsSync(h[mode].receipt));
 const guard=()=>{scope();assert.deepEqual(readSeed(f),s);assert.deepEqual(fixtureSnapshot(repo,"e2e-file.txt"),s.snapshot)};
 guard();
 const resolved=await api("POST","/execute/async",{script:"const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",args:[]});assertExactIsolatedProfile(f.root,f.profile,resolved);
 const disk=()=>JSON.parse(readFileSync(path.join(f.profile,"settings.json"),"utf8")).settings;
 const click=createNativeClick({api,dom,until,guard,label:"desktop actual external dispatch"});
 const css=s=>click("css selector",s),menu=s=>click("xpath","//*[@role='menuitem' and normalize-space(.)="+JSON.stringify(s)+"]");
 const text=s=>click("xpath","//button[normalize-space(.)="+JSON.stringify(s)+"]");
 const option=s=>click("xpath","//*[@data-slot='select-item' and normalize-space(.)="+JSON.stringify(s)+"]");
 const shot=async(name)=>writeFileSync(path.join(out,name+".png"),decodeScreenshot(await api("GET","/screenshot")));
 const field=async(sel,value)=>{
  const id=await css(sel);await api("POST","/element/"+id+"/value",{text:value,value:[...value]});
  await until(()=>dom("return document.querySelector(arguments[0])?.value===arguments[1]",[sel,value]),"exact actual settings input");
 };
 const repos=async()=>{
  await css('[data-work-tab="repositories"]');await until(()=>dom("return document.querySelector('[data-work-tab=repositories]')?.getAttribute('aria-selected')==='true'"),"actual Repositories");
 };
 await repos();
 if(process.platform==="win32"){
  const proof=await openWindowsFreshRepo({api,dom,until,click,repo,out,profile:f.profile,guard});
  assert.equal(proof.registrationMode,s.registrationMode);
  record("GE-REP-006","actual Windows fresh native picker precondition registers exact checkout without seeded profile",proof);
  await repos();
 }
 assert.notEqual(disk().externalEditor,h.Editor.program);assert.ok(!disk().terminalCommand?.includes(h.Terminal.program));
 await css('button[aria-label="More repository actions"]');await menu("Settings");
 await until(()=>dom("return document.querySelector('[data-work-tab=settings]')?.getAttribute('aria-selected')==='true'"),"actual Settings selected");
 await css('nav[aria-label="Settings sections"] button[data-rail-item="editor"]');
 await css("#editor-select");await option("Custom…");await field("#external-editor",h.Editor.program);await text("Save changes");
 await until(()=>disk().externalEditor===h.Editor.program&&disk().externalEditorName==="FixtureEditor","exact actual saved custom editor");
 await css('nav[aria-label="Settings sections"] button[data-rail-item="terminal"]');
 await css("#terminal-select");await option("Custom command…");
 const command='"'+h.Terminal.program+'" --fixture-target "{path}"';assert.ok(!h.Terminal.program.includes('"'));
 await field("#custom-terminal-command",command);await text("Save changes");
 await until(()=>disk().terminal==="custom-command"&&disk().terminalCommand===command,"exact actual saved shell-free terminal command");
 assert.ok(!existsSync(h.Editor.receipt)&&!existsSync(h.Terminal.receipt));guard();await shot("desktop-external-settings");
 await repos();
 const rows=await until(async()=>{const p=await dom("return [...document.querySelectorAll('#repo-list-listbox [data-repo-path]')].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.repoPath)");return p.length===1&&norm(p[0])===norm(repo)&&p},"exact unique fixture row");
 const action="[data-repo-path="+JSON.stringify(rows[0])+"] button[aria-label=\"Actions for FixtureCheckout\"]";
 const receipts={};
 for(const [mode,label] of [["Editor","Open in FixtureEditor"],["Terminal","Open in terminal"]]){
  assert.ok(!existsSync(h[mode].receipt));guard();
  await css(action);await menu(label);
  const v=await until(()=>{if(!existsSync(h[mode].receipt))return false;exact(h[mode].receipt,false);try{return JSON.parse(readFileSync(h[mode].receipt,"utf8"))}catch(e){if(e instanceof SyntaxError)return false;throw e}},"actual child receipt "+mode);
  const expected={mode,repo,program:h[mode].program,nonce:h[mode].nonce,parentPid:runtime.pid,nativeWindowsIdentity:process.platform==="win32",nativeWindowsObserver:{program:h[mode].program,nonce:h[mode].nonce,sha256:h[mode].sha256,roots:process.platform==="win32"?[f.root,realpathSync.native(f.root)]:[]}};
  const checks=dispatchReceiptChecks(v,expected);
  assert.equal(Object.values(checks).every(Boolean),true,"exact child receipt mismatch: "+JSON.stringify({checks,actual:v,expected}));
  const resolvePath=process.platform==="win32"?realpathSync.native:realpathSync;
  const actualProgram=resolvePath(v.executable),actualRepo=resolvePath(v.argv[mode==="Editor"?0:1]);
  assert.equal(norm(actualProgram),norm(resolvePath(h[mode].program)));
  assert.equal(norm(actualRepo),norm(resolvePath(repo)));
  if(mode==="Terminal")assert.equal(norm(resolvePath(v.cwd)),norm(resolvePath(repo)));
  receipts[mode]=v;guard();await shot("desktop-external-"+mode.toLowerCase());
  record("GE-REP-006","actual native repository menu launches configured private synthetic "+mode.toLowerCase()+" with exact checkout argument"+(mode==="Terminal"?" and cwd":""),{receipt:v,programSha256:h[mode].sha256,fixtureSeededRegistrationOnly:s.seededRegistrationOnly,registrationMode:s.registrationMode,gitUnchanged:true,syntheticExternalHandlers:true,noRealIdeOrTerminalClaim:true,explorerNotClaimed:true});
 }
 assert.notEqual(receipts.Editor.pid,receipts.Terminal.pid);assert.deepEqual(readSeed(f).snapshot,s.snapshot);guard();
 writeFileSync(path.join(out,"desktop-external-receipts.json"),JSON.stringify(receipts,null,2)+"\n");
 writeFileSync(path.join(out,"desktop-external-guard-report.json"),JSON.stringify({beforeGit:s.snapshot,afterGit:fixtureSnapshot(repo,"e2e-file.txt"),seededRegistrationOnly:s.seededRegistrationOnly,registrationMode:s.registrationMode,receiptsAbsentBeforeConfiguration:true,runtime,programs:Object.fromEntries(Object.entries(h).map(([key,x])=>[key,{path:x.program,sha256:x.sha256,nonce:x.nonce}]))},null,2)+"\n");
}
async function runHosted(){
 const f=scope(),out=process.env.GE_E2E_OUTPUT_DIR,i=sourceIdentity(),platform=process.platform==="win32"?"windows":"macos";
 const runtime=JSON.parse(readFileSync(path.join(out,platform==="windows"?"runtime-identity.json":"runtime-identity-seeded.json"),"utf8"));
 assert.equal(runtime.pid,Number(process.env.GE_NATIVE_PID));assert.ok(Number.isSafeInteger(runtime.pid)&&runtime.pid>0);assert.equal(runtime.listener,"127.0.0.1:4444");
 if(platform==="windows"){assert.equal(norm(runtime.path),norm(process.env.GE_NATIVE_BIN));assert.equal(norm(runtime.profile),norm(f.profile))}
 else {const id=readFileSync(path.join(out,"test-webview-id.txt"),"utf8").trim();assert.match(id,/^[0-9a-f]{32}$/);assert.equal(id,process.env.GE_NATIVE_WEBVIEW_ID);const log=readFileSync(path.join(out,"app-seeded.log"),"utf8").split(/\r?\n/);assert.ok(log.includes("GE_NATIVE_RUNTIME_PROFILE_APPLIED="+f.profile)&&log.includes("GE_NATIVE_WEBVIEW_ID_APPLIED="+id))}
 const report={schemaVersion:1,platform,layer:"native",scenario,scope:"actual native user menu dispatch into disposable synthetic child only; no real IDE, Explorer, signed or physical proof",sourceSha:i.sourceSha,sourceTree:i.sourceTree,sourceIdentity:i,githubRunId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,runtime,checks:[]};
 let session;
 const call=async(method,endpoint,body)=>{
  const r=await fetch("http://127.0.0.1:4444"+endpoint,{method,headers:{"content-type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(35000)});
  if(r.status===204)return null;const j=await r.json();assert.ok(r.ok&&!j.value?.error,JSON.stringify(j.value));return j.value;
 };
 const api=(m,e,b)=>call(m,"/session/"+session+e,b);
 const until=async(fn,label,timeout=35000)=>{const deadline=Date.now()+timeout;let last;while(Date.now()<deadline){try{const v=await fn();if(v)return v}catch(e){last=e}await delay(150)}throw Error("Timed out "+label+(last?": "+last.message:""))};
 try{
  await until(async()=>(await call("GET","/status"))?.ready,"actual embedded driver",120000);
  const init=await call("POST","/session",{capabilities:{alwaysMatch:{browserName:"tauri","wdio:tauriServiceOptions":{windowLabel:"main"}}}});assert.ok(init.sessionId);session=init.sessionId;
  const dom=(script,args=[])=>api("POST","/execute/sync",{script,args});
  await until(()=>dom("return Boolean(window.__TAURI_INTERNALS__)&&document.readyState==='complete'"),"actual native WebView",120000);
  await runDesktopExternal({api,dom,until,repo:f.repo,out,runtime,record:(id,name,details)=>report.checks.push({id,name,details,result:"passed"})});
  report.outcome="subchecks-passed";
 }catch(e){report.outcome="failed";report.error=String(e.message);console.error(e);process.exitCode=1;if(session){try{writeFileSync(path.join(out,"desktop-external-failure.png"),decodeScreenshot(await api("GET","/screenshot")))}catch{}}}
 finally{if(session)await call("DELETE","/session/"+session).catch(()=>{});writeFileSync(path.join(out,"desktop-external-evidence.json"),JSON.stringify(report,null,2)+"\n")}
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(fileURLToPath(import.meta.url))){
 assert.ok(["seed","run"].includes(process.argv[2]));
 if(process.argv[2]==="seed")seedDesktopExternal();else await runHosted();
}
