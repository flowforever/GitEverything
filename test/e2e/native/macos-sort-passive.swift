// Read-only diagnostic for exact hosted global Worktrees select. No input,
// permission request, AX action/attribute write, or foreign AX tree access.
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

func fail(_ s:String)->Never { FileHandle.standardError.write(Data(("Passive sort blocked: "+s+"\n").utf8));exit(1) }
func canonical(_ p:String)->String { URL(fileURLWithPath:p).standardizedFileURL.resolvingSymlinksInPath().path }
let e=ProcessInfo.processInfo.environment
guard e["GITHUB_ACTIONS"]=="true",e["RUNNER_ENVIRONMENT"]=="github-hosted",e["RUNNER_OS"]=="macOS",
      e["GE_NATIVE_DESKTOP_GIT_SCENARIO"]=="desktop-global-worktrees",e["GE_NATIVE_MAC_SORT_PASSIVE_ONLY"]=="1",
      e["GITHUB_REF"]=="refs/heads/test/e2e-native-functional-frozen",e["GITHUB_EVENT_NAME"]=="workflow_dispatch",e["GE_FROZEN_DESKTOP_RUNTIME"]=="1",CommandLine.arguments.count==1,
      let root=e["GE_NATIVE_DIR"],let temp=e["RUNNER_TEMP"],let repo=e["GE_NATIVE_REPO"],let bin=e["GE_NATIVE_BIN"],
      let raw=e["GE_NATIVE_PID"],let pid=Int32(raw),pid>0,
      canonical(root)==root,URL(fileURLWithPath:root).deletingLastPathComponent().path==canonical(temp),
      URL(fileURLWithPath:root).lastPathComponent.range(of:"^ge-native-mac\\.[A-Za-z0-9]+$",options:.regularExpression) != nil,
      repo==root+"/home/FixtureCheckout",canonical(repo)==repo,canonical(repo+"/.git")==repo+"/.git",
      FileManager.default.fileExists(atPath:repo+"/.git"),bin==root+"/gitdesktop",canonical(bin)==bin,
      FileManager.default.isExecutableFile(atPath:bin)
else { fail("exact fresh fixture identity missing") }

func foreground()->Bool {
  guard let app=NSRunningApplication(processIdentifier:pid),let url=app.executableURL,!app.isTerminated else { return false }
  return canonical(url.path)==bin && NSWorkspace.shared.frontmostApplication?.processIdentifier==pid
}
guard foreground() else { fail("exact fixture not already foreground") }
guard let windows=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] else { fail("no window list") }
let owned=windows.filter { ($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value==pid }
let normal=owned.filter { ($0[kCGWindowLayer as String] as? NSNumber)?.intValue==0 }
guard normal.count==1,owned.count<=8 else { fail("no unique normal owned window") }
var geometry:[[String:Any]]=[]
for w in owned {
  guard let id=(w[kCGWindowNumber as String] as? NSNumber)?.uint32Value,id>0,
        let layer=(w[kCGWindowLayer as String] as? NSNumber)?.intValue,
        let raw=w[kCGWindowBounds as String] as? [String:Any],let r=CGRect(dictionaryRepresentation:raw as CFDictionary),
        [r.minX,r.minY,r.width,r.height].allSatisfy({$0.isFinite}) else {fail("invalid owned geometry")}
  geometry.append(["windowID":id,"layer":layer,"x":r.minX,"y":r.minY,"width":r.width,"height":r.height])
}
// No permission request; query the helper's current existing accessibility
// grant only. If not granted, emit capability blocker, no AX tree reads.
let trusted=AXIsProcessTrusted()
var nodes:[[String:Any]]=[]
var exhausted=false
var foreignNodeRejected=false
let roles:Set<String>=["AXMenu","AXMenuItem","AXPopUpButton","AXComboBox","AXList","AXRow","AXOption"]
let exactOptions:Set<String>=["Newest HEAD first","Oldest HEAD first"]
func ownedElement(_ el:AXUIElement)->Bool { var owner:pid_t=0;return AXUIElementGetPid(el,&owner) == .success && owner==pid }
func value(_ el:AXUIElement,_ key:String)->CFTypeRef? {
  guard ownedElement(el) else { foreignNodeRejected=true;return nil }
  var result:CFTypeRef?
  guard AXUIElementCopyAttributeValue(el,key as CFString,&result) == .success else {return nil}
  return result
}
func element(_ raw:CFTypeRef?)->AXUIElement? {
  guard let x=raw,CFGetTypeID(x)==AXUIElementGetTypeID() else {return nil}
  return (x as! AXUIElement)
}
var visited=0
func inspect(_ el:AXUIElement,_ depth:Int) {
  guard depth<=4,visited<40 else {exhausted=true;return}
  guard ownedElement(el) else {foreignNodeRejected=true;return}
  visited+=1
  let role=value(el,kAXRoleAttribute as String) as? String ?? ""
  if roles.contains(role) {
    let title=value(el,kAXTitleAttribute as String) as? String ?? ""
    let selected=value(el,kAXSelectedAttribute as String) as? Bool
    let current=value(el,kAXValueAttribute as String) as? String ?? ""
    var node:[String:Any]=["role":role,"titleIsExpected":exactOptions.contains(title),"valueIsExpected":exactOptions.contains(current)]
    if exactOptions.contains(title){node["exactTitle"]=title}
    if exactOptions.contains(current){node["exactValue"]=current}
    if let selected=selected{node["selected"]=selected}
    if let pos=value(el,kAXPositionAttribute as String),CFGetTypeID(pos)==AXValueGetTypeID(),
       let size=value(el,kAXSizeAttribute as String),CFGetTypeID(size)==AXValueGetTypeID() {
       var p=CGPoint.zero,s=CGSize.zero
       if AXValueGetValue(pos as! AXValue,.cgPoint,&p),AXValueGetValue(size as! AXValue,.cgSize,&s),
         [p.x,p.y,s.width,s.height].allSatisfy({$0.isFinite}) {
          node["geometry"]=["x":p.x,"y":p.y,"width":s.width,"height":s.height]
       }
    }
    nodes.append(node)
  }
  // From focused exact app element only, and its direct menu subtree; never
  // cross to an unrelated window, parent app/tree, or another process.
  if depth<4,let children=value(el,kAXChildrenAttribute as String) as? [AXUIElement] {
    if children.count>16{exhausted=true;return}
    for child in children {inspect(child,depth+1)}
  }
}
if trusted {
  let app=AXUIElementCreateApplication(pid)
  if let focus=element(value(app,kAXFocusedUIElementAttribute as String)) {inspect(focus,0)}
}
guard foreground() else {fail("fixture foreground changed during observation")}
let proof:[String:Any]=["operation":"passive exact sort popup observation only","pid":Int(pid),"existingAXGrant":trusted,"ownedWindows":geometry,"nodes":nodes,"examinedNodes":visited,"boundedTruncation":exhausted,"foreignNodeRejected":foreignNodeRejected,"inputPosted":false,"permissionsChanged":false,"caseCredit":false]
let data=try JSONSerialization.data(withJSONObject:proof,options:[.sortedKeys])
FileHandle.standardOutput.write(data);FileHandle.standardOutput.write(Data([0x0a]))
