//! Synthetic held embedded layout: derive exact integer physical rectangles
//! from the actual native parent client dimensions, never requested logical
//! window size. All three rectangles tile the exact client with no overlap.
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub struct Pane { pub x:i32,pub y:i32,pub width:u32,pub height:u32 }
#[derive(Clone,Copy,Debug,PartialEq)]
pub struct Layout { pub width:u32,pub height:u32,pub scale:f64,pub panes:[Pane;3] }
pub fn plan(width:u32,height:u32,scale:f64)->Result<Layout,&'static str>{
    if !scale.is_finite() || scale<=0. || (width as f64)<640.*scale || (height as f64)<500.*scale
        || width>i32::MAX as u32 || height>i32::MAX as u32 {
        return Err("actual client size is too small for three synthetic panes");
    }
    // A substantial shell band avoids GTK natural minimum allocation.
    // Use integer physical boundaries; odd pixels assigned deterministically.
    let top=((height as u64*2)/5) as u32;
    let left=width/2;
    Ok(Layout{width,height,scale,panes:[
        Pane{x:0,y:0,width,height:top},
        Pane{x:0,y:top as i32,width:left,height:height-top},
        Pane{x:left as i32,y:top as i32,width:width-left,height:height-top},
    ]})
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test] fn actual_windows_client_not_requested_window_size(){
        let p=plan(1189,767,1.25).unwrap();
        assert_eq!(p.panes[0],Pane{x:0,y:0,width:1189,height:306});
        assert_eq!(p.panes[1],Pane{x:0,y:306,width:594,height:461});
        assert_eq!(p.panes[2],Pane{x:594,y:306,width:595,height:461});
    }
    #[test] fn actual_native_client_exact_nonoverlap_full_coverage(){
        for (w,h,s) in [(960,640,1.),(961,619,1.),(1918,1280,2.),(1281,800,1.25)]{
            let p=plan(w,h,s).unwrap();
            let [shell,a,b]=p.panes;
            assert_eq!(shell.width,w);
            assert_eq!(shell.height as i32,a.y);assert_eq!(a.y,b.y);
            assert_eq!(a.width as i32,b.x);
            assert_eq!(a.width+b.width,w);assert_eq!(a.height,b.height);
            assert_eq!(shell.height+a.height,h);
        }
    }
    #[test] fn linux_measured_content_excludes_actual_native_menu_band(){
        let content=plan(960,615,1.).unwrap();
        assert_eq!(content.panes[0],Pane{x:0,y:0,width:960,height:246});
        assert_eq!(content.panes[1],Pane{x:0,y:246,width:480,height:369});
        assert_eq!(content.panes[2],Pane{x:480,y:246,width:480,height:369});
        assert_eq!(content.height+25,640);
    }
    #[test] fn rejects_tiny_or_invalid_client(){
        assert!(plan(100,100,1.).is_err());
        assert!(plan(960,640,f64::NAN).is_err());
        assert!(plan(960,640,0.).is_err());
    }
}
