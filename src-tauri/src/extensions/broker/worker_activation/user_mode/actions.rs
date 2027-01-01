//! Native-only explicit form action lane. Same held Worker and owner lease,
//! but exactly one context-only call; never opens ordinary Host permissions.
use super::*;
use super::super::user_mode_host::{HostFrame,manifest::actions::{
    ActionDeclaration,ActionSubmission,ActionSurface,ResultTone,ResultRow,ResultTable,validate_submission,validate_result,
}};
use std::collections::BTreeMap;
use tauri::Emitter;

/// Invalidation only, no declaration, identity, data, authority or native
/// execution. The frontend must requery the actual catalog. Target the exact
/// current visible packaged native main Window, not a renderer-supplied label.
pub(crate) fn invalidate_window(window:&WebviewWindow){
    let Ok(owner)=UserModeOwner::capture_observer(window)else{return;};
    if owner.recheck(window).is_ok(){
        let _=window.emit_to(tauri::EventTarget::window(window.label()),"user-mode-actions-invalidated",());
    }
}
pub(crate) fn invalidate_app(app:&tauri::AppHandle){
    if let Some(window)=app.get_webview_window("main"){invalidate_window(&window);}
}
pub(super) fn request_nonce(raw:&str)->Result<Uuid>{
    let id=Uuid::parse_str(raw).map_err(|_|unavailable())?;
    if id.get_version_num()!=4||id.get_variant()!=uuid::Variant::RFC4122||id.to_string()!=raw{return Err(unavailable());}Ok(id)
}


#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ActionCatalogEntry{exact:Exact,action:ActionDeclaration}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ActionCatalog{
    kind:&'static str,target_prepared:bool,worker_available:bool,actions:Vec<ActionCatalogEntry>,
    #[serde(skip_serializing_if="Option::is_none")] expires_in_ms:Option<u64>,
}
/// Optional presentation filter for the MR toolbar. The declaration still
/// runs only against the explicitly native-prepared local checkout and HEAD.
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct MrActionScope{repo_path:String,head_sha:String}
fn unavailable_mr_catalog()->ActionCatalog{
    ActionCatalog{kind:"user-mode-actions",target_prepared:false,worker_available:false,actions:Vec::new(),expires_in_ms:None}
}
#[tauri::command]
pub(crate) async fn executable_user_mode_action_catalog(window:WebviewWindow,mr_scope:Option<MrActionScope>)->Result<ActionCatalog>{
    let owner=UserModeOwner::capture(&window)?;
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    let target=if let Some(scope)=&mr_scope{
        match tokio::time::timeout(CONFIRM_LIMIT,WorkerTargetLease::capture_user_mode_matching(&window,&scope.repo_path,&scope.head_sha)).await{
            Ok(Ok(target))=>Some(target),
            _=>return Ok(unavailable_mr_catalog()),
        }
    }else{None};
    let scoped=target.is_some();
    let actions=operation(window.app_handle().clone(),move|store|{
        let mut entries=Vec::new();
        for exact in store.quarantine_list()?{
            let (enabled,developer_allowed,compatible,role)=store.user_mode_status(&exact)?;
            if !enabled||!developer_allowed||!compatible||!matches!(role,"action-only"|"typed-consumer"){continue;}
            let (profile,_component)=typed_material(&store,&exact)?;
            for action in profile.actions(){
                if entries.len()>=128{return Err(invalid("Too many user-mode action declarations."));}
                entries.push(ActionCatalogEntry{exact:exact.clone(),action:action.clone()});
            }
        }
        if scoped{entries.retain(|entry|entry.action.surfaces.iter().any(|surface|matches!(surface,ActionSurface::Mr|ActionSurface::ContextMenu)));}
        Ok(entries)
    }).await?;
    if scoped&&actions.is_empty(){return Ok(unavailable_mr_catalog());}
    let available=tokio::time::timeout(CONFIRM_LIMIT,runtime.worker(window.app_handle().clone())).await
        .is_ok_and(|worker|worker.is_ok());
    owner.recheck(&window)?;
    let expires_in_ms=if let Some(target)=&target{
        if !tokio::time::timeout(CONFIRM_LIMIT,target.recheck_user_mode(&window)).await.is_ok_and(|result|result.is_ok())||target.confirm_current_head_generation().is_err(){
            return Ok(unavailable_mr_catalog());
        }
        Some(target.deadline().saturating_duration_since(Instant::now()).as_millis() as u64)
    }else{None};
    Ok(ActionCatalog{kind:"user-mode-actions",target_prepared:target.is_some()||WorkerTargetLease::user_mode_prepared(&window),
        worker_available:available,actions,expires_in_ms})
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ActionResult{
    kind:&'static str,exact:Exact,action_id:String,request_id:String,revision:String,generation:String,
    title:String,summary:String,tone:ResultTone,rows:Vec<ResultRow>,
    #[serde(skip_serializing_if="Option::is_none")] table:Option<ResultTable>,
    language_sandbox:bool,os_containment:bool,protected_mode:bool,
}
#[tauri::command]
pub(crate) async fn executable_user_mode_action_run(window:WebviewWindow,identity:Exact,action_id:String,request_id:String,
    values:Vec<ActionSubmission>,mr_scope:Option<MrActionScope>)->Result<ActionResult>{
    let owner=UserModeOwner::capture(&window)?;
    let request=request_nonce(&request_id)?;
    if !super::super::user_mode_host::manifest::actions::id_valid(&action_id){return Err(unavailable());}
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    let lease=runtime.reserve_action(identity.clone(),owner.window_nonce(),request,action_id.clone())?;
    let check=identity.clone();
    let (profile,component)=operation(window.app_handle().clone(),move|store|typed_material(&store,&check)).await?;
    let action=profile.actions().iter().find(|action|action.id==action_id).cloned().ok_or_else(unavailable)?;
    if mr_scope.is_some()&&!action.surfaces.iter().any(|surface|matches!(surface,ActionSurface::Mr|ActionSurface::ContextMenu)){return Err(unavailable());}
    let data=validate_submission(&action,values).map_err(|_|unavailable())?;
    let target=tokio::time::timeout(CONFIRM_LIMIT,async{
        if let Some(scope)=&mr_scope{
            WorkerTargetLease::capture_user_mode_matching(&window,&scope.repo_path,&scope.head_sha).await
        }else{WorkerTargetLease::capture_user_mode(&window).await}
    }).await.map_err(|_|unavailable())?.map_err(|_|unavailable())?;
    let checkout=target.display_checkout().map_err(|_|unavailable())?;
    let revision=target.context().head().to_owned();
    let exact_input=serde_json::to_string(&data).map_err(|_|unavailable())?;
    let p=&identity.identity;
    owner.recheck(&window)?;runtime.check(&lease)?;
    confirm(&window,lease.signal.clone(),"Run user-mode extension action",format!(
        "Plugin: {} @ {}\nPublisher label (unverified): {}\nPackage SHA-256: {}\nCheckout: {}\nRevision: {}\nAction: {} ({})\nExact submitted field IDs and values (JSON):\n{}\n\nOne read-only view calculation. Only this revision and the submitted fields are sent. No file content, Git mutation, additional Host permissions, commands, network or background grants. Untrusted plugin output. Language sandbox; no OS containment or independent protected approval.",
        p.id,p.version,p.publisher,p.package_sha256,checkout,revision,action.title,action.id,exact_input),"Run once").await?;
    owner.recheck(&window)?;runtime.check(&lease)?;
    let deadline=target.deadline().min(Instant::now().checked_add(RUN_LIMIT).ok_or_else(unavailable)?);
    let context=UserModeInvocationContext{runtime:&runtime,lease,identity,target,deadline,nonce:Uuid::new_v4(),
        profile:Some(profile),approved_permissions:BTreeSet::new(),provider_decisions:Vec::new(),review_note:Mutex::new(None)};
    context.recheck(&window).await?;
    let worker=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),runtime.worker(window.app_handle().clone())).await
        .map_err(|_|unavailable())??;
    let wire=WireIdentity{run:*context.nonce.as_bytes(),generation:*Uuid::new_v4().as_bytes(),
        component:sha(&component),input:sha(&[])};
    let until=deadline.min(Instant::now().checked_add(MAX_LIFETIME).ok_or_else(unavailable)?);
    let result=run_action(worker,&context,&window,wire,component,(&action,&revision,data),until).await?;
    if result.status!=WorkerStatus::Ok{return Err(unavailable());}
    let output=validate_result(&result.output,&action,&revision).map_err(|_|unavailable())?;
    context.recheck(&window).await?;owner.recheck(&window)?;
    context.with_current_reply(||ActionResult{kind:"user-mode-action",exact:context.identity.clone(),
        action_id:action.id,request_id,revision,generation:context.target.context().generation().to_string(),
        title:output.title,summary:output.summary,tone:output.tone,rows:output.rows,table:output.table,
        language_sandbox:true,os_containment:false,protected_mode:false})
}
/// Match the exact action request, never a newer ordinary or action run.
/// A pre-admission cancellation tombstones this correlation ID only.
#[tauri::command]
pub(crate) async fn executable_user_mode_action_cancel(window:WebviewWindow,identity:Exact,action_id:String,request_id:String)->Result<UserModeCancel>{
    let owner=UserModeOwner::capture_observer(&window)?;
    let request=request_nonce(&request_id)?;
    if !super::super::user_mode_host::manifest::actions::id_valid(&action_id){return Err(unavailable());}
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    owner.recheck(&window)?;
    let requested=owner.with_commit(||runtime.cancel_action(&identity,owner.window_nonce(),request,&action_id))?;
    Ok(UserModeCancel{kind:"cancel-requested",requested})
}
fn context_reply(frame:HostFrame,run:[u8;16],action:&ActionDeclaration,revision:&str,data:BTreeMap<String,serde_json::Value>)->Result<HostFrame>{
    if frame.kind!=HostFrameKind::Call||frame.run!=run||frame.sequence!=1||frame.payload!=br#"{"op":"context"}"#{
        return Err(unavailable());
    }
    let mut payload=vec![0];
    payload.extend(serde_json::to_vec(&serde_json::json!({"actionId":action.id,"revision":revision,"input":data})).map_err(|_|unavailable())?);
    Ok(HostFrame{kind:HostFrameKind::Reply,run,sequence:1,payload})
}
async fn run_action(mut worker:UserModeWorker,context:&UserModeInvocationContext<'_>,window:&WebviewWindow,
    wire:WireIdentity,component:Vec<u8>,view:(&ActionDeclaration,&str,BTreeMap<String,serde_json::Value>),deadline:Instant)->Result<WorkerResult>{
    let (action,revision,data)=view;
    use tokio::io::AsyncReadExt;
    use std::process::Stdio;
    let (worker,path,cwd)=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),
        tauri::async_runtime::spawn_blocking(move||{
            let (path,cwd)=worker.checked_host_path().map_err(|_|unavailable())?;
            Ok::<_,String>((worker,path,cwd))
        })).await.map_err(|_|unavailable())?.map_err(|_|unavailable())??;
    context.recheck(window).await?;
    if Instant::now()>=deadline{return Err(unavailable());}
    let initial=initial_frame(wire,&component).map_err(|_|unavailable())?;
    let mut command=tokio::process::Command::new(path);
    command.arg("--worker-user-mode-host-v1").current_dir(cwd).env_clear()
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);
    #[cfg(windows)]{command.creation_flags(0x0800_0000);}
    let mut owned=HostChild{child:Some(command.spawn().map_err(|_|unavailable())?),
        signal:context.lease.signal.clone(),provider_hold:None};
    let child=owned.child.as_mut().ok_or_else(unavailable)?;
    let mut input=child.stdin.take().ok_or_else(unavailable)?;
    let mut output=child.stdout.take().ok_or_else(unavailable)?;
    let exchange=async{
        write_frame(&mut CheckedPipe{writer:&mut input,gate:context},&initial,deadline).await.map_err(|_|unavailable())?;
        let frame=read_frame(&mut output,deadline).await.map_err(|_|unavailable())?;
        context.recheck(window).await?;
        let reply=context_reply(frame,wire.run,action,revision,data)?;
        write_frame(&mut CheckedPipe{writer:&mut input,gate:context},&reply,deadline).await.map_err(|_|unavailable())?;
        let frame=read_frame(&mut output,deadline).await.map_err(|_|unavailable())?;
        // A second call, replay, extra frame or early terminal is denied.
        let terminal=final_frame(wire,1,frame).map_err(|_|unavailable())?;
        drop(input);
        let mut extra=[0u8;1];
        if output.read(&mut extra).await.map_err(|_|unavailable())?!=0{return Err(unavailable());}
        if !child.wait().await.map_err(|_|unavailable())?.success(){return Err(unavailable());}
        Ok(terminal)
    };
    let monitoring=async{
        loop{tokio::time::sleep(Duration::from_millis(100)).await;
            context.confirm_current()?;}
    };
    let result=tokio::select!{
        result=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),exchange)=>result.map_err(|_|unavailable())??,
        observed=monitoring=>{let _:std::result::Result<(),String>=observed;return Err(unavailable())},
    };
    drop(owned.child.take());
    let signal=context.lease.signal.clone();
    tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),
        tauri::async_runtime::spawn_blocking(move||{
            let mut worker=worker;let _held=signal;worker.recheck().map_err(|_|unavailable())
        })).await.map_err(|_|unavailable())?.map_err(|_|unavailable())??;
    context.confirm_current()?;
    if Instant::now()>=deadline{return Err(unavailable());}
    Ok(result)
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn action_request_correlation_must_be_canonical_v4(){
        let id=Uuid::new_v4();assert_eq!(request_nonce(&id.to_string()).unwrap(),id);
        assert!(request_nonce(&id.simple().to_string()).is_err());
        assert!(request_nonce(&Uuid::nil().to_string()).is_err());
    }
    #[test]
    fn action_child_context_is_one_exact_call_not_ordinary_host(){
        let action:ActionDeclaration=serde_json::from_value(serde_json::json!({"id":"inspect","title":"Inspect","surfaces":["form"],"fields":[]})).unwrap();
        let run=[7;16];
        let frame=|op:&str,sequence,run|HostFrame{kind:HostFrameKind::Call,run,sequence,payload:op.as_bytes().to_vec()};
        let revision="a".repeat(40);
        let reply=context_reply(frame(r#"{"op":"context"}"#,1,run),run,&action,&revision,BTreeMap::new()).unwrap();
        assert_eq!(reply.payload[0],0);
        let returned:serde_json::Value=serde_json::from_slice(&reply.payload[1..]).unwrap();
        assert_eq!(returned["actionId"],"inspect");assert_eq!(returned["revision"],revision);
        for bad in [frame(r#"{"op":"storage-get","key":"private"}"#,1,run),frame(r#"{"op":"context"}"#,2,run),frame(r#"{"op":"context"}"#,1,[9;16])]{
            assert!(context_reply(bad,run,&action,&revision,BTreeMap::new()).is_err());
        }
    }
}
