//! Mac-only held object lifetime witness for published Tauri2.13.1,
//! runtime-wry2.14.0, Wry0.58.3; never product code.
//! Tauri with_webview supplies borrowed scoped pointers; store only native
//! zeroing Weak references on main thread. No manual retain/release.
use crate::{emit,HOST,A,B,A2,PARENT};
use objc2::{msg_send,rc::{Retained,Weak},runtime::AnyObject};
use std::{cell::RefCell,sync::mpsc,thread,time::{Duration,Instant}};
use tauri::{AppHandle,Manager};
type R<T>=std::result::Result<T,String>;
struct Witness {
    label:&'static str,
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
fn capture(app:&AppHandle,label:&'static str)->R<()>{
    let view=app.get_webview(label).ok_or("missing exact Mac child")?;
    if view.window().label()!=PARENT{return Err("wrong Mac parent label".into())}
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
            let item=Witness{label,view:Weak::new(obj),view_id:ptr(obj),manager:Weak::new(manager),manager_id:ptr(manager),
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
pub fn retire_a(app:&AppHandle)->R<()>{
    for label in [HOST,A,B]{capture(app,label)?;}
    ui(app,||WITNESSES.with(|s|{
        let list=s.borrow();if list.len()!=3{return Err("missing Mac native witness".into())}
        for w in list.iter(){live(w)?;}Ok(())
    }))?;
    let old=app.get_webview(A).ok_or("missing A for close")?;
    if old.window().label()!=PARENT{return Err("Mac A parent changed".into())}
    old.close().map_err(|e|e.to_string())?;
    // Evaluate weak nil on native event loop, no strong refs crossing ticks.
    // Superview removal alone is insufficient; shared controllers rejected
    // before close; exact old view/controller must actually be gone.
    let deadline=Instant::now()+Duration::from_secs(5);
    loop{
        let result=ui(app,||WITNESSES.with(|s|{
            let list=s.borrow();
            let a=list.iter().find(|w|w.label==A).ok_or("missing A native witness")?;
            for label in [HOST,B]{live(list.iter().find(|w|w.label==label).ok_or("missing exact Mac peer")?)?;}
            let container=a.container.load().ok_or("Mac native container destroyed")?;
            let parent=a.window.load().ok_or("Mac native parent destroyed")?;
            if retained_ptr(&container)!=a.container_id||retained_ptr(&parent)!=a.window_id{
                return Err("native container or parent changed".into())
            }
            let view_nil=a.view.load().is_none();
            let controller_nil=a.manager.load().is_none();
            let detached=!contains(&container,a.view_id)?;
            Ok((a.view_id,a.window_id,view_nil,controller_nil,detached))
        }))?;
        if result.2&&result.3&&result.4{
            if app.get_webview(A).is_some(){return Err("old renderer still registered".into())}
            // Keep old zeroing weak references until A2 is qualified. The
            // native allocator may reuse an address AFTER actual dealloc;
            // generation/lease, not numeric address alone, controls ownership.
            emit(&format!("NATIVE_CHILD_DESTROYED platform=macos exact_view=0x{:x} parent=0x{:x} weak_view_nil=true weak_controller_nil=true detached=true peers_intact=true",result.0,result.1));
            return Ok(())
        }
        if Instant::now()>=deadline{return Err(format!("Mac native lifecycle not observed; replacement blocked: view_nil={} controller_nil={} detached={}",result.2,result.3,result.4))}
        thread::sleep(Duration::from_millis(30));
    }
}
pub fn verify_recreated(app:&AppHandle)->R<()>{
    // Drop only our weak slots for A, after actual nil + detachment receipt.
    // Reuse of the preceding now-freed pointer is legal; all live identities
    // still must be distinct. No old generation is resurrected.
    ui(app,||WITNESSES.with(|s|{
        let mut list=s.borrow_mut();
        let a=list.iter().find(|w|w.label==A).ok_or("missing old weak witness")?;
        if a.view.load().is_some()||a.manager.load().is_some(){return Err("old Mac native object resurrected".into())}
        list.retain(|w|w.label!=A);Ok(())
    }))?;
    capture(app,A2)?;
    ui(app,||WITNESSES.with(|s|{
        let list=s.borrow();
        if list.len()!=3{return Err("not exactly three live Mac native witnesses".into())}
        for x in list.iter(){live(x)?;}
        let a2=list.iter().find(|w|w.label==A2).ok_or("A2 witness absent")?;
        emit(&format!("NATIVE_RECREATED_CHILD platform=macos exact_view=0x{:x} parent=0x{:x} peers_intact=true",a2.view_id,a2.window_id));Ok(())
    }))
}
