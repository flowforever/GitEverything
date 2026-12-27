import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {exactMenuPaths,exactMenuDefaults,menuFixturePaths} from "./e2e-native-desktop-repo-menu.mjs";
import {normalizeFixturePath as n} from "./e2e-native-app-preferences-winmac.mjs";
import {sameOrigin,otherOrigin} from "./e2e-native-repo-identity.mjs";
test("native exact menu same basename distinct checkout paths never alias siblings",()=>{
 const root=path.resolve("fake-fixture"),[a,b,c]=menuFixturePaths(root);
 assert.ok(exactMenuPaths([a,b,c],[a,b,c]));
 assert.equal(exactMenuPaths([a,b,b],[a,b,c]),false);
 assert.equal(exactMenuPaths([a,b,"relative"],[a,b,c]),false);
 const good=[{path:a},{path:b,reviewDefaultFor:sameOrigin},{path:c,reviewDefaultFor:otherOrigin}];
 assert.ok(exactMenuDefaults(good,[a,b,c],{[n(b)]:sameOrigin,[n(c)]:otherOrigin}));
 for(const wrong of [good.slice(0,2),[...good,good[1]],[{path:a,reviewDefaultFor:sameOrigin},...good.slice(1)], [good[0],good[1],{path:c}]]){
  assert.equal(exactMenuDefaults(wrong,[a,b,c],{[n(b)]:sameOrigin,[n(c)]:otherOrigin}),false);
 }
});
import os from "node:os";
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,realpathSync,rmSync} from "node:fs";
import {prepareMenuRegistration} from "./e2e-native-desktop-repo-menu.mjs";
test("Windows frozen menu preparation leaves completely empty profile; Mac registration only; no alias/default/origin preseed",()=>{
 const root=realpathSync(mkdtempSync(path.join(os.tmpdir(),"ge-menu-registration-")));
 try{const win=path.join(root,"win"),mac=path.join(root,"mac"),repo=path.join(root,"FixtureCheckout"),paths=menuFixturePaths(root);mkdirSync(win);mkdirSync(mac);
 assert.deepEqual(prepareMenuRegistration({profile:win,repo,paths,platform:"win32"}),{seededRegistrationOnly:false,registrationMode:"actual-windows-native-picker-and-scan"});assert.deepEqual(readdirSync(win),[]);
 assert.deepEqual(prepareMenuRegistration({profile:mac,repo,paths,platform:"darwin"}),{seededRegistrationOnly:true,registrationMode:"seeded-macos-registration"});
 const rows=JSON.parse(readFileSync(path.join(mac,"settings.json"),"utf8")).settings.recentRepos;assert.deepEqual(rows.map(x=>x.path),[repo,...paths]);assert.ok(rows.every(x=>!x.alias&&!x.reviewOrigin&&!x.reviewDefaultFor));
 writeFileSync(path.join(win,"unrelated"),"not empty");assert.throws(()=>prepareMenuRegistration({profile:win,repo,paths,platform:"win32"}));
 }finally{rmSync(root,{recursive:true,force:true})}
});
test("Windows identity scan mode limited to exact menu scenario, fixed native root with three main identities and linked negative",()=>{
 const ps=readFileSync(new URL("./e2e-native-picker-windows.ps1",import.meta.url),"utf8");
 for(const needle of ["$env:GE_FROZEN_DESKTOP_SCENARIO -ceq 'desktop-repo-menu' -and $scanMode -ceq 'identity'","$children = @('Alpha','Beta','Gamma','LinkedAlpha')","$gitFile = Get-Item -Force -LiteralPath (Join-Path $linked '.git')","if ($identityScan) { Get-Item -Force -LiteralPath $candidate }","$gitFile.Attributes -band [IO.FileAttributes]::ReparsePoint","$item.Attributes -band [IO.FileAttributes]::ReparsePoint","Unexpected Auto Scan root items","ReadFolderText","IsExactChild(dialog,button,pid,1"])assert.ok(ps.includes(needle),needle);
 const module=readFileSync(new URL("./e2e-native-desktop-repo-menu.mjs",import.meta.url),"utf8");
 for(const needle of ["openWindowsFreshRepo",'GE_NATIVE_SCAN_PICKER_MODE:"identity"',"Available to add: 3","Add all (3)","exactMenuPaths(disk().map(x=>x.path),[repo,...paths])","assert.deepEqual(await tabs(),originalTabs)"])assert.ok(module.includes(needle),needle);
});
