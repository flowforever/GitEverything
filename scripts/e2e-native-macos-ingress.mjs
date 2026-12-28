// Fresh actual Mac open/scan/clone only. No seeded recents or repeated Git
// Stage/Commit. Capability failure means no native picker admission.
import assert from "node:assert/strict";
import path from "node:path";
import {existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,writeFileSync} from "node:fs";
import {createNativeClick} from "./e2e-native-click.mjs";
import {fixtureSnapshot} from "./e2e-native-git-gap-fixtures.mjs";
import {seedAutoScan} from "./e2e-native-auto-scan.mjs";
import {testNativeClone} from "./e2e-native-clone.mjs";
import {assertMacRepoRuntime} from "./e2e-native-macos-clone-scope.mjs";
import {prepareMacPicker} from "./e2e-native-macos-picker.mjs";
export function exactMacPaths(a,b){return Array.isArray(a)&&a.every(v=>typeof v==="string"&&path.isAbsolute(v)&&path.normalize(v)===v)&&new Set(a).size===a.length&&JSON.stringify([...a].sort())===JSON.stringify([...b].sort());}
export async function runMacIngress({api,dom,until,repo,out,record}){
 const root=assertMacRepoRuntime(process.env,process.platform,"desktop-repo-ingress-macos","fresh"),profile=process.env.GE_NATIVE_PROFILE;
 const invalid=path.join(root,"home/FixtureNonRepository"),sentinel=path.join(invalid,"sentinel.txt"),contents="protected non-repository fixture\n";
 assert.equal(repo,path.join(root,"home/FixtureCheckout"));assert.ok(!existsSync(invalid));mkdirSync(invalid);writeFileSync(sentinel,contents);
 const before=fixtureSnapshot(repo,"e2e-file.txt");assert.equal(before.branch,"main");assert.equal(before.status," M e2e-file.txt");assert.equal(before.bytes,"base\nchanged\n");
 const guard=()=>{
  assertMacRepoRuntime(process.env,process.platform,"desktop-repo-ingress-macos","fresh");
  assert.equal(realpathSync(invalid),invalid);assert.ok(!lstatSync(invalid).isSymbolicLink());
  assert.deepEqual(readdirSync(invalid),["sentinel.txt"]);assert.ok(!lstatSync(sentinel).isSymbolicLink());assert.equal(readFileSync(sentinel,"utf8"),contents);
  assert.deepEqual(fixtureSnapshot(repo,"e2e-file.txt"),before);
 };
 const click=createNativeClick({api,dom,until,guard,label:"Mac fresh native repository ingress"});
 const text=s=>click("xpath","//button[normalize-space(.)="+JSON.stringify(s)+"]"),css=s=>click("css selector",s);
 const paths=()=>{const file=path.join(profile,"settings.json");if(!existsSync(file))return [];assert.equal(realpathSync(file),file);const st=lstatSync(file);assert.ok(st.isFile()&&!st.isSymbolicLink());return (JSON.parse(readFileSync(file,"utf8")).settings?.recentRepos??[]).map(x=>x.path);};
 const tabs=()=>dom("return [...document.querySelectorAll('[data-work-tab][role=tab]')].map(n=>n.dataset.workTab)");
 const selected=()=>dom("return [...document.querySelectorAll('[data-work-tab][role=tab][aria-selected=true]')].map(n=>n.dataset.workTab)");
 const key=JSON.stringify(["repository",repo]),repoTab="[data-work-tab="+JSON.stringify(key)+"]";
 const shot=async name=>{const png=Buffer.from(await api("GET","/screenshot"),"base64");assert.ok(png.length>1000&&png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));writeFileSync(path.join(out,name+".png"),png);};
 const picker=prepareMacPicker(root,out);
 async function choose(mode){guard();const opening=text(mode.startsWith("scan-")?"Auto Scan":"Open repository");opening.catch(()=>{});const proof=await picker(mode);await opening;guard();return proof;}
 await css('[data-work-tab="repositories"]');await until(()=>dom("return document.querySelector('[data-work-tab=repositories]')?.getAttribute('aria-selected')==='true'"),"actual fresh Repositories");
 assert.ok(exactMacPaths(paths(),[]));const originalTabs=await tabs();
 await choose("open-cancel");assert.ok(exactMacPaths(paths(),[]));assert.deepEqual(await tabs(),originalTabs);
 await choose("open-invalid");await until(()=>dom(`return [...document.querySelectorAll('[data-sonner-toast]')].some(n=>n.getClientRects().length>0&&n.innerText.includes(${JSON.stringify(invalid+" is not a git repository.")}))`),"actual exact invalid folder refusal");
 assert.ok(exactMacPaths(paths(),[]));assert.deepEqual(await tabs(),originalTabs);guard();await shot("mac-open-invalid");
 await choose("open-valid");await until(async()=>exactMacPaths(paths(),[repo])&&JSON.stringify(await selected())===JSON.stringify([key])&&await dom("return !!document.querySelector('[data-row=\\\"unstaged:e2e-file.txt\\\"]')"),"actual valid native folder registered exact checkout");
 guard();assert.deepEqual(new Set(await tabs()),new Set([...originalTabs,key]));await shot("mac-open-valid");
 record("GE-REP-001","actual Mac native folder cancel invalid refusal and valid exact checkout",{repo,branch:"main",head:before.head,noInvalidRecent:true,noGitWrites:true,nativePicker:true});
 const f=seedAutoScan(path.join(root,"home"),repo),scanGuard=()=>{guard();f.guard();};
 await css('[data-work-tab="repositories"]');await until(()=>dom("return document.querySelector('[data-work-tab=repositories]')?.getAttribute('aria-selected')==='true'"),"Repositories active");
 const priorTabs=await tabs();assert.ok(exactMacPaths(paths(),[repo]));
 await choose("scan-cancel");scanGuard();assert.ok(exactMacPaths(paths(),[repo]));assert.deepEqual(await tabs(),priorTabs);
 await choose("scan-select");const dialog='[data-slot="dialog-content"][data-open]';
 await until(()=>dom("const d=document.querySelector(arguments[0]);return d?.innerText.includes('Auto Scan results')&&d.innerText.includes('Available to add: 2')",[dialog]),"exact two main scan results");
 const cb=n=>dialog+" [role=checkbox][aria-label="+JSON.stringify(n)+"]",first="FixtureScanAlpha · FixtureScanAlpha",nested="FixtureScanNested · FixtureScanAlpha/FixtureScanNested";
 await until(()=>dom("return document.querySelectorAll(arguments[0]).length===1&&document.querySelectorAll(arguments[1]).length===1",[cb(first),cb(nested)]),"exact two scan checkboxes");
 assert.ok(exactMacPaths(paths(),[repo]));await shot("mac-autoscan-preview");scanGuard();
 await css(cb(nested));await text("Add selected (1)");await until(()=>exactMacPaths(paths(),[repo,f.nested]),"only selected nested main registered");assert.deepEqual(await tabs(),priorTabs);scanGuard();await shot("mac-autoscan-selected");
 record("GE-REP-002","actual Mac Auto Scan cancels then selects exact parent and adds only selected nested main",{nested:f.nested,notAdded:f.first,linkedExcluded:true,bareExcluded:true,noNewTabs:true,gitUnchanged:true});
 await text("Add all (1)");await until(()=>exactMacPaths(paths(),[repo,f.nested,f.first]),"remaining exact main registration");assert.deepEqual(await tabs(),priorTabs);scanGuard();await text("Done");await choose("scan-rescan");
 await until(()=>dom("const d=document.querySelector(arguments[0]);return d?.innerText.includes('No new repositories to add.')",[dialog]),"duplicate rescan no new repositories");
 assert.ok(exactMacPaths(paths(),[repo,f.nested,f.first]));assert.deepEqual(await tabs(),priorTabs);scanGuard();await shot("mac-autoscan-no-duplicates");
 record("GE-REP-002","actual Mac Auto Scan remaining batch and duplicate rescan preserves linked/bare/nonGit and original tabs",{paths:[f.first,f.nested],noDuplicates:true,noGitWrites:true,noNewTabs:true});
 await text("Done");scanGuard();await css(repoTab);await until(async()=>JSON.stringify(await selected())===JSON.stringify([key]),"actual original fixture repo selected before clone");scanGuard();
 await testNativeClone({api,dom,until,repo,out,record});scanGuard();
}
