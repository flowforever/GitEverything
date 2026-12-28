// New keyboard-only route (never opens the native select popup by clicking).
// Exact frozen product sequential controls; actual trusted native Tab then
// one ArrowDown. Fail closed if WKWebView opens a popup/ignores ArrowDown;
// no guessed Enter, reattempt, DOM state writes, pointer or focus forcing.
import assert from "node:assert/strict";
export const SORT_SEQUENCE=["Search repo, branch or path","Filter repositories","Filter worktree status","Sort worktrees"];
const query=name=>`[aria-label=${JSON.stringify(name)}]`;
export function exactSortFocus(state,label,value) {
 return state?.pageCount===1&&state.controlCount===1&&state.label===label&&state.focused===true&&state.enabled===true&&
   (value===undefined||state.value===value)&&state.visible===true;
}
export function exactTrustedTransition(events,before,after,key,requireChange=false){
 if(!Array.isArray(events)||events.length>24)return false;
 const down=events.filter(e=>e.type==="keydown"&&e.trusted===true&&e.key===key&&e.label===before);
 const focus=events.filter(e=>e.type==="focusin"&&e.trusted===true&&e.label===after);
 const changes=events.filter(e=>e.type==="change");
 if(down.length!==1)return false;
 return requireChange
  ? changes.length===1&&changes[0].trusted===true&&changes[0].label===after&&changes[0].value==="oldest"
  : focus.length===1&&changes.length===0;
}
export async function selectMacOldestByKeyboard({click,dom,until,guard,active,input,diagnostic}){
 const snapshots=[],proofs=[],events=[];
 const observe=label=>dom(`const visible=x=>x.getClientRects().length>0&&getComputedStyle(x).visibility==="visible"&&!x.closest("[hidden]");const pages=[...document.querySelectorAll('section[aria-label="All worktrees"]')].filter(visible);const controls=pages.length===1?[...pages[0].querySelectorAll(${JSON.stringify(query(label))})].filter(visible):[];const n=controls[0];return {pageCount:pages.length,controlCount:controls.length,label:n?.getAttribute("aria-label"),focused:document.hasFocus()&&document.activeElement===n,visible:!!n,enabled:!!n&&!n.disabled,value:n?.value,options:n?.tagName==="SELECT"?[...n.options].map(o=>[o.value,o.textContent.trim()]):[]};`);
 const read=()=>dom("return window.__geMacSortKeys?.events??null");
 const start=await dom(`if(window.__geMacSortKeys)return false;const labels=${JSON.stringify(SORT_SEQUENCE)};const p={events:[]};p.listener=e=>{if(p.events.length>=24)return;const n=e.target,label=n?.getAttribute?.("aria-label");if(labels.includes(label))p.events.push({type:e.type,label,trusted:e.isTrusted,key:e.key,value:n.value});};window.__geMacSortKeys=p;for(const t of ["keydown","keyup","focusin","change"])document.addEventListener(t,p.listener,{capture:true,passive:true});return true`);
 assert.equal(start,true);
 try{
  const acceptProof=p=>{assert.ok(p.windowID>0&&p.pid>0);if(proofs.length){assert.equal(p.windowID,proofs[0].windowID);assert.equal(p.pid,proofs[0].pid);}proofs.push(p);};
  await click("css selector",query(SORT_SEQUENCE[0]));
  await until(async()=>exactSortFocus(await observe(SORT_SEQUENCE[0]),SORT_SEQUENCE[0],""),"exact search field keyboard start");
  for(let i=0;i<SORT_SEQUENCE.length-1;i++){
   const before=SORT_SEQUENCE[i],after=SORT_SEQUENCE[i+1];
   guard();assert.equal(await active(),true);
   const snapshot=await observe(before);snapshots.push(snapshot);assert.ok(exactSortFocus(snapshot,before));
   const previous=await read();assert.ok(Array.isArray(previous));const receipt=input("global-tab");acceptProof(receipt);
   await until(async()=>{const s=await observe(after),raw=await read();return exactSortFocus(s,after)&&exactTrustedTransition(raw.slice(previous.length),before,after,"Tab");},"trusted native Tab to "+after,10000);
   events.push(...(await read()).slice(previous.length));guard();
  }
  const sort=SORT_SEQUENCE.at(-1),snapshot=await observe(sort);snapshots.push(snapshot);
  assert.ok(exactSortFocus(snapshot,sort,"newest"));
  assert.deepEqual(snapshot.options,[["newest","Newest HEAD first"],["oldest","Oldest HEAD first"]]);
  const previous=await read();guard();assert.equal(await active(),true);
  acceptProof(input("global-down"));
  await until(async()=>{const s=await observe(sort),raw=await read();return exactSortFocus(s,sort,"oldest")&&exactTrustedTransition(raw.slice(previous.length),sort,sort,"ArrowDown",true);},"trusted native ArrowDown changes exact closed Worktree sort once",10000);
  events.push(...(await read()).slice(previous.length));guard();
 }finally{
  const finalEvents=await dom('const p=window.__geMacSortKeys;if(!p)return null;for(const t of ["keydown","keyup","focusin","change"])document.removeEventListener(t,p.listener,true);delete window.__geMacSortKeys;return p.events;');
  diagnostic({snapshots,proofs,events,finalEvents});
 }
}
