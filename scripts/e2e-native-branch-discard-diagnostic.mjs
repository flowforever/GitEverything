// Closed one-shot diagnostic for the already-approved synthetic tracked file.
// Never authorizes a Git write beyond the existing exact native confirmation.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
const ELEMENT="element-6066-11e4-a52e-4f735466cecf";
const BODY="All uncommitted changes are discarded: tracked files reset to the last commit, untracked files move to the recycle bin.";
const TITLE="Discard all changes?";
const LABEL="Discard all";
const STATE="__geBranchDiscardDiagnostic";
const locator="//*[@data-slot='dialog-content' and @data-open and .//*[@data-slot='dialog-title' and normalize-space(.)='Discard all changes?']]//button[normalize-space(.)='Discard all' and not(@disabled) and not(@aria-disabled='true')]";
// Same exact title and button identity across passive samples; no fallback.
export function qualifiesDiscardTarget(s) {
  return s?.dialogCount===1&&s?.buttonCount===1&&s?.title===TITLE&&s?.body===BODY&&s?.label===LABEL&&s?.activeRepo===true&&s?.branchReady===true&&s?.focus===true&&s?.visible===true&&s?.enabled===true&&s?.hit===true&&s?.connected===true;
}
export function qualifiesDiscardClick(e) {
  return Array.isArray(e)&&e.length===1&&e[0]?.trusted===true&&e[0]?.sameNode===true&&e[0]?.label===LABEL&&e[0]?.title===TITLE;
}
// Git may temporarily unlink a tracked file while restoring index bytes.
// Only the exact post-confirm ENOENT is observational; no mutation/retry.
export function readDiscardBytes(file, actionRequested, read = readFileSync) {
  try {
    return createHash("sha256").update(read(file)).digest("hex");
  } catch (error) {
    if (actionRequested && error?.code === "ENOENT" && error.path === file) return null;
    throw error;
  }
}
export function discardGitRestored(state, expectedCleanBytes) {
  return state.status === "" && state.bytes === expectedCleanBytes;
}
export async function diagnosticFinalBranchDiscard({api,dom,until,git,repo,out,head,cleanBytes,dirtyBytes,expectState,shot}) {
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  assert.equal(process.env.RUNNER_OS,"Linux");
  const file=path.join(repo,"e2e-file.txt");
  const expectedTab=JSON.stringify(["repository",repo]);
  const sha=b=>createHash("sha256").update(b).digest("hex");
  const logPath=path.join(out,"native-branch-final-discard-diagnostic.json");
  const snapshots=[];
  const indexEntries=git("ls-files","--stage");
  const beforeBytes=sha(Buffer.from(dirtyBytes)),expectedCleanBytes=sha(Buffer.from(cleanBytes));
  let armed=false,actionRequested=false,primaryError=null;
  // Fixed passive state kept only for this one native test action. No app
  // bridge monkeypatch, no fake click, no focus change, no mutation fallback.
  const targetScript=`
    const s=window[${JSON.stringify(STATE)}];
    const visible=n=>!!n&&n.isConnected&&n.getClientRects().length>0&&getComputedStyle(n).visibility==="visible"&& !n.closest("[hidden],[inert]");
    const active=[...document.querySelectorAll('[data-work-tab][role="tab"]')].filter(n=>visible(n)&&n.getAttribute("aria-selected")==="true");
    const dialogs=[...document.querySelectorAll('[data-slot="dialog-content"][data-open]')].filter(d=>visible(d)&&d.querySelector('[data-slot="dialog-title"]')?.textContent.trim()===${JSON.stringify(TITLE)});
    const branches=[...document.querySelectorAll('button[aria-expanded]')].filter(n=>visible(n)&&n.textContent.trim()==="main"&&n.getAttribute("aria-expanded")==="false"&&!n.disabled&&n.getAttribute("aria-disabled")!=="true");
    const d=dialogs[0],buttons=d?[...d.querySelectorAll('button')].filter(n=>visible(n)&&n.textContent.trim()===${JSON.stringify(LABEL)}):[];
    const b=buttons[0],r=b?.getBoundingClientRect(), x=r?Math.floor((Math.max(0,r.left)+Math.min(innerWidth,r.right))/2):null, y=r?Math.floor((Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2):null;
    const hit=r?document.elementFromPoint(x,y):null;
    const t={dialogCount:dialogs.length,buttonCount:buttons.length,title:d?.querySelector('[data-slot="dialog-title"]')?.textContent.trim()??null,body:d?.querySelector('[data-slot="dialog-description"]')?.textContent.trim()??null,label:b?.textContent.trim()??null,activeRepo:active.length===1&&active[0].getAttribute('data-work-tab')===${JSON.stringify(expectedTab)},branchReady:branches.length===1,focus:document.hasFocus(),visible:!!r&&r.width>0&&r.height>0&&r.right>0&&r.bottom>0&&r.left<innerWidth&&r.top<innerHeight,enabled:!!b&&!b.disabled&&b.getAttribute('aria-disabled')!=='true',hit:!!b&&!!hit&&b.contains(hit),connected:!!b&&b.isConnected,heldMatch:!!b&&s?.held===b,rect:r?[r.x,r.y,r.width,r.height]:null};
  `;
  const target=() => dom(targetScript+"return t;");
  const sample=async phase=>{
    const status=git("status","--porcelain"),bytes=readDiscardBytes(file,actionRequested);
    const ui=await dom(`const s=window[${JSON.stringify(STATE)}];
      return {clicks:s?.clicks??[],toasts:s?.toasts??[],errors:s?.errors??[],overflow:s?.overflow??false,
        titles:[...document.querySelectorAll('[data-slot="dialog-content"][data-open] [data-slot="dialog-title"]')].map(n=>n.textContent.trim()).slice(0,8),
        dirtyRow:!!document.querySelector('[data-row="unstaged:e2e-file.txt"]'),
        focused:document.hasFocus()};`);
    const state={phase,status,bytes,head:git("rev-parse","HEAD"),indexEntriesSha256:sha(Buffer.from(git("ls-files","--stage"))),branch:git("branch","--show-current"),stashUnchanged:git("stash","list","--format=%H")==="",ui};
    const last=snapshots.at(-1);
    if(!last||JSON.stringify(last.state)!==JSON.stringify(state)) {
      assert.ok(snapshots.length<64,"bounded discard diagnostic snapshots");
      snapshots.push({at:new Date().toISOString(),state});
      writeFileSync(logPath,JSON.stringify({schemaVersion:1,scope:"exact isolated synthetic branch cleanup only",actionRequested,expectedDirtyBytesSha256:beforeBytes,expectedCleanBytesSha256:expectedCleanBytes,snapshots},null,2)+"\n");
    }
    assert.equal(state.head,head);assert.equal(state.indexEntriesSha256,sha(Buffer.from(indexEntries)));assert.equal(state.branch,"main");assert.equal(state.stashUnchanged,true);
    return state;
  };
  try {
    expectState("main",true);
    const initial=await target();
    assert.ok(qualifiesDiscardTarget(initial),"exact owned discard dialog/confirm not ready");
    armed=await dom(targetScript+`
      if(window[${JSON.stringify(STATE)}]||!b||!b.isConnected||!t.activeRepo||!t.branchReady||!t.focus||!t.visible||!t.enabled||!t.hit||
        t.dialogCount!==1||t.buttonCount!==1||t.title!==${JSON.stringify(TITLE)}||t.body!==${JSON.stringify(BODY)}||t.label!==${JSON.stringify(LABEL)})return false;
      const q={held:b,dialog:d,clicks:[],toasts:[],errors:[],overflow:false};
      function bounded(arr,value,limit){if(arr.length>=limit){q.overflow=true;return;}arr.push(value);}
      const toastSnapshot=()=>Array.from(document.querySelectorAll('[data-sonner-toast]')).slice(0,32).map(n=>({type:n.getAttribute('data-type'),text:n.textContent.trim().slice(0,240)}));
      const seen=new Set(toastSnapshot().map(x=>JSON.stringify(x)));
      const scan=()=>{for(const x of toastSnapshot()){
        const k=JSON.stringify(x);if(seen.has(k))continue;if(seen.size>=48){q.overflow=true;continue;}seen.add(k);
        bounded(q.toasts,{...x,refuseIfSwitched:/^You (switched repositories|closed the repository) while the dialog was open — nothing was discarded(?: in .+)?\\.$/.test(x.text)},16);
      }};
      q.click=e=>{const n=e.target instanceof Element?e.target.closest('button'):null;
        bounded(q.clicks,{trusted:e.isTrusted,sameNode:n===q.held&&q.held.isConnected,label:n?.textContent.trim().slice(0,80)??null,title:n?.closest('[data-slot="dialog-content"]')?.querySelector('[data-slot="dialog-title"]')?.textContent.trim().slice(0,80)??null},8);};
      q.error=e=>bounded(q.errors,{kind:e.type,message:String(e.message??e.reason?.message??e.reason??"unknown").slice(0,240)},8);
      q.scan=new MutationObserver(scan);q.scan.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["data-type"]});
      document.addEventListener("click",q.click,{capture:true,passive:true});
      window.addEventListener("error",q.error,{capture:true,passive:true});
      window.addEventListener("unhandledrejection",q.error,{capture:true,passive:true});
      window[${JSON.stringify(STATE)}]=q;return true;`);
    assert.equal(armed,true,"exact passive discard observer not established");
    const rows=await api("POST","/elements",{using:"xpath",value:locator});
    assert.ok(Array.isArray(rows)&&rows.length===1&&rows[0]?.[ELEMENT],"one exact WebDriver confirm element required");
    const held=await api("POST","/execute/sync",{script:targetScript+"return {...t,argumentMatches:arguments[0]===s?.held&&arguments[0]===b};",args:[rows[0]]});
    assert.ok(qualifiesDiscardTarget(held)&&held.heldMatch&&held.argumentMatches,"same exact held native confirm required");
    expectState("main",true);
    const pre=await sample("before-confirm");
    assert.equal(pre.bytes,beforeBytes);
    assert.deepEqual(pre.ui.clicks,[]);
    // Exactly one dispatch. No interception retry or second input, even when
    // the WebDriver acknowledgment is uncertain.
    actionRequested=true;
    await api("POST","/element/"+rows[0][ELEMENT]+"/click",{});
    const after=await sample("after-confirm");
    assert.ok(qualifiesDiscardClick(after.ui.clicks),"actual trusted exact held confirm click absent");
    await until(async()=>{const s=await sample("after-confirm");return discardGitRestored(s,expectedCleanBytes);},"actual branch fixture clean with exact restored tracked bytes",60000);
    const done=await sample("complete");
    assert.ok(qualifiesDiscardClick(done.ui.clicks)&&!done.ui.overflow,"actual confirm evidence invalid or truncated");
    assert.equal(done.bytes,expectedCleanBytes);
    expectState("main",false);
  } catch(error) {
    primaryError=error;
    // Preserve the original error; defensive passive reads must not hide it.
    if(armed)try {await sample("failed");}catch{}
    try {await shot("native-branch-final-discard-failure.png");}catch{}
    throw error;
  } finally {
    if(armed)try {
      await dom(`const q=window[${JSON.stringify(STATE)}];if(q){q.scan.disconnect();document.removeEventListener("click",q.click,true);window.removeEventListener("error",q.error,true);window.removeEventListener("unhandledrejection",q.error,true);delete window[${JSON.stringify(STATE)}];}return true;`);
    } catch(cleanupError) { if(!primaryError)throw cleanupError; }
  }
}
