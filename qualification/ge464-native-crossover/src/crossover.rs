//! Held Mac-only native lifecycle crossover. Synthetic read-only docs only;
//! actual native controller request -> exact DOM receipt, not claimed UI click.
//! Native object weak nil + detachment required before reusing capacity.
use crate::{emit,eval,expect_report,recv_until,Event,PARENT,Reports};
use crate::crossover_native as native;
use crate::crossover_policy::{Pattern,Policy,target};
use std::{fs::{self,OpenOptions},io::Write,path::{Path,PathBuf},sync::mpsc::{Receiver,SyncSender},time::{Duration,Instant},thread};
use tauri::{AppHandle,Manager,Window,WebviewUrl,PhysicalPosition,PhysicalSize};
use tauri::webview::WebviewBuilder;
type R<T>=std::result::Result<T,String>;
pub const SHELL:&str="ge-bench-shell";
pub fn label_valid(label:&str)->bool{
    if label==SHELL{return true}
    let Some(rest)=label.strip_prefix("ge-bench-doc-") else{return false};
    let Some((d,g))=rest.split_once("-g") else{return false};
    let Ok(doc)=d.parse::<u32>() else{return false};
    let Ok(gen)=g.parse::<u32>() else{return false};
    doc<20&&gen>0&&gen<=101&&label==format!("ge-bench-doc-{doc}-g{gen}")
}
#[derive(Clone,Copy)]
struct Config { warm:bool,docs:u32,steps:u32,idle:u32,pattern:Pattern }
fn number(name:&str,lo:u32,hi:u32)->R<u32>{
    let n=std::env::var(name).map_err(|_|format!("missing {name}"))?.parse::<u32>().map_err(|_|format!("invalid {name}"))?;
    if n<lo||n>hi{return Err(format!("out of range {name}"))}Ok(n)
}
fn config()->R<Config>{
    let warm=number("GE464_BENCH_WARM",0,1)?==1;
    let docs=number("GE464_BENCH_DOCS",1,20)?;
    let steps=number("GE464_BENCH_STEPS",0,100)?;
    let idle=number("GE464_BENCH_IDLE",1,120)?;
    let pattern=match std::env::var("GE464_BENCH_PATTERN").as_deref(){
        Ok("locality")=>Pattern::Locality,Ok("roundrobin")=>Pattern::RoundRobin,Ok("idle")=>Pattern::Idle,
        _=>return Err("invalid pattern".into())
    };
    if (pattern==Pattern::Idle)!=(steps==0)||pattern!=Pattern::Idle&&docs<2{return Err("invalid scenario".into())}
    Ok(Config{warm,docs,steps,idle,pattern})
}
fn proof(doc:u32)->String{
    format!("draft-{doc}-v1|file-{doc}.ts@revision-1|doc-{doc} line-0|doc-{doc} line-1999")
}
fn scroll(doc:u32)->u32 {123+doc*7}
struct Lease{doc:u32,gen:u32,label:String,sealed:bool}
struct Bench<'a>{
    app:&'a AppHandle,parent:&'a Window,rx:&'a Receiver<Event>,root:&'a Path,
    gens:Vec<u32>,seq:u64,creates:u32,destroys:u32,hits:u32,max_live:usize,
    width:u32,height:u32,header:u32,capacity:bool,
}
impl Bench<'_>{
    fn token(&mut self)->u64{self.seq+=1;self.seq}
    fn pulse_shell(&mut self)->R<()>{
        let t=self.token();eval(self.app,SHELL,format!("window.crossPulse({t})"))?;
        expect_report(self.rx,SHELL,"bench_pulse",t,Duration::from_millis(350));Ok(())
    }
    fn exact_geometry(&self,label:&str,shell:bool)->R<()>{
        let view=self.app.get_webview(label).ok_or("missing native bench child")?;
        if view.window().label()!=PARENT{return Err("benchmark child parent changed".into())}
        let p=view.position().map_err(|e|e.to_string())?;
        let s=view.size().map_err(|e|e.to_string())?;
        let (y,h)=if shell{(0,self.header)}else{(self.header,self.height-self.header)};
        if p.x!=0||p.y!=y as i32||s.width!=self.width||s.height!=h{return Err(format!("actual native bench bounds mismatch {label}: {p:?} {s:?}"))}
        Ok(())
    }
    fn expect_state(&self,l:&Lease,kind:&str,t:u64){
        recv_until(self.rx,Instant::now()+Duration::from_secs(5),|event|match event{
            Event::Report{label,kind:k,token,checkpoint_text,checkpoint_scroll,..} if label==l.label&&k==kind&&token==t=>{
                assert_eq!(checkpoint_text.as_deref(),Some(proof(l.doc).as_str()));
                assert_eq!(checkpoint_scroll,Some(scroll(l.doc)));true
            },_=>false
        });
    }
    fn verify_checkpoint(&self,doc:u32)->R<()>{
        let actual=fs::read_to_string(self.root.join(format!("doc-{doc}.checkpoint"))).map_err(|e|e.to_string())?;
        if actual!=format!("{}\n{}\n",proof(doc),scroll(doc)){return Err("durable checkpoint mismatch".into())}Ok(())
    }
    fn checkpoint(&mut self,l:&mut Lease)->R<()>{
        if l.sealed{return Err("duplicate live selection checkpoint".into())}
        let t=self.token();eval(self.app,&l.label,format!("window.crossRead({t},'bench_checkpoint')"))?;
        self.expect_state(l,"bench_checkpoint",t);
        let path=self.root.join(format!("doc-{}.checkpoint",l.doc));
        let tmp=self.root.join(format!("doc-{}.tmp",l.doc));
        let mut f=OpenOptions::new().create_new(true).write(true).open(&tmp).map_err(|e|e.to_string())?;
        write!(f,"{}\n{}\n",proof(l.doc),scroll(l.doc)).map_err(|e|e.to_string())?;
        f.sync_all().map_err(|e|e.to_string())?;drop(f);
        fs::rename(&tmp,&path).map_err(|e|e.to_string())?;
        fs::File::open(self.root).and_then(|f|f.sync_all()).map_err(|e|e.to_string())?;
        self.verify_checkpoint(l.doc)?;l.sealed=true;
        emit(&format!("BENCH_CHECKPOINT doc={} gen={} label={} token={} state_verified=true durable=true",l.doc,l.gen,l.label,t));Ok(())
    }
    fn create(&mut self,doc:u32)->R<Lease>{
        if self.app.webviews().len()>1+self.capacity as usize{return Err("transient native content capacity exceeded before create".into())}
        if self.gens[doc as usize]>0{self.verify_checkpoint(doc)?}
        self.gens[doc as usize]+=1;let gen=self.gens[doc as usize];
        let label=format!("ge-bench-doc-{doc}-g{gen}");
        if !label_valid(&label){return Err("invalid benchmark lease".into())}
        // No native stale lease recreation. Same deterministic read-only
        // synthetic state, ephemeral data store in both policies.
        if self.app.state::<Reports>().2.lock().unwrap().contains(&label){return Err("generation resurrected".into())}
        self.parent.add_child(WebviewBuilder::new(label.clone(),WebviewUrl::App("crossover.html".into())).incognito(true),
            PhysicalPosition::new(0,self.header as i32),PhysicalSize::new(self.width,self.height-self.header)).map_err(|e|e.to_string())?;
        expect_report(self.rx,&label,"bench_ready",0,Duration::from_secs(15));
        native::capture(self.app,&label)?;
        native::visibility(self.app,&label,true)?;
        self.exact_geometry(&label,false)?;
        let l=Lease{doc,gen,label,sealed:false};
        let t=self.token();eval(self.app,&l.label,format!("window.crossConfigure({t},{doc},{})",scroll(doc)))?;
        self.expect_state(&l,"bench_applied",t);
        self.creates+=1;
        emit(&format!("BENCH_DOC_READY doc={} gen={} label={} token={} state_verified=true",l.doc,l.gen,l.label,t));
        Ok(l)
    }
    fn retire(&mut self,l:Lease)->R<()>{
        if !l.sealed{return Err("uncheckpointed retirement blocked".into())}
        self.verify_checkpoint(l.doc)?;
        let reports=self.app.state::<Reports>();
        if !reports.2.lock().unwrap().insert(l.label.clone()){return Err("duplicate source fence".into())}
        // Native close success is insufficient. Real weak nil + native
        // detachment required, else no new child/capacity credit.
        emit(&format!("BENCH_FENCE label={} old_source_fenced=true",l.label));
        native::retire(self.app,&l.label)?;
        if !reports.2.lock().unwrap().contains(&l.label){return Err("old native source not fenced".into())}
        self.destroys+=1;Ok(())
    }
    fn live(&mut self,active:Option<&Lease>,warm:Option<&Lease>)->R<()>{
        let mut all=vec![SHELL.to_owned()];let mut visible=all.clone();
        if let Some(a)=active{all.push(a.label.clone());visible.push(a.label.clone());self.exact_geometry(&a.label,false)?}
        if let Some(w)=warm{if !w.sealed{return Err("warm must preserve acknowledged state".into())}all.push(w.label.clone());self.exact_geometry(&w.label,false)?}
        self.exact_geometry(SHELL,true)?;
        native::verify_live_set(self.app,all.clone(),visible)?;
        self.max_live=self.max_live.max(all.len()-1);Ok(())
    }
}
pub fn run(app:AppHandle,parent:Window,rx:Receiver<Event>,root:PathBuf,started:Instant,startup_done:SyncSender<()>)->R<()>{
    let cfg=config()?;
    let actual=crate::stable_layout(&parent)?;
    let header=actual.height/4;
    if actual.width<600||actual.height<500{return Err("native parent too small".into())}
    parent.add_child(WebviewBuilder::new(SHELL,WebviewUrl::App("crossover.html".into())).incognito(true),
        PhysicalPosition::new(0,0),PhysicalSize::new(actual.width,header)).map_err(|e|e.to_string())?;
    expect_report(&rx,SHELL,"bench_ready",0,Duration::from_secs(15));
    native::capture(&app,SHELL)?;
    let mut state=Bench{app:&app,parent:&parent,rx:&rx,root:&root,gens:vec![0;cfg.docs as usize],seq:1000,creates:0,destroys:0,hits:0,max_live:0,width:actual.width,height:actual.height,header,capacity:cfg.warm};
    let t=state.token();
    eval(&app,SHELL,format!("window.crossShell({t},{})",cfg.docs))?;
    expect_report(&rx,SHELL,"bench_shell_ready",t,Duration::from_secs(5));
    let mut active=state.create(0)?;
    let mut warm:Option<Lease>=None;
    let mut model=Policy::new(cfg.warm);
    state.live(Some(&active),None)?;
    startup_done.send(()).map_err(|_|"startup watchdog missing".to_string())?;
    emit(&format!("BENCH_READY policy={} pattern={:?} docs={} steps={} native_ms={}",cfg.warm as u8,cfg.pattern,cfg.docs,cfg.steps,started.elapsed().as_millis()));
    emit("BENCH_PHASE idle");
    thread::sleep(Duration::from_secs(cfg.idle as u64));
    emit("BENCH_PHASE switches");
    for index in 0..cfg.steps{
        let doc=target(cfg.pattern,cfg.docs,index);
        if doc==active.doc{return Err("no-op selection in benchmark".into())}
        let start=Instant::now();
        let (tick,ack)=mpsc_tick(&app)?;
        let control_ms=tick.saturating_duration_since(start).as_secs_f64()*1000.;
        if !ack{return Err("host native control tick missing".into())}
        state.checkpoint(&mut active)?;
        let checkpoint_ms=start.elapsed().as_secs_f64()*1000.;
        let hit=warm.as_ref().is_some_and(|w|w.doc==doc);
        if hit!=model.step(doc){return Err("actual lease hit differs from policy model".into())}
        if hit{
            let mut next=warm.take().unwrap();
            if !cfg.warm||!next.sealed{return Err("invalid warm lease reuse".into())}
            native::visibility(&app,&active.label,false)?;
            native::visibility(&app,&next.label,true)?;
            let token=state.token();
            eval(&app,&next.label,format!("window.crossRead({token},'bench_resumed')"))?;
            state.expect_state(&next,"bench_resumed",token);
            emit(&format!("BENCH_DOC_RESUMED doc={} gen={} label={} token={} state_verified=true",next.doc,next.gen,next.label,token));
            next.sealed=false;warm=Some(active);active=next;state.hits+=1;
        }else{
            if let Some(old)=warm.take(){state.retire(old)?;}
            if cfg.warm{native::visibility(&app,&active.label,false)?;warm=Some(active);}else{state.retire(active)?;}
            active=state.create(doc)?;
        }
        // Correct selected file/state receipt is already real. Timing ends
        // here; real shell pulse/geometry checks follow independently.
        let elapsed=start.elapsed().as_secs_f64()*1000.;
        state.live(Some(&active),warm.as_ref())?;
        if active.doc!=model.active||warm.as_ref().map(|w|w.doc)!=model.warm||state.creates!=model.creates||state.destroys!=model.destroys||state.hits!=model.hits{return Err("actual native policy divergence".into())}
        state.pulse_shell()?;
        emit(&format!("BENCH_SWITCH index={} doc={} gen={} hit={} ready_ms={:.3} control_ms={:.3} checkpoint_ms={:.3} creates={} destroys={} live={}",index,doc,active.gen,hit,elapsed,control_ms,checkpoint_ms,state.creates,state.destroys,1+warm.is_some() as usize));
    }
    let expected=if cfg.warm&&(cfg.pattern==Pattern::Locality||cfg.pattern==Pattern::RoundRobin&&cfg.docs==2){cfg.steps.saturating_sub(1)}else{0};
    if state.hits!=expected||state.max_live>(1+cfg.warm as usize){return Err("warm crossover policy/actual capacity mismatch".into())}
    emit("BENCH_PHASE post_switch_idle");
    thread::sleep(Duration::from_secs(cfg.idle as u64));
    state.checkpoint(&mut active)?;state.retire(active)?;
    if let Some(w)=warm{state.retire(w)?}
    state.live(None,None)?;
    state.pulse_shell()?;
    model.finish();
    if state.creates!=state.destroys||state.destroys!=model.destroys{return Err("unbalanced genuine native child lifetime".into())}
    emit("BENCH_PHASE reclaim");
    thread::sleep(Duration::from_secs(cfg.idle as u64));
    state.pulse_shell()?;
    emit(&format!("BENCH_PASS policy={} pattern={:?} docs={} switches={} hit={} creates={} destroys={} max_content_live={} final_content_live=0",cfg.warm as u8,cfg.pattern,cfg.docs,cfg.steps,state.hits,state.creates,state.destroys,state.max_live));
    Ok(())
}
fn mpsc_tick(app:&AppHandle)->R<(Instant,bool)>{
    let (tx,rx)=std::sync::mpsc::sync_channel(1);
    app.run_on_main_thread(move||{let _=tx.send(Instant::now());}).map_err(|e|e.to_string())?;
    let at=rx.recv_timeout(Duration::from_millis(350)).map_err(|_|"actual host native tick deadline".to_string())?;
    Ok((at,true))
}
