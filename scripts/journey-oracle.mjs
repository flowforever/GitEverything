// Private source-only assertion prototype. Not a runtime gate or admission.
// A separately reviewed hosted adapter must bind every sample to real native
// process/window/dispatch, exact private fixture and read-only durable bytes.
import assert from "node:assert/strict";
const eq=(a,b)=>assert.deepEqual(a,b);
const bool=(v)=>assert.equal(v,true);
const hex=(v)=>assert.match(v,/^[a-f0-9]{64}$/);
const oid=(v)=>assert.match(v,/^[a-f0-9]{40}$/);
const owner=(x)=>{assert.ok(Number.isSafeInteger(x.pid)&&x.pid>0);assert.match(x.start,/^[0-9]+$/);assert.ok(typeof x.window==="string"&&x.window.length>0);assert.ok(typeof x.handle==="string"&&x.handle.length>0);};
const sameRun=(a,b)=>{owner(a);owner(b);eq([a.pid,a.start],[b.pid,b.start]);};
const sameWindow=(a,b)=>{sameRun(a,b);eq([a.window,a.handle],[b.window,b.handle]);};
const oneDispatch=(a,kind)=>{eq(a.kind,kind);bool(a.trusted);bool(a.sameExactTarget);bool(a.beforeOwned);bool(a.afterOwned);eq(a.attempts,1);};
const sameGit=(a,b)=>{oid(a.head);hex(a.indexSha256);hex(a.worktreeSha256);eq(a,b);};
const emptyWrites=(v)=>eq(v,{gitWrites:0,providerWrites:0,unexpectedEndpointRequests:0});
function verifyHandoff(lane,kind){
 const {initial,detached,returned}=lane;
 sameRun(initial.owner,detached.owner);sameWindow(initial.owner,returned.owner);
 assert.notEqual(initial.owner.window,detached.owner.window);assert.notEqual(initial.owner.handle,detached.owner.handle);
 eq(lane.windowCounts,[1,2,1]);bool(lane.retiredDetached);oneDispatch(lane.detachDispatch,"open-detached");
 oneDispatch(lane.returnDispatch,kind);
 eq(initial.state,detached.state);eq(initial.state,returned.state);
 assert.ok(initial.state.repo&&initial.state.path&&initial.state.draft);
 oid(initial.state.head);bool(initial.state.nonDefaultSelection);
 if(kind==="affirmative-close-mr"){
   bool(lane.notAutoReopened);oneDispatch(lane.reopenDispatch,"explicit-reopen-mr");
 }
 sameGit(lane.gitBefore,lane.gitAfter);emptyWrites(lane.writes);
}
export function verifyApp006(r){
 eq(Object.keys(r).sort(),["mrClose","mrDock","repoClose","repoDock"]);
 for (const n of ["repoClose","repoDock","mrClose","mrDock"]){
   const l=r[n];
   verifyHandoff(l,({repoClose:"native-close-repo",repoDock:"move-main-repo",mrClose:"affirmative-close-mr",mrDock:"move-main-mr"})[n]);
   if(n.startsWith("mr")){
      const s=l.initial.state;assert.ok(s.sessionId&&s.sessionThread&&s.remoteIdentity&&s.sourceBranch);
      oid(s.base);hex(s.diffSha256);
      bool(s.sessionCompleted);
   }
 }
 eq(r.repoClose.initial.state.repo,r.repoDock.initial.state.repo);
 eq(r.mrClose.initial.state.repo,r.mrDock.initial.state.repo);
 // Strict observation only; native execution and scope still external.
 return {semanticAssertionsVerified:true,nativeExecutionClaim:false,caseAdmission:false};
}
const focus=(x)=>{owner(x.owner);bool(x.documentFocused);bool(x.uniqueVisible);assert.ok(x.selectedRow);};
const sameFocus=(a,b)=>{focus(a);focus(b);sameWindow(a.owner,b.owner);eq(a.selectedRow,b.selectedRow);};
export function verifyApp008(r){
 eq(r.config.before,{});eq(r.config.after,{"command-palette":"mod+f","focus-filter":null});
 bool(r.config.actualPrivateDurableRead);bool(r.config.conflictVisible);oneDispatch(r.config.saveDispatch,"save-hotkeys");
 focus(r.rowBefore);sameFocus(r.rowBefore,r.rowAfterDefault);sameFocus(r.rowBefore,r.rowAfterRemap);
 eq(r.rowBefore.focusKind,"row");eq(r.rowAfterDefault.focusKind,"row");eq(r.rowAfterRemap.focusKind,"row");
 eq(r.oldBindingPaletteCount,0);
 for(const [name,kind] of [["defaultPalette","ctrl+k"],["remappedPalette","ctrl+f"],["draftPalette","ctrl+f"],["caretPalette","ctrl+f"],["rangePalette","ctrl+f"]]){
   oneDispatch(r[name].open,kind);oneDispatch(r[name].close,"Escape");bool(r[name].uniquePaletteFocused);eq(r[name].afterPaletteCount,0);
 }
 const d=r.draftBefore,e=r.draftAfter;sameFocus(d,e);eq(d.focusKind,"editable");eq(e.focusKind,d.focusKind);
 assert.ok(d.value.length>1);eq([e.value,e.start,e.end],[d.value,d.start,d.end]);eq(d.start,d.end);eq(r.draftNextStart,d.start-1);
 sameFocus(r.rowBefore,r.menuAfter);bool(r.menuKeyboardInsideMenu);eq(r.menuPaletteCount,0);bool(r.menuDismissed);oneDispatch(r.menuOpen,"context-menu");
 const a=r.codeBefore,b=r.codeAfter,c=r.codeNext,h=r.rangeBefore,i=r.rangeAfter;
 for(const x of [a,b,c,h,i]){sameFocus(r.rowBefore,x);eq(x.focusKind,"code");eq(x.codePath,r.codePath);assert.ok(x.codeLine.length>=5);}
 eq(a.codeLine,b.codeLine);eq([b.anchor,b.offset,b.collapsed],[a.anchor,a.offset,a.collapsed]);bool(a.collapsed);
 eq(c.codeLine,b.codeLine);eq(c.offset,b.offset+1);
 eq(h.codeLine,c.codeLine);eq(h.anchor,c.offset);eq(h.offset,c.offset-1);eq(h.collapsed,false);eq(h.selectedText.length,1);
 eq([i.codeLine,i.anchor,i.offset,i.collapsed,i.selectedText],[h.codeLine,h.anchor,h.offset,h.collapsed,h.selectedText]);
 bool(r.codeClickTrustedExactGlyph);sameGit(r.gitBefore,r.gitAfter);emptyWrites(r.writes);
 return {semanticAssertionsVerified:true,nativeExecutionClaim:false,caseAdmission:false};
}
