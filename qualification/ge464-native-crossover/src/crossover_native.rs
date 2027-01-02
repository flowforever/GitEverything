//! Mac-only held object lifetime witness for published Tauri2.13.1,
//! runtime-wry2.14.0, Wry0.58.3; never product code.
//! Tauri with_webview supplies borrowed scoped pointers; store only native
//! zeroing Weak references on main thread. No manual retain/release.
use crate::{emit,PARENT};
use objc2::{msg_send,rc::{Retained,Weak},runtime::{AnyObject,Bool}};
use std::{cell::RefCell,sync::mpsc,thread,time::{Duration,Instant}};
use tauri::{AppHandle,Manager};
type R<T>=std::result::Result<T,String>;
struct Witness {
    label:String,
    view:Weak<AnyObject>,view_id:usize,
    manager:Weak<AnyObject>,manager_id:usize,
    container:Weak<AnyObject>,container_id:usize,
    window:Weak<AnyObject>,window_id:usize,
}
thread_local!{static WITNESSES:RefCell<Vec<Witness>>=RefCell::new(Vec::new());}
fn ptr(obj:&AnyObject)->usize {obj as *const AnyObject as usize}
fn retained_ptr(obj:&Retained<AnyObject>)->usize {Retained::as_ptr(obj) as usize}
fn ui<T:Send+'static>(app:&AppHandle,f:impl FnOnce()->R<T>+Send+'static)->R<T>{
    let (tx,rx)=mpsc::sync_channel(1);
    app.run_on_main_thread(move||{let _=tx.send(f());}).map_err(|e|e.to_string())?;
    rx.recv_timeout(Duration::from_secs(3)).map_err(|_|"native Mac UI receipt deadline".to_string())?
}
fn superview(obj:&AnyObject)->*mut AnyObject {unsafe{msg_send![obj,superview]}}
fn window(obj:&AnyObject)->*mut AnyObject {unsafe{msg_send![obj,window]}}
fn contains(container:&AnyObject,identity:usize)->R<bool>{
    // The live container's returned autoreleased NSArray is scoped to this
    // main-thread callback. Do not dereference an old pointer after dealloc.
    let items:*mut AnyObject=unsafe{msg_send![container,subviews]};
    let items=unsafe{items.as_ref()}.ok_or("native Mac subviews unavailable")?;
    let count:usize=unsafe{msg_send![items,count]};
    if count>1000{return Err("unexpected synthetic container child count".into())}
    for i in 0..count{
        let child:*mut AnyObject=unsafe{msg_send![items,objectAtIndex:i]};
        if child as usize==identity{return Ok(true)}
    }
    Ok(false)
}
pub fn capture(app:&AppHandle,label:&str)->R<()>{
    let view=app.get_webview(label).ok_or("missing exact Mac child")?;
    if view.window().label()!=PARENT{return Err("wrong Mac parent label".into())}
    let label=label.to_owned();
    let (tx,rx)=mpsc::sync_channel(1);
    view.with_webview(move|native|{
        let result=(||{
            // Pointers borrowed ONLY during this documented main-thread
            // callback; all saved objects are zeroing Weak references.
            let obj=unsafe{(native.inner() as *const AnyObject).as_ref()}.ok_or("nil WKWebView")?;
            let manager=unsafe{(native.controller() as *const AnyObject).as_ref()}.ok_or("nil controller")?;
            let native_window=unsafe{(native.ns_window() as *const AnyObject).as_ref()}.ok_or("nil native window")?;
            let container=unsafe{superview(obj).as_ref()}.ok_or("native WKWebView unattached")?;
            if window(obj) as usize!=ptr(native_window)||!contains(container,ptr(obj))?{
                return Err("WKWebView not in actual native parent".to_string())
            }
            let item=Witness{label:label.clone(),view:Weak::new(obj),view_id:ptr(obj),manager:Weak::new(manager),manager_id:ptr(manager),
                container:Weak::new(container),container_id:ptr(container),window:Weak::new(native_window),window_id:ptr(native_window)};
            WITNESSES.with(|list|{
                let mut list=list.borrow_mut();
                // This fixture uses distinct default controllers. Do not
                // assert controller destruction while another view owns it.
                if list.iter().any(|w|w.label==label||w.view_id==item.view_id||w.manager_id==item.manager_id||w.window_id!=item.window_id){
                    return Err("Mac fixture child/controller/parent identity mismatch".to_string())
                }
                emit(&format!("MAC_NATIVE_CHILD_CAPTURED label={} exact_view=0x{:x} controller=0x{:x} native_parent=0x{:x}",label,item.view_id,item.manager_id,item.window_id));
                list.push(item);Ok(())
            })
        })();
        let _=tx.send(result);
    }).map_err(|e|e.to_string())?;
    rx.recv_timeout(Duration::from_secs(3)).map_err(|_|"Mac child capture deadline".to_string())?
}
fn live(w:&Witness)->R<()>{
    let view=w.view.load().ok_or("Mac live peer view gone")?;
    let manager=w.manager.load().ok_or("Mac live peer controller gone")?;
    let container=w.container.load().ok_or("Mac peer native container gone")?;
    let parent=w.window.load().ok_or("Mac native parent gone")?;
    if retained_ptr(&view)!=w.view_id||retained_ptr(&manager)!=w.manager_id||
        retained_ptr(&container)!=w.container_id||retained_ptr(&parent)!=w.window_id||
        superview(&view) as usize!=w.container_id||window(&view) as usize!=w.window_id||
        !contains(&container,w.view_id)? {
        return Err("Mac native peer identity/attachment changed".into())
    }
    Ok(())
}

fn hidden(w:&Witness)->R<bool>{
    let view=w.view.load().ok_or("native view gone while checking visibility")?;
    let value:Bool=unsafe{msg_send![&*view,isHiddenOrHasHiddenAncestor]};
    Ok(value.as_bool())
}
pub fn visibility(app:&AppHandle,label:&str,show:bool)->R<()>{
    let view=app.get_webview(label).ok_or("missing child for visibility")?;
    if view.window().label()!=PARENT{return Err("native child parent changed".into())}
    (if show{view.show()}else{view.hide()}).map_err(|e|e.to_string())?;
    let label=label.to_owned();
    let deadline=Instant::now()+Duration::from_secs(2);
    loop{
        let l=label.clone();
        let exact=ui(app,move||WITNESSES.with(|s|{
            let list=s.borrow();let w=list.iter().find(|w|w.label==l).ok_or("missing native visibility witness")?;
            live(w)?;Ok(hidden(w)?!=show)
        }))?;
        if exact{return Ok(())}
        if Instant::now()>=deadline{return Err("actual NSView visibility mismatch".into())}
        thread::sleep(Duration::from_millis(10));
    }
}
pub fn verify_live_set(app:&AppHandle,all:Vec<String>,visible:Vec<String>)->R<()>{
    let mut manager:Vec<_>=app.webviews().keys().cloned().collect();manager.sort();
    let mut expected=all.clone();expected.sort();
    if manager!=expected||app.windows().len()!=1{return Err("native view inventory mismatch".into())}
    ui(app,move||WITNESSES.with(|s|{
        let list=s.borrow();if list.len()!=all.len(){return Err("actual native witness inventory mismatch".into())}
        for w in list.iter(){
            live(w)?;
            if !all.contains(&w.label)||hidden(w)?==visible.contains(&w.label){return Err("actual native visibility or identity mismatch".into())}
        }
        Ok(())
    }))
}
pub fn retire(app:&AppHandle,label:&str)->R<()>{
    let l=label.to_owned();
    ui(app,move||WITNESSES.with(|s|{
        let list=s.borrow();let w=list.iter().find(|w|w.label==l).ok_or("missing exact retirement witness")?;
        live(w)
    }))?;
    let old=app.get_webview(label).ok_or("missing child for close")?;
    if old.window().label()!=PARENT{return Err("native parent changed".into())}
    old.close().map_err(|e|e.to_string())?;
    let deadline=Instant::now()+Duration::from_secs(5);
    loop{
        let l=label.to_owned();
        let result=ui(app,move||WITNESSES.with(|s|{
            let list=s.borrow();let a=list.iter().find(|w|w.label==l).ok_or("missing old weak witness")?;
            for w in list.iter().filter(|w|w.label!=l){live(w)?;}
            let container=a.container.load().ok_or("native container destroyed")?;
            let parent=a.window.load().ok_or("native parent destroyed")?;
            if retained_ptr(&container)!=a.container_id||retained_ptr(&parent)!=a.window_id{return Err("native container or parent changed".into())}
            let view_nil=a.view.load().is_none();let controller_nil=a.manager.load().is_none();
            let detached=!contains(&container,a.view_id)?;
            Ok((a.view_id,a.window_id,view_nil,controller_nil,detached))
        }))?;
        if result.2&&result.3&&result.4{
            if app.get_webview(label).is_some(){return Err("old renderer still registered".into())}
            let l=label.to_owned();
            ui(app,move||WITNESSES.with(|s|{
                let mut list=s.borrow_mut();
                let a=list.iter().find(|w|w.label==l).ok_or("missing old witness")?;
                if a.view.load().is_some()||a.manager.load().is_some(){return Err("old object resurrected".into())}
                list.retain(|w|w.label!=l);Ok(())
            }))?;
            emit(&format!("BENCH_NATIVE_DESTROY label={label} exact_view=0x{:x} parent=0x{:x} weak_view_nil=true weak_controller_nil=true detached=true peers_intact=true",result.0,result.1));
            return Ok(())
        }
        if Instant::now()>=deadline{return Err(format!("retirement blocked label={label} view_nil={} controller_nil={} detached={}",result.2,result.3,result.4))}
        thread::sleep(Duration::from_millis(20));
    }
}
