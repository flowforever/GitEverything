import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { healLoadedSettings, settingsSeedCallbacks } from "@/lib/settings/heal";
import { useUiStore } from "@/lib/stores/ui";
import { repositoryDocumentId } from "@/lib/stores/work-documents";
import { captureRepoWindow, landRepoWindow, readRepoReloadSnapshot, writeRepoReloadSnapshot } from "@/features/repo-windows/snapshot";
import { installTransport } from "@/lib/transport";
import "@/App.css";

const repoA={root:"/fixture/config-alpha",name:"config-alpha"};
const repoB={root:"/fixture/config-beta",name:"config-beta"};
const docA=repositoryDocumentId({repoPath:repoA.root});
const docB=repositoryDocumentId({repoPath:repoB.root});
const oldWatch="https://gitlab.e2e.test/team/project/-/merge_requests/4";
const oldProfile={myWorkWatchedMergeRequests:[oldWatch,oldWatch,"  "],myWorkTeamLabels:["fixture-team","fixture-team"],diffViewMode:"split" as const,changesViewMode:"tree" as const,theme:"dark" as const,defaultBranch:"fixture-main",sidebarCollapsed:true,commentComposerCollapsed:true};
const draft={title:"fixture preserved draft",body:"private synthetic draft",coAuthors:[],aiGenerated:false,amendingHash:null,amendingBranch:null};
const key=repoA.root+":main";
const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
const read=()=>useUiStore.getState();
const errors:string[]=[];
const head="a".repeat(40);
function refusal(message:string):never{errors.push(message);throw new Error(message);}
mockWindows("main");
mockIPC((command)=>{if(command.startsWith("plugin:event|")||command.includes("diagnostic"))return null;return refusal("unexpected native IPC "+command);},{shouldMockEvents:true});
installTransport({
 async invoke<T>(cmd:string,args?:Record<string,unknown>):Promise<T>{
  if(cmd.includes("diagnostic"))return undefined as T;
  if(cmd==="git_repo_identity"&&(args?.repoPath===repoA.root||args?.repoPath===repoB.root))return args.repoPath as T;
  return refusal("unexpected transport "+cmd);
 },
});
// Production openRepo may defer the landing into a View Transition callback.
function applied(start:(onApplied:()=>void)=>void):Promise<void>{
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error("exact production landing not applied")),5000);
  try{start(()=>{clearTimeout(timer);resolve()})}catch(e){clearTimeout(timer);reject(e)}
 });
}
async function openExact(repo:typeof repoA,doc:string){
 await applied(onApplied=>read().openRepo(repo,{onApplied}));
 if(read().repoPath!==repo.root||read().workDocuments.activeId!==doc)throw Error("wrong exact landed repo");
}
async function observeRefusal(saved:NonNullable<ReturnType<typeof readRepoReloadSnapshot>>,repo:typeof repoA,valid:boolean){
 let appliedCount=0;
 await applied(observed=>landRepoWindow(saved,repo,{stillValid:()=>{observed();return valid},onApplied:()=>{appliedCount++}}));
 if(appliedCount!==0)throw Error("refused handoff applied");
 return read().repoPath===repoB.root&&read().workDocuments.activeId===docB&&Object.keys(read().commitDrafts).length===0;
}
async function prepare(){
 await openExact(repoB,docB);await openExact(repoA,docA);read().openCommit(head);
 useUiStore.setState({commitDrafts:{[key]:draft}});
 const snapshot=captureRepoWindow(docA);if(!snapshot)throw new Error("missing exact repo snapshot");
 writeRepoReloadSnapshot("fixture-window-a",snapshot);
 localStorage.setItem("fixture-legacy-settings",JSON.stringify(oldProfile));
}
function ConfigRecovery(){
 const [proof,setProof]=useState<unknown>(null);
 const [prepared,setPrepared]=useState(false);
 const [preparedError,setPreparedError]=useState<string|null>(null);
 const restore=async()=>{
  try{
   const raw=localStorage.getItem("fixture-legacy-settings");if(!raw)throw Error("missing old settings");
   const healed=healLoadedSettings(JSON.parse(raw));
   const saved=readRepoReloadSnapshot("fixture-window-a",docA);if(!saved)throw Error("no saved exact snapshot");
   const foreignLabel=readRepoReloadSnapshot("fixture-window-b",docA);
   const foreignRepo=readRepoReloadSnapshot("fixture-window-a",docB);
   await openExact(repoB,docB);useUiStore.setState({commitDrafts:{}});
   const cancelKept=await observeRefusal(saved,repoA,false);
   const wrongKept=await observeRefusal(saved,repoB,true);
   await applied(onApplied=>landRepoWindow(saved,repoA,{onApplied}));
   if(read().workDocuments.activeId!==docA)throw Error("wrong restored exact active repo");
   const actual={active:read().workDocuments.activeId,repoPath:read().repoPath,tab:read().repoTab,commit:read().selectedCommitHash,drafts:read().commitDrafts};
   const qkey=["fixture-profile"];const callbacks=settingsSeedCallbacks(client,qkey);
   const older=callbacks.onMutate(),newer=callbacks.onMutate();
   const latest={...healed,sidebarCollapsed:false};
   await callbacks.onSuccess(latest,null,newer);
   await callbacks.onSuccess(healed,null,older);
   const after=client.getQueryData<typeof latest>(qkey);
   setProof({healed:{watch:healed.myWorkWatchedMergeRequests,team:healed.myWorkTeamLabels,diff:healed.diffViewMode,changes:healed.changesViewMode,theme:healed.theme,branch:healed.defaultBranch,composer:healed.commentComposerCollapsed},foreignLabel,foreignRepo,cancelKept,wrongKept,actual,latestSettingsKept:after?.sidebarCollapsed===false&&after.myWorkWatchedMergeRequests[0]===oldWatch,errors:[...errors]});
  }catch(e){setPreparedError(String(e))}
 };
 return <main><h1>Frozen profile renderer recovery fixture</h1><button onClick={()=>{void prepare().then(()=>setPrepared(true),e=>setPreparedError(String(e)))}}>Prepare synthetic old profile</button><button onClick={()=>void restore()}>Restore exact saved checkout</button><output aria-label="Prepared">{String(prepared)}</output><output aria-label="Recovery proof">{JSON.stringify(proof)}</output><output aria-label="Fixture error">{preparedError??""}</output></main>;
}
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={client}><PanelPortalBoundary><ConfigRecovery/></PanelPortalBoundary></QueryClientProvider>);
