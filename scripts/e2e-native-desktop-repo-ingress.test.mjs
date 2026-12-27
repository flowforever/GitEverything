import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {exactPathSet,exactRepoAndRow,assertIngressRuntime,validateRestartBoundary,verifyCloseProof,norm} from "./e2e-native-desktop-repo-ingress.mjs";
test("exact Windows paths only, aliases normalize separator/case but reject wrong sibling or duplicate",()=>{
 const expected=["C:\\fixture\\Fixture Checkout","C:\\fixture\\Repo"];
 assert.ok(exactPathSet(["c:/fixture/repo","c:/fixture/fixture checkout"],expected));
 for(const invalid of [["C:/fixture/repo","C:/fixture/Repo"],["C:/fixture/repo"],["C:/fixture/Repo","C:/fixture/Fixture Checkout2"],["../Fixture Checkout","C:/fixture/Repo"],[null,"C:/fixture/Repo"]])assert.equal(exactPathSet(invalid,expected),false);
});
test("actual selected unique checkout and exact dirty row required",()=>{
 const repo="C:\\fixture\\FixtureCheckout",t=JSON.stringify(["repository",norm(repo)]);
 const ok={selected:[t],repoTabs:1,rows:["unstaged:e2e-file.txt"]};
 assert.ok(exactRepoAndRow(ok,repo));
 for(const bad of [{...ok,selected:[t,t]},{...ok,selected:["repositories"]},{...ok,repoTabs:2},{...ok,rows:["unstaged:other.txt"]},{...ok,rows:[]}])assert.equal(exactRepoAndRow(bad,repo),false);
});
test("restart requires exact same source/tree/run/attempt/profile/binary/Git and unique changed PID with both first-phase assertions",()=>{
 const before={schemaVersion:1,phase:"before",sourceSha:"a",sourceTree:"b",githubRunId:"1",attempt:"1",profile:"p",binarySha256:"g",pid:11,git:{head:"h",bytes:"before"},outcome:"subchecks-passed",checks:[{name:"fresh actual native picker registers exact checkout"},{name:"actual close-to-tray off persisted before native close"}]};
 const after={...before,phase:"after",pid:12};
 validateRestartBoundary(before,after);
 for(const [field,value] of Object.entries({sourceSha:"c",sourceTree:"d",githubRunId:"2",attempt:"2",profile:"q",binarySha256:"other",pid:11,git:{head:"h",bytes:"mutated"}}))assert.throws(()=>validateRestartBoundary(before,{...after,[field]:value}));
 for(const bad of [{...before,outcome:"failed"},{...before,checks:[]},{...before,checks:[...before.checks,before.checks[0]]}])assert.throws(()=>validateRestartBoundary(bad,after));
});
test("native close must be same original PID/owned HWND and graceful observed exit, no surviving process/listener",()=>{
 const p={pid:5},close={pid:5,hwnd:18,operation:"native CloseMainWindow (WM_CLOSE)",graceful:true,exitCode:0,remainingProcessCount:0,remainingListenerCount:0};
 verifyCloseProof(close,p);
 for(const [k,v] of Object.entries({pid:6,hwnd:0,operation:"kill",graceful:false,exitCode:1,remainingProcessCount:1,remainingListenerCount:1}))assert.throws(()=>verifyCloseProof({...close,[k]:v},p));
});
test("ordinary environment and non-hosted input fail closed without launching anything",()=>{
 assert.throws(()=>assertIngressRuntime({}, "linux"));
 assert.throws(()=>assertIngressRuntime({}, "win32"));
 assert.throws(()=>assertIngressRuntime({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"self-hosted"},"win32"));
});
test("Windows picker added modes remain fixed path/title/scope with native ownership, launcher has no seeded registration or core commit runner",()=>{
 const picker=readFileSync(new URL("./e2e-native-picker-windows.ps1",import.meta.url),"utf8");
 const launcher=readFileSync(new URL("./e2e-native-windows-repo-ingress.ps1",import.meta.url),"utf8");
 for(const exact of ["desktop-repo-ingress","Choose a folder to scan for Git repositories","FixtureScanParent","ExpectedTitle","GE_NATIVE_SCAN_PICKER_MODE","GetDlgCtrlID(child)==id","ProcessId(dialog)==pid","ReadFolderText","IsExactChild(dialog,button,pid,1"])assert.ok(picker.includes(exact),exact);
 for(const exact of ["e2e-native-frozen-desktop.py stage windows","CloseMainWindow()","WaitForExit(30000)","Fixture-Listeners","Launch before","Launch after","ingress-native-close.json","GE_NATIVE_RUNTIME_PROFILE_APPLIED="])assert.ok(launcher.includes(exact),exact);
 assert.ok(!launcher.includes("recentRepos"));assert.ok(!launcher.includes("e2e-native-windows.mjs"));
});
