import test from "node:test";
import assert from "node:assert/strict";
import {runCurrentApp008,canonicalOwnedPid,settingsKeyboardPanel,sameCaret,exactSelection} from "./app008-native-driver.mjs";
test("real driver refuses local scope before any native action",async()=>{
 let calls=0;const reject=()=>{calls++;throw Error("unexpected native action");};
 await assert.rejects(runCurrentApp008({api:reject,dom:reject,until:reject,clickExact:reject,screenshot:reject,appPid:42,root:"/no-fixture",repo:"/no-fixture/repo",out:"/no-fixture/out"}));
 assert.equal(calls,0);
});
test("exact current selected fixture row cannot be replaced",()=>{
 const s={documentFocused:true,selected:["unstaged:e2e-file.txt"]};exactSelection(s);
 for(const v of [{...s,documentFocused:false},{...s,selected:["unstaged:other.txt"]},{...s,selected:[]}])assert.throws(()=>exactSelection(v));
});
test("native caret must retain exact path, line, direction, offsets and bytes",()=>{
 const s={codePath:"e2e-file.txt",codeLine:"changed",anchor:5,offset:4,collapsed:false,text:"g"};sameCaret(s,{...s});
 for(const t of [{...s,codePath:"other"}, {...s,codeLine:"different"}, {...s,anchor:4,offset:5}, {...s,collapsed:true}, {...s,text:"n"}])assert.throws(()=>sameCaret(s,t));
});

test("actual /proc PID canonical string only losslessly becomes numeric driver identity",()=>{
 assert.equal(canonicalOwnedPid("7010"),7010);
 for(const v of [7010,0,"0","07010","-1","+1"," 7010","7010 ","7e3","7.0","9007199254740992","99999999999999999",null,undefined])assert.throws(()=>canonicalOwnedPid(v));
});

test("exact Settings rail contract uses real DOM nodes and refuses wrong or ambiguous pane",async()=>{
 const {JSDOM}=await import("jsdom");
 const check=(html)=>{const dom=new JSDOM(html);for(const node of dom.window.document.querySelectorAll("*"))Object.defineProperty(node,"getClientRects",{value:()=>node.hidden?[]:[{width:10,height:10}]});return settingsKeyboardPanel(dom.window.document);};
 const rail=(active="general",extra="")=>`<nav aria-label="Settings sections"><button data-rail-item="general" ${active==="general"?'aria-current="page"':""}>General</button><button data-rail-item="keyboard" ${active==="keyboard"?'aria-current="page"':""}>Keyboard</button>${extra}</nav>`;
 const general=rail()+"<h1>General</h1>",keyboard=rail("keyboard")+'<h1>Keyboard</h1><input aria-label="Filter shortcuts">';
 assert.equal(check(general),"general");assert.equal(check(keyboard),"keyboard");
 for(const bad of [rail("keyboard")+"<h1>General</h1>",rail()+'<h1>General</h1><input aria-label="Filter shortcuts">',general+rail(),general.replace("Keyboard","Other"),general.replace('data-rail-item="keyboard"','data-rail-item="keyboard" disabled'),rail("general",'<button data-rail-item="keyboard">Keyboard</button>')+"<h1>General</h1>",keyboard+'<input aria-label="Filter shortcuts">'])assert.equal(check(bad),null);
});
