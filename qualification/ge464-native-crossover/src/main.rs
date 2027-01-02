//! Standalone synthetic native GUI qualification only, never a product target.
#![allow(dead_code)]
#[cfg(not(target_os="macos"))]
compile_error!("Standalone Mac-only upgraded lifetime comparison");
mod host_registry;
mod fault_evidence;
mod embedded_geometry;
#[cfg(target_os="linux")]
mod linux_fixed_layout;
#[cfg(target_os="windows")]
mod windows_lifetime;
#[cfg(target_os="macos")]
mod mac_lifetime;
#[cfg(target_os="macos")]
mod crossover;
#[cfg(target_os="macos")]
mod crossover_native;
#[cfg(target_os="macos")]
mod crossover_policy;
use embedded_geometry::{Layout,plan};
use fault_evidence::{FaultEvidence,Stamp};
use host_registry::*;
use std::{
    fs::{self, OpenOptions}, io::Write, path::PathBuf,
    sync::{mpsc::{self, Receiver, SyncSender},atomic::{AtomicBool,Ordering},Mutex}, collections::HashSet, thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, State, Webview, WebviewUrl, Window, PhysicalPosition, PhysicalSize};
use tauri::webview::WebviewBuilder;
use tauri::menu::{Menu, MenuItem, Submenu};

const HOST: &str = "ge-held-shell";
const A: &str = "ge-held-content-a1";
const A2: &str = "ge-held-content-a2";
const B: &str = "ge-held-content-b1";
const PARENT: &str = "ge-held-parent";
const PEER_INPUT: u64 = 777;
const TITLE: &str = "GE464 Native Host Fixture";
const MENU_ID: &str = "ge-held-qual-next";
const FAULT: u64 = 100;
const DRAFT: u64 = 101;
const STARTUP_TIMEOUT: Duration = Duration::from_secs(120);
const TOTAL_TIMEOUT: Duration = Duration::from_secs(180);
const FAULT_TIMEOUT: Duration = Duration::from_secs(7);
const PEER_LIMIT: Duration = Duration::from_millis(350);
const MAIN_LIMIT: Duration = Duration::from_millis(350);

#[derive(Debug)]
enum Event {
    Report { label: String, kind: String, token: u64, received: Instant, stamp: Stamp, checkpoint_text:Option<String>, checkpoint_scroll:Option<u32> },
    NativeTick(u64, Instant),
}
struct Reports(SyncSender<Event>,AtomicBool,Mutex<HashSet<String>>);

#[tauri::command]
fn fixture_report(webview: Webview, reports: State<'_, Reports>,
                  kind: String, token: u64, fault_epoch:u64, fault_phase:u8,
                  fault_elapsed_ms:u64, event_sequence:u64, checkpoint_text:Option<String>,checkpoint_scroll:Option<u32>) -> std::result::Result<(), String> {
    let label = webview.label();
    if webview.window().label()!=PARENT{return Err("unexpected synthetic native parent".into())}
    let bench=std::env::var("GE464_CROSSOVER_MODE").as_deref()==Ok("yes");
    if bench{
        if !crossover::label_valid(label)||!["bench_ready","bench_shell_ready","bench_applied","bench_checkpoint","bench_resumed","bench_pulse"].contains(&kind.as_str())||reports.2.lock().unwrap().contains(label){return Err("unknown/fenced benchmark source".into())}
    }else if ![HOST,A,B,A2].contains(&label)||!["ready","pulse","begin","end","applied","armed","trusted_input","sealed","restored"].contains(&kind.as_str()){
        return Err("unexpected synthetic source".into())
    }
    if label==A && reports.1.load(Ordering::Acquire){return Err("old synthetic generation fenced".into())}
    reports.0.try_send(Event::Report {
        label: label.into(), kind, token, received: Instant::now(),
        stamp:Stamp{epoch:fault_epoch, phase:fault_phase,elapsed_ms:fault_elapsed_ms,sequence:event_sequence},checkpoint_text,checkpoint_scroll
    }).map_err(|e| e.to_string())
}
fn emit(line: &str) {
    println!("{line}");
    let _ = std::io::stdout().flush();
}
fn client_layout(parent:&Window)->std::result::Result<Layout,String>{
    let scale=parent.scale_factor().map_err(|e|e.to_string())?;
    let actual=parent.inner_size().map_err(|e|e.to_string())?;
    plan(actual.width,actual.height,scale).map_err(|e|format!("{e}: client={}x{} scale={scale}",actual.width,actual.height))
}
fn stable_layout(parent:&Window)->std::result::Result<Layout,String>{
    let deadline=Instant::now()+Duration::from_secs(2);
    let mut prior=None;
    loop{
        if let Ok(layout)=client_layout(parent){
            if prior==Some(layout){return Ok(layout)}
            prior=Some(layout);
        }
        if Instant::now()>=deadline{return Err("native client geometry did not become stable".into())}
        thread::sleep(Duration::from_millis(30));
    }
}
fn build_children(_app:&AppHandle,parent:&Window) -> std::result::Result<(),String> {
    // Actual platform native client dimensions, not requested logical size.
    // Worker creation after setup returned; no synchronous UI event handler.
    let layout=stable_layout(parent)?;
    emit(&format!("EMBEDDED_INITIAL_CLIENT width={} height={} scale={}",layout.width,layout.height,layout.scale));
    for (label,pane) in [HOST,A,B].into_iter().zip(layout.panes) {
        parent.add_child(WebviewBuilder::new(label,WebviewUrl::App("index.html".into())),
            PhysicalPosition::new(pane.x,pane.y),PhysicalSize::new(pane.width,pane.height)).map_err(|e|e.to_string())?;
    }
    Ok(())
}
#[cfg(not(target_os="linux"))]
fn verify_embedded(app:&AppHandle,expected:Layout,log:bool)->std::result::Result<(),String>{
    let parent=app.get_window(PARENT).ok_or("missing native parent")?;
    if app.windows().len()!=1 || app.webviews().len()!=3 {
        return Err("not exactly one native parent and three embedded views".into());
    }
    let actual=client_layout(&parent)?;
    if log { emit(&format!("EMBEDDED_CLIENT width={} height={} scale={} expected={expected:?}",actual.width,actual.height,actual.scale)); }
    if actual!=expected {return Err(format!("native client changed: expected={expected:?} actual={actual:?}"))}
    let mut mismatch=false;
    for (label,pane) in [HOST,if app.get_webview(A2).is_some(){A2}else{A},B].into_iter().zip(expected.panes) {
        let view=app.get_webview(label).ok_or("missing child")?;
        if view.window().label()!=PARENT {return Err("child belongs to a different native parent".into())}
        let pos=view.position().map_err(|e|e.to_string())?;
        let size=view.size().map_err(|e|e.to_string())?;
        let equal=pos.x==pane.x&&pos.y==pane.y&&size.width==pane.width&&size.height==pane.height;
        if log {emit(&format!("EMBEDDED_CHILD label={label} parent={PARENT} actual=({},{} {}x{}) expected={pane:?} exact={equal}",pos.x,pos.y,size.width,size.height));}
        mismatch|=!equal;
    }
    if mismatch{return Err("embedded native physical rectangles do not exactly tile expected client".into())}
    Ok(())
}
#[cfg(target_os="linux")]
fn verify_embedded(app:&AppHandle,expected:Layout,log:bool)->std::result::Result<(),String>{
    let parent=app.get_window(PARENT).ok_or("missing native parent")?;
    if app.windows().len()!=1 || app.webviews().len()!=3{return Err("not exactly one parent and three GTK embedded views".into())}
    for label in [HOST,if app.get_webview(A2).is_some(){A2}else{A},B] {
        if app.get_webview(label).ok_or("missing GTK view")?.window().label()!=PARENT{
            return Err("GTK Tauri child owner changed".into())
        }
    }
    linux_fixed_layout::verify(app,&parent,expected,log)
}
#[cfg(target_os="linux")]
fn settle_embedded(app:&AppHandle)->std::result::Result<Layout,String>{
    let parent=app.get_window(PARENT).ok_or("missing native parent")?;
    linux_fixed_layout::settle(app,&parent)
}
#[cfg(not(target_os="linux"))]
fn settle_embedded(app:&AppHandle)->std::result::Result<Layout,String>{
    let parent=app.get_window(PARENT).ok_or("missing native parent")?;
    let layout=stable_layout(&parent)?;
    // One explicit transaction after all child pages Ready; native allocation
    // may settle after initial widget construction. No adaptive fitting based
    // on measured child bounds, only exact parent-derived physical fractions.
    for (label,pane) in [HOST,A,B].into_iter().zip(layout.panes){
        let view=app.get_webview(label).ok_or("missing child")?;
        if view.window().label()!=PARENT{return Err("child owner changed".into())}
        view.set_position(PhysicalPosition::new(pane.x,pane.y)).map_err(|e|e.to_string())?;
        view.set_size(PhysicalSize::new(pane.width,pane.height)).map_err(|e|e.to_string())?;
    }
    let deadline=Instant::now()+Duration::from_secs(2);
    loop{
        if client_layout(&parent)?!=layout{return Err("native parent changed after layout transaction".into())}
        if verify_embedded(app,layout,false).is_ok(){verify_embedded(app,layout,true)?;return Ok(layout)}
        if Instant::now()>=deadline{return verify_embedded(app,layout,true).map(|_|layout);}
        thread::sleep(Duration::from_millis(30));
    }
}
fn eval(app: &AppHandle, label: &str, script: String) -> std::result::Result<(), String> {
    let webview=app.get_webview(label).ok_or_else(||format!("missing {label}"))?;
    if webview.window().label()!=PARENT{return Err("embedded owner changed".into())}
    webview.eval(script).map_err(|e| e.to_string())
}
fn reg(r: &mut Registry, n: u64, label: &str) -> Lease {
    let key = DocumentKey::verified_review(Provider::GitLab, "git.example.test".into(),
        "synthetic/repo".into(), n, "/synthetic/repo".into()).unwrap();
    r.open(key, Revision::Review { base:"a".repeat(40),head:"b".repeat(40),lens:Lens::Origin },
        NativeSource::assigned(label.into(), n).unwrap(), [n as u8;16],
        EditorProtocol::HostAcknowledged).unwrap()
}
fn journal(r: &mut Registry, lease: &Lease, root: &PathBuf) {
    let intent = r.stage_draft_intent(lease,lease.source(),0,
        "synthetic acknowledged text".into(),[91;16]).unwrap();
    let tmp = root.join("draft.tmp");
    let mut f = OpenOptions::new().write(true).create_new(true).open(&tmp).unwrap();
    f.write_all(intent.text().as_bytes()).unwrap(); f.sync_all().unwrap(); drop(f);
    fs::rename(&tmp,root.join("draft")).unwrap();
    #[cfg(unix)] std::fs::File::open(root).unwrap().sync_all().unwrap();
    let receipt = DurableReceipt { document:intent.document,revision:intent.revision.clone(),
        version:intent.version,slot:intent.slot.clone(),author_generation:intent.author_generation(),
        record_id:intent.record_id() };
    assert_eq!(r.commit_draft_receipt(receipt),Ok(1));
}
fn recv_until(rx:&Receiver<Event>, deadline:Instant, mut check: impl FnMut(Event)->bool) {
    loop {
        let event=rx.recv_timeout(deadline.saturating_duration_since(Instant::now()))
            .expect("missing genuine native or renderer event");
        if check(event) { return; }
        assert!(Instant::now()<deadline,"event deadline");
    }
}
fn expect_report(rx:&Receiver<Event>,label:&str,kind:&str,token:u64,max:Duration) -> Instant {
    let mut result=None;
    recv_until(rx,Instant::now()+max,|e| match e {
        Event::Report{label:l,kind:k,token:t,received,..} if l==label && k==kind && t==token => {
            result=Some(received); true
        }, _=>false,
    });
    result.unwrap()
}

#[cfg(target_os="macos")]
fn qualify_native_replacement(app:&AppHandle,rx:&Receiver<Event>,registry:&mut Registry,a:&Lease,b:&Lease,layout:Layout,root:&PathBuf)->std::result::Result<(),String>{
    const TEXT:&str="synthetic acknowledged text";
    const SCROLL:u32=123;
    // A is quiescent after actual fault end; the synthetic read-only editor
    // reports actual checkpoint state, not just a token.
    eval(app,A,"window.fixtureSeal(2001)".into())?;
    recv_until(rx,Instant::now()+Duration::from_secs(3),|event|match event{
        Event::Report{label,kind,token,checkpoint_text,checkpoint_scroll,..} if label==A&&kind=="sealed"&&token==2001=>{
            assert_eq!(checkpoint_text.as_deref(),Some(TEXT));assert_eq!(checkpoint_scroll,Some(SCROLL));true
        },_=>false
    });
    // Native durability for this synthetic viewport state; text and staged
    // image already have actual synced files and host ownership receipts.
    let mut file=OpenOptions::new().create_new(true).write(true).open(root.join("viewport.tmp")).map_err(|e|e.to_string())?;
    file.write_all(SCROLL.to_string().as_bytes()).map_err(|e|e.to_string())?;
    file.sync_all().map_err(|e|e.to_string())?;drop(file);
    fs::rename(root.join("viewport.tmp"),root.join("viewport")).map_err(|e|e.to_string())?;
    #[cfg(unix)] std::fs::File::open(root).unwrap().sync_all().unwrap();
    registry.seal_checkpoint(a,a.source(),1).unwrap();
    assert!(matches!(registry.reserve_transition(a.document,TransitionKind::Close),Err(Denied::NativeOwnerStillRunning)));
    let ticket=registry.reserve_transition(a.document,TransitionKind::Replace).unwrap();
    let _permit=registry.authorize_native_destroy(&ticket).unwrap();
    app.state::<Reports>().1.store(true,Ordering::Release);
    // No native destroyed evidence minted on failure. No replacement when
    // old close is uncertain; process exits failed synthetic fixture only.
    mac_lifetime::retire_a(app)?;
    let evidence=NativeDestroyed{document:a.document,generation:a.generation,source:a.source().clone()};
    registry.native_lost(evidence.clone()).unwrap();
    assert_eq!(registry.shell_snapshot().selected,Some(b.document));
    assert_eq!(registry.shell_snapshot().tabs.len(),2);
    // Genuine host and unchanged peer IPC while A is absent.
    for (label,token) in [(HOST,2002),(B,2003)]{
        eval(app,label,format!("window.fixturePulse({token})"))?;
        expect_report(rx,label,"pulse",token,PEER_LIMIT);
    }
    let replacement=registry.finish_replace(&ticket,&evidence,NativeSource::assigned(A2.into(),3).unwrap(),[95;16]).unwrap();
    assert_eq!(replacement.document,a.document);
    assert_eq!(replacement.generation,a.generation+1);
    assert!(matches!(registry.stage_draft_intent(a,a.source(),1,"stale attempt".into(),[96;16]),Err(Denied::StaleOwner)));
    let parent=app.get_window(PARENT).ok_or("native parent missing before recovery")?;
    let pane=layout.panes[1];
    // Actual child created from worker, as required by platform API.
    parent.add_child(WebviewBuilder::new(A2,WebviewUrl::App("index.html".into())),
        PhysicalPosition::new(pane.x,pane.y),PhysicalSize::new(pane.width,pane.height)).map_err(|e|e.to_string())?;
    expect_report(rx,A2,"ready",0,Duration::from_secs(15));
    mac_lifetime::verify_recreated(app)?;
    let view=app.get_webview(A2).ok_or("missing replacement")?;
    view.set_position(PhysicalPosition::new(pane.x,pane.y)).map_err(|e|e.to_string())?;
    view.set_size(PhysicalSize::new(pane.width,pane.height)).map_err(|e|e.to_string())?;
    let deadline=Instant::now()+Duration::from_secs(2);
    loop{
        if verify_embedded(app,layout,false).is_ok(){verify_embedded(app,layout,true)?;break}
        if Instant::now()>=deadline{return Err("recreated native child geometry did not become exact".into())}
        thread::sleep(Duration::from_millis(30));
    }
    registry.renderer_ready(&replacement,replacement.source()).unwrap();
    assert_eq!(registry.preview(a.document).unwrap().snapshot.text(),TEXT);
    assert_eq!(fs::read_to_string(root.join("draft")).unwrap(),TEXT);
    assert_eq!(fs::read_to_string(root.join("viewport")).unwrap(),"123");
    assert_eq!(registry.resource_status(a.document).unwrap()[0].binding,Binding::HostOwned);
    assert_eq!(fs::read(root.join("staged.png")).unwrap().as_slice(),include_bytes!("../icons/icon.png"));
    eval(app,A2,"window.fixtureRestore(2004,'synthetic acknowledged text',123)".into())?;
    recv_until(rx,Instant::now()+Duration::from_secs(3),|event|match event{
        Event::Report{label,kind,token,checkpoint_text,checkpoint_scroll,..} if label==A2&&kind=="restored"&&token==2004=>{
            assert_eq!(checkpoint_text.as_deref(),Some(TEXT));assert_eq!(checkpoint_scroll,Some(SCROLL));true
        },_=>false
    });
    registry.select(a.document).unwrap();
    app.get_webview(A2).ok_or("replacement missing at focus")?.set_focus().map_err(|e|e.to_string())?;
    eval(app,A2,"window.fixtureArmPeerInput(2005)".into())?;
    expect_report(rx,A2,"armed",2005,Duration::from_secs(3));
    emit("AWAIT_RESTORED_KEY trusted OS z to exact focused embedded A2");
    recv_until(rx,Instant::now()+Duration::from_secs(5),|event|match event{
        Event::Report{label,kind,token,..} if kind=="trusted_input"=>{
            assert_eq!(label,A2);assert_eq!(token,2005);true
        },_=>false
    });
    eval(app,B,"window.fixturePulse(2006)".into())?;
    expect_report(rx,B,"pulse",2006,PEER_LIMIT);
    verify_embedded(app,layout,true)?;
    emit("PASS native_child_replacement generation=2 actual_destroy_receipt=true draft_scroll_restored=true stale_lease_rejected=true old_source_fenced=true host_resource_retained=true trusted_restored_key=true same_parent=true");
    Ok(())
}

fn run(app: AppHandle, rx: Receiver<Event>, controls: NativeControlInbox,
       tx: SyncSender<Event>, root:PathBuf, process_started:Instant, startup_done:SyncSender<()>) -> std::result::Result<(), String> {
    let mut registry=Registry::default();
    let a=reg(&mut registry,1,A); let b=reg(&mut registry,2,B);
    // Ready events may arrive in any order; source label is injected by Tauri.
    let mut ready=std::collections::HashSet::new();
    recv_until(&rx,Instant::now()+Duration::from_secs(15),|e| {
        if let Event::Report{label,kind,token,..}=e {
            if kind=="ready" && token==0 && [HOST,A,B].contains(&label.as_str()) {ready.insert(label);}
        }
        ready.len()==3
    });
    let layout=settle_embedded(&app)?;
    emit(&format!("STARTUP_RENDERERS_READY process_ms={}",process_started.elapsed().as_millis()));
    registry.renderer_ready(&a,a.source()).unwrap();
    registry.renderer_ready(&b,b.source()).unwrap();
    registry.select(a.document).unwrap();
    journal(&mut registry,&a,&root);
    // Actual synthetic staged-image ownership record: the host owns one
    // persisted fixture PNG and transfers its authority before content fault.
    let image=include_bytes!("../icons/icon.png");
    let resource=ResourceId(700);
    registry.register_resource(&a,a.source(),resource,ResourceKind::StagedImage,RegistrationOwnership::RendererBound).unwrap();
    let mut file=OpenOptions::new().create_new(true).write(true).open(root.join("staged.tmp")).unwrap();
    file.write_all(image).unwrap();file.sync_all().unwrap();drop(file);
    fs::rename(root.join("staged.tmp"),root.join("staged.png")).unwrap();
    #[cfg(unix)] std::fs::File::open(&root).unwrap().sync_all().unwrap();
    registry.native_transfer(TransferReceipt{document:a.document,resource,kind:ResourceKind::StagedImage,
        from_generation:a.generation,receipt:[93;16]}).unwrap();
    eval(&app,A,format!("window.fixtureApply({DRAFT})"))?;
    expect_report(&rx,A,"applied",DRAFT,Duration::from_secs(3));
    // Real healthy baseline before fault. Same actual local origin and defaults
    // on all surfaces, not a process or distinct-store guarantee.
    for (i,label) in [HOST,A,B].iter().enumerate(){
        let token=110+i as u64;
        eval(&app,label,format!("window.fixturePulse({token})"))?;
        expect_report(&rx,label,"pulse",token,Duration::from_secs(3));
    }
    emit(&format!("HEALTHY_BASELINE_COMPLETE process_ms={}",process_started.elapsed().as_millis()));
    // Before the fault, allow the actual Windows native shell window to take
    // focus (no document selection or menu action). External SendInput still
    // verifies the exact foreground HWND and native menu state during fault.
    app.get_window(PARENT).ok_or("native parent missing")?.set_focus().map_err(|e|e.to_string())?;
    app.get_webview(HOST).ok_or("native shell child missing")?.set_focus().map_err(|e|e.to_string())?;
    #[cfg(target_os="macos")]
    {
        emit("AWAIT_MAC_PREFLIGHT exact regular application PID and native host window readiness");
        let receipt=root.join("mac-preflight");
        let expected=format!("GE464_MAC_PREFLIGHT exact_PID={} exact_host_title=verified",std::process::id());
        let deadline=Instant::now()+Duration::from_secs(15);
        loop{
            match fs::read_to_string(&receipt){
                Ok(value) if value.trim()==expected=>{emit("MAC_PREFLIGHT_RECEIPT_OBSERVED (not native key)");break;},
                Ok(_)=>return Err("invalid synthetic Mac readiness receipt".into()),
                Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{},
                Err(e)=>return Err(e.to_string()),
            }
            if Instant::now()>=deadline{return Err("actual Mac native input readiness not observed".into())}
            thread::sleep(Duration::from_millis(20));
        }
    }
    verify_embedded(&app,layout,true)?;
    eval(&app,A,format!("window.fixtureFault({FAULT})"))?;
    let mut fault=None;
    recv_until(&rx,Instant::now()+Duration::from_secs(3),|e| match e {
        Event::Report{label,kind,token,received,stamp,..} if label==A && kind=="begin" && token==FAULT=>{
            fault=Some(FaultEvidence::new(FAULT,received,stamp).expect("invalid fault begin"));
            emit(&format!("FAULT_BEGIN epoch={} sequence={} renderer_ms={}",stamp.epoch,stamp.sequence,stamp.elapsed_ms));
            true
        }, _=>false,
    });
    let mut fault=fault.unwrap();
    let began=fault.begin();
    startup_done.send(()).map_err(|_|"startup watchdog disappeared".to_string())?;
    // Separate, independent actual native fault wall deadline. A blocking
    // native control/eval call cannot consume the extended startup budget.
    let (fault_done,fault_finished)=mpsc::sync_channel::<()>(1);
    thread::spawn(move||{
        let deadline=began+FAULT_TIMEOUT;
        if fault_finished.recv_timeout(deadline.saturating_duration_since(Instant::now())).is_err(){
            eprintln!("FAIL native fault watchdog native_ms={} (actual fault end not qualified)",began.elapsed().as_millis());
            std::process::exit(1);
        }
    });
    // Schedule actual renderer work while A is busy. NO eval result is
    // accepted as a renderer response. Only exact IPC reports qualify.
    let mut seq=1000u64;
    let mut count=0u32;
    let mut peer_max=Duration::ZERO;
    let mut main_max=Duration::ZERO;
    let mut switch_at=None;
    let mut peer_armed=false;
    let mut peer_input_seen=None;
    let mut offered=false;
    let mut menu_requested=false;
    let mut old_pulses=0u32;
    let mut peer_probe_count=0u32;
    let tick_deadline=began+FAULT_TIMEOUT;
    // Do not credit any round or native control after the conservative minimum
    // real fault interval, even if end IPC delivery happens to lag.
    let qualifying_until=began+Duration::from_millis(4900);
    // Dedicated bounded host worker, not the content JS or native UI thread.
    // Exercise native GUI event loop separately with actual main-thread closure.
    while Instant::now()<tick_deadline {
        if !menu_requested {
            if let Some(probe)=registry.next_probe(began.elapsed().as_millis() as u64) {
                assert_eq!(probe.lease.document,a.document);
                eval(&app,A,format!("window.fixturePulse({})",probe.sequence))?;
            }
            let a_health=registry.shell_snapshot().tabs.iter().find(|x|x.id==a.document).unwrap().health;
            if a_health==Health::Suspect {
                assert_eq!(registry.recovery_offer(a.document).unwrap(),RecoveryOffer::ReadOnlyPreview(Denied::NeedsCheckpoint));
                assert!(matches!(registry.reserve_transition(a.document,TransitionKind::Replace),Err(Denied::NeedsCheckpoint)));
                assert!(matches!(registry.reserve_transition(a.document,TransitionKind::Close),Err(Denied::NeedsCheckpoint)));
                offered=true;menu_requested=true;
                #[cfg(target_os="windows")]
                emit("AWAIT_NATIVE_KEY host Windows native menu Alt+Down+Enter (Ctrl+Alt+J accelerator unresolved)");
                #[cfg(not(target_os="windows"))]
                emit("AWAIT_NATIVE_KEY host shortcut Ctrl+Alt+J / Cmd+Alt+J");
            }
        }
        if let Ok(control)=controls.try_next() {
            assert!(menu_requested,"unexpected native key before fault detection");
            assert!(switch_at.is_none(),"duplicate native key");
            assert_eq!(control,NativeControl::NextTab);
            let notice=registry.native_control(control);
            let NativeNotice::Selection(snapshot)=notice else {panic!("wrong native action");};
            assert_eq!(snapshot.selected,Some(b.document));
            switch_at=Some(Instant::now());
            // Real native child focus request, not a JS focus call. This
            // probe keeps both content views visible/non-overlapping.
            let target=app.get_webview(B).ok_or("selected embedded peer unavailable")?;
            if target.window().label()!=PARENT{return Err("peer escaped exact native parent".into())}
            target.set_focus().map_err(|e|e.to_string())?;
            eval(&app,B,format!("window.fixtureArmPeerInput({PEER_INPUT})"))?;
            emit("NATIVE_MENU_OBSERVED selected=B embedded_native_focus_requested=true");
        }
        // Every round has distinct token and actual shell + peer IPC receipt.
        seq+=1;
        if seq%10==1 {emit(&format!("FAULT_ROUND_BEGIN seq={} native_ms={} qualifying_rounds={} selected_peer_receipts={}",seq,began.elapsed().as_millis(),count,peer_probe_count));}
        let started=Instant::now();
        let peer_probe=if switch_at.is_some(){registry.next_probe(began.elapsed().as_millis() as u64)}else{None};
        if let Some(ref p)=peer_probe{
            assert_eq!(p.lease.document,b.document);
            eval(&app,B,format!("window.fixturePulse({})",p.sequence))?;
        }
        let tick_tx=tx.clone();let tick=seq;
        app.run_on_main_thread(move||{let _=tick_tx.try_send(Event::NativeTick(tick,Instant::now()));})
            .map_err(|e|e.to_string())?;
        eval(&app,HOST,format!("window.fixturePulse({seq})"))?;
        eval(&app,B,format!("window.fixturePulse({seq})"))?;
        let (mut host,mut peer,mut main)=(false,false,false);
        let mut probe_done=peer_probe.is_none();
        let mut latency=Duration::ZERO;
        recv_until(&rx,started+PEER_LIMIT,|event| {
            match event {
                Event::NativeTick(token,at) if token==seq => {
                    let lag=at.saturating_duration_since(started);
                    assert!(lag<=MAIN_LIMIT,"native UI loop blocked: {lag:?}");
                    main_max=main_max.max(lag);main=true;
                },
                Event::Report{label,kind,token,received,..} if label==B && kind=="armed" && token==PEER_INPUT=>{
                    assert!(switch_at.is_some_and(|sw|received>=sw) && !peer_armed,"unexpected peer arming receipt");
                    peer_armed=true;
                    emit("AWAIT_PEER_KEY trusted OS z to exact focused embedded B");
                },
                Event::Report{label,kind,token,received,..} if kind=="trusted_input"=>{
                    assert_eq!(label,B,"actual key landed on wrong embedded child");
                    assert_eq!(token,PEER_INPUT);
                    assert!(peer_armed&&peer_input_seen.is_none(),"unexpected repeated/unarmed actual input");
                    peer_input_seen=Some(received);
                },
                Event::Report{label,kind,token,received,..} if kind=="pulse" && token==seq && [HOST,B].contains(&label.as_str())=>{
                    latency=latency.max(received.saturating_duration_since(started));
                    if label==HOST {host=true;}else{peer=true;}
                },
                Event::Report{label,kind,token,received,..} if label==B && kind=="pulse" && peer_probe.as_ref().is_some_and(|p|p.sequence==token)=>{
                    let p=peer_probe.as_ref().unwrap();
                    registry.acknowledge_probe(&p.lease,b.source(),p.sequence,
                        received.saturating_duration_since(began).as_millis() as u64).unwrap();
                    probe_done=true;if received<qualifying_until {peer_probe_count+=1;}
                },
                Event::Report{label,kind,token,received,stamp,..} if label==A && kind=="end" && token==FAULT=>{
                    emit(&format!("FAULT_END native_ms={} renderer_ms={} sequence={}",received.saturating_duration_since(began).as_millis(),stamp.elapsed_ms,stamp.sequence));
                    fault.observe_end(received,stamp).expect("invalid actual fault end");
                },
                Event::Report{label,kind,token,received,stamp,..} if label==A && kind=="pulse" && token<100=>{
                    emit(&format!("FAULT_VIEW_PULSE token={} native_ms={} epoch={} phase={} renderer_ms={} sequence={} end_already_received={}",
                        token,received.saturating_duration_since(began).as_millis(),stamp.epoch,stamp.phase,stamp.elapsed_ms,stamp.sequence,fault.end().is_some()));
                    fault.observe_pulse(received,stamp).expect("fault view pulse failed strict timing/order proof");
                    old_pulses+=1;
                },
                _=>{},
            }
            host&&peer&&main&&probe_done
        });
        if fault.end().is_some(){break;}
        if Instant::now()<qualifying_until { count+=1; }
        peer_max=peer_max.max(latency);
        assert!(latency<=PEER_LIMIT,"peer/shell render stalled");
        thread::sleep(Duration::from_millis(60));
    }
    let end=fault.end().expect("fault did not end with actual receipt");
    let fault_duration=end.saturating_duration_since(began);
    assert!(fault_duration>=Duration::from_millis(4900) && fault_duration<=Duration::from_secs(7));
    assert!(offered && count>=12,"insufficient independent rounds during fault");
    let switched=switch_at.expect("no actual native menu input");
    assert!(switched<end && switched<qualifying_until,"native menu not delivered during qualifying fault interval");
    assert!(peer_probe_count>=3,"insufficient exact selected peer probe receipts");
    assert!(peer_input_seen.is_some_and(|at|at<end && at<qualifying_until),"no trusted actual peer key during fault");
    fault_done.send(()).map_err(|_|"fault watchdog disappeared".to_string())?;
    emit(&format!("FAULT_QUALIFIED native_ms={} rounds={} peer_shell_max_ms={} native_main_max_ms={} selected_peer_probe_count={} (recovery not yet verified)",fault_duration.as_millis(),count,peer_max.as_millis(),main_max.as_millis(),peer_probe_count));
    assert!(app.get_window(PARENT).unwrap().is_focused().map_err(|e|e.to_string())?);
    verify_embedded(&app,layout,true)?;
    // Actual application did not accept the stuck old renderer for replacement.
    // Loop has now ended; next quiescent checkpoint only after actual JS ACK.
    // Synthetic editor has no edit input or outstanding writes.
    assert!(old_pulses>0 || registry.shell_snapshot().tabs.iter().any(|t|t.id==a.document&&t.health==Health::Suspect));
    eval(&app,A,"window.fixturePulse(999)".into())?;
    recv_until(&rx,Instant::now()+Duration::from_secs(3),|e| match e {
        Event::Report{label,kind,token,received,stamp,..} if label==A && kind=="pulse" => {
            fault.observe_pulse(received,stamp).expect("post-fault pulse failed strict timing/order proof");
            token==999
        }, _=>false,
    });
    // The unsafe pre-checkpoint replacement remains blocked. On upgraded Mac
    // qualify controlled native replacement only after the original liveness
    // proof, quiescence, actual checkpoint and independent destruction receipt.
    assert_eq!(registry.preview(a.document).unwrap().snapshot.text(),"synthetic acknowledged text");
    assert_eq!(fs::read_to_string(root.join("draft")).unwrap(),"synthetic acknowledged text");
    assert_eq!(fs::read(root.join("staged.png")).unwrap().as_slice(),image);
    assert_eq!(registry.resource_status(a.document).unwrap()[0].binding,Binding::HostOwned);
    assert!(matches!(registry.reserve_transition(a.document,TransitionKind::Replace),Err(Denied::NeedsCheckpoint)));
    assert!(matches!(registry.reserve_transition(a.document,TransitionKind::Close),Err(Denied::NeedsCheckpoint)));
    assert_eq!(registry.shell_snapshot().selected,Some(b.document));
    assert_eq!(registry.shell_snapshot().tabs.len(),2);
    eval(&app,B,"window.fixturePulse(9997)".into())?;
    expect_report(&rx,B,"pulse",9997,Duration::from_secs(3));
    verify_embedded(&app,layout,true)?;
    // Preserve original liveness receipt; native lifecycle result is separate.
    emit(&format!("PASS native_gui_same_window_embedded_probe fault_ms={} rounds={} peer_shell_max_ms={} native_main_max_ms={} selected_peer_probe_count={} native_menu=true trusted_peer_key=true same_native_parent=true recovery_blocked=true journal_preserved=true resource_transfer_retained=true child_destroy_not_qualified=true",
        fault_duration.as_millis(),count,peer_max.as_millis(),main_max.as_millis(),peer_probe_count));
    #[cfg(target_os="macos")]
    qualify_native_replacement(&app,&rx,&mut registry,&a,&b,layout,&root)?;
    Ok(())
}
fn main() {
    assert_eq!(std::env::var("GE464_EMBEDDED_PROBE").as_deref(),Ok("yes"));
    let path=PathBuf::from(std::env::var_os("GE464_FIXTURE_JOURNAL").expect("unique fresh synthetic journal"));
    fs::create_dir(&path).expect("journal directory must not already exist");
    let (tx,rx)=mpsc::sync_channel(128);
    let (control_tx,control_rx)=native_control_queue();
    let reports=Reports(tx.clone(),AtomicBool::new(false),Mutex::new(HashSet::new()));
    let process_started=Instant::now();
    let bench=std::env::var("GE464_CROSSOVER_MODE").as_deref()==Ok("yes");
    let bench_cap=if bench{let cap=std::env::var("GE464_BENCH_RUN_TIMEOUT").unwrap().parse::<u64>().unwrap();assert!((60..=1200).contains(&cap));Duration::from_secs(cap)}else{TOTAL_TIMEOUT};
    if bench{emit(&format!("BENCH_PROCESS_START startup_budget_ms=120000 total_budget_ms={}",bench_cap.as_millis()))}else{emit("FIXTURE_PROCESS_START startup_budget_ms=120000 total_budget_ms=180000 fault_budget_ms=7000")}
    let (startup_done,startup_finished)=mpsc::sync_channel::<()>(1);
    thread::spawn(move||{
        if startup_finished.recv_timeout(STARTUP_TIMEOUT).is_err(){
            eprintln!("FAIL native startup watchdog (no actual fault begin)");std::process::exit(1);
        }
    });
    // Hard independent overall cap (startup and post-fault recovery included).
    thread::spawn(move||{thread::sleep(bench_cap);eprintln!("FAIL native fixture total watchdog");std::process::exit(1);});
    tauri::Builder::default().manage(reports)
        .invoke_handler(tauri::generate_handler![fixture_report])
        .setup(move |app| {
            // macOS GUI qualification uses a genuine regular .app, never an
            // agent/background application or a direct synthetic menu event.
            #[cfg(target_os="macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Regular);
            let handle=app.handle().clone();
            let shortcut=if cfg!(target_os="macos") {"Cmd+Alt+J"}else{"Ctrl+Alt+J"};
            let next=MenuItem::with_id(&handle,MENU_ID,"Select next fixture document",true,Some(shortcut))?;
            let sub=Submenu::with_items(&handle,"Fixture",true,&[&next])?;
            let menu=Menu::with_items(&handle,&[&sub])?;
            app.set_menu(menu)?;
            app.on_menu_event(move|_,event|{
                if event.id.as_ref()==MENU_ID && control_tx.try_send(NativeControl::NextTab).is_err(){
                    eprintln!("FAIL bounded native control queue");std::process::exit(1);
                }
            });
            let parent=Window::builder(&handle,PARENT).title(TITLE)
                .inner_size(960.,640.).position(10.,10.).resizable(false).visible(true).build()?;
            thread::spawn(move || {
                let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
                    if bench{return crossover::run(handle.clone(),parent,rx,path,process_started,startup_done)}
                    build_children(&handle,&parent)?;
                    emit(&format!("NATIVE_EMBEDDED_CHILDREN_CREATED process_ms={}",process_started.elapsed().as_millis()));
                    run(handle.clone(),rx,control_rx,tx,path,process_started,startup_done)
                }));
                match result {Ok(Ok(()))=>handle.exit(0),Ok(Err(e))=>{eprintln!("FAIL {e}");handle.exit(1)},Err(_)=>handle.exit(1)}
            });
            Ok(())
        }).run(tauri::generate_context!()).expect("native fixture");
}
