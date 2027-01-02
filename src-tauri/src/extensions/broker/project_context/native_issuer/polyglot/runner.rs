//! Native direct language task owner. Shared process supervision, separate
//! provider receipts/tool trust/observations, no arbitrary shell or Node grant.
use super::*;
use crate::extensions::broker::project_task_plan::polyglot_plan::{self,DirectReady,DirectTool,ObservedFiles,Profile,Task};
#[derive(Clone)]
struct SourceObservation{lease:Uuid,identity:SnapshotIdentity,files:ObservedFiles}
#[derive(Clone)]struct DiscoverySeed{lease:Uuid,scope:Uuid,path:String,revision:String,source:String,tool:String}
#[derive(Clone)]struct Discovered{seed:DiscoverySeed,names:Vec<String>}
struct OwnedRun{lease:Uuid,scope:Uuid,handle:Arc<RunHandle>,discovery:Option<DiscoverySeed>}
#[derive(PartialEq,Eq)]
struct Consent{registration:Uuid,provider:String,tool:String,source:String,path:String,task:String}
#[derive(Default)]
pub(super) struct RunBook{observed:HashMap<Uuid,SourceObservation>,tools:HashMap<(Uuid,String),Arc<DirectTool>>,consents:Vec<Consent>,run:Option<OwnedRun>,discovered:HashMap<(Uuid,String),Discovered>}
impl RunBook{
    pub(super) fn observe(&mut self,lease:Uuid,scope:Uuid,value:&ScopedManifestSnapshot){if let Some(files)=polyglot_plan::observed(value){self.observed.insert(scope,SourceObservation{lease,identity:value.snapshot.identity.clone(),files});}else{self.observed.remove(&scope);}}
    pub(super) fn retire_all(&mut self){self.observed.clear();self.discovered.clear();if let Some(run)=self.run.take(){run.handle.stop();}}
    pub(super) fn retire(&mut self,lease:Uuid){self.observed.retain(|_,o|o.lease!=lease);self.discovered.retain(|_,d|d.seed.lease!=lease);if self.run.as_ref().is_some_and(|r|r.lease==lease){if let Some(r)=self.run.take(){r.handle.stop();}}}
    pub(super) fn clear(&mut self){self.retire_all();self.tools.clear();self.consents.clear();}
    fn tool(&self,registration:Uuid,provider:&str)->Option<Arc<DirectTool>>{self.tools.get(&(registration,provider.to_owned())).cloned()}
    fn save_tool(&mut self,registration:Uuid,provider:String,tool:Arc<DirectTool>){
        if self.tools.len()>=64&&!self.tools.contains_key(&(registration,provider.clone())){self.tools.clear();self.consents.clear();}
        self.consents.retain(|c|c.registration!=registration||c.provider!=provider);
        self.tools.insert((registration,provider),tool);
    }
    fn current(&self,lease:Uuid,scope:Uuid,handle:&Arc<RunHandle>)->bool{self.run.as_ref().is_some_and(|r|r.lease==lease&&r.scope==scope&&Arc::ptr_eq(&r.handle,handle))}
    fn handle(&self,lease:Uuid,scope:Uuid,id:Uuid)->Result<Arc<RunHandle>>{self.run.as_ref().filter(|r|r.lease==lease&&r.scope==scope&&r.handle.id==id).map(|r|r.handle.clone()).ok_or("language task receipt unavailable")}
}
struct ActiveScope{host:ProjectToolsHost,owner:Uuid,epoch:u64,lease:ProjectLease,receipt:Uuid,provider:ProjectProvider,profile:Option<Profile>}
fn active(window:&WebviewWindow,lease_id:&str,provider_id:&str,scope_id:&str,focus:bool)->Result<ActiveScope>{
    let(host,owner)=polyglot_owner(window,focus,true)?;let(epoch,_)=polyglot_enabled(window)?;let lease=host.active(owner,exact_id(lease_id)?,epoch)?;
    let receipt=exact_id(scope_id)?;let provider=scope(window,lease.id(),provider_id,receipt,epoch)?;
    let profile=Profile::from_provider(provider);Ok(ActiveScope{host,owner,epoch,lease,receipt,provider,profile})
}
fn same(window:&WebviewWindow,current:&ActiveScope,provider:&str)->Result<()> {
    let next=active(window,&current.lease.id().to_string(),provider,&current.receipt.to_string(),false)?;
    if !Arc::ptr_eq(&next.host.0,&current.host.0)||next.owner!=current.owner||next.epoch!=current.epoch||!Arc::ptr_eq(&next.lease.0,&current.lease.0){return Err("language task scope changed")}Ok(())
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct Capability{profile_supported:bool,available:bool,toolchain_label:Option<&'static str>}
#[tauri::command]
pub(crate) fn polyglot_tools_run_capability(window:WebviewWindow,lease_id:String,provider_id:String,scope_id:String)->std::result::Result<Capability,String>{
    let current=active(&window,&lease_id,&provider_id,&scope_id,false)?;
    let supported=supervisor::available()&&current.profile.is_some();
    let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;
    let book=poly.runs.lock().map_err(|_|"language project runs unavailable")?;
    let tool=book.tool(current.lease.registration(),&provider_id);
    Ok(Capability{profile_supported:supported,available:supported&&tool.is_some()&&book.observed.get(&current.receipt).is_some_and(|o|o.lease==current.lease.id()),toolchain_label:tool.as_ref().map(|v|v.label())})
}
#[tauri::command]
pub(crate) async fn polyglot_tools_trust_tool(window:WebviewWindow,lease_id:String,provider_id:String,scope_id:String)->std::result::Result<(),String>{
    let current=active(&window,&lease_id,&provider_id,&scope_id,true)?;
    let profile=current.profile.filter(|_|supervisor::available()).ok_or("this language native Runner is not available")?;
    let data=app_data(&window)?;require_registered(&data,&current.lease.0.target).await?;current.lease.verify_current(current.epoch).await?;
    let physical=Arc::new(Exclusive::take(&current.host.0.physical_picker)?);let expires=Instant::now()+PICK_TTL;
    same(&window,&current,&provider_id)?;
    let pick=|folder:bool,title:String|{
        let (tx,rx)=tokio::sync::oneshot::channel();let hold=physical.clone();
        let dialog=window.dialog().file().set_title(title);
        #[cfg(any(windows,target_os="macos"))] let dialog=dialog.set_parent(&window);
        if folder{dialog.set_can_create_directories(false).pick_folder(move|path|{let _hold=hold;let _=tx.send(path);});}else{dialog.pick_file(move|path|{let _hold=hold;let _=tx.send(path);});}rx
    };
    let selected=tokio::time::timeout_at(tokio::time::Instant::from_std(expires),pick(profile.is_jvm(),if profile.is_jvm(){"Choose installed JDK 17 or 21 root (contains bin/java and release)".into()}else{format!("Choose your installed {} executable",profile.label())})).await.map_err(|_|"tool selection expired")?.map_err(|_|"tool selection unavailable")?.ok_or("tool selection cancelled")?.into_path().map_err(|_|"installed tool unavailable")?;
    same(&window,&current,&provider_id)?;
    let dist=if profile.is_jvm(){let path=tokio::time::timeout_at(tokio::time::Instant::from_std(expires),pick(true,format!("Choose installed {} binary distribution root",profile.label()))).await.map_err(|_|"distribution selection expired")?.map_err(|_|"distribution selection unavailable")?.ok_or("distribution selection cancelled")?.into_path().map_err(|_|"installed distribution unavailable")?;Some(path)}else{None};
    same(&window,&current,&provider_id)?;
    let target=current.lease.0.clone();let epoch=current.epoch;let hold=physical.clone();
    let candidate=tauri::async_runtime::spawn_blocking(move||{let _hold=hold;let lease=ProjectLease(target);let root=lease.checkout(epoch,Instant::now())?;let mut live=||!lease.cancelled()&&Instant::now()<expires;if let Some(dist)=dist{DirectTool::inspect_jvm(profile,root,&selected,&dist,&mut live)}else{DirectTool::inspect(profile,root,&selected,&mut live)}}).await.map_err(|_|"toolchain proof unavailable")??;
    same(&window,&current,&provider_id)?;
    let(tx,rx)=tokio::sync::oneshot::channel();let hold=physical.clone();
    window.dialog().message(candidate.summary()).title("Trust installed project tool").kind(MessageDialogKind::Warning).buttons(MessageDialogButtons::OkCancelCustom("Trust for this project".into(),"Cancel".into())).parent(&window).show(move|ok|{let _hold=hold;let _=tx.send(ok);});
    if !tokio::time::timeout_at(tokio::time::Instant::from_std(expires),rx).await.map_err(|_|"tool trust expired")?.map_err(|_|"tool trust unavailable")?{return Err("tool trust cancelled".into())}
    same(&window,&current,&provider_id)?;
    let candidate=Arc::new(candidate);let proof=candidate.clone();let target=current.lease.0.clone();let hold=physical.clone();
    tauri::async_runtime::spawn_blocking(move||{let _hold=hold;let lease=ProjectLease(target);lease.checkout(epoch,Instant::now())?;proof.verify(&mut ||!lease.cancelled()&&Instant::now()<expires).map_err(|_|"installed tool changed")}).await.map_err(|_|"tool trust verification unavailable")??;
    current.lease.verify_current(current.epoch).await?;require_registered(&data,&current.lease.0.target).await?;same(&window,&current,&provider_id)?;
    let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;
    let mut book=poly.runs.lock().map_err(|_|"language project runs unavailable")?;
    if book.run.as_ref().is_some_and(|r|!r.handle.terminal()){return Err("stop current task before changing installed tool".into())}
    book.save_tool(current.lease.registration(),provider_id,candidate);Ok(())
}
#[tauri::command]
pub(crate) async fn polyglot_tools_run(window:WebviewWindow,lease_id:String,provider_id:String,scope_id:String,revision:String,manifest_path:String,manifest_digest:String,selector_kind:String,selector_name:String)->std::result::Result<ProjectRunStarted,String>{
    let current=active(&window,&lease_id,&provider_id,&scope_id,true)?;
    let profile=current.profile.filter(|_|supervisor::available()).ok_or("this language native Runner is not available")?;
    let task=Task::parse(profile,&selector_kind,&selector_name).ok_or("unsupported project task selector")?;
    exact_id(&revision)?;if manifest_path.len()>1024||manifest_digest.len()!=64{return Err("invalid project task source".into())}
    let data=app_data(&window)?;require_registered(&data,&current.lease.0.target).await?;current.lease.verify_current(current.epoch).await?;same(&window,&current,&provider_id)?;
    let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;
    let (observation,tool,handle,mut consent)={
        let mut book=poly.runs.lock().map_err(|_|"language project runs unavailable")?;
        let observed=book.observed.get(&current.receipt).filter(|o|o.lease==current.lease.id()&&o.identity.revision==revision&&o.files.get(&manifest_path)==Some(&manifest_digest)).ok_or("language source observation changed")?.clone();
        let tool=book.tool(current.lease.registration(),&provider_id).ok_or("installed language tool not trusted")?;
        if book.run.as_ref().is_some_and(|r|!r.handle.terminal()){return Err("a language task is already running".into())}
        let source=ring::digest::digest(&ring::digest::SHA256,&serde_json::to_vec(&observed.files).map_err(|_|"source proof unavailable")?).as_ref().iter().map(|b|format!("{b:02x}")).collect();
        let consent=Consent{registration:current.lease.registration(),provider:provider_id.clone(),tool:tool.fingerprint(),source,path:manifest_path.clone(),task:task.label()};
        let handle=RunHandle::new();book.run=Some(OwnedRun{lease:current.lease.id(),scope:current.receipt,handle:handle.clone(),discovery:None});(observed,tool,handle,consent)
    };
    drop(poly);
    let mut guard=RunGuard{handle:handle.clone(),published:false};
    let target=current.lease.0.clone();let epoch=current.epoch;let provider=current.provider;let child=handle.clone();let plan_task=task.clone();
    let ready=tauri::async_runtime::spawn_blocking(move||{let lease=ProjectLease(target);let root=lease.checkout(epoch,Instant::now())?;
        DirectReady::prepare(root,provider,observation.identity,observation.files,manifest_path,manifest_digest,plan_task,tool,&mut ||!lease.cancelled()&&!child.cancelled()).map_err(|_|"language task source or installed tool changed")}).await.map_err(|_|"language task preparation unavailable")??;
    same(&window,&current,&provider_id)?;
    consent.source=ready.source_fingerprint();
    let already={let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;let book=poly.runs.lock().map_err(|_|"language project runs unavailable")?;
        if let Some(name)=task.gradle_task_name(){let found=book.discovered.get(&(current.receipt,consent.path.clone())).filter(|d|d.seed.lease==current.lease.id()&&d.seed.scope==current.receipt&&d.seed.revision==revision&&d.seed.source==consent.source&&d.seed.tool==consent.tool&&d.names.iter().any(|v|v==name));if found.is_none(){return Err("Discover Gradle tasks for this exact project and source before Run".into());}}
        book.consents.contains(&consent)&&!task.is_discovery()};
    if !already{
        let physical=Arc::new(Exclusive::take(&current.host.0.physical_picker)?);let hold=physical.clone();let(tx,rx)=tokio::sync::oneshot::channel();
        window.dialog().message(format!("Run {} in this exact registered project?\n\nManifest: {}\n\nThis explicit task may execute project code, write files and access the network with your user permissions. Future clicks on the unchanged task reuse this consent during this session.",task.label(),consent.path)).title("Trust this project task").kind(MessageDialogKind::Warning).buttons(MessageDialogButtons::OkCancelCustom("Run task".into(),"Cancel".into())).parent(&window).show(move|ok|{let _hold=hold;let _=tx.send(ok);});
        if !tokio::time::timeout(Duration::from_secs(60),rx).await.map_err(|_|"language task consent expired")?.map_err(|_|"language task consent unavailable")?{return Err("language task cancelled".into())}
    }
    current.lease.verify_current(current.epoch).await?;require_registered(&data,&current.lease.0.target).await?;same(&window,&current,&provider_id)?;
    {let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;let mut book=poly.runs.lock().map_err(|_|"language project runs unavailable")?;if !book.current(current.lease.id(),current.receipt,&handle)||handle.cancelled(){return Err("language task receipt changed".into())}
        if task.is_discovery(){let seed=DiscoverySeed{lease:current.lease.id(),scope:current.receipt,path:consent.path.clone(),revision:revision.clone(),source:consent.source.clone(),tool:consent.tool.clone()};book.discovered.remove(&(current.receipt,consent.path.clone()));if let Some(run)=book.run.as_mut(){run.discovery=Some(seed);}}
        if !task.is_discovery()&&!book.consents.contains(&consent){if book.consents.len()>=128{book.consents.remove(0);}book.consents.push(consent);}}
    let monitor=handle.clone();let watch_window=window.clone();let watch_target=current.lease.0.clone();let watch_provider=provider_id.clone();let receipt=current.receipt;let epoch=current.epoch;let lease_id=current.lease.id();
    tauri::async_runtime::spawn(async move{let lease=ProjectLease(watch_target);while !monitor.terminal(){
        if lease.checkout(epoch,Instant::now()).is_err()||polyglot_owner(&watch_window,false,false).is_err()||scope(&watch_window,lease_id,&watch_provider,receipt,epoch).is_err(){monitor.stop();break;}
        tokio::time::sleep(Duration::from_millis(250)).await;
    }});
    let child=handle.clone();let target=current.lease.0.clone();
    tauri::async_runtime::spawn_blocking(move||{let lease=ProjectLease(target);supervisor::run_direct(ready,child.clone(),||!lease.cancelled()&&!child.cancelled());});
    guard.published=true;Ok(ProjectRunStarted{run_id:handle.id.to_string()})
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct LanguageRunStatus{#[serde(flatten)] status:RunStatus,#[serde(skip_serializing_if="Option::is_none")] discovered_tasks:Option<Vec<String>>}
#[tauri::command]
pub(crate) fn polyglot_tools_run_status(window:WebviewWindow,lease_id:String,provider_id:String,scope_id:String,run_id:String)->std::result::Result<LanguageRunStatus,String>{
    let current=active(&window,&lease_id,&provider_id,&scope_id,false)?;
    let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;
    let mut book=poly.runs.lock().map_err(|_|"language project runs unavailable")?;
    let handle=book.handle(current.lease.id(),current.receipt,exact_id(&run_id)?)?;let status=handle.status().map_err(str::to_owned)?;
    let discovered_tasks=if status.phase==RunPhase::Succeeded&&!status.truncated{
        if let Some(seed)=book.run.as_ref().and_then(|r|r.discovery.clone()){
            let names=polyglot_plan::gradle_candidates(&status.output);
            if book.observed.get(&current.receipt).is_some_and(|o|o.lease==seed.lease&&o.identity.revision==seed.revision){if book.discovered.len()>=256{book.discovered.clear();}book.discovered.insert((seed.scope,seed.path.clone()),Discovered{seed,names:names.clone()});Some(names)}else{None}
        }else{None}
    }else{None};
    Ok(LanguageRunStatus{status,discovered_tasks})
}
#[tauri::command]
pub(crate) fn polyglot_tools_stop(window:WebviewWindow,lease_id:String,scope_id:String,run_id:String)->std::result::Result<(),String>{
    polyglot_owner(&window,false,false)?;let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;
    let book=poly.runs.lock().map_err(|_|"language project runs unavailable")?;book.handle(exact_id(&lease_id)?,exact_id(&scope_id)?,exact_id(&run_id)?)?.stop();Ok(())
}

#[cfg(test)]
mod receipt_qualification_contract{
    use super::*;
    #[test]
    fn language_run_stop_receipt_is_bound_to_exact_lease_scope_and_run(){
        let mut book=RunBook::default();
        let lease=Uuid::new_v4();let scope=Uuid::new_v4();let handle=RunHandle::new();
        book.run=Some(OwnedRun{lease,scope,handle:handle.clone(),discovery:None});
        assert!(book.handle(Uuid::new_v4(),scope,handle.id).is_err());
        assert!(book.handle(lease,Uuid::new_v4(),handle.id).is_err());
        assert!(book.handle(lease,scope,Uuid::new_v4()).is_err());
        assert!(!handle.cancelled());
        let exact=book.handle(lease,scope,handle.id).expect("owned receipt");
        assert!(Arc::ptr_eq(&exact,&handle));
        exact.stop();assert!(handle.cancelled());
        book.retire(lease);assert!(book.handle(lease,scope,handle.id).is_err());
    }
}
