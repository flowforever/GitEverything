import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {validateMacSortPassive} from "./e2e-native-macos-sort-passive.mjs";
const p={operation:"passive exact sort popup observation only",pid:123,existingAXGrant:false,ownedWindows:[{windowID:4,layer:0,x:0,y:0,width:1280,height:800}],nodes:[],examinedNodes:0,boundedTruncation:false,foreignNodeRejected:false,inputPosted:false,permissionsChanged:false,caseCredit:false};
test("passive result cannot assert actual input, test credit, wrong process or ungranted AX data",()=>{
 validateMacSortPassive(p,123);
 for(const bad of [{pid:124},{inputPosted:true},{caseCredit:true},{permissionsChanged:true},{examinedNodes:1},{nodes:[{role:"AXMenu"}]},{ownedWindows:[]}])assert.throws(()=>validateMacSortPassive({...p,...bad},123));
 const granted={...p,existingAXGrant:true,examinedNodes:1,nodes:[{role:"AXMenuItem",exactTitle:"Oldest HEAD first"}]};
 validateMacSortPassive(granted,123);assert.throws(()=>validateMacSortPassive({...granted,nodes:[{role:"AXMenuItem",exactTitle:"other"}]},123));
});
test("native probe has read-only exact foreground/owner guards and no AX write or event post",()=>{
 const s=readFileSync(new URL("../test/e2e/native/macos-sort-passive.swift",import.meta.url),"utf8");
 for(const needle of ["GE_NATIVE_MAC_SORT_PASSIVE_ONLY","GITHUB_REF","GITHUB_EVENT_NAME","GE_FROZEN_DESKTOP_RUNTIME","AXIsProcessTrusted()","AXUIElementGetPid","owner==pid","frontmostApplication?.processIdentifier==pid","AXUIElementCopyAttributeValue","AXUIElementCreateApplication(pid)","visited<40","children.count>16"])assert.ok(s.includes(needle),needle);
 assert.doesNotMatch(s,/AXIsProcessTrustedWithOptions|AXUIElementPerformAction|AXUIElementSetAttributeValue|CGEvent\(|\.postToPid\(|AXUIElementCreateSystemWide|\.activate\(/);
 const wrapper=readFileSync(new URL("./e2e-native-macos-sort-passive.mjs",import.meta.url),"utf8");
 for(const n of ["GE_NATIVE_MAC_SORT_PASSIVE_ONLY","GITHUB_REF","GITHUB_EVENT_NAME","GE_FROZEN_DESKTOP_RUNTIME"])assert.ok(wrapper.includes(n),n);
 const driver=readFileSync(new URL("./e2e-native-desktop-global-worktrees.mjs",import.meta.url),"utf8");
 assert.match(driver,/GE_NATIVE_MAC_SORT_PASSIVE_ONLY==="1"/);
 assert.match(driver,/throw Error\("Mac native sort diagnostic only: no key dispatch, no Case credit/);
});
