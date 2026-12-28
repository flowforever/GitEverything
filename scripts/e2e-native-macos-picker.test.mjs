import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {validateMacPickerProof,MODES} from "./e2e-native-macos-picker.mjs";
import {exactMacPaths} from "./e2e-native-macos-ingress.mjs";
test("owned chooser proof binds fixed mode/title/PID/path and actual closed state; no permissions altered",()=>{
 const root="/private/tmp/ge-native-mac.abcdef",pid=81;
 for(const mode of MODES){
  const scan=mode.startsWith("scan-");
  const p={operation:"owned native Mac folder chooser",mode,pid,title:scan?"Choose a folder to scan for Git repositories":"Open repository",selected:mode.endsWith("-cancel")?null:root+"/home/"+(scan?"FixtureScanParent":mode==="open-invalid"?"FixtureNonRepository":"FixtureCheckout"),existingAXGrant:true,existingEventGrant:true,closed:true,selectionWitnessCount:mode.endsWith("-cancel")?0:1,verifiedImmediatelyBeforeOpen:!mode.endsWith("-cancel"),selectionCollectionVerified:!mode.endsWith("-cancel"),selectionWitnesses:[],permissionsChanged:false,globalInputPosted:false,focusForced:false};
  if(p.selected!==null)p.selectionWitnesses=[{source:"selected-descendant",path:p.selected,actualSelected:true}];
  assert.equal(validateMacPickerProof(p,mode,pid,root),p);
  // Exact panel current URL cannot mask a foreign selected item, and
  // multiple selected rows are always ambiguous even if one is correct.
  for(const witnesses of [
    [{source:"panel-current-directory",path:p.selected,actualSelected:false}],
    [{source:"selected-descendant",path:root+"/home/foreign",actualSelected:true}],
    [{source:"panel-current-directory",path:p.selected,actualSelected:false},{source:"selected-descendant",path:root+"/home/foreign",actualSelected:true}],
    [{source:"selected-descendant",path:p.selected,actualSelected:true},{source:"selected-descendant",path:root+"/home/foreign",actualSelected:true}],
    [{source:"selected-descendant",path:p.selected,actualSelected:false}],
  ])assert.throws(()=>validateMacPickerProof({...p,selectionWitnesses:witnesses},mode,pid,root));
  for(const bad of [{pid:pid+1},{title:"foreign"},{selected:"/user/data"},{closed:false},{existingAXGrant:false},{existingEventGrant:false},{permissionsChanged:true},{globalInputPosted:true},{focusForced:true},{verifiedImmediatelyBeforeOpen:mode.endsWith("-cancel")},{selectionCollectionVerified:mode.endsWith("-cancel")},{selectionWitnessCount:2},{selectionWitnessCount:mode.endsWith("-cancel")?1:0},{unexpected:true}])assert.throws(()=>validateMacPickerProof({...p,...bad},mode,pid,root));
 }
});
test("exact native fixture paths refuse duplicate alias invalid or foreign",()=>{
 const a="/private/tmp/FixtureCheckout",b="/private/tmp/FixtureScanParent/A";assert.equal(exactMacPaths([b,a],[a,b]),true);
 for(const rows of [[a,a],[a,b,"/private/tmp/notRepo"],[a,b+"/"],[a,"/private/tmp/FixtureScanParent/../A"],["FixtureCheckout",b]])assert.equal(exactMacPaths(rows,[a,b]),false);
});
test("Swift checks existing grants, exact modal owner, native selected URL before Open; no activation/global post/TCC request",()=>{
 const s=readFileSync("test/e2e/native/macos-owned-folder-picker.swift","utf8");
 assert.match(s,/AXIsProcessTrusted\(\) && CGPreflightPostEventAccess\(\)/);
 assert.match(s,/NSWorkspace\.shared\.frontmostApplication\?\.processIdentifier==pid/);assert.match(s,/AXUIElementGetPid\(n,&owner\)/);
 assert.match(s,/selected=descendants\(\[n\]\)\.filter\{!CFEqual\(\$0,n\)/);
 assert.match(s,/guard selected.count==1,let node=selected.first/);
 assert.match(s,/\["AXSelectedRows","AXSelectedChildren"\]/);assert.match(s,/rows.count==1,let only=rows.first,own\(only\),CFEqual\(only,node\)/);assert.match(s,/guard collections>0 else\{return nil\}/);
 assert.match(s,/u\.standardizedFileURL\.path==target,canonical\(u\.path\)==target/);assert.ok(s.indexOf("selectedPathWitness()==target")>s.indexOf('let openButton=button("Open"'));assert.ok(s.indexOf("selectedPathWitness()==target")<s.indexOf("press(openButton)"));
 for(const banned of ["AXIsProcessTrustedWithOptions","CGRequestPostEventAccess",".post(tap:",".activate(options:","CGEventPost("])assert.ok(!s.includes(banned),banned);
});
