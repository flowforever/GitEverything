//! Passive capture from the existing app-owned native Git status command.
//! Never invokes status, a shell, provider, or file read itself. Only the
//! existing user-facing native command can feed its actual raw result; no
//! renderer-projected counts or guest callback. A production permission
//! issuer remains mandatory before any retained receipt may reach a Worker.
use super::*;
use crate::git::types::{ChangeKind,RepoStatus};
const MAX_RAW:usize=256*1024;
const MAX_TOTAL:u32=4096;
const CAPTURE_TTL:Duration=Duration::from_secs(5);
#[derive(Default)]
pub(super) struct StatusSlot{pending:Option<Uuid>,latest:Option<Uuid>,receipt:Option<Receipt>}
impl StatusSlot{
    pub(super) fn current_revision(&self,revision:Uuid)->bool{self.pending.is_none()&&self.latest==Some(revision)}
}
struct Receipt{observation:PreparedObservation,call:Uuid,revision:Uuid,counts:[u32;4],expires:Instant}
impl Receipt{
    fn matches(&self,target:&WorkerTargetLease,now:Instant)->bool{
        now<self.expires&&self.observation.live(now)&&target.observation.live(now)&&self.observation.window==target.window&&self.observation.session==target.observation.session&&
            self.observation.generation==target.observation.generation&&self.observation.context==target.observation.context&&
            Arc::ptr_eq(&self.observation.target,&target.observation.target)&&Arc::ptr_eq(&self.observation.retired,&target.observation.retired)
    }
}
pub(crate) struct StatusTap{
    window:WebviewWindow,host:HostContexts,observation:Option<PreparedObservation>,nonce:Uuid,started:Instant,
}
fn held_target(observation:&PreparedObservation,repo:&Path)->bool{
    if !observation.live(Instant::now()){return false;}
    let target=&observation.target;
    LocalAccount::current().ok().as_ref()==Some(&target.account)&&
        canonical_directory(repo).ok().as_deref()==Some(target.checkout.path())&&
        target.checkout.verify().is_ok()&&target.common.verify().is_ok()&&target.gitdir.verify().is_ok()&&
        observation.context.head()==target.head
}
impl StatusTap{
    /// Called immediately before the *existing* native Git status invocation.
    /// No new subprocess, target discovery, or I/O beyond existing held-FS
    /// identity checks. A wrong window/repository simply receives no tap.
    pub(crate) fn begin(window:&WebviewWindow,repo:&str)->Option<Self>{
        let(host,generation)=owner(window,false).ok()?;
        let observation=host.observe_live(generation,Instant::now()).ok()??;
        if !held_target(&observation,Path::new(repo)){return None;}
        let mut state=host.state.lock().ok()?;
        if state.window!=Some(generation)||!observation.is_current(&state.live,generation,Instant::now()){return None;}
        let nonce=Uuid::new_v4();state.live.status=StatusSlot{pending:Some(nonce),latest:Some(nonce),receipt:None};
        drop(state);
        Some(Self{window:window.clone(),host,observation:Some(observation),nonce,started:Instant::now()})
    }
    /// Feed only the actual native status result at the normal command's
    /// return path. Capture failure never affects ordinary app status.
    pub(crate) fn finish(mut self,repo:&str,raw:&[u8],status:&RepoStatus){
        let Some(observation)=self.observation.take()else{return;};
        let now=Instant::now();
        if now.saturating_duration_since(self.started)>=CAPTURE_TTL||!held_target(&observation,Path::new(repo)){return;}
        let Ok((host,window))=owner(&self.window,false)else{return;};
        if host.owner!=self.host.owner||window!=observation.window{return;}
        let Ok(counts)=exact_counts(raw,status,observation.context.head())else{return;};
        let Ok(mut state)=self.host.state.lock()else{return;};
        let now=Instant::now();
        if state.window!=Some(window)||!observation.is_current(&state.live,window,now)||state.live.status.pending!=Some(self.nonce){return;}
        let Some(expires)=now.checked_add(CAPTURE_TTL).map(|t|t.min(observation.expires))else{return;};
        state.live.status=StatusSlot{pending:None,latest:Some(self.nonce),receipt:Some(Receipt{observation,call:Uuid::new_v4(),revision:self.nonce,counts,expires})};
    }
}
impl Drop for StatusTap{
    fn drop(&mut self){
        if let Ok(mut state)=self.host.state.lock(){
            if state.live.status.pending==Some(self.nonce){state.live.status=StatusSlot::default();}
        }
    }
}
fn kind(value:u8)->Option<ChangeKind>{
    match value{b'M'=>Some(ChangeKind::Modified),b'T'=>Some(ChangeKind::Typechange),b'A'=>Some(ChangeKind::Added),b'D'=>Some(ChangeKind::Deleted),b'R'=>Some(ChangeKind::Renamed),b'C'=>Some(ChangeKind::Copied),_=>None}
}
fn valid_mode(value:&str)->bool{matches!(value,"000000"|"100644"|"100755"|"120000"|"160000")}
fn valid_oid(value:&str,head:&str)->bool{value.len()==head.len()&&value.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f'))}
fn valid_sub(value:&str)->bool{
    let b=value.as_bytes();b==b"N..."||(b.len()==4&&b[0]==b'S'&&matches!(b[1],b'.'|b'C')&&matches!(b[2],b'.'|b'M')&&matches!(b[3],b'.'|b'U'))
}
fn exact_xy(value:&str)->Result<(Option<ChangeKind>,Option<ChangeKind>)>{
    let bytes=value.as_bytes();
    if bytes.len()!=2||bytes==b".."||bytes.iter().any(|b|*b!=b'.'&&kind(*b).is_none()){return Err("invalid native status row");}
    Ok((kind(bytes[0]),kind(bytes[1])))
}
fn exact_counts(raw:&[u8],status:&RepoStatus,head:&str)->Result<[u32;4]>{
    if raw.is_empty()||raw.len()>MAX_RAW||raw.last()!=Some(&0)||status.entries.len()>MAX_TOTAL as usize||
        status.branch.oid.as_deref()!=Some(head){return Err("native status unavailable");}
    let text=std::str::from_utf8(raw).map_err(|_|"invalid native status bytes")?;
    let mut rows=text[..text.len()-1].split('\0');
    let mut headers=std::collections::HashSet::new();let mut paths=std::collections::HashSet::new();
    let mut entries=status.entries.iter();let mut counts=[0u32;4];let mut saw_record=false;
    while let Some(row)=rows.next(){
        if row.is_empty(){return Err("invalid native status row");}
        if let Some(header)=row.strip_prefix("# "){
            let (key,value)=header.split_once(' ').ok_or("invalid native status header")?;
            if saw_record||value.is_empty()||!matches!(key,"branch.oid"|"branch.head"|"branch.upstream"|"branch.ab")||!headers.insert(key)||
                (key=="branch.oid"&&value!=head){return Err("invalid native status header");}
            continue;
        }
        saw_record=true;
        let entry=entries.next().ok_or("native status rows changed")?;
        let (path,orig,staged,unstaged)=match row.as_bytes().first(){
            Some(b'1')=>{
                let fields:Vec<_>=row.splitn(9,' ').collect();
                if fields.len()!=9||fields[0]!="1"||!valid_sub(fields[2])||!fields[3..6].iter().all(|m|valid_mode(m))||
                    !fields[6..8].iter().all(|o|valid_oid(o,head)){return Err("invalid native status row");}
                let(x,y)=exact_xy(fields[1])?;(fields[8],None,x,y)
            }
            Some(b'2')=>{
                let fields:Vec<_>=row.splitn(10,' ').collect();
                if fields.len()!=10||fields[0]!="2"||!valid_sub(fields[2])||!fields[3..6].iter().all(|m|valid_mode(m))||
                    !fields[6..8].iter().all(|o|valid_oid(o,head)){return Err("invalid native status row");}
                let score=fields[8].as_bytes();
                if !matches!(score.first(),Some(b'R'|b'C'))||score.len()<2||score.len()>4||!score[1..].iter().all(u8::is_ascii_digit)||
                    fields[8][1..].parse::<u8>().ok().is_none_or(|n|n>100){return Err("invalid native rename row");}
                let(x,y)=exact_xy(fields[1])?;let orig=rows.next().filter(|p|!p.is_empty()).ok_or("invalid native rename row")?;
                (fields[9],Some(orig),x,y)
            }
            Some(b'u')=>{
                let fields:Vec<_>=row.splitn(11,' ').collect();
                if fields.len()!=11||fields[0]!="u"||!matches!(fields[1],"DD"|"AU"|"UD"|"UA"|"DU"|"AA"|"UU")||
                    !valid_sub(fields[2])||!fields[3..7].iter().all(|m|valid_mode(m))||
                    !fields[7..10].iter().all(|o|valid_oid(o,head)){return Err("invalid native conflict row");}
                (fields[10],None,None,Some(ChangeKind::Conflicted))
            }
            Some(b'?')=>(row.strip_prefix("? ").ok_or("invalid native untracked row")?,None,None,Some(ChangeKind::Untracked)),
            _=>return Err("invalid native status row")
        };
        if path.is_empty()||!paths.insert(path)||entry.path!=path||entry.orig_path.as_deref()!=orig||entry.staged!=staged||entry.unstaged!=unstaged{return Err("native status rows changed");}
        if staged.is_some(){counts[0]+=1;}
        match unstaged{Some(ChangeKind::Untracked)=>counts[2]+=1,Some(ChangeKind::Conflicted)=>counts[3]+=1,Some(_)=>counts[1]+=1,None=>{}}
        if counts.iter().sum::<u32>()>MAX_TOTAL{return Err("native status bound exceeded");}
    }
    if !headers.contains("branch.oid")||!headers.contains("branch.head")||entries.next().is_some(){return Err("native status rows changed");}
    Ok(counts)
}
/// Native request has no production constructor until actual independent
/// permission/slot issuance exists. Host capture alone is not consent.
pub(in crate::extensions::broker) struct StatusSnapshotPermit{_authority:std::convert::Infallible}
pub(in crate::extensions::broker) struct NativeStatusSnapshot{
    call:[u8;16],
    revision:Uuid,
    context:VerifiedContext,
    counts:[u32;4],
    expires:Instant,
}
impl NativeStatusSnapshot{
    pub(in crate::extensions::broker) fn into_parts(self)->([u8;16],Uuid,VerifiedContext,[u32;4],Instant){(self.call,self.revision,self.context,self.counts,self.expires)}
}
impl WorkerTargetLease{
    /// A future approved operation consumes a current receipt once. The
    /// existing immutable native recheck proves the actual current HEAD and
    /// held checkout; no new Git status command or renderer counts.
    pub(in crate::extensions::broker) async fn claim_status(&self,window:&WebviewWindow,_permission:StatusSnapshotPermit)->Result<NativeStatusSnapshot>{
        self.recheck(window).await?;
        let mut state=self.host.state.lock().map_err(|_|"native status unavailable")?;
        let now=Instant::now();
        if state.window!=Some(self.window)||!self.observation.is_current(&state.live,self.window,now){return Err("native status stale");}
        if !state.live.status.receipt.as_ref().is_some_and(|r|r.matches(self,now)&&state.live.status.current_revision(r.revision)){return Err("native status receipt unavailable");}
        let r=state.live.status.receipt.take().ok_or("native status receipt unavailable")?;
        Ok(NativeStatusSnapshot{call:*r.call.as_bytes(),revision:r.revision,context:r.observation.context,counts:r.counts,expires:r.expires})
    }
}


/// Local user-mode only: explicit native consent to the exact prepared target
/// permits one fixed credential-free native read. It does not claim the
/// protected status permit or disclose path, raw status, filenames or content.
/// Snapshot excludes submodule internals by explicit native Git policy.
impl WorkerTargetLease{
    pub(in crate::extensions::broker) async fn capture_user_mode_status(&self,window:&WebviewWindow,
        permit:&crate::extensions::broker::worker_activation::user_mode::UserModeInvocationContext<'_>)->Result<[u32;4]>{
        if !std::ptr::eq(self,permit.target()){return Err("native Worker target mismatch");}
        permit.confirm_current().map_err(|_|"native Worker target changed")?;
        self.recheck_user_mode(window).await?;
        let raw=read(&self.observation.target.checkout,BrokerGitRead::UserModeStatus,MAX_RAW).await?;
        let text=std::str::from_utf8(&raw).map_err(|_|"native status invalid")?;
        let parsed=crate::git::status::parse_status_v2(text);
        let result=exact_counts(&raw,&parsed,self.context().head())?;
        self.recheck_user_mode(window).await?;
        permit.confirm_current().map_err(|_|"native Worker target changed")?;
        Ok(result)
    }
}

#[cfg(all(target_os="linux",target_arch="x86_64"))]
impl PreparedObservation{
    // Exact first-party Sidecar native consent, separate from WASM and
    // protected status receipts. No renderer paths, counts or authority.
    pub(in crate::extensions::broker::harness_selection::host_context) async fn capture_local_sidecar_status(&self,window:&WebviewWindow,
        permit:&super::super::user_local::sidecar::linux::SidecarConsent)->std::result::Result<[u32;4],String>{
        if !permit.owns(self){return Err("native Sidecar target mismatch".into())}
        permit.verify(window).await?;
        let raw=read(&self.target.checkout,BrokerGitRead::UserModeStatus,MAX_RAW).await?;
        let text=std::str::from_utf8(&raw).map_err(|_|"native Sidecar status invalid")?;
        let parsed=crate::git::status::parse_status_v2(text);
        let result=exact_counts(&raw,&parsed,self.context.head())?;
        permit.verify(window).await?;
        Ok(result)
    }
}


#[cfg(test)]
mod tests{
    use super::*;
    use crate::git::status::parse_status_v2;
    fn raw(head:&str,rows:&str)->Vec<u8>{format!("# branch.oid {head}\0# branch.head main\0{rows}").into_bytes()}
    const ROWS:&str="1 MM N... 100644 100644 100644 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb staged and unstaged\0? untracked\0u UU N... 100644 100644 100644 100644 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb cccccccccccccccccccccccccccccccccccccccc conflict\0";
    #[test]
    fn executable_status_actual_parser_counts_and_rejects_changed_head_and_overflow(){
        let head="a".repeat(40);let bytes=raw(&head,ROWS);let status=parse_status_v2(std::str::from_utf8(&bytes).unwrap());
        assert_eq!(exact_counts(&bytes,&status,&head).unwrap(),[1,1,1,1]);
        assert!(exact_counts(&bytes,&status,&"b".repeat(40)).is_err());
        let mut tampered=status.clone();tampered.entries[0].staged=None;
        assert!(exact_counts(&bytes,&tampered,&head).is_err());
        let rows=(0..4097).map(|n|format!("? file-{n}\0")).collect::<String>();let bytes=raw(&head,&rows);
        let status=parse_status_v2(std::str::from_utf8(&bytes).unwrap());
        assert!(exact_counts(&bytes,&status,&head).is_err());
        let bytes=raw(&head,"? repeated\0? repeated\0");
        let status=parse_status_v2(std::str::from_utf8(&bytes).unwrap());
        assert!(exact_counts(&bytes,&status,&head).is_err());
    }
    #[test]
    fn executable_status_exact_rename_and_unknown_truncated_status_denied(){
        let head="b".repeat(40);let bytes=raw(&head,"2 R. N... 100644 100644 100644 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb R100 new path\0old path\0");
        let status=parse_status_v2(std::str::from_utf8(&bytes).unwrap());assert_eq!(exact_counts(&bytes,&status,&head).unwrap(),[1,0,0,0]);
        let bytes=raw(&head,"x unknown\0");let status=parse_status_v2(std::str::from_utf8(&bytes).unwrap());assert!(exact_counts(&bytes,&status,&head).is_err());
        let mut bytes=raw(&head,"? file\0");bytes.pop();let status=parse_status_v2(std::str::from_utf8(&bytes).unwrap());assert!(exact_counts(&bytes,&status,&head).is_err());
    }
    #[tokio::test]
    async fn executable_status_receipt_is_exact_native_worktree_generation_and_revocation(){
        let(_tmp,repo,linked,_head)=super::super::tests::fixture().await;
        let host=HostContexts::default();let window=host.open_window().unwrap();
        super::super::tests::prepare_fixture(&host,window,&linked).await;
        let observed=host.observe_live(window,Instant::now()).unwrap().unwrap();
        assert!(held_target(&observed,&linked));assert!(!held_target(&observed,&repo));
        let target=WorkerTargetLease{host:host.clone(),window,observation:host.observe_live(window,Instant::now()).unwrap().unwrap()};
        let receipt=Receipt{observation:observed,call:Uuid::new_v4(),revision:Uuid::new_v4(),counts:[0;4],expires:Instant::now()+CAPTURE_TTL};
        assert!(receipt.matches(&target,Instant::now()));
        let mut revision_slot=StatusSlot{pending:None,latest:Some(receipt.revision),receipt:None};
        assert!(revision_slot.current_revision(receipt.revision));
        revision_slot.latest=Some(Uuid::new_v4());
        assert!(!revision_slot.current_revision(receipt.revision));
        host.revoke_live(window).unwrap();assert!(!receipt.matches(&target,Instant::now()));
        super::super::tests::prepare_fixture(&host,window,&repo).await;
        let next=WorkerTargetLease{host:host.clone(),window,observation:host.observe_live(window,Instant::now()).unwrap().unwrap()};
        assert!(!receipt.matches(&next,Instant::now()));
    }
}
