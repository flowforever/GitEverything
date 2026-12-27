import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {exactManagerObservation} from "./e2e-native-desktop-file-manager.mjs";
test("exact Explorer native ownership, before absence, foreground destination, reject wrong shell/ambiguous or unknown",()=>{
 const repo="D:\\a\\_temp\\ge-native-e2e-fixture\\home\\FixtureCheckout",managerExe="C:\\Windows\\explorer.exe",appPid=12;
 const expected={phase:"before",platform:"win32",repo,managerExe,appPid};
 const before={phase:"before",observer:"ShellWindows.Document.Folder.Self.Path",appPid,foregroundPid:12,foregroundHwnd:"10",shellObserved:0,unknown:0,matches:[],noObserverNavigation:true};
 assert.ok(exactManagerObservation(before,expected));
 for(const v of [{...before,unknown:1},{...before,foregroundPid:99},{...before,matches:[{}]},{...before,noObserverNavigation:false}])assert.equal(exactManagerObservation(v,expected),false);
 const m={path:repo,ownerPid:43,ownerExe:managerExe,hwnd:"1234",className:"CabinetWClass",shellExe:managerExe,visible:true,minimized:false,foreground:true};
 const after={...before,phase:"after",foregroundPid:43,foregroundHwnd:"1234",shellObserved:1,matches:[m]};const target={...expected,phase:"after"};
 assert.ok(exactManagerObservation(after,target));
 for(const change of [{path:repo+"2"},{ownerPid:appPid},{ownerPid:99},{ownerExe:"C:\\Other.exe"},{hwnd:"9"},{className:"Browser"},{shellExe:"C:\\Other.exe"},{visible:false},{minimized:true},{foreground:false}])assert.equal(exactManagerObservation({...after,matches:[{...m,...change}]},target),false);
 assert.equal(exactManagerObservation({...after,shellObserved:2,matches:[m,m]},target),false);
 assert.equal(exactManagerObservation({...after,unknown:1},target),false);
});
test("Mac native file URL uses POSIX conversion even on Windows host",()=>{
 const u=new URL("file:///private/fixture/home/FixtureCheckout/");
 assert.throws(()=>fileURLToPath(u,{windows:true}),e=>e.code==="ERR_INVALID_FILE_URL_PATH");
 assert.equal(fileURLToPath(u,{windows:false}),"/private/fixture/home/FixtureCheckout/");
});
test("Finder AX exact path, trusted URL, native unique window and foreground only; no title, inferred path or permission request",()=>{
 const repo="/private/fixture/home/FixtureCheckout",managerExe="/System/Library/CoreServices/Finder.app/Contents/MacOS/Finder",appPid=12;
 const expected={phase:"before",platform:"darwin",repo,managerExe,appPid};
 const before={phase:"before",observer:"FinderAX",existingGrant:true,accessRequested:false,appPid,foregroundPid:12,shellObserved:0,unknown:0,matches:[],noObserverNavigation:true};
 assert.ok(exactManagerObservation(before,expected));assert.equal(exactManagerObservation({...before,existingGrant:false},expected),false);assert.equal(exactManagerObservation({...before,accessRequested:true},expected),false);
 const m={path:repo,documentURL:"file://"+repo+"/",ownerPid:43,ownerExe:managerExe,windowIDs:[17],foreground:true,visible:true};
 const after={...before,phase:"after",foregroundPid:43,shellObserved:1,matches:[m]};const target={...expected,phase:"after"};
 assert.ok(exactManagerObservation(after,target));for(const change of [{documentURL:"file:///other"},{documentURL:"https://example.invalid/"},{documentURL:repo},{windowIDs:[]},{windowIDs:[17,18]},{ownerExe:"/tmp/Finder"},{foreground:false},{visible:false}])assert.equal(exactManagerObservation({...after,matches:[{...m,...change}]},target),false);
 assert.equal(exactManagerObservation({...after,unknown:1},target),false);
});
test("native observers only query exact fixture and never invoke or navigate OS manager",()=>{
 const win=readFileSync(new URL("./e2e-native-file-manager-windows.ps1",import.meta.url),"utf8"),mac=readFileSync(new URL("./e2e-native-file-manager-macos.swift",import.meta.url),"utf8"),flow=readFileSync(new URL("./e2e-native-desktop-file-manager.mjs",import.meta.url),"utf8");
 for(const n of ["Shell.Application","$w.Document.Folder.Self.Path","GetWindowThreadProcessId","GetForegroundWindow","FixtureCheckout","Get-Item -Force -LiteralPath"])assert.ok(win.includes(n),n);
 for(const n of ["AXIsProcessTrusted()","AXUIElementCopyAttributeValue","kAXDocumentAttribute","kAXURLAttribute","com.apple.finder","CGWindowListCopyWindowInfo"])assert.ok(mac.includes(n),n);
 for(const token of [".Navigate(",".ShellExecute(","SendKeys","SetForegroundWindow","AXIsProcessTrustedWithOptions","CGRequestScreenCaptureAccess","NSAppleScript","CGEventPost","activate(options:"])assert.ok(!win.includes(token)&&!mac.includes(token),token);
 assert.ok(flow.includes('await click("xpath",menu)')&&flow.includes('guard();const afterGit=fixtureSnapshot')&&flow.includes('Exact independent OS manager destination unverified'));
});
