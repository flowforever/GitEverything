import assert from "node:assert/strict";
import test from "node:test";
import {verifyApp006,verifyApp008} from "./journey-oracle.mjs";
const owner={pid:42,start:"123",window:"12",handle:"main"};
const det={...owner,window:"13",handle:"detached"};
const dispatch=(kind)=>({kind,trusted:true,sameExactTarget:true,beforeOwned:true,afterOwned:true,attempts:1});
const git={head:"a".repeat(40),indexSha256:"b".repeat(64),worktreeSha256:"c".repeat(64)};
const writes={gitWrites:0,providerWrites:0,unexpectedEndpointRequests:0};
function handoff(kind,mr=false){
 const state={repo:"fixture-repo",path:"b.ts",draft:"fixture draft",head:"d".repeat(40),nonDefaultSelection:true,...(mr?{sessionId:"fixture",sessionThread:"fixture-thread",remoteIdentity:"fixture-mr",sourceBranch:"fixture-branch",base:"e".repeat(40),diffSha256:"f".repeat(64),sessionCompleted:true}:{})};
 return {initial:{owner,state},detached:{owner:det,state},returned:{owner,state},windowCounts:[1,2,1],retiredDetached:true,detachDispatch:dispatch("open-detached"),returnDispatch:dispatch(kind),notAutoReopened:true,reopenDispatch:dispatch("explicit-reopen-mr"),gitBefore:git,gitAfter:git,writes};
}
function app006(){return structuredClone({repoClose:handoff("native-close-repo"),repoDock:handoff("move-main-repo"),mrClose:handoff("affirmative-close-mr",true),mrDock:handoff("move-main-mr",true)});}
function app008(){
 const row={owner,documentFocused:true,uniqueVisible:true,selectedRow:"unstaged:b.ts",focusKind:"row"};
 const edit={...row,focusKind:"editable",value:"fixture draft",start:11,end:11};
 const code={...row,focusKind:"code",codePath:"b.ts",codeLine:"fixture code",anchor:4,offset:4,collapsed:true};
 const next={...code,anchor:5,offset:5};
 const range={...next,offset:4,collapsed:false,selectedText:"u"};
 const pal=(kind)=>({open:dispatch(kind),close:dispatch("Escape"),uniquePaletteFocused:true,afterPaletteCount:0});
 return structuredClone({config:{before:{},after:{"command-palette":"mod+f","focus-filter":null},actualPrivateDurableRead:true,conflictVisible:true,saveDispatch:dispatch("save-hotkeys")},rowBefore:row,rowAfterDefault:row,rowAfterRemap:row,oldBindingPaletteCount:0,defaultPalette:pal("ctrl+k"),remappedPalette:pal("ctrl+f"),draftPalette:pal("ctrl+f"),caretPalette:pal("ctrl+f"),rangePalette:pal("ctrl+f"),draftBefore:edit,draftAfter:edit,draftNextStart:10,menuAfter:row,menuKeyboardInsideMenu:true,menuPaletteCount:0,menuDismissed:true,menuOpen:dispatch("context-menu"),codePath:"b.ts",codeBefore:code,codeAfter:code,codeNext:next,rangeBefore:range,rangeAfter:range,codeClickTrustedExactGlyph:true,gitBefore:git,gitAfter:git,writes});
}
test("synthetic APP006 schema is not native authority",()=>assert.equal(verifyApp006(app006()).nativeExecutionClaim,false));
test("actual-selection reset, reopened session replacement, duplicate window and writes refuse",()=>{
 for(const mutate of [r=>r.mrClose.returned.state={...r.mrClose.returned.state,path:"default.ts"},r=>r.mrClose.returned.state={...r.mrClose.returned.state,sessionId:"replacement"},r=>r.repoDock.returned.owner={...owner,window:"foreign"},r=>r.repoClose.writes={...writes,gitWrites:1},r=>r.mrClose.notAutoReopened=false,r=>r.mrClose.reopenDispatch.attempts=2]){
 const r=app006();mutate(r);assert.throws(()=>verifyApp006(r));}
});
test("synthetic APP008 schema is not native authority",()=>assert.equal(verifyApp008(app008()).caseAdmission,false));
test("wrong remap, caret, directional range, foreign owner, untrusted click, menu conflict, writes refuse",()=>{
 for(const mutate of [r=>r.config.after["focus-filter"]="mod+f",r=>r.config.actualPrivateDurableRead=false,r=>r.draftAfter={...r.draftAfter,start:0},r=>r.rangeAfter={...r.rangeAfter,anchor:4,offset:5},r=>r.codeAfter={...r.codeAfter,owner:{...owner,pid:55}},r=>r.codeClickTrustedExactGlyph=false,r=>r.menuPaletteCount=1,r=>r.writes={...writes,providerWrites:1}]){const r=app008();mutate(r);assert.throws(()=>verifyApp008(r));}
});
