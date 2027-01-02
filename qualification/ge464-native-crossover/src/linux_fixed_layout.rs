//! Held Linux native toolkit experiment. Tauri 2.12.2 runtime-wry 2.12.1
//! creates WindowChild in GtkBox; Wry 0.57.0 ignores absolute bounds there.
//! Preserve actual app menu, put ONLY our three verified WebView widgets in
//! one GtkFixed. Never use Wry bounds or removal as native lifetime evidence.
use crate::{embedded_geometry::{Layout,Pane,plan},emit,HOST,A,B,A2,PARENT};
use gtk::prelude::*;
use std::{cell::RefCell,sync::mpsc,thread,time::{Duration,Instant}};
use tauri::{AppHandle,Manager,Window};

type R<T>=std::result::Result<T,String>;
type Captured=Vec<(&'static str,gtk::Widget)>;
struct NativeState {
    window: gtk::ApplicationWindow,
    root: gtk::Box,
    menu: gtk::Widget,
    fixed: gtk::Fixed,
    views: Captured,
    expected: Option<Space>,
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
struct Space {
    parent_w:i32,parent_h:i32,scale:i32,
    menu_x:i32,menu_y:i32,menu_w:i32,menu_h:i32,
    fixed_x:i32,fixed_y:i32,fixed_w:i32,fixed_h:i32,
}
thread_local! {
    static CAPTURED:RefCell<Captured>=RefCell::new(Vec::new());
    static STATE:RefCell<Option<NativeState>>=RefCell::new(None);
}
fn ui<T:Send+'static>(app:&AppHandle,call:impl FnOnce()->R<T>+Send+'static)->R<T>{
    let (tx,rx)=mpsc::sync_channel(1);
    app.run_on_main_thread(move||{let _=tx.send(call());}).map_err(|e|e.to_string())?;
    rx.recv_timeout(Duration::from_secs(2)).map_err(|_|"native GTK main-thread response deadline".to_string())?
}
fn capture(app:&AppHandle)->R<()>{
    for label in [HOST,A,B] {
        let view=app.get_webview(label).ok_or("missing exact GTK child")?;
        if view.window().label()!=PARENT{return Err("wrong GTK child owner".into())}
        let (tx,rx)=mpsc::sync_channel(1);
        // Tauri documents with_webview executes on native main thread.
        view.with_webview(move|native|{
            let widget:gtk::Widget=native.inner().upcast();
            let result=CAPTURED.with(|slot|{
                let mut items=slot.borrow_mut();
                if items.iter().any(|(l,w)|*l==label||w==&widget){
                    return Err("duplicate GTK child capture".to_string())
                }
                items.push((label,widget));Ok(())
            });
            let _=tx.send(result);
        }).map_err(|e|e.to_string())?;
        rx.recv_timeout(Duration::from_secs(2)).map_err(|_|"GTK child capture deadline".to_string())??;
    }
    Ok(())
}
fn install(app:&AppHandle,parent:&Window)->R<()>{
    capture(app)?;
    let parent=parent.clone();
    ui(app,move||{
        let window=parent.gtk_window().map_err(|e|e.to_string())?;
        let root=parent.default_vbox().map_err(|e|e.to_string())?;
        let views=CAPTURED.with(|slot|std::mem::take(&mut *slot.borrow_mut()));
        if views.len()!=3{return Err("did not capture three GTK child widgets".into())}
        let root_widget:gtk::Widget=root.clone().upcast();
        let window_widget:gtk::Widget=window.clone().upcast();
        if root.parent()!=Some(window_widget.clone()){
            return Err("actual default GtkBox is not native parent content".into())
        }
        let children=root.children();
        if children.len()!=4{return Err(format!("unexpected GtkBox child count {}",children.len()))}
        for (_,widget) in &views{
            if widget.parent()!=Some(root_widget.clone()) || !children.contains(widget){
                return Err("GTK child not owned by exact default GtkBox".into())
            }
        }
        let remaining:Vec<_>=children.into_iter().filter(|w|!views.iter().any(|(_,v)|v==w)).collect();
        if remaining.len()!=1||remaining[0].type_().name()!="GtkMenuBar"{
            return Err("expected one preserved actual GtkMenuBar".into())
        }
        let menu=remaining[0].clone();
        let fixed=gtk::Fixed::new();
        fixed.set_hexpand(true);fixed.set_vexpand(true);
        // Cloned Widget handles keep each Wry-owned widget alive while moved.
        // No view is recreated, closed, or claimed destroyed here.
        for (_,widget) in &views{
            root.remove(widget);
            widget.set_size_request(1,1);
            fixed.put(widget,0,0);
        }
        root.pack_start(&fixed,true,true,0);
        fixed.show_all();
        STATE.with(|slot|{
            if slot.borrow().is_some(){return Err("GTK native layout already installed".into())}
            *slot.borrow_mut()=Some(NativeState{window,root,menu,fixed,views,expected:None});
            Ok(())
        })
    })
}
fn native_space(s:&NativeState)->R<Space>{
    let root_widget:gtk::Widget=s.root.clone().upcast();
    let fixed_widget:gtk::Widget=s.fixed.clone().upcast();
    let window_widget:gtk::Widget=s.window.clone().upcast();
    let box_children=s.root.children();
    if s.root.parent()!=Some(window_widget)||box_children.len()!=2
        || !box_children.contains(&s.menu)||!box_children.contains(&fixed_widget)
        || s.menu.parent()!=Some(root_widget.clone())||s.fixed.parent()!=Some(root_widget)
        || !s.menu.is_mapped()||!s.fixed.is_mapped() {
        return Err("native menu/fixed container ownership or mapping changed".into())
    }
    let (menu_x,menu_y)=s.menu.translate_coordinates(&s.window,0,0).ok_or("native menu coordinate translation unavailable")?;
    let (fixed_x,fixed_y)=s.fixed.translate_coordinates(&s.window,0,0).ok_or("native Fixed coordinate translation unavailable")?;
    let space=Space{parent_w:s.window.allocated_width(),parent_h:s.window.allocated_height(),
        scale:s.window.scale_factor(),menu_x,menu_y,menu_w:s.menu.allocated_width(),menu_h:s.menu.allocated_height(),
        fixed_x,fixed_y,fixed_w:s.fixed.allocated_width(),fixed_h:s.fixed.allocated_height()};
    // Actual menu and content must tile the real native client exactly;
    // the menu is not part of the child content layout.
    if space.scale<=0||space.menu_x!=0||space.menu_y!=0||space.menu_h<=0||space.fixed_x!=0
        || space.fixed_y!=space.menu_h||space.menu_w!=space.parent_w||space.fixed_w!=space.parent_w
        || space.fixed_h<=0||space.fixed_h+space.menu_h!=space.parent_h {
        return Err(format!("native GtkMenuBar/Fixed client geometry not exact: {space:?}"))
    }
    Ok(space)
}
fn physical_layout(space:Space)->R<Layout>{
    // GTK coordinates are integer logical units; derive a deterministic
    // logical tiling and convert its exact boundaries to physical pixels.
    let logical=plan(space.fixed_w as u32,space.fixed_h as u32,1.).map_err(str::to_string)?;
    let k=space.scale;
    Ok(Layout{width:logical.width*k as u32,height:logical.height*k as u32,scale:k as f64,
        panes:logical.panes.map(|p|Pane{x:p.x*k,y:p.y*k,width:p.width*k as u32,height:p.height*k as u32})})
}
fn wait_space(app:&AppHandle)->R<Space>{
    let deadline=Instant::now()+Duration::from_secs(2);
    let mut prior=None;
    loop{
        let current=ui(app,||STATE.with(|slot|native_space(slot.borrow().as_ref().ok_or("GTK state missing")?)));
        if let Ok(space)=current.as_ref(){
            if prior==Some(*space){return Ok(*space)}
            prior=Some(*space);
        }
        if Instant::now()>=deadline{return current.and_then(|_|Err("native GTK space did not stabilize".into()))}
        thread::sleep(Duration::from_millis(30));
    }
}
pub fn settle(app:&AppHandle,parent:&Window)->R<Layout>{
    install(app,parent)?;
    let space=wait_space(app)?;
    let layout=physical_layout(space)?;
    emit(&format!("GTK_NATIVE_CLIENT logical={space:?} expected_content={layout:?}"));
    // One deterministic toolkit allocation transaction, no iterative fitting.
    ui(app,move||STATE.with(|slot|{
        let mut state=slot.borrow_mut();let s=state.as_mut().ok_or("GTK state missing")?;
        if native_space(s)?!=space{return Err("GTK client changed before layout".into())}
        for (label,pane) in [HOST,A,B].into_iter().zip(layout.panes){
            let widget=&s.views.iter().find(|(l,_)|*l==label).ok_or("GTK child missing")?.1;
            let k=space.scale;
            if widget.parent()!=Some(s.fixed.clone().upcast()) {return Err("GTK child owner changed".into())}
            widget.set_size_request((pane.width/k as u32) as i32,(pane.height/k as u32) as i32);
            s.fixed.move_(widget,pane.x/k,pane.y/k);
        }
        s.expected=Some(space);
        Ok(())
    }))?;
    let deadline=Instant::now()+Duration::from_secs(2);
    loop{
        if verify(app,parent,layout,false).is_ok(){verify(app,parent,layout,true)?;return Ok(layout)}
        if Instant::now()>=deadline{return verify(app,parent,layout,true).map(|_|layout)}
        thread::sleep(Duration::from_millis(30));
    }
}
pub fn verify(app:&AppHandle,parent:&Window,expected:Layout,log:bool)->R<()>{
    let actual=parent.inner_size().map_err(|e|e.to_string())?;
    let scale=parent.scale_factor().map_err(|e|e.to_string())?;
    ui(app,move||STATE.with(|slot|{
        let state=slot.borrow();let s=state.as_ref().ok_or("GTK state missing")?;
        let space=native_space(s)?;
        if log{emit(&format!("GTK_NATIVE_CLIENT logical={space:?} tauri_client={}x{} tauri_scale={scale} expected_content={expected:?}",actual.width,actual.height));}
        if s.expected!=Some(space)||actual.width!=(space.parent_w*space.scale) as u32
            || actual.height!=(space.parent_h*space.scale) as u32||scale!=space.scale as f64
            || physical_layout(space)?!=expected{
            return Err(format!("native GTK client changed or Tauri client disagreement: {space:?}"))
        }
        let fixed_widget:gtk::Widget=s.fixed.clone().upcast();
        let children=s.fixed.children();
        if children.len()!=3{return Err("GtkFixed does not contain exactly three children".into())}
        let mut mismatch=false;
        for (label,pane) in [HOST,if s.views.iter().any(|(l,_)|*l==A2){A2}else{A},B].into_iter().zip(expected.panes){
            let widget=&s.views.iter().find(|(l,_)|*l==label).ok_or("GTK child missing")?.1;
            if !children.contains(widget)||widget.parent()!=Some(fixed_widget.clone())||!widget.is_mapped(){
                return Err("GTK child native owner/mapping changed".into())
            }
            let (x,y)=widget.translate_coordinates(&s.fixed,0,0).ok_or("GTK child content coordinate translation unavailable")?;
            let (wx,wy)=widget.translate_coordinates(&s.window,0,0).ok_or("GTK child parent coordinate translation unavailable")?;
            let k=space.scale;
            let measured=Pane{x:x*k,y:y*k,width:(widget.allocated_width()*k) as u32,height:(widget.allocated_height()*k) as u32};
            let exact=measured==pane&&wx==x+space.fixed_x&&wy==y+space.fixed_y;
            if log{emit(&format!("EMBEDDED_CHILD label={label} parent={PARENT} GTK_content_actual={measured:?} native_parent_origin=({},{}) expected={pane:?} exact={exact}",wx*k,wy*k))}
            mismatch|=!exact;
        }
        if mismatch{return Err("native GTK physical rectangles do not exactly tile actual content below menu".into())}
        Ok(())
    }))
}

#[derive(Clone,Copy)]
struct DetachReceipt { object:usize, native_signal:bool, parent_absent:bool }
pub fn retire_a(app:&AppHandle)->R<()>{
    // Read exact Wry-owned GtkWidget on native main thread and subscribe
    // before requesting Tauri close. Do not invoke GtkWidget::destroy ourselves.
    let (destroy_tx,destroy_rx)=mpsc::sync_channel::<usize>(1);
    let identity=ui(app,move||STATE.with(|slot|{
        let state=slot.borrow();let s=state.as_ref().ok_or("GTK state missing")?;
        let widget=&s.views.iter().find(|(l,_)|*l==A).ok_or("missing A")?.1;
        if widget.parent()!=Some(s.fixed.clone().upcast())||!widget.is_mapped(){
            return Err("A not exact owned, mapped GtkFixed child".into());
        }
        let identity=widget.as_ptr() as usize;
        widget.connect_destroy(move|actual|{let _=destroy_tx.try_send(actual.as_ptr() as usize);});
        Ok(identity)
    }))?;
    let view=app.get_webview(A).ok_or("missing A for close")?;
    if view.window().label()!=PARENT {return Err("A parent changed".into())}
    view.close().map_err(|e|e.to_string())?;
    // Actual native destroy signal is independent of successful close dispatch.
    let observed=destroy_rx.recv_timeout(Duration::from_secs(3))
        .map_err(|_|"A native GtkWidget destroy not observed; replacement blocked".to_string())?;
    if observed!=identity{return Err("wrong native GTK destruction signal".into())}
    let receipt=ui(app,move||STATE.with(|slot|{
        let mut state=slot.borrow_mut();let s=state.as_mut().ok_or("GTK state missing")?;
        let idx=s.views.iter().position(|(l,w)|*l==A&&w.as_ptr() as usize==identity).ok_or("A capture changed")?;
        let w=&s.views[idx].1;
        if w.parent().is_some() || s.fixed.children().contains(w) || w.is_mapped(){
            return Err("destroyed GTK A still attached or mapped; replacement blocked".into())
        }
        // Release our exact fixture-owned strong reference only after observing
        // actual native destroy+detach; no forced release of Wry-owned object.
        s.views.remove(idx);
        if s.fixed.children().len()!=2||s.views.len()!=2||!s.views.iter().all(|(_,w)|s.fixed.children().contains(w)){
            return Err("peer/shell native ownership changed".into())
        }
        Ok(DetachReceipt{object:identity,native_signal:true,parent_absent:true})
    }))?;
    if app.get_webview(A).is_some()||app.get_window(PARENT).is_none()||app.get_webview(HOST).is_none()||app.get_webview(B).is_none(){
        return Err("native registry peers not intact after GTK destruction".into())
    }
    emit(&format!("NATIVE_CHILD_DESTROYED platform=gtk exact_object={} destroy_signal={} parent_absent={}",receipt.object,receipt.native_signal,receipt.parent_absent));
    Ok(())
}
pub fn attach_a2(app:&AppHandle,layout:Layout)->R<()>{
    let view=app.get_webview(A2).ok_or("A2 missing")?;
    if view.window().label()!=PARENT{return Err("A2 wrong parent".into())}
    let (tx,rx)=mpsc::sync_channel(1);
    view.with_webview(move|native|{
        let widget:gtk::Widget=native.inner().upcast();
        let result=STATE.with(|slot|{
            let mut state=slot.borrow_mut();let s=state.as_mut().ok_or("GTK state missing")?;
            let k=s.expected.ok_or("missing initial native layout")?.scale;
            let pane=layout.panes[1];
            if widget.parent()!=Some(s.root.clone().upcast())||s.views.iter().any(|(_,w)|w==&widget)||s.views.len()!=2{
                return Err("A2 native root or distinct identity mismatch".to_string())
            }
            s.root.remove(&widget);
            widget.set_size_request((pane.width/k as u32) as i32,(pane.height/k as u32) as i32);
            s.fixed.put(&widget,pane.x/k,pane.y/k);
            widget.show_all();
            s.views.push((A2,widget));
            Ok(())
        });
        let _=tx.send(result);
    }).map_err(|e|e.to_string())?;
    rx.recv_timeout(Duration::from_secs(3)).map_err(|_|"native GTK A2 attachment deadline".to_string())??;
    let parent=app.get_window(PARENT).ok_or("parent missing")?;
    let deadline=Instant::now()+Duration::from_secs(2);
    loop{
        if verify(app,&parent,layout,false).is_ok(){return verify(app,&parent,layout,true)}
        if Instant::now()>=deadline{return verify(app,&parent,layout,true)}
        thread::sleep(Duration::from_millis(30));
    }
}
