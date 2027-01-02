//! Separate multi-provider read-only checkout owner. Parent checkout proof is
//! not a plugin permission. Every scan requires the opaque provider receipt,
//! current enabled registry epoch, main window and exact active checkout lease.
use super::*;
pub(crate) mod runner;
#[cfg(all(test,target_os="linux"))]
pub(crate) mod lsp;
#[cfg(not(all(test,target_os="linux")))]
#[path="polyglot/lsp_held.rs"]
pub(crate) mod lsp;
use runner::RunBook;
use project_manifest_snapshot::{ProjectProvider,ScopedManifestSnapshot};
const PROVIDERS:&[&str]=&["ge.project.maven","ge.project.gradle","ge.project.cargo","ge.project.python","ge.project.go","ge.project.dotnet","ge.project.swift","ge.project.composer","ge.project.ruby","ge.project.cmake","ge.project.make"];
#[derive(Clone,Serialize)]
#[serde(rename_all="camelCase")]
struct ScopeReceipt{provider_id:&'static str,scope_id:String}
pub(super) struct ScopedLease{lease:Uuid,epoch:u64,receipts:Vec<ScopeReceipt>,#[cfg(all(test,target_os="linux"))] navigation:lsp::NavigationSlot}
impl ScopedLease{
    fn provider(&self,lease:Uuid,epoch:u64,provider:&str,scope:Uuid)->Result<ProjectProvider>{
        if self.lease!=lease||self.epoch!=epoch||!self.receipts.iter().any(|r|r.provider_id==provider&&r.scope_id==scope.to_string()){
            return Err("provider selection unavailable")
        }
        ProjectProvider::from_builtin(provider).ok_or("unknown project provider")
    }
}
pub(crate) struct PolyglotToolsHost{
    pub(super) host:ProjectToolsHost,
    pub(super) scoped:Mutex<Option<ScopedLease>>,
    runs:Mutex<RunBook>,
}
impl PolyglotToolsHost{
    pub(super) fn new(host:ProjectToolsHost)->Self{Self{host,scoped:Mutex::new(None),runs:Mutex::new(RunBook::default())}}
    pub(crate) fn attach_main_window(&self,window:&WebviewWindow){self.host.attach_main_window(window)}
    pub(super) fn invalidate(&self){self.host.invalidate();if let Ok(mut scopes)=self.scoped.lock(){*scopes=None;}if let Ok(mut runs)=self.runs.lock(){runs.clear();}}
}
pub(super) fn polyglot_owner(window:&WebviewWindow,focus:bool,visible:bool)->Result<(ProjectToolsHost,Uuid)>{
    if window.label()!="main"||(visible&&!window.is_visible().unwrap_or(false))||!app_origin(window)||
        (focus&&!window.is_focused().unwrap_or(false)){return Err("language project tools require the actual main application window")}
    let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;
    let host=poly.host.clone();let id=host.window()?;Ok((host,id))
}
pub(super) fn polyglot_enabled(window:&WebviewWindow)->Result<(u64,Vec<&'static str>)>{
    let app=window.app_handle();let store=Store::new(app_data(window)?,env!("CARGO_PKG_VERSION").into(),app.package_info().version.to_string());
    let(epoch,enabled)=store.enabled_builtin_set(PROVIDERS).map_err(|_|"language project preferences unavailable")?;
    if enabled.is_empty(){return Err("language project tools are disabled")}
    Ok((epoch,enabled))
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ScopedActivation{#[serde(flatten)] activation:Activation,scopes:Vec<ScopeReceipt>,go_navigation:Option<GoNavigationScope>}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct GoNavigationScope{scope_id:String,head:String}
fn mint_scopes(window:&WebviewWindow,host:&ProjectToolsHost,owner:Uuid,epoch:u64,activation:Activation)->Result<ScopedActivation>{
    let(current,actual_owner)=polyglot_owner(window,false,true)?;let(current_epoch,enabled)=polyglot_enabled(window)?;
    if !Arc::ptr_eq(&current.0,&host.0)||owner!=actual_owner||epoch!=current_epoch{return Err("language project selection changed")}
    let lease=exact_id(&activation.lease_id)?;
    let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;
    let mut slots=poly.scoped.lock().map_err(|_|"language project scopes unavailable")?;
    let active=host.active(owner,lease,epoch)?;
    let receipts:Vec<_>=enabled.into_iter().map(|provider_id|ScopeReceipt{provider_id,scope_id:Uuid::new_v4().to_string()}).collect();
    let go_navigation=if lsp::qualification_enabled(){receipts.iter().find(|x|x.provider_id=="ge.project.go").map(|x|GoNavigationScope{scope_id:x.scope_id.clone(),head:active.0.target.head.clone()})}else{None};
    *slots=Some(ScopedLease{lease,epoch,receipts:receipts.clone(),#[cfg(all(test,target_os="linux"))] navigation:lsp::NavigationSlot::default()});
    Ok(ScopedActivation{activation,scopes:receipts,go_navigation})
}
#[tauri::command]
pub(crate) fn polyglot_tools_begin(window:WebviewWindow,expected_repo_path:String)->std::result::Result<SelectionRequest,String>{
    let(host,id)=polyglot_owner(&window,false,true)?;let(epoch,_)=polyglot_enabled(&window)?;
    let request=host.begin(id,expected_repo_path,epoch)?;
    let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;
    *poly.scoped.lock().map_err(|_|"language project scopes unavailable")?=None;
    poly.runs.lock().map_err(|_|"language project runs unavailable")?.retire_all();
    Ok(SelectionRequest{request_id:request.nonce.to_string()})
}
#[tauri::command]
pub(crate) async fn polyglot_tools_activate(window:WebviewWindow,request_id:String)->std::result::Result<ScopedActivation,String>{
    let(host,id)=polyglot_owner(&window,true,true)?;let(epoch,_)=polyglot_enabled(&window)?;
    let activation=activate_for(window.clone(),request_id,host.clone(),id,epoch).await?;
    mint_scopes(&window,&host,id,epoch,activation).map_err(str::to_owned)
}
#[tauri::command]
pub(crate) async fn polyglot_tools_select(window:WebviewWindow,request_id:String,registration_id:String)->std::result::Result<ScopedActivation,String>{
    let(host,id)=polyglot_owner(&window,false,true)?;let(epoch,_)=polyglot_enabled(&window)?;
    let activation=select_for(window.clone(),request_id,registration_id,host.clone(),id,epoch).await?;
    mint_scopes(&window,&host,id,epoch,activation).map_err(str::to_owned)
}
fn scope(window:&WebviewWindow,lease:Uuid,provider:&str,receipt:Uuid,epoch:u64)->Result<ProjectProvider>{
    if provider.len()>64{return Err("invalid project provider")};
    let(current_epoch,enabled)=polyglot_enabled(window)?;
    if current_epoch!=epoch||!enabled.contains(&provider){return Err("language project provider disabled or changed")}
    let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;
    let slots=poly.scoped.lock().map_err(|_|"language project scopes unavailable")?;
    slots.as_ref().ok_or("language project scopes unavailable")?.provider(lease,epoch,provider,receipt)
}
#[tauri::command]
pub(crate) async fn polyglot_tools_scan(window:WebviewWindow,lease_id:String,provider_id:String,scope_id:String)->std::result::Result<ScopedManifestSnapshot,String>{
    let(host,id)=polyglot_owner(&window,false,true)?;let(epoch,_)=polyglot_enabled(&window)?;
    let lease=host.active(id,exact_id(&lease_id)?,epoch)?;let receipt=exact_id(&scope_id)?;
    let provider=scope(&window,lease.id(),&provider_id,receipt,epoch)?;
    let data=app_data(&window)?;let slot=Arc::new(Exclusive::take(&host.0.collecting)?);
    if let Err(error)=require_registered(&data,&lease.0.target).await{host.revoke_registration(&lease);return Err(error.into())}
    lease.verify_current(epoch).await?;
    scope(&window,lease.id(),&provider_id,receipt,epoch)?;
    let held=slot.clone();let target=lease.0.clone();let observation=Uuid::new_v4().to_string();
    let result=tauri::async_runtime::spawn_blocking(move||{
        let _hold=held;let lease=ProjectLease(target);
        let identity=SnapshotIdentity{checkout_id:lease.registration().to_string(),worktree_id:lease.0.target.worktree.to_string(),generation:receipt.to_string(),revision:observation};
        let root=lease.checkout(epoch,Instant::now())?;
        project_manifest_snapshot::collect_scoped(provider,root,identity,||!lease.cancelled()).map_err(|_|"language manifest scan stale or unavailable")
    }).await.map_err(|_|"language manifest scan did not complete")??;
    let(current,window_id)=polyglot_owner(&window,false,true)?;
    if !Arc::ptr_eq(&current.0,&host.0)||window_id!=id{return Err("language project selection changed".into())}
    lease.verify_current(epoch).await?;
    if let Err(error)=require_registered(&data,&lease.0.target).await{host.revoke_registration(&lease);return Err(error.into())}
    let(current,window_id)=polyglot_owner(&window,false,true)?;
    if !Arc::ptr_eq(&current.0,&host.0)||window_id!=id{return Err("language project selection changed".into())}
    scope(&window,lease.id(),&provider_id,receipt,epoch)?;
    // Publication also verifies same active native lease/generation. The
    // provider scope is never used to populate Node task observations.
    let result=host.0.selections.publish_project_result(&lease,epoch,Instant::now(),result).map_err(str::to_owned)?;
    let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;
    poly.runs.lock().map_err(|_|"language project runs unavailable")?.observe(lease.id(),receipt,&result);
    Ok(result)
}
#[tauri::command]
pub(crate) fn polyglot_tools_cancel(window:WebviewWindow,request_id:String)->std::result::Result<(),String>{
    let(host,id)=polyglot_owner(&window,false,false)?;host.cancel(id,exact_id(&request_id)?,false).map_err(str::to_owned)
}
#[tauri::command]
pub(crate) fn polyglot_tools_retire(window:WebviewWindow,lease_id:String)->std::result::Result<(),String>{
    let(host,id)=polyglot_owner(&window,false,false)?;let lease=exact_id(&lease_id)?;host.cancel(id,lease,true)?;
    let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;
    let mut slots=poly.scoped.lock().map_err(|_|"language project scopes unavailable")?;
    if slots.as_ref().is_some_and(|s|s.lease==lease){*slots=None;}
    poly.runs.lock().map_err(|_|"language project runs unavailable")?.retire(lease);
    Ok(())
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn provider_receipt_is_exact_and_cannot_cross_node_or_epoch(){
        let lease=Uuid::new_v4();let receipt=Uuid::new_v4();
        let scoped=ScopedLease{lease,epoch:4,receipts:vec![ScopeReceipt{provider_id:"ge.project.cargo",scope_id:receipt.to_string()}],#[cfg(all(test,target_os="linux"))] navigation:lsp::NavigationSlot::default()};
        assert_eq!(scoped.provider(lease,4,"ge.project.cargo",receipt).unwrap(),ProjectProvider::Cargo);
        assert!(scoped.provider(lease,4,"ge.project.python",receipt).is_err());
        assert!(scoped.provider(lease,4,"ge.project.node",receipt).is_err());
        assert!(scoped.provider(lease,5,"ge.project.cargo",receipt).is_err());
        assert!(scoped.provider(Uuid::new_v4(),4,"ge.project.cargo",receipt).is_err());
    }
}
