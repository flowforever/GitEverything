// External accessibility/keyboard capability of the exact signed launched
// application. Do not request TCC grants or post global events.
import AppKit
import ApplicationServices
import CoreGraphics
import Darwin
import Foundation

func emit(_ v:[String:Any]) {
    let data=try! JSONSerialization.data(withJSONObject:v,options:[.sortedKeys])
    FileHandle.standardOutput.write(data);FileHandle.standardOutput.write(Data([10]))
}
func need(_ v:Bool,_ msg:String) {
    if !v {FileHandle.standardError.write(Data(("Blocked external signed UI: "+msg+"\n").utf8));exit(1)}
}
func canonical(_ path:String)->String { URL(fileURLWithPath:path).resolvingSymlinksInPath().standardizedFileURL.path }
let env=ProcessInfo.processInfo.environment
need(env["GITHUB_ACTIONS"]=="true" && env["RUNNER_ENVIRONMENT"]=="github-hosted" && env["RUNNER_OS"]=="macOS" && env["GE_SIGNED_NATIVE_UI"]=="global-app","hosted exact signed UI fixture only")
guard let root=env["GE_MAC_UI_ROOT"],let temp=env["RUNNER_TEMP"],let bin=env["GE_MAC_UI_BIN"],let pidstr=env["GE_MAC_UI_PID"],let pid=Int32(pidstr),pid>0 else {exit(1)}
need(root==canonical(root) && URL(fileURLWithPath:root).deletingLastPathComponent().path==canonical(temp) && URL(fileURLWithPath:root).lastPathComponent.range(of:"^ge-signed-mac-ui\\.[A-Za-z0-9]+$",options:.regularExpression) != nil,"invalid owned fixture root")
need(bin==root+"/install/GitEverything.app/Contents/MacOS/gitdesktop-flowforever" && canonical(bin)==bin && FileManager.default.isExecutableFile(atPath:bin),"wrong actual installed binary")
let args=CommandLine.arguments
need(args.count==2 || args.count==3,"unsupported operation arity")
let op=args[1]
func appIdentity()->NSRunningApplication {
    guard let app=NSRunningApplication(processIdentifier:pid),let u=app.executableURL,!app.isTerminated && canonical(u.path)==bin else {need(false,"lost exact launched application");exit(1)}
    return app
}
func windowIdentity()->(UInt32,CGRect) {
    _=appIdentity()
    guard let windows=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] else {need(false,"no actual GUI windows");exit(1)}
    let owned=windows.filter{($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value==pid && ($0[kCGWindowLayer as String] as? NSNumber)?.intValue==0}
    let candidates=owned.compactMap { row -> (UInt32,CGRect)? in
        guard let id=(row[kCGWindowNumber as String] as? NSNumber)?.uint32Value,let raw=row[kCGWindowBounds as String] as? [String:Any],let rect=CGRect(dictionaryRepresentation:raw as CFDictionary),rect.width>300 && rect.height>200 else{return nil}
        return(id,rect)
    }
    need(candidates.count==1,"ambiguous actual foreground fixture window")
    return candidates[0]
}
func foreground() {
    need(NSWorkspace.shared.frontmostApplication?.processIdentifier==pid,"fixture is not exact foreground application")
}
func capability() {
    let (id,rect)=windowIdentity()
    // Read-only preflight of the very same helper process as the subsequent
    // operations. We never call AXIsProcessTrustedWithOptions or CGRequest.
    let trusted=AXIsProcessTrusted()
    let key=CGPreflightPostEventAccess()
    emit(["pid":pid,"window":id,"binary":bin,"width":rect.width,"height":rect.height,
          "accessibilityExistingGrant":trusted,"eventExistingGrant":key,
          "permissionsChanged":false,"accessRequested":false,"scope":"actual current helper process only"])
    need(trusted && key,"existing accessibility/event grant unavailable; no input sent")
}
if op=="window" {
    let (id,rect)=windowIdentity();emit(["pid":pid,"window":id,"width":rect.width,"height":rect.height,"binary":bin]);exit(0)
}
if op=="preflight" {capability();exit(0)}
need(AXIsProcessTrusted() && CGPreflightPostEventAccess(),"existing native permissions unavailable")
if op=="activate" {
    let app=appIdentity()
    need(app.activate(options:[]),"owned fixture activation refused")
    for _ in 0..<30 {if NSWorkspace.shared.frontmostApplication?.processIdentifier==pid {break};usleep(100000)}
    foreground();let (id,_)=windowIdentity();emit(["pid":pid,"window":id,"operation":"activated exact fixture"]);exit(0)
}
foreground()
let (wid,rect)=windowIdentity()
let allowed:Set<String>=["Repositories","Open repository","Welcome to GitEverything","Appearance","Color scheme","Dark","Light"]
func attr(_ node:AXUIElement,_ name:String)->CFTypeRef? {
    var raw:CFTypeRef?
    let err=AXUIElementCopyAttributeValue(node,name as CFString,&raw)
    return err == .success ? raw:nil
}
func names(_ node:AXUIElement)->[String] {
    [kAXTitleAttribute,kAXDescriptionAttribute,kAXValueAttribute,kAXPlaceholderValueAttribute].compactMap{attr(node,$0 as String) as? String}
}
func bounds(_ node:AXUIElement)->CGRect? {
    guard let a=attr(node,kAXPositionAttribute as String),let b=attr(node,kAXSizeAttribute as String),
          CFGetTypeID(a)==AXValueGetTypeID(),CFGetTypeID(b)==AXValueGetTypeID() else {return nil}
    let pValue=a as! AXValue,sValue=b as! AXValue
    var p=CGPoint.zero,s=CGSize.zero
    guard AXValueGetValue(pValue,.cgPoint,&p),AXValueGetValue(sValue,.cgSize,&s),p.x.isFinite,p.y.isFinite,s.width>0,s.height>0 else{return nil}
    return CGRect(origin:p,size:s)
}
func exact(_ label:String,press:Bool)->(AXUIElement,CGRect,String) {
    need(allowed.contains(label),"nonapproved UI label")
    let app=AXUIElementCreateApplication(pid)
    guard let windows=attr(app,kAXWindowsAttribute as String) as? [AXUIElement],windows.count==1 else {need(false,"no unique actual accessible window");exit(1)}
    var queue:[AXUIElement]=windows,seen=Set<CFHashCode>()
    var result:[(AXUIElement,CGRect,String)]=[]
    // Actual prior global Repositories receipt was AXRadioButton. Help has
    // another Repositories navigation button with the same title; never
    // let this fixed global-tab locator select the Help article.
    let repositoryTab=label=="Repositories"
    var repositoryCandidates:[[String:Any]]=[]
    var repositoryCandidateCount=0
    var i=0
    while i<queue.count && i<5000 {
        let node=queue[i];i+=1
        let id=CFHash(node);if !seen.insert(id).inserted{continue}
        var owner:pid_t=0
        if AXUIElementGetPid(node,&owner) != .success || owner != pid {continue}
        let role=attr(node,kAXRoleAttribute as String) as? String ?? ""
        // The actual signed F1 screenshot showed this unique Help article
        // heading, but the search input AX label was unavailable/ambiguous.
        // Only for this fixed observation, accept the exact native AXHeading
        // and its own literal name or a direct owned AXStaticText child.
        // No fallback to a generic app title, fuzzy matching or another action.
        let guideHeading=label=="Welcome to GitEverything"
        var matches=names(node).contains(label)
        if guideHeading {
            matches=false
            if !press && role=="AXHeading" {
                matches=names(node).contains(label)
                if !matches,let children=attr(node,kAXChildrenAttribute as String) as? [AXUIElement] {
                    matches=children.contains { child in
                        var childOwner:pid_t=0
                        return AXUIElementGetPid(child,&childOwner) == .success && childOwner==pid &&
                            (attr(child,kAXRoleAttribute as String) as? String)=="AXStaticText" && names(child).contains(label)
                    }
                }
            }
        }
        if matches && repositoryTab {
            repositoryCandidateCount+=1
            if repositoryCandidates.count<32 {
                let b=bounds(node)
                let visible=b.map{rect.contains($0)} ?? false
                let candidateBounds:Any
                if let b=b {candidateBounds=[$0.minX,$0.minY,$0.maxX,$0.maxY]} else {candidateBounds=NSNull()}
                repositoryCandidates.append(["role":role,"bounds":candidateBounds,"fullyWithinOwnedWindow":visible,
                    "eligibleGlobalTab":visible && role==kAXRadioButtonRole as String])
            }
        }
        if matches,let box=bounds(node),rect.contains(CGPoint(x:box.midX,y:box.midY)),!guideHeading || rect.contains(box) {
            let allowedRole=repositoryTab ? (role==kAXRadioButtonRole as String && rect.contains(box)) :
                (!press || role==kAXButtonRole as String || role==kAXRadioButtonRole as String)
            if allowedRole {result.append((node,box,role))}
        }
        if let children=attr(node,kAXChildrenAttribute as String) as? [AXUIElement] {queue.append(contentsOf:children)}
    }
    if repositoryTab && (i>=5000 || result.count != 1) {
        // Fixed label, roles and owned window geometry only; no arbitrary
        // accessible names, contents, private data or action on ambiguity.
        let diagnostic:[String:Any]=["operation":"exact global Repositories AXRadioButton lookup",
            "pid":pid,"window":wid,"matchedOwnedCandidateCount":repositoryCandidateCount,
            "candidateRoles":repositoryCandidates,"eligibleCount":result.count,"treeTraversalComplete":i<5000]
        if let data=try? JSONSerialization.data(withJSONObject:diagnostic,options:[.sortedKeys]) {
            FileHandle.standardError.write(data);FileHandle.standardError.write(Data([10]))
        }
    }
    need(i<5000 && result.count==1,"exact visible accessibility match unavailable or ambiguous")
    return result[0]
}
if op=="focus-noneditable" || op=="activate-theme" {
    // The earlier generic AXButton role was not an exact focus proof: the
    // hosted raw result was a broad search-area rectangle. Require the same
    // named, owned AX node before the actual native F1 or Cmd+T is posted.
    need(args.count==3 && (op=="activate-theme" ? ["Dark","Light"].contains(args[2]) : ["Open repository","Light"].contains(args[2])),"nonapproved focus control")
    let label=args[2]
    let (target,targetBox,targetRole)=exact(label,press:true)
    let noneditable:Set<String>=[kAXButtonRole as String,kAXRadioButtonRole as String]
    need(noneditable.contains(targetRole) && rect.contains(targetBox),"wrong exact focus target")
    if op=="activate-theme" {need((attr(target,kAXEnabledAttribute as String) as? Bool)==true,"theme control disabled or unknown")}
    let app=AXUIElementCreateApplication(pid)
    foreground();need(windowIdentity().0==wid,"owning window changed")
    var settable=DarwinBoolean(false)
    let focusSupported=AXUIElementIsAttributeSettable(target,kAXFocusedAttribute as CFString,&settable) == .success && settable.boolValue
    var method="bounded targeted native Tab"
    if focusSupported {
        if AXUIElementSetAttributeValue(target,kAXFocusedAttribute as CFString,kCFBooleanTrue) == .success {method="AX exact focused attribute"}
    }
    var observed:[[String:Any]]=[]
    for step in 0...20 {
        foreground();need(windowIdentity().0==wid && CGPreflightPostEventAccess() && AXIsProcessTrusted(),"owned focus/grant changed")
        guard let raw=attr(app,kAXFocusedUIElementAttribute as String),CFGetTypeID(raw)==AXUIElementGetTypeID() else {need(false,"actual AX focused element unavailable");exit(1)}
        let focused=raw as! AXUIElement
        var owner:pid_t=0
        need(AXUIElementGetPid(focused,&owner) == .success && owner==pid,"focused element not owned by exact fixture")
        guard let role=attr(focused,kAXRoleAttribute as String) as? String,let box=bounds(focused),rect.contains(CGPoint(x:box.midX,y:box.midY)) else {need(false,"focused element outside owned window");exit(1)}
        let namesNow=names(focused)
        observed.append(["role":role,"names":namesNow,"bounds":[box.minX,box.minY,box.maxX,box.maxY]])
        if noneditable.contains(role) && role==targetRole && namesNow.contains(label) && CFEqual(focused,target) && box==targetBox {
            if op=="activate-theme" {
                // Revalidate the exact same node and window in this process.
                // Only Dark/Light may receive targeted Space, never global.
                let (candidate,candidateBox,candidateRole)=exact(label,press:true)
                foreground();need(windowIdentity().0==wid && AXIsProcessTrusted() && CGPreflightPostEventAccess() && CFEqual(candidate,focused) && candidateBox==targetBox && candidateRole==targetRole && rect.contains(candidateBox) && (attr(candidate,kAXEnabledAttribute as String) as? Bool)==true,"theme focus/permission/window changed")
                guard let currentFocus=attr(app,kAXFocusedUIElementAttribute as String),CFGetTypeID(currentFocus)==AXUIElementGetTypeID() else{need(false,"theme actual focus unavailable immediately before Space");exit(1)}
                need(CFEqual(currentFocus,candidate),"exact theme focus changed immediately before Space")
                guard let down=CGEvent(keyboardEventSource:nil,virtualKey:49,keyDown:true),let up=CGEvent(keyboardEventSource:nil,virtualKey:49,keyDown:false) else{need(false,"cannot create targeted Space");exit(1)}
                down.flags=[];up.flags=[];down.postToPid(pid);up.postToPid(pid)
            }
            emit(["pid":pid,"window":wid,"operation":op=="activate-theme" ? "exact focused theme native Space" : "exact named noneditable native focus","targetLabel":label,"method":method,"focusSucceeded":true,"observations":observed,"tabCount":step,"globalInputPosted":false]);exit(0)
        }
        if step==20 {break}
        guard let down=CGEvent(keyboardEventSource:nil,virtualKey:48,keyDown:true),let up=CGEvent(keyboardEventSource:nil,virtualKey:48,keyDown:false) else {need(false,"cannot create targeted Tab");exit(1)}
        down.flags=[];up.flags=[];down.postToPid(pid);up.postToPid(pid);usleep(130000)
    }
    emit(["pid":pid,"window":wid,"targetLabel":label,"method":method,"focusSucceeded":false,"observations":observed,"globalInputPosted":false])
    need(false,"no exact named noneditable focus after bounded native focus request and Tab")
}
if op=="observe" || op=="press" {
    need(args.count==3,"exact label required")
    let label=args[2]
    // Dark and Light are real aria-pressed HTML buttons, not the duplicate
    // section title / group. Restrict observation to the same actionable roles.
    let actionableControl = ["Appearance","Dark","Light"].contains(label)
    let (node,box,role)=exact(label,press:op=="press" || actionableControl)
    if actionableControl { need(rect.contains(box),"settings control not fully visible in exact owned window") }
    if op=="press" {
        foreground();need(windowIdentity().0==wid,"owning window changed")
        var actions:CFArray?
        need(AXUIElementCopyActionNames(node,&actions) == .success && (actions as? [String])?.contains(kAXPressAction as String)==true,"actual AXPress unavailable")
        need(AXUIElementPerformAction(node,kAXPressAction as CFString) == .success,"actual AXPress refused")
    }
    emit(["pid":pid,"window":wid,"label":label,"role":role,"bounds":[box.minX,box.minY,box.maxX,box.maxY],"operation":op,"existingGrant":true]);exit(0)
}
if op=="key" {
    need(args.count==3,"fixed key required")
    let map:[String:(CGKeyCode,CGEventFlags)]=["repositories":(17,.maskCommand),"help":(122,[]),"settings":(43,.maskCommand)]
    guard let (code,flags)=map[args[2]],let down=CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:true),let up=CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:false) else{need(false,"unsupported key");exit(1)}
    foreground();need(windowIdentity().0==wid && CGPreflightPostEventAccess(),"exact window or existing grant changed")
    down.flags=flags;up.flags=flags;down.postToPid(pid);up.postToPid(pid)
    emit(["pid":pid,"window":wid,"operation":"fixed targeted native key","key":args[2],"globalInputPosted":false]);exit(0)
}
need(false,"unknown actual external operation")
