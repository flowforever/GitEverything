//! User-trusted installed bytes, not a vendor signature verifier. No PATH,
//! process, Corepack, install, package script or version command is executed.
use super::*;
use std::{collections::BTreeMap, sync::Arc};

const MAX_DISTRIBUTION_FILES:usize=16_384;
const MAX_DISTRIBUTION_DIRS:usize=4_096;
const MAX_DISTRIBUTION_BYTES:u64=512*1024*1024;
const DISTRIBUTION_BUDGET:Duration=Duration::from_secs(30);

#[derive(Debug,PartialEq,Eq)]
pub(super) struct Distribution{
    pub(super) files:BTreeMap<String,(String,manifest::Stamp)>,
    dirs:BTreeMap<String,manifest::Stamp>,
    bytes:u64,
}
impl Distribution{
    pub(super) fn read(root:&ExactDirectory,live:&mut impl FnMut()->bool)->Result<Self>{
        let deadline=Instant::now()+DISTRIBUTION_BUDGET;
        let mut out=Self{files:BTreeMap::new(),dirs:BTreeMap::new(),bytes:0};
        Self::walk(root,root,"",0,deadline,&mut out,live)?;
        root.verify().map_err(|_|PlanError::ToolUnverified)?;
        Ok(out)
    }
    fn walk(root:&ExactDirectory,dir:&ExactDirectory,rel:&str,depth:usize,deadline:Instant,
        out:&mut Self,live:&mut impl FnMut()->bool)->Result<()>{
        if depth>32||out.dirs.len()>=MAX_DISTRIBUTION_DIRS||!live()||Instant::now()>=deadline{
            return Err(PlanError::ToolUnverified);
        }
        dir.verify().map_err(|_|PlanError::ToolUnverified)?;
        let stamp=manifest::stamp(dir.held_file(),false).map_err(|_|PlanError::ToolUnverified)?;
        let root_stamp=manifest::stamp(root.held_file(),false).map_err(|_|PlanError::ToolUnverified)?;
        if stamp.identity.0!=root_stamp.identity.0{return Err(PlanError::ToolUnverified);}
        out.dirs.insert(rel.into(),stamp.clone());
        let mut check=||if live()&&Instant::now()<deadline{Ok(())}else{Err(manifest::CollectError::Cancelled)};
        let (names,complete)=manifest::names(dir,MAX_DISTRIBUTION_FILES+MAX_DISTRIBUTION_DIRS,&mut check)
            .map_err(|_|PlanError::ToolUnverified)?;
        if !complete{return Err(PlanError::ToolUnverified);}
        for name in names{
            if !safe_component(&name)||!live()||Instant::now()>=deadline{return Err(PlanError::ToolUnverified);}
            // No checkout, package cache redirects, or bin symlinks as tool roots.
            if name==".git"{return Err(PlanError::ToolUnverified);}
            let path=dir.path().join(&name);let child=joined(rel,&name);
            let meta=std::fs::symlink_metadata(&path).map_err(|_|PlanError::ToolUnverified)?;
            if meta.file_type().is_symlink(){return Err(PlanError::ToolUnverified);}
            if meta.is_dir(){
                let sub=ExactDirectory::capture(&path).map_err(|_|PlanError::ToolUnverified)?;
                if sub.path()!=path||!within(root.path(),sub.path()){return Err(PlanError::ToolUnverified);}
                Self::walk(root,&sub,&child,depth+1,deadline,out,live)?;
            }else if meta.is_file(){
                if out.files.len()>=MAX_DISTRIBUTION_FILES{return Err(PlanError::ToolUnverified);}
                if out.bytes.checked_add(meta.len()).map_or(true,|b|b>MAX_DISTRIBUTION_BYTES){return Err(PlanError::ToolUnverified);}
                let item=tool_file_check(dir,&name,false,deadline,live)?;
                if item.1.identity.0!=root_stamp.identity.0||item.1.length!=meta.len(){return Err(PlanError::ToolUnverified);}
                out.bytes=out.bytes.checked_add(item.1.length).filter(|b|*b<=MAX_DISTRIBUTION_BYTES)
                    .ok_or(PlanError::ToolUnverified)?;
                out.files.insert(child,item);
            }else{return Err(PlanError::ToolUnverified);}
        }
        if manifest::stamp(dir.held_file(),false).map_err(|_|PlanError::ToolUnverified)?!=stamp{return Err(PlanError::ToolUnverified);}
        dir.verify().map_err(|_|PlanError::ToolUnverified)?;
        Ok(())
    }
}
fn package_metadata(root:&ExactDirectory,tree:&Distribution)->Result<(Manager,String,&'static str)>{
    let mut f=manifest::open_regular(root,"package.json").map_err(|_|PlanError::ToolUnverified)?;
    let mut text=Vec::new();f.by_ref().take(MAX_MANIFEST as u64+1).read_to_end(&mut text).map_err(|_|PlanError::ToolUnverified)?;
    if text.len()>MAX_MANIFEST||tree.files.get("package.json").map(|p|p.0.as_str())!=Some(sha(&text).as_str()){
        return Err(PlanError::ToolUnverified);
    }
    let Unique(metadata)=serde_json::from_slice::<Unique>(&text).map_err(|_|PlanError::ToolUnverified)?;
    let name=metadata.get("name").and_then(Value::as_str).ok_or(PlanError::ToolUnverified)?;
    let ver=metadata.get("version").and_then(Value::as_str).ok_or(PlanError::ToolUnverified)?;
    let (manager,bin_key,entry)=match (name,version(ver)?){
        ("npm",10|11)=>(Manager::Npm,"npm","bin/npm-cli.js"),
        ("pnpm",10)=>(Manager::Pnpm,"pnpm","bin/pnpm.cjs"),
        ("yarn",1)=>(Manager::Yarn,"yarn","bin/yarn.js"),
        ("@yarnpkg/cli-dist",4)=>(Manager::Yarn,"yarn","bin/yarn.js"),
        _=>return Err(PlanError::ToolUnverified),
    };
    let declared=metadata.get("bin").and_then(|v|v.as_str().or_else(||v.get(bin_key).and_then(Value::as_str)))
        .ok_or(PlanError::ToolUnverified)?;
    if declared.strip_prefix("./").unwrap_or(declared)!=entry||!tree.files.contains_key(entry){
        return Err(PlanError::ToolUnverified);
    }
    Ok((manager,ver.into(),entry))
}
pub(super) fn native_binary(node:&VerifiedToolFile)->Result<()>{
    let mut file=manifest::open_regular(&node.parent,&node.name).map_err(|_|PlanError::ToolUnverified)?;
    let mut header=[0u8;4];file.read_exact(&mut header).map_err(|_|PlanError::ToolUnverified)?;
    #[cfg(target_os="linux")] let allowed=header==*b"\x7fELF";
    #[cfg(target_os="macos")] let allowed=matches!(u32::from_be_bytes(header),0xfeedface|0xfeedfacf|0xcefaedfe|0xcffaedfe|0xcafebabe|0xbebafeca|0xcafebabf|0xbfbafeca);
    #[cfg(windows)] let allowed={
        use std::io::{Seek,SeekFrom};
        // DOS e_lfanew -> exact PE signature and executable (not DLL) COFF
        // header. Still user-selected trust, not Authenticode/Node version.
        if &header[..2]!=b"MZ"{return Err(PlanError::ToolUnverified);}
        file.seek(SeekFrom::Start(0x3c)).map_err(|_|PlanError::ToolUnverified)?;
        let mut offset=[0u8;4];file.read_exact(&mut offset).map_err(|_|PlanError::ToolUnverified)?;
        let offset=u64::from(u32::from_le_bytes(offset));
        if !(64..=1024*1024).contains(&offset){return Err(PlanError::ToolUnverified);}
        file.seek(SeekFrom::Start(offset)).map_err(|_|PlanError::ToolUnverified)?;
        let mut pe=[0u8;24];file.read_exact(&mut pe).map_err(|_|PlanError::ToolUnverified)?;
        let machine=u16::from_le_bytes([pe[4],pe[5]]);
        let characteristics=u16::from_le_bytes([pe[22],pe[23]]);
        &pe[..4]==b"PE\0\0"&&matches!(machine,0x014c|0x8664|0xaa64)&&characteristics&2!=0&&characteristics&0x2000==0
    };
    #[cfg(not(any(target_os="linux",target_os="macos",windows)))] let allowed=false;
    if !allowed{return Err(PlanError::ToolUnverified);}
    Ok(())
}

pub(in crate::extensions::broker) struct InstalledProof{
    root:ExactDirectory,tree:Distribution,node:VerifiedToolFile,
    entry:VerifiedToolFile,manager:Manager,version:String,
}
impl InstalledProof{
    /// Called solely for paths selected in native file/folder pickers. This is
    /// a candidate until the user approves the exact native summary and live
    /// registered project. It cannot by itself launch anything.
    pub(in crate::extensions::broker) fn inspect(project:&ExactDirectory,node_path:&Path,distribution_path:&Path,
        live:&mut impl FnMut()->bool)->std::result::Result<Self,&'static str>{
        Self::capture(project,node_path,distribution_path,live).map_err(|_|"unsupported or changed installed Node toolchain")
    }
    fn capture(project:&ExactDirectory,node_path:&Path,distribution_path:&Path,
        live:&mut impl FnMut()->bool)->Result<Self>{
        let root=ExactDirectory::capture(distribution_path).map_err(|_|PlanError::ToolUnverified)?;
        // Both containment directions: don't select an entire home, workspace
        // parent or project-contained package manager directory.
        if within(project.path(),root.path())||within(root.path(),project.path()){return Err(PlanError::ToolUnverified);}
        let name=node_path.file_name().and_then(|n|n.to_str()).ok_or(PlanError::ToolUnverified)?;
        #[cfg(windows)] if !name.eq_ignore_ascii_case("node.exe"){return Err(PlanError::ToolUnverified);}
        #[cfg(not(windows))] if name!="node"{return Err(PlanError::ToolUnverified);}
        let parent=ExactDirectory::capture(node_path.parent().ok_or(PlanError::ToolUnverified)?).map_err(|_|PlanError::ToolUnverified)?;
        if within(project.path(),&parent.path().join(name)){return Err(PlanError::ToolUnverified);}
        let deadline=Instant::now()+TOOL_BUDGET;
        let (digest,_)=tool_file_check(&parent,name,true,deadline,live)?;
        let node=VerifiedToolFile::capture(&parent.path().join(name),&digest,true,deadline,live)?;
        native_binary(&node)?;
        let tree=Distribution::read(&root,live)?;
        let (manager,version,entry)=package_metadata(&root,&tree)?;
        let digest=&tree.files.get(entry).ok_or(PlanError::ToolUnverified)?.0;
        let entry=VerifiedToolFile::capture(&root.path().join(entry),digest,false,Instant::now()+TOOL_BUDGET,live)?;
        if !within(root.path(),&entry.path){return Err(PlanError::ToolUnverified);}
        Ok(Self{root,tree,node,entry,manager,version})
    }
    pub(in crate::extensions::broker) fn summary(&self)->String{
        format!("Trust this installed toolchain for this registered checkout during this GitEverything session?\n\nNode executable: {}\nManager: {} {} (installed package metadata)\nDistribution: {}\nManager entry: {}\nVerified files: {}\n\nOnly trust software you installed from a trusted source. File identity and hashes are checked; publisher signatures and Node version are not independently verified. This does not run anything. Future Run actions execute the selected project script with your normal user privileges.",
            self.node.path.display(),self.manager.label(),self.version,self.root.path().display(),self.entry.path.display(),self.tree.files.len())
    }
    pub(in crate::extensions::broker) fn supports_run(&self)->bool{super::supervisor::available()}
    pub(in crate::extensions::broker) fn manager_label(&self)->&'static str{self.manager.label()}
    pub(in crate::extensions::broker) fn label(&self)->String{format!("{} {}",self.manager.label(),self.version)}
    pub(super) fn verify(&self,live:&mut impl FnMut()->bool)->Result<()>{
        let deadline=Instant::now()+TOOL_BUDGET;
        self.node.verify(deadline,live)?;native_binary(&self.node)?;
        self.entry.verify(deadline,live)?;
        if Distribution::read(&self.root,live)?!=self.tree{return Err(PlanError::ToolUnverified);}
        Ok(())
    }
    pub(in crate::extensions::broker) fn recheck(&self,live:&mut impl FnMut()->bool)->std::result::Result<(),&'static str>{
        self.verify(live).map_err(|_|"trusted installed toolchain changed")
    }
    pub(in crate::extensions::broker) fn record(self:Arc<Self>)->TrustedInstallation{
        TrustedInstallation{manager:self.manager,version:self.version.clone(),node_path:self.node.path.clone(),
            node_sha:self.node.digest.clone(),entry_path:self.entry.path.clone(),entry_sha:self.entry.digest.clone(),proof:Some(self)}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture(name:&str,version:&str,key:&str,entry:&str)->(tempfile::TempDir,tempfile::TempDir,ExactDirectory,PathBuf,PathBuf){
        let project=tempfile::tempdir().unwrap();let tools=tempfile::tempdir().unwrap();
        let root=ExactDirectory::capture(&std::fs::canonicalize(project.path()).unwrap()).unwrap();
        let base=std::fs::canonicalize(tools.path()).unwrap();
        #[cfg(windows)] let node=base.join("node.exe");
        #[cfg(not(windows))] let node=base.join("node");
        // Synthetic executable-format headers only; never execute.
        #[cfg(windows)] let bytes={
            let mut fixture=[0u8;88];fixture[..2].copy_from_slice(b"MZ");
            fixture[0x3c..0x40].copy_from_slice(&64u32.to_le_bytes());
            fixture[64..68].copy_from_slice(b"PE\0\0");
            fixture[68..70].copy_from_slice(&0x8664u16.to_le_bytes());
            fixture[86..88].copy_from_slice(&2u16.to_le_bytes());fixture
        };
        #[cfg(target_os="linux")] let bytes=b"\x7fELFsynthetic";
        #[cfg(target_os="macos")] let bytes=b"\xcf\xfa\xed\xfesynthetic";
        std::fs::write(&node,bytes).unwrap();
        #[cfg(unix)]{
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&node,std::fs::Permissions::from_mode(0o700)).unwrap();
        }
        let dist=base.join("manager");std::fs::create_dir_all(dist.join("bin")).unwrap();
        let meta=serde_json::json!({"name":name,"version":version,"bin":{(key):entry}});
        std::fs::write(dist.join("package.json"),meta.to_string()).unwrap();
        std::fs::write(dist.join(entry),b"synthetic never executed").unwrap();
        std::fs::write(dist.join("dependency.js"),b"original").unwrap();
        (project,tools,root,node,dist)
    }
    #[test]
    fn exact_profiles_and_distribution_recheck(){
        for (name,version,key,entry) in [("npm","11.0.0","npm","bin/npm-cli.js"),
            ("pnpm","10.0.0","pnpm","bin/pnpm.cjs"),("yarn","1.22.0","yarn","bin/yarn.js"),
            ("@yarnpkg/cli-dist","4.0.0","yarn","bin/yarn.js")]{
            let (_project,_tools,root,node,dist)=fixture(name,version,key,entry);
            let proof=Arc::new(InstalledProof::capture(&root,&node,&dist,&mut ||true).unwrap());
            proof.recheck(&mut ||true).unwrap();
            let record=proof.clone().record();
            assert!(record.proof.is_some());
            std::fs::write(dist.join("dependency.js"),b"changed").unwrap();
            assert!(proof.recheck(&mut ||true).is_err());
        }
    }
    #[test]
    fn denies_proxy_wrong_metadata_bad_entry_and_project_owned(){
        let (_project,_tools,root,node,dist)=fixture("corepack","1.0.0","npm","bin/npm-cli.js");
        assert!(InstalledProof::capture(&root,&node,&dist,&mut ||true).is_err());
        let (_project,_tools,root,node,dist)=fixture("npm","11.0.0","npm","bin/pnpm.cjs");
        assert!(InstalledProof::capture(&root,&node,&dist,&mut ||true).is_err());
        let (_project,_tools,root,node,dist)=fixture("npm","11.0.0","npm","bin/npm-cli.js");
        std::fs::write(&node,b"#!/bin/sh\nnode shim").unwrap();
        assert!(InstalledProof::capture(&root,&node,&dist,&mut ||true).is_err());
        assert!(InstalledProof::capture(&root,&node,root.path(),&mut ||true).is_err());
    }
    #[test]
    fn rejects_added_file_duplicate_metadata_and_cancel(){
        let (_project,_tools,root,node,dist)=fixture("npm","11.0.0","npm","bin/npm-cli.js");
        let proof=InstalledProof::capture(&root,&node,&dist,&mut ||true).unwrap();
        std::fs::write(dist.join("new.js"),b"added").unwrap();
        assert!(proof.recheck(&mut ||true).is_err());
        std::fs::write(dist.join("package.json"),r#"{"name":"npm","version":"11.0.0","version":"11.1.0","bin":{"npm":"bin/npm-cli.js"}}"#).unwrap();
        assert!(InstalledProof::capture(&root,&node,&dist,&mut ||true).is_err());
        assert!(InstalledProof::capture(&root,&node,&dist,&mut ||false).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn denies_symlink_and_hardlink_inside_distribution(){
        let (_project,_tools,root,node,dist)=fixture("npm","11.0.0","npm","bin/npm-cli.js");
        std::os::unix::fs::symlink(&node,dist.join("alias")).unwrap();
        assert!(InstalledProof::capture(&root,&node,&dist,&mut ||true).is_err());
        std::fs::remove_file(dist.join("alias")).unwrap();
        std::fs::hard_link(&node,dist.join("alias")).unwrap();
        assert!(InstalledProof::capture(&root,&node,&dist,&mut ||true).is_err());
    }
}
