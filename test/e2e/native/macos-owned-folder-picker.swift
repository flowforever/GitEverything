// Hosted exact owned NSOpenPanel only; no TCC request, global input or activation.
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation
func fail(_ s:String)->Never{FileHandle.standardError.write(Data(("Mac picker blocked: "+s+"\n").utf8));exit(1)}
func need(_ b:Bool,_ s:String){if !b{fail(s)}}
func canonical(_ p:String)->String{URL(fileURLWithPath:p).standardizedFileURL.resolvingSymlinksInPath().path}
let e=ProcessInfo.processInfo.environment
guard e["GITHUB_ACTIONS"]=="true",e["RUNNER_ENVIRONMENT"]=="github-hosted",e["RUNNER_OS"]=="macOS",
 e["GITHUB_REPOSITORY"]=="flowforever/GitEverything",e["GITHUB_REF"]=="refs/heads/test/e2e-native-functional-frozen",e["GITHUB_EVENT_NAME"]=="workflow_dispatch",
 e["GE_FROZEN_DESKTOP_SCENARIO"]=="desktop-repo-ingress-macos",e["GE_NATIVE_DESKTOP_GIT_SCENARIO"]=="desktop-repo-ingress-macos",e["GE_FROZEN_DESKTOP_RUNTIME"]=="1",
 CommandLine.arguments.count==2,let raw=e["GE_NATIVE_PID"],let pid=Int32(raw),pid>1,let root=e["GE_NATIVE_DIR"],let temp=e["RUNNER_TEMP"],let repo=e["GE_NATIVE_REPO"],let bin=e["GE_NATIVE_BIN"],
 canonical(root)==root,URL(fileURLWithPath:root).deletingLastPathComponent().path==canonical(temp),
 URL(fileURLWithPath:root).lastPathComponent.range(of:"^ge-native-mac\\.[A-Za-z0-9]{6}$",options:.regularExpression) != nil,
 repo==root+"/home/FixtureCheckout",canonical(repo)==repo,canonical(repo+"/.git")==repo+"/.git",FileManager.default.fileExists(atPath:repo+"/.git"),
 bin==root+"/gitdesktop",canonical(bin)==bin,e["GE_NATIVE_PROFILE"]==root+"/profile",FileManager.default.isExecutableFile(atPath:bin)
 else{fail("exact isolated fixture required")}
let mode=CommandLine.arguments[1]
need(["open-cancel","open-invalid","open-valid","scan-cancel","scan-select","scan-rescan"].contains(mode),"unapproved chooser mode")
let scan=mode.hasPrefix("scan-"),cancel=mode.hasSuffix("-cancel")
let title=scan ? "Choose a folder to scan for Git repositories" : "Open repository"
let target=scan ? root+"/home/FixtureScanParent" : (mode=="open-invalid" ? root+"/home/FixtureNonRepository" : repo)
if !cancel{var dir:ObjCBool=false;need(canonical(target)==target&&FileManager.default.fileExists(atPath:target,isDirectory:&dir)&&dir.boolValue,"wrong fixture target")}
func foreground(){
 guard let a=NSRunningApplication(processIdentifier:pid),!a.isTerminated,let exe=a.executableURL,canonical(exe.path)==bin,
 NSWorkspace.shared.frontmostApplication?.processIdentifier==pid else{fail("exact fixture not already foreground")}
 need(AXIsProcessTrusted() && CGPreflightPostEventAccess(),"current helper has no existing AX/event grant")
}
foreground()
let app=AXUIElementCreateApplication(pid)
func own(_ n:AXUIElement)->Bool{var owner:pid_t=0;return AXUIElementGetPid(n,&owner) == .success && owner==pid}
func attr(_ n:AXUIElement,_ key:String)->CFTypeRef?{guard own(n) else{return nil};var v:CFTypeRef?;return AXUIElementCopyAttributeValue(n,key as CFString,&v) == .success ? v:nil}
func str(_ n:AXUIElement,_ key:String)->String?{attr(n,key) as? String}
func element(_ raw:CFTypeRef?)->AXUIElement?{guard let v=raw,CFGetTypeID(v)==AXUIElementGetTypeID() else{return nil};let n=v as! AXUIElement;return own(n) ? n:nil}
func descendants(_ nodes:[AXUIElement],_ maxDepth:Int=4)->[AXUIElement]{
 var out:[AXUIElement]=[]
 func visit(_ n:AXUIElement,_ depth:Int){
  need(own(n)&&out.count<100,"foreign or oversized owned AX modal tree")
  if out.contains(where:{CFEqual($0,n)}){return}
  out.append(n)
  if depth<maxDepth,let kids=attr(n,kAXChildrenAttribute as String) as? [AXUIElement]{need(kids.count<=32,"oversized owned AX children");for child in kids{visit(child,depth+1)}}
 }
 for n in nodes{visit(n,0)};return out
}
func ownedWindows()->[AXUIElement]{foreground();guard let wins=attr(app,kAXWindowsAttribute as String) as? [AXUIElement],wins.count>0,wins.count<=3,wins.allSatisfy(own) else{fail("no bounded owned AX window")};return wins}
func modal()->AXUIElement?{
 let matches=descendants(ownedWindows(),2).filter{
  let role=str($0,kAXRoleAttribute as String) ?? "",sub=str($0,kAXSubroleAttribute as String) ?? ""
  return (role=="AXSheet"||role=="AXDialog"||(role=="AXWindow"&&sub=="AXDialog"))&&(str($0,kAXTitleAttribute as String)==title||str($0,kAXDescriptionAttribute as String)==title)
 }
 need(matches.count<=1,"ambiguous exact chooser");return matches.first
}
func poll<T>(_ label:String,_ read:()->T?)->T{let end=Date().addingTimeInterval(12);while Date()<end{if let v=read(){return v};usleep(100_000)};fail(label)}
let panel=poll("exact owned chooser title/role unavailable"){modal()}
func samePanel()->AXUIElement{guard let n=modal(),CFEqual(n,panel) else{fail("exact chooser changed")};return n}
func button(_ label:String,_ owner:AXUIElement)->AXUIElement{
 let b=descendants([owner]).filter{str($0,kAXRoleAttribute as String)=="AXButton"&&str($0,kAXTitleAttribute as String)==label&&(attr($0,kAXEnabledAttribute as String) as? Bool)==true}
 guard b.count==1 else{fail("exact enabled chooser button unavailable")};return b[0]
}
func press(_ n:AXUIElement){foreground();need(own(n)&&AXUIElementPerformAction(n,kAXPressAction as CFString) == .success,"exact owned AX press refused")}
func key(_ code:CGKeyCode,_ flags:CGEventFlags=[]){foreground();guard let d=CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:true),let u=CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:false) else{fail("native event unavailable")};d.flags=flags;u.flags=flags;d.postToPid(pid);u.postToPid(pid)}
func gotoField()->AXUIElement?{
 let sheets=descendants([samePanel()],3).filter{str($0,kAXRoleAttribute as String)=="AXSheet"&&["Go to Folder","Go to the folder:"].contains(str($0,kAXTitleAttribute as String) ?? str($0,kAXDescriptionAttribute as String) ?? "")}
 need(sheets.count<=1,"ambiguous Go to Folder")
 guard let sheet=sheets.first,let field=element(attr(app,kAXFocusedUIElementAttribute as String)),str(field,kAXRoleAttribute as String)=="AXTextField",descendants([sheet]).contains(where:{CFEqual($0,field)}) else{return nil};return field
}
if cancel{press(button("Cancel",samePanel()))}
else{
 _=samePanel();key(5,[.maskCommand,.maskShift])
 let field=poll("exact Go to Folder sheet/focused field unavailable"){gotoField()}
 need(gotoField().map{CFEqual($0,field)} == true,"Go to Folder field changed")
 // Native accessibility edit of exact owned focused field; never read previous text.
 foreground();need(AXUIElementSetAttributeValue(field,kAXValueAttribute as CFString,target as CFString) == .success,"native path field refused")
 need(gotoField().map{CFEqual($0,field)}==true&&str(field,kAXValueAttribute as String)==target,"native exact entered path differs")
 key(36)
 func selectedPathWitness()->String? {
  guard gotoField()==nil else{return nil};let n=samePanel()
  // The panel's current-directory AXURL is NOT a selected-folder proof.
  // Require one selected descendant only; unknown/foreign/multiple selected
  // nodes are blockers, not a reason to accept panel location.
  let selected=descendants([n]).filter{!CFEqual($0,n)&&(attr($0,kAXSelectedAttribute as String) as? Bool)==true}
  guard selected.count==1,let node=selected.first,let raw=attr(node,kAXURLAttribute as String),
        let parent=element(attr(node,kAXParentAttribute as String)) else{return nil}
  // An authoritative native selection collection on the exact owned parent
  // must independently agree. A bounded descendant walk alone cannot rule
  // out a selected sibling beyond the observation depth.
  var collections=0
  for key in ["AXSelectedRows","AXSelectedChildren"] {
   if let collection=attr(parent,key) {
    guard let rows=collection as? [AXUIElement],rows.count==1,let only=rows.first,own(only),CFEqual(only,node) else{return nil}
    collections+=1
   }
  }
  guard collections>0 else{return nil}
  let url=(raw as? URL) ?? (raw as? String).flatMap{URL(string:$0)}
  guard let u=url,u.isFileURL,u.standardizedFileURL.path==target,canonical(u.path)==target else{return nil}
  return target
 }
 let witness=poll("selected exact native folder URL unavailable before Open"){selectedPathWitness()}
 need(witness==target,"foreign selected folder")
 let openButton=button("Open",samePanel())
 // Re-read the selection after button lookup; poll success alone cannot
 // authorize a later action on changed focus, panel or selected folder.
 need(CFEqual(openButton,button("Open",samePanel())),"Open control changed")
 need(selectedPathWitness()==target,"selected folder changed immediately before Open")
 press(openButton)
}
_=poll("exact chooser did not close"){modal()==nil ? true:nil}
foreground()
let proof:[String:Any]=["operation":"owned native Mac folder chooser","mode":mode,"pid":Int(pid),"title":title,"selected":cancel ? NSNull() as Any:target as Any,
"existingAXGrant":true,"existingEventGrant":true,"closed":true,"selectionWitnessCount":cancel ? 0:1,"verifiedImmediatelyBeforeOpen":!cancel,"selectionCollectionVerified":!cancel,"selectionWitnesses":cancel ? [] as [[String:Any]] : [["source":"selected-descendant","path":target,"actualSelected":true]],"permissionsChanged":false,"globalInputPosted":false,"focusForced":false]
let data=try JSONSerialization.data(withJSONObject:proof,options:[.sortedKeys]);FileHandle.standardOutput.write(data);FileHandle.standardOutput.write(Data([10]))
