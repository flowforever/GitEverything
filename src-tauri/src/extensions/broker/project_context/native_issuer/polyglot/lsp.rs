//! Bounded one-query LSP session. Linux gopls only. Never a generic process or
//! RPC bridge. Installed executable is explicitly selected and approved in the
//! native owner. No workspace editing capability is advertised or accepted.
use super::*;
use serde_json::{json,Value};
use ring::digest::SHA256;
#[cfg(all(test,target_os="linux"))]
use ring::digest::Context;
use std::{io::{Read,Write},path::{Path,PathBuf},time::{Duration,Instant}};

const BUDGET:Duration=Duration::from_secs(30);
const MAX_FRAME:usize=1024*1024;
const MAX_FILE:usize=256*1024;
const MAX_RESULTS:usize=100;
/// Deliberately held. Even an ordinary debug app cannot enable this seam.
/// A qualified native test harness alone may exercise it; no renderer flag,
/// Cargo feature, preference, environment or machine detection changes this.
pub(super) const fn qualification_enabled()->bool{cfg!(all(test,target_os="linux"))}
fn require_qualification()->Result<()>{if qualification_enabled(){Ok(())}else{Err("Go language navigation is pending native qualification")}}

#[derive(Default)]
pub(super) struct NavigationSlot{active:Option<(Uuid,Arc<AtomicBool>)>,cancelled:Vec<Uuid>,last:Option<RetainedNavigation>}
struct NavigationOperation(Arc<AtomicBool>);
impl Drop for NavigationOperation{fn drop(&mut self){self.0.store(true,Ordering::Release);}}
impl NavigationSlot{
    fn begin(&mut self,id:Uuid)->Result<NavigationOperation>{
        if self.cancelled.contains(&id)||self.active.as_ref().is_some_and(|(_,flag)|!flag.load(Ordering::Acquire)){return Err("language navigation cancelled or busy")}
        self.last=None;let flag=Arc::new(AtomicBool::new(false));self.active=Some((id,flag.clone()));Ok(NavigationOperation(flag))
    }
    fn cancel(&mut self,id:Uuid){
        if self.last.as_ref().is_some_and(|r|r.id==id){self.last=None;}
        if let Some((active,flag))=&self.active{if *active==id{flag.store(true,Ordering::Release);}}
        if !self.cancelled.contains(&id){if self.cancelled.len()>=64{self.cancelled.remove(0);}self.cancelled.push(id);}
    }
}
fn operation(window:&WebviewWindow,lease:Uuid,receipt:Uuid,epoch:u64,id:Uuid,cancel:bool)->Result<Option<NavigationOperation>>{
    let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;
    let mut slots=poly.scoped.lock().map_err(|_|"language project scopes unavailable")?;
    let current=slots.as_mut().ok_or("language project scopes unavailable")?;
    current.provider(lease,epoch,"ge.project.go",receipt)?;
    if cancel{current.navigation.cancel(id);Ok(None)}else{current.navigation.begin(id).map(Some)}
}
#[tauri::command]
pub(crate) async fn polyglot_tools_cancel_navigation(window:WebviewWindow,lease_id:String,scope_id:String,request_id:String)->std::result::Result<(),String>{
    require_qualification()?;
    let(host,id)=polyglot_owner(&window,false,false)?;let(epoch,_)=polyglot_enabled(&window)?;
    let lease=host.active(id,exact_id(&lease_id)?,epoch)?;let receipt=exact_id(&scope_id)?;
    operation(&window,lease.id(),receipt,epoch,exact_id(&request_id)?,true).map(|_|()).map_err(str::to_owned)
}

#[derive(Clone,Copy,Deserialize)]
#[serde(rename_all="camelCase")]
pub(crate) enum NavigationKind{Definition,References}
impl NavigationKind{fn method(self)->&'static str{match self{Self::Definition=>"textDocument/definition",Self::References=>"textDocument/references"}}}
#[derive(Clone,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct NavigationRequest{request_id:String,path:String,head:String,source_digest:String,line:u32,character:u32,kind:NavigationKind}
#[derive(Clone,Copy,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
struct Position{line:u32,character:u32}
#[derive(Clone,Copy,Serialize,Deserialize,PartialEq,Eq)]
#[serde(deny_unknown_fields)]
struct Range{start:Position,end:Position}
#[derive(Clone,Serialize)]
#[serde(rename_all="camelCase")]
struct Location{path:String,range:Range,source_digest:String}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct NavigationResult{request_id:String,lease_id:String,scope_id:String,provider_id:&'static str,head:String,path:String,source_digest:String,locations:Vec<Location>,partial:bool}
#[derive(Clone)]
struct RetainedNavigation{id:Uuid,expires:Instant,head:String,path:String,source_digest:String,module_digest:String,locations:Vec<Location>}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct TargetRead{lease_id:String,scope_id:String,request_id:String,target_index:usize,head:String,target:Location,text:String}
fn retained(window:&WebviewWindow,lease:Uuid,receipt:Uuid,epoch:u64,id:Uuid)->Result<RetainedNavigation>{
    scope(window,lease,"ge.project.go",receipt,epoch)?;
    let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;
    let slots=poly.scoped.lock().map_err(|_|"language project scopes unavailable")?;
    let current=slots.as_ref().ok_or("language project scopes unavailable")?;
    current.provider(lease,epoch,"ge.project.go",receipt)?;
    current.navigation.last.as_ref().filter(|v|v.id==id&&Instant::now()<v.expires).cloned().ok_or("language result expired or changed")
}
#[tauri::command]
pub(crate) async fn polyglot_tools_read_navigation_target(window:WebviewWindow,lease_id:String,scope_id:String,request_id:String,target_index:usize)->std::result::Result<TargetRead,String>{
    require_qualification()?;
    let(host,owner)=polyglot_owner(&window,false,true)?;let(epoch,_)=polyglot_enabled(&window)?;
    let lease=host.active(owner,exact_id(&lease_id)?,epoch)?;let receipt=exact_id(&scope_id)?;let id=exact_id(&request_id)?;
    let proof=retained(&window,lease.id(),receipt,epoch,id)?;
    let target=proof.locations.get(target_index).ok_or("language destination unavailable")?.clone();
    if lease.0.target.head!=proof.head{return Err("language revision changed".into())}
    let data=app_data(&window)?;let read_slot=Arc::new(Exclusive::take(&host.0.collecting)?);require_registered(&data,&lease.0.target).await?;lease.verify_current(epoch).await?;
    let held=lease.0.clone();let dest=target.clone();let observed=proof.clone();let w=window.clone();
    let text=tauri::async_runtime::spawn_blocking(move||{
        let _read_slot=read_slot;let lease=ProjectLease(held);let root=lease.checkout(epoch,Instant::now())?;let deadline=Instant::now()+Duration::from_secs(5);
        let mut live=||!lease.cancelled()&&retained(&w,lease.id(),receipt,epoch,id).is_ok();
        if module_digest(root,&observed.path,deadline,&mut live)?!=observed.module_digest{return Err("Go module changed")}
        if digest_string(source(root,&observed.path,deadline,&mut live)?.as_bytes())!=observed.source_digest{return Err("language source changed")}
        let text=source(root,&dest.path,deadline,&mut live)?;
        if digest_string(text.as_bytes())!=dest.source_digest||!valid_position(&text,dest.range.start)||!valid_position(&text,dest.range.end){return Err("language destination changed")}
        Ok::<_,&'static str>(text)
    }).await.map_err(|_|"language destination verification failed")??;
    require_registered(&data,&lease.0.target).await?;lease.verify_current(epoch).await?;
    retained(&window,lease.id(),receipt,epoch,id)?;
    host.0.selections.publish_project_result(&lease,epoch,Instant::now(),TargetRead{lease_id,scope_id,request_id,target_index,head:proof.head,target,text}).map_err(str::to_owned)
}
fn check(deadline:Instant,live:&mut impl FnMut()->bool)->Result<()>{if Instant::now()>=deadline||!live(){Err("language navigation expired or changed")}else{Ok(())}}
fn rel(path:&str)->bool{!path.is_empty()&&path.len()<=2048&&path.split('/').count()<=128&&path.split('/').all(|s|!s.is_empty()&&s.len()<=255&&s!="."&&s!=".."&&!s.eq_ignore_ascii_case(".git")&&!s.chars().any(|c|c.is_control()||matches!(c,'\\'|':'|'%'|'?'|'#')))}
fn digest_string(bytes:&[u8])->String{ring::digest::digest(&SHA256,bytes).as_ref().iter().map(|b|format!("{b:02x}")).collect()}
fn valid_position(text:&str,p:Position)->bool{
    let Some(line)=text.split('\n').nth(p.line as usize)else{return false};
    let line=line.strip_suffix('\r').unwrap_or(line);
    let mut offset=0u32;
    for c in line.chars(){if offset==p.character{return true;}offset+=c.len_utf16() as u32;}
    offset==p.character
}
fn source(root:&ExactDirectory,path:&str,deadline:Instant,live:&mut impl FnMut()->bool)->Result<String>{
    if !path.ends_with(".go"){return Err("unsupported Go source path")}read_exact(root,path,deadline,live)
}
fn read_exact(root:&ExactDirectory,path:&str,deadline:Instant,live:&mut impl FnMut()->bool)->Result<String>{
    check(deadline,live)?;if !rel(path){return Err("unsupported local source path")}
    let parent=path.rsplit_once('/').map_or("",|(p,_)|p);
    let dir=ExactDirectory::capture(&root.path().join(parent)).map_err(|_|"language source parent unavailable")?;
    if dir.path()!=root.path().join(parent){return Err("language source redirected")}
    let leaf=path.rsplit('/').next().ok_or("invalid language source")?;
    let file=project_manifest_snapshot::open_regular(&dir,leaf).map_err(|_|"language source unavailable")?;
    let before=project_manifest_snapshot::stamp(&file,true).map_err(|_|"language source linked or invalid")?;
    let mut file=file;let mut bytes=Vec::new();(&mut file).take(MAX_FILE as u64+1).read_to_end(&mut bytes).map_err(|_|"language source unavailable")?;
    let after=project_manifest_snapshot::open_regular(&dir,leaf).map_err(|_|"language source changed")?;
    if before.identity.0!=project_manifest_snapshot::stamp(root.held_file(),false).map_err(|_|"language root unavailable")?.identity.0||before.length!=bytes.len() as u64||bytes.len()>MAX_FILE||project_manifest_snapshot::stamp(&file,true).map_err(|_|"language source changed")?!=before||project_manifest_snapshot::stamp(&after,true).map_err(|_|"language source changed")?!=before{return Err("language source changed or too large")}
    dir.verify().map_err(|_|"language source parent changed")?;root.verify().map_err(|_|"language project changed")?;
    check(deadline,live)?;let text=String::from_utf8(bytes).map_err(|_|"language source must be UTF-8")?;if text.starts_with('\u{feff}')||text.replace("\r\n", "").contains('\r'){return Err("unsupported source newline or byte order mark")}Ok(text)
}
fn module_digest(root:&ExactDirectory,path:&str,deadline:Instant,live:&mut impl FnMut()->bool)->Result<String>{
    // The first profile is a root go.mod project, not GOPATH, nested modules
    // or external replace/workspace configurations. No ancestor discovery.
    let manifest=read_exact(root,"go.mod",deadline,live)?;
    if !manifest.lines().any(|line|line.split_whitespace().next()==Some("module"))||manifest.lines().any(|line|line.split_whitespace().next()==Some("replace")){return Err("unsupported Go module configuration")}
    let mut parent=PathBuf::new();
    for segment in path.split('/').take(path.split('/').count().saturating_sub(1)){
        check(deadline,live)?;parent.push(segment);
        match std::fs::symlink_metadata(root.path().join(&parent).join("go.mod")){Err(e)if e.kind()==std::io::ErrorKind::NotFound=>{},_=>return Err("nested Go module unavailable")}
    }
    Ok(digest_string(manifest.as_bytes()))
}
fn file_url(path:&Path)->Result<String>{tauri::Url::from_file_path(path).map(|u|u.to_string()).map_err(|_|"unsupported local source URI")}
fn response_path(root:&ExactDirectory,uri:&str)->Option<String>{
    if uri.len()>4096{return None;}let url=tauri::Url::parse(uri).ok()?;
    if url.scheme()!="file"||url.host_str().is_some()||url.query().is_some()||url.fragment().is_some(){return None}
    let path=url.to_file_path().ok()?;let relative=path.strip_prefix(root.path()).ok()?.to_str()?.to_owned();
    if !rel(&relative)||!relative.ends_with(".go")||file_url(&path).ok()?.as_str()!=uri{return None;}Some(relative)
}
fn locations(root:&ExactDirectory,value:&Value,deadline:Instant,live:&mut impl FnMut()->bool)->Result<(Vec<Location>,bool)>{
    let mut output=Vec::new();let mut partial=false;
    let rows=if value.is_null(){Vec::new()}else if let Some(v)=value.as_array(){v.iter().collect()}else if value.is_object(){vec![value]}else{return Err("invalid language response")};
    if rows.len()>MAX_RESULTS{partial=true;}
    for row in rows.into_iter().take(MAX_RESULTS){
        check(deadline,live)?;
        let Some(path)=row.get("targetUri").or_else(||row.get("uri")).and_then(Value::as_str).and_then(|uri|response_path(root,uri))else{partial=true;continue;};
        let Some(range)=row.get("targetSelectionRange").or_else(||row.get("range")).and_then(|v|serde_json::from_value::<Range>(v.clone()).ok())else{partial=true;continue;};
        let Ok(text)=source(root,&path,deadline,live)else{partial=true;continue;};
        if (range.start.line,range.start.character)>(range.end.line,range.end.character)||!valid_position(&text,range.start)||!valid_position(&text,range.end){partial=true;continue;}
        let sha=digest_string(text.as_bytes());
        if !output.iter().any(|v:&Location|v.path==path&&v.range==range){output.push(Location{path,range,source_digest:sha});}
    }
    Ok((output,partial))
}
fn frame(value:&Value)->Result<Vec<u8>>{
    let body=serde_json::to_vec(value).map_err(|_|"language request invalid")?;
    if body.len()>MAX_FRAME{return Err("language request over limit")}
    let mut out=format!("Content-Length: {}\r\n\r\n",body.len()).into_bytes();out.extend(body);Ok(out)
}
fn take_frame(buffer:&mut Vec<u8>)->Result<Option<Value>>{
    let Some(end)=buffer.windows(4).position(|x|x==b"\r\n\r\n")else{if buffer.len()>1024{return Err("language header over limit")}return Ok(None)};
    if end>1024{return Err("language header over limit")}
    let header=std::str::from_utf8(&buffer[..end]).map_err(|_|"invalid language header")?;
    let mut count=None;
    for line in header.split("\r\n"){
        let (k,v)=line.split_once(':').ok_or("invalid language header")?;
        if k.eq_ignore_ascii_case("Content-Length"){
            let value=v.trim();if count.is_some()||value.is_empty()||!value.bytes().all(|b|b.is_ascii_digit()){return Err("invalid language frame length")}
            count=Some(value.parse::<usize>().map_err(|_|"invalid language frame length")?);
        }else if !k.eq_ignore_ascii_case("Content-Type"){return Err("unsupported language header")}
    }
    let n=count.filter(|n|*n>0&&*n<=MAX_FRAME).ok_or("language frame over limit")?;
    if buffer.len()<end+4+n{return Ok(None)}
    let value=serde_json::from_slice::<Value>(&buffer[end+4..end+4+n]).map_err(|_|"invalid language JSON")?;
    buffer.drain(..end+4+n);Ok(Some(value))
}
#[cfg(all(test,target_os="linux"))]
mod linux;

/// One native-owned session, only after a deliberate UI request, exact Go
/// provider scope and native user selection/approval. Neither request argv nor
/// an executable path is accepted from the renderer.
#[tauri::command]
pub(crate) async fn polyglot_tools_navigate(window:WebviewWindow,lease_id:String,scope_id:String,request:NavigationRequest)->std::result::Result<NavigationResult,String>{
    require_qualification()?;
    #[cfg(not(all(test,target_os="linux")))]
    {let _=(window,lease_id,scope_id,request);return Err("language server platform unavailable".into());}
    #[cfg(all(test,target_os="linux"))]
    {
        const PROVIDER:&str="ge.project.go";
        let(host,id)=polyglot_owner(&window,true,true)?;let(epoch,_)=polyglot_enabled(&window)?;
        let lease=host.active(id,exact_id(&lease_id)?,epoch)?;let receipt=exact_id(&scope_id)?;
        scope(&window,lease.id(),PROVIDER,receipt,epoch)?;
        if request.head!=lease.0.target.head{return Err("language source revision changed".into())}
        let operation=operation(&window,lease.id(),receipt,epoch,exact_id(&request.request_id)?,false)?.ok_or("language navigation unavailable")?;
        let data=app_data(&window)?;let physical=Arc::new(Exclusive::take(&host.0.physical_picker)?);
        let run=Arc::new(Exclusive::take(&host.0.collecting)?);
        require_registered(&data,&lease.0.target).await?;lease.verify_current(epoch).await?;
        let expires=Instant::now()+PICK_TTL;
        let same=||->Result<()>{
            let(current,window_id)=polyglot_owner(&window,false,true)?;
            if !Arc::ptr_eq(&current.0,&host.0)||id!=window_id||Instant::now()>=expires||operation.0.load(Ordering::Acquire){return Err("language selection changed")}
            host.active(id,lease.id(),epoch)?;scope(&window,lease.id(),PROVIDER,receipt,epoch)?;Ok(())
        };
        same()?;
        let target=lease.0.clone();let req=request.clone();
        tauri::async_runtime::spawn_blocking(move||{let lease=ProjectLease(target);let root=lease.checkout(epoch,Instant::now())?;
            module_digest(root,&req.path,Instant::now()+BUDGET,&mut||!lease.cancelled())?;
            let text=source(root,&req.path,Instant::now()+BUDGET,&mut||!lease.cancelled())?;
            if digest_string(text.as_bytes())!=req.source_digest||!valid_position(&text,Position{line:req.line,character:req.character}){return Err("language source observation changed")}Ok(())
        }).await.map_err(|_|"language source verification failed")??;
        let mut picked=Vec::new();
        for title in ["Select installed gopls native binary (read-only Go navigation)","Select installed Go toolchain binary (go)"]{
            same()?;let(tx,rx)=tokio::sync::oneshot::channel();let keep=physical.clone();
            window.dialog().file().set_title(title).pick_file(move|path|{let _hold=keep;let _=tx.send(path);});
            let path=tokio::time::timeout_at(tokio::time::Instant::from_std(expires),rx).await.map_err(|_|"language selection expired")?.map_err(|_|"language selection unavailable")?.ok_or("language selection cancelled")?.into_path().map_err(|_|"language executable path unavailable")?;
            picked.push(path);
        }
        same()?;let target=lease.0.clone();let keep=physical.clone();
        let(server,go)=tauri::async_runtime::spawn_blocking(move||{
            let _hold=keep;let lease=ProjectLease(target);let root=lease.checkout(epoch,Instant::now())?;
            let mut live=||!lease.cancelled()&&Instant::now()<expires;let deadline=Instant::now()+BUDGET;
            Ok::<_,&'static str>((linux::Executable::inspect(&picked[0],"gopls",root.path(),deadline,&mut live)?,linux::Executable::inspect(&picked[1],"go",root.path(),deadline,&mut live)?))
        }).await.map_err(|_|"language executable verification failed")??;
        same()?;let(tx,rx)=tokio::sync::oneshot::channel();let keep=physical.clone();
        window.dialog().message(format!("Read-only Go navigation in this exact checkout?\n\nCheckout: {}\nServer: {}\nGo: {}\n\nGitEverything sends only definition/references and cannot apply edits or execute workspace commands. The selected local tools run with your ordinary user permissions; loading project metadata may execute language tooling and write private caches. This is not an OS sandbox. No toolchain download or install is requested. Approval is for this one session.",lease.0.target.checkout.path().display(),server.path.display(),go.path.display())).title("Authorize installed Go language server").kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Start read-only navigation".into(),"Cancel".into())).parent(&window).show(move|approved|{let _hold=keep;let _=tx.send(approved);});
        if !tokio::time::timeout_at(tokio::time::Instant::from_std(expires),rx).await.map_err(|_|"language approval expired")?.map_err(|_|"language approval unavailable")?{return Err("language navigation cancelled".into())}
        same()?;require_registered(&data,&lease.0.target).await?;lease.verify_current(epoch).await?;same()?;
        drop(physical);let target=lease.0.clone();let req=request.clone();let owner_window=window.clone();let cancellation=operation.0.clone();
        let(locations,partial,module)=tauri::async_runtime::spawn_blocking(move||{
            let _hold=run;let lease=ProjectLease(target);let root=lease.checkout(epoch,Instant::now())?;let deadline=Instant::now()+BUDGET;
            let mut live=||!lease.cancelled()&&!cancellation.load(Ordering::Acquire)&&scope(&owner_window,lease.id(),PROVIDER,receipt,epoch).is_ok();
            let module=module_digest(root,&req.path,deadline,&mut live)?;let result=linux::navigate(root,&server,&go,&req,deadline,&mut live)?;
            if module_digest(root,&req.path,deadline,&mut live)?!=module{return Err("Go module changed")}Ok::<_,&'static str>((result.0,result.1,module))
        }).await.map_err(|_|"language navigation failed")??;
        same()?;lease.verify_current(epoch).await?;require_registered(&data,&lease.0.target).await?;same()?;
        let partial=partial||locations.is_empty()||matches!(request.kind,NavigationKind::References);
        {
            let poly=window.app_handle().try_state::<PolyglotToolsHost>().ok_or("language project owner unavailable")?;
            let mut slots=poly.scoped.lock().map_err(|_|"language project scopes unavailable")?;
            let selected=slots.as_mut().ok_or("language project scope changed")?;
            selected.provider(lease.id(),epoch,PROVIDER,receipt)?;
            let request_uuid=exact_id(&request.request_id)?;
            if operation.0.load(Ordering::Acquire)||!selected.navigation.active.as_ref().is_some_and(|(id,flag)|*id==request_uuid&&Arc::ptr_eq(flag,&operation.0)){return Err("language navigation cancelled".into())}
            selected.navigation.last=Some(RetainedNavigation{id:request_uuid,expires:Instant::now()+Duration::from_secs(60),head:lease.0.target.head.clone(),path:request.path.clone(),source_digest:request.source_digest.clone(),module_digest:module,locations:locations.clone()});
        }
        let result=NavigationResult{request_id:request.request_id,lease_id,scope_id,provider_id:PROVIDER,head:lease.0.target.head.clone(),path:request.path,source_digest:request.source_digest,locations,partial};
        host.0.selections.publish_project_result(&lease,epoch,Instant::now(),result).map_err(str::to_owned)
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn native_qualification_gate_is_test_only_linux(){
        assert_eq!(qualification_enabled(),cfg!(target_os="linux"));
    }
    #[test]fn cancellation_does_not_cross_request(){
        let mut slot=NavigationSlot::default();let a=Uuid::new_v4();let b=Uuid::new_v4();
        slot.cancel(a);assert!(slot.begin(a).is_err());let op=slot.begin(b).unwrap();slot.cancel(a);assert!(!op.0.load(Ordering::Acquire));slot.cancel(b);assert!(op.0.load(Ordering::Acquire));
    }
    #[test]fn strict_frame_bounds_and_utf16(){
        let message=json!({"jsonrpc":"2.0","id":2,"result":[]});let encoded=frame(&message).unwrap();
        let mut partial=encoded[..8].to_vec();assert!(take_frame(&mut partial).unwrap().is_none());partial.extend_from_slice(&encoded[8..]);assert_eq!(take_frame(&mut partial).unwrap(),Some(message));assert!(partial.is_empty());
        for malformed in [b"Content-Length: 1\r\nContent-Length: 2\r\n\r\n{}".as_slice(),b"Content-Length: 1048577\r\n\r\n".as_slice(),b"Content-Length: +2\r\n\r\n{}".as_slice()]{assert!(take_frame(&mut malformed.to_vec()).is_err());}
        assert!(valid_position("a🦀b\r\n",Position{line:0,character:3}));assert!(!valid_position("a🦀b",Position{line:0,character:2}));assert!(!rel("../a.go"));assert!(!rel(".git/a.go"));
    }
}
