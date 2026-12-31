//! Trusted native local immutable snapshot and diff-input service. No Tauri
//! registration or extension-controlled paths, processes, network or credentials.
//! It reads approved selected regular files as raw Git objects, not worktree
//! bytes; verifies every object hash and raw tree path, and publishes only under
//! the broker's live instance/context/grant check. A diff is its exact immutable
//! pair of sides, not claimed as a rendered patch or a mutable working-tree diff.
use super::{fail, Broker, BrokerError, BrokerResult, Cancellation, Capability, ContextId,
    ErrorCode, InstanceId, Published, Ticket, VerifiedContext};
use super::git_identity::{canonical_directory, CheckoutDirectories};
use crate::git::runner::{run_git_broker_read, BrokerGitRead};
use base64::Engine as _;
use ring::digest;
use serde::Serialize;
use std::{collections::BTreeSet, path::{Path, PathBuf}, time::Duration};

const MAX_PATHS:usize=16;
const MAX_DEPTH:usize=16;
const MAX_PATH_BYTES:usize=1024;
const MAX_BLOB:usize=64*1024;
const MAX_COMMIT:usize=64*1024;
const MAX_TREE:usize=128*1024;
const MAX_HEADER:usize=128;
const COMMAND_TIMEOUT:Duration=Duration::from_secs(8);

fn invalid()->BrokerError{fail(ErrorCode::InvalidInput,"Invalid exact immutable Git scope.")}
fn absent()->BrokerError{fail(ErrorCode::NotFound,"Approved local Git object is unavailable.")}
fn stale()->BrokerError{fail(ErrorCode::StaleContext,"Exact local Git checkout identity changed.")}
fn limited()->BrokerError{fail(ErrorCode::RateLimited,"Approved immutable Git read exceeded its budget.")}
fn opaque_path_id(kind:&str,path:&Path)->BrokerResult<String>{
    let value=path.to_str().ok_or_else(invalid)?;
    let mut hash=digest::Context::new(&digest::SHA256);
    hash.update(kind.as_bytes());hash.update(&[0]);hash.update(value.as_bytes());
    Ok(hex(hash.finish().as_ref()))
}
fn hex(bytes:&[u8])->String{
    bytes.iter().map(|byte|format!("{byte:02x}")).collect()
}
fn path_parts(path:&str)->BrokerResult<Vec<&str>>{
    if path.is_empty()||path.len()>MAX_PATH_BYTES||path.contains('\\')||path.contains(':')
        ||path.chars().any(char::is_control){return Err(invalid());}
    let parts:Vec<_>=path.split('/').collect();
    if parts.len()>MAX_DEPTH||parts.iter().any(|p|p.is_empty()||*p=="."||*p==".."||p.eq_ignore_ascii_case(".git")){
        return Err(invalid());
    }
    Ok(parts)
}
fn oid_valid(oid:&str,len:usize)->bool{
    matches!(len,40|64)&&oid.len()==len&&oid.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))
}
fn path_reply(raw:Vec<u8>)->BrokerResult<PathBuf>{
    let reply=std::str::from_utf8(&raw).map_err(|_|stale())?.trim_end_matches(['\r','\n']);
    if reply.is_empty()||reply.contains(['\0','\r','\n']){return Err(stale());}
    canonical_directory(Path::new(reply))
}
async fn await_cancellable<F:std::future::Future>(run:F,cancel:Option<&Cancellation>)->BrokerResult<F::Output>{
    let result=if let Some(cancel)=cancel{
        cancel.check()?;
        tokio::pin!(run);
        loop{
            tokio::select! {
                r=&mut run=>break r,
                _=tokio::time::sleep(Duration::from_millis(20))=>cancel.check()?,
            }
        }
    }else{run.await};
    if let Some(cancel)=cancel{cancel.check()?;}
    Ok(result)
}
async fn read_command(dirs:&CheckoutDirectories,operation:BrokerGitRead<'_>,limit:usize,
    cancel:Option<&Cancellation>)->BrokerResult<Vec<u8>> {
    if let Some(cancel)=cancel{cancel.check()?;}
    dirs.verify()?;
    let result=await_cancellable(run_git_broker_read(dirs.checkout.path(),operation,limit,COMMAND_TIMEOUT),cancel).await?;
    dirs.verify()?;
    if let Some(cancel)=cancel{cancel.check()?;}
    result.map_err(|error|match error{
        crate::error::AppError::Timeout(_)=>fail(ErrorCode::Timeout,"Immutable local Git read timed out."),
        crate::error::AppError::InvalidArgument(_)=>limited(),
        _=>absent(),
    })
}
async fn verify_checkout(dirs:&CheckoutDirectories,cancel:Option<&Cancellation>)->BrokerResult<usize>{
    dirs.verify()?;
    let top=path_reply(read_command(dirs,BrokerGitRead::TopLevel,4096,cancel).await?)?;
    let actual_common=path_reply(read_command(dirs,BrokerGitRead::CommonDir,4096,cancel).await?)?;
    if top!=dirs.checkout.path()||actual_common!=dirs.common.path(){return Err(stale());}
    let format=read_command(dirs,BrokerGitRead::ObjectFormat,64,cancel).await?;
    dirs.verify()?;
    match format.as_slice(){b"sha1\n"|b"sha1\r\n"=>Ok(40),b"sha256\n"|b"sha256\r\n"=>Ok(64),_=>Err(invalid())}
}
pub(super) fn verify_object(raw:Vec<u8>,oid:&str,kind:&str,limit:usize)->BrokerResult<Vec<u8>>{
    let newline=raw.iter().position(|b|*b==b'\n').ok_or_else(absent)?;
    if newline>MAX_HEADER{return Err(invalid());}
    let header=std::str::from_utf8(&raw[..newline]).map_err(|_|invalid())?;
    let mut fields=header.split(' ');
    let returned=fields.next().ok_or_else(invalid)?;
    let returned_kind=fields.next().ok_or_else(invalid)?;
    if returned!=oid||returned_kind!=kind{return Err(absent());}
    let size=fields.next().ok_or_else(invalid)?.parse::<usize>().map_err(|_|invalid())?;
    if fields.next().is_some(){return Err(invalid());}
    if size>limit{return Err(limited());}
    if raw.len()!=newline+1+size+1||raw.last()!=Some(&b'\n'){return Err(invalid());}
    let body=raw[newline+1..newline+1+size].to_vec();
    let algorithm=match oid.len(){40=>&digest::SHA1_FOR_LEGACY_USE_ONLY,64=>&digest::SHA256,_=>return Err(invalid())};
    let mut hash=digest::Context::new(algorithm);
    hash.update(format!("{kind} {size}\0").as_bytes());
    hash.update(&body);
    if hex(hash.finish().as_ref())!=oid{return Err(invalid());}
    Ok(body)
}
async fn object(dirs:&CheckoutDirectories,oid:&str,kind:&str,limit:usize,cancel:Option<&Cancellation>)->BrokerResult<Vec<u8>>{
    if !oid_valid(oid,oid.len()){return Err(invalid());}
    let raw=read_command(dirs,BrokerGitRead::Object(oid),limit+MAX_HEADER+2,cancel).await?;
    verify_object(raw,oid,kind,limit)
}
async fn commit_tree(dirs:&CheckoutDirectories,oid:&str,cancel:Option<&Cancellation>)->BrokerResult<String>{
    let obj=object(dirs,oid,"commit",MAX_COMMIT,cancel).await?;
    let first=obj.split(|b|*b==b'\n').next().ok_or_else(invalid)?;
    let tree=std::str::from_utf8(first).map_err(|_|invalid())?.strip_prefix("tree ").ok_or_else(invalid)?;
    if !oid_valid(tree,oid.len()){return Err(invalid());}
    Ok(tree.to_owned())
}
/// Parse raw tree entries, never interpret a Git pathspec or traverse a host
/// filesystem path. Only an exact byte-domain name is eligible.
fn tree_entry(bytes:&[u8],name:&str,oid_len:usize)->BrokerResult<Option<(String,String)>>{
    if !matches!(oid_len,40|64){return Err(invalid());}
    let binary_len=oid_len/2;let mut cursor=0;let mut found=None;
    while cursor<bytes.len(){
        let mode_end=bytes[cursor..].iter().position(|b|*b==b' ').map(|i|cursor+i).ok_or_else(invalid)?;
        let mode=std::str::from_utf8(&bytes[cursor..mode_end]).map_err(|_|invalid())?;
        if !matches!(mode,"40000"|"100644"|"100755"|"120000"|"160000"){return Err(invalid());}
        let name_start=mode_end+1;
        let name_end=bytes[name_start..].iter().position(|b|*b==0).map(|i|name_start+i).ok_or_else(invalid)?;
        let entry_name=&bytes[name_start..name_end];
        if entry_name.is_empty()||entry_name.contains(&b'/'){return Err(invalid());}
        let oid_start=name_end+1;let oid_end=oid_start.checked_add(binary_len).ok_or_else(invalid)?;
        if oid_end>bytes.len(){return Err(invalid());}
        if entry_name==name.as_bytes(){
            if found.is_some(){return Err(invalid());}
            found=Some((mode.to_owned(),hex(&bytes[oid_start..oid_end])));
        }
        cursor=oid_end;
    }
    Ok(found)
}
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
struct ImmutableBlob{
    object_id:String,
    mode:String,
    byte_length:usize,
    content_sha256:String,
    base64:String,
}
#[derive(Debug,Clone,Copy)]
pub(crate) enum Side{Base,Head}
#[derive(Serialize)]
#[serde(tag="kind",rename_all="camelCase")]
enum ReadPayload{
    Snapshot{revision:String,path:String,blob:ImmutableBlob},
    ImmutableDiff{base:String,head:String,path:String,before:Option<ImmutableBlob>,after:Option<ImmutableBlob>,changed:bool},
}
/// A trusted Core caller supplies the selected registered checkout/common-dir
/// identity and exact approved paths. No guest code can construct this value or
/// expand the path set through IPC. Context+approval lifetime remain in Broker.
pub(crate) struct HostGitReadContext<'a>{
    broker:&'a Broker,
    context:ContextId,
    binding:VerifiedContext,
    dirs:CheckoutDirectories,
    base_tree:String,
    head_tree:String,
    paths:BTreeSet<String>,
}
impl<'a> HostGitReadContext<'a>{
    // Explicit checkout, comparison, generation and consent are independent read-authority inputs.
    #[allow(clippy::too_many_arguments)]
    pub(crate) async fn open(broker:&'a Broker,checkout:&Path,expected_common:&Path,
        base:&str,head:&str,generation:u64,paths:&[String],explicit_consent:bool)->BrokerResult<Self>{
        if !explicit_consent{return Err(super::denied());}
        if paths.is_empty()||paths.len()>MAX_PATHS{return Err(invalid());}
        let mut approved=BTreeSet::new();
        for path in paths {path_parts(path)?;if !approved.insert(path.clone()){return Err(invalid());}}
        let dirs=CheckoutDirectories::capture(checkout,expected_common)?;
        let len=verify_checkout(&dirs,None).await?;
        if !oid_valid(base,len)||!oid_valid(head,len){return Err(invalid());}
        let base_tree=commit_tree(&dirs,base,None).await?;
        let head_tree=commit_tree(&dirs,head,None).await?;
        if verify_checkout(&dirs,None).await?!=len{return Err(stale());}
        let binding=VerifiedContext::verified(opaque_path_id("repo",dirs.common.path())?,Some(opaque_path_id("worktree",dirs.checkout.path())?),
            None,base.into(),head.into(),generation)?;
        let context=broker.open_context(binding.clone())?;
        Ok(Self{broker,context,binding,dirs,base_tree,head_tree,paths:approved})
    }
    // Separate user-mode native file chooser supplies an exact opaque
    // target/first-parent binding and single relative Git tree path. Never
    // accept a renderer/guest path or SHA for this constructor.
    pub(in crate::extensions::broker) async fn open_user_mode(
        broker:&'a Broker,selection:&super::harness_selection::host_context::live_target::user_mode_files::SelectedFiles)->BrokerResult<Self>{
        let path=selection.relative();path_parts(path)?;
        let dirs=CheckoutDirectories::capture(selection.checkout(),selection.common())?;
        let len=verify_checkout(&dirs,None).await?;
        let binding=selection.binding().clone();
        if binding.worktree().is_none()||binding.mr().is_some()||!oid_valid(binding.base(),len)||!oid_valid(binding.head(),len){return Err(invalid())}
        let base_tree=commit_tree(&dirs,binding.base(),None).await?;
        let head_tree=commit_tree(&dirs,binding.head(),None).await?;
        if verify_checkout(&dirs,None).await?!=len{return Err(stale())}
        let context=broker.open_context(binding.clone())?;
        Ok(Self{broker,context,binding,dirs,base_tree,head_tree,paths:BTreeSet::from([path.to_owned()])})
    }
    pub(crate) fn id(&self)->ContextId{self.context}
    /// Existing native Git checkout authorization is the only input to this
    /// compiled read-only platform capability; no path or new Host grant.
    pub(super) fn platform_context_provider(&self)->super::capability_registry::Checked<super::capability_registry::CoreRepoContextProvider<'_,'a>>{
        self.broker.cross_repo_context_provider(self)
    }
    pub(super) fn platform_context_identity(&self)->(&Broker,ContextId,&VerifiedContext){(self.broker,self.context,&self.binding)}
    pub(super) async fn platform_context_recheck(&self,cancel:&Cancellation)->BrokerResult<()>{
        cancel.check()?;
        if verify_checkout(&self.dirs,Some(cancel)).await?!=self.binding.head().len(){return Err(stale());}
        self.dirs.verify()?;cancel.check()?;
        let state=self.broker.lock()?;
        if state.contexts.get(&self.context)!=Some(&self.binding){return Err(stale());}Ok(())
    }
    async fn blob(&self,tree:&str,path:&str,cancel:&Cancellation)->BrokerResult<Option<ImmutableBlob>>{
        let parts=path_parts(path)?;
        if !self.paths.contains(path){return Err(super::denied());}
        let mut oid=tree.to_owned();
        for (index,part) in parts.iter().enumerate(){
            let raw=object(&self.dirs,&oid,"tree",MAX_TREE,Some(cancel)).await?;
            let Some((mode,next))=tree_entry(&raw,part,oid.len())? else{return Ok(None);};
            if index+1==parts.len(){
                if !matches!(mode.as_str(),"100644"|"100755"){return Err(invalid());}
                let bytes=object(&self.dirs,&next,"blob",MAX_BLOB,Some(cancel)).await?;
                return Ok(Some(ImmutableBlob{object_id:next,mode,byte_length:bytes.len(),
                    content_sha256:hex(digest::digest(&digest::SHA256,&bytes).as_ref()),
                    base64:base64::engine::general_purpose::STANDARD.encode(bytes)}));
            }
            if mode!="40000"{return Err(invalid());}
            oid=next;
        }
        Err(invalid())
    }
    async fn read(&self,instance:InstanceId,ticket:&Ticket,capability:Capability,path:&str,side:Option<Side>,
        emit:impl FnOnce(Published<Vec<u8>>)->BrokerResult<()>)->BrokerResult<()>{
        // Do not cancel a foreign ticket on a scope/identity refusal; only
        // after prepare_read proves instance+ticket ownership can failure reap it.
        let binding=self.broker.prepare_read(instance,ticket,capability)?;
        // Context ID, not just equivalent binding labels, must match this
        // Host-owned approved path set. Two separate grants can describe the same commit.
        if binding!=self.binding||self.broker.ticket_context(instance,ticket)?!=Some(self.context){
            return Err(super::denied());
        }
        let cancel=ticket.cancellation();
        let result=async{
            if !self.paths.contains(path){return Err(super::denied());}
            let len=self.binding.head().len();
            if verify_checkout(&self.dirs,Some(&cancel)).await?!=len{return Err(stale());}
            let result=match (capability,side){
                (Capability::SnapshotRead,Some(side))=>{
                    let (revision,tree)=match side{Side::Base=>(self.binding.base(),&self.base_tree),Side::Head=>(self.binding.head(),&self.head_tree)};
                    let blob=self.blob(tree,path,&cancel).await?.ok_or_else(absent)?;
                    ReadPayload::Snapshot{revision:revision.into(),path:path.into(),blob}
                },
                (Capability::DiffRead,None)=>{
                    let before=self.blob(&self.base_tree,path,&cancel).await?;
                    let after=self.blob(&self.head_tree,path,&cancel).await?;
                    if before.is_none()&&after.is_none(){return Err(absent());}
                    let changed=before.as_ref().map(|b|(&b.object_id,&b.mode))!=after.as_ref().map(|b|(&b.object_id,&b.mode));
                    ReadPayload::ImmutableDiff{base:self.binding.base().into(),head:self.binding.head().into(),path:path.into(),before,after,changed}
                },
                _=>return Err(invalid()),
            };
            if verify_checkout(&self.dirs,Some(&cancel)).await?!=len{return Err(stale());}
            let bytes=serde_json::to_vec(&result).map_err(|_|invalid())?;
            self.dirs.verify()?;cancel.check()?;Ok(bytes)
        }.await;
        match result{
            Ok(bytes)=>self.broker.finish_read(instance,ticket,capability,bytes,emit),
            Err(error)=>{let _=self.broker.cancel(instance,ticket);Err(error)}
        }
    }
    pub(crate) async fn snapshot(&self,instance:InstanceId,ticket:&Ticket,path:&str,side:Side,
        emit:impl FnOnce(Published<Vec<u8>>)->BrokerResult<()>)->BrokerResult<()>{
        self.read(instance,ticket,Capability::SnapshotRead,path,Some(side),emit).await
    }
    pub(crate) async fn diff(&self,instance:InstanceId,ticket:&Ticket,path:&str,
        emit:impl FnOnce(Published<Vec<u8>>)->BrokerResult<()>)->BrokerResult<()>{
        self.read(instance,ticket,Capability::DiffRead,path,None,emit).await
    }
}
impl Drop for HostGitReadContext<'_>{
    fn drop(&mut self){let _=self.broker.close_context(self.context);}
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::extensions::broker::{Declaration,Lifetime,PackageIdentity,Scope};
    use crate::git::runner::{run_git,TEST_GIT_HANG_GUARD};
    use serde_json::Value;
    use std::{collections::HashSet,fs};

    fn test_oid(kind:&str,body:&[u8],sha256:bool)->String{
        let mut hash=digest::Context::new(if sha256{&digest::SHA256}else{&digest::SHA1_FOR_LEGACY_USE_ONLY});
        hash.update(format!("{kind} {}\0",body.len()).as_bytes());hash.update(body);
        hex(hash.finish().as_ref())
    }
    fn frame(oid:&str,kind:&str,body:&[u8])->Vec<u8>{
        let mut raw=format!("{oid} {kind} {}\n",body.len()).into_bytes();
        raw.extend_from_slice(body);raw.push(b'\n');raw
    }
    #[test]
    fn actual_git_object_frame_identity_digest_length_and_raw_tree_path_are_fail_closed(){
        for sha256 in [false,true]{
            let body=b"approved\0binary\r\n";
            let oid=test_oid("blob",body,sha256);
            let raw=frame(&oid,"blob",body);
            assert_eq!(verify_object(raw.clone(),&oid,"blob",MAX_BLOB).unwrap(),body);
            let mut altered=raw.clone();let i=altered.len()-2;altered[i]^=1;
            assert!(verify_object(altered,&oid,"blob",MAX_BLOB).is_err());
            assert!(verify_object(raw.clone(),&oid,"tree",MAX_BLOB).is_err());
            assert!(verify_object(raw.clone(),&oid,"blob",body.len()-1).is_err());
            let mut trailing=raw.clone();trailing.push(0);
            assert!(verify_object(trailing,&oid,"blob",MAX_BLOB).is_err());
            let raw_id=vec![5;oid.len()/2];
            let mut raw_tree=b"100644 exact.txt\0".to_vec();raw_tree.extend_from_slice(&raw_id);
            assert_eq!(tree_entry(&raw_tree,"exact.txt",oid.len()).unwrap(),Some(("100644".into(),hex(&raw_id))));
            assert_eq!(tree_entry(&raw_tree,"Exact.txt",oid.len()).unwrap(),None);
            let duplicate=raw_tree.repeat(2);
            assert!(tree_entry(&duplicate,"exact.txt",oid.len()).is_err());
            raw_tree.pop();assert!(tree_entry(&raw_tree,"exact.txt",oid.len()).is_err());
        }
        for path in ["", "../secret", "x/../secret", ".git/config", ".GIT/config", "x//y",
            "x/./y", "/absolute", "C:/absolute", "x\\y", "x\nsecret"]{
            assert!(path_parts(path).is_err(),"{path:?}");
        }
    }
    async fn git(repo:&Path,args:&[&str])->String{
        run_git(Some(repo.to_str().unwrap()),args,TEST_GIT_HANG_GUARD).await.unwrap_or_else(|e|panic!("{args:?}: {e:?}"))
            .stdout_lossy().trim_end().to_owned()
    }
    fn ticket(broker:&Broker,instance:InstanceId,context:ContextId,capability:Capability,request:&str)->Ticket{
        let grant=broker.approve(instance,capability,Scope::Context(context),Lifetime::Once,Duration::from_secs(30)).unwrap();
        broker.begin(instance,Some(context),grant,capability,request.into(),Duration::from_secs(25)).unwrap()
    }
    #[tokio::test]
    async fn real_linked_checkout_exact_approved_blob_and_diff_sides_ignore_dirty_bytes_and_replace_refs(){
        let tmp=tempfile::tempdir().unwrap();
        let root=fs::canonicalize(tmp.path()).unwrap();
        let repo=root.join("repo");fs::create_dir(&repo).unwrap();
        git(&repo,&["init","-q","-b","main"]).await;
        git(&repo,&["config","user.name","Fixture"]).await;git(&repo,&["config","user.email","fixture@example.test"]).await;
        git(&repo,&["config","commit.gpgSign","false"]).await;git(&repo,&["config","core.autocrlf","false"]).await;
        fs::create_dir(repo.join("src")).unwrap();
        fs::write(repo.join("src/a.txt"),b"base checked in\n").unwrap();
        fs::write(repo.join("src/deleted.txt"),b"deleted\n").unwrap();
        fs::write(repo.join("src/mode.txt"),b"same content\n").unwrap();
        fs::write(repo.join("secret.txt"),b"not approved\n").unwrap();
        git(&repo,&["add","."]).await;git(&repo,&["commit","-qm","base"]).await;
        let base=git(&repo,&["rev-parse","HEAD"]).await;
        fs::write(repo.join("src/a.txt"),b"head checked in\n").unwrap();
        fs::remove_file(repo.join("src/deleted.txt")).unwrap();
        fs::write(repo.join("src/added.txt"),b"added\n").unwrap();
        fs::write(repo.join("oversized.bin"),vec![1;MAX_BLOB+1]).unwrap();
        git(&repo,&["add","-A"]).await;
        git(&repo,&["update-index","--chmod=+x","src/mode.txt"]).await;
        // Store a synthetic symlink object via index, no OS symlink capability
        // required on Windows. Reading a link target must not become a blob read.
        let link_oid=git(&repo,&["rev-parse",&format!("{base}:secret.txt")]).await;
        git(&repo,&["update-index","--add","--cacheinfo",&format!("120000,{link_oid},refused-link")]).await;
        git(&repo,&["commit","-qm","head"]).await;let head=git(&repo,&["rev-parse","HEAD"]).await;
        git(&repo,&["replace",&head,&base]).await;
        let linked=root.join("linked");
        // Git for Windows rejects the canonical verbatim Windows path
        // as a worktree-add destination. This is a synthetic sibling of
        // the exact fixture cwd, so use its relative Git path. Subsequent
        // broker checks still receive the original canonical paths.
        git(&repo,&["worktree","add","--detach","../linked",&base]).await;
        assert!(linked.join(".git").is_file());
        fs::write(linked.join("src/a.txt"),b"dirty local staged\n").unwrap();
        git(&linked,&["add","src/a.txt"]).await;
        fs::write(linked.join("src/a.txt"),b"dirty local unstaged\n").unwrap();
        let before=git(&linked,&["status","--porcelain"]).await;
        let broker=Broker::new(root.join("broker-data"));
        let instance=broker.activate(PackageIdentity::verified("fixture.reader".into(),"fixture".into(),"1.0.0".into(),"a".repeat(64)).unwrap(),
            HashSet::from([Declaration::exact_context(Capability::SnapshotRead),Declaration::exact_context(Capability::DiffRead)])).unwrap();
        let paths=["src/a.txt","src/deleted.txt","src/added.txt","src/mode.txt","oversized.bin","refused-link"].map(str::to_owned);
        assert!(HostGitReadContext::open(&broker,&linked,&repo.join(".git"),&base,&head,1,&paths,false).await.is_err());
        assert!(HostGitReadContext::open(&broker,&linked,&linked,&base,&head,1,&paths,true).await.is_err());
        let scope=HostGitReadContext::open(&broker,&linked,&repo.join(".git"),&base,&head,1,&paths,true).await.unwrap();
        let other=HostGitReadContext::open(&broker,&linked,&repo.join(".git"),&base,&head,1,&["secret.txt".into()],true).await.unwrap();
        assert_eq!(scope.binding,other.binding);assert_ne!(scope.id(),other.id());
        let wrong=ticket(&broker,instance,other.id(),Capability::SnapshotRead,"wrong-context");
        assert_eq!(scope.snapshot(instance,&wrong,"src/a.txt",Side::Head, |_|panic!("foreign context published")).await.unwrap_err().code,ErrorCode::PermissionDenied);
        broker.cancel(instance,&wrong).unwrap();
        let t=ticket(&broker,instance,scope.id(),Capability::SnapshotRead,"snapshot");
        let mut value=None;
        scope.snapshot(instance,&t,"src/a.txt",Side::Head,|p|{
            assert_eq!(p.context,Some(scope.id()));assert_eq!(p.context_binding,Some(scope.binding.clone()));
            let decoded:Value=serde_json::from_slice(&p.value).unwrap();value=Some(decoded);Ok(())
        }).await.unwrap();
        let v=value.unwrap();assert_eq!(v["revision"],head);
        assert_eq!(base64::engine::general_purpose::STANDARD.decode(v["blob"]["base64"].as_str().unwrap()).unwrap(),b"head checked in\n");
        assert!(!v.to_string().contains(linked.to_str().unwrap()));
        for (index,path) in ["src/a.txt","src/deleted.txt","src/added.txt","src/mode.txt"].iter().enumerate(){
            let t=ticket(&broker,instance,scope.id(),Capability::DiffRead,&format!("diff-{index}"));
            let mut value=None;
            scope.diff(instance,&t,path,|p|{value=Some(serde_json::from_slice::<Value>(&p.value).unwrap());Ok(())}).await.unwrap();
            let v=value.unwrap();assert_eq!(v["base"],base);assert_eq!(v["head"],head);assert_eq!(v["changed"],true);
            if index==0{
                assert_eq!(base64::engine::general_purpose::STANDARD.decode(v["before"]["base64"].as_str().unwrap()).unwrap(),b"base checked in\n");
                assert_eq!(base64::engine::general_purpose::STANDARD.decode(v["after"]["base64"].as_str().unwrap()).unwrap(),b"head checked in\n");
            }else if index==1{assert!(v["after"].is_null());}else if index==2{assert!(v["before"].is_null());}
            else{assert_eq!(v["before"]["objectId"],v["after"]["objectId"]);assert_ne!(v["before"]["mode"],v["after"]["mode"]);}
        }
        for (index,(path,expected)) in [("secret.txt",ErrorCode::PermissionDenied),("oversized.bin",ErrorCode::RateLimited),("refused-link",ErrorCode::InvalidInput)].into_iter().enumerate(){
            let t=ticket(&broker,instance,scope.id(),Capability::SnapshotRead,&format!("denied-{index}"));
            let err=scope.snapshot(instance,&t,path,Side::Head,|_|panic!("refused file published")).await.unwrap_err();
            assert_eq!(err.code,expected);
        }
        let t=ticket(&broker,instance,scope.id(),Capability::SnapshotRead,"cancelled");
        broker.cancel(instance,&t).unwrap();
        assert_eq!(scope.snapshot(instance,&t,"src/a.txt",Side::Head,|_|panic!("cancelled result published")).await.unwrap_err().code,ErrorCode::Cancelled);
        let t=ticket(&broker,instance,scope.id(),Capability::SnapshotRead,"closed");
        broker.close_context(scope.id()).unwrap();
        assert!(scope.snapshot(instance,&t,"src/a.txt",Side::Head,|_|panic!("stale result published")).await.is_err());
        assert_eq!(git(&linked,&["status","--porcelain"]).await,before);
        assert_eq!(fs::read(linked.join("src/a.txt")).unwrap(),b"dirty local unstaged\n");
        assert_eq!(git(&linked,&["rev-parse","HEAD"]).await,base);
    }
    // Windows may deny a directory rename while its nested directory handle
    // is open even with FILE_SHARE_DELETE. Do not change production holding.
    // Only the observed access/sharing denial qualifies and the caller proves
    // unchanged live identity and successful rename after releasing it.
    #[cfg(windows)]
    fn rename_while_held(source:&Path,destination:&Path)->bool{
        assert!(source.is_dir()&&!destination.exists());
        match fs::rename(source,destination){
            Ok(())=>true,
            Err(e) if matches!(e.raw_os_error(),Some(5|32))&&source.is_dir()&&!destination.exists()=>{
                eprintln!("fixture Windows live rename denied: {:?}",e.raw_os_error());false
            },
            Err(e)=>panic!("unexpected fixture rename failure: {e:?}")
        }
    }
    #[cfg(not(windows))]
    fn rename_while_held(source:&Path,destination:&Path)->bool{fs::rename(source,destination).unwrap();true}
    async fn assert_original_checkout_objects(repo:&Path,head:&str){
        assert_eq!(git(repo,&["rev-parse","HEAD"]).await,head);
        assert_eq!(git(repo,&["show","HEAD:approved.txt"]).await,"identical approved bytes");
    }
    #[cfg(windows)]
    fn copy_fixture_directory(source:&Path,destination:&Path){
        assert!(source.is_dir()&&!destination.exists());fs::create_dir(destination).unwrap();
        for child in fs::read_dir(source).unwrap(){
            let child=child.unwrap();let kind=child.file_type().unwrap();let target=destination.join(child.file_name());
            if kind.is_dir(){copy_fixture_directory(&child.path(),&target);}
            else{assert!(kind.is_file(),"synthetic Git metadata contains nonregular entry");fs::copy(child.path(),target).unwrap();}
        }
    }
    // A real full broker StaleContext rejection MUST still run on Windows.
    // These two held directories are disjoint, with no held nested directory.
    #[cfg(windows)]
    async fn assert_linked_checkout_and_common_replacements(broker:&Broker,instance:InstanceId,
        root:&Path,repo:&Path,head:&str,paths:&[String]){
        let linked=root.join("linked-broker-fixture");let substitute=root.join("linked-substitute");let common=repo.join(".git");
        git(repo,&["worktree","add","--detach","../linked-broker-fixture",head]).await;
        assert_original_checkout_objects(&linked,head).await;
        fs::create_dir(&substitute).unwrap();
        fs::copy(linked.join(".git"),substitute.join(".git")).unwrap();
        fs::copy(linked.join("approved.txt"),substitute.join("approved.txt")).unwrap();
        let lease=HostGitReadContext::open(broker,&linked,&common,head,head,3,paths,true).await.unwrap();
        let good=ticket(broker,instance,lease.id(),Capability::SnapshotRead,"linked-initial");
        lease.snapshot(instance,&good,"approved.txt",Side::Head,|p|{let v:Value=serde_json::from_slice(&p.value).unwrap();assert_eq!(v["revision"],head);Ok(())}).await.unwrap();
        fs::rename(&linked,root.join("linked-moved")).unwrap();fs::rename(&substitute,&linked).unwrap();
        assert_original_checkout_objects(&linked,head).await;
        assert_eq!(path_reply(git(&linked,&["rev-parse","--show-toplevel"]).await.into_bytes()).unwrap(),linked);
        assert_eq!(path_reply(git(&linked,&["rev-parse","--path-format=absolute","--git-common-dir"]).await.into_bytes()).unwrap(),common);
        let stale_ticket=ticket(broker,instance,lease.id(),Capability::SnapshotRead,"linked-replacement");
        assert_eq!(lease.snapshot(instance,&stale_ticket,"approved.txt",Side::Head,|_|panic!("replaced linked checkout published")).await.unwrap_err().code,ErrorCode::StaleContext);
        drop(lease);
        // Exact copied gitdir/commondir records and objects, different actual
        // common-dir identity at the original path. A replacement is mandatory.
        let common_substitute=root.join("linked-common-substitute");
        copy_fixture_directory(&common,&common_substitute);
        let lease=HostGitReadContext::open(broker,&linked,&common,head,head,4,paths,true).await.unwrap();
        fs::rename(&common,root.join("linked-common-moved")).unwrap();fs::rename(&common_substitute,&common).unwrap();
        assert_original_checkout_objects(&linked,head).await;
        assert_eq!(path_reply(git(&linked,&["rev-parse","--path-format=absolute","--git-common-dir"]).await.into_bytes()).unwrap(),common);
        let stale_ticket=ticket(broker,instance,lease.id(),Capability::SnapshotRead,"linked-common-replacement");
        assert_eq!(lease.snapshot(instance,&stale_ticket,"approved.txt",Side::Head,|_|panic!("replaced linked common dir published")).await.unwrap_err().code,ErrorCode::StaleContext);
    }
    #[tokio::test]
    async fn same_objects_same_path_replacement_of_checkout_or_common_dir_is_refused(){
        let tmp=tempfile::tempdir().unwrap();let root=fs::canonicalize(tmp.path()).unwrap();
        let repo=root.join("repo");fs::create_dir(&repo).unwrap();
        git(&repo,&["init","-q","-b","main"]).await;
        git(&repo,&["config","user.name","Fixture"]).await;
        git(&repo,&["config","user.email","fixture@example.test"]).await;
        git(&repo,&["config","commit.gpgSign","false"]).await;
        git(&repo,&["config","core.autocrlf","false"]).await;
        fs::write(repo.join("approved.txt"),b"identical approved bytes\n").unwrap();
        git(&repo,&["add","."]).await;git(&repo,&["commit","-qm","fixture"]).await;
        let head=git(&repo,&["rev-parse","HEAD"]).await;
        for name in ["replacement","metadata-only"]{
            let clone=root.join(name);
            // Known synthetic child paths of this exact fixture root. Avoid
            // Git-for-Windows verbatim-path parsing during fixture setup only.
            git(&root,&["clone","-q","--local","--no-hardlinks","./repo",name]).await;
            assert_eq!(git(&clone,&["rev-parse","HEAD"]).await,head);
        }
        let broker=Broker::new(root.join("broker-data"));
        let instance=broker.activate(PackageIdentity::verified("fixture.reader".into(),"fixture".into(),"1.0.0".into(),"a".repeat(64)).unwrap(),
            HashSet::from([Declaration::exact_context(Capability::SnapshotRead)])).unwrap();
        let paths=["approved.txt".to_owned()];
        let first=HostGitReadContext::open(&broker,&repo,&repo.join(".git"),&head,&head,1,&paths,true).await.unwrap();
        let good=ticket(&broker,instance,first.id(),Capability::SnapshotRead,"initial");
        first.snapshot(instance,&good,"approved.txt",Side::Head,|p|{
            let v:Value=serde_json::from_slice(&p.value).unwrap();assert_eq!(v["revision"],head);Ok(())
        }).await.unwrap();
        let moved=root.join("moved-original");let checkout_replaced=rename_while_held(&repo,&moved);
        if checkout_replaced{fs::rename(root.join("replacement"),&repo).unwrap();}else{
            first.dirs.verify().unwrap();assert_original_checkout_objects(&repo,&head).await;
            assert_original_checkout_objects(&root.join("replacement"),&head).await;
            let still=ticket(&broker,instance,first.id(),Capability::SnapshotRead,"checkout-os-denial");
            first.snapshot(instance,&still,"approved.txt",Side::Head,|p|{let v:Value=serde_json::from_slice(&p.value).unwrap();assert_eq!(v["revision"],head);Ok(())}).await.unwrap();
        }
        // The old path, top-level, common-dir and Git object IDs really are
        // indistinguishable by the previous path+hash-only checks.
        assert_eq!(git(&repo,&["rev-parse","HEAD"]).await,head);
        assert_eq!(git(&repo,&["show","HEAD:approved.txt"]).await,"identical approved bytes");
        let top=path_reply(git(&repo,&["rev-parse","--show-toplevel"]).await.into_bytes()).unwrap();
        let common=path_reply(git(&repo,&["rev-parse","--path-format=absolute","--git-common-dir"]).await.into_bytes()).unwrap();
        assert_eq!(top,repo);assert_eq!(common,repo.join(".git"));
        if checkout_replaced{
            let stale_ticket=ticket(&broker,instance,first.id(),Capability::SnapshotRead,"checkout-replacement");
            assert_eq!(first.snapshot(instance,&stale_ticket,"approved.txt",Side::Head,|_|panic!("replaced checkout published")).await.unwrap_err().code,ErrorCode::StaleContext);
        }
        drop(first);
        if !checkout_replaced{
            fs::rename(&repo,&moved).unwrap();fs::rename(root.join("replacement"),&repo).unwrap();
            assert_original_checkout_objects(&repo,&head).await;
        }
        let second=HostGitReadContext::open(&broker,&repo,&repo.join(".git"),&head,&head,2,&paths,true).await.unwrap();
        let common=repo.join(".git");let moved_common=root.join("moved-common");let common_replaced=rename_while_held(&common,&moved_common);
        if common_replaced{fs::rename(root.join("metadata-only").join(".git"),&common).unwrap();}else{
            second.dirs.verify().unwrap();assert_original_checkout_objects(&repo,&head).await;
            assert_original_checkout_objects(&root.join("metadata-only"),&head).await;
            let still=ticket(&broker,instance,second.id(),Capability::SnapshotRead,"common-os-denial");
            second.snapshot(instance,&still,"approved.txt",Side::Head,|p|{let v:Value=serde_json::from_slice(&p.value).unwrap();assert_eq!(v["revision"],head);Ok(())}).await.unwrap();
        }
        assert_eq!(git(&repo,&["rev-parse","HEAD"]).await,head);
        assert_eq!(git(&repo,&["show","HEAD:approved.txt"]).await,"identical approved bytes");
        if common_replaced{
            let stale_ticket=ticket(&broker,instance,second.id(),Capability::SnapshotRead,"common-replacement");
            assert_eq!(second.snapshot(instance,&stale_ticket,"approved.txt",Side::Head,|_|panic!("replaced common dir published")).await.unwrap_err().code,ErrorCode::StaleContext);
        }
        drop(second);
        if !common_replaced{
            fs::rename(&common,&moved_common).unwrap();fs::rename(root.join("metadata-only").join(".git"),&common).unwrap();
            assert_original_checkout_objects(&repo,&head).await;
        }
        #[cfg(windows)]
        assert_linked_checkout_and_common_replacements(&broker,instance,&root,&repo,&head,&paths).await;
    }

    #[tokio::test]
    async fn cancellation_drops_inflight_wait_future_and_never_returns_late_value(){
        use std::sync::{Arc,atomic::{AtomicBool,Ordering}};
        struct DropWitness(Arc<AtomicBool>);
        impl Drop for DropWitness {fn drop(&mut self){self.0.store(true,Ordering::Release);}}
        let tmp=tempfile::tempdir().unwrap();
        let broker=Broker::new(tmp.path().join("broker-data"));
        let instance=broker.activate(PackageIdentity::verified("fixture.reader".into(),"fixture".into(),"1.0.0".into(),"a".repeat(64)).unwrap(),
            HashSet::from([Declaration::exact_context(Capability::SnapshotRead)])).unwrap();
        let context=broker.open_context(VerifiedContext::verified("repo".into(),Some("worktree".into()),None,
            "a".repeat(40),"b".repeat(40),1).unwrap()).unwrap();
        let t=ticket(&broker,instance,context,Capability::SnapshotRead,"inflight");
        let cancel=t.cancellation();let dropped=Arc::new(AtomicBool::new(false));
        let (started_tx,started_rx)=tokio::sync::oneshot::channel();
        let witness=Arc::clone(&dropped);
        let wait=async move{
            let _guard=DropWitness(witness);
            started_tx.send(()).unwrap();
            std::future::pending::<Vec<u8>>().await
        };
        let result=tokio::time::timeout(Duration::from_secs(2),async{
            tokio::join!(await_cancellable(wait,Some(&cancel)),async{
                started_rx.await.unwrap();broker.cancel(instance,&t).unwrap();
            })
        }).await.unwrap().0;
        assert_eq!(result.unwrap_err().code,ErrorCode::Cancelled);
        assert!(dropped.load(Ordering::Acquire));
    }

}
