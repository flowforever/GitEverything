//! Compiled user-mode Core immutable history projection. No guest Git flags,
//! refs, object IDs, paths, author/email or arbitrary file access.
use super::*;
use crate::extensions::broker::worker_activation::user_mode::UserModeInvocationContext;
use serde::Serialize;
const HISTORY_LIMIT:usize=8;
const PARENT_LIMIT:usize=16;
const SUBJECT_BYTES:usize=256;
#[derive(Debug,Serialize,PartialEq,Eq)]
#[serde(rename_all="camelCase")]
pub(in crate::extensions::broker) struct CommitMetadata{
    revision:String,parents:Vec<String>,committer_time:u64,subject:String,subject_truncated:bool,
}
fn oid(s:&str,width:usize)->bool{
    s.len()==width&&matches!(width,40|64)&&s.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f'))&&s.bytes().any(|b|b!=b'0')
}
fn visible_subject(s:&str)->bool{
    !s.chars().any(|c|c.is_control()||matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'|'\u{061c}'|'\u{200e}'|'\u{200f}'|'\u{feff}'))
}
fn parse_commit(body:&[u8],revision:&str)->Result<CommitMetadata>{
    if !oid(revision,revision.len())||body.len()>MAX_COMMIT{return Err("immutable history object invalid")}
    let split=body.windows(2).position(|pair|pair==b"\n\n").ok_or("immutable history commit header invalid")?;
    let header=&body[..split];let message=&body[split+2..];
    let mut lines=header.split(|b|*b==b'\n');
    let first=lines.next().and_then(|line|line.strip_prefix(b"tree ")).ok_or("immutable history tree invalid")?;
    if !std::str::from_utf8(first).is_ok_and(|v|oid(v,revision.len())){return Err("immutable history tree invalid")}
    let mut parents=Vec::new();let mut committer_time=None;let mut parent_phase=true;
    for line in lines{
        if let Some(parent)=line.strip_prefix(b"parent "){
            if !parent_phase||parents.len()>=PARENT_LIMIT{return Err("immutable history parent invalid")}
            let parent=std::str::from_utf8(parent).map_err(|_|"immutable history parent invalid")?;
            if !oid(parent,revision.len())||parent==revision||parents.iter().any(|p|p==parent){return Err("immutable history parent invalid")}
            parents.push(parent.to_owned());continue;
        }
        parent_phase=false;
        if line.starts_with(b"tree "){return Err("immutable history duplicate tree")}
        if let Some(committer)=line.strip_prefix(b"committer "){
            if committer_time.is_some(){return Err("immutable history duplicate committer")}
            // Identity/email bytes never enter the output. Only the two
            // terminal ASCII epoch/timezone fields are parsed.
            let mut tail=committer.rsplit(|b|*b==b' ');
            let tz=tail.next().ok_or("immutable history timezone invalid")?;
            let stamp=tail.next().ok_or("immutable history time invalid")?;
            if tz.len()!=5||!matches!(tz[0],b'+'|b'-')||!tz[1..].iter().all(u8::is_ascii_digit)||
                (tz[1]-b'0')*10+(tz[2]-b'0')>23||(tz[3]-b'0')*10+(tz[4]-b'0')>59||
                stamp.is_empty()||!stamp.iter().all(u8::is_ascii_digit)||tail.next().is_none(){return Err("immutable history metadata invalid")}
            let time=std::str::from_utf8(stamp).map_err(|_|"immutable history time invalid")?.parse::<u64>()
                .ok().filter(|n|*n<=253_402_300_799).ok_or("immutable history time invalid")?;
            committer_time=Some(time);
        }
    }
    let subject=std::str::from_utf8(message.split(|b|*b==b'\n').next().unwrap_or_default()).map_err(|_|"immutable history subject invalid")?;
    if !visible_subject(subject){return Err("immutable history subject invalid")}
    let end=if subject.len()>SUBJECT_BYTES{subject.char_indices().map(|(i,_)|i).take_while(|i|*i<=SUBJECT_BYTES).last().unwrap_or(0)}else{subject.len()};
    Ok(CommitMetadata{revision:revision.into(),parents,committer_time:committer_time.ok_or("immutable history committer missing")?,
        subject:subject[..end].into(),subject_truncated:end<subject.len()})
}
impl WorkerTargetLease{
    /// Read at most the exact approved number of first-parent commits from
    /// the current verified immutable HEAD; parent OIDs are derived only
    /// from independently hashed actual commit objects, not supplied by a guest.
    pub(in crate::extensions::broker) async fn capture_user_mode_history(&self,window:&WebviewWindow,
        invocation:&UserModeInvocationContext<'_>,limit:usize,deadline:Instant)->Result<Vec<CommitMetadata>>{
        if !(1..=HISTORY_LIMIT).contains(&limit)||!std::ptr::eq(self,invocation.target()){
            return Err("immutable history selection invalid")
        }
        let deadline=deadline.min(invocation.deadline()).min(self.deadline());
        let check=||tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),invocation.recheck(window));
        check().await.map_err(|_|"immutable history deadline")?.map_err(|_|"immutable history owner changed")?;
        let native=&self.observation.target;let mut current=native.head.clone();
        let mut result=Vec::new();let mut seen=std::collections::HashSet::new();
        for _ in 0..limit{
            if Instant::now()>=deadline||invocation.confirm_current().is_err()||!seen.insert(current.clone()){return Err("immutable history stale")}
            let raw=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),
                read(&native.checkout,BrokerGitRead::Object(&current),MAX_COMMIT+130)).await.map_err(|_|"immutable history deadline")??;
            let body=verify_object(raw,&current,"commit",MAX_COMMIT).map_err(|_|"immutable history object invalid")?;
            let row=parse_commit(&body,&current)?;
            let next=row.parents.first().cloned();result.push(row);
            let Some(parent)=next else{break};current=parent;
        }
        check().await.map_err(|_|"immutable history deadline")?.map_err(|_|"immutable history owner changed")?;
        if Instant::now()>=deadline||invocation.confirm_current().is_err(){return Err("immutable history stale")}Ok(result)
    }
}

/// Exact native-selected local branch review-note identity. Internal only:
/// the actual GUI store key is the verified common Git directory, never
/// returned to the guest or provided by a plugin.
#[derive(Clone,PartialEq,Eq)]
pub(in crate::extensions::broker) struct ReviewNoteScope{repo:String,branch:String}
impl ReviewNoteScope{
    pub(in crate::extensions::broker) fn repo(&self)->&str{&self.repo}
    pub(in crate::extensions::broker) fn branch(&self)->&str{&self.branch}
}
fn branch_name(raw:&[u8])->Result<String>{
    let value=std::str::from_utf8(raw).map_err(|_|"native branch unavailable")?.strip_suffix('\n').ok_or("native branch unavailable")?;
    let value=value.strip_suffix('\r').unwrap_or(value).strip_prefix("refs/heads/").ok_or("native branch unavailable")?;
    if value.is_empty()||value.len()>256||value.starts_with('-')||value.starts_with('(')||
        value.chars().any(|c|c.is_whitespace()||c.is_control()||matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'|'\u{061c}'|'\u{200e}'|'\u{200f}'|'\u{feff}')){
        return Err("native branch unavailable");
    }Ok(value.into())
}
impl WorkerTargetLease{
    pub(in crate::extensions::broker) async fn capture_review_note_scope(&self,window:&WebviewWindow,deadline:Instant)->Result<ReviewNoteScope>{
        let end=deadline.min(self.deadline());
        let check=||tokio::time::timeout_at(tokio::time::Instant::from_std(end),self.recheck_user_mode(window));
        check().await.map_err(|_|"native review-note deadline")??;
        let native=&self.observation.target;
        let raw=tokio::time::timeout_at(tokio::time::Instant::from_std(end),read(&native.checkout,BrokerGitRead::CommonDir,4096)).await
            .map_err(|_|"native review-note deadline")??;
        // Match the existing product repo_identity's exact raw path key;
        // independently normalize and compare to the held common directory.
        let repo=std::str::from_utf8(&raw).map_err(|_|"native review-note key invalid")?.trim().to_owned();
        if repo.is_empty()||repo.chars().any(char::is_control)||canonical_directory(Path::new(&repo)).map_err(|_|"native review-note key invalid")?!=native.common.path(){
            return Err("native review-note key invalid");
        }
        let raw=tokio::time::timeout_at(tokio::time::Instant::from_std(end),read(&native.checkout,BrokerGitRead::HeadBranch,1024)).await
            .map_err(|_|"native review-note deadline")??;
        let branch=branch_name(&raw)?;
        let raw=tokio::time::timeout_at(tokio::time::Instant::from_std(end),read(&native.checkout,BrokerGitRead::HeadBranch,1024)).await
            .map_err(|_|"native review-note deadline")??;
        if branch_name(&raw)?!=branch{return Err("native review-note branch changed")}
        check().await.map_err(|_|"native review-note deadline")??;
        if Instant::now()>=end||self.confirm_current_head_generation().is_err(){return Err("native review-note branch changed")}
        Ok(ReviewNoteScope{repo,branch})
    }
    pub(in crate::extensions::broker) async fn read_user_mode_review_note(&self,window:&WebviewWindow,
        invocation:&UserModeInvocationContext<'_>,deadline:Instant)->Result<Option<String>>{
        if !std::ptr::eq(self,invocation.target())||invocation.confirm_current().is_err(){return Err("native review-note owner changed")}
        let end=deadline.min(invocation.deadline());
        let scope=self.capture_review_note_scope(window,end).await?;
        let note=tokio::time::timeout_at(tokio::time::Instant::from_std(end),crate::review_notes::user_mode_read_exact(scope.repo.clone(),scope.branch.clone()))
            .await.map_err(|_|"native review-note deadline")?.map_err(|_|"native review-note unavailable")?;
        if self.capture_review_note_scope(window,end).await?!=scope||invocation.confirm_current().is_err(){return Err("native review-note scope changed")}
        Ok(note)
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    fn raw(head:&str,parent:Option<&str>,subject:&str)->Vec<u8>{
        format!("tree {}\n{}author A <private@example.org> 1 +0000\ncommitter B <hidden@example.org> 2 +0100\n\n{}\nprivate body",head,parent.map(|p|format!("parent {p}\n")).unwrap_or_default(),subject).into_bytes()
    }
    #[test]
    fn user_mode_review_note_native_branch_refuses_detached_and_foreign_control(){
        assert_eq!(branch_name(b"refs/heads/topic/feature\n").unwrap(),"topic/feature");
        assert!(branch_name(b"(detached)\n").is_err());
        assert!(branch_name(b"refs/heads/foreign\npath\n").is_err());
        assert!(branch_name(b"refs/heads/-option\n").is_err());
    }
    #[test]
    fn user_mode_history_metadata_excludes_author_email_and_body_and_bounds_first_parent(){
        let head="a".repeat(40);let parent="b".repeat(40);
        let row=parse_commit(&raw(&head,Some(&parent),"A plain subject"),&head).unwrap();
        assert_eq!(row.parents,vec![parent]);assert_eq!(row.committer_time,2);assert_eq!(row.subject,"A plain subject");
        let value=serde_json::to_string(&row).unwrap();assert!(!value.contains("example.org")&&!value.contains("private body"));
        let row=parse_commit(&raw(&head,None,&"é".repeat(200)),&head).unwrap();assert_eq!(row.subject.len(),256);assert!(row.subject_truncated);
        assert!(parse_commit(&raw(&head,Some(&head),"subject"),&head).is_err());
        assert!(parse_commit(&raw(&head,None,"\u{202e}bad"),&head).is_err());
    }
}
