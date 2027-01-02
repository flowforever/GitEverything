//! Read-only, bounded native power policy for wallpaper motion.
//! No process launch, network, OS setting change, battery identity, or raw
//! battery level crosses IPC. Unavailable means use the UI/manual fallback.
use serde::Serialize;
use tauri::WebviewWindow;

const LOW_PERCENT:u8=20;
static POWER_QUERY:std::sync::atomic::AtomicBool=std::sync::atomic::AtomicBool::new(false);
#[derive(Debug,Serialize,PartialEq,Eq)]
#[serde(rename_all="camelCase")]
pub(crate) struct PowerPolicy{
    low_power:bool,
    available:bool,
}
fn policy(saver:Option<bool>,battery:Option<bool>)->PowerPolicy{
    PowerPolicy{low_power:saver==Some(true)||battery==Some(true),
        available:saver.is_some()||battery.is_some()}
}
fn low_capacity(current:i64,max:i64)->Option<bool>{
    if max<=0||current<0||current>max{return None}
    Some(i128::from(current)*100<=i128::from(max)*i128::from(LOW_PERCENT))
}

#[cfg(any(windows,test))]
fn windows_policy(ac:u8,battery_flag:u8,percent:u8,saver:u8)->PowerPolicy{
    let saver=match saver{0=>Some(false),1=>Some(true),_=>None};
    let battery=match ac{
        1=>Some(false),
        0=>{
            if battery_flag==255{None}
            else if battery_flag&128!=0||battery_flag&8!=0{Some(false)}
            else if battery_flag&(2|4)!=0{Some(true)}
            else if percent<=100{Some(percent<=LOW_PERCENT)}else{None}
        }
        _=>None,
    };
    policy(saver,battery)
}
#[cfg(windows)]
fn native_policy()->PowerPolicy{
    #[repr(C)]
    struct SystemPowerStatus{
        ac_line_status:u8,battery_flag:u8,battery_life_percent:u8,system_status_flag:u8,
        battery_life_time:u32,battery_full_life_time:u32,
    }
    #[link(name="kernel32")]
    extern "system"{fn GetSystemPowerStatus(status:*mut SystemPowerStatus)->i32;}
    let mut value=std::mem::MaybeUninit::<SystemPowerStatus>::uninit();
    // SAFETY: documented SYSTEM_POWER_STATUS ABI; exact writable buffer,
    // consume only when GetSystemPowerStatus reports success.
    if unsafe{GetSystemPowerStatus(value.as_mut_ptr())}==0{return policy(None,None)}
    let value=unsafe{value.assume_init()};
    windows_policy(value.ac_line_status,value.battery_flag,value.battery_life_percent,value.system_status_flag)
}

#[cfg(target_os="macos")]
mod macos{
    use super::{low_capacity,policy,PowerPolicy};
    use std::ffi::{c_char,c_void,CStr};
    type Cf=*const c_void;
    #[link(name="CoreFoundation",kind="framework")]
    extern "C"{
        fn CFRelease(value:Cf);
        fn CFGetTypeID(value:Cf)->usize;
        fn CFArrayGetTypeID()->usize;
        fn CFDictionaryGetTypeID()->usize;
        fn CFStringGetTypeID()->usize;
        fn CFNumberGetTypeID()->usize;
        fn CFArrayGetCount(array:Cf)->isize;
        fn CFArrayGetValueAtIndex(array:Cf,index:isize)->Cf;
        fn CFDictionaryGetValue(dict:Cf,key:Cf)->Cf;
        fn CFStringCreateWithCString(allocator:Cf,text:*const c_char,encoding:u32)->Cf;
        fn CFEqual(a:Cf,b:Cf)->u8;
        fn CFNumberGetValue(number:Cf,kind:isize,out:*mut c_void)->u8;
    }
    #[link(name="IOKit",kind="framework")]
    extern "C"{
        fn IOPSCopyPowerSourcesInfo()->Cf;
        fn IOPSCopyPowerSourcesList(info:Cf)->Cf;
        fn IOPSGetPowerSourceDescription(info:Cf,source:Cf)->Cf;
        fn IOPSGetProvidingPowerSourceType(info:Cf)->Cf;
    }
    // NSProcessInfo is a public Foundation API. Runtime-check the selector
    // so the same binary can run on macOS versions without Low Power Mode.
    #[link(name="Foundation",kind="framework")]
    extern "C" {}
    #[link(name="objc")]
    extern "C"{
        fn objc_getClass(name:*const c_char)->*mut c_void;
        fn sel_registerName(name:*const c_char)->*mut c_void;
        fn objc_msgSend();
    }
    struct Owned(Cf);
    impl Owned{
        fn new(value:Cf)->Option<Self>{(!value.is_null()).then_some(Self(value))}
        fn string(value:&CStr)->Option<Self>{
            // SAFETY: native allocator default, fixed NUL-terminated UTF-8.
            Self::new(unsafe{CFStringCreateWithCString(std::ptr::null(),value.as_ptr(),0x08000100)})
        }
    }
    impl Drop for Owned{
        fn drop(&mut self){
            // SAFETY: only retained Create/Copy objects are wrapped.
            unsafe{CFRelease(self.0)}
        }
    }
    fn string_is(value:Cf,expected:&CStr)->Option<bool>{
        // SAFETY: borrowed live CF values from the retained IOPS snapshot.
        if value.is_null()||unsafe{CFGetTypeID(value)!=CFStringGetTypeID()}{return None}
        let expected=Owned::string(expected)?;
        Some(unsafe{CFEqual(value,expected.0)}!=0)
    }
    fn field(dict:Cf,key:&CStr)->Option<Cf>{
        if dict.is_null()||unsafe{CFGetTypeID(dict)!=CFDictionaryGetTypeID()}{return None}
        let key=Owned::string(key)?;
        let value=unsafe{CFDictionaryGetValue(dict,key.0)};
        (!value.is_null()).then_some(value)
    }
    fn number(dict:Cf,key:&CStr)->Option<i64>{
        let value=field(dict,key)?;
        if unsafe{CFGetTypeID(value)!=CFNumberGetTypeID()}{return None}
        let mut result=0i64;
        // SAFETY: type-checked CFNumber, documented kCFNumberSInt64Type (4),
        // writable aligned i64; conversion may fail and is then unavailable.
        let ok=unsafe{CFNumberGetValue(value,4,(&mut result as *mut i64).cast())};
        (ok!=0).then_some(result)
    }
    fn battery_low()->Option<bool>{
        // SAFETY: IOPS public Copy functions own their result; borrowed
        // descriptions and source handles remain inside retained info/list.
        let info=Owned::new(unsafe{IOPSCopyPowerSourcesInfo()})?;
        let source=unsafe{IOPSGetProvidingPowerSourceType(info.0)};
        if string_is(source,c"AC Power")?{return Some(false)}
        if !string_is(source,c"Battery Power")?{return None}
        let list=Owned::new(unsafe{IOPSCopyPowerSourcesList(info.0)})?;
        if unsafe{CFGetTypeID(list.0)!=CFArrayGetTypeID()}{return None}
        let count=unsafe{CFArrayGetCount(list.0)};
        if !(0..=32).contains(&count){return None}
        let mut known=false;let mut low=false;
        for index in 0..count{
            let handle=unsafe{CFArrayGetValueAtIndex(list.0,index)};
            if handle.is_null(){continue}
            let dict=unsafe{IOPSGetPowerSourceDescription(info.0,handle)};
            if field(dict,c"Type").and_then(|v|string_is(v,c"InternalBattery"))!=Some(true){continue}
            // A snapshot with inconsistent power-source fields does not
            // manufacture a discharge reading.
            if field(dict,c"Power Source State").and_then(|v|string_is(v,c"Battery Power"))!=Some(true){continue}
            let pair=number(dict,c"Current Capacity").zip(number(dict,c"Max Capacity"));
            if let Some(is_low)=pair.and_then(|(current,max)|low_capacity(current,max)){
                known=true;low|=is_low;
            }
        }
        known.then_some(low)
    }
    type Obj=*mut c_void;
    type ObjSend=unsafe extern "C" fn(Obj,Obj)->Obj;
    type VoidSend=unsafe extern "C" fn(Obj,Obj);
    type BoolSend=unsafe extern "C" fn(Obj,Obj)->i8;
    type RespondsSend=unsafe extern "C" fn(Obj,Obj,Obj)->i8;
    fn selector(name:&CStr)->Obj{
        // SAFETY: fixed static NUL-terminated Objective-C selector names.
        unsafe{sel_registerName(name.as_ptr())}
    }
    struct Pool{value:Obj}
    impl Drop for Pool{
        fn drop(&mut self){
            // SAFETY: public NSAutoreleasePool instance and drain signature.
            let send:VoidSend=unsafe{std::mem::transmute(objc_msgSend as *const ())};
            unsafe{send(self.value,selector(c"drain"))}
        }
    }
    fn saver_enabled()->Option<bool>{
        // SAFETY: objc_msgSend is the Objective-C dispatcher; each function
        // pointer uses the documented ABI of the exact fixed selector.
        let object_send:ObjSend=unsafe{std::mem::transmute(objc_msgSend as *const ())};
        let bool_send:BoolSend=unsafe{std::mem::transmute(objc_msgSend as *const ())};
        let responds:RespondsSend=unsafe{std::mem::transmute(objc_msgSend as *const ())};
        let pool_class=unsafe{objc_getClass(c"NSAutoreleasePool".as_ptr())};
        if pool_class.is_null(){return None}
        let pool=unsafe{object_send(pool_class,selector(c"new"))};
        if pool.is_null(){return None}let _pool=Pool{value:pool};
        let class=unsafe{objc_getClass(c"NSProcessInfo".as_ptr())};
        if class.is_null(){return None}
        let info=unsafe{object_send(class,selector(c"processInfo"))};
        if info.is_null(){return None}
        let low=selector(c"isLowPowerModeEnabled");
        if unsafe{responds(info,selector(c"respondsToSelector:"),low)}==0{return None}
        Some(unsafe{bool_send(info,low)}!=0)
    }
    pub(super) fn read()->PowerPolicy{policy(saver_enabled(),battery_low())}
}
#[cfg(target_os="macos")]
fn native_policy()->PowerPolicy{macos::read()}

#[cfg(any(target_os="linux",test))]
fn linux_battery_status(status:&str,percent:&str)->Option<bool>{
    let percent=percent.parse::<u8>().ok().filter(|n|*n<=100)?;
    match status{
        "Discharging"=>Some(percent<=LOW_PERCENT),
        "Charging"|"Full"|"Not charging"=>Some(false),
        _=>None,
    }
}
#[cfg(target_os="linux")]
mod linux{
    use super::{linux_battery_status,policy,PowerPolicy};
    use std::{fs::{self,File,OpenOptions},io::Read,os::fd::AsRawFd,os::unix::fs::OpenOptionsExt,path::Path};
    const SYSFS_MAGIC:u64=0x62656572;
    fn real_sysfs(file:&File)->bool{
        let mut fs=std::mem::MaybeUninit::<libc::statfs>::uninit();
        // SAFETY: live fd, exact writable statfs buffer. Check kernel
        // filesystem identity before consuming any attribute text.
        unsafe{libc::fstatfs(file.as_raw_fd(),fs.as_mut_ptr())==0&&fs.assume_init().f_type as u64==SYSFS_MAGIC}
    }
    fn read(path:&Path,field:&str)->Option<String>{
        // Only fixed caller-internal attribute names; no renderer path.
        if !matches!(field,"type"|"scope"|"present"|"status"|"capacity"){return None}
        let file=OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC)
            .open(path.join(field)).ok()?;
        if !real_sysfs(&file)||!file.metadata().ok()?.is_file(){return None}
        let mut bytes=Vec::new();file.take(65).read_to_end(&mut bytes).ok()?;
        if bytes.len()>64{return None}
        let text=std::str::from_utf8(&bytes).ok()?.trim();
        if text.is_empty()||text.chars().any(char::is_control){return None}
        Some(text.to_owned())
    }
    fn battery_name(name:&str)->bool{
        name.strip_prefix("BAT").is_some_and(|n|!n.is_empty()&&n.len()<=3&&n.bytes().all(|b|b.is_ascii_digit()))
    }
    pub(super) fn read_policy()->PowerPolicy{
        let root=Path::new("/sys/class/power_supply");
        let Some(dir)=File::open(root).ok().filter(real_sysfs)else{return policy(None,None)};
        if !dir.metadata().is_ok_and(|m|m.is_dir()){return policy(None,None)}
        let Ok(entries)=fs::read_dir(root)else{return policy(None,None)};
        let mut known=false;let mut low=false;
        for (index,entry) in entries.enumerate(){
            if index>=32{return if low{policy(None,Some(true))}else{policy(None,None)}}
            let Ok(entry)=entry else{continue};
            let name=entry.file_name();let Some(name)=name.to_str()else{continue};
            // Kernel class entries are normally symlinks into /sys/devices.
            // Follow only that specific native structure, then prove sysfs
            // again on every bounded attribute handle.
            let Ok(path)=fs::canonicalize(entry.path())else{continue};
            if !path.starts_with("/sys/devices")||read(&path,"type").as_deref()!=Some("Battery"){continue}
            match read(&path,"scope").as_deref(){
                Some("System")=>{},
                None if battery_name(name)=>{}, // conventional internal BATn only for missing scope
                _=>continue,
            }
            if !matches!(read(&path,"present").as_deref(),None|Some("1")){continue}
            let Some(status)=read(&path,"status")else{continue};
            let Some(percent)=read(&path,"capacity")else{continue};
            if let Some(value)=linux_battery_status(&status,&percent){known=true;low|=value;}
        }
        // Kernel power_supply has no universal desktop energy-saver mode.
        // This is battery state only; manual/browser fallback remains.
        policy(None,known.then_some(low))
    }
}
#[cfg(target_os="linux")]
fn native_policy()->PowerPolicy{linux::read_policy()}
#[cfg(not(any(windows,target_os="macos",target_os="linux")))]
fn native_policy()->PowerPolicy{policy(None,None)}

#[tauri::command]
pub(crate) async fn background_media_power_policy(window:WebviewWindow)->std::result::Result<PowerPolicy,String>{
    if !super::owner(&window,false){return Err("background power policy requires the local main window".into())}
    // Native OS lookup off the async worker/UI; caller polls only while
    // wallpaper motion is selected and uses a bounded cadence.
    // Hold one slot until the actual OS call returns, even if the webview
    // drops the IPC future. A hung driver cannot create unbounded workers.
    let slot=match super::Exclusive::take(&POWER_QUERY){Ok(slot)=>slot,Err(_)=>return Ok(policy(None,None))};
    let result=tauri::async_runtime::spawn_blocking(move||{let _slot=slot;native_policy()}).await
        .map_err(|_|"background power policy unavailable")?;
    if !super::owner(&window,false){return Err("background power policy window closed".into())}
    Ok(result)
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn any_verified_saver_signal_pauses_and_missing_is_explicit(){
        assert_eq!(policy(None,None),PowerPolicy{low_power:false,available:false});
        assert_eq!(policy(Some(true),None),PowerPolicy{low_power:true,available:true});
        assert_eq!(policy(None,Some(true)),PowerPolicy{low_power:true,available:true});
        assert_eq!(policy(Some(false),Some(false)),PowerPolicy{low_power:false,available:true});
        assert_eq!(low_capacity(20,100),Some(true));assert_eq!(low_capacity(21,100),Some(false));
        assert_eq!(low_capacity(1,0),None);assert_eq!(low_capacity(101,100),None);
        assert_eq!(low_capacity(i64::MAX,i64::MAX),Some(false));
    }
    #[test]
    fn windows_saver_and_low_discharge_are_independent(){
        assert_eq!(windows_policy(1,8,10,0),policy(Some(false),Some(false)));
        assert_eq!(windows_policy(0,0,20,0),policy(Some(false),Some(true)));
        assert_eq!(windows_policy(0,4,30,0),policy(Some(false),Some(true)));
        assert_eq!(windows_policy(0,128,255,0),policy(Some(false),Some(false)));
        assert_eq!(windows_policy(255,255,255,1),policy(Some(true),None));
        assert_eq!(windows_policy(255,255,255,255),policy(None,None));
    }
    #[test]
    fn linux_only_real_discharging_capacity_pauses(){
        assert_eq!(linux_battery_status("Discharging","20"),Some(true));
        assert_eq!(linux_battery_status("Discharging","21"),Some(false));
        assert_eq!(linux_battery_status("Charging","1"),Some(false));
        assert_eq!(linux_battery_status("Unknown","1"),None);
        assert_eq!(linux_battery_status("Discharging","101"),None);
        assert_eq!(linux_battery_status("Discharging","-1"),None);
    }
}
