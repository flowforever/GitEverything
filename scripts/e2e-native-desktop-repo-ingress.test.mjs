import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {exactPathSet,exactRepoAndRow,assertIngressRuntime,norm} from "./e2e-native-desktop-repo-ingress.mjs";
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
test("ordinary environment and non-hosted input fail closed without launching anything",()=>{
 assert.throws(()=>assertIngressRuntime({}, "linux"));
 assert.throws(()=>assertIngressRuntime({}, "win32"));
 assert.throws(()=>assertIngressRuntime({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"self-hosted"},"win32"));
});
test("Windows picker added modes remain fixed path/title/scope with native ownership, launcher has no seeded registration or core commit runner",()=>{
 const picker=readFileSync(new URL("./e2e-native-picker-windows.ps1",import.meta.url),"utf8");
 const launcher=readFileSync(new URL("./e2e-native-windows-repo-ingress.ps1",import.meta.url),"utf8");
 for(const exact of ["desktop-repo-ingress","Choose a folder to scan for Git repositories","FixtureScanParent","ExpectedTitle","GE_NATIVE_SCAN_PICKER_MODE","GetDlgCtrlID(child)==id","ProcessId(dialog)==pid","ReadFolderText","IsExactChild(dialog,button,pid,1"])assert.ok(picker.includes(exact),exact);
 for(const exact of ["e2e-native-frozen-desktop.py stage windows","Fixture-Listeners","Launch fresh","verify-profile-marker","Frozen producer requires completely empty profile","Frozen producer requires new WebView2 data folder"])assert.ok(launcher.includes(exact),exact);
 assert.ok(!launcher.includes("Launch after")&&!launcher.includes("CloseMainWindow")&&!launcher.includes("recentRepos"));assert.ok(!launcher.includes("e2e-native-windows.mjs"));
});
