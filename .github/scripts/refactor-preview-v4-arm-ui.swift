// Scoped external OS Accessibility only. No global input or OS policy changes.
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation
func fail(_ m:String)->Never { FileHandle.standardError.write(Data((m+"\n").utf8));exit(1) }
func require(_ c:Bool,_ m:String){if !c{fail(m)}}
guard CommandLine.arguments.count>=4 else{fail("action, bundle, exact app path required")}
let action=CommandLine.arguments[1],bundle=CommandLine.arguments[2]
let expected=URL(fileURLWithPath:CommandLine.arguments[3]).resolvingSymlinksInPath().standardizedFileURL.path
let args=Array(CommandLine.arguments.dropFirst(4))
let bins=["io.github.flowforever.gitdesktop":"gitdesktop-flowforever","io.github.flowforever.giteverything.refactor-preview":"giteverything-refactor-preview","io.github.flowforever.giteverything.refactor-preview-v4":"giteverything-refactor-preview-v4"]
guard let bin=bins[bundle] else{fail("unknown bundle")}
func owner()->NSRunningApplication{
 let a=NSRunningApplication.runningApplications(withBundleIdentifier:bundle)
 require(a.count==1,"exact unique native app isn't running")
 let p=a[0]
 require(!p.isTerminated && p.bundleURL?.resolvingSymlinksInPath().path==expected && p.executableURL?.resolvingSymlinksInPath().path==expected+"/Contents/MacOS/"+bin,"wrong native executable owner")
 require(Int(p.executableArchitecture)==0x0100000c,"actual running process not ARM64")
 return p
}
struct Window {let id:UInt32;let frame:CGRect}
func windows(_ pid:pid_t)->[Window]{
 guard let list=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] else{fail("no actual windows")}
 return list.compactMap{w in
 guard let own=w[kCGWindowOwnerPID as String] as? NSNumber,let layer=w[kCGWindowLayer as String] as? NSNumber,let id=w[kCGWindowNumber as String] as? NSNumber,let b=w[kCGWindowBounds as String] as? [String:Any],let x=b["X"] as? NSNumber,let y=b["Y"] as? NSNumber,let width=b["Width"] as? NSNumber,let height=b["Height"] as? NSNumber,own.int32Value==pid && layer.intValue==0 && width.doubleValue>200 && height.doubleValue>200 else{return nil}
 return Window(id:id.uint32Value,frame:CGRect(x:x.doubleValue,y:y.doubleValue,width:width.doubleValue,height:height.doubleValue))
 }
}
func preflight(){
 require(AXIsProcessTrusted(),"Accessibility not preauthorized; no prompt")
 require(CGPreflightScreenCaptureAccess(),"screen capture not preauthorized; no prompt")
 require(CGPreflightPostEventAccess(),"targeted keyboard events not preauthorized; no prompt")
}
if action=="preflight"{preflight();print("actual AX/screen/targeted event preauthorization");exit(0)}
if action=="absent"{require(NSRunningApplication.runningApplications(withBundleIdentifier:bundle).isEmpty,"app still running");exit(0)}
if action=="owner"{
 let p=owner(),w=windows(p.processIdentifier);require(w.count==1,"native window not uniquely visible")
 let d:[String:Any]=["pid":Int(p.processIdentifier),"window":w[0].id,"bundle":bundle,"app":expected,"executable":expected+"/Contents/MacOS/"+bin,"architecture":"arm64"]
 do{print(String(decoding:try JSONSerialization.data(withJSONObject:d,options:[.sortedKeys]),as:UTF8.self));exit(0)}catch{fail("owner receipt encoding failed")}
}
if action=="terminate"{require(owner().terminate(),"graceful terminate refused");exit(0)}
preflight();let pid=owner().processIdentifier,root=AXUIElementCreateApplication(pid)
func value(_ e:AXUIElement,_ a:String)->CFTypeRef?{
 var v:CFTypeRef?
 return AXUIElementCopyAttributeValue(e,a as CFString,&v) == .success ? v : nil
}
func ax(_ v:CFTypeRef?)->AXUIElement?{
 guard let v=v,CFGetTypeID(v)==AXUIElementGetTypeID() else{return nil}
 return v as? AXUIElement
}
func str(_ e:AXUIElement,_ a:String)->String?{value(e,a) as? String}
func owned(_ e:AXUIElement)->Bool{var p:pid_t=0;return AXUIElementGetPid(e,&p) == .success && p==pid}
func same(_ a:AXUIElement,_ b:AXUIElement)->Bool{CFEqual(a,b)}
func descendant(_ e:AXUIElement,_ ancestor:AXUIElement)->Bool{
 var current=e
 for _ in 0..<128{
  if !owned(current){return false};if same(current,ancestor){return true}
  guard let parent=ax(value(current,kAXParentAttribute)),!same(current,parent) else{return false};current=parent
 }
 return false
}
func frame(_ e:AXUIElement)->CGRect?{
 guard let p=value(e,kAXPositionAttribute),CFGetTypeID(p)==AXValueGetTypeID(),let s=value(e,kAXSizeAttribute),CFGetTypeID(s)==AXValueGetTypeID(),let pv=p as? AXValue,let sv=s as? AXValue,AXValueGetType(pv) == .cgPoint,AXValueGetType(sv) == .cgSize else{return nil}
 var pt=CGPoint.zero,sz=CGSize.zero
 guard AXValueGetValue(pv,.cgPoint,&pt),AXValueGetValue(sv,.cgSize,&sz),sz.width>0 && sz.height>0 else{return nil}
 return CGRect(origin:pt,size:sz)
}
struct Focus{let window:AXUIElement;let element:AXUIElement;let native:Window}
func current()->Focus?{
 require(owner().processIdentifier==pid && NSWorkspace.shared.frontmostApplication?.processIdentifier==pid,"exact foreground app changed")
 guard let w=ax(value(root,kAXFocusedWindowAttribute)),owned(w),str(w,kAXRoleAttribute)==kAXWindowRole,value(w,kAXMinimizedAttribute) as? Bool==false,
 let rect=frame(w),let e=ax(value(root,kAXFocusedUIElementAttribute)),descendant(e,w),let er=frame(e),rect.insetBy(dx:-1,dy:-1).contains(er) else{return nil}
 let matches=windows(pid).filter{n in abs(n.frame.minX-rect.minX)<=3 && abs(n.frame.minY-rect.minY)<=3 && abs(n.frame.width-rect.width)<=3 && abs(n.frame.height-rect.height)<=3}
 return matches.count==1 ? Focus(window:w,element:e,native:matches[0]) : nil
}
func until<T>(_ label:String,_ pred:()->T?)->T{
 let deadline=Date().addingTimeInterval(20)
 while Date()<deadline{if let v=pred(){return v};Thread.sleep(forTimeInterval:0.2)}
 fail("exact accessible evidence unavailable: "+label+" (no fallback)")
}
func focus()->Focus{until("owned focused window/object",current)}
func tree(_ scope:AXUIElement)->[AXUIElement]{
 var queue=[scope],out=[AXUIElement](),seen=Set<CFHashCode>()
 while !queue.isEmpty{let e=queue.removeFirst();if !owned(e) || !seen.insert(CFHash(e)).inserted{continue}
 out.append(e);require(out.count<=18000,"AX tree bound exceeded");queue.append(contentsOf:(value(e,kAXChildrenAttribute) as? [AXUIElement]) ?? [])}
 return out
}
func named(_ e:AXUIElement,_ n:String)->Bool{[kAXTitleAttribute,kAXDescriptionAttribute,kAXValueAttribute].contains{str(e,$0)==n}}
func visible(_ e:AXUIElement,_ s:AXUIElement,_ f:Focus)->Bool{
 guard descendant(e,s),descendant(s,f.window),let rect=frame(e),let window=frame(f.window) else{return false};return window.insetBy(dx:-1,dy:-1).contains(rect)
}
func exact(_ s:AXUIElement,_ f:Focus,_ roles:Set<String>,_ n:String)->AXUIElement?{
 let es=tree(s).filter{e in roles.contains(str(e,kAXRoleAttribute) ?? "") && named(e,n) && visible(e,s,f)}
 return es.count==1 ? es[0] : nil
}
func web(_ f:Focus)->AXUIElement?{
 let es=tree(f.window).filter{e in str(e,kAXRoleAttribute)=="AXWebArea" && visible(e,f.window,f)}
 return es.count==1 ? es[0] : nil
}
func sheet(_ f:Focus,_ title:String)->AXUIElement?{
 let rows=tree(f.window).filter{e in str(e,kAXRoleAttribute)==kAXSheetRole &&
  (str(e,kAXTitleAttribute)==title || str(e,kAXDescriptionAttribute)==title) && visible(e,f.window,f)}
 return rows.count==1 ? rows[0] : nil
}
func chooser(_ f:Focus)->AXUIElement?{sheet(f,"Choose extension directory")}
func goSheet(_ f:Focus)->AXUIElement?{sheet(f,"Go to Folder")}
func review(_ f:Focus)->AXUIElement?{
 guard let w=web(f) else{return nil}
 return exact(w,f,["AXDialog",kAXSheetRole],"Review extension before installing")
}
func details(_ f:Focus)->AXUIElement?{
 guard let w=web(f),let s=exact(w,f,[kAXGroupRole,"AXLandmarkRegion"],"Extension details"),exact(s,f,[kAXStaticTextRole,"AXHeading"],"Structured Dashboard") != nil else{return nil}
 return s
}
func key(_ code:CGKeyCode,_ flags:CGEventFlags=[],_ scope:(Focus)->AXUIElement?){
 preflight()
 let before=focus()
 guard let s=scope(before),descendant(before.element,s),visible(before.element,s,before) else{fail("keyboard target outside exact owned scope")}
 guard let down=CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:true),let up=CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:false) else{fail("targeted key unavailable")}
 down.flags=flags;up.flags=flags
 guard let next=current(),same(next.window,before.window),next.native.id==before.native.id,same(next.element,before.element) else{fail("focus changed before targeted event")}
 down.postToPid(pid)
 guard let next=current(),same(next.window,before.window),next.native.id==before.native.id else{fail("focus changed before targeted release")}
 up.postToPid(pid)
}
func press(_ label:String,_ roles:Set<String>,_ scope:(Focus)->AXUIElement?,_ extra:((AXUIElement,Focus)->Bool)?=nil){
 _=until("owned "+label){()->AXUIElement? in
 guard let f=current(),let s=scope(f),let e=exact(s,f,roles,label),value(e,kAXEnabledAttribute) as? Bool==true,extra?(s,f) ?? true else{return nil};return e}
 guard let f=current(),let s=scope(f),let e=exact(s,f,roles,label),value(e,kAXEnabledAttribute) as? Bool==true,extra?(s,f) ?? true else{fail("control changed before native press")}
 guard let last=current(),same(last.window,f.window),last.native.id==f.native.id,same(last.element,f.element),
 let currentScope=scope(last),same(currentScope,s),let target=exact(currentScope,last,roles,label),same(target,e),
 value(target,kAXEnabledAttribute) as? Bool==true,extra?(currentScope,last) ?? true else{fail("owned action target changed at dispatch")}
 require(AXUIElementPerformAction(target,kAXPressAction as CFString) == .success,"native AXPress refused")
}
func fileURL(_ e:AXUIElement)->String?{
 guard let raw=value(e,"AXURL") else{return nil}
 let u=(raw as? URL) ?? (raw as? String).flatMap{URL(string:$0)}
 guard let u=u,u.isFileURL,(u.host==nil || u.host=="" || u.host=="localhost") else{return nil}
 let canonical=u.resolvingSymlinksInPath().standardizedFileURL.path
 return canonical==u.path ? canonical : nil
}
// Unsupported is the only optional collection status. No-value, unreadable,
// malformed responses, and unowned/foreign rows are not an empty selection.
func selectionMatches(_ table:AXUIElement,_ expectedRow:AXUIElement?,_ s:AXUIElement,_ f:Focus)->Bool{
 guard visible(table,s,f) else{return false}
 var present=0
 for attribute in [kAXSelectedRowsAttribute,kAXSelectedChildrenAttribute]{
  var raw:CFTypeRef?
  let status=AXUIElementCopyAttributeValue(table,attribute as CFString,&raw)
  if status == .attributeUnsupported{continue}
  guard status == .success,let rows=raw as? [AXUIElement] else{return false}
  present+=1
  if let row=expectedRow{
   guard rows.count==1,same(rows[0],row),owned(rows[0]),visible(rows[0],table,f),
    let parent=ax(value(rows[0],kAXParentAttribute)),same(parent,table) else{return false}
  }else if !rows.isEmpty{return false}
 }
 return present>0
}
func selected(_ s:AXUIElement,_ f:Focus,_ path:String,_ expectedSheet:AXUIElement,_ expectedTable:AXUIElement,_ expectedRow:AXUIElement)->Bool{
 guard same(s,expectedSheet),let freshSheet=chooser(f),same(freshSheet,s),
  str(expectedRow,kAXRoleAttribute)==kAXRowRole,visible(expectedRow,s,f),fileURL(expectedRow)==path,
  value(expectedRow,kAXSelectedAttribute) as? Bool==true,
  let directParent=ax(value(expectedRow,kAXParentAttribute)),same(directParent,expectedTable),
  visible(directParent,s,f) else{return false}
 let tables=tree(s).filter{[kAXTableRole,kAXOutlineRole].contains(str($0,kAXRoleAttribute) ?? "")}
 guard tables.allSatisfy({visible($0,s,f)}),tables.filter({same($0,directParent)}).count==1 else{return false}
 // Every relevant visible table/outline must have readable authoritative
 // selection, and only the exact row's direct parent may report that row.
 return tables.allSatisfy{table in selectionMatches(table,same(table,directParent) ? expectedRow : nil,s,f)}
}
switch action{
case "settings":require(args.isEmpty,"unexpected args");key(43,.maskCommand,web)
case "press":
 require(args.count==2,"closed control args required")
 switch args[1]{
 case "Extensions":press("Extensions",[kAXButtonRole,kAXRadioButtonRole,"AXTab"],web)
 case "Developer mode":press("Developer mode",[kAXCheckBoxRole,"AXSwitch"],web)
 case "Install from folder":press("Install from folder",[kAXButtonRole],web)
 case "Install disabled":press("Install disabled",[kAXButtonRole],review,{s,f in exact(s,f,[kAXStaticTextRole,"AXHeading"],"Structured Dashboard") != nil})
 case "Enable","Disable":press(args[1],[kAXButtonRole],details)
 default:fail("unsupported control")
 }
case "expect":
 require(args.count==2 && args[1]=="Review extension before installing","unexpected expectation")
 _=until("exact review dialog"){()->AXUIElement? in guard let f=current(),let d=review(f),exact(d,f,[kAXStaticTextRole,"AXHeading"],"Structured Dashboard") != nil else{return nil};return d}
case "folder":
 require(args.count==1,"exact sample folder required")
 let path=URL(fileURLWithPath:args[0]).resolvingSymlinksInPath().path
 let base=URL(fileURLWithPath:ProcessInfo.processInfo.environment["GE_COEXIST_ROOT"] ?? "/nonexistent").resolvingSymlinksInPath().path
 require(path==base+"/samples/structured-dashboard","wrong sealed sample folder")
 _=until("exact extension chooser sheet"){current().flatMap(chooser)}
 key(5,[.maskCommand,.maskShift],chooser)
 let parent=URL(fileURLWithPath:path).deletingLastPathComponent().path
 _=until("owned Go to Folder text field"){()->AXUIElement? in guard let f=current(),let s=goSheet(f),visible(f.element,s,f),[kAXTextFieldRole,kAXComboBoxRole].contains(str(f.element,kAXRoleAttribute) ?? "") else{return nil};return f.element}
 guard let input=current(),let sheet=goSheet(input),visible(input.element,sheet,input),[kAXTextFieldRole,kAXComboBoxRole].contains(str(input.element,kAXRoleAttribute) ?? "") else{fail("folder input target changed")}
 require(AXUIElementSetAttributeValue(input.element,kAXValueAttribute as CFString,parent as CFString) == .success,"exact parent folder path refused")
 guard let confirmed=current(),same(input.element,confirmed.element),str(confirmed.element,kAXValueAttribute)==parent else{fail("exact folder path unconfirmed")}
 key(36,[],goSheet)
 // Only a uniquely owned selected exact absolute URL is admissible.
 // Native panels that do not expose this proof fail closed.
 func tableRow(_ f:Focus)->(AXUIElement,AXUIElement)?{
  guard let s=chooser(f) else{return nil};var a=[(AXUIElement,AXUIElement)]()
  for t in tree(s) where [kAXTableRole,kAXOutlineRole].contains(str(t,kAXRoleAttribute) ?? "") && visible(t,s,f){
   for row in tree(t) where str(row,kAXRoleAttribute)==kAXRowRole && fileURL(row)==path && visible(row,t,f){a.append((t,row))}
  };return a.count==1 ? a[0] : nil
 }
 _=until("exact native absolute file URL row"){current().flatMap(tableRow)}
 guard let f=current(),let originalSheet=chooser(f),let pair=tableRow(f),let parent=ax(value(pair.1,kAXParentAttribute)),same(parent,pair.0) else{fail("folder row direct parent changed")}
 var settable=DarwinBoolean(false)
 require(AXUIElementIsAttributeSettable(pair.0,kAXSelectedRowsAttribute as CFString,&settable) == .success && settable.boolValue,"native selected rows not available")
 guard let last=current(),same(last.window,f.window),last.native.id==f.native.id,same(last.element,f.element),
 let lastSheet=chooser(last),same(lastSheet,originalSheet),let nextPair=tableRow(last),same(nextPair.0,pair.0),same(nextPair.1,pair.1),
 let nextParent=ax(value(nextPair.1,kAXParentAttribute)),same(nextParent,nextPair.0) else{fail("exact folder selection changed before dispatch")}
 require(AXUIElementSetAttributeValue(nextPair.0,kAXSelectedRowsAttribute as CFString,[nextPair.1] as CFArray) == .success,"exact selection refused")
 press("Open",[kAXButtonRole],chooser,{s,f in selected(s,f,path,originalSheet,pair.0,pair.1)})
default:fail("unsupported action")
}
