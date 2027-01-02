//! Read-only, identity-pinned history for shared Diff surfaces. The typed
//! operations use the existing bounded, credential-free native Git runner;
//! neither a promisor blob, textconv nor a user revision expression may fetch.
use std::{future::Future,collections::BTreeMap, path::{Path, PathBuf}, time::Duration};
use serde::{Deserialize, Serialize};
use crate::error::{AppError, AppResult};
use super::{
    history::{parse_commit_log, parse_pinned_file_log, LOG_FORMAT},
    runner::{run_git_broker_read, BrokerGitRead},
    types::{FileLogEntry,CommitDetails,DiffStatEntry,FileDiff},
};

const MAX_FILE: usize = 128 * 1024;
const MAX_OUTPUT: usize = 256 * 1024;
const MAX_LINES: usize = 200;
const MAX_HISTORY_SKIP: u32 = 500;
const MAX_HISTORY_PAGE: u32 = 50;
const TIMEOUT: Duration = Duration::from_secs(15);

fn invalid(message: &str) -> AppError { AppError::InvalidArgument(message.into()) }
async fn within<T>(f:impl Future<Output=AppResult<T>>)->AppResult<T>{
    tokio::time::timeout(TIMEOUT,f).await.map_err(|_|AppError::Timeout(TIMEOUT.as_secs()))?
}

pub(crate) fn exact_oid(oid: &str) -> bool {
    matches!(oid.len(), 40 | 64) && oid.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        && !oid.bytes().all(|b| b == b'0')
}

fn valid_path(path: &str) -> bool {
    !path.is_empty() && path.len() <= 4096 && !path.contains('\0')
        && !path.contains('\n') && !path.contains('\r')
        && !path.contains('\\') && !path.contains(':')
        && path.split('/').all(|p| !p.is_empty() && p != "." && p != "..")
        && super::diff::is_repo_relative(path)
        && super::ops::discard_rel_path(path).is_ok()
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum BlameSource { Commit, Index, Worktree }

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum HistoryKind { File, Folder }

/// Only these native Diff commands enter the existing bounded immutable
/// subprocess. No guest receives this type, and arguments are constructed
/// here from exact OIDs, literal paths, finite integers and snapshot bytes.
pub(crate) enum NativeDiffRead<'a> {
    ResolveCommit(&'a str),
    CommitDetail(&'a str),
    RawCommit(&'a str),
    VisibleParents(&'a str),
    IsShallow,
    CommitFiles {revision:&'a str,path:&'a str},
    NameStatus(&'a str),
    Patch {revision:&'a str,path:&'a str,old_path:Option<&'a str>,ignore_whitespace:bool},
    ResolveBlob { revision: Option<&'a str>, path: &'a str },
    ObjectType(&'a str),
    ObjectSize(&'a str),
    Blob(&'a str),
    TreeEntry { revision:&'a str,path:&'a str },
    Attributes { path:&'a str,cached:bool },
    Blame { revision: &'a str, path: &'a str, ranges: &'a [(u32,u32)], contents: Option<&'a str> },
    History { revision: &'a str, path: &'a str, kind: HistoryKind, take: u32, skip: u32 },
    RemoteUrl(&'a str),
}

impl NativeDiffRead<'_> {
    pub(crate) fn command(self) -> AppResult<(Vec<String>, Option<String>)> {
        let mut input = None;
        let oid = |v: &str| if exact_oid(v) { Ok(v.to_string()) } else { Err(invalid("A full immutable commit/object identity is required.")) };
        let path = |v: &str| if valid_path(v) { Ok(v.to_string()) } else { Err(invalid("An exact repo-relative path is required.")) };
        let argv = match self {
            Self::ResolveCommit(rev) => vec!["rev-parse".into(),"--verify".into(),format!("{}^{{commit}}",oid(rev)?)],
            Self::CommitDetail(rev)=>vec!["log".into(),"-1".into(),"-z".into(),"--no-show-signature".into(),"--no-ext-diff".into(),"--no-textconv".into(),"--format=%H%x00%s%x00%an%x00%ae%x00%aI%x00%cI%x00%b".into(),oid(rev)?],
            Self::RawCommit(rev)=>vec!["cat-file".into(),"commit".into(),oid(rev)?],
            Self::VisibleParents(rev)=>vec!["log".into(),"-1".into(),"--no-show-signature".into(),"--format=%P".into(),oid(rev)?],
            Self::IsShallow=>vec!["rev-parse".into(),"--is-shallow-repository".into()],
            Self::CommitFiles{revision,path:p}=>vec!["show".into(),"--no-ext-diff".into(),"--no-textconv".into(),"--no-show-signature".into(),"-m".into(),"--first-parent".into(),"-M".into(),"--raw".into(),"--no-abbrev".into(),"--numstat".into(),"-z".into(),"--format=".into(),oid(revision)?,"--".into(),super::pathspec::literal(&path(p)?)],
            Self::NameStatus(rev)=>vec!["show".into(),"--no-ext-diff".into(),"--no-textconv".into(),"--no-show-signature".into(),"-m".into(),"--first-parent".into(),"-M".into(),"--name-status".into(),"-z".into(),"--format=".into(),oid(rev)?],
            Self::Patch{revision,path:p,old_path,ignore_whitespace}=>{
                let mut args=vec!["show".into(),"--no-ext-diff".into(),"--no-textconv".into(),"--no-show-signature".into(),"-m".into(),"--first-parent".into(),"-M".into(),"--no-color".into(),"--format=".into(),"--src-prefix=a/".into(),"--dst-prefix=b/".into()];
                if ignore_whitespace{args.push("-w".into());}
                args.extend([oid(revision)?,"--".into(),super::pathspec::literal(&path(p)?)]);
                if let Some(old)=old_path{if old!=p{args.push(super::pathspec::literal(&path(old)?));}}
                args
            },
            Self::ResolveBlob { revision, path: p } => {
                let p = path(p)?;
                let rev = revision.map(oid).transpose()?.unwrap_or_default();
                vec!["rev-parse".into(),"--verify".into(),format!("{rev}:{p}")]
            }
            Self::ObjectType(rev) => vec!["cat-file".into(),"-t".into(),oid(rev)?],
            Self::ObjectSize(rev) => vec!["cat-file".into(),"-s".into(),oid(rev)?],
            Self::Blob(rev) => vec!["cat-file".into(),"blob".into(),oid(rev)?],
            Self::TreeEntry {revision,path:p}=>vec!["ls-tree".into(),"-z".into(),"--full-tree".into(),oid(revision)?,"--".into(),super::pathspec::literal(&path(p)?)],
            Self::Attributes {path:p,cached}=>{
                let mut args=vec!["check-attr".into(),"-z".into()];
                if cached{args.push("--cached".into());}
                args.extend(["filter".into(),"working-tree-encoding".into(),"--".into(),path(p)?]);args
            }
            Self::Blame { revision, path: p, ranges, contents } => {
                if ranges.is_empty() || ranges.len() > MAX_LINES || ranges.iter().any(|(s,e)| *s == 0 || e < s)
                    || ranges.iter().map(|(s,e)| u64::from(*e - *s)+1).sum::<u64>() > MAX_LINES as u64 {
                    return Err(invalid("Invalid bounded blame ranges."));
                }
                let mut args = vec!["-c".into(),"blame.ignoreRevsFile=".into(),"blame".into(),"--line-porcelain".into(),"--no-textconv".into(),"--no-ignore-revs-file".into()];
                if let Some(text) = contents {
                    if text.len() > MAX_FILE || text.contains('\0') { return Err(invalid("Snapshot is too large or binary.")); }
                    input = Some(text.to_owned());
                    args.extend(["--contents".into(),"-".into()]);
                }
                for (start,end) in ranges { args.extend(["-L".into(),format!("{start},{end}")]); }
                args.extend([oid(revision)?,"--".into(),path(p)?]); args
            }
            Self::History { revision, path: p, kind, take, skip } => {
                if take == 0 || take > MAX_HISTORY_SKIP + MAX_HISTORY_PAGE + 1 || skip > MAX_HISTORY_SKIP {return Err(invalid("History exceeds the fixed page budget."));}
                let mut args = vec!["log".into(),"--no-show-signature".into(),"--no-ext-diff".into(),"--no-textconv".into(),"--relative".into(),"-n".into(),take.to_string(),LOG_FORMAT.into()];
                match kind {
                    HistoryKind::File => args.extend(["--follow".into(),"-M".into(),"--name-status".into(),"-z".into()]),
                    HistoryKind::Folder => args.extend([format!("--skip={skip}"),"--full-history".into()]),
                }
                args.extend([oid(revision)?,"--".into(),super::pathspec::literal(&path(p)?)]);args
            }
            Self::RemoteUrl(remote) => {
                if !matches!(remote,"origin"|"upstream") {return Err(invalid("Invalid remote lens."));}
                vec!["remote".into(),"get-url".into(),remote.to_owned()]
            }
        };
        Ok((argv,input))
    }
}

pub(crate) async fn native_read(root:&Path, operation:NativeDiffRead<'_>, cap:usize)->AppResult<Vec<u8>> {
    run_git_broker_read(root,BrokerGitRead::NativeDiff(operation),cap,TIMEOUT).await
}

fn utf8(bytes:Vec<u8>)->AppResult<String> {
    String::from_utf8(bytes).map_err(|_|invalid("Git returned non-UTF-8 data; this exact history is unavailable."))
}

/// Bind to the exact selected checkout root, not an arbitrary subdirectory.
pub(crate) async fn exact_root(repo_path:&str)->AppResult<PathBuf> {
    if repo_path.is_empty() || repo_path.len()>16384 {return Err(invalid("Invalid checkout root."));}
    let requested = std::fs::canonicalize(repo_path)?;
    let top = utf8(run_git_broker_read(&requested,BrokerGitRead::TopLevel,16384,TIMEOUT).await?)?;
    let top = std::fs::canonicalize(top.trim_end_matches(['\r','\n']))?;
    if requested != top {return Err(invalid("History requires the exact checkout root."));}
    Ok(top)
}

pub(crate) async fn checked_commit(root:&Path, rev:&str)->AppResult<()> {
    if !exact_oid(rev) {return Err(invalid("A full immutable commit identity is required."));}
    let actual=utf8(native_read(root,NativeDiffRead::ResolveCommit(rev),128).await?)?;
    if actual.trim_end_matches(['\r','\n'])!=rev {return Err(invalid("Commit identity does not match."));}
    Ok(())
}

fn raw_parents(raw:&[u8])->AppResult<Vec<String>>{
    let end=raw.windows(2).position(|w|w==b"\n\n").ok_or_else(||invalid("Unreadable commit header."))?;
    let headers=&raw[..end];let mut parents=Vec::new();
    for line in headers.split(|b|*b==b'\n'){
        if let Some(parent)=line.strip_prefix(b"parent "){
            let parent=std::str::from_utf8(parent).map_err(|_|invalid("Unreadable commit parent."))?;
            if !exact_oid(parent){return Err(invalid("Unreadable commit parent."));}
            parents.push(parent.to_owned());
        }
    }
    Ok(parents)
}
async fn commit_parents(root:&Path,rev:&str)->AppResult<Vec<String>>{
    raw_parents(&native_read(root,NativeDiffRead::RawCommit(rev),MAX_OUTPUT).await?)
}
async fn is_shallow(root:&Path)->AppResult<bool>{
    match utf8(native_read(root,NativeDiffRead::IsShallow,32).await?)?.trim(){
        "true"=>Ok(true),"false"=>Ok(false),_=>Err(invalid("Repository ancestry is unavailable.")),
    }
}
async fn require_first_parent(root:&Path,rev:&str)->AppResult<()>{
    let parents=commit_parents(root,rev).await?;
    let visible=utf8(native_read(root,NativeDiffRead::VisibleParents(rev),MAX_OUTPUT).await?)?;
    let visible=visible.split_whitespace().map(str::to_owned).collect::<Vec<_>>();
    if parents!=visible{return Err(invalid("Commit parent history is incomplete."));}
    if let Some(parent)=parents.first(){checked_commit(root,parent).await?;}
    Ok(())
}

/// Confirm a regular mode from the exact commit tree; a genuinely absent entry
/// can identify a new local path without fabricating an author. Non-regular
/// and ambiguous directory paths fail closed.
async fn file_in_commit(root:&Path,revision:&str,path:&str)->AppResult<bool>{
    let raw=utf8(native_read(root,NativeDiffRead::TreeEntry{revision,path},16384).await?)?;
    if raw.is_empty(){return Ok(false);}
    let row=raw.strip_suffix('\0').ok_or_else(||invalid("Unreadable commit tree entry."))?;
    let (meta,actual)=row.split_once('\t').ok_or_else(||invalid("Unreadable commit tree entry."))?;
    let mut fields=meta.split_whitespace();
    if actual!=path || !matches!(fields.next(),Some("100644"|"100755"))||fields.next()!=Some("blob")||!fields.next().is_some_and(exact_oid)||fields.next().is_some(){return Err(invalid("Only exact regular file paths can be blamed."));}
    Ok(true)
}
async fn check_local_base(root:&Path,revision:&str,path:&str)->AppResult<()>{
    let actual=utf8(run_git_broker_read(root,BrokerGitRead::HeadCommit,128,TIMEOUT).await?)?;
    if actual.trim_end_matches(['\r','\n'])!=revision{return Err(invalid("The base commit changed."));}
    // Git may otherwise execute a configured conversion/filter when --contents
    // supplies a working file. Refuse affected paths instead of running filters.
    for cached in [false,true]{
        let raw=utf8(native_read(root,NativeDiffRead::Attributes{path,cached},16384).await?)?;
        let mut tokens=raw.split_terminator('\0');
        for attr in ["filter","working-tree-encoding"]{
            if tokens.next()!=Some(path)||tokens.next()!=Some(attr)||!matches!(tokens.next(),Some("unspecified"|"unset")){return Err(invalid("Filtered or re-encoded working file blame is unavailable."));}
        }
        if tokens.next().is_some(){return Err(invalid("Unreadable file attributes."));}
    }
    Ok(())
}

async fn object_text(root:&Path, rev:Option<&str>, path:&str)->AppResult<String> {
    let blob=utf8(native_read(root,NativeDiffRead::ResolveBlob{revision:rev,path},128).await?)?;
    let blob=blob.trim_end_matches(['\r','\n']);
    if !exact_oid(blob) {return Err(invalid("File object is unavailable."));}
    let kind=utf8(native_read(root,NativeDiffRead::ObjectType(blob),32).await?)?;
    if kind.trim()!="blob" {return Err(invalid("Only regular text file objects can be blamed."));}
    let size=utf8(native_read(root,NativeDiffRead::ObjectSize(blob),32).await?)?;
    let size:usize=size.trim().parse().map_err(|_|invalid("File size unavailable."))?;
    if size>MAX_FILE {return Err(invalid("File exceeds the bounded blame size."));}
    let bytes=native_read(root,NativeDiffRead::Blob(blob),MAX_FILE).await?;
    if bytes.len()!=size {return Err(invalid("File object changed."));}
    let text=utf8(bytes)?;
    if text.contains('\0'){return Err(invalid("Binary file blame is unavailable."));}
    Ok(text)
}

async fn worktree_text(root:&Path, path:&str)->AppResult<String> {
    // Use the same link-refusing native preview entry gate, with an additional
    // small file cap before decoding and an independently verified snapshot hash.
    use base64::Engine;
    let root=root.to_str().ok_or_else(||invalid("Checkout path is not UTF-8."))?;
    match super::diff::worktree_entry(root,path)? {
        super::diff::WorktreeEntry::Regular {len,..} if len<=MAX_FILE as u64 => {}
        _ => return Err(invalid("Working file unavailable, linked or too large.")),
    }
    let file=super::diff::git_file_base64(root.to_owned(),None,path.to_owned(),Some(true)).await?
        .ok_or_else(||invalid("Working file unavailable."))?;
    let encoded=file.base64.ok_or_else(||invalid("Working file unavailable."))?;
    if encoded.len()>MAX_FILE*2 {return Err(invalid("Working file exceeds bounded blame size."));}
    let bytes=base64::engine::general_purpose::STANDARD.decode(encoded).map_err(|_|invalid("Working file unreadable."))?;
    if bytes.len()>MAX_FILE {return Err(invalid("Working file exceeds bounded blame size."));}
    let text=utf8(bytes)?; if text.contains('\0'){return Err(invalid("Binary file blame is unavailable."));} Ok(text)
}

fn digest(text:&str)->String { ring::digest::digest(&ring::digest::SHA256,text.as_bytes()).as_ref().iter().map(|b|format!("{b:02x}")).collect::<Vec<_>>().join("") }

#[derive(Debug, Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct ExpectedLine {pub line_no:u32, pub expected_content:String}

#[derive(Debug, Serialize)]
#[serde(rename_all="camelCase")]
pub struct DiffBlameLine {
    pub line_no:u32,pub content:String,pub hash:Option<String>,pub author:Option<String>,
    pub time:Option<i64>,pub summary:Option<String>,pub original_line:Option<u32>,pub status:&'static str,
}
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct DiffBlameReceipt { repo_path:String,path:String,revision:String,source:BlameSource,lines:Vec<DiffBlameLine> }

fn expected_ranges(lines:Vec<ExpectedLine>)->AppResult<(BTreeMap<u32,String>,Vec<(u32,u32)>)> {
    if lines.is_empty() || lines.len()>MAX_LINES {return Err(invalid("Request at most 200 visible lines."));}
    let mut map=BTreeMap::new();let mut bytes=0usize;
    for line in lines {
        bytes=bytes.saturating_add(line.expected_content.len());
        if line.line_no==0 || line.expected_content.len()>8192 || line.expected_content.contains('\n') || line.expected_content.contains('\0')
            || map.insert(line.line_no,line.expected_content).is_some() || bytes>MAX_FILE {return Err(invalid("Invalid exact blame line identity."));}
    }
    let mut ranges:Vec<(u32,u32)>=Vec::new();
    for n in map.keys().copied() {
        if let Some(last)=ranges.last_mut() {if last.1.checked_add(1)==Some(n) {last.1=n;continue;}}
        ranges.push((n,n));
    }
    Ok((map,ranges))
}

fn exact_expected(text:&str,expected:&BTreeMap<u32,String>)->bool {
    // Display line text excludes the CRLF terminator; raw snapshot hashing
    // still proves every byte of a mutable Windows checkout.
    let rows:Vec<&str>=text.lines().collect();
    expected.iter().all(|(line,content)|rows.get((*line-1) as usize).is_some_and(|s|*s==content.as_str()))
}

fn parse_blame(text:&str,expected:&BTreeMap<u32,String>,source:BlameSource)->AppResult<Vec<DiffBlameLine>> {
    let mut output=BTreeMap::new();
    let mut records=text.lines();
    while let Some(header)=records.next(){
        let mut parts=header.split_whitespace();
        let hash=parts.next().ok_or_else(||invalid("Blame header unreadable."))?;
        let original:u32=parts.next().and_then(|s|s.parse().ok()).ok_or_else(||invalid("Blame original line unreadable."))?;
        let number:u32=parts.next().and_then(|s|s.parse().ok()).ok_or_else(||invalid("Blame line unreadable."))?;
        let zero=matches!(hash.len(),40|64)&&hash.bytes().all(|b|b==b'0');
        if (!zero && !exact_oid(hash)) || (zero && source==BlameSource::Commit) || original==0 || number==0 {return Err(invalid("Blame identity unreadable."));}
        let mut author=None;let mut time=None;let mut summary=None;let mut content=None;
        for row in records.by_ref(){
            if let Some(c)=row.strip_prefix('\t'){content=Some(c);break;}
            if let Some(a)=row.strip_prefix("author "){author=Some(a.to_owned());}
            else if let Some(t)=row.strip_prefix("author-time "){time=t.parse::<i64>().ok();}
            else if let Some(s)=row.strip_prefix("summary "){summary=Some(s.to_owned());}
        }
        let content=content.ok_or_else(||invalid("Blame line unreadable."))?;
        if expected.get(&number).map(String::as_str)!=Some(content) || output.contains_key(&number) || (!zero && (author.is_none()||time.is_none()||summary.is_none())){
            return Err(invalid("Displayed diff changed or blame metadata is unavailable."));
        }
        output.insert(number,DiffBlameLine{line_no:number,content:content.to_owned(),hash:(!zero).then(||hash.to_owned()),author:if zero{None}else{author},time:if zero{None}else{time},summary:if zero{None}else{summary},original_line:(!zero).then_some(original),status:if zero{"uncommitted"}else{"committed"}});
    }
    if output.len()!=expected.len(){return Err(invalid("Incomplete blame; exact line identity unavailable."));}
    Ok(output.into_values().collect())
}

#[tauri::command]
pub async fn git_diff_blame(repo_path:String,path:String,revision:String,source:BlameSource,lines:Vec<ExpectedLine>,snapshot_digest:Option<String>)->AppResult<DiffBlameReceipt>{
    within(async {
    if !valid_path(&path){return Err(invalid("Invalid exact blame path."));}
    let (expected,ranges)=expected_ranges(lines)?;
    let root=exact_root(&repo_path).await?;
    checked_commit(&root,&revision).await?;
    let exists=file_in_commit(&root,&revision,&path).await?;
    if source==BlameSource::Commit&&!exists{return Err(invalid("File is absent from the exact commit."));}
    if source!=BlameSource::Commit{check_local_base(&root,&revision,&path).await?;}
    let text=match source {
        BlameSource::Commit=>object_text(&root,Some(&revision),&path).await?,
        BlameSource::Index=>object_text(&root,None,&path).await?,
        BlameSource::Worktree=>worktree_text(&root,&path).await?,
    };
    if source!=BlameSource::Commit && snapshot_digest.as_deref()!=Some(digest(&text).as_str()) {return Err(invalid("Exact local snapshot proof is required."));}
    if !exact_expected(&text,&expected){return Err(invalid("Displayed diff changed; retry blame."));}
    let lines=if !exists {
        expected.iter().map(|(line_no,content)|DiffBlameLine{line_no:*line_no,content:content.clone(),hash:None,author:None,time:None,summary:None,original_line:None,status:"uncommitted"}).collect()
    } else {
        if is_shallow(&root).await?{return Err(invalid("Blame is unavailable with shallow ancestry."));}
        let raw=utf8(native_read(&root,NativeDiffRead::Blame{revision:&revision,path:&path,ranges:&ranges,contents:(source!=BlameSource::Commit).then_some(text.as_str())},MAX_OUTPUT).await?)?;
        parse_blame(&raw,&expected,source)?
    };
    // Changes after the held snapshot invalidate a live side; immutable commit
    // sides never substitute HEAD or re-read a mutable selection.
    if source!=BlameSource::Commit {
        let again=if source==BlameSource::Index{object_text(&root,None,&path).await?} else{worktree_text(&root,&path).await?};
        if digest(&again)!=digest(&text){return Err(invalid("Local snapshot changed; retry blame."));}
        check_local_base(&root,&revision,&path).await?;
    }
    Ok(DiffBlameReceipt{repo_path,path,revision,source,lines})
    }).await
}

#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct DiffCommitDetail {repo_path:String,#[serde(flatten)] detail:CommitDetails,parents:Vec<String>}
#[tauri::command]
pub async fn git_diff_commit_details(repo_path:String,hash:String)->AppResult<DiffCommitDetail>{
    within(async {
    let root=exact_root(&repo_path).await?;
    checked_commit(&root,&hash).await?;
    let raw=utf8(native_read(&root,NativeDiffRead::CommitDetail(&hash),MAX_OUTPUT).await?)?;
    let record=raw.strip_suffix('\0').ok_or_else(||invalid("Unreadable exact commit detail."))?;
    let fields:Vec<&str>=record.splitn(7,'\0').collect();
    if fields.len()!=7||fields[0]!=hash||fields[6].contains('\0'){return Err(invalid("Commit detail identity changed or unreadable."));}
    let parents=commit_parents(&root,&hash).await?;
    let detail=CommitDetails{hash,subject:fields[1].into(),author:fields[2].into(),author_email:fields[3].into(),date:fields[4].into(),committer_date:fields[5].into(),body:fields[6].trim().into()};
    Ok(DiffCommitDetail{repo_path,detail,parents})
    }).await
}

#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct DiffCommitFiles {repo_path:String,hash:String,path:String,kind:HistoryKind,entries:Vec<DiffStatEntry>,partial:bool}
fn in_scope(path:&str,requested:&str,kind:HistoryKind)->bool{
    path==requested || (kind==HistoryKind::Folder && path.strip_prefix(requested).is_some_and(|tail|tail.starts_with('/')))
}
/// Count the raw records preceding numstat. A parser that dropped a record
/// must never silently advertise a complete changed-files scope.
fn raw_record_count(text:&str)->AppResult<usize>{
    if text.is_empty(){return Ok(0);}
    let mut tokens=text.split_terminator('\0').peekable();let mut count=0usize;
    while tokens.peek().is_some_and(|s|s.starts_with(':')){
        let meta=tokens.next().unwrap();
        let status=meta.split_whitespace().nth(4).ok_or_else(||invalid("Unreadable file status."))?;
        if !status.bytes().next().is_some_and(|b|b.is_ascii_uppercase())||!status.bytes().skip(1).all(|b|b.is_ascii_digit()){return Err(invalid("Unreadable file status."));}
        let first=tokens.next().filter(|s|valid_path(s)).ok_or_else(||invalid("Unreadable changed file path."))?;
        let _=first;
        if status.starts_with(['R','C']){tokens.next().filter(|s|valid_path(s)).ok_or_else(||invalid("Unreadable rename path."))?;}
        count+=1;
    }
    if count==0{return Err(invalid("Missing raw file status."));}
    Ok(count)
}
#[tauri::command]
pub async fn git_diff_commit_files(repo_path:String,hash:String,path:String,kind:HistoryKind)->AppResult<DiffCommitFiles>{
    within(async {
    if !valid_path(&path){return Err(invalid("Invalid exact file scope."));}
    let root=exact_root(&repo_path).await?;checked_commit(&root,&hash).await?;
    require_first_parent(&root,&hash).await?;
    let raw=utf8(native_read(&root,NativeDiffRead::CommitFiles{revision:&hash,path:&path},MAX_OUTPUT).await?)?;
    let count=raw_record_count(&raw)?;
    let files=super::diff::parse_raw_numstat_z(&raw);
    if files.len()!=count||files.iter().any(|f|!valid_path(&f.path)){return Err(invalid("Incomplete changed-files metadata."));}
    let mut partial=files.len()>500;
    let entries=files.into_iter().filter(|file|{let matched=in_scope(&file.path,&path,kind);partial|=!matched;matched}).take(500).collect();
    Ok(DiffCommitFiles{repo_path,hash,path,kind,entries,partial})
    }).await
}

/// Exact new-side paths reported by name-status, with an optional old side.
/// Reject duplicate or malformed records rather than guessing a rename.
fn selected_change(text:&str,path:&str)->AppResult<Option<String>>{
    let mut tokens=text.split_terminator('\0');let mut found=None;
    while let Some(status)=tokens.next(){
        if status.is_empty()||!status.bytes().next().is_some_and(|b|b.is_ascii_uppercase())||!status.bytes().skip(1).all(|b|b.is_ascii_digit()){return Err(invalid("Unreadable commit file status."));}
        let first=tokens.next().filter(|s|valid_path(s)).ok_or_else(||invalid("Unreadable commit file path."))?;
        let (new,old)=if status.starts_with(['R','C']){
            let new=tokens.next().filter(|s|valid_path(s)).ok_or_else(||invalid("Unreadable commit rename."))?;
            (new,Some(first.to_owned()))
        }else{(first,None)};
        if new==path{
            if found.is_some(){return Err(invalid("Ambiguous commit file identity."));}
            found=Some(old);
        }
    }
    found.ok_or_else(||invalid("Exact changed file is not part of this commit."))
}

#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct DiffHistoryPatch {repo_path:String,hash:String,path:String,diff:FileDiff}
#[tauri::command]
pub async fn git_diff_history_file_diff(repo_path:String,hash:String,path:String,ignore_whitespace:Option<bool>)->AppResult<DiffHistoryPatch>{
    within(async {
    if !valid_path(&path){return Err(invalid("Invalid exact file path."));}
    let root=exact_root(&repo_path).await?;checked_commit(&root,&hash).await?;
    require_first_parent(&root,&hash).await?;
    let status=utf8(native_read(&root,NativeDiffRead::NameStatus(&hash),MAX_OUTPUT).await?)?;
    let old_path=selected_change(&status,&path)?;
    let text=utf8(native_read(&root,NativeDiffRead::Patch{revision:&hash,path:&path,old_path:old_path.as_deref(),ignore_whitespace:ignore_whitespace.unwrap_or(false)},MAX_OUTPUT).await?)?;
    // A rename-pair query should describe one exact file; reject any unexpected
    // additional section rather than letting an unrelated diff slip through.
    if text.lines().filter(|line|line.starts_with("diff --git ")).count()>1{return Err(invalid("Ambiguous diff across renamed file paths."));}
    let is_binary=text.lines().any(|l|l.starts_with("Binary files ")&&l.ends_with(" differ"));
    let diff=FileDiff{file_path:path.clone(),is_binary,is_truncated:false,text,undecodable:false,old_path};
    Ok(DiffHistoryPatch{repo_path,hash,path,diff})
    }).await
}

#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub struct DiffPathHistory {repo_path:String,path:String,revision:String,kind:HistoryKind,entries:Vec<FileLogEntry>,has_more:bool,partial:bool}

#[tauri::command]
pub async fn git_diff_path_history(repo_path:String,path:String,revision:String,kind:HistoryKind,limit:u32,skip:u32)->AppResult<DiffPathHistory>{
    within(async {
    if !valid_path(&path)||limit==0||limit>MAX_HISTORY_PAGE||skip>MAX_HISTORY_SKIP{return Err(invalid("Invalid or excessive history page."));}
    let root=exact_root(&repo_path).await?;
    checked_commit(&root,&revision).await?;
    let take=if kind==HistoryKind::File{skip+limit+1}else{limit+1};
    let raw=utf8(native_read(&root,NativeDiffRead::History{revision:&revision,path:&path,kind,take,skip},MAX_OUTPUT).await?)?;
    let (mut entries,unverified)=if kind==HistoryKind::File {
        let (mut parsed,incomplete)=parse_pinned_file_log(&raw,&path);
        parsed.drain(..parsed.len().min(skip as usize));(parsed,incomplete)
    } else {
        let parsed=parse_commit_log(&raw);
        if parsed.len()!=raw.lines().filter(|line|!line.is_empty()).count(){return Err(invalid("Unreadable folder history."));}
        (parsed.into_iter().map(|commit|FileLogEntry{commit,path:path.clone()}).collect(),false)
    };
    if entries.iter().any(|e|!exact_oid(&e.commit.hash)||!valid_path(&e.path)){return Err(invalid("Exact path history is unavailable."));}
    let extra=entries.len()>limit as usize;
    entries.truncate(limit as usize);
    let has_more=extra && skip+limit<=MAX_HISTORY_SKIP;
    let partial=unverified||extra&&!has_more||is_shallow(&root).await?;
    Ok(DiffPathHistory{repo_path,path,revision,kind,entries,has_more,partial})
    }).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bulk_ranges_preserve_exact_lines_and_zero_hash_is_not_author() {
        let (map,ranges)=expected_ranges(vec![ExpectedLine{line_no:3,expected_content:"new".into()},ExpectedLine{line_no:1,expected_content:"old".into()}]).unwrap();
        assert_eq!(ranges,vec![(1,1),(3,3)]);
        assert!(exact_expected("old\nmid\nnew\n",&map));
        assert!(!exact_expected("old\nmid\nother\n",&map));
        let full="a".repeat(40);let zero="0".repeat(40);
        let raw=format!("{full} 5 1 1\nauthor Alice\nauthor-time 123\nsummary First\n\told\n{zero} 3 3 1\nauthor External file\nauthor-time 456\nsummary External\n\tnew\n");
        let rows=parse_blame(&raw,&map,BlameSource::Index).unwrap();
        assert_eq!(rows[0].hash.as_deref(),Some(full.as_str()));assert_eq!(rows[0].original_line,Some(5));
        assert_eq!(rows[1].status,"uncommitted");assert!(rows[1].author.is_none()&&rows[1].time.is_none()&&rows[1].hash.is_none()&&rows[1].original_line.is_none());
        assert!(parse_blame(&raw,&map,BlameSource::Commit).is_err());
        assert!(parse_blame(&raw.replace("\tnew","\twrong"),&map,BlameSource::Index).is_err());
    }
    #[test]
    fn immutable_options_have_fixed_literal_paths_and_reject_unbounded_requests() {
        let sha="b".repeat(40);
        assert!(NativeDiffRead::ResolveCommit("HEAD").command().is_err());
        for p in ["../x","/x","C:/x","a\\b","a/../x",".",""]{assert!(!valid_path(p));}
        let (args,input)=NativeDiffRead::History{revision:&sha,path:"src/[literal]",kind:HistoryKind::File,take:51,skip:0}.command().unwrap();
        assert!(input.is_none());assert_eq!(args.last().map(String::as_str),Some(":(literal)src/[literal]"));assert!(args.contains(&sha));
        assert!(NativeDiffRead::History{revision:&sha,path:"src",kind:HistoryKind::Folder,take:900,skip:0}.command().is_err());
    }
    #[tokio::test]
    async fn exact_native_blame_history_details_files_and_patch_use_one_synthetic_checkout(){
        use super::super::runner::{run_git,TEST_GIT_HANG_GUARD};
        let tmp=tempfile::tempdir().unwrap();
        let repo=tmp.path().to_string_lossy().into_owned();
        for args in [&["init","-q"][..],&["config","user.name","Synthetic"][..],&["config","user.email","synthetic@example.test"][..]]{
            run_git(Some(&repo),args,TEST_GIT_HANG_GUARD).await.unwrap();
        }
        std::fs::create_dir(tmp.path().join("src")).unwrap();
        let old="src/[old].ts";let new="src/[new].ts";
        std::fs::write(tmp.path().join(old),"one\ntwo\nthree\nfour\nfive\n").unwrap();
        run_git(Some(&repo),&["add","--",old],TEST_GIT_HANG_GUARD).await.unwrap();
        run_git(Some(&repo),&["commit","-qm","first"],TEST_GIT_HANG_GUARD).await.unwrap();
        let first=run_git(Some(&repo),&["rev-parse","HEAD"],TEST_GIT_HANG_GUARD).await.unwrap().stdout_lossy().trim().to_owned();
        run_git(Some(&repo),&["mv","--",old,new],TEST_GIT_HANG_GUARD).await.unwrap();
        std::fs::write(tmp.path().join(new),"one\ntwo\nthree\nfour\nfive\nsix\n").unwrap();
        run_git(Some(&repo),&["add","--",new],TEST_GIT_HANG_GUARD).await.unwrap();
        run_git(Some(&repo),&["commit","-qm","rename"],TEST_GIT_HANG_GUARD).await.unwrap();
        let last=run_git(Some(&repo),&["rev-parse","HEAD"],TEST_GIT_HANG_GUARD).await.unwrap().stdout_lossy().trim().to_owned();
        let expected=||vec![ExpectedLine{line_no:1,expected_content:"one".into()},ExpectedLine{line_no:6,expected_content:"six".into()}];
        let receipt=git_diff_blame(repo.clone(),new.into(),last.clone(),BlameSource::Commit,expected(),None).await.unwrap();
        assert_eq!(receipt.lines[0].hash.as_deref(),Some(first.as_str()));
        assert_eq!(receipt.lines[1].hash.as_deref(),Some(last.as_str()));
        assert!(git_diff_blame(repo.clone(),new.into(),first.clone(),BlameSource::Commit,expected(),None).await.is_err());
        let detail=git_diff_commit_details(repo.clone(),last.clone()).await.unwrap();
        assert_eq!(detail.parents,vec![first.clone()]);assert_eq!(detail.detail.hash,last);
        let page=git_diff_path_history(repo.clone(),new.into(),last.clone(),HistoryKind::File,1,0).await.unwrap();
        assert!(page.has_more);assert_eq!(page.entries[0].path,new);
        let next=git_diff_path_history(repo.clone(),new.into(),last.clone(),HistoryKind::File,1,1).await.unwrap();
        assert_eq!(next.entries[0].path,old);assert_eq!(next.entries[0].commit.hash,first);
        let folder=git_diff_path_history(repo.clone(),"src".into(),last.clone(),HistoryKind::Folder,50,0).await.unwrap();
        assert_eq!(folder.entries.len(),2);
        let files=git_diff_commit_files(repo.clone(),last.clone(),"src".into(),HistoryKind::Folder).await.unwrap();
        assert_eq!(files.entries.len(),1);assert_eq!(files.entries[0].path,new);
        let patch=git_diff_history_file_diff(repo.clone(),last.clone(),new.into(),None).await.unwrap();
        assert_eq!(patch.diff.old_path.as_deref(),Some(old));assert!(patch.diff.text.contains("+six"));
        assert!(git_diff_history_file_diff(repo.clone(),last.clone(),"other".into(),None).await.is_err());
        // New path not present at the base: exact current snapshot can label
        // it uncommitted even on older Git builds without explicit --contents.
        let added="src/added.ts";std::fs::write(tmp.path().join(added),"fresh\n").unwrap();
        let new_lines=||vec![ExpectedLine{line_no:1,expected_content:"fresh".into()}];
        let uncommitted=git_diff_blame(repo.clone(),added.into(),last.clone(),BlameSource::Worktree,new_lines(),Some(digest("fresh\n"))).await.unwrap();
        assert_eq!(uncommitted.lines[0].status,"uncommitted");assert!(uncommitted.lines[0].author.is_none()&&uncommitted.lines[0].hash.is_none());
        assert!(git_diff_blame(repo.clone(),added.into(),last.clone(),BlameSource::Worktree,new_lines(),Some(digest("wrong"))).await.is_err());
        std::fs::write(tmp.path().join(".gitattributes"),"src/added.ts filter=unsafe\n").unwrap();
        assert!(git_diff_blame(repo.clone(),added.into(),last.clone(),BlameSource::Worktree,new_lines(),Some(digest("fresh\n"))).await.is_err());
        assert!(git_diff_commit_details(tmp.path().join("src").to_string_lossy().into_owned(),last).await.is_err());
    }

    #[test]
    fn raw_commit_parent_identity_cannot_be_faked_by_message_text(){
        let parent="a".repeat(40);let fake="b".repeat(40);
        let raw=format!("tree {}\nparent {parent}\nauthor Fixture <x@y> 0 +0000\ncommitter Fixture <x@y> 0 +0000\n\nparent {fake}\n","c".repeat(40));
        assert_eq!(raw_parents(raw.as_bytes()).unwrap(),vec![parent]);
        assert!(raw_parents(b"parent HEAD\n\nmessage").is_err());
    }

}
