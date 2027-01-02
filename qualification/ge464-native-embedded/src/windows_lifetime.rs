//! Held synthetic Windows child lifetime qualification only.
//! Wry 0.57.0 controller ParentWindow is its owned WRY_WEBVIEW container;
//! Drop calls controller.Close + DestroyWindow(exact HWND). Observe actual
//! invalidation before new view creation; no direct destruction or process kill.
use crate::{emit,HOST,A,B,A2,PARENT};
use std::{sync::mpsc,thread,time::{Duration,Instant}};
use tauri::{AppHandle,Manager};
type R<T>=std::result::Result<T,String>;
#[link(name="user32")]
extern "system" {
    fn IsWindow(hwnd:isize)->i32;
    fn GetParent(hwnd:isize)->isize;
    fn GetWindowThreadProcessId(hwnd:isize,pid:*mut u32)->u32;
    fn GetClassNameW(hwnd:isize,name:*mut u16,max:i32)->i32;
}
fn parent(app:&AppHandle)->R<isize>{
    let w=app.get_window(PARENT).ok_or("missing native parent")?;
    let hwnd=w.hwnd().map_err(|e|e.to_string())?.0 as isize;
    if hwnd==0||unsafe{IsWindow(hwnd)}==0{return Err("native parent HWND invalid".into())}
    Ok(hwnd)
}
fn validate(hwnd:isize,host:isize)->R<()>{
    if hwnd==0||hwnd==host||unsafe{IsWindow(hwnd)}==0||unsafe{GetParent(hwnd)}!=host{
        return Err("child HWND not direct exact live parent".into())
    }
    let (mut pid,mut name)=(0,[0u16;64]);
    let tid=unsafe{GetWindowThreadProcessId(hwnd,&mut pid)};
    let mut host_pid=0;
    let host_tid=unsafe{GetWindowThreadProcessId(host,&mut host_pid)};
    let count=unsafe{GetClassNameW(hwnd,name.as_mut_ptr(),name.len() as i32)};
    if tid==0||tid!=host_tid||pid!=std::process::id()||pid!=host_pid||count<=0
        || String::from_utf16_lossy(&name[..count as usize])!="WRY_WEBVIEW"{
        return Err("wrong native child HWND owner/thread/class".into())
    }
    Ok(())
}
fn capture(app:&AppHandle,label:&'static str,host:isize)->R<isize>{
    let view=app.get_webview(label).ok_or("missing native child")?;
    if view.window().label()!=PARENT{return Err("wrong child parent label".into())}
    let (tx,rx)=mpsc::sync_channel(1);
    view.with_webview(move|native|{
        let result=(||{
            let controller=native.controller();
            let mut hwnd=Default::default();
            unsafe{controller.ParentWindow(&mut hwnd)}.map_err(|e|e.to_string())?;
            let value=hwnd.0 as isize;
            validate(value,host)?;
            Ok(value)
        })();
        let _=tx.send(result);
    }).map_err(|e|e.to_string())?;
    rx.recv_timeout(Duration::from_secs(3)).map_err(|_|"native HWND capture deadline".to_string())?
}
pub fn retire_a(app:&AppHandle)->R<()>{
    let host=parent(app)?;
    let old=capture(app,A,host)?;
    let shell=capture(app,HOST,host)?;
    let peer=capture(app,B,host)?;
    if old==shell||old==peer||shell==peer{return Err("native child identity not distinct".into())}
    app.get_webview(A).ok_or("A missing at close")?.close().map_err(|e|e.to_string())?;
    let deadline=Instant::now()+Duration::from_secs(3);
    // Native Win32 observation independent of Tauri map/close return.
    while unsafe{IsWindow(old)}!=0{
        if Instant::now()>=deadline{return Err("native A HWND destruction not observed; replacement blocked".into())}
        thread::sleep(Duration::from_millis(15));
    }
    if parent(app)?!=host||capture(app,HOST,host)?!=shell||capture(app,B,host)?!=peer{
        return Err("native host or peer HWND changed".into())
    }
    if app.get_webview(A).is_some(){return Err("old renderer still registered".into())}
    emit(&format!("NATIVE_CHILD_DESTROYED platform=win32 exact_HWND=0x{old:x} IsWindow=false parent=0x{host:x} peers_intact=true"));
    Ok(())
}
pub fn verify_recreated(app:&AppHandle)->R<()>{
    let host=parent(app)?;
    let a2=capture(app,A2,host)?;
    if [capture(app,HOST,host)?,capture(app,B,host)?].contains(&a2){
        return Err("replacement not distinct native child".into())
    }
    emit(&format!("NATIVE_RECREATED_CHILD platform=win32 exact_HWND=0x{a2:x} parent=0x{host:x}"));
    Ok(())
}
