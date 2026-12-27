import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,realpathSync,rmSync,readdirSync} from "node:fs";
import os from "node:os";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {validateDispatchReceipt,pythonHelper,csharpHelper,prepareExternalRegistration} from "./e2e-native-desktop-external-dispatch.mjs";
const nonce="1".repeat(48);
test("Windows exact direct child receipts reject wrong parent, executable, cwd, target, duplicate arguments and nonce",()=>{
 const fixture={mode:"Terminal",repo:"C:\\fixture\\Repo With Space",program:"C:\\fixture\\FixtureTerminal.exe",nonce,parentPid:42,platform:"win32"};
 const ok={argv:["--fixture-target","c:/fixture/repo with space"],cwd:"C:\\Fixture\\Repo With Space",executable:"C:/fixture/FixtureTerminal.exe",nonce,parentPid:42,pid:43};
 assert.ok(validateDispatchReceipt(ok,fixture));
 for(const [field,value] of Object.entries({argv:["--fixture-target","C:/fixture/Other Repo"],cwd:"C:/fixture/Other Repo",executable:"C:/fixture/Other.exe",nonce:"0".repeat(48),parentPid:41,pid:42}))assert.equal(validateDispatchReceipt({...ok,[field]:value},fixture),false);
 assert.equal(validateDispatchReceipt({...ok,argv:[...ok.argv,"extra"]},fixture),false);
 assert.equal(validateDispatchReceipt({...ok,unknown:true},fixture),false);
 assert.ok(validateDispatchReceipt({...ok,argv:[fixture.repo]},{...fixture,mode:"Editor"}));
 assert.equal(validateDispatchReceipt({...ok,argv:[fixture.repo,"extra"]},{...fixture,mode:"Editor"}),false);
});
test("Unix executable fixture actually records exact child argv/cwd/parent PID and refuses duplicate receipt, not native product proof",{skip:process.platform==="win32"},()=>{
 const root=realpathSync(mkdtempSync(path.join(os.tmpdir(),"ge-private-dispatch-")));
 try{
  const dir=path.join(root,"fixture path Ω"),program=path.join(root,"FixtureTerminal"),receipt=path.join(root,"receipt.json");mkdirSync(dir);
  const interpreter=spawnSync("python3",["-c","import sys;print(sys.executable)"],{encoding:"utf8",timeout:10000});assert.equal(interpreter.status,0,interpreter.stderr);
  const python=realpathSync(interpreter.stdout.trim());writeFileSync(program,pythonHelper({python,receipt,nonce}),{flag:"wx",mode:0o700});
  const r=spawnSync(program,["--fixture-target",dir],{cwd:dir,encoding:"utf8",timeout:10000});assert.equal(r.status,0,r.stderr);
  const bytes=readFileSync(receipt,"utf8"),value=JSON.parse(bytes);
  assert.ok(validateDispatchReceipt(value,{mode:"Terminal",repo:dir,program,nonce,parentPid:process.pid,platform:"darwin"}));
  const duplicate=spawnSync(program,["--fixture-target",dir],{cwd:dir,encoding:"utf8",timeout:10000});assert.notEqual(duplicate.status,0);
  assert.equal(readFileSync(receipt,"utf8"),bytes);
  assert.throws(()=>pythonHelper({python:"/a bad/python3",receipt,nonce}));
 }finally{rmSync(root,{recursive:true,force:true})}
});
test("Windows helper is real fixed native process parent and exclusive receipt, not cmd batch shim",()=>{
 const code=csharpHelper("C:\\fixture path\\receipt.json",nonce);
 for(const required of ["CreateToolhelp32Snapshot","Process32FirstW","Process32NextW","Process.GetCurrentProcess()","MainModule.FileName","FileMode.CreateNew","Directory.GetCurrentDirectory()","C:\\\\fixture path\\\\receipt.json",nonce])assert.ok(code.includes(required),required);
 assert.ok(!code.includes("cmd.exe")&&!code.includes("Process.Start"));
 const win="C:\\fixture\\repo";assert.equal(validateDispatchReceipt({argv:[win],cwd:"C:\\fixture",executable:"C:\\fixture\\Editor.exe",nonce,pid:12,parentPid:8},{mode:"Editor",repo:win,program:"C:\\fixture\\Editor.exe",nonce,parentPid:9,platform:"win32"}),false);
});

test("Windows actual compiler and disposable native child receipt, no application/UI claim",{skip:process.platform!=="win32"},()=>{
 const root=realpathSync(mkdtempSync(path.join(os.tmpdir(),"ge-private-dispatch-")));
 try{
 const dir=path.join(root,"fixture path Ω"),program=path.join(root,"FixtureTerminal.exe"),receipt=path.join(root,"receipt.json"),src=path.join(root,"fixture.cs");mkdirSync(dir);
 writeFileSync(src,csharpHelper(receipt,nonce),{flag:"wx"});const compiler=path.join(process.env.WINDIR,"Microsoft.NET","Framework64","v4.0.30319","csc.exe");
 const compile=spawnSync(compiler,["/nologo","/target:exe","/out:"+program,src],{encoding:"utf8",timeout:30000,windowsHide:true});assert.equal(compile.status,0,compile.stdout+compile.stderr);
 const r=spawnSync(program,["--fixture-target",dir],{cwd:dir,encoding:"utf8",timeout:10000,windowsHide:true});assert.equal(r.status,0,r.stderr);
 const bytes=readFileSync(receipt,"utf8"),v=JSON.parse(bytes);assert.ok(validateDispatchReceipt(v,{mode:"Terminal",repo:dir,program,nonce,parentPid:process.pid,platform:"win32"}));
 const duplicate=spawnSync(program,["--fixture-target",dir],{cwd:dir,encoding:"utf8",timeout:10000,windowsHide:true});assert.notEqual(duplicate.status,0);assert.equal(readFileSync(receipt,"utf8"),bytes);
 }finally{rmSync(root,{recursive:true,force:true})}
});

test("frozen Windows registration seed leaves profile completely empty; Mac seed limited to registration; nonempty rejected",()=>{
 const root=realpathSync(mkdtempSync(path.join(os.tmpdir(),"ge-external-registration-")));
 try{const win=path.join(root,"win"),mac=path.join(root,"mac"),repo=path.join(root,"FixtureCheckout");mkdirSync(win);mkdirSync(mac);
 assert.deepEqual(prepareExternalRegistration({profile:win,repo,platform:"win32"}),{registrationMode:"actual-windows-native-picker",seededRegistrationOnly:false});assert.deepEqual(readdirSync(win),[]);
 assert.deepEqual(prepareExternalRegistration({profile:mac,repo,platform:"darwin"}),{registrationMode:"seeded-macos-registration",seededRegistrationOnly:true});
 assert.deepEqual(JSON.parse(readFileSync(path.join(mac,"settings.json"),"utf8")).settings.recentRepos.map(x=>x.path),[repo]);
 writeFileSync(path.join(win,"unrelated"),"not empty");assert.throws(()=>prepareExternalRegistration({profile:win,repo,platform:"win32"}));
 }finally{rmSync(root,{recursive:true,force:true})}
});
