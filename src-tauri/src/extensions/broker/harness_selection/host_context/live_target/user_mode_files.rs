//! Native one-file chooser for User-mode immutable Host reads. No guest path,
//! arbitrary SHA, working-tree bytes or MR context may enter the selection.
use super::*;
use crate::extensions::broker::worker_activation::user_mode_host::manifest::UserModeHostPermission;

pub(in crate::extensions::broker) struct SelectedFiles{
    relative:String,selection:Uuid,binding:VerifiedContext,owner:Uuid,window:WindowGeneration,
    checkout:PathBuf,common:PathBuf,
}
impl SelectedFiles{
    pub(in crate::extensions::broker) fn relative(&self)->&str{&self.relative}
    pub(in crate::extensions::broker) fn selector(&self)->Uuid{self.selection}
    pub(in crate::extensions::broker) fn binding(&self)->&VerifiedContext{&self.binding}
    pub(in crate::extensions::broker) fn checkout(&self)->&Path{&self.checkout}
    pub(in crate::extensions::broker) fn common(&self)->&Path{&self.common}
    pub(in crate::extensions::broker) fn matches(&self,target:&WorkerTargetLease)->bool{
        let current=target.context();
        self.owner==target.host.owner&&self.window==target.window&&self.binding.repository()==current.repository()&&
            self.binding.worktree()==current.worktree()&&self.binding.head()==current.head()&&
            self.binding.generation()==current.generation()&&self.checkout==target.observation.target.checkout.path()&&
            self.common==target.observation.target.common.path()&&target.confirm_current_head_generation().is_ok()
    }
}
fn visible(s:&str)->bool{!s.is_empty()&&s.len()<=1024&&!s.chars().any(|c|c.is_control()||matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'|'\u{feff}'|'\u{061c}'|'\u{200e}'|'\u{200f}'))}
fn relative_path(root:&Path,selected:&Path)->Result<String>{
    let rel=selected.strip_prefix(root).map_err(|_|"choose a file in the prepared checkout")?;
    let parts=rel.components().map(|c|match c{
        std::path::Component::Normal(name)=>name.to_str().filter(|s|visible(s)&&!s.eq_ignore_ascii_case(".git")&&!s.contains(['\\',':']))
            .ok_or("invalid immutable Git file selection"),
        _=>Err("invalid immutable Git file selection"),
    }).collect::<Result<Vec<_>>>()?;
    if parts.is_empty()||parts.len()>16{return Err("invalid immutable Git file selection")}
    let path=parts.join("/");if !visible(&path){return Err("invalid immutable Git file selection")}
    Ok(path)
}
fn first_parent(commit:&[u8],head:&str)->Result<String>{
    // Raw body from verify_object, never a guess or arbitrary caller SHA.
    let mut parents=commit.split(|b|*b==b'\n').take_while(|line|!line.is_empty()).filter_map(|line|line.strip_prefix(b"parent "));
    let raw=parents.next().ok_or("initial commit has no immutable first-parent comparison")?;
    let parent=std::str::from_utf8(raw).map_err(|_|"invalid immutable comparison")?;
    if parent.len()!=head.len()||parent==head||!parent.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f'))||
        !parent.bytes().any(|b|b!=b'0'){return Err("invalid immutable comparison")}
    Ok(parent.into())
}
impl WorkerTargetLease{
    /// Must run as part of the native user-mode permission flow, before
    /// invocation. Picker output never grants anything on its own.
    pub(in crate::extensions::broker) async fn pick_user_mode_file(&self,window:&WebviewWindow,
        diff:bool,deadline:Instant,hold:impl Send+'static)->Result<Option<SelectedFiles>>{
        let end=self.deadline().min(deadline);
        let recheck=||tokio::time::timeout_at(tokio::time::Instant::from_std(end),self.recheck_user_mode(window));
        recheck().await.map_err(|_|"user-mode file selection expired")??;
        if Instant::now()>=end{return Err("user-mode file selection expired")}
        let (tx,rx)=tokio::sync::oneshot::channel();
        let picker=window.dialog().file().set_title("Select immutable Git file for this extension");
        #[cfg(any(windows,target_os="macos"))]
        let picker=picker.set_parent(window);
        picker.pick_file(move|picked|{let _hold=hold;let _=tx.send(picked);});
        let Some(file)=tokio::time::timeout_at(tokio::time::Instant::from_std(end),rx).await
            .map_err(|_|"user-mode file selection expired")?.map_err(|_|"user-mode file selection closed")? else{return Ok(None)};
        let chosen=file.into_path().map_err(|_|"user-mode file selection unavailable")?;
        recheck().await.map_err(|_|"user-mode file selection expired")??;
        let native=&self.observation.target;
        let parent=chosen.parent().ok_or("invalid immutable Git file selection")?;
        let leaf=chosen.file_name().ok_or("invalid immutable Git file selection")?;
        // Use the same native directory normalization as the held checkout,
        // including Windows canonical prefix; no file contents are opened.
        let parent=canonical_directory(parent).map_err(|_|"invalid immutable Git file selection")?;
        let relative=relative_path(native.checkout.path(),&parent.join(leaf))?;
        let base=if diff{
            let raw=tokio::time::timeout_at(tokio::time::Instant::from_std(end),
                read(&native.checkout,BrokerGitRead::Object(&native.head),MAX_COMMIT+130)).await.map_err(|_|"user-mode comparison expired")??;
            let body=verify_object(raw,&native.head,"commit",MAX_COMMIT).map_err(|_|"user-mode comparison proof invalid")?;
            first_parent(&body,&native.head)?
        }else{native.head.clone()};
        recheck().await.map_err(|_|"user-mode file selection expired")??;
        if Instant::now()>=end{return Err("user-mode file selection expired")}
        let target=self.context();
        let binding=VerifiedContext::verified(target.repository().into(),target.worktree().map(str::to_owned),None,base,target.head().into(),target.generation())
            .map_err(|_|"user-mode immutable comparison unavailable")?;
        let selection=SelectedFiles{relative,selection:Uuid::new_v4(),binding,owner:self.host.owner,window:self.window,
            checkout:native.checkout.path().to_path_buf(),common:native.common.path().to_path_buf()};
        // Exact file and comparison are independently disclosed by the
        // runtime's consent modal; no permission is minted by selection.
        Ok(Some(selection))
    }
    pub(in crate::extensions::broker) fn user_mode_selection_summary(&self,selection:&SelectedFiles,permissions:&std::collections::BTreeSet<UserModeHostPermission>)->Result<String>{
        if !selection.matches(self){return Err("user-mode file selection changed")}
        let mut message=format!("Selected immutable file: {}\nHEAD revision: {}",selection.relative,selection.binding.head());
        if permissions.contains(&UserModeHostPermission::DiffRead){message.push_str(&format!("\nFirst parent comparison: {}",selection.binding.base()));}
        Ok(message)
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test] fn native_relative_selected_files_and_first_parent_are_closed(){
        let root=Path::new(if cfg!(windows){r"C:\repo"}else{"/repo"});
        assert_eq!(relative_path(root,&root.join("src").join("file.rs")).unwrap(),"src/file.rs");
        assert!(relative_path(root,&root.join(".git").join("config")).is_err());
        assert!(relative_path(root,Path::new(if cfg!(windows){r"C:\foreign\file"}else{"/foreign/file"})).is_err());
        let head="a".repeat(40);let parent="b".repeat(40);
        assert_eq!(first_parent(format!("tree {}\nparent {}\nparent {}\n\nmessage",head,parent,"c".repeat(40)).as_bytes(),&head).unwrap(),parent);
        assert!(first_parent(b"tree x\n\nparent forged",&head).is_err());
    }
}
