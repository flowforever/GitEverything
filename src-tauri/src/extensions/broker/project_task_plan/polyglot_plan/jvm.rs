//! Installed-only Maven/Gradle bootstrap proof. No wrapper, downloader, PATH
//! lookup, shell, arbitrary Java main or project-supplied classpath.
use super::*;
use installation::Distribution;
use std::collections::BTreeMap;
fn native_path(path:&Path)->&Path{#[cfg(windows)]{dunce::simplified(path)}#[cfg(not(windows))]{path}}
const JAR_LIMIT:u64=32*1024*1024;
const PART_LIMIT:usize=256*1024;
fn u16at(bytes:&[u8],at:usize)->Result<u16>{Ok(u16::from_le_bytes(bytes.get(at..at+2).ok_or(PlanError::ToolUnverified)?.try_into().map_err(|_|PlanError::ToolUnverified)?))}
fn u32at(bytes:&[u8],at:usize)->Result<usize>{Ok(u32::from_le_bytes(bytes.get(at..at+4).ok_or(PlanError::ToolUnverified)?.try_into().map_err(|_|PlanError::ToolUnverified)?) as usize)}
fn sig(bytes:&[u8],at:usize,magic:&[u8])->bool{bytes.get(at..at.saturating_add(magic.len()))==Some(magic)}
/// Bounded ZIP central/local verification for selected bootstrap entries only.
/// No extraction, Zip64, multi-disk, encrypted entries or arbitrary paths.
fn jar_part(bytes:&[u8],wanted:&str)->Result<Vec<u8>>{
    let end=(bytes.len().saturating_sub(65557)..bytes.len().saturating_sub(21)).rev().find(|at|sig(bytes,*at,b"PK\x05\x06")&&u16at(bytes,*at+20).is_ok_and(|n|*at+22+n as usize==bytes.len())).ok_or(PlanError::ToolUnverified)?;
    if u16at(bytes,end+4)?!=0||u16at(bytes,end+6)?!=0||u16at(bytes,end+8)?!=u16at(bytes,end+10)?{return Err(PlanError::ToolUnverified);}
    let count=u16at(bytes,end+10)? as usize;let size=u32at(bytes,end+12)?;let start=u32at(bytes,end+16)?;
    if count==0||count>8192||start.checked_add(size)!=Some(end){return Err(PlanError::ToolUnverified);}
    let mut at=start;let mut result=None;
    for _ in 0..count{
        if !sig(bytes,at,b"PK\x01\x02")||at+46>end{return Err(PlanError::ToolUnverified);}
        let flags=u16at(bytes,at+8)?;let method=u16at(bytes,at+10)?;let compressed=u32at(bytes,at+20)?;let plain=u32at(bytes,at+24)?;
        let name_len=u16at(bytes,at+28)? as usize;let extra=u16at(bytes,at+30)? as usize;let comment=u16at(bytes,at+32)? as usize;let local=u32at(bytes,at+42)?;
        let next=at.checked_add(46+name_len+extra+comment).filter(|n|*n<=end).ok_or(PlanError::ToolUnverified)?;
        let name=bytes.get(at+46..at+46+name_len).ok_or(PlanError::ToolUnverified)?;
        if name==wanted.as_bytes(){
            if result.is_some()||flags&1!=0||plain>PART_LIMIT||compressed>JAR_LIMIT as usize||!sig(bytes,local,b"PK\x03\x04")||local+30>start||u16at(bytes,local+8)?!=method||u16at(bytes,local+6)?!=flags{return Err(PlanError::ToolUnverified);}
            let local_name=u16at(bytes,local+26)? as usize;let local_extra=u16at(bytes,local+28)? as usize;
            if bytes.get(local+30..local+30+local_name)!=Some(name){return Err(PlanError::ToolUnverified);}
            let data=local.checked_add(30+local_name+local_extra).ok_or(PlanError::ToolUnverified)?;
            let finish=data.checked_add(compressed).filter(|n|*n<=start).ok_or(PlanError::ToolUnverified)?;
            let raw=bytes.get(data..finish).ok_or(PlanError::ToolUnverified)?;
            let mut value=Vec::new();match method{0=>value.extend_from_slice(raw),8=>{flate2::read::DeflateDecoder::new(raw).take((PART_LIMIT+1) as u64).read_to_end(&mut value).map_err(|_|PlanError::ToolUnverified)?;},_=>return Err(PlanError::ToolUnverified)}
            if value.len()!=plain{return Err(PlanError::ToolUnverified);}result=Some(value);
        }
        at=next;
    }
    if at!=end{return Err(PlanError::ToolUnverified);}result.ok_or(PlanError::ToolUnverified)
}
fn checked_file(root:&ExactDirectory,path:&str,expected:&str,max:u64)->Result<Vec<u8>>{
    let file=root.path().join(path);let name=file.file_name().and_then(|v|v.to_str()).ok_or(PlanError::ToolUnverified)?;
    let parent=ExactDirectory::capture(file.parent().ok_or(PlanError::ToolUnverified)?).map_err(|_|PlanError::ToolUnverified)?;
    if parent.path()!=file.parent().ok_or(PlanError::ToolUnverified)?||!within(root.path(),parent.path()){return Err(PlanError::ToolUnverified);}
    let f=manifest::open_regular(&parent,name).map_err(|_|PlanError::ToolUnverified)?;let before=manifest::stamp(&f,true).map_err(|_|PlanError::ToolUnverified)?;
    let mut bytes=Vec::new();(&f).take(max+1).read_to_end(&mut bytes).map_err(|_|PlanError::ToolUnverified)?;
    if bytes.len() as u64>max||sha(&bytes)!=expected||manifest::stamp(&f,true).map_err(|_|PlanError::ToolUnverified)?!=before||manifest::stamp(&manifest::open_regular(&parent,name).map_err(|_|PlanError::ToolUnverified)?,true).map_err(|_|PlanError::ToolUnverified)?!=before{return Err(PlanError::ToolUnverified);}
    Ok(bytes)
}
fn exact_release(value:&str,major:&str,minor:&str)->bool{let parts:Vec<_>=value.split('.').collect();parts.len()==3&&parts[0]==major&&parts[1]==minor&&!parts[2].is_empty()&&parts[2].len()<=3&&parts[2].bytes().all(|b|b.is_ascii_digit())}
fn select_one(tree:&Distribution,prefix:&str,suffix:&str)->Result<String>{let found:Vec<_>=tree.files.keys().filter(|p|p.starts_with(prefix)&&p.ends_with(suffix)&&!p[prefix.len()..].contains('/')).collect();if found.len()!=1{return Err(PlanError::ToolUnverified);}Ok(found[0].to_string())}
fn manifest_fields(bytes:&[u8])->Result<BTreeMap<String,String>>{
    let text=std::str::from_utf8(bytes).map_err(|_|PlanError::ToolUnverified)?;let mut fields=BTreeMap::<String,String>::new();let mut last=String::new();
    for line in text.lines(){let line=line.trim_end_matches('\r');if line.is_empty(){break;}if let Some(tail)=line.strip_prefix(' '){fields.get_mut(&last).ok_or(PlanError::ToolUnverified)?.push_str(tail);continue;}
        let(key,value)=line.split_once(": ").ok_or(PlanError::ToolUnverified)?;let key=key.to_ascii_lowercase();if fields.insert(key.clone(),value.to_owned()).is_some(){return Err(PlanError::ToolUnverified);}last=key;
    }Ok(fields)
}
fn class_ok(bytes:&[u8],class:&str)->Result<()>{let name=format!("{}.class",class.replace('.',"/"));let part=jar_part(bytes,&name)?;if !part.starts_with(&[0xca,0xfe,0xba,0xbe]){return Err(PlanError::ToolUnverified);}Ok(())}
fn classpath_ok(fields:&BTreeMap<String,String>,tree:&Distribution)->Result<()>{
    let value=fields.get("class-path").ok_or(PlanError::ToolUnverified)?;
    if value.is_empty()||value.len()>32*1024{return Err(PlanError::ToolUnverified);}
    for token in value.split_ascii_whitespace(){if token.starts_with('/')||token.contains('%')||token.contains('?')||token.contains('#')||token.split('/').any(|p|!safe_component(p))||!tree.files.contains_key(&format!("lib/{token}")){return Err(PlanError::ToolUnverified);}}Ok(())
}
fn m2_conf_ok(bytes:&[u8])->bool{
    let Ok(text)=std::str::from_utf8(bytes)else{return false;};
    // Classworlds' official Maven distribution aligns load directives with
    // horizontal ASCII spaces. Normalize only space/tab between exact tokens;
    // neither arbitrary whitespace nor an unknown/escaping path is accepted.
    let mut lines=Vec::new();
    for line in text.lines(){
        let line=line.trim_matches([' ','\t']);
        if line.is_empty()||line.starts_with('#'){continue;}
        if line.chars().any(|c|c.is_control()&&c!='\t'){return false;}
        let normalized=line.split([' ','\t']).filter(|s|!s.is_empty()).collect::<Vec<_>>().join(" ");
        lines.push(normalized);
    }
    let allowed=["main is org.apache.maven.cli.MavenCli from plexus.core","set maven.conf default ${maven.home}/conf","[plexus.core]","load ${maven.conf}/logging","optionally ${maven.home}/lib/ext/redisson/*.jar","optionally ${maven.home}/lib/ext/hazelcast/*.jar","optionally ${maven.home}/lib/ext/*.jar","load ${maven.home}/lib/*.jar"];
    lines.iter().all(|l|allowed.contains(&l.as_str()))&&allowed.iter().all(|l|{
        let count=lines.iter().filter(|v|v.as_str()==*l).count();
        if l.starts_with("optionally"){count<=1}else{count==1}
    })
}
pub(super) struct JvmTool{root:ExactDirectory,tree:Distribution,launcher:String,agent:Option<String>,version:String,profile:Profile,jdk:ExactDirectory}
impl JvmTool{
    pub(super) fn capture(project:&ExactDirectory,profile:Profile,jdk_path:&Path,dist_path:&Path,live:&mut impl FnMut()->bool)->Result<(Self,VerifiedToolFile,Vec<VerifiedToolFile>)>{
        let jdk=ExactDirectory::capture(jdk_path).map_err(|_|PlanError::ToolUnverified)?;let root=ExactDirectory::capture(dist_path).map_err(|_|PlanError::ToolUnverified)?;
        if !jdk.path().to_str().is_some_and(|v|!v.contains(',')&&!v.chars().any(char::is_control))||!root.path().to_str().is_some_and(|v|!v.contains('=')&&!v.chars().any(char::is_control)){return Err(PlanError::ToolUnverified);}
        for other in [&jdk,&root]{if within(project.path(),other.path())||within(other.path(),project.path()){return Err(PlanError::ToolUnverified);}}
        if within(jdk.path(),root.path())||within(root.path(),jdk.path()){return Err(PlanError::ToolUnverified);}
        let suffix=if cfg!(windows){".exe"}else{""};let deadline=Instant::now()+TOOL_BUDGET;
        let exe=checked_tool(&jdk.path().join("bin").join(format!("java{suffix}")),deadline,live)?;
        let javac=checked_tool(&jdk.path().join("bin").join(format!("javac{suffix}")),deadline,live)?;
        if !within(jdk.path(),&exe.path)||!within(jdk.path(),&javac.path){return Err(PlanError::ToolUnverified);}
        let mut companions=vec![javac];
        let jvm=if cfg!(windows){"bin/server/jvm.dll"}else if cfg!(target_os="macos"){"lib/server/libjvm.dylib"}else{"lib/server/libjvm.so"};
        for rel in ["release","lib/modules",jvm]{let p=jdk.path().join(rel);let dir=ExactDirectory::capture(p.parent().ok_or(PlanError::ToolUnverified)?).map_err(|_|PlanError::ToolUnverified)?;let name=p.file_name().and_then(|n|n.to_str()).ok_or(PlanError::ToolUnverified)?;if dir.path()!=p.parent().ok_or(PlanError::ToolUnverified)?||!within(jdk.path(),dir.path()){return Err(PlanError::ToolUnverified);}let deadline=Instant::now()+TOOL_BUDGET;let (digest,_)=tool_file_check(&dir,name,false,deadline,live)?;companions.push(VerifiedToolFile::capture(&p,&digest,false,deadline,live)?);}
        let release=checked_file(&jdk,"release",&companions[1].digest,64*1024)?;let text=std::str::from_utf8(&release).map_err(|_|PlanError::ToolUnverified)?;
        let versions:Vec<_>=text.lines().filter_map(|l|l.strip_prefix("JAVA_VERSION=\"").and_then(|v|v.strip_suffix('"'))).collect();if versions.len()!=1||!matches!(versions[0].split('.').next(),Some("17"|"21")){return Err(PlanError::ToolUnverified);}
        let tree=Distribution::read(&root,live)?;
        let (launcher,agent,version)=match profile{
            Profile::Maven=>{
                let core=select_one(&tree,"lib/maven-core-",".jar")?;let version=core.strip_prefix("lib/maven-core-").and_then(|v|v.strip_suffix(".jar")).ok_or(PlanError::ToolUnverified)?.to_owned();if !exact_release(&version,"3","9"){return Err(PlanError::ToolUnverified);}
                let launcher=select_one(&tree,"boot/plexus-classworlds-",".jar")?;let bytes=checked_file(&root,&launcher,&tree.files[&launcher].0,JAR_LIMIT)?;class_ok(&bytes,"org.codehaus.plexus.classworlds.launcher.Launcher")?;
                let conf=tree.files.get("bin/m2.conf").ok_or(PlanError::ToolUnverified)?;if !m2_conf_ok(&checked_file(&root,"bin/m2.conf",&conf.0,64*1024)?){return Err(PlanError::ToolUnverified);}
                let core_bytes=checked_file(&root,&core,&tree.files[&core].0,JAR_LIMIT)?;class_ok(&core_bytes,"org.apache.maven.DefaultMaven")?;
                // Verify classworlds main target actually resides in pinned Maven embedder.
                let embedder=format!("lib/maven-embedder-{version}.jar");let embedded=tree.files.get(&embedder).ok_or(PlanError::ToolUnverified)?;class_ok(&checked_file(&root,&embedder,&embedded.0,JAR_LIMIT)?,"org.apache.maven.cli.MavenCli")?;
                (launcher,None,version)
            }
            Profile::Gradle=>{
                let launcher=select_one(&tree,"lib/gradle-gradle-cli-main-",".jar")?;let version=launcher.strip_prefix("lib/gradle-gradle-cli-main-").and_then(|v|v.strip_suffix(".jar")).ok_or(PlanError::ToolUnverified)?.to_owned();if !exact_release(&version,"8","14"){return Err(PlanError::ToolUnverified);}
                let bytes=checked_file(&root,&launcher,&tree.files[&launcher].0,JAR_LIMIT)?;class_ok(&bytes,"org.gradle.launcher.GradleMain")?;let fields=manifest_fields(&jar_part(&bytes,"META-INF/MANIFEST.MF")?)?;if fields.get("main-class").map(String::as_str)!=Some("org.gradle.launcher.GradleMain"){return Err(PlanError::ToolUnverified);}classpath_ok(&fields,&tree)?;
                let agent=format!("lib/agents/gradle-instrumentation-agent-{version}.jar");let proof=tree.files.get(&agent).ok_or(PlanError::ToolUnverified)?;let agent_bytes=checked_file(&root,&agent,&proof.0,JAR_LIMIT)?;let fields=manifest_fields(&jar_part(&agent_bytes,"META-INF/MANIFEST.MF")?)?;let main=fields.get("premain-class").filter(|v|v.starts_with("org.gradle.")&&v.split('.').all(|s|!s.is_empty()&&s.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_'))).ok_or(PlanError::ToolUnverified)?;class_ok(&agent_bytes,main)?;
                (launcher,Some(agent),version)
            }
            _=>return Err(PlanError::ToolUnverified)
        };
        Ok((Self{root,tree,launcher,agent,version,profile,jdk},exe,companions))
    }
    pub(super) fn verify(&self,live:&mut impl FnMut()->bool)->Result<()>{self.jdk.verify().map_err(|_|PlanError::ToolUnverified)?;if Distribution::read(&self.root,live)?!=self.tree{return Err(PlanError::ToolUnverified);}Ok(())}
    pub(super) fn fingerprint(&self)->String{let data:Vec<_>=self.tree.files.iter().map(|(k,v)|(k,&v.0)).collect();sha(&serde_json::to_vec(&data).expect("fixed digest map"))}
    pub(super) fn description(&self)->String{format!("\nJDK: {}\nInstalled {} {} distribution: {}\nVerified distribution files: {}",self.jdk.path().display(),self.profile.label(),self.version,self.root.path().display(),self.tree.files.len())}
    pub(super) fn env(&self,home:&Path)->Vec<(&'static str,OsString)>{let mut env=vec![("JAVA_HOME",native_path(self.jdk.path()).as_os_str().to_owned())];if self.profile==Profile::Gradle{env.push(("GRADLE_USER_HOME",home.join("gradle").into_os_string()));}env}
    pub(super) fn args(&self,task:&Task,cwd:&Path,home:&Path)->Result<Vec<OsString>>{
        fn property(prefix:&str,path:&Path)->OsString{let mut arg=OsString::from(prefix);arg.push(native_path(path).as_os_str());arg}
        let mut args=vec![property("-Duser.home=",home)];
        match self.profile{
            Profile::Maven=>{let jar=self.root.path().join(&self.launcher);let cp=std::env::join_paths([native_path(&jar)]).map_err(|_|PlanError::ToolUnverified)?;
                args.extend(["-classpath".into(),cp,property("-Dclassworlds.conf=",&self.root.path().join("bin/m2.conf")),property("-Dmaven.home=",self.root.path()),property("-Dlibrary.jansi.path=",&self.root.path().join("lib/jansi-native")),property("-Dmaven.multiModuleProjectDirectory=",cwd),"org.codehaus.plexus.classworlds.launcher.Launcher".into(),"-B".into(),"-f".into(),"pom.xml".into()]);args.push(task.maven_phase().ok_or(PlanError::InvalidSource)?.into());}
            Profile::Gradle=>{let agent=self.agent.as_ref().ok_or(PlanError::ToolUnverified)?;args.extend([property("-javaagent:",&self.root.path().join(agent)),"-Dorg.gradle.appname=gradle".into(),property("-Dorg.gradle.java.home=",self.jdk.path()),"-Dorg.gradle.java.installations.auto-download=false".into(),"-Dorg.gradle.java.installations.auto-detect=false".into(),property("-Dorg.gradle.java.installations.paths=",self.jdk.path()),"-jar".into(),native_path(&self.root.path().join(&self.launcher)).as_os_str().to_owned(),"--no-daemon".into(),"--console=plain".into(),"--no-watch-fs".into(),"--project-dir".into(),native_path(cwd).as_os_str().to_owned()]);args.extend(task.gradle_args().ok_or(PlanError::InvalidSource)?);}
            _=>return Err(PlanError::InvalidSource)
        }Ok(args)
    }
}
#[cfg(test)]mod tests{use super::*;#[test]fn version_and_configuration_profiles_are_closed(){assert!(exact_release("3.9.11","3","9"));assert!(!exact_release("4.0.0","3","9"));assert!(exact_release("8.14.3","8","14"));assert!(!exact_release("8.14.3-rc","8","14"));assert!(!m2_conf_ok(b"main is evil\nload /tmp/a.jar"));assert!(jar_part(b"not a zip","META-INF/MANIFEST.MF").is_err());}}

#[cfg(test)]
mod official_maven_configuration_tests{
    use super::*;
    // Byte-for-byte official apache-maven-3.9.11/bin/m2.conf, independently
    // observed from the pinned SHA512 distribution.
    const OFFICIAL:&str=concat!(
        "main is org.apache.maven.cli.MavenCli from plexus.core\r\n\r\n",
        "set maven.conf default ${maven.home}/conf\r\n\r\n",
        "[plexus.core]\r\n",
        "load       ${maven.conf}/logging\r\n",
        "optionally ${maven.home}/lib/ext/redisson/*.jar\r\n",
        "optionally ${maven.home}/lib/ext/hazelcast/*.jar\r\n",
        "optionally ${maven.home}/lib/ext/*.jar\r\n",
        "load       ${maven.home}/lib/*.jar\r\n\n");
    #[test]
    fn official_horizontal_alignment_keeps_closed_directives(){
        assert!(m2_conf_ok(OFFICIAL.as_bytes()));
        assert!(m2_conf_ok(OFFICIAL.replace("load       ","load\t").as_bytes()));
        for altered in [
            OFFICIAL.replace("${maven.conf}/logging","${maven.conf}/../logging"),
            OFFICIAL.replace("${maven.home}/lib/*.jar","/tmp/evil.jar"),
            OFFICIAL.replace("${maven.home}/lib/*.jar","${maven.home}/lib/*.jar extra"),
            OFFICIAL.replace("load       ","load\u{b}"),
            OFFICIAL.replace("load       ","load\u{a0}"),
            OFFICIAL.to_owned()+"\nload ${maven.home}/lib/*.jar\n",
            OFFICIAL.to_owned()+"\noptionally ${maven.home}/lib/ext/*.jar\n",
            OFFICIAL.replace("[plexus.core]","[other.core]"),
        ]{assert!(!m2_conf_ok(altered.as_bytes()));}
    }
}
