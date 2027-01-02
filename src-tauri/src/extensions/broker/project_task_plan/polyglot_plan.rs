//! Closed direct native toolchain profiles. No shell wrapper, PATH discovery,
//! per-project executable, arbitrary argument, code editor or automatic task.
use super::*;
mod jvm;
use manifest::ProjectProvider;
use std::{collections::BTreeMap,sync::Arc};
#[derive(Clone,Copy,Debug,Eq,PartialEq)]
pub(in crate::extensions::broker) enum Profile { Cargo, Go, Python, Maven, Gradle }
impl Profile {
    pub(in crate::extensions::broker) fn from_provider(p:ProjectProvider)->Option<Self>{match p{ProjectProvider::Cargo=>Some(Self::Cargo),ProjectProvider::Go=>Some(Self::Go),ProjectProvider::Python=>Some(Self::Python),ProjectProvider::Maven=>Some(Self::Maven),ProjectProvider::Gradle=>Some(Self::Gradle),_=>None}}
    pub(in crate::extensions::broker) fn label(self)->&'static str{match self{Self::Cargo=>"Cargo",Self::Go=>"Go",Self::Python=>"Python",Self::Maven=>"Maven",Self::Gradle=>"Gradle"}}
    pub(in crate::extensions::broker) fn is_jvm(self)->bool{matches!(self,Self::Maven|Self::Gradle)}
    fn name(self,name:&str)->bool{
        #[cfg(windows)] {let n=name.to_ascii_lowercase();match self{Self::Cargo=>n=="cargo.exe",Self::Go=>n=="go.exe",Self::Python=>matches!(n.as_str(),"python.exe"|"python3.exe"),Self::Maven|Self::Gradle=>false}}
        #[cfg(not(windows))] {match self{Self::Cargo=>name=="cargo",Self::Go=>name=="go",Self::Python=>name=="python"||name=="python3"||name.strip_prefix("python3.").is_some_and(|v|!v.is_empty()&&v.len()<=2&&v.bytes().all(|b|b.is_ascii_digit())),Self::Maven|Self::Gradle=>false}}
    }
    fn manifest(self)->&'static str{match self{Self::Cargo=>"Cargo.toml",Self::Go=>"go.mod",Self::Python=>"pyproject.toml",Self::Maven=>"pom.xml",Self::Gradle=>""}}
}
#[derive(Clone,Debug,Eq,PartialEq)]
pub(in crate::extensions::broker) enum Task { CargoCheck,CargoBuild,CargoTest,GoBuild,GoTest,PythonUnittest,MavenValidate,MavenCompile,MavenTest,MavenPackage,MavenVerify,GradleDiscover,GradleTask(String) }
impl Task{
    pub(in crate::extensions::broker) fn parse(profile:Profile,kind:&str,name:&str)->Option<Self>{Some(match(profile,kind,name){
        (Profile::Cargo,"cargo-command","check")=>Self::CargoCheck,(Profile::Cargo,"cargo-command","build")=>Self::CargoBuild,(Profile::Cargo,"cargo-command","test")=>Self::CargoTest,
        (Profile::Go,"go-command","build")=>Self::GoBuild,(Profile::Go,"go-command","test")=>Self::GoTest,
        (Profile::Python,"python-command","unittest")=>Self::PythonUnittest,
        (Profile::Maven,"maven-phase","validate")=>Self::MavenValidate,(Profile::Maven,"maven-phase","compile")=>Self::MavenCompile,(Profile::Maven,"maven-phase","test")=>Self::MavenTest,(Profile::Maven,"maven-phase","package")=>Self::MavenPackage,(Profile::Maven,"maven-phase","verify")=>Self::MavenVerify,
        (Profile::Gradle,"gradle-discovery","tasks")=>Self::GradleDiscover,(Profile::Gradle,"gradle-task",name) if valid_gradle_path(name)=>Self::GradleTask(name.to_owned()),_=>return None})}
    fn profile(&self)->Profile{match self{Self::CargoCheck|Self::CargoBuild|Self::CargoTest=>Profile::Cargo,Self::GoBuild|Self::GoTest=>Profile::Go,Self::PythonUnittest=>Profile::Python,Self::MavenValidate|Self::MavenCompile|Self::MavenTest|Self::MavenPackage|Self::MavenVerify=>Profile::Maven,Self::GradleDiscover|Self::GradleTask(_)=>Profile::Gradle}}
    pub(in crate::extensions::broker) fn label(&self)->String{match self{Self::CargoCheck=>"cargo check".into(),Self::CargoBuild=>"cargo build".into(),Self::CargoTest=>"cargo test".into(),Self::GoBuild=>"go build ./...".into(),Self::GoTest=>"go test ./...".into(),Self::PythonUnittest=>"python -I -m unittest discover -s .".into(),Self::GradleDiscover=>"gradle tasks --all (explicit discovery)".into(),Self::GradleTask(name)=>format!("gradle {name}"),_=>format!("maven {}",self.maven_phase().unwrap_or("unavailable"))}}
    fn maven_phase(&self)->Option<&'static str>{Some(match self{Self::MavenValidate=>"validate",Self::MavenCompile=>"compile",Self::MavenTest=>"test",Self::MavenPackage=>"package",Self::MavenVerify=>"verify",_=>return None})}
    fn gradle_args(&self)->Option<Vec<OsString>>{Some(match self{Self::GradleDiscover=>vec!["tasks".into(),"--all".into()],Self::GradleTask(name)=>vec![name.as_str().into()],_=>return None})}
    pub(in crate::extensions::broker) fn is_discovery(&self)->bool{matches!(self,Self::GradleDiscover)}
    pub(in crate::extensions::broker) fn gradle_task_name(&self)->Option<&str>{if let Self::GradleTask(name)=self{Some(name)}else{None}}
    fn args(&self)->Vec<OsString>{let strings:&[&str]=match self{Self::CargoCheck=>&["check","--manifest-path","Cargo.toml"],Self::CargoBuild=>&["build","--manifest-path","Cargo.toml"],Self::CargoTest=>&["test","--manifest-path","Cargo.toml"],Self::GoBuild=>&["build","./..."],Self::GoTest=>&["test","./..."],Self::PythonUnittest=>&["-I","-m","unittest","discover","-s","."],_=>&[]};strings.iter().map(|s|OsString::from(*s)).collect()}
}
pub(in crate::extensions::broker) struct DirectTool{profile:Profile,exe:VerifiedToolFile,companions:Vec<VerifiedToolFile>,runtime_root:Option<ExactDirectory>,jvm:Option<jvm::JvmTool>}
fn checked_tool(path:&Path,deadline:Instant,live:&mut impl FnMut()->bool)->Result<VerifiedToolFile>{
    let name=path.file_name().and_then(|v|v.to_str()).ok_or(PlanError::ToolUnverified)?;
    let parent=ExactDirectory::capture(path.parent().ok_or(PlanError::ToolUnverified)?).map_err(|_|PlanError::ToolUnverified)?;
    let (hash,_)=tool_file_check(&parent,name,true,deadline,live)?;
    let tool=VerifiedToolFile::capture(&parent.path().join(name),&hash,true,deadline,live)?;
    installation::native_binary(&tool)?;Ok(tool)
}
impl DirectTool{
    pub(in crate::extensions::broker) fn inspect(profile:Profile,project:&ExactDirectory,path:&Path,live:&mut impl FnMut()->bool)->std::result::Result<Self,&'static str>{Self::capture(profile,project,path,live).map_err(|_|"unsupported or changed installed executable")}
    fn capture(profile:Profile,project:&ExactDirectory,path:&Path,live:&mut impl FnMut()->bool)->Result<Self>{
        if profile.is_jvm(){return Err(PlanError::ToolUnverified);}
        let name=path.file_name().and_then(|v|v.to_str()).ok_or(PlanError::ToolUnverified)?;
        if !profile.name(name){return Err(PlanError::ToolUnverified);}
        let deadline=Instant::now()+TOOL_BUDGET;
        let exe=checked_tool(path,deadline,live)?;
        if within(project.path(),&exe.path){return Err(PlanError::ToolUnverified);}
        let mut companions=Vec::new();let mut runtime_root=None;
        match profile{
            Profile::Cargo=>{
                let bin=exe.path.parent().ok_or(PlanError::ToolUnverified)?;
                let suffix=if cfg!(windows){".exe"}else{""};
                for name in ["rustc","rustdoc"]{
                    let tool=checked_tool(&bin.join(format!("{name}{suffix}")),deadline,live)?;
                    if tool.digest==exe.digest||companions.iter().any(|t:&VerifiedToolFile|t.digest==tool.digest){return Err(PlanError::ToolUnverified);}
                    companions.push(tool);
                }
            }
            Profile::Go=>{
                let bin=exe.path.parent().ok_or(PlanError::ToolUnverified)?;
                if bin.file_name().and_then(|v|v.to_str())!=Some("bin"){return Err(PlanError::ToolUnverified);}
                let root=ExactDirectory::capture(bin.parent().ok_or(PlanError::ToolUnverified)?).map_err(|_|PlanError::ToolUnverified)?;
                if within(project.path(),root.path())||within(root.path(),project.path()){return Err(PlanError::ToolUnverified);}
                for name in ["src","pkg/tool"]{let held=ExactDirectory::capture(&root.path().join(name)).map_err(|_|PlanError::ToolUnverified)?;if !within(root.path(),held.path()){return Err(PlanError::ToolUnverified);}}
                runtime_root=Some(root);
            }
            Profile::Python=>{},Profile::Maven|Profile::Gradle=>return Err(PlanError::ToolUnverified)
        }
        Ok(Self{profile,exe,companions,runtime_root,jvm:None})
    }
    pub(in crate::extensions::broker) fn inspect_jvm(profile:Profile,project:&ExactDirectory,jdk:&Path,dist:&Path,live:&mut impl FnMut()->bool)->std::result::Result<Self,&'static str>{let(jvm,exe,companions)=jvm::JvmTool::capture(project,profile,jdk,dist,live).map_err(|_|"unsupported or changed installed JDK/distribution")?;Ok(Self{profile,exe,companions,runtime_root:None,jvm:Some(jvm)})}
    pub(in crate::extensions::broker) fn summary(&self)->String{format!("Trust the installed {} executable for this selected checkout?\n\n{}\n\nThe selected executable and fixed companion bytes are pinned; the installed runtime environment is user-trusted, not publisher-signature verified. No command runs now. Explicit Run can execute project code, write files and access the network with your user permissions.",self.profile.label(),self.exe.path.display())+&self.jvm.as_ref().map(|j|j.description()).unwrap_or_default()}
    pub(in crate::extensions::broker) fn label(&self)->&'static str{self.profile.label()}
    pub(in crate::extensions::broker) fn fingerprint(&self)->String{let mut value=self.exe.digest.clone();for c in &self.companions{value.push_str(&c.digest);}if let Some(j)=&self.jvm{value.push_str(&j.fingerprint());}value}
    pub(in crate::extensions::broker) fn verify(&self,live:&mut impl FnMut()->bool)->Result<()>{let deadline=Instant::now()+TOOL_BUDGET;self.exe.verify(deadline,live)?;installation::native_binary(&self.exe)?;for tool in &self.companions{let deadline=Instant::now()+TOOL_BUDGET;tool.verify(deadline,live)?;if tool.executable{installation::native_binary(tool)?;}}if let Some(j)=&self.jvm{j.verify(live)?;}if let Some(root)=&self.runtime_root{root.verify().map_err(|_|PlanError::ToolUnverified)?;}Ok(())}
    pub(super) fn exe(&self)->&Path{&self.exe.path}
    pub(super) fn env(&self,home:&Path)->Vec<(&'static str,OsString)>{match self.profile{
        Profile::Cargo=>vec![("CARGO_HOME",home.as_os_str().to_owned()),("RUSTC",self.companions[0].path.as_os_str().to_owned()),("RUSTDOC",self.companions[1].path.as_os_str().to_owned())],
        Profile::Go=>vec![("GOTOOLCHAIN","local".into()),("GOENV","off".into()),("GOWORK","off".into()),("GOROOT",self.runtime_root.as_ref().expect("verified Go root").path().as_os_str().to_owned()),("GOPATH",home.join("go").into_os_string()),("GOCACHE",home.join("gocache").into_os_string()),("GOMODCACHE",home.join("gomodcache").into_os_string())],
        Profile::Python=>vec![("PYTHONNOUSERSITE","1".into())],
        Profile::Maven|Profile::Gradle=>self.jvm.as_ref().expect("verified JVM").env(home),
    }}
}
pub(in crate::extensions::broker) type ObservedFiles=BTreeMap<String,String>;
pub(in crate::extensions::broker) fn observed(snapshot:&manifest::ScopedManifestSnapshot)->Option<ObservedFiles>{snapshot.snapshot.complete.then(||snapshot.snapshot.files.iter().map(|f|(f.path.clone(),f.digest.clone())).collect())}
fn source_valid(profile:Profile,text:&str)->bool{
    if text.len()>64*1024{return false;}
    match profile{
        Profile::Cargo|Profile::Python=>{
            let Ok(value)=text.parse::<toml::Value>()else{return false};
            match profile{Profile::Cargo=>value.get("package").and_then(|v|v.get("name")).and_then(toml::Value::as_str).is_some_and(valid_script)||value.get("workspace").and_then(toml::Value::as_table).is_some(),
            _=>value.get("project").and_then(toml::Value::as_table).is_some()||value.get("tool").and_then(|v|v.get("poetry")).and_then(toml::Value::as_table).is_some()||value.get("build-system").and_then(toml::Value::as_table).is_some()}
        }
        Profile::Maven=>valid_pom(text),
        Profile::Gradle=>false,
        Profile::Go=>{let modules:Vec<_>=text.lines().map(str::trim).filter(|v|*v=="module"||v.starts_with("module ")||v.starts_with("module\t")).collect();
            if modules.len()!=1{return false;}
            let mut parts=modules[0].split_whitespace();let _=parts.next();let Some(v)=parts.next()else{return false};
            if parts.next().is_some_and(|part|!part.starts_with("//")){return false;}
            !v.starts_with('/')&&v.split('/').all(|p|!p.is_empty()&&p!="."&&p!=".."&&p.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'.'|b'_'|b'~'|b'-')))}
    }
}
fn absent(path:&Path)->bool{matches!(std::fs::symlink_metadata(path),Err(e) if e.kind()==std::io::ErrorKind::NotFound)}
fn valid_pom(text:&str)->bool{
    use quick_xml::events::Event;
    let mut reader=quick_xml::Reader::from_str(text);reader.config_mut().trim_text(true);
    let mut depth=0usize;let mut nodes=0usize;let mut root=false;let mut closed=false;let mut field:Option<&str>=None;let mut model=None;let mut artifact=None;
    loop{nodes+=1;if nodes>10000||depth>40{return false;}
        match reader.read_event(){
            Ok(Event::Start(e))=>{let q=e.name();let raw=q.as_ref();if depth==0{if root||raw!=b"project"{return false;}root=true;for attr in e.attributes(){let Ok(attr)=attr else{return false};if attr.key.as_ref()==b"xmlns"&&attr.value.as_ref()!=b"http://maven.apache.org/POM/4.0.0"{return false;}}}else if depth==1{field=match raw{b"modelVersion"=>Some("model"),b"artifactId"=>Some("artifact"),_=>None};}else if field.is_some(){return false;}depth+=1;}
            Ok(Event::End(_))=>{if depth==0{return false;}depth-=1;if depth==1{field=None;}if depth==0{closed=true;}}
            Ok(Event::Text(e))=>{let raw: &[u8]=e.as_ref();if depth==2{if let Some(f)=field{let Ok(v)=std::str::from_utf8(raw)else{return false};let target=if f=="model"{&mut model}else{&mut artifact};if target.replace(v.to_owned()).is_some(){return false;}}}else if depth==0&&!raw.iter().all(u8::is_ascii_whitespace){return false;}}
            Ok(Event::Empty(e))=>{if depth==0||field.is_some()||e.name().as_ref()==b"modelVersion"||e.name().as_ref()==b"artifactId"{return false;}}
            Ok(Event::Decl(_)) if !root=>{},Ok(Event::Comment(_))=>{},Ok(Event::Eof)=>break,
            _=>return false,
        }
    }
    root&&closed&&depth==0&&model.as_deref()==Some("4.0.0")&&artifact.as_deref().is_some_and(|v|valid_script(v)&&!v.contains("${"))
}
fn valid_gradle_path(name:&str)->bool{name.len()<=192&&name.starts_with(':')&&name[1..].split(':').all(|p|!p.is_empty()&&p!="."&&p!=".."&&!p.starts_with('-')&&p.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'|b'.')))}
/// Treat successful plain Gradle task report as conservative candidate names,
/// not code or options. Native checks source/tool receipt again before Run.
pub(in crate::extensions::broker) fn gradle_candidates(output:&str)->Vec<String>{
    let mut result=BTreeSet::new();let mut heading=false;let mut in_group=false;
    for line in output.lines(){let line=line.trim();if line.is_empty(){in_group=false;heading=false;continue;}
        if (line.ends_with(" tasks")||line=="Other tasks")&&!line.contains(" - ")&&!line.contains(':'){heading=true;in_group=false;continue;}
        if heading&&line.len()>=3&&line.bytes().all(|b|b==b'-'){heading=false;in_group=true;continue;}
        if !in_group{continue;}
        let name=line.split_once(" - ").map(|(a,_)|a).unwrap_or(line);let exact=if name.starts_with(':'){name.to_owned()}else{format!(":{name}")};
        if valid_gradle_path(&exact){result.insert(exact);if result.len()>256{return Vec::new();}}
    }result.into_iter().collect()
}
fn hash_gradle(root:&ExactDirectory,files:&ObservedFiles,live:&mut impl FnMut()->bool)->Result<ObservedFiles>{
    let mut out=ObservedFiles::new();let mut total=0u64;let deadline=Instant::now()+Duration::from_secs(4);
    for path in files.keys(){if !live()||Instant::now()>=deadline||path.split('/').any(|p|!safe_component(p)){return Err(PlanError::Stale);}
        let full=root.path().join(path);let parent=ExactDirectory::capture(full.parent().ok_or(PlanError::InvalidSource)?).map_err(|_|PlanError::Stale)?;
        if parent.path()!=full.parent().ok_or(PlanError::InvalidSource)?||!within(root.path(),parent.path()){return Err(PlanError::Stale);}
        let name=full.file_name().and_then(|n|n.to_str()).ok_or(PlanError::InvalidSource)?;let file=manifest::open_regular(&parent,name).map_err(|_|PlanError::Stale)?;let stamp=manifest::stamp(&file,true).map_err(|_|PlanError::Stale)?;
        if stamp.length>MAX_MANIFEST as u64{return Err(PlanError::InvalidSource);}total=total.checked_add(stamp.length).filter(|v|*v<=2*1024*1024).ok_or(PlanError::InvalidSource)?;
        let hash=tool_hash(&file,deadline,live)?;if manifest::stamp(&file,true).map_err(|_|PlanError::Stale)?!=stamp||manifest::stamp(&manifest::open_regular(&parent,name).map_err(|_|PlanError::Stale)?,true).map_err(|_|PlanError::Stale)?!=stamp{return Err(PlanError::Stale);}parent.verify().map_err(|_|PlanError::Stale)?;out.insert(path.clone(),hash);
    }Ok(out)
}
fn cwd(root:&ExactDirectory,profile:Profile,path:&str)->Result<ExactDirectory>{
    if path.len()>1024||path.split('/').any(|p|!safe_component(p)){return Err(PlanError::InvalidSource);}
    let(rel,name)=path.rsplit_once('/').unwrap_or(("",path));if profile==Profile::Gradle{if !matches!(name,"settings.gradle"|"settings.gradle.kts"|"build.gradle"|"build.gradle.kts"){return Err(PlanError::InvalidSource);}}else if name!=profile.manifest(){return Err(PlanError::InvalidSource);}
    let dir=ExactDirectory::capture(&root.path().join(rel)).map_err(|_|PlanError::Stale)?;
    if !within(root.path(),dir.path())||dir.path()!=root.path().join(rel){return Err(PlanError::InvalidSource);}
    if profile==Profile::Cargo{
        // Toolchain redirects/config in any ancestor are not part of approved
        // static manifest observation. Reject rather than silently execute them.
        for ancestor in dir.path().ancestors(){
            for name in [".cargo/config",".cargo/config.toml","rust-toolchain","rust-toolchain.toml"]{
                match std::fs::symlink_metadata(ancestor.join(name)){Err(e) if e.kind()==std::io::ErrorKind::NotFound=>(),_=>return Err(PlanError::UnsupportedConfig)}
            }
            if !within(root.path(),ancestor){match std::fs::symlink_metadata(ancestor.join("Cargo.toml")){Err(e) if e.kind()==std::io::ErrorKind::NotFound=>(),_=>return Err(PlanError::UnsupportedConfig)}}
        }
    }
    if profile==Profile::Maven||profile==Profile::Gradle{for ancestor in dir.path().ancestors(){
        if profile==Profile::Maven{for name in [".mvn/jvm.config",".mvn/maven.config",".mvn/extensions.xml"]{if !absent(&ancestor.join(name)){return Err(PlanError::UnsupportedConfig);}}}
        if !within(root.path(),ancestor){for name in if profile==Profile::Maven{&["pom.xml"][..]}else{&["settings.gradle","settings.gradle.kts"][..]}{if !absent(&ancestor.join(name)){return Err(PlanError::UnsupportedConfig);}}}
    }}
    root.verify().map_err(|_|PlanError::Stale)?;Ok(dir)
}
pub(in crate::extensions::broker) struct DirectReady{root:ExactDirectory,pub(super) cwd:ExactDirectory,provider:ProjectProvider,identity:SnapshotIdentity,files:ObservedFiles,path:String,digest:String,task:Task,gradle_hashes:ObservedFiles,pub(super) tool:Arc<DirectTool>}
impl DirectReady{
    pub(in crate::extensions::broker) fn source_fingerprint(&self)->String{sha(&serde_json::to_vec(&(&self.files,&self.gradle_hashes)).expect("fixed manifest digest map"))}
    pub(super) fn args(&self,home:&Path)->Result<Vec<OsString>>{if let Some(j)=&self.tool.jvm{j.args(&self.task,self.cwd.path(),home)}else{Ok(self.task.args())}}

    pub(in crate::extensions::broker) fn prepare(root:&ExactDirectory,provider:ProjectProvider,identity:SnapshotIdentity,files:ObservedFiles,path:String,digest:String,task:Task,tool:Arc<DirectTool>,live:&mut impl FnMut()->bool)->Result<Self>{
        if task.profile()!=tool.profile||Profile::from_provider(provider)!=Some(task.profile())||files.get(&path)!=Some(&digest){return Err(PlanError::InvalidSource);}
        let dir=cwd(root,task.profile(),&path)?;let held=ExactDirectory::capture(root.path()).map_err(|_|PlanError::Stale)?;
        root.verify().map_err(|_|PlanError::Stale)?;let gradle_hashes=if task.profile()==Profile::Gradle{hash_gradle(&held,&files,live)?}else{ObservedFiles::new()};let result=Self{root:held,cwd:dir,provider,identity,files,path,digest,task,tool,gradle_hashes};result.verify(live)?;Ok(result)
    }
    pub(super) fn verify(&self,live:&mut impl FnMut()->bool)->Result<()>{
        self.root.verify().map_err(|_|PlanError::Stale)?;
        if cwd(&self.root,self.task.profile(),&self.path)?.path()!=self.cwd.path(){return Err(PlanError::Stale);}
        let snapshot=manifest::collect_scoped(self.provider,&self.root,self.identity.clone(),&mut *live).map_err(|_|PlanError::Stale)?;
        if observed(&snapshot).as_ref()!=Some(&self.files){return Err(PlanError::Stale);}
        let file=snapshot.snapshot.files.iter().find(|f|f.path==self.path&&f.digest==self.digest).ok_or(PlanError::InvalidSource)?;
        if self.task.profile()==Profile::Gradle{if file.text.is_some()||hash_gradle(&self.root,&self.files,live)?!=self.gradle_hashes{return Err(PlanError::Stale);}}else if !file.text.as_deref().is_some_and(|text|source_valid(self.task.profile(),text)){return Err(PlanError::InvalidSource);}
        self.tool.verify(live)?;
        if !live()||cwd(&self.root,self.task.profile(),&self.path)?.path()!=self.cwd.path(){return Err(PlanError::Stale);}
        self.cwd.verify().map_err(|_|PlanError::Stale)
    }
}
#[cfg(test)]mod tests{use super::*;
 #[test]fn closed_selector_profiles_no_shell_or_arbitrary_args(){assert!(Task::parse(Profile::Cargo,"cargo-command","build; rm").is_none());assert!(Task::parse(Profile::Go,"cargo-command","build").is_none());assert_eq!(Task::CargoTest.args(),vec![OsString::from("test"),OsString::from("--manifest-path"),OsString::from("Cargo.toml")]);assert_eq!(Task::GoTest.args(),vec![OsString::from("test"),OsString::from("./...")]);assert_eq!(Task::PythonUnittest.args().len(),6);}
 #[test]fn jvm_selectors_and_discovery_never_accept_options_or_guessed_task(){
  assert!(Task::parse(Profile::Maven,"maven-phase","verify").is_some());assert!(Task::parse(Profile::Maven,"maven-phase","exec:exec").is_none());
  assert!(Task::parse(Profile::Gradle,"gradle-task",":app:build").is_some());assert!(Task::parse(Profile::Gradle,"gradle-task","--init-script").is_none());assert!(Task::parse(Profile::Gradle,"gradle-task",":app:--bad").is_none());
  let report="Build tasks\n-----------\napp:build - Build module\n:clean\n--init-script /tmp/a\n\nRules\n-----\nother\n";
  assert_eq!(gradle_candidates(report),vec![":app:build".to_owned(),":clean".to_owned()]);
  assert!(valid_pom("<project><modelVersion>4.0.0</modelVersion><artifactId>demo</artifactId></project>"));assert!(!valid_pom("<!DOCTYPE project><project><modelVersion>4.0.0</modelVersion><artifactId>demo</artifactId></project>"));assert!(!valid_pom("<project><modelVersion>4.0.0</modelVersion><artifactId>demo</artifactId><artifactId>other</artifactId></project>"));
 }
 #[test]fn exact_profile_source_validation(){assert!(source_valid(Profile::Cargo,"[package]\nname='demo'"));assert!(!source_valid(Profile::Cargo,"[package]\nname='a'\nname='b'"));assert!(source_valid(Profile::Python,"[project]\nname='demo'"));assert!(!source_valid(Profile::Python,"not a project"));assert!(source_valid(Profile::Go,"module example.com/demo\n\ngo 1.25"));assert!(!source_valid(Profile::Go,"module x\nmodule y"));}
}
