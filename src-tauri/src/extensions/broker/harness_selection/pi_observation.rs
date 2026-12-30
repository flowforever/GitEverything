//! Metadata-only native observation of a candidate in a reserved Harness row.
//! It is not a PackageIdentity, verified provider installation, closure or grant.
use super::*;

#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub(super) enum ObservationProvider{Pi,OpenCode}
impl ObservationProvider{
    pub(super) fn picker_title(self)->&'static str{match self{Self::Pi=>"Select candidate Pi executable",Self::OpenCode=>"Select candidate OpenCode executable"}}
    fn name(self)->&'static str{match self{Self::Pi=>"Pi",Self::OpenCode=>"OpenCode"}}
}
// Private typed provider slots; providers are chosen by native command, not IPC input.
#[derive(Default)]
pub(super) struct ProviderSlots<T>{pi:T,opencode:T}
impl<T> ProviderSlots<T>{
    pub(super) fn get(&self,p:ObservationProvider)->&T{match p{ObservationProvider::Pi=>&self.pi,ObservationProvider::OpenCode=>&self.opencode}}
    pub(super) fn get_mut(&mut self,p:ObservationProvider)->&mut T{match p{ObservationProvider::Pi=>&mut self.pi,ObservationProvider::OpenCode=>&mut self.opencode}}
}
#[derive(Clone,Copy,PartialEq,Eq)]
pub(super) struct ObservedIdentity{id:Uuid,sha:[u8;32],stamp:Stamp}
impl ObservedIdentity{
    pub(super) fn valid(&self)->bool{!self.id.is_nil()&&self.sha!=[0;32]&&self.stamp.bytes>0}
}
pub(super) struct ObservedExecutable{
    identity:ObservedIdentity,parent:ExactDirectory,name:std::ffi::OsString,
    file:File,retired:bool,
}
impl ObservedExecutable{
    // Only the native picker seam calls this. No caller-supplied renderer path
    // or claim about Pi, interpreter dependencies, or provider account.
    pub(super) fn capture(path:&Path)->Result<Self>{
        if !path.is_absolute()||path.as_os_str().len()>4096||
            path.components().any(|p|matches!(p,Component::ParentDir|Component::CurDir)){
            return Err(Error::InvalidSelection)
        }
        let name=path.file_name().ok_or(Error::InvalidSelection)?.to_owned();
        let parent=ExactDirectory::capture(path.parent().ok_or(Error::InvalidSelection)?)
            .map_err(|_|Error::InvalidSelection)?;
        let mut file=open_selected(&parent,&name)?;
        let stamp=stamp(&file)?;let sha=hash_exact(&mut file,stamp)?;
        let mut value=Self{identity:ObservedIdentity{id:Uuid::new_v4(),sha,stamp},parent,name,file,retired:false};
        if !value.identity.valid(){return Err(Error::InvalidSelection)}
        value.recheck()?;Ok(value)
    }
    pub(super) fn identity(&self)->ObservedIdentity{self.identity}
    pub(super) fn recheck(&mut self)->Result<()>{
        if self.retired{return Err(Error::Closed)}
        let result=self.verify_held();
        if result.is_err(){self.retired=true;}
        result
    }
    fn verify_held(&mut self)->Result<()>{
        self.parent.verify().map_err(|_|Error::IdentityChanged)?;
        let mut current=open_selected(&self.parent,&self.name)?;
        if stamp(&current)?!=self.identity.stamp{return Err(Error::IdentityChanged)}
        if hash_exact(&mut current,self.identity.stamp)?!=self.identity.sha||
            hash_exact(&mut self.file,self.identity.stamp)?!=self.identity.sha{
            return Err(Error::ContentChanged)
        }
        if stamp(&open_selected(&self.parent,&self.name)?)?!=self.identity.stamp{return Err(Error::IdentityChanged)}
        self.parent.verify().map_err(|_|Error::IdentityChanged)
    }
    // Display only in the native second confirmation; never returned as a
    // renderer status or logged. Refuse control/bidi/ambiguous path spelling.
    pub(super) fn native_confirmation(&self,provider:ObservationProvider)->Result<String>{
        let path=self.parent.path().join(&self.name);
        let path=path.to_str().filter(|s|!s.is_empty()&&s.len()<=1024&&s.chars().all(|c|
            !c.is_control()&&!matches!(c,'\u{061c}'|'\u{200e}'|'\u{200f}'|'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')))
            .ok_or(Error::InvalidSelection)?;
        let hash=self.identity.sha.iter().map(|b|format!("{b:02x}")).collect::<String>();
        let name=provider.name();
        let (title,dependencies)=match provider{ObservationProvider::Pi=>("Pi Agent","Node dependencies"),ObservationProvider::OpenCode=>("OpenCode","runtime dependencies")};
        Ok(format!("Observe this candidate for {title} preview?\n\nSelected file: {path}\nBytes: {}\nSHA-256: {hash}\n\nThis reads local executable metadata only. It does not verify that this file is {name}, its interpreter or {dependencies}, or a provider account. No process will be launched, no connection or data access granted, and no permission persists.",self.identity.stamp.bytes))
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    fn fixture()->(tempfile::TempDir,PathBuf){
        let tmp=tempfile::tempdir().unwrap();let root=fs::canonicalize(tmp.path()).unwrap();
        let path=root.join("pi-candidate");super::super::tests::write_fixture(&path,b"opaque synthetic picker bytes");
        (tmp,path)
    }
    #[test]
    fn pi_observation_exact_held_bytes_no_package_or_provider_identity(){
        let (_tmp,path)=fixture();let mut observed=ObservedExecutable::capture(&path).unwrap();
        assert!(observed.identity().valid());assert!(observed.recheck().is_ok());
        let text=observed.native_confirmation(ObservationProvider::Pi).unwrap();assert!(text.contains("does not verify that this file is Pi"));
        assert!(text.contains("No process will be launched"));
        let open=observed.native_confirmation(ObservationProvider::OpenCode).unwrap();assert!(open.contains("does not verify that this file is OpenCode")&&!open.contains("file is Pi"));
        assert_eq!(ObservationProvider::OpenCode.picker_title(),"Select candidate OpenCode executable");
        assert_eq!(external_adapter_readiness(Provider::OpenCode),ExternalReadiness::NativeSelectionUnavailable);
        assert_eq!(external_adapter_readiness(Provider::Pi),ExternalReadiness::NativeSelectionUnavailable);
    }
    #[test]
    fn opencode_observation_provider_slots_never_alias(){
        let mut slots=ProviderSlots::<Option<ObservedIdentity>>::default();
        let (_tmp,path)=fixture();let pi=ObservedExecutable::capture(&path).unwrap().identity();let open=ObservedExecutable::capture(&path).unwrap().identity();
        assert!(pi!=open);*slots.get_mut(ObservationProvider::Pi)=Some(pi);assert!(slots.get(ObservationProvider::OpenCode).is_none());
        *slots.get_mut(ObservationProvider::OpenCode)=Some(open);assert!(slots.get(ObservationProvider::Pi)==&Some(pi));
        *slots.get_mut(ObservationProvider::OpenCode)=None;assert!(slots.get(ObservationProvider::Pi)==&Some(pi));
    }
    #[test]
    fn pi_observation_same_bytes_replacement_and_tamper_retire_permanently(){
        let (_tmp,path)=fixture();let moved=path.with_file_name("moved");let bytes=fs::read(&path).unwrap();
        let mut observed=ObservedExecutable::capture(&path).unwrap();
        fs::rename(&path,&moved).unwrap();super::super::tests::write_fixture(&path,&bytes);
        assert!(observed.recheck().is_err());fs::remove_file(&path).unwrap();fs::rename(&moved,&path).unwrap();
        assert_eq!(observed.recheck(),Err(Error::Closed));
        let mut next=ObservedExecutable::capture(&path).unwrap();
        super::super::tests::write_fixture(&path,b"changed synthetic bytes");
        assert!(next.recheck().is_err());super::super::tests::write_fixture(&path,&bytes);
        assert_eq!(next.recheck(),Err(Error::Closed));
    }
    #[test]
    fn pi_observation_denies_relative_hardlink_and_redirected_path(){
        assert!(ObservedExecutable::capture(Path::new("pi")).is_err());
        let (_tmp,path)=fixture();fs::hard_link(&path,path.with_file_name("alias")).unwrap();
        assert!(ObservedExecutable::capture(&path).is_err());
        #[cfg(unix)]{
            let (_tmp,path)=fixture();let other=path.with_file_name("linked");
            std::os::unix::fs::symlink(&path,&other).unwrap();
            assert!(ObservedExecutable::capture(&other).is_err());
        }
    }
}
