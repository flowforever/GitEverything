//! Dedicated Linux native fixture binary. Builds no production route and
//! never launches its peer. Actual native consent -> exact fixture session
//! -> kernel-authenticated synthetic peer exchange.
use super::{ExactScope,PickerSelection,SelectedExecutable,Consent,LaunchReadiness,PackageIdentity,VerifiedContext,Provider};
use super::{host_context::{HostContexts,FixtureSession},external_trust::native_fixture_profile::SignedFixture,
    native_approval::external_slot::ExternalSlot};
use super::super::{harness_process,linux_companion_identity};
use crate::extensions::registry::Store;
use std::{fs::{self,File,OpenOptions},io::{Read,Write},os::unix::fs::{DirBuilderExt,MetadataExt,OpenOptionsExt,PermissionsExt},
    path::{Path,PathBuf},sync::Arc,time::{Duration,Instant,SystemTime},thread};
use tauri::{Manager,WebviewWindow,WebviewWindowBuilder,WebviewUrl,utils::config::AppDirectoriesOverride};
use sha1::{Digest,Sha1};
use ring::digest;
use uuid::Uuid;

type Result<T>=std::result::Result<T,String>;
const PEER:&str="ge-native-companion-fixture-peer";
const HOST:&str="ge-native-companion-fixture";
const MAX:usize=256*1024*1024;
const APP:&str=env!("CARGO_PKG_VERSION");
fn sha(data:&[u8])->[u8;32]{digest::digest(&digest::SHA256,data).as_ref().try_into().expect("sha256")}
fn hex(data:&[u8])->String{data.iter().map(|b|format!("{b:02x}")).collect()}
fn fixed_bytes(path:&Path)->Result<Vec<u8>>{
    let mut file=OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC).open(path)
        .map_err(|_|"fixture executable open failed")?;
    let before=file.metadata().map_err(|_|"fixture executable metadata failed")?;
    if !before.is_file()||before.nlink()!=1||before.mode()&0o111==0||before.len()==0||before.len()>MAX as u64{return Err("fixture executable invalid".into())}
    let mut bytes=Vec::with_capacity(before.len() as usize);
    (&mut file).take(MAX as u64+1).read_to_end(&mut bytes).map_err(|_|"fixture executable read failed")?;
    let after=file.metadata().map_err(|_|"fixture executable metadata failed")?;
    let named=fs::symlink_metadata(path).map_err(|_|"fixture executable disappeared")?;
    if bytes.len() as u64!=before.len()||named.file_type().is_symlink()||
        (before.dev(),before.ino(),before.len(),before.mtime(),before.mtime_nsec())!=(after.dev(),after.ino(),after.len(),after.mtime(),after.mtime_nsec())||
        (named.dev(),named.ino(),named.len())!=(before.dev(),before.ino(),before.len()){return Err("fixture executable changed".into())}
    Ok(bytes)
}
fn copy_peer(root:&Path,pin:&str)->Result<(PathBuf,[u8;32],PathBuf,[u8;32])>{
    if pin.len()!=64||!pin.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b)){return Err("compile-time peer digest invalid".into())}
    let host=fs::canonicalize(std::env::current_exe().map_err(|_|"fixture host path unavailable")?).map_err(|_|"fixture host path unavailable")?;
    if host.file_name().and_then(|n|n.to_str())!=Some(HOST){return Err("wrong dedicated fixture host binary".into())}
    let host_sha=sha(&fixed_bytes(&host)?);
    let source=host.with_file_name(PEER);let bytes=fixed_bytes(&source)?;let digest=sha(&bytes);
    if hex(&digest)!=pin{return Err("compiled fixture peer digest mismatch".into())}
    let peer=root.join(PEER);let mut output=OpenOptions::new().write(true).create_new(true).mode(0o700).open(&peer)
        .map_err(|_|"private fixture peer create failed")?;
    output.write_all(&bytes).and_then(|_|output.sync_all()).map_err(|_|"fixture peer copy failed")?;
    drop(output);if sha(&fixed_bytes(&peer)?)!=digest{return Err("fixture peer copy digest mismatch".into())}
    Ok((peer,digest,host,host_sha))
}
fn put_object(git:&Path,kind:&str,body:&[u8])->Result<[u8;20]>{
    // Real minimal local Git object format; no executable lookup, Git
    // config, external process, credentials or network. Exact fixture only.
    let mut raw=format!("{kind} {}\0",body.len()).into_bytes();raw.extend_from_slice(body);
    let id:[u8;20]=Sha1::digest(&raw).as_slice().try_into().map_err(|_|"fixture SHA1 size invalid")?;let key=hex(&id);
    let dir=git.join("objects").join(&key[..2]);fs::create_dir_all(&dir).map_err(|_|"fixture object dir failed")?;
    let f=File::create(dir.join(&key[2..])).map_err(|_|"fixture object create failed")?;
    let mut z=flate2::write::ZlibEncoder::new(f,flate2::Compression::default());
    z.write_all(&raw).and_then(|_|z.finish().map(|_|())).map_err(|_|"fixture object write failed")?;Ok(id)
}
fn repo(root:&Path)->Result<(PathBuf,PathBuf,String)>{
    let checkout=root.join("checkout");let git=checkout.join(".git");
    fs::create_dir_all(git.join("refs/heads")).map_err(|_|"fixture git directory failed")?;
    fs::create_dir(git.join("objects")).map_err(|_|"fixture object directory failed")?;
    let bytes=b"synthetic fixture only\n";
    fs::write(checkout.join("fixture.txt"),bytes).map_err(|_|"fixture file failed")?;
    let blob=put_object(&git,"blob",bytes)?;let mut tree=b"100644 fixture.txt\0".to_vec();tree.extend_from_slice(&blob);
    let tree=put_object(&git,"tree",&tree)?;
    let commit=format!("tree {}\nauthor Synthetic Fixture <fixture@example.invalid> 1700000000 +0000\ncommitter Synthetic Fixture <fixture@example.invalid> 1700000000 +0000\n\nSynthetic isolated fixture\n",hex(&tree));
    let head=hex(&put_object(&git,"commit",commit.as_bytes())?);
    fs::write(git.join("HEAD"),b"ref: refs/heads/main\n").map_err(|_|"fixture HEAD failed")?;
    fs::write(git.join("refs/heads/main"),format!("{head}\n")).map_err(|_|"fixture ref failed")?;
    fs::write(git.join("config"),b"[core]\n\trepositoryformatversion = 0\n\tbare = false\n").map_err(|_|"fixture config failed")?;
    Ok((checkout,git,head))
}
struct Plan{
    _temp:tempfile::TempDir,root:PathBuf,peer:PathBuf,peer_sha:[u8;32],host:PathBuf,host_sha:[u8;32],
    signed:SignedFixture,store:Store,lease:LaunchReadiness,
}
impl Plan{
    fn new(pin:&str)->Result<Self>{
        let temp=tempfile::Builder::new().prefix("ge-native-companion-fixture-").permissions(fs::Permissions::from_mode(0o700)).tempdir_in("/tmp").map_err(|_|"fixture temp root failed")?;
        let root=fs::canonicalize(temp.path()).map_err(|_|"fixture temp root unavailable")?;
        let meta=fs::symlink_metadata(&root).map_err(|_|"fixture root metadata failed")?;
        if root.parent()!=Some(Path::new("/tmp"))||!meta.is_dir()||meta.mode()&0o777!=0o700||
            meta.uid()!=unsafe{libc::geteuid()}{return Err("fixture root not exact private /tmp".into())}
        let (peer,peer_sha,host,host_sha)=copy_peer(&root,pin)?;
        let (checkout,common,head)=repo(&root)?;
        let store=Store::new(root.join("registry"),APP.into(),APP.into());
        let signed=SignedFixture::build(&root,&store,peer_sha,SystemTime::now())?;
        let package=PackageIdentity::verified("fixture.companion".into(),"fixture".into(),"1.0.0".into(),signed.package_digest.clone())
            .map_err(|_|"fixture package identity failed")?;
        let context=VerifiedContext::verified(Uuid::new_v4().to_string(),Some(Uuid::new_v4().to_string()),None,head.clone(),head,1)
            .map_err(|_|"fixture revision identity failed")?;
        let scope=ExactScope{provider:Provider::OpenCode,package,context};
        let selected=SelectedExecutable::capture(PickerSelection{scope:scope.clone(),path:peer.clone(),checkout,common})
            .map_err(|_|"fixture retained executable selection failed")?;
        if selected.sha!=peer_sha{return Err("fixture retained executable SHA differs".into())}
        // Read-only selection checkpoint of the fixed native fixture, NOT
        // permission to connect. Actual native modal consent is mandatory.
        let now=Instant::now();
        let selection=Consent{id:selected.id,scope,sha:peer_sha,explicit:true,expires:now+Duration::from_secs(300)};
        let lease=selected.approve(selection,now).map_err(|_|"fixture selection lease failed")?;
        Ok(Self{_temp:temp,root,peer,peer_sha,host,host_sha,signed,store,lease})
    }
    fn bind_endpoint(&self)->Result<linux_companion_identity::fixture::FixtureEndpoint>{
        let slot_dir=self.root.join("peer-slot");fs::DirBuilder::new().mode(0o700).create(&slot_dir)
            .map_err(|_|"fixture endpoint directory failed")?;
        let endpoint=linux_companion_identity::fixture::bind(&slot_dir,&self.peer,self.peer_sha)?;
        endpoint.verify_owner_only()?;
        Ok(endpoint)
    }
    fn execute(mut self,window:WebviewWindow,contexts:HostContexts)->Result<()>{
        let until=Instant::now()+Duration::from_secs(20);
        while !window.is_visible().unwrap_or(false)||!window.is_focused().unwrap_or(false){
            if Instant::now()>=until{return Err("fixture native window not focused".into())}
            thread::sleep(Duration::from_millis(25))
        }
        let scope=self.lease.selected.scope.clone();
        let session=FixtureSession::begin(&contexts,&mut self.lease,Instant::now()).map_err(|_|"fixture native session creation failed")?;
        let ctx=session.current_context(self.signed.requested.clone()).map_err(|_|"fixture native context stale")?;
        let binding=harness_process::fixture_binding_sha(&ctx.fixture_binding_identity("adapter")?)?;
        let q=self.signed.query();let artifacts=self.signed.artifacts();let catalog=self.signed.catalog();
        let proof=self.store.with_current_harness_descriptor(&q,|o|Ok(catalog.verify(
            self.lease.selected.id,&scope,self.peer_sha,o,&artifacts,SystemTime::now())))
            ?.map_err(|_|"fixture two-artifact proof invalid")?;
        let endpoint=self.bind_endpoint()?;
        // Only synthetic nonsecret runner parameters. Runner independently
        // validates exact compiled host/peer artifact hashes and starts the
        // fixed copied peer. The host never starts a process.
        println!("GE_NATIVE_COMPANION_FIXTURE_PLAN {}",serde_json::json!({
            "peer":self.peer,"peerSha256":hex(&self.peer_sha),"endpoint":endpoint.path(),"host":self.host,
            "hostPid":std::process::id(),"hostSha256":hex(&self.host_sha),"bindingSha256":hex(&binding)
        }));
        std::io::stdout().flush().map_err(|_|"fixture plan output failed")?;
        let slot=Arc::new(ExternalSlot::new());
        let id=slot.request_native(&window,ctx,self.lease,proof).map_err(|_|"fixture native consent dialog unavailable")?;
        let deadline=Instant::now()+Duration::from_secs(120);
        loop{
            // Never auto-approve, dispatch renderer events or accept a
            // transport before the genuine native dialog callback.
            session.current_context(self.signed.requested.clone()).map_err(|_|"fixture native context destroyed")?;
            match slot.fixture_approved(id,Instant::now()){
                Ok(true)=>break,Ok(false) if Instant::now()<deadline=>thread::sleep(Duration::from_millis(25)),
                _=>return Err("fixture native consent denied, closed or expired".into()),
            }
        }
        let current=session.current_context(self.signed.requested.clone()).map_err(|_|"fixture context no longer current")?;
        let mut consent=slot.consume_current(id,current,&self.store,&q,&catalog,&artifacts,Instant::now(),SystemTime::now())
            .map_err(|_|"fixture revalidation/consent failed")?;
        let current=session.current_context(self.signed.requested.clone()).map_err(|_|"fixture native context stale")?;
        consent.fixture_revalidate(current,&self.store,&q,&catalog,&artifacts,Instant::now(),SystemTime::now())?;
        let deadline=consent.fixture_deadline(Instant::now(),SystemTime::now())?.min(Instant::now()+Duration::from_secs(15));
        let (channel,owner_mode)=endpoint.accept(deadline)?;
        let receipt=harness_process::fixture_host_exchange(consent,channel,binding,|consent|{
            owner_mode.recheck()?;
            let current=session.current_context(self.signed.requested.clone()).map_err(|_|"fixture native context stale")?;
            consent.fixture_revalidate(current,&self.store,&q,&catalog,&artifacts,Instant::now(),SystemTime::now())
        })?;
        // No acceptance if the window/session changed while exchanging
        // fixed synthetic frames. No real data ever leaves the fixture.
        session.current_context(self.signed.requested.clone()).map_err(|_|"fixture session ended before receipt")?;
        owner_mode.verify_closed()?;
        println!("GE_NATIVE_COMPANION_FIXTURE_RECEIPT {}",serde_json::to_string(&receipt).map_err(|_|"fixture receipt encode failed")?);
        println!("GE_NATIVE_COMPANION_FIXTURE_COMPLETED actual-native-consent-kernel-peer-synthetic-protocol");
        Ok(())
    }
}
fn fixture_context()->Result<tauri::Context<tauri::Wry>>{
    // Locked Tauri codegen 2.7.1 loads conventional tauri.conf.json
    // from the passed parent directory, not a custom sibling filename.
    // Keep the actual fixture config separate from the shipping config.
    use tauri::utils::config::{CapabilityEntry,FrontendDist};
    let mut context=tauri::generate_context!("native-companion-fixture/tauri.conf.json");
    let config=context.config_mut();
    if config.identifier!="io.github.flowforever.giteverything.refactor-preview.native-fixture"{return Err("fixture config identity mismatch".into())}
    // A nonempty explicit zero-permission capability prevents fallback
    // to generated application capability files. No frontend IPC authority.
    let caps=&config.app.security.capabilities;
    let no_permissions=matches!(caps.as_slice(),[CapabilityEntry::Inlined(cap)]
        if cap.identifier=="fixture-no-webview-permissions"&&cap.local&&cap.remote.is_none()
        &&cap.windows.iter().map(String::as_str).eq(["main"])&&cap.webviews.is_empty()&&cap.permissions.is_empty()
        &&cap.platforms.is_none());
    let csp=serde_json::to_value(&config.app.security.csp).map_err(|_|"fixture CSP unavailable")?;
    if !no_permissions||!config.app.windows.is_empty()||config.app.with_global_tauri||
        config.app.app_directories_override.is_some()||config.app.tray_icon.is_some()||
        config.bundle.active||!config.plugins.0.is_empty()||config.build.dev_url.is_some()||
        !matches!(config.build.frontend_dist.as_ref(),Some(FrontendDist::Directory(path)) if path==Path::new("../native-companion-fixture-assets"))||
        csp!=serde_json::json!("default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; connect-src 'none'"){
        return Err("fixture config isolation mismatch".into())
    }
    Ok(context)
}
pub(crate) fn run(pin:&str)->Result<()>{
    if !crate::app_identity::REFACTOR_PREVIEW{return Err("dedicated fixture scope required".into())}
    let mut args=std::env::args_os().skip(1);
    let verify_mode=match (args.next(),args.next()){
        (None,None)=>0,
        (Some(arg),None) if arg=="--verify-fixture-context"=>1,
        (Some(arg),None) if arg=="--verify-fixture-endpoint"=>2,
        (Some(arg),None) if arg=="--verify-fixture-close"=>3,
        _=>return Err("dedicated fixture scope required".into())
    };
    // Validate the actual compiled context before allocating any fixture
    // root, signing keys, registry state, window, or peer endpoint.
    let mut context=fixture_context()?;
    if verify_mode==1{
        println!("GE_NATIVE_COMPANION_FIXTURE_CONTEXT_VERIFIED synthetic-only");
        return Ok(())
    }
    if verify_mode==3{
        linux_companion_identity::fixture::verify_terminal_close()?;
        println!("GE_NATIVE_COMPANION_FIXTURE_CLOSE_VERIFIED half-close=true eof=true zero-record-denied=true trailing-denied=true rights-denied=true synthetic-only");
        return Ok(())
    }
    let plan=Plan::new(pin)?;
    if verify_mode==2{
        let endpoint=plan.bind_endpoint()?;
        endpoint.verify_owner_only()?;
        let path=endpoint.path().to_path_buf();
        drop(endpoint);
        match fs::symlink_metadata(path){Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{},_=>return Err("fixture endpoint cleanup failed".into())}
        println!("GE_NATIVE_COMPANION_FIXTURE_ENDPOINT_VERIFIED owner-only-0600 synthetic-only");
        return Ok(())
    }
    context.config_mut().app.app_directories_override=Some(AppDirectoriesOverride::Root(plan.root.join("app-data")));
    tauri::Builder::default().plugin(tauri_plugin_dialog::init()).setup(move|app|{
        let window=WebviewWindowBuilder::new(&*app,"main",WebviewUrl::App("index.html".into()))
            .title("GitEverything Synthetic Companion Fixture").inner_size(800.0,500.0).build()?;
        let contexts=HostContexts::default();contexts.attach_main_window(&window);
        let app=app.handle().clone();
        thread::spawn(move||{
            let result=plan.execute(window,contexts);
            if let Err(err)=&result{eprintln!("GE_NATIVE_COMPANION_FIXTURE_DENIED {err}");}
            app.exit(if result.is_ok(){0}else{1});
        });
        Ok(())
    }).run(context).map_err(|_|"fixture native runtime failed".into())
}

#[cfg(test)]
mod tests{
    use super::*;
    use super::super::external_trust::Artifacts;
    #[test]
    fn native_companion_fixture_exact_real_git_objects_and_dual_signature(){
        let temp=tempfile::tempdir().unwrap();let root=fs::canonicalize(temp.path()).unwrap();
        let (checkout,common,head)=repo(&root).unwrap();
        assert_eq!(fs::read_to_string(common.join("refs/heads/main")).unwrap(),format!("{head}\n"));
        let peer=root.join("fixture-fixed-bytes");fs::write(&peer,b"synthetic bytes not executable provider").unwrap();
        fs::set_permissions(&peer,fs::Permissions::from_mode(0o700)).unwrap();
        let binary_sha=sha(&fixed_bytes(&peer).unwrap());
        let store=Store::new(root.join("registry"),APP.into(),APP.into());
        let signed=SignedFixture::build(&root,&store,binary_sha,SystemTime::now()).unwrap();
        let package=PackageIdentity::verified("fixture.companion".into(),"fixture".into(),"1.0.0".into(),signed.package_digest.clone()).unwrap();
        let context=VerifiedContext::verified("fixtureRepo".into(),Some("fixtureWorktree".into()),None,head.clone(),head,1).unwrap();
        let scope=ExactScope{provider:Provider::OpenCode,package,context};
        let selected=SelectedExecutable::capture(PickerSelection{scope:scope.clone(),path:peer,checkout,common}).unwrap();
        assert_eq!(selected.sha,binary_sha);
        let q=signed.query();let cat=signed.catalog();let a=signed.artifacts();
        let verify=|artifacts:&Artifacts<'_>|store.with_current_harness_descriptor(&q,|observation|Ok(cat.verify(
            selected.id,&scope,binary_sha,observation,artifacts,SystemTime::now()))).unwrap();
        let proof=verify(&a).unwrap();assert!(proof.revalidates(&proof));
        let mut tampered=a.binding.to_vec();tampered.push(b' ');
        let invalid=Artifacts{profile:a.profile,profile_signature:a.profile_signature,binding:&tampered,binding_signature:a.binding_signature};
        assert!(verify(&invalid).is_err());
        store.set_dev_mode(false).unwrap();store.set_dev_mode(true).unwrap();
        assert!(!proof.revalidates(&verify(&a).unwrap()));
    }
    #[test]
    fn native_companion_fixture_fixed_file_paths_and_bounds_deny_symlink(){
        let temp=tempfile::tempdir().unwrap();let root=fs::canonicalize(temp.path()).unwrap();
        let file=root.join("fixed");fs::write(&file,b"fixed").unwrap();
        assert!(fixed_bytes(&file).is_err());
        fs::set_permissions(&file,fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(fixed_bytes(&file).unwrap(),b"fixed");
        let link=root.join("link");std::os::unix::fs::symlink(&file,&link).unwrap();
        assert!(fixed_bytes(&link).is_err());
        let alias=root.join("alias");fs::hard_link(&file,&alias).unwrap();assert!(fixed_bytes(&file).is_err());
    }
}
