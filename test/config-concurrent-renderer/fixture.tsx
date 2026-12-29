import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import "@/App.css";
import { useUiStore } from "@/lib/stores/ui";
import { repositoryDocumentId } from "@/lib/stores/work-documents";
import { captureRepoWindow, landRepoWindow, readRepoReloadSnapshot, writeRepoReloadSnapshot } from "@/features/repo-windows/snapshot";
import { loadSettings, saveSettingsPatch } from "@/lib/settings/api";
import { installTransport } from "@/lib/transport";

const id = new URLSearchParams(location.search).get("window");
if(id!=="a" && id!=="b")throw Error("wrong synthetic window");
const label="fixture-profile-"+id, root="/fixture/profile-"+id, repo={root,name:"profile-"+id}, doc=repositoryDocumentId({repoPath:root});
const foreign=repositoryDocumentId({repoPath:"/fixture/profile-"+(id==="a"?"b":"a")});
const storeKey="fixture-settings-only", watch="https://gitlab.e2e.test/team/project/-/merge_requests/4";
const draft={title:"fixture profile "+id,body:"synthetic "+id,coAuthors:[],aiGenerated:false,amendingHash:null,amendingBranch:null};
const head=(id==="a"?"a":"b").repeat(40), key=root+":main";
let staged:unknown=null, failNext=false, saves=0, locks=0;
const lockReleases=new Map<string,()=>void>();
const getDisk=()=>JSON.parse(localStorage.getItem(storeKey)??"null");
mockWindows(label);
mockIPC((cmd,args)=>{
  if(cmd==="plugin:store|load") {staged=getDisk();return 1;}
  if(cmd==="plugin:store|reload") {staged=getDisk();return null;}
  if(cmd==="plugin:store|entries")return staged===null?[]:[["settings",staged]];
  if(cmd==="plugin:store|get")return [staged,staged!==null];
  if(cmd==="plugin:store|set"){staged=(args as {value:unknown}).value;return null;}
  if(cmd==="plugin:store|save"){
    if(failNext){failNext=false;throw Error("fixture write refused");}
    if(staged!==null)localStorage.setItem(storeKey,JSON.stringify(staged));
    ++saves;return null;
  }
  if(cmd==="plugin:store|clear"){staged=null;return null;}
  if(cmd.startsWith("plugin:event|")||cmd.includes("diagnostic"))return null;
  throw Error("unexpected IPC "+cmd);
},{shouldMockEvents:true});
installTransport({
 async invoke<T>(cmd:string,args?:Record<string,unknown>):Promise<T>{
  if(cmd.includes("diagnostic"))return undefined as T;
  if(cmd==="git_repo_identity"&&args?.repoPath===root)return root as T;
  if(cmd==="app_store_lock_acquire"&&args?.store==="settings.json"){
   const token=label+":"+String(++locks);
   await new Promise<void>((resolve,reject)=>{
    void navigator.locks.request("fixture-profile-lock",()=>new Promise<void>(release=>{lockReleases.set(token,release);resolve();})).catch(reject);
   });
   return token as T;
  }
  if(cmd==="app_store_lock_release"&&typeof args?.id==="string"){const release=lockReleases.get(args.id);if(!release)throw Error("unknown lock");lockReleases.delete(args.id);release();return undefined as T;}
  throw Error("unexpected transport "+cmd);
 },
});
const read=()=>useUiStore.getState();
function apply(start:(done:()=>void)=>void):Promise<void>{
 return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("landing timeout")),5000);start(()=>{clearTimeout(timer);resolve();});});
}
async function prepare(){
 await apply(onApplied=>read().openRepo(repo,{onApplied}));read().openCommit(head);useUiStore.setState({commitDrafts:{[key]:draft}});
 const snapshot=captureRepoWindow(doc);if(!snapshot)throw Error("missing snapshot");
 writeRepoReloadSnapshot(label,snapshot);
}
async function restore(){
 const s=readRepoReloadSnapshot(label,doc);if(!s)throw Error("missing own snapshot");
 const otherLabel=readRepoReloadSnapshot("fixture-profile-"+(id==="a"?"b":"a"),doc);
 const otherDoc=readRepoReloadSnapshot(label,foreign);
 await apply(onApplied=>landRepoWindow(s,repo,{onApplied}));
 return {active:read().workDocuments.activeId,path:read().repoPath,tab:read().repoTab,commit:read().selectedCommitHash,drafts:read().commitDrafts,otherLabel,otherDoc};
}
function App(){
 const [proof,setProof]=useState<unknown>(null),[error,setError]=useState("");
 const action=async(fn:()=>Promise<unknown>)=>{try{setProof(await fn());setError("");}catch(e){setError(String(e));}};
 return <main><h1>Concurrent renderer {id}</h1>
  <button id="prepare" onClick={()=>void action(async()=>{await prepare();return {prepared:true}})}>Prepare exact window</button>
  <button id="restore" onClick={()=>void action(restore)}>Restore exact window</button>
  <button id="seed" onClick={()=>void action(async()=>{if(id!=="a")throw Error("foreign seed");localStorage.setItem(storeKey,JSON.stringify({myWorkWatchedMergeRequests:[watch,watch," "],myWorkTeamLabels:["fixture-team"],theme:"dark",defaultBranch:"fixture-main",sidebarCollapsed:true,commentComposerCollapsed:true}));return {seed:true}})}>Seed synthetic old settings</button>
  <button id="save" onClick={()=>void action(async()=>{const value=await saveSettingsPatch(id==="a"?{sidebarCollapsed:false}:{commentComposerCollapsed:false});return {saves,locks,settings:{watch:value.myWorkWatchedMergeRequests,team:value.myWorkTeamLabels,theme:value.theme,branch:value.defaultBranch,sidebar:value.sidebarCollapsed,composer:value.commentComposerCollapsed}}})}>Save distinct setting</button>
  <button id="fail" onClick={()=>void action(async()=>{failNext=true;try{await saveSettingsPatch({theme:"light"});throw Error("expected refusal not observed");}catch(e){if(!String(e).includes("fixture write refused"))throw e;}const v=await loadSettings();return {failed:true,theme:v.theme,saves,locks}})}>Inject save refusal</button>
  <button id="read" onClick={()=>void action(async()=>{const v=await loadSettings();return {watch:v.myWorkWatchedMergeRequests,team:v.myWorkTeamLabels,theme:v.theme,branch:v.defaultBranch,sidebar:v.sidebarCollapsed,composer:v.commentComposerCollapsed,saves,locks}})}>Read exact settings</button>
  <output id="proof">{JSON.stringify(proof)}</output><output id="error">{error}</output>
 </main>;
}
createRoot(document.getElementById("root")!).render(<App/>);
