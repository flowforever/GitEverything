//! Standalone synthetic native GUI qualification only, never a product target.
#![allow(dead_code)]
mod host_registry;
mod fault_evidence;
use fault_evidence::{FaultEvidence,Stamp};
mod tauri_native_controls;
use host_registry::*;
use tauri_native_controls::{FixtureSeats, reserve_from_explicit_native_confirmation};
use std::{
    fs::{self, OpenOptions}, io::Write, path::PathBuf,
    sync::mpsc::{self, Receiver, SyncSender}, thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, State, WebviewWindow, WebviewWindowBuilder, WebviewUrl, WindowEvent};
use tauri::menu::{Menu, MenuItem, Submenu};

const HOST: &str = "ge-held-shell";
const A: &str = "ge-held-content-a1";
const B: &str = "ge-held-content-b1";
const A2: &str = "ge-held-content-a2";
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
    Report { label: String, kind: String, token: u64, received: Instant, stamp: Stamp },
    Destroyed(String),
    Focused(String, Instant),
    NativeTick(u64, Instant),
}
struct Reports(SyncSender<Event>);

#[tauri::command]
fn fixture_report(window: WebviewWindow, reports: State<'_, Reports>,
                  kind: String, token: u64, fault_epoch:u64, fault_phase:u8,
                  fault_elapsed_ms:u64, event_sequence:u64) -> std::result::Result<(), String> {
    let label = window.label();
    if ![HOST,A,B,A2].contains(&label)
        || !["ready","pulse","begin","end","applied"].contains(&kind.as_str()) {
        return Err("unexpected synthetic source".into());
    }
    reports.0.try_send(Event::Report {
        label: label.into(), kind, token, received: Instant::now(),
        stamp:Stamp{epoch:fault_epoch, phase:fault_phase,elapsed_ms:fault_elapsed_ms,sequence:event_sequence}
    }).map_err(|e| e.to_string())
}
fn emit(line: &str) {
    println!("{line}");
    let _ = std::io::stdout().flush();
}
fn build_window(app: &AppHandle, label: &str, title: &str, x: f64, y: f64) -> tauri::Result<WebviewWindow> {
    WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
        .title(title).inner_size(380.,250.).position(x,y).visible(true).build()
}
fn eval(app: &AppHandle, label: &str, script: String) -> std::result::Result<(), String> {
    app.get_webview_window(label).ok_or_else(|| format!("missing {label}"))?
        .eval(script).map_err(|e| e.to_string())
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
fn run(app: AppHandle, rx: Receiver<Event>, controls: NativeControlInbox,
       tx: SyncSender<Event>, root:PathBuf, process_started:Instant, startup_done:SyncSender<()>) -> std::result::Result<(), String> {
    let mut registry=Registry::default();
    let a=reg(&mut registry,1,A); let b=reg(&mut registry,2,B);
    let mut seats=FixtureSeats::default();
    seats.register(&app,a.clone())?; seats.register(&app,b.clone())?;
    // Ready events may arrive in any order; source label is injected by Tauri.
    let mut ready=std::collections::HashSet::new();
    recv_until(&rx,Instant::now()+Duration::from_secs(15),|e| {
        if let Event::Report{label,kind,token,..}=e {
            if kind=="ready" && token==0 && [HOST,A,B].contains(&label.as_str()) {ready.insert(label);}
        }
        ready.len()==3
    });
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
    #[cfg(target_os="windows")]
    app.get_webview_window(HOST).ok_or("native host missing")?.set_focus().map_err(|e|e.to_string())?;
    eval(&app,A,format!("window.fixtureFault({FAULT})"))?;
    let mut fault=None;
    recv_until(&rx,Instant::now()+Duration::from_secs(3),|e| match e {
        Event::Report{label,kind,token,received,stamp} if label==A && kind=="begin" && token==FAULT=>{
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
    let mut focus_seen=None;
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
            // Actual native show/focus/hide request, outside native callback.
            seats.apply_selection(&app,&snapshot)?;
            emit("NATIVE_MENU_OBSERVED selected=B actual_native_show_focus_hide=true");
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
                Event::Focused(label,at) if label==B && switch_at.is_some_and(|sw|at>=sw)=>focus_seen=Some(at),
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
                Event::Report{label,kind,token,received,stamp} if label==A && kind=="end" && token==FAULT=>{
                    emit(&format!("FAULT_END native_ms={} renderer_ms={} sequence={}",received.saturating_duration_since(began).as_millis(),stamp.elapsed_ms,stamp.sequence));
                    fault.observe_end(received,stamp).expect("invalid actual fault end");
                },
                Event::Report{label,kind,token,received,stamp} if label==A && kind=="pulse" && token<100=>{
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
    assert!(focus_seen.is_some_and(|at|at<end && at<qualifying_until),"no actual native Focused event for selected peer during fault");
    fault_done.send(()).map_err(|_|"fault watchdog disappeared".to_string())?;
    emit(&format!("FAULT_QUALIFIED native_ms={} rounds={} peer_shell_max_ms={} native_main_max_ms={} selected_peer_probe_count={} (recovery not yet verified)",fault_duration.as_millis(),count,peer_max.as_millis(),main_max.as_millis(),peer_probe_count));
    assert!(app.get_webview_window(B).unwrap().is_focused().map_err(|e|e.to_string())?);
    // Actual application did not accept the stuck old renderer for replacement.
    // Loop has now ended; next quiescent checkpoint only after actual JS ACK.
    // Synthetic editor has no edit input or outstanding writes.
    assert!(old_pulses>0 || registry.shell_snapshot().tabs.iter().any(|t|t.id==a.document&&t.health==Health::Suspect));
    eval(&app,A,"window.fixturePulse(999)".into())?;
    recv_until(&rx,Instant::now()+Duration::from_secs(3),|e| match e {
        Event::Report{label,kind,token,received,stamp} if label==A && kind=="pulse" => {
            fault.observe_pulse(received,stamp).expect("post-fault pulse failed strict timing/order proof");
            token==999
        }, _=>false,
    });
    registry.seal_checkpoint(&a,a.source(),1).unwrap();
    // Explicitly approved by test invocation only, never a product user action.
    assert_eq!(std::env::var("GE464_SYNTHETIC_DESTROY").as_deref(),Ok("yes"));
    let target=registry.native_decision_target(a.document).unwrap();
    let ticket=reserve_from_explicit_native_confirmation(&mut registry,&target,TransitionKind::Replace,true).unwrap().unwrap();
    let permit=registry.authorize_native_destroy(&ticket).unwrap();
    seats.request_exact_fixture_destroy(&app,permit).map_err(|(_,e)|e)?;
    let mut receipt=None;
    recv_until(&rx,Instant::now()+Duration::from_secs(4),|e|{
        if let Event::Destroyed(label)=e {if label==A{receipt=seats.observe_native_destroyed(&label);return receipt.is_some();}}
        false
    });
    let receipt=receipt.unwrap();registry.native_lost(receipt.clone()).unwrap();
    emit("NATIVE_OLD_GENERATION_DESTROYED");
    let replacement=registry.finish_replace(&ticket,&receipt,NativeSource::assigned(A2.into(),3).unwrap(),[3;16]).unwrap();
    assert_eq!(replacement.generation,2);
    // This is a worker, not a synchronous Tauri event handler (WebView2
    // creation on Windows must not run inside such a handler).
    build_window(&app,A2,"GE464 replacement document",410.,80.).map_err(|e|e.to_string())?;
    seats.register(&app,replacement.clone())?;
    expect_report(&rx,A2,"ready",0,Duration::from_secs(8));
    registry.renderer_ready(&replacement,replacement.source()).unwrap();
    assert_eq!(registry.preview(a.document).unwrap().snapshot.text(),"synthetic acknowledged text");
    assert_eq!(fs::read_to_string(root.join("draft")).unwrap(),"synthetic acknowledged text");
    assert!(matches!(registry.stage_draft_intent(&a,a.source(),1,"stale".into(),[92;16]),Err(Denied::StaleOwner)));
    eval(&app,B,"window.fixturePulse(9999)".into())?;
    expect_report(&rx,B,"pulse",9999,Duration::from_secs(3));
    eval(&app,A2,"window.fixturePulse(9998)".into())?;
    expect_report(&rx,A2,"pulse",9998,Duration::from_secs(3));
    assert_eq!(fs::read(root.join("staged.png")).unwrap().as_slice(),image);
    assert_eq!(registry.resource_status(a.document).unwrap()[0].binding,Binding::HostOwned);
    // Close is blocked until actual owned resource is settled; fixture-only
    // completion retains bytes as evidence, no user data or mutation.
    registry.seal_checkpoint(&replacement,replacement.source(),1).unwrap();
    assert!(matches!(registry.reserve_transition(a.document,TransitionKind::Close),Err(Denied::NativeOwnerStillRunning)));
    registry.native_settle(SettleReceipt{document:a.document,resource,kind:ResourceKind::StagedImage,
        receipt:[94;16],outcome:NativeOutcome::Completed}).unwrap();
    let close_target=registry.native_decision_target(a.document).unwrap();
    let close_ticket=reserve_from_explicit_native_confirmation(&mut registry,&close_target,TransitionKind::Close,true).unwrap().unwrap();
    let close_permit=registry.authorize_native_destroy(&close_ticket).unwrap();
    seats.request_exact_fixture_destroy(&app,close_permit).map_err(|(_,e)|e)?;
    let mut close_receipt=None;
    recv_until(&rx,Instant::now()+Duration::from_secs(4),|e|{
        if let Event::Destroyed(label)=e {if label==A2{close_receipt=seats.observe_native_destroyed(&label);return close_receipt.is_some();}}
        false
    });
    let close_receipt=close_receipt.unwrap();registry.native_lost(close_receipt.clone()).unwrap();
    emit("NATIVE_REPLACEMENT_DESTROYED");
    registry.finish_close(&close_ticket,&close_receipt).unwrap();
    assert_eq!(registry.shell_snapshot().selected,Some(b.document));
    assert_eq!(registry.shell_snapshot().tabs.len(),1);
    eval(&app,B,"window.fixturePulse(9997)".into())?;
    expect_report(&rx,B,"pulse",9997,Duration::from_secs(3));
    emit(&format!("PASS native_gui_same_app_separate_windows fault_ms={} rounds={} peer_shell_max_ms={} native_main_max_ms={} selected_peer_probe_count={} native_menu=true native_focus=true native_destroyed=true exact_generation=1->2 stale_owner_denied=true journal_preserved=true resource_transfer_retained=true native_close_observed=true",
        fault_duration.as_millis(),count,peer_max.as_millis(),main_max.as_millis(),peer_probe_count));
    Ok(())
}
fn main() {
    assert_eq!(std::env::var("GE464_SYNTHETIC_DESTROY").as_deref(),Ok("yes"));
    let path=PathBuf::from(std::env::var_os("GE464_FIXTURE_JOURNAL").expect("unique fresh synthetic journal"));
    fs::create_dir(&path).expect("journal directory must not already exist");
    let (tx,rx)=mpsc::sync_channel(128);
    let (control_tx,control_rx)=native_control_queue();
    let reports=Reports(tx.clone());
    let event_tx=tx.clone();
    let process_started=Instant::now();
    emit("FIXTURE_PROCESS_START startup_budget_ms=120000 total_budget_ms=180000 fault_budget_ms=7000");
    let (startup_done,startup_finished)=mpsc::sync_channel::<()>(1);
    thread::spawn(move||{
        if startup_finished.recv_timeout(STARTUP_TIMEOUT).is_err(){
            eprintln!("FAIL native startup watchdog (no actual fault begin)");std::process::exit(1);
        }
    });
    // Hard independent overall cap (startup and post-fault recovery included).
    thread::spawn(||{thread::sleep(TOTAL_TIMEOUT);eprintln!("FAIL native fixture total watchdog");std::process::exit(1);});
    tauri::Builder::default().manage(reports)
        .invoke_handler(tauri::generate_handler![fixture_report])
        .on_window_event(move |win,event| {
            let e=match event {
                WindowEvent::Destroyed=>Some(Event::Destroyed(win.label().into())),
                WindowEvent::Focused(true)=>Some(Event::Focused(win.label().into(),Instant::now())),
                _=>None,
            };
            if let Some(e)=e {if event_tx.try_send(e).is_err(){eprintln!("FAIL native event queue");std::process::exit(1);}}
        })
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
            build_window(&handle,HOST,TITLE,10.,10.)?;
            build_window(&handle,A,"GE464 fault document",410.,80.)?;
            build_window(&handle,B,"GE464 healthy document",810.,80.)?;
            emit(&format!("NATIVE_WINDOWS_CREATED process_ms={}",process_started.elapsed().as_millis()));
            thread::spawn(move || {
                let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||run(handle.clone(),rx,control_rx,tx,path,process_started,startup_done)));
                match result {Ok(Ok(()))=>handle.exit(0),Ok(Err(e))=>{eprintln!("FAIL {e}");handle.exit(1)},Err(_)=>handle.exit(1)}
            });
            Ok(())
        }).run(tauri::generate_context!()).expect("native fixture");
}
