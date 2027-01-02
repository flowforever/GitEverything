// Native Accessibility UI only, never DOM/WebDriver/app instrumentation.
import AppKit
import ApplicationServices
import Foundation
let args=CommandLine.arguments
func fail(_ s:String)->Never { fputs(s+"\n",stderr); exit(2) }
guard args.count>=5, let pid=Int32(args[1]), pid>1 else {fail("bad fixture arguments")}
let expectedPath=args[2], mode=args[3], needle=args[4]
guard AXIsProcessTrusted() else {fail("native AX/TCC unavailable; no permission modifications")}
guard let app=NSRunningApplication(processIdentifier:pid),
      app.bundleIdentifier=="io.github.flowforever.gitdesktop",
      app.executableURL?.resolvingSymlinksInPath().path==expectedPath,
      app.activationPolicy == .regular else {fail("exact running app identity unavailable")}
let root=AXUIElementCreateApplication(pid)
AXUIElementSetMessagingTimeout(root, 2)
func attr(_ e:AXUIElement,_ k:String)->CFTypeRef? {
 var result:CFTypeRef?
 return AXUIElementCopyAttributeValue(e,k as CFString,&result) == .success ? result:nil
}
func str(_ e:AXUIElement,_ k:String)->String { attr(e,k) as? String ?? "" }
func children(_ e:AXUIElement)->[AXUIElement] { attr(e,kAXChildrenAttribute) as? [AXUIElement] ?? [] }
func walk(_ e:AXUIElement)->[AXUIElement] {
 var stack=[e], seen=Set<AXUIElement>(), out=[AXUIElement]()
 while let x=stack.popLast() {
  if !seen.insert(x).inserted {continue}
  guard out.count<12000 else {fail("AX tree bound exceeded")}
  out.append(x);stack.append(contentsOf:children(x).reversed())
 }
 return out
}
func names(_ e:AXUIElement)->String {
 [kAXTitleAttribute,kAXDescriptionAttribute,kAXHelpAttribute,kAXValueAttribute,"AXARIARole"].map{str(e,$0)}.filter{!$0.isEmpty}.joined(separator:" | ")
}
func matches(_ e:AXUIElement,_ n:String)->Bool {
 let value=names(e)
 return value.range(of:"(?<![A-Za-z0-9-])"+NSRegularExpression.escapedPattern(for:n)+"(?![A-Za-z0-9-])",options:.regularExpression) != nil
}
func tab(_ e:AXUIElement)->Bool {
 let role=str(e,kAXRoleAttribute), sub=str(e,kAXSubroleAttribute), aria=str(e,"AXARIARole")
 return aria=="tab" || role=="AXRadioButton" || sub=="AXTabButton" || role=="AXTab"
}
func option(_ e:AXUIElement)->Bool {
 let role=str(e,kAXRoleAttribute), sub=str(e,kAXSubroleAttribute), aria=str(e,"AXARIARole")
 return aria=="option" || sub=="AXListItem" || role=="AXOption" || role=="AXListItem" || role=="AXRow"
}
func pressable(_ e:AXUIElement)->Bool {
 var actions:CFArray?
 guard AXUIElementCopyActionNames(e,&actions) == .success, let list=actions as? [String] else{return false}
 return list.contains(kAXPressAction)
}
func selected(_ e:AXUIElement)->Bool {
 (attr(e,kAXSelectedAttribute) as? Bool)==true || (attr(e,kAXValueAttribute) as? NSNumber)?.intValue==1
}
guard let windows=attr(root,kAXWindowsAttribute) as? [AXUIElement], windows.count==1 else {fail("exact single native app window unavailable")}
let window=windows[0]
guard (attr(window,kAXMinimizedAttribute) as? Bool) != true else {fail("window minimized")}
_ = app.activate(options: [.activateIgnoringOtherApps])
_ = AXUIElementPerformAction(window,kAXRaiseAction as CFString)
Thread.sleep(forTimeInterval:0.15)
guard NSWorkspace.shared.frontmostApplication?.processIdentifier==pid else{fail("exact foreground app not verified")}
let nodes=walk(window)
if mode=="tabs" {
 let rows=nodes.filter(tab).compactMap{e-> [String:Any]? in
  let matched=(1...20).map{String(format:"GE-MEM-%02d",$0)}.filter{matches(e,$0)}
  guard matched.count==1 else{return nil}
  return ["name":matched[0],"selected":selected(e),"nativeRole":str(e,kAXRoleAttribute)]
 }
 let payload=["tabs":rows] as [String:Any]
 let data=try JSONSerialization.data(withJSONObject:payload,options:[.sortedKeys])
 print(String(data:data,encoding:.utf8)!)
} else if mode=="diagnostic" {
 let roles=Dictionary(grouping:nodes,by:{str($0,kAXRoleAttribute)}).mapValues{$0.count}
 // Synthetic fixture only. Keep labels to expected controls; do not dump
 // values/text from arbitrary app or OS elements.
 let keys=["vertical","repositories","repository","layout","tab","GE-MEM-"]
 let candidates=nodes.compactMap{e -> [String:Any]? in
  let labels=[str(e,kAXTitleAttribute),str(e,kAXDescriptionAttribute),str(e,kAXHelpAttribute)].filter{v in keys.contains(where:{v.localizedCaseInsensitiveContains($0)})}
  guard !labels.isEmpty else{return nil}
  return ["labels":labels.map{String($0.prefix(240))},"role":str(e,kAXRoleAttribute),"subrole":str(e,kAXSubroleAttribute),"aria":str(e,"AXARIARole"),"pressable":pressable(e),"selected":selected(e)]
 }
 let payload=["nodeCount":nodes.count,"roles":roles,"candidateCount":candidates.count,"candidates":Array(candidates.prefix(120))] as [String:Any]
 let data=try JSONSerialization.data(withJSONObject:payload,options:[.sortedKeys])
 print(String(data:data,encoding:.utf8)!)
} else if ["open","tab","button","verify-button","verify-open","verify-tab"].contains(mode) {
 let action=mode.replacingOccurrences(of:"verify-",with:"")
 let eligible:[AXUIElement]
 if action=="open" {
  // Actual macOS 26.7.3 WKWebView maps the released RepoList role=option
  // to pressable AXStaticText, not AXRow. Match exact synthetic identity
  // inside the selected Repositories route and its named native list;
  // the adjacent AXPopUpButton "Actions for ..." must never be selected.
  guard let i=Int(needle.suffix(2)), (1...20).contains(i),
        needle==String(format:"GE-MEM-%02d",i) else{fail("nonfixture repository identity rejected")}
  let repoTabs=nodes.filter{tab($0) && selected($0) && matches($0,"Repositories")}
  guard repoTabs.count==1 else{fail("exact selected Repositories route unavailable")}
  let lists=nodes.filter{str($0,kAXRoleAttribute)=="AXList" && matches($0,"Repositories")}
  guard lists.count==1 else{fail("exact Repositories native list unavailable: count="+String(lists.count))}
  var fixtureRoot=URL(fileURLWithPath:expectedPath)
  for _ in 0..<5 {fixtureRoot.deleteLastPathComponent()}
  let exactRepoPath=fixtureRoot.appendingPathComponent("repos").appendingPathComponent(needle).path
  let exactLabel=needle+" main", exactHelp=needle+" · "+exactRepoPath
  eligible=walk(lists[0]).filter{e in
   let role=str(e,kAXRoleAttribute)
   guard role=="AXStaticText" else{return false}
   let fields=[str(e,kAXTitleAttribute),str(e,kAXDescriptionAttribute)]
   return fields.contains(exactLabel) && str(e,kAXHelpAttribute)==exactHelp && pressable(e)
  }
 }else{
  eligible=nodes.filter{(action=="tab" ? tab($0):str($0,kAXRoleAttribute)=="AXButton") && matches($0,needle)}
 }
 guard eligible.count==1 else{fail("exact unique native "+action+" unavailable: count="+String(eligible.count))}

 let e=eligible[0]
 guard (attr(e,kAXEnabledAttribute) as? Bool) != false else{fail("exact UI action disabled")}
 guard pressable(e) else{fail("exact native control lacks AXPress action")}
 if mode.hasPrefix("verify-") {print("verified "+needle);exit(0)}
 let result=AXUIElementPerformAction(e,kAXPressAction as CFString)
 guard result == .success else{fail("native AXPress failed code="+String(result.rawValue))}
 print("pressed "+needle)
} else if mode=="verify-content" {
 guard nodes.contains(where:{!tab($0) && !option($0) && matches($0,needle)}) else{fail("rendered exact synthetic repo file unavailable")}
 print("verified rendered content "+needle)
} else if mode=="close" {
 let eligible=nodes.filter{tab($0) && matches($0,needle) && selected($0)}
 guard eligible.count==1 else{fail("exact active tab not verified before Cmd+W")}
 guard NSWorkspace.shared.frontmostApplication?.processIdentifier==pid else{fail("lost exact foreground")}
 let src=CGEventSource(stateID: .hidSystemState)
 guard let down=CGEvent(keyboardEventSource:src,virtualKey: 13,keyDown: true),
       let up=CGEvent(keyboardEventSource:src,virtualKey: 13,keyDown: false) else{fail("native key event unavailable")}
 down.flags = .maskCommand;up.flags = .maskCommand
 down.postToPid(pid);up.postToPid(pid)
 print("close requested "+needle)
} else {fail("unsupported native UI operation")}
