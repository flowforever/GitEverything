//! Linux-only, explicitly ignored source-native qualification. No production
//! command, configuration or authority is added. These tests use the real
//! installed-tool proof, immutable source plan and owned process supervisor.
//! Native picker/dialog/WebviewWindow user authority is NOT tested here.
use super::*;
use manifest::ProjectProvider;
use polyglot_plan::{DirectReady,DirectTool,Profile,Task};
use std::{ffi::CStr,fs,sync::Arc,thread};
use supervisor::{RunHandle,RunPhase,RunStatus};

const WAIT:Duration=Duration::from_secs(240);
const LATE_WAIT:Duration=Duration::from_secs(3);
const EPOCH:u64=7;

fn qualification_enabled(){
    assert!(matches!(std::env::var("GE_NATIVE_TASK_QUALIFICATION").as_deref(),Ok("1")),
        "explicit disposable test-only qualification is required");
    // The supplied hosted runner creates a fresh network namespace and drops
    // back to the runner account before starting this native test binary.
    assert_ne!(unsafe{libc::geteuid()},0,"never qualify a task as root");
    let mut head:*mut libc::ifaddrs=std::ptr::null_mut();
    assert_eq!(unsafe{libc::getifaddrs(&mut head)},0,"cannot prove an isolated network namespace");
    let mut node=head;let mut has_loopback=false;let mut others=false;
    while !node.is_null(){
        let item=unsafe{&*node};
        if !item.ifa_name.is_null(){
            let name=unsafe{CStr::from_ptr(item.ifa_name)}.to_bytes();
            if name==b"lo"{has_loopback=true;}else{others=true;}
        }
        node=item.ifa_next;
    }
    if !head.is_null(){unsafe{libc::freeifaddrs(head)};}
    assert!(has_loopback&&!others,"refuse real fixture launch outside a loopback-only namespace");
}
fn selected(key:&str)->PathBuf{
    let p=PathBuf::from(std::env::var_os(key).unwrap_or_else(||panic!("missing explicit installed path: {key}")));
    assert!(p.is_absolute(),"selected path must be absolute: {key}");
    assert_eq!(fs::canonicalize(&p).expect("selected installation does not exist"),p,
        "select actual canonical installation, never a shim: {key}");
    p
}
fn identity()->SnapshotIdentity{
    SnapshotIdentity{checkout_id:Uuid::new_v4().to_string(),worktree_id:Uuid::new_v4().to_string(),
        generation:Uuid::new_v4().to_string(),revision:Uuid::new_v4().to_string()}
}
struct Fixture{_dir:tempfile::TempDir,root:ExactDirectory}
impl Fixture{
    fn new()->Self{
        let dir=tempfile::Builder::new().prefix("ge-native-qualification-").tempdir_in("/tmp").unwrap();
        let root=ExactDirectory::capture(&fs::canonicalize(dir.path()).unwrap()).unwrap();
        Self{_dir:dir,root}
    }
    fn write(&self,path:&str,text:impl AsRef<[u8]>){
        let p=self.root.path().join(path);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p,text).unwrap();
    }
    fn path(&self,path:&str)->PathBuf{self.root.path().join(path)}
}
/// Every tested task spawn is an actual production supervisor call. The synthetic test
/// ledger never enters any ordinary Tauri/native owner or user data store.
struct Running{handle:Arc<RunHandle>,worker:Option<thread::JoinHandle<()>>}
impl Running{
    fn start(run:impl FnOnce(Arc<RunHandle>)+Send+'static)->Self{
        let handle=RunHandle::new();let worker_handle=handle.clone();
        Self{handle,worker:Some(thread::spawn(move||run(worker_handle)))}
    }
    fn finish(mut self)->RunStatus{
        self.worker.take().unwrap().join().expect("native supervisor panicked");
        assert!(self.handle.terminal(),"native terminal receipt missing");
        self.handle.status().unwrap()
    }
    fn wait_for(&self,mut predicate:impl FnMut(&RunStatus)->bool){
        let deadline=Instant::now()+WAIT;
        loop{
            let status=self.handle.status().unwrap();
            if predicate(&status){return;}
            assert!(!self.handle.terminal(),"task ended before the expected witness: {:?}; {}",status.phase,status.output);
            assert!(Instant::now()<deadline,"native task witness timed out");
            thread::sleep(Duration::from_millis(25));
        }
    }
}
impl Drop for Running{
    fn drop(&mut self){if let Some(worker)=self.worker.take(){self.handle.stop();let _=worker.join();}}
}
fn good(status:&RunStatus,marker:&str){
    assert_eq!(status.phase,RunPhase::Succeeded,"actual native failure: {}",status.output);
    assert_eq!(status.exit_code,Some(0));assert!(!status.truncated);
    assert!(status.output.contains(marker),"expected actual output witness: {marker}; {}",status.output);
}
fn stopped(status:&RunStatus){
    assert_eq!(status.phase,RunPhase::Stopped,"actual Stop did not own terminal result: {}",status.output);
}
fn no_late_marker(f:&Fixture){
    thread::sleep(LATE_WAIT);assert!(!f.path("late.marker").exists(),"owned task descendant escaped Stop");
}

fn manager_fixture(manager:&str,version:&str)->Fixture{
    let f=Fixture::new();
    let project=serde_json::json!({
        "name":"ge-native-qualification","version":"0.0.0","private":true,
        "packageManager":format!("{manager}@{version}"),
        "scripts":{"verify":"node fixture.cjs verify","hold":"node fixture.cjs hold"}
    });
    // Berry's legitimate install rewrites compact JSON to two spaces + LF.
    // Start with the exact observed serialization, keeping the byte-equality
    // assertion after offline setup rather than relaxing any source check.
    let bytes=if manager=="yarn"&&version.starts_with("4."){
        let mut json=serde_json::to_vec_pretty(&project).unwrap();json.push(b'\n');json
    }else{serde_json::to_vec(&project).unwrap()};
    f.write("package.json",bytes);
    f.write("fixture.cjs",r#"
const fs = require("node:fs");
console.log("GE_QUAL_STDOUT");
console.error("GE_QUAL_STDERR");
if (process.argv[2] === "hold") {
  fs.writeFileSync("running.marker","fixture");
  setTimeout(() => fs.writeFileSync("late.marker","fixture"), 2600);
  setInterval(() => {}, 1000);
}
"#);
    f
}
fn manager_selection(f:&Fixture,script:&str)->Selection{
    let identity=identity();let snapshot=manifest::collect(&f.root,identity.clone(),||true).unwrap();
    assert!(snapshot.complete);
    let file=snapshot.files.iter().find(|v|v.path=="package.json").unwrap();
    Selection{identity,builtin_epoch:EPOCH,manifest_path:file.path.clone(),manifest_digest:file.digest.clone(),script:script.into()}
}
fn manager_prepare(f:&Fixture,proof:&Arc<installation::InstalledProof>,selection:&Selection)->(Plans,Preview){
    let mut plans=Plans::default();
    // This is not a forged production grant: cfg(test) fixture invokes the
    // actual private prepare/consume seam on a freshly created synthetic root.
    // Crucially use real InstalledProof (Some), never synthetic proof None.
    let preview=plans.prepare(&f.root,&selection.identity,EPOCH,NativeClick{selection:selection.clone()},proof.clone().record(),||true)
        .expect("real installed Node manager plan rejected");
    (plans,preview)
}
fn manager_ready(f:&Fixture,proof:&Arc<installation::InstalledProof>,script:&str)->ReadyLaunch{
    let sel=manager_selection(f,script);
    let (mut plans,preview)=manager_prepare(f,proof,&sel);
    assert_eq!(preview.script,script);
    plans.trust_key(preview.id).expect("exact task consent key");
    let ready=plans.consume(&f.root,&sel.identity,EPOCH,preview.id,NativeRunGrant{id:preview.id},||true).unwrap();
    assert!(matches!(plans.consume(&f.root,&sel.identity,EPOCH,preview.id,NativeRunGrant{id:preview.id},||true),Err(PlanError::Stale)));
    ready
}
fn manager_run(ready:ReadyLaunch)->Running{Running::start(move|h|supervisor::run(ready,h,||true))}
/// Yarn Berry needs an initialized dependency-free project. This is a separate
/// explicit test-fixture setup step, never a product task or automatic install.
/// The test entry has already checked nonroot + loopback-only isolation. Use the
/// real inspected distribution, no inherited environment, no network or scripts.
fn prepare_yarn4_fixture(f:&Fixture,proof:&Arc<installation::InstalledProof>,record:&TrustedInstallation){
    let home=tempfile::Builder::new().prefix("ge-qualification-yarn4-home-").tempdir_in("/tmp").unwrap();
    let original=fs::read(f.path("package.json")).unwrap();
    proof.verify(&mut ||true).expect("installed Yarn changed before fixture setup");
    let path=std::env::join_paths([record.node_path.parent().unwrap(),Path::new("/usr/bin"),Path::new("/bin")]).unwrap();
    let output=std::process::Command::new(&record.node_path).arg(&record.entry_path)
        .args(["install","--mode=skip-build"]).current_dir(f.root.path()).env_clear()
        .env("PATH",path).env("HOME",home.path()).env("TMPDIR",home.path())
        .env("XDG_CONFIG_HOME",home.path()).env("XDG_CACHE_HOME",home.path())
        .env("LANG","C.UTF-8").env("YARN_IGNORE_PATH","1")
        .env("YARN_ENABLE_NETWORK","0").env("YARN_ENABLE_SCRIPTS","0")
        .env("YARN_ENABLE_TELEMETRY","0").env("YARN_ENABLE_IMMUTABLE_INSTALLS","0")
        .env("YARN_GLOBAL_FOLDER",home.path())
        .output().expect("launch explicit inert Yarn4 fixture initialization");
    assert!(output.status.success(),"offline dependency-free fixture setup failed: {} {}",String::from_utf8_lossy(&output.stdout),String::from_utf8_lossy(&output.stderr));
    assert_eq!(fs::read(f.path("package.json")).unwrap(),original,"setup must not change the selected script manifest");
    assert!(f.path("yarn.lock").is_file()&&f.path(".yarn/install-state.gz").is_file()&&f.path(".pnp.cjs").is_file(),"expected genuine Yarn4 initialized project state");
    proof.verify(&mut ||true).expect("installed Yarn changed after fixture setup");
    println!("GE_NATIVE_QUALIFICATION_FIXTURE_SETUP profile=yarn4 offline_dependency_free=pass no_scripts=1");
}
fn qualify_manager(manager:&str,root_key:&str,version_key:&str){
    qualification_enabled();
    let exact_version=std::env::var(version_key).expect("explicit supported installed manager version required");
    let f=manager_fixture(manager,&exact_version);
    let node=selected("GE_QUAL_NODE");let dist=selected(root_key);
    // A project-owned lookalike is never a selected native tool; it is inert
    // fixture data and is never spawned.
    f.write(".not-a-tool/node",b"not an executable");
    assert!(installation::InstalledProof::inspect(&f.root,&f.path(".not-a-tool/node"),&dist,&mut ||true).is_err());
    let proof=Arc::new(installation::InstalledProof::inspect(&f.root,&node,&dist,&mut ||true).expect("actual installed proof rejected"));
    assert_eq!(proof.manager_label(),manager);
    assert_eq!(proof.label(),format!("{manager} {exact_version}"));
    assert!(proof.supports_run());
    let record=proof.clone().record();
    if manager=="yarn"&&exact_version.starts_with("4."){prepare_yarn4_fixture(&f,&proof,&record);}
    let (node_sha,entry_sha)=(record.node_sha.clone(),record.entry_sha.clone());
    let source_sha=sha(&fs::read(f.path("package.json")).unwrap());

    // Wrong grant invalidates the one-use native pending plan.
    let sel=manager_selection(&f,"verify");
    let (mut plans,p)=manager_prepare(&f,&proof,&sel);
    assert!(matches!(plans.consume(&f.root,&sel.identity,EPOCH,p.id,NativeRunGrant{id:Uuid::new_v4()},||true),Err(PlanError::GrantRequired)));
    assert!(matches!(plans.consume(&f.root,&sel.identity,EPOCH,p.id,NativeRunGrant{id:p.id},||true),Err(PlanError::Stale)));

    // Wrong lease epoch and wrong selection digest cannot consume.
    let (mut plans,p)=manager_prepare(&f,&proof,&sel);
    assert!(matches!(plans.consume(&f.root,&sel.identity,EPOCH+1,p.id,NativeRunGrant{id:p.id},||true),Err(PlanError::Stale)));
    let mut wrong=sel.clone();wrong.manifest_digest="0".repeat(64);
    assert!(matches!(Plans::default().prepare(&f.root,&wrong.identity,EPOCH,NativeClick{selection:wrong.clone()},proof.clone().record(),||true),Err(PlanError::Stale)|Err(PlanError::InvalidSource)));

    // A different declared version cannot reuse the actual installed proof.
    let original=fs::read(f.path("package.json")).unwrap();
    let mut altered:Value=serde_json::from_slice(&original).unwrap();
    let wrong_version=if exact_version=="0.0.1"{"0.0.2"}else{"0.0.1"};
    altered["packageManager"]=format!("{manager}@{wrong_version}").into();
    f.write("package.json",serde_json::to_vec(&altered).unwrap());
    let wrong=manager_selection(&f,"verify");
    assert!(matches!(Plans::default().prepare(&f.root,&wrong.identity,EPOCH,NativeClick{selection:wrong.clone()},proof.clone().record(),||true),Err(PlanError::AmbiguousManager)));
    f.write("package.json",&original);

    // Real last-spawn source reproof must block a post-consume mutation.
    let stale=manager_ready(&f,&proof,"hold");
    let mut changed=original.clone();changed.push(b'\n');f.write("package.json",&changed);
    let rejected=manager_run(stale).finish();
    assert_eq!(rejected.phase,RunPhase::Unavailable);assert!(!f.path("running.marker").exists());
    assert!(!rejected.output.contains("GE_QUAL_STDOUT"));
    f.write("package.json",&original);

    let first=manager_run(manager_ready(&f,&proof,"verify"));
    let first_id=first.handle.id;
    let result=first.finish();good(&result,"GE_QUAL_STDOUT");good(&result,"GE_QUAL_STDERR");

    let hold=manager_run(manager_ready(&f,&proof,"hold"));
    hold.wait_for(|s|s.phase==RunPhase::Running&&s.output.contains("GE_QUAL_STDOUT")&&f.path("running.marker").exists());
    hold.handle.stop();stopped(&hold.finish());no_late_marker(&f);

    let rerun=manager_run(manager_ready(&f,&proof,"verify"));
    assert_ne!(rerun.handle.id,first_id);good(&rerun.finish(),"GE_QUAL_STDOUT");
    println!("GE_NATIVE_QUALIFICATION manager={manager} version={exact_version} node_sha256={node_sha} entry_sha256={entry_sha} manifest_sha256={source_sha} actual_plan_supervisor=pass native_ui=not_tested");
}
#[test] #[ignore="explicit installed npm10/11 proof and isolated qualification"]
fn installed_npm(){qualify_manager("npm","GE_QUAL_NPM_ROOT","GE_QUAL_NPM_VERSION")}
#[test] #[ignore="explicit installed pnpm10 proof and isolated qualification"]
fn installed_pnpm(){qualify_manager("pnpm","GE_QUAL_PNPM_ROOT","GE_QUAL_PNPM_VERSION")}
#[test] #[ignore="explicit installed Yarn1 proof and isolated qualification"]
fn installed_yarn1(){qualify_manager("yarn","GE_QUAL_YARN1_ROOT","GE_QUAL_YARN1_VERSION")}
#[test] #[ignore="explicit installed Yarn4 proof and isolated qualification"]
fn installed_yarn4(){qualify_manager("yarn","GE_QUAL_YARN4_ROOT","GE_QUAL_YARN4_VERSION")}

fn direct_fixture(profile:Profile,hold:bool)->(Fixture,&'static str,&'static str){
    let f=Fixture::new();
    match profile{
        Profile::Cargo=>{
            f.write("Cargo.toml","[package]\nname = \"ge_native_qualification\"\nversion = \"0.0.0\"\nedition = \"2021\"\n");
            let body=if hold{r#"
#[test]fn ge_native_qualification_passes(){
 std::fs::write("running.marker","fixture").unwrap();
 std::thread::sleep(std::time::Duration::from_millis(2600));
 std::fs::write("late.marker","fixture").unwrap();
}
"#}else{r#"#[test]fn ge_native_qualification_passes(){assert_eq!(2+2,4);}"#};
            f.write("src/lib.rs",body);(f,"Cargo.toml","ge_native_qualification_passes")
        }
        Profile::Go=>{
            f.write("go.mod","module example.invalid/ge-qualification\n\ngo 1.20\n");
            let body=if hold{r#"package qualification
import("os";"testing";"time")
func TestFixture(t *testing.T){if e:=os.WriteFile("running.marker",[]byte("fixture"),0600);e!=nil{t.Fatal(e)};time.Sleep(2600*time.Millisecond);if e:=os.WriteFile("late.marker",[]byte("fixture"),0600);e!=nil{t.Fatal(e)}}
"#}else{r#"package qualification
import "testing"
func TestFixture(t *testing.T){if 2+2!=4{t.Fatal("fixture")}}
"#};
            f.write("fixture_test.go",body);(f,"go.mod","example.invalid/ge-qualification")
        }
        Profile::Python=>{
            f.write("pyproject.toml","[project]\nname='ge-native-qualification'\nversion='0.0.0'\n");
            let body=if hold{r#"import pathlib, time, unittest
class Fixture(unittest.TestCase):
    def test_fixture(self):
        pathlib.Path("running.marker").write_text("fixture")
        time.sleep(2.6)
        pathlib.Path("late.marker").write_text("fixture")
"#}else{r#"import unittest
class Fixture(unittest.TestCase):
    def test_fixture(self):
        print("GE_QUAL_PYTHON")
        self.assertEqual(2+2,4)
"#};
            f.write("test_fixture.py",body);(f,"pyproject.toml","GE_QUAL_PYTHON")
        }
        Profile::Maven=>{
            // POM packaging plus validate: no external lifecycle plugin or
            // dependencies. Other Maven phases can require downloaded plugins.
            f.write("pom.xml",r#"<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion><groupId>example.invalid</groupId><artifactId>ge-native-qualification</artifactId><version>0.0.0</version><packaging>pom</packaging></project>"#);
            (f,"pom.xml","BUILD SUCCESS")
        }
        Profile::Gradle=>{
            f.write("settings.gradle","rootProject.name = 'ge-native-qualification'\n");
            f.write("build.gradle",r#"
tasks.register('geQualification') {
    group = 'verification'
    description = 'Disposable qualification fixture'
    doLast { println('GE_QUAL_GRADLE') }
}
tasks.register('geQualificationHold') {
    group = 'verification'
    description = 'Disposable Stop fixture'
    doLast {
        file('running.marker').text = 'fixture'
        Thread.sleep(2600)
        file('late.marker').text = 'fixture'
    }
}
"#);
            (f,"build.gradle","GE_QUAL_GRADLE")
        }
    }
}
fn provider(profile:Profile)->ProjectProvider{
    match profile{Profile::Cargo=>ProjectProvider::Cargo,Profile::Go=>ProjectProvider::Go,
        Profile::Python=>ProjectProvider::Python,Profile::Maven=>ProjectProvider::Maven,Profile::Gradle=>ProjectProvider::Gradle}
}
fn direct_tool(f:&Fixture,profile:Profile,key:&str)->Arc<DirectTool>{
    let path=selected(key);
    let proof=if profile.is_jvm(){DirectTool::inspect_jvm(profile,&f.root,&selected("GE_QUAL_JDK"),&path,&mut ||true)}
        else{DirectTool::inspect(profile,&f.root,&path,&mut ||true)};
    Arc::new(proof.expect("real installed direct tool proof rejected"))
}
fn direct_ready(f:&Fixture,profile:Profile,path:&str,task:Task,tool:Arc<DirectTool>)->DirectReady{
    let provider=provider(profile);let identity=identity();
    let snapshot=manifest::collect_scoped(provider,&f.root,identity.clone(),||true).unwrap();
    let files=polyglot_plan::observed(&snapshot).expect("complete native provider observation");
    let digest=files.get(path).expect("observed manifest missing").clone();
    DirectReady::prepare(&f.root,provider,identity,files,path.to_owned(),digest,task,tool,&mut ||true).unwrap()
}
fn direct_run(ready:DirectReady)->Running{Running::start(move|h|supervisor::run_direct(ready,h,||true))}
fn reject_changed_direct(f:&Fixture,profile:Profile,path:&str,task:Task,tool:&Arc<DirectTool>,marker:&str){
    let original=fs::read(f.path(path)).unwrap();
    let ready=direct_ready(f,profile,path,task,tool.clone());
    let mut changed=original.clone();changed.push(b'\n');f.write(path,changed);
    let rejected=direct_run(ready).finish();assert_eq!(rejected.phase,RunPhase::Unavailable);
    assert!(!rejected.output.contains(marker));
    f.write(path,original);
}
fn qualify_direct(profile:Profile,key:&str,task:Task){
    qualification_enabled();
    assert!(Task::parse(profile,"unknown-selector","hold").is_none());
    let(f,path,marker)=direct_fixture(profile,false);
    let tool=direct_tool(&f,profile,key);
    let tool_sha=sha(tool.fingerprint().as_bytes());let source_sha=sha(&fs::read(f.path(path)).unwrap());
    reject_changed_direct(&f,profile,path,task.clone(),&tool,marker);
    let first=direct_run(direct_ready(&f,profile,path,task.clone(),tool.clone()));
    let id=first.handle.id;good(&first.finish(),marker);
    // Separate disposable project: explicitly fresh manifest/installation
    // observation, not a claim that a generated lockfile is unchanged.
    let(hold,hold_path,_)=direct_fixture(profile,true);
    let hold_tool=direct_tool(&hold,profile,key);
    let running=direct_run(direct_ready(&hold,profile,hold_path,task.clone(),hold_tool));
    running.wait_for(|s|s.phase==RunPhase::Running&&hold.path("running.marker").exists());
    running.handle.stop();stopped(&running.finish());no_late_marker(&hold);
    let again=direct_run(direct_ready(&f,profile,path,task,tool));
    assert_ne!(again.handle.id,id);good(&again.finish(),marker);
    println!("GE_NATIVE_QUALIFICATION profile={} tool_fingerprint_sha256={tool_sha} manifest_sha256={source_sha} actual_plan_supervisor=pass native_ui=not_tested",profile.label());
}
#[test] #[ignore="explicit installed Cargo/rustc/rustdoc proof and isolated qualification"]
fn installed_cargo(){qualify_direct(Profile::Cargo,"GE_QUAL_CARGO",Task::parse(Profile::Cargo,"cargo-command","test").unwrap())}
#[test] #[ignore="explicit installed Go distribution and isolated qualification"]
fn installed_go(){qualify_direct(Profile::Go,"GE_QUAL_GO",Task::parse(Profile::Go,"go-command","test").unwrap())}
#[test] #[ignore="explicit installed Python and isolated qualification"]
fn installed_python(){qualify_direct(Profile::Python,"GE_QUAL_PYTHON",Task::parse(Profile::Python,"python-command","unittest").unwrap())}
#[test] #[ignore="explicit installed JDK/Maven3.9 distribution and isolated qualification"]
fn installed_maven_validate(){
    qualification_enabled();
    let(f,path,marker)=direct_fixture(Profile::Maven,false);
    let tool=direct_tool(&f,Profile::Maven,"GE_QUAL_MAVEN_ROOT");
    let task=Task::parse(Profile::Maven,"maven-phase","validate").unwrap();
    let tool_sha=sha(tool.fingerprint().as_bytes());let source_sha=sha(&fs::read(f.path(path)).unwrap());
    reject_changed_direct(&f,Profile::Maven,path,task.clone(),&tool,marker);
    let first=direct_run(direct_ready(&f,Profile::Maven,path,task.clone(),tool.clone()));
    let id=first.handle.id;good(&first.finish(),marker);
    // Maven validate uses no external plugin; Stop the actual owned JVM while
    // it runs. If it completes before observation, this test fails rather than
    // claiming a synthetic cancellation.
    let running=direct_run(direct_ready(&f,Profile::Maven,path,task.clone(),tool.clone()));
    running.wait_for(|s|s.phase==RunPhase::Running);running.handle.stop();stopped(&running.finish());
    let again=direct_run(direct_ready(&f,Profile::Maven,path,task.clone(),tool));
    assert_ne!(again.handle.id,id);good(&again.finish(),marker);
    println!("GE_NATIVE_QUALIFICATION profile=Maven lifecycle=validate tool_fingerprint_sha256={tool_sha} manifest_sha256={source_sha} actual_plan_supervisor=pass native_ui=not_tested");
}
#[test] #[ignore="explicit installed JDK/Gradle8.14 distribution and isolated qualification"]
fn installed_gradle(){
    qualification_enabled();
    let(f,path,marker)=direct_fixture(Profile::Gradle,false);
    let tool=direct_tool(&f,Profile::Gradle,"GE_QUAL_GRADLE_ROOT");
    let discover=Task::parse(Profile::Gradle,"gradle-discovery","tasks").unwrap();
    let tool_sha=sha(tool.fingerprint().as_bytes());let source_sha=sha(&fs::read(f.path(path)).unwrap());
    let discovery=direct_run(direct_ready(&f,Profile::Gradle,path,discover.clone(),tool.clone())).finish();
    good(&discovery,"geQualification");
    let names=polyglot_plan::gradle_candidates(&discovery.output);
    // Actual successful discovery output, not a fabricated task. Production
    // Webview/RunBook discovery receipt is separately validated in signed QA.
    assert!(names.iter().any(|n|n==":geQualification")&&names.iter().any(|n|n==":geQualificationHold"),"discovery did not attest both fixture tasks");
    let task=Task::parse(Profile::Gradle,"gradle-task",":geQualification").unwrap();
    let hold=Task::parse(Profile::Gradle,"gradle-task",":geQualificationHold").unwrap();
    reject_changed_direct(&f,Profile::Gradle,path,task.clone(),&tool,marker);
    // Restore exact source, and genuinely rediscover before selecting again.
    let refreshed=direct_run(direct_ready(&f,Profile::Gradle,path,discover.clone(),tool.clone())).finish();
    good(&refreshed,"geQualification");
    let refreshed_names=polyglot_plan::gradle_candidates(&refreshed.output);
    assert!(refreshed_names.iter().any(|v|v==":geQualification")&&refreshed_names.iter().any(|v|v==":geQualificationHold"));
    let first=direct_run(direct_ready(&f,Profile::Gradle,path,task.clone(),tool.clone()));
    let id=first.handle.id;good(&first.finish(),marker);
    let running=direct_run(direct_ready(&f,Profile::Gradle,path,hold,tool.clone()));
    running.wait_for(|s|s.phase==RunPhase::Running&&f.path("running.marker").exists());
    running.handle.stop();stopped(&running.finish());no_late_marker(&f);
    let again=direct_run(direct_ready(&f,Profile::Gradle,path,task,tool));
    assert_ne!(again.handle.id,id);good(&again.finish(),marker);
    println!("GE_NATIVE_QUALIFICATION profile=Gradle tool_fingerprint_sha256={tool_sha} manifest_sha256={source_sha} actual_discovery_plan_supervisor=pass native_ui=not_tested");
}
