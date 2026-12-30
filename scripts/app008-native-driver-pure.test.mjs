import test from "node:test";
import assert from "node:assert/strict";
import {runCurrentApp008,canonicalOwnedPid,settingsKeyboardPanel,sameCaret,exactSelection,exactNativePointerGeometry} from "./app008-native-driver.mjs";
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


function pointerDoc({rows=1,code=true,duplicate=false,samePhysical=false,foreignShell=false,offscreen=false,occluded=false}={}){
 const r=(left,top,right,bottom)=>({left,top,right,bottom});
 const view={innerWidth:100,innerHeight:100,NodeFilter:{SHOW_TEXT:4},getComputedStyle:n=>({visibility:"visible",overflowX:n.overflow||"visible",overflowY:n.overflow||"visible"})};
 const el=(box,parent=null)=>({isConnected:true,parentElement:parent,getClientRects:()=>[box],getBoundingClientRect:()=>box,closest:()=>null,clientLeft:0,clientTop:0,clientWidth:box.right-box.left,clientHeight:box.bottom-box.top,contains(n){for(;n;n=n.parentElement)if(n===this)return true;return false;},scrollIntoView(){this.scrolled=true;}});
 const root=el(r(0,0,100,100)), clip=el(r(0,0,80,80),root);clip.overflow="auto";
 const row=el(offscreen?r(2,120,75,140):r(-30,10,30,30),clip),shell=el(r(0,0,80,80),clip),pane=el(r(0,0,80,80),shell),outer=el(r(10,20,40,30),pane),inner=el(r(10,20,40,30),outer);
 const a={length:2,parentElement:inner},b={length:5,parentElement:inner};
 const nodes=[a,b];outer.textContent=inner.textContent="changed";outer.nodes=inner.nodes=nodes;
 const clone=el(r(10,40,40,50),pane);clone.textContent="changed";clone.nodes=[{length:7,parentElement:clone}];
 pane.querySelectorAll=()=>[outer,inner];const second=el(r(0,0,80,80),samePhysical?pane:shell);second.querySelectorAll=()=>samePhysical?[outer,inner]:[clone];
 shell.querySelectorAll=s=>s.includes('.diff-line-content-raw')?(duplicate?[outer,inner,clone]:samePhysical?[outer,inner,outer,inner]:[outer,inner]):[];let listeners=0;
 const doc={defaultView:view,documentElement:root,querySelectorAll:s=>s==="[data-row=\"unstaged:e2e-file.txt\"]"?Array.from({length:rows},()=>row):(code?(s.includes("data-repo-search-staging")?(foreignShell?[shell,el(r(0,0,80,80),clip)]:[shell]):[shell,pane,...(duplicate||samePhysical?[second]:[])]):[]),createTreeWalker:n=>{let i=0;return {nextNode:()=>n.nodes[i++]||null};},createRange:()=>({setStart(n,i){this.node=n;this.start=i;assert.equal(i,n===b?0:2)},setEnd(n,i){assert.equal(n,this.node);assert.equal(i,this.start+1)},getClientRects:()=>[r(20,20,24,26)]}),elementFromPoint:(x,y)=>occluded?root:(code?inner:row),addEventListener(){listeners++;}};
 return {doc,row,inner,view,listeners:()=>listeners};
}
test("clipped exact row uses visible hit intersection and arms only actual target",()=>{
 const f=pointerDoc({code:false});const q=exactNativePointerGeometry(f.doc,"row",{arm:true});
 assert.equal(q.hit,true);assert.equal(q.clip.left,0);assert.equal(q.clip.right,30);
 assert.equal(f.view.__geCurrentForwardPointer.target,f.row);assert.equal(f.listeners(),6);
});
test("duplicate vendor wrappers identify same exact split text glyph, not separate copies",()=>{
 const f=pointerDoc();const q=exactNativePointerGeometry(f.doc,"code",{arm:true});
 assert.equal(q.hit,true);assert.equal(q.paneCount,2);assert.equal(q.shellCount,1);assert.equal(q.codeContainerCount,2);assert.equal(q.lineCount,2);assert.equal(q.glyphCount,1);assert.equal(f.view.__geCurrentForwardPointer.target,f.inner);
 const bad=pointerDoc({duplicate:true});assert.equal(exactNativePointerGeometry(bad.doc,"code").reason,"glyph-not-unique");assert.equal(bad.listeners(),0);
});
test("ambiguous, occluded or offscreen exact targets never arm arbitrary native coordinate",()=>{
 const duplicate=pointerDoc({rows:2,code:false});assert.equal(exactNativePointerGeometry(duplicate.doc,"row",{arm:true}).reason,"row-not-unique");
 const occluded=pointerDoc({occluded:true,code:false});assert.equal(exactNativePointerGeometry(occluded.doc,"row",{arm:true}).reason,"no-exact-hit");
 const clipped=pointerDoc({offscreen:true,code:false});const q=exactNativePointerGeometry(clipped.doc,"row",{scroll:true,arm:true});assert.equal(q.reason,"clipped");assert.equal(q.scrolled,true);assert.equal(clipped.row.scrolled,true);assert.equal(clipped.listeners(),0);
});

test("active shell does not require incidental ARIA group, same physical glyph deduplicates, distinct copies reject",()=>{
 const same=pointerDoc({samePhysical:true});const q=exactNativePointerGeometry(same.doc,"code",{arm:true});
 assert.equal(q.codeContainerCount,4);assert.equal(q.glyphCount,1);assert.equal(q.hit,true);
 const duplicate=pointerDoc({duplicate:true});const bad=exactNativePointerGeometry(duplicate.doc,"code",{arm:true});
 assert.equal(bad.codeContainerCount,3);assert.equal(bad.glyphCount,2);assert.equal(bad.reason,"glyph-not-unique");assert.equal(duplicate.listeners(),0);
 const foreign=pointerDoc({foreignShell:true});assert.equal(exactNativePointerGeometry(foreign.doc,"code",{arm:true}).reason,"unstaged-shell-not-unique");
});
