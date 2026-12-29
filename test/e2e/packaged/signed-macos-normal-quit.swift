// Exact external native Quit request for one disposable signed app.
// No TCC requests, global input, force quit, or process signals.
import AppKit
import ApplicationServices
import CoreGraphics
import Darwin
import Foundation
#if GE_KERNEL_IDENTITY
import Security
#endif

func need(_ condition: Bool, _ detail: String) {
    if !condition {
        FileHandle.standardError.write(Data(("Blocked signed DMG delivery: " + detail + "\n").utf8))
        exit(1)
    }
}
func emit(_ value: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]) else {
        need(false, "cannot serialize receipt"); exit(1)
    }
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data([10]))
}
func canonical(_ path: String) -> String {
    URL(fileURLWithPath: path).resolvingSymlinksInPath().standardizedFileURL.path
}
let env = ProcessInfo.processInfo.environment
let matrixFlags=["core-git-index-commit":"GE_MAC_INDEX_ONLY","core-git-local-sync":"GE_MAC_SYNC_ONLY","core-worktree-repo":"GE_MAC_WORKTREE_ONLY","core-mr-review-diff":"GE_MAC_MR_ONLY","core-agent-session":"GE_MAC_AGENT_ONLY"]
guard let matrixLane=env["GE_MAC_MATRIX_SCENARIO"],let matrixFlag=matrixFlags[matrixLane] else{need(false,"exact grouped Mac scenario missing");exit(1)}
need(["core-git-local-sync","core-worktree-repo"].contains(matrixLane) && env["GITHUB_REF"]=="refs/heads/test/e2e-signed-macos-beta-cancel-recovery" &&
     matrixFlags.values.allSatisfy{env[$0]==($0==matrixFlag ? "1":nil)} &&
     (matrixLane=="core-git-index-commit" ? env["GE_MAC_INDEX_ACTION_ONLY"]=="1":env["GE_MAC_INDEX_ACTION_ONLY"]==nil) &&
     env["GE_MAC_INDEX_CENSUS_ONLY"]==nil && env["GE_MAC_LOCATOR_CONTINUATION"]=="1","wrong exact grouped Mac helper lane/flag")

need(env["GITHUB_ACTIONS"] == "true" && env["RUNNER_ENVIRONMENT"] == "github-hosted" &&
     env["RUNNER_OS"] == "macOS" && env["GE_SIGNED_NATIVE_UI"] == "core-open-restart",
     "controlled signed delivery consumer only")
guard let temp = env["RUNNER_TEMP"], let root = env["GE_MAC_DELIVERY_ROOT"],
      let pidText = env["GE_MAC_DELIVERY_PID"], let pid = Int32(pidText), pid > 1 else {
    need(false, "invalid fixture identity"); exit(1)
}
let rootURL = URL(fileURLWithPath: root)
need(root == canonical(root) && rootURL.deletingLastPathComponent().path == canonical(temp) &&
     rootURL.lastPathComponent.range(of: "^ge-signed-mac-delivery\\.[a-z0-9_]{8}$", options: .regularExpression) != nil,
     "not an owned fixture root")
let bundle = root + "/install/GitEverything.app"
let binary = bundle + "/Contents/MacOS/gitdesktop-flowforever"
let bundleId = "io.github.flowforever.gitdesktop"
need(canonical(bundle) == bundle && canonical(binary) == binary &&
     FileManager.default.isExecutableFile(atPath: binary), "wrong copied executable")
func appIdentity() -> NSRunningApplication {
    guard let app = NSRunningApplication(processIdentifier: pid), !app.isTerminated,
          app.bundleIdentifier == bundleId, let exe = app.executableURL,
          let bundleURL = app.bundleURL, canonical(exe.path) == binary,
          canonical(bundleURL.path) == bundle else {
        need(false, "not exact app process and bundle"); exit(1)
    }
    return app
}
#if GE_KERNEL_IDENTITY
func kernelIdentityFor(_ target: Int32) -> [String: String] {
    guard ["core-open-restart-diagnostic","core-open-restart"].contains(env["GE_SIGNED_NATIVE_UI"] ?? ""),
          let parentText = env["GE_MAC_DIAGNOSTIC_PARENT_PID"],
          let parent = Int32(parentText), parent > 1 && parent == getppid() else {
        need(false, "wrong exact diagnostic Python parent");exit(1)
    }
    var sec: UInt64=0, usec: UInt64=0
    var uid: UInt32=0, euid: UInt32=0
    var path=[CChar](repeating:0,count:Int(GE_DIAGNOSTIC_PATH_CAP))
    let result=path.withUnsafeMutableBufferPointer { ptr in
        ge_diagnostic_identity(target,parent,&sec,&usec,&uid,&euid,ptr.baseAddress,UInt32(ptr.count))
    }
    need(result==1 && sec>0 && usec<1000000,"exact native kernel process start unavailable")
    guard let raw=path.withUnsafeBufferPointer({ String(validatingUTF8:$0.baseAddress!) }), raw==binary && canonical(raw)==binary else {
        need(false,"exact native owned executable unavailable");exit(1)
    }
    return ["pid":String(target),"parentPid":String(parent),"uid":String(uid),"euid":String(euid),
            "startSeconds":String(sec),"startMicroseconds":String(usec),"binary":raw]
}
// Strictly rejection-only metadata. Even an Apple-signed WebContent process
// is not an authorized AX owner: this proves neither a WKWebView attachment
// nor a permission to traverse or act on that process.
func rejectedOwnerDiagnostic(_ target: Int32) -> String {
    guard target>1,target != pid else{return "foreignKernel=unavailable"}
    func snapshot() -> [UInt64]? {
        var sec:UInt64=0,usec:UInt64=0;var parentKind:UInt32=0,pathKind:UInt32=0
        guard ge_foreign_observation(target,pid,&sec,&usec,&parentKind,&pathKind)==1 else{return nil}
        return [sec,usec,UInt64(parentKind),UInt64(pathKind)]
    }
    guard let first=snapshot() else{return "foreignKernel=unavailable"}
    let flags=SecCSFlags(rawValue:0)
    var appleWebContent=false
    if first[3]==1 {
        var guest:SecCode?;var requirement:SecRequirement?
        let attrs=[kSecGuestAttributePid as String:NSNumber(value:target)] as CFDictionary
        if SecCodeCopyGuestWithAttributes(nil,attrs,flags,&guest)==errSecSuccess,
           let guest=guest,
           SecRequirementCreateWithString("anchor apple and identifier \"com.apple.WebKit.WebContent\"" as CFString,flags,&requirement)==errSecSuccess,
           let requirement=requirement {
            appleWebContent=SecCodeCheckValidity(guest,flags,requirement)==errSecSuccess
        }
    }
    guard snapshot()==first else{return "foreignKernel=changed"}
    let parent=first[2]==1 ? "app" : (first[2]==2 ? "launchd" : "other")
    let path=first[3]==1 ? "system-webcontent" : "other"
    return "foreignKernel=stable-same-user parentClass="+parent+" pathClass="+path+" appleWebContent="+String(appleWebContent)
}
func diagnosticIdentity() -> [String: String] {
    let identity=kernelIdentityFor(pid)
    _ = appIdentity()
    need(kernelIdentityFor(pid)==identity,"exact kernel identity changed during app lookup")
    return identity
}
func exactCoreIdentity() -> [String: String] {
    let identity=diagnosticIdentity()
    need(identity["startSeconds"]==env["GE_MAC_DIAGNOSTIC_START_SEC"] &&
         identity["startMicroseconds"]==env["GE_MAC_DIAGNOSTIC_START_USEC"],"exact primary kernel identity changed")
    return identity
}
#endif
func windows(_ onScreen: Bool) -> [[String: Any]] {
    let options: CGWindowListOption = onScreen ? [.optionOnScreenOnly, .excludeDesktopElements] : .optionAll
    guard let rows = CGWindowListCopyWindowInfo(options, kCGNullWindowID) as? [[String: Any]],
          !rows.isEmpty, CGDisplayIsActive(CGMainDisplayID()) != 0 else {
        need(false, "actual GUI window server unavailable"); exit(1)
    }
    return rows
}
func ownedWindow() -> (UInt32, CGRect) {
    _ = appIdentity()
    let owned = windows(true).compactMap { row -> (UInt32, CGRect)? in
        guard (row[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == pid,
              (row[kCGWindowLayer as String] as? NSNumber)?.intValue == 0,
              let id = (row[kCGWindowNumber as String] as? NSNumber)?.uint32Value,
              let bounds = row[kCGWindowBounds as String] as? [String: Any],
              let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary),
              rect.width > 300, rect.height > 200 else { return nil }
        return (id, rect)
    }
    need(owned.count == 1, "exact unique visible app window missing")
    return owned[0]
}
// Same exact global Repositories AXRadioButton role as the earlier actual
// signed Mac global app observation. Read-only proof that this is the real UI,
// not only a visible but still-empty window.
func attr(_ node: AXUIElement, _ name: String) -> CFTypeRef? {
    var raw: CFTypeRef?
    let result = AXUIElementCopyAttributeValue(node, name as CFString, &raw)
    return result == .success ? raw : nil
}
func bounds(_ node: AXUIElement) -> CGRect? {
    guard let a = attr(node, kAXPositionAttribute as String),
          let b = attr(node, kAXSizeAttribute as String),
          CFGetTypeID(a) == AXValueGetTypeID(), CFGetTypeID(b) == AXValueGetTypeID() else { return nil }
    var p = CGPoint.zero, s = CGSize.zero
    guard AXValueGetValue(a as! AXValue, .cgPoint, &p),
          AXValueGetValue(b as! AXValue, .cgSize, &s),
          p.x.isFinite, p.y.isFinite, s.width > 0, s.height > 0 else { return nil }
    return CGRect(origin: p, size: s)
}
struct OwnedAXNode {
    let item: AXUIElement
    let ancestors: [AXUIElement]
}
struct OwnedAXScan {
    let rows: [OwnedAXNode]
    let visited: Int
    let prunedNativeChrome: [[String:Any]]
}
func knownNativeChrome(_ row:OwnedAXNode,_ root:AXUIElement,_ rect:CGRect) -> [String:Any]? {
    // #245 actual owned root contained these exact native titlebar controls.
    // Only a direct reference from the already-owned AXWindow can establish
    // non-content chrome. Never inspect an unclassified foreign AX element.
    guard row.ancestors.count==1,CFEqual(row.ancestors[0],root) else{return nil}
    let native:[(String,String)]=[("AXCloseButton","AXCloseButton"),("AXMinimizeButton","AXMinimizeButton"),
        ("AXFullScreenButton","AXFullScreenButton"),("AXZoomButton","AXZoomButton")]
    let matches=native.filter{ pair in
        guard let ref=attr(root,pair.0),CFGetTypeID(ref)==AXUIElementGetTypeID() else{return false}
        return CFEqual(ref,row.item)
    }
    let refs=matches.map{$0.0}.sorted()
    guard (matches.count==1 || refs==["AXFullScreenButton","AXZoomButton"]),
          attr(row.item,kAXRoleAttribute as String) as? String=="AXButton",
          let subrole=attr(row.item,kAXSubroleAttribute as String) as? String,
          matches.contains(where:{$0.1==subrole}),
          let box=bounds(row.item),rect.contains(box),box.width<=32,box.height<=32,
          box.minX>=rect.minX,box.maxX<=rect.minX+96,box.minY>=rect.minY,box.maxY<=rect.minY+48 else{return nil}
    return ["references":refs,"subrole":subrole,"bounds":[box.minX,box.minY,box.maxX,box.maxY]]
}
func walkOwnedAX(_ ax: AXUIElement,_ rect:CGRect) -> OwnedAXScan {
    guard let aw=attr(ax,kAXWindowsAttribute as String) as? [AXUIElement],aw.count==1 else {
        need(false,"unique actual accessible window unavailable");exit(1)
    }
    let root=aw[0],strict=env["GE_SIGNED_NATIVE_UI"]=="core-open-restart"
    var rootOwner:pid_t=0
    let rootStatus=AXUIElementGetPid(root,&rootOwner)
    need(rootStatus == .success && rootOwner==pid,"AX root owner unavailable status="+String(rootStatus.rawValue)+" observedPid="+String(rootOwner))
    if strict {
        need(attr(root,kAXRoleAttribute as String) as? String=="AXWindow" && bounds(root)==rect,"wrong exact owned AX root window geometry")
    }
    var queue=aw.map{OwnedAXNode(item:$0,ancestors:[])},visited=[AXUIElement](),result=[OwnedAXNode](),at=0
    var pruned=[[String:Any]]()
    while at<queue.count && at<5000 {
        let row=queue[at];at+=1
        if visited.contains(where:{CFEqual($0,row.item)}){continue}
        visited.append(row.item)
        var owner:pid_t=0
        let ownerStatus=AXUIElementGetPid(row.item,&owner)
        if strict, let chrome=knownNativeChrome(row,root,rect) {
            // The role/reference/geometry prove this root cannot contain a
            // repository/create control; never descend into native chrome,
            // and never act on it even if its owner could not be queried.
            var receipt=chrome
            receipt["ownerStatus"]=ownerStatus.rawValue;receipt["observedPid"]=owner
            pruned.append(receipt);continue
        }
        if ownerStatus != .success || owner != pid {
            // Only inspect a parent that was already admitted as owned. The
            // foreign/unreadable node gets no role/value/children query.
            func ownedParentNow()->AXUIElement? {
                guard let parent=row.ancestors.last else{return nil}
                var current:pid_t=0
                guard AXUIElementGetPid(parent,&current) == .success,current==pid else{return nil}
                return parent
            }
            let parentRole=ownedParentNow().flatMap{attr($0,kAXRoleAttribute as String) as? String} ?? "unavailable"
            let knownRoles:Set<String>=["AXWindow","AXGroup","AXScrollArea","AXWebArea","AXTabGroup","AXRadioButton","AXButton","AXDialog","AXStaticText","AXHeading"]
            let safeParent=knownRoles.contains(parentRole) ? parentRole : "other"
            var diagnostic="foreignKernel=not-checked"
#if GE_KERNEL_IDENTITY
            if strict && ownerStatus == .success && owner>1 && owner != pid {
                let beforeIdentity=exactCoreIdentity(),beforeWindow=ownedWindow()
                need(beforeWindow.1==rect && NSWorkspace.shared.frontmostApplication?.processIdentifier==pid,"owner diagnostic exact window changed before metadata")
                diagnostic=rejectedOwnerDiagnostic(owner)
                let afterIdentity=exactCoreIdentity(),afterWindow=ownedWindow()
                need(afterIdentity==beforeIdentity && afterWindow.0==beforeWindow.0 && afterWindow.1==rect && NSWorkspace.shared.frontmostApplication?.processIdentifier==pid,"owner diagnostic exact window changed during metadata")
            }
#endif
            // The owned group's geometry and role are safe categorical facts;
            // never query the failed node's role, text, identifiers or children.
            let parentContained=ownedParentNow().flatMap{bounds($0)}.map{rect.contains($0)}==true
            need(false,"AX_OWNER_REJECT "+diagnostic+" parentContained="+String(parentContained)+" status="+String(ownerStatus.rawValue)+" observedPid="+String(owner)+" expectedPid="+String(pid)+" depth="+String(row.ancestors.count)+" admittedParentRole="+safeParent+" visited="+String(visited.count)+" prunedChrome="+String(pruned.count))
        }
        result.append(row)
        var value:CFTypeRef?
        let status=AXUIElementCopyAttributeValue(row.item,kAXChildrenAttribute as CFString,&value)
        if status == .success,let children=value as? [AXUIElement] {
            need(queue.count+children.count<=5000 && row.ancestors.count<100,"bounded AX traversal exceeded")
            queue.append(contentsOf:children.map{OwnedAXNode(item:$0,ancestors:row.ancestors+[row.item])})
        } else {
            need(status == .noValue || status == .attributeUnsupported,"incomplete owned AX traversal status="+String(status.rawValue)+" depth="+String(row.ancestors.count))
        }
    }
    need(at==queue.count && at<5000,"bounded AX traversal incomplete")
    return OwnedAXScan(rows:result,visited:visited.count,prunedNativeChrome:pruned)
}
func repositoryControl(_ row:OwnedAXNode,_ rect:CGRect) -> Bool {
    let item=row.item
    let ids=["AXDOMIdentifier",kAXIdentifierAttribute as String].compactMap{attr(item,$0) as? String}.filter{ !$0.isEmpty }
    guard attr(item,kAXRoleAttribute as String) as? String == "AXRadioButton",
          attr(item,kAXTitleAttribute as String) as? String == "Repositories",
          attr(item,"AXDOMIdentifier") as? String == "work-tab-repositories",ids.allSatisfy({$0=="work-tab-repositories"}),
          attr(item,kAXEnabledAttribute as String) as? Bool == true,
          let box=bounds(item),rect.contains(box) else{return false}
    let groups=row.ancestors.filter { a in
        attr(a,kAXRoleAttribute as String) as? String == "AXTabGroup" &&
        attr(a,kAXTitleAttribute as String) as? String == "Work documents" &&
        attr(a,kAXEnabledAttribute as String) as? Bool == true &&
        bounds(a).map{rect.contains($0) && $0.contains(box)} == true
    }
    return groups.count==1
}
func actualReady(_ rect: CGRect) -> [String: Any] {
    need(AXIsProcessTrusted() && CGPreflightPostEventAccess(), "existing native grants unavailable")
    let scan=walkOwnedAX(AXUIElementCreateApplication(pid),rect)
    let rows=scan.rows
    let strict=env["GE_SIGNED_NATIVE_UI"]=="core-open-restart"
    let matches=rows.filter { row in
        if strict{return repositoryControl(row,rect)}
        let names=[kAXTitleAttribute,kAXDescriptionAttribute,kAXValueAttribute,kAXPlaceholderValueAttribute].compactMap{attr(row.item,$0 as String) as? String}
        return attr(row.item,kAXRoleAttribute as String) as? String=="AXRadioButton" && names.contains("Repositories") && bounds(row.item).map{rect.contains($0)}==true
    }
    if strict && matches.isEmpty {
        // The entire native tree above was already proved owned. Only this
        // explicit empty (never ambiguous/foreign) state may be polled.
        emit(["schemaVersion":1,"category":"owned-repositories-not-ready","foreignContentTraversed":false,"readOnly":true]);exit(1)
    }
    need(matches.count==1,"exact visible enabled owned Repositories control unavailable or ambiguous")
    guard let box=bounds(matches[0].item) else {need(false,"missing exact repository control geometry");exit(1)}
    var result:[String:Any]=["label":"Repositories","role":"AXRadioButton","bounds":[box.minX,box.minY,box.maxX,box.maxY],"existingGrant":true]
    if strict{result["domId"]="work-tab-repositories";result["group"]="Work documents";result["enabled"]=true;result["axTraversal"]=["visited":scan.visited,"ownedNodes":scan.rows.count,"windowRect":[rect.minX,rect.minY,rect.maxX,rect.maxY],"prunedNativeChrome":scan.prunedNativeChrome,"foreignContentTraversed":false]}
    return result
}
let args = CommandLine.arguments
need(args.count == 2 || args.count == 3, "wrong operation arity")
let operation = args[1]
let matrixCommon:Set<String> = ["restart-process","window","ready","quit","retired","restart-repositories"]
let matrixOperations:[String:Set<String>] = [
    "core-git-local-sync":["restart-grid","restart-selected","sync-pull","qual-sync-dialog","sync-offer","sync-cancel"],
    "core-worktree-repo":["wt-manage","qual-worktree-list","wt-all","wt-open-alpha","wt-open-beta","wt-selected-alpha","wt-selected-beta"]
]
need(matrixCommon.contains(operation) || matrixOperations[matrixLane]?.contains(operation)==true,"operation outside exact grouped native scenario")

if operation == "restart-process" && args.count == 2 {
    #if GE_KERNEL_IDENTITY
    need(env["GE_SIGNED_NATIVE_UI"]=="core-open-restart","core process identity only")
    let identity=kernelIdentityFor(pid)
    need(kernelIdentityFor(pid)==identity,"kernel process identity changed")
    emit(["pid":pid,"binary":binary,"kernelIdentity":identity]);exit(0)
    #else
    need(false,"core kernel identity helper unavailable");exit(1)
    #endif
}
if operation == "window" && args.count == 2 {
    #if GE_KERNEL_IDENTITY
    let identity=env["GE_SIGNED_NATIVE_UI"]=="core-open-restart" ? exactCoreIdentity() : diagnosticIdentity()
    #endif
    let (id, rect) = ownedWindow()
    var receipt:[String:Any]=["pid": pid, "window": id, "binary": binary, "bundle": bundle,
          "bundleId": bundleId, "width": rect.width, "height": rect.height]
    #if GE_KERNEL_IDENTITY
    need(diagnosticIdentity()==identity,"native identity changed during window observation")
    receipt["kernelIdentity"]=identity
    #endif
    emit(receipt)
    exit(0)
}
guard args.count == 3, let expected = UInt32(args[2]), expected > 0 else {
    need(false, "exact observed window required"); exit(1)
}
// Diagnostic-only operation: no action on any AX element. Existing
// trust is observed, never requested. Scope is exactly one owned window.
if env["GE_SIGNED_NATIVE_UI"] == "core-open-restart-diagnostic" {
    need(["startup-activate", "startup-ax", "quit", "retired"].contains(operation), "diagnostic operation not permitted")
    if operation == "startup-activate" || operation == "startup-ax" {
        #if GE_KERNEL_IDENTITY
        let identity=diagnosticIdentity()
        #else
        need(false,"diagnostic native kernel identity helper unavailable");exit(1)
        #endif
        let app = appIdentity()
        need(ownedWindow().0 == expected, "original owned window changed")
        if operation == "startup-activate" && NSWorkspace.shared.frontmostApplication?.processIdentifier != pid {
            need(app.activate(options: []), "exact fixture activation refused")
            for _ in 0..<30 {
                if NSWorkspace.shared.frontmostApplication?.processIdentifier == pid { break }
                usleep(100000)
            }
        }
        let (id, rect) = ownedWindow()
        need(id == expected && NSWorkspace.shared.frontmostApplication?.processIdentifier == pid, "owned foreground window changed")
        #if GE_KERNEL_IDENTITY
        need(diagnosticIdentity()==identity,"native identity changed during foreground observation")
        #endif
        func boxArray(_ box:CGRect)->[CGFloat]{[box.minX,box.minY,box.maxX,box.maxY]}
        var receipt:[String:Any] = ["pid":pid,"window":id,"binary":binary,"bundle":bundle,"bundleId":bundleId,
            "width":rect.width,"height":rect.height,"rect":boxArray(rect),
            "foregroundVerified":true,"accessibilityExistingGrant":AXIsProcessTrusted(),
            "eventExistingGrant":CGPreflightPostEventAccess(),"permissionsChanged":false,"diagnosticOnly":true]
        #if GE_KERNEL_IDENTITY
        receipt["kernelIdentity"]=identity
        #endif
        if operation == "startup-activate" || !AXIsProcessTrusted() {
            receipt["scanPerformed"]=false;emit(receipt);exit(0)
        }
        let ax=AXUIElementCreateApplication(pid)
        // The runner is disposable, but never collect editable values or
        // arbitrary third-party content; only fixed labels or bounded owned
        // control names from this empty synthetic profile.
        let fixed:Set<String>=["Repositories","My works","My Work","Open repository","Clone","Create","Local repositories","All worktrees","Git not found","Settings","Repository actions","GitEverything"]
        let rawWindows=attr(ax,kAXWindowsAttribute as String) as? [AXUIElement]
        receipt["axWindowCount"]=rawWindows?.count ?? -1
        receipt["scanPerformed"]=true
        guard let aw=rawWindows,aw.count==1 else {
            #if GE_KERNEL_IDENTITY
            need(diagnosticIdentity()==identity && ownedWindow().0==expected && NSWorkspace.shared.frontmostApplication?.processIdentifier==pid,"native identity changed during incomplete AX observation")
            #endif
            receipt["scanComplete"]=false;emit(receipt);exit(0)
        }
        var queue=aw.map{($0,0)}, visited=[AXUIElement](), at=0, foreign=0, unknown=0, clipped=0, childrenErrors=0
        var rows=[[String:Any]](), tally=[String:Int](), fixedMatches=[[String:Any]]()
        while at<queue.count && at<5000 {
            let (node,depth)=queue[at];at+=1
            if visited.contains(where:{CFEqual($0,node)}){continue}
            visited.append(node)
            var owner:pid_t=0
            guard AXUIElementGetPid(node,&owner) == .success && owner==pid else {foreign+=1;continue}
            let role=attr(node,kAXRoleAttribute as String) as? String ?? ""
            if role.isEmpty {unknown+=1}
            tally[role,default:0]+=1
            let box=bounds(node)
            let inWindow=box.map{rect.contains($0)} ?? false
            let title=attr(node,kAXTitleAttribute as String) as? String
            let desc=attr(node,kAXDescriptionAttribute as String) as? String
            let placeholder=attr(node,kAXPlaceholderValueAttribute as String) as? String
            // Never read AXValue of text fields or other editable controls.
            let value=role=="AXStaticText" || role=="AXHeading" || role=="AXRadioButton" ? attr(node,kAXValueAttribute as String) as? String : nil
            let names=[title,desc,placeholder,value].compactMap{$0}
            let matched=names.filter {fixed.contains($0)}
            let isControl=["AXWindow","AXWebArea","AXTabGroup","AXTab","AXTabButton","AXRadioButton","AXButton","AXHeading","AXStaticText","AXGroup","AXDialog"].contains(role)
            var row:[String:Any]=["ownerPid":owner,"depth":depth,"role":role,"inWindow":inWindow,
                "names":Array(Set(matched)).sorted()]
            // Capture actual accessible control names (not editable or
            // arbitrary static text values), including an unexpected renamed
            // tab, while excluding host paths, URLs and account-like text.
            let namedControl=["AXWindow","AXWebArea","AXTabGroup","AXTab","AXTabButton","AXRadioButton","AXButton","AXHeading","AXDialog"].contains(role)
            if namedControl {
                func safeName(_ raw:String?) -> String? {
                    guard let raw=raw,!raw.isEmpty,raw.count<=100,
                        raw.rangeOfCharacter(from:CharacterSet.controlCharacters)==nil,
                        raw.rangeOfCharacter(from:CharacterSet(charactersIn:"/@\\:"))==nil else{return nil}
                    return raw
                }
                if let name=safeName(title){row["title"]=name}
                if let name=safeName(desc){row["description"]=name}
            }
            if let box=box {row["bounds"]=boxArray(box)}
            if let sub=attr(node,kAXSubroleAttribute as String) as? String {row["subrole"]=sub}
            if let id=attr(node,"AXDOMIdentifier") as? String,["work-tab-repositories","work-tab-mywork"].contains(id){row["domId"]=id}
            for key in ["AXEnabled","AXSelected","AXFocused","AXHidden"] {
                if let v=attr(node,key) as? Bool {row[key]=v}
            }
            if role=="AXRadioButton",let v=attr(node,kAXValueAttribute as String) as? NSNumber {row["radioValue"]=v.intValue}
            if !matched.isEmpty {if fixedMatches.count<256 {fixedMatches.append(row)} else {clipped+=1}}
            if depth<=3 || (isControl && inWindow) {
                if rows.count<256 {rows.append(row)} else {clipped+=1}
            }
            var childrenRaw:CFTypeRef?
            let childStatus=AXUIElementCopyAttributeValue(node,kAXChildrenAttribute as CFString,&childrenRaw)
            if childStatus == .success,let children=childrenRaw as? [AXUIElement] {
                queue.append(contentsOf:children.map{($0,depth+1)})
            } else if childStatus != .noValue && childStatus != .attributeUnsupported {
                childrenErrors+=1
            }
        }
        let post=ownedWindow()
        #if GE_KERNEL_IDENTITY
        need(diagnosticIdentity()==identity,"native identity changed during AX observation")
        #endif
        need(post.0==expected && post.1==rect && NSWorkspace.shared.frontmostApplication?.processIdentifier==pid,"exact owned window changed during AX scan")
        receipt["visited"]=visited.count;receipt["foreignSkipped"]=foreign;receipt["unknownRole"]=unknown
        receipt["childrenErrors"]=childrenErrors;receipt["rowsClipped"]=clipped;receipt["roleTally"]=tally;receipt["nodes"]=rows;receipt["fixedMatches"]=fixedMatches
        receipt["scanComplete"]=at==queue.count && at<5000 && foreign==0 && unknown==0 && clipped==0 && childrenErrors==0
        emit(receipt);exit(0)
    }
}
if operation == "ready" {
    #if GE_KERNEL_IDENTITY
    let readyIdentity=exactCoreIdentity()
    #endif
    let app = appIdentity()
    need(ownedWindow().0 == expected, "original owned window changed")
    need(AXIsProcessTrusted() && CGPreflightPostEventAccess(), "existing native input grants unavailable")
    // Activate only the exact app before reading the actual WKWebView AX tree,
    // as the previously verified signed global Mac journey did.
    if NSWorkspace.shared.frontmostApplication?.processIdentifier != pid {
        #if GE_KERNEL_IDENTITY
        need(exactCoreIdentity()==readyIdentity,"kernel changed before exact activation")
        #endif
        need(app.activate(options: []), "exact fixture activation refused")
        for _ in 0..<30 {
            if NSWorkspace.shared.frontmostApplication?.processIdentifier == pid { break }
            usleep(100000)
        }
    }
    let (id, rect) = ownedWindow()
    need(id == expected && NSWorkspace.shared.frontmostApplication?.processIdentifier == pid,
         "original owned foreground window changed before readiness")
    let readiness=actualReady(rect)
    let post=ownedWindow()
    need(post.0==id && post.1==rect && NSWorkspace.shared.frontmostApplication?.processIdentifier==pid,"window changed during readiness")
    var receipt:[String:Any]=["pid":pid,"window":id,"binary":binary,"bundle":bundle,
        "bundleId":bundleId,"width":rect.width,"height":rect.height,"foregroundVerified":true,"ready":readiness]
    #if GE_KERNEL_IDENTITY
    need(exactCoreIdentity()==readyIdentity,"kernel changed during readiness")
    receipt["kernelIdentity"]=readyIdentity
    #endif
    emit(receipt)
    exit(0)
}
if operation == "quit" {
    #if GE_KERNEL_IDENTITY
    let identity=diagnosticIdentity()
    need(identity["startSeconds"]==env["GE_MAC_DIAGNOSTIC_START_SEC"] && identity["startMicroseconds"]==env["GE_MAC_DIAGNOSTIC_START_USEC"],"wrong exact diagnostic cleanup child")
    #endif
    _ = appIdentity()
    need(NSWorkspace.shared.frontmostApplication?.processIdentifier == pid &&
         ownedWindow().0 == expected && AXIsProcessTrusted() && CGPreflightPostEventAccess(),
         "foreground/window/grants changed before normal Quit")
    // Actual native macOS Cmd+Q (ANSI Q = 12). No sends to the session event tap.
    guard let down = CGEvent(keyboardEventSource: nil, virtualKey: 12, keyDown: true),
          let up = CGEvent(keyboardEventSource: nil, virtualKey: 12, keyDown: false) else {
        need(false, "cannot create exact native Quit key pair"); exit(1)
    }
    down.flags = .maskCommand
    up.flags = .maskCommand
    #if GE_KERNEL_IDENTITY
    need(diagnosticIdentity()==identity,"native identity changed before normal Quit")
    #endif
    down.postToPid(pid)
    up.postToPid(pid)
    var quitReceipt:[String:Any]=["pid": pid, "window": expected, "binary": binary, "bundle": bundle,
          "operation": "targeted native Cmd+Q", "foregroundVerified": true,
          "accessibilityExistingGrant": true, "eventExistingGrant": true,
          "permissionsChanged": false, "globalInputPosted": false, "signalSent": false]
    #if GE_KERNEL_IDENTITY
    quitReceipt["kernelIdentity"]=identity
    #endif
    emit(quitReceipt);exit(0)
}
if operation == "retired" {
    // Run AFTER the launching parent has waited with actual status zero.
    errno = 0
    let absent = kill(pid, 0) == -1 && errno == ESRCH
    let appAbsent = NSRunningApplication(processIdentifier: pid).map { $0.isTerminated } ?? true
    let noBundle = !NSWorkspace.shared.runningApplications.contains {
        !$0.isTerminated && ($0.bundleURL.map { canonical($0.path) } == bundle ||
          $0.executableURL.map { canonical($0.path) } == binary)
    }
    let noWindow = !windows(false).contains {
        ($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == pid ||
        ($0[kCGWindowNumber as String] as? NSNumber)?.uint32Value == expected
    }
    need(absent && appAbsent && noBundle && noWindow,
         "exact process, bundle or window not retired")
    emit(["pid": pid, "window": expected, "binary": binary, "bundle": bundle,
          "pidAbsent": absent, "runningApplicationAbsent": appAbsent,
          "exactBundleNotRunning": noBundle, "windowAbsent": noWindow,
          "windowServerAvailable": true])
    exit(0)
}

// Restart-only user-level accessibility operations; fixed synthetic repo.
if env["GE_SIGNED_NATIVE_UI"] == "core-open-restart" {
    #if GE_KERNEL_IDENTITY
    let coreIdentity=exactCoreIdentity()
    func coreCheck(){need(exactCoreIdentity()==coreIdentity,"exact kernel identity changed")}
    func coreEmit(_ raw:[String:Any]){coreCheck();var row=raw;row["kernelIdentity"]=coreIdentity;emit(row)}
    let repo = root + "/FixtureRepo"
    let safe = CharacterSet(charactersIn:"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~!*'()")
    func encoded(_ value:String) -> String {
        guard let result = value.addingPercentEncoding(withAllowedCharacters:safe) else { need(false,"cannot encode exact synthetic path");exit(1) }
        return result
    }
    // JSONSerialization withoutEscapingSlashes exactly matches the release's
    // JSON.stringify(["repository", path]) for this absolute synthetic path.
    guard let rawId = try? JSONSerialization.data(withJSONObject:["repository",repo],options:[.withoutEscapingSlashes]),
          let identity = String(data:rawId,encoding:.utf8) else {need(false,"cannot derive exact repository tab");exit(1)}
    let tabId = "work-tab-" + encoded(identity), gridId = "repo-grid-" + encoded(repo)
    func ensureForeground() -> CGRect {
        coreCheck()
        let current = ownedWindow()
        need(current.0 == expected && NSWorkspace.shared.frontmostApplication?.processIdentifier == pid &&
             AXIsProcessTrusted() && CGPreflightPostEventAccess(),"original foreground/grants changed")
        coreCheck();return current.1
    }
    if operation == "restart-duplicate" || operation == "restart-duplicate-initial" {
        guard let duplicateText=env["GE_MAC_RESTART_DUP_PID"],let child=Int32(duplicateText),child>1,child != pid else {need(false,"wrong exact duplicate process");exit(1)}
        let retired=env["GE_MAC_RESTART_DUP_RETIRED"]=="1",initial=operation=="restart-duplicate-initial"
        need(!initial || !retired,"initial duplicate must be live")
        var initialKernel:[String:String]?=nil
        if !retired {
            initialKernel=kernelIdentityFor(child)
            if !initial {need(initialKernel?["startSeconds"]==env["GE_MAC_RESTART_DUP_START_SEC"] && initialKernel?["startMicroseconds"]==env["GE_MAC_RESTART_DUP_START_USEC"],"duplicate kernel identity changed")}
        }
        func duplicateCheck(){
            if retired {errno=0;need(kill(child,0)==(-1) && errno==ESRCH,"retired duplicate PID still present")}
            else {
                need(kernelIdentityFor(child)==initialKernel,"duplicate kernel identity changed during roster")
            }
        }
        duplicateCheck()
        let (id,_)=ownedWindow()
        need(id==expected,"primary window changed during duplicate launch")
        let roster=windows(true)
        let primaryWindows=roster.filter{($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value==pid && ($0[kCGWindowLayer as String] as? NSNumber)?.intValue==0}
        let duplicateWindows=roster.filter{($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value==child}
        let sameBundle=NSWorkspace.shared.runningApplications.filter{!$0.isTerminated && ($0.bundleURL.map{canonical($0.path)}==bundle || $0.executableURL.map{canonical($0.path)}==binary)}
        need(primaryWindows.count==1 && duplicateWindows.isEmpty && sameBundle.allSatisfy{[pid,child].contains($0.processIdentifier)} && sameBundle.filter{$0.processIdentifier==pid}.count==1,"unexpected duplicate visible app or foreign bundle")
        duplicateCheck()
        let start=coreIdentity["startSeconds"]!+":"+coreIdentity["startMicroseconds"]!
        var receipt:[String:Any]=["pid":pid,"window":id,"duplicatePid":child,"onlyPrimaryWindow":true,"primaryLaunch":start,"bundlePids":sameBundle.map{$0.processIdentifier},"duplicateRetired":retired]
        if let k=initialKernel{receipt["duplicateKernelIdentity"]=k}
        coreEmit(receipt);exit(0)
    }
    if operation == "restart-identity" {
        let _=ensureForeground()
        let start=coreIdentity["startSeconds"]!+":"+coreIdentity["startMicroseconds"]!
        coreEmit(["pid":pid,"window":expected,"start":start,"binary":binary,"bundle":bundle]);exit(0)
    }
    func nodeRole(_ item:AXUIElement)->String {attr(item,kAXRoleAttribute as String) as? String ?? ""}
    func positive(_ item:AXUIElement)->Bool { (attr(item,kAXEnabledAttribute as String) as? Bool)==true }
    func matchesId(_ item:AXUIElement,_ id:String)->Bool {
        // WKWebView may expose either accessibility identifier or DOM
        // identifier. If both are present and conflict, refuse the node.
        let values=["AXDOMIdentifier",kAXIdentifierAttribute as String].compactMap{attr(item,$0) as? String}.filter{ !$0.isEmpty }
        return !values.isEmpty && values.allSatisfy{$0==id}
    }
    func actualSelected(_ item:AXUIElement)->Bool{
        if let value=attr(item,kAXSelectedAttribute as String) as? Bool {return value}
        if nodeRole(item)=="AXRadioButton",let value=attr(item,kAXValueAttribute as String) as? NSNumber {return value.intValue==1}
        return false
    }
    // #263 actual owned WKWebView census exposed the exact FixtureRepo
    // DOM option as AXStaticText. Never add this role to the generic list.
    struct StaticGridWitness: Equatable {
        let target: CGRect
        let listbox: CGRect
        let repositoryTab: CGRect
        let gridId: String
        let nameClass: String
        func receipt()->[String:Any] {
            func edges(_ r:CGRect)->[CGFloat]{[r.minX,r.minY,r.maxX,r.maxY]}
            return ["gridId":gridId,"name":"FixtureRepo","nameClass":nameClass,"role":"AXStaticText",
                "listboxId":"repo-list-listbox","listboxName":"Repositories","listboxRole":"AXList",
                "repositoryTabId":"work-tab-repositories","repositoryTabSelected":true,
                "targetBounds":edges(target),"listboxBounds":edges(listbox),"repositoryTabBounds":edges(repositoryTab),
                "ownedGridMatches":1,"ownedListboxMatches":1,"listboxAncestorCount":1,
                "enabled":true,"pressAvailable":true,"actionStatus":0]
        }
    }
    func exactName(_ item:AXUIElement,_ name:String)->Bool {
        [kAXTitleAttribute,kAXDescriptionAttribute].compactMap{attr(item,$0 as String) as? String}.contains(name)
    }
    func claimsId(_ item:AXUIElement,_ id:String)->Bool {
        ["AXDOMIdentifier",kAXIdentifierAttribute as String].contains{attr(item,$0) as? String==id}
    }
    func possibleRepositoryList(_ item:AXUIElement)->Bool {
        claimsId(item,"repo-list-listbox") || (nodeRole(item)=="AXList" && exactName(item,"Repositories"))
    }
    // Categorical only: the frozen RepoList option has the exact tooltip
    // repoDisplayName(repo) + " · " + repo.path. Aggregated AX text is
    // diagnostic-only, never an arbitrary prefix/name match for an action.
    func gridNameCategory(_ item:AXUIElement,_ attribute:String)->String {
        guard let name=attr(item,attribute) as? String,!name.isEmpty else{return "unavailable"}
        if name=="FixtureRepo"{return "fixed-name"}
        if name=="FixtureRepo · "+repo{return "frozen-tooltip"}
        // #276 actual owned screenshot + frozen grid CSS: visible name is
        // FixtureRepo and the exact clean synthetic source branch is main.
        // Accept only complete two-token native labels, never a prefix or
        // other branch, path, button label, arbitrary suffix or OCR target.
        if [" ","  ",", ",",","\n","\r\n","\t","\u{00a0}"].contains(where:{name=="FixtureRepo"+$0+"main"}){return "frozen-visible-main"}
        if name.hasPrefix("FixtureRepo ") || name.hasPrefix("FixtureRepo,") || name.hasPrefix("FixtureRepo\n"){
            // Further classification is read-only, never an action permit.
            let mainToken=name.components(separatedBy:CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn:","))).contains("main")
            let exactPath=name.contains(repo)
            if exactPath && mainToken{return "aggregate-path-main"}
            if exactPath{return "aggregate-path"}
            if mainToken{return "aggregate-main"}
            return "aggregate-other"
        }
        return "other"
    }
    func staticGridAssessment(_ row:OwnedAXNode,_ rows:[OwnedAXNode],_ rect:CGRect)->([String:Any],StaticGridWitness?) {
        let item=row.item
        let title=gridNameCategory(item,kAXTitleAttribute as String)
        let description=gridNameCategory(item,kAXDescriptionAttribute as String)
        let names=[title,description]
        let nameClass:String?=names.contains("fixed-name") ? "fixed-name" :
            (names.contains("frozen-tooltip") ? "frozen-tooltip" :
            (names.contains("frozen-visible-main") ? "frozen-visible-main" : nil))
        let box=bounds(item)
        let gridMatches=rows.filter{claimsId($0.item,gridId)}.count
        let lists=rows.filter{possibleRepositoryList($0.item)}
        let list:AXUIElement?=lists.count==1 ? lists[0].item : nil
        let listBox=list.flatMap{bounds($0)}
        let listAncestorCount=row.ancestors.filter{possibleRepositoryList($0)}.count
        let cfAncestorCount=list.map{candidate in row.ancestors.filter{CFEqual($0,candidate)}.count} ?? 0
        let tabs=rows.filter{claimsId($0.item,"work-tab-repositories")}
        let tab:OwnedAXNode?=tabs.count==1 ? tabs[0] : nil
        let tabBox=tab.flatMap{bounds($0.item)}
        let tabGroupCount=tab.map{candidate in candidate.ancestors.filter{a in
            nodeRole(a)=="AXTabGroup" && attr(a,kAXTitleAttribute as String) as? String=="Work documents" && positive(a) &&
            bounds(a).map{group in rect.contains(group) && tabBox.map{group.contains($0)}==true}==true
        }.count} ?? 0
        var actions:CFArray?
        let actionStatus=AXUIElementCopyActionNames(item,&actions)
        let press=actionStatus == .success && (actions as? [String])?.contains(kAXPressAction as String)==true
        var checks=[String:Bool]()
        checks["targetRole"]=nodeRole(item)=="AXStaticText"
        checks["targetDom"]=attr(item,"AXDOMIdentifier") as? String==gridId
        checks["targetIds"]=matchesId(item,gridId)
        checks["targetName"]=nameClass != nil
        checks["targetEnabled"]=positive(item)
        checks["targetInside"]=box.map{rect.contains($0)}==true
        checks["uniqueGrid"]=gridMatches==1
        checks["uniqueList"]=lists.count==1
        checks["listRole"]=list.map{nodeRole($0)=="AXList"}==true
        checks["listDom"]=list.map{attr($0,"AXDOMIdentifier") as? String=="repo-list-listbox"}==true
        checks["listIds"]=list.map{matchesId($0,"repo-list-listbox")}==true
        checks["listName"]=list.map{exactName($0,"Repositories")}==true
        checks["listEnabled"]=list.map{positive($0)}==true
        checks["listInside"]=listBox.map{rect.contains($0)}==true
        checks["listContainsTarget"]=listBox.map{outer in box.map{outer.contains($0)}==true}==true
        checks["oneListAncestor"]=listAncestorCount==1
        checks["oneExactCFAncestor"]=cfAncestorCount==1
        checks["uniqueTab"]=tabs.count==1
        checks["tabRole"]=tab.map{nodeRole($0.item)=="AXRadioButton"}==true
        checks["tabDom"]=tab.map{attr($0.item,"AXDOMIdentifier") as? String=="work-tab-repositories"}==true
        checks["tabIds"]=tab.map{matchesId($0.item,"work-tab-repositories")}==true
        checks["tabTitle"]=tab.map{attr($0.item,kAXTitleAttribute as String) as? String=="Repositories"}==true
        checks["tabEnabled"]=tab.map{positive($0.item)}==true
        checks["tabInside"]=tabBox.map{rect.contains($0)}==true
        checks["tabGroup"]=tabGroupCount==1
        checks["tabRepositoryControl"]=tab.map{repositoryControl($0,rect)}==true
        checks["tabSelected"]=tab.map{actualSelected($0.item)}==true
        checks["pressAvailable"]=press
        let accepted=checks.values.allSatisfy{$0}
        let report:[String:Any]=["titleClass":title,"descriptionClass":description,"checks":checks,
            "gridMatches":gridMatches,"listMatches":lists.count,"listAncestorCount":listAncestorCount,
            "cfAncestorCount":cfAncestorCount,"tabMatches":tabs.count,"tabGroupCount":tabGroupCount,
            "actionStatus":Int(actionStatus.rawValue),"accepted":accepted]
        guard accepted,let box=box,let listBox=listBox,let tabBox=tabBox,let nameClass=nameClass else{return (report,nil)}
        return (report,StaticGridWitness(target:box,listbox:listBox,repositoryTab:tabBox,gridId:gridId,nameClass:nameClass))
    }
    func gridAssessments(_ rows:[OwnedAXNode],_ rect:CGRect)->[[String:Any]] {
        let candidates=rows.filter{claimsId($0.item,gridId)}
        need(candidates.count<=8,"bounded exact grid assessments exceeded")
        return candidates.map{staticGridAssessment($0,rows,rect).0}
    }
    // Read-only targeted census. #261 proved registration and the Repositories
    // AXPress, but retained no post-press AX tree. Do not infer a new selector
    // from that failure. Expose only fixed synthetic controls, their geometry,
    // ownership-checked ancestry and exact identifier/status comparisons.
    if operation == "restart-grid-diagnostic" {
        need(env["GE_MAC_RESTART_LOCATE_ONLY"]=="1","read-only grid diagnostic mode required")
        let rect=ensureForeground(),ax=AXUIElementCreateApplication(pid)
        let scan=walkOwnedAX(ax,rect)
        let listId="repo-list-"+repo.replacingOccurrences(of:"[^A-Za-z0-9_-]",with:"_",options:.regularExpression)
        let wanted:[String:String]=["repositoriesTab":"work-tab-repositories","fixtureTab":tabId,"repositoriesPanel":"work-repositories-panel","repositoryPanel":"work-repository-panel","listbox":"repo-list-listbox","gridOption":gridId,"listOption":listId]
        let allowedNames:Set<String>=["Repositories","Repository layout","Grid","List","FixtureRepo","No repositories yet.","No repositories match."]
        func readIDs(_ element:AXUIElement)->[String:String] {
            var result=[String:String]()
            for (type,attribute) in [("dom","AXDOMIdentifier"),("identifier",kAXIdentifierAttribute as String)] {
                guard let raw=attr(element,attribute) as? String,!raw.isEmpty else {result[type]="unavailable";continue}
                if let exact=wanted.first(where:{$0.value==raw}) {result[type]=exact.key}
                else if raw.hasPrefix("repo-grid-") && String(raw.dropFirst("repo-grid-".count)).removingPercentEncoding==repo {result[type]="gridOptionAlternateEncoding"}
                else {result[type]="other"}
            }
            return result
        }
        func knownNames(_ element:AXUIElement)->[String] {
            let title=[kAXTitleAttribute,kAXDescriptionAttribute].compactMap { attr(element,$0 as String) as? String }
            var names=Set(title.filter{allowedNames.contains($0)})
            // The frozen card's accessible name can aggregate the branch
            // label or exact title tooltip. Classify only the fixed fixture
            // token; never emit arbitrary text or a containing string.
            if title.contains(where:{$0=="FixtureRepo · "+repo || $0.hasPrefix("FixtureRepo ") || $0.hasPrefix("FixtureRepo,") || $0.hasPrefix("FixtureRepo\n")}) {
                names.insert("FixtureRepo")
            }
            return Array(names).sorted()
        }
        func safeRole(_ element:AXUIElement)->String {
            guard let role=attr(element,kAXRoleAttribute as String) as? String,role.count<=64,
                  role.range(of:"^AX[A-Za-z0-9]+$",options:.regularExpression) != nil else{return "unavailable-or-other"}
            return role
        }
        func boolean(_ element:AXUIElement,_ attribute:String)->String {
            guard let value=attr(element,attribute) as? Bool else{return "unavailable"}
            return value ? "true":"false"
        }
        var candidates=[[String:Any]](),listboxDescendants=0
        for row in scan.rows {
            let element=row.item,ids=readIDs(element),names=knownNames(element)
            let listAncestors=row.ancestors.filter { element in
                readIDs(element).values.contains("listbox") ||
                (["AXList","AXListBox"].contains(safeRole(element)) && knownNames(element).contains("Repositories"))
            }
            if !listAncestors.isEmpty {listboxDescendants+=1}
            let marked=ids.values.contains{ $0 != "other" && $0 != "unavailable" }
            // Preserve every proven owned listbox descendant's role/status
            // even when native accessibility omits its ID/label. No
            // arbitrary node names/values or identifiers are logged.
            if !marked && names.isEmpty && listAncestors.isEmpty {continue}
            let role=safeRole(element),box=bounds(element)
            var actions:CFArray?
            let actionStatus=AXUIElementCopyActionNames(element,&actions)
            let press=actionStatus == .success && ((actions as? [String])?.contains(kAXPressAction as String)==true)
            var candidate:[String:Any]=["role":role,"identifiers":ids,"labels":names,"enabled":boolean(element,kAXEnabledAttribute as String),"selected":boolean(element,kAXSelectedAttribute as String),"listboxAncestorCount":listAncestors.count,"pressAvailable":press,"actionStatus":Int(actionStatus.rawValue),"insideWindow":box.map{rect.contains($0)} ?? false]
            if let box=box {candidate["bounds"]=[box.minX,box.minY,box.maxX,box.maxY]}
            // Radio and ARIA pressed buttons may expose state via AXValue.
            // Record only numeric values 0 or 1, never arbitrary field text.
            if let value=attr(element,kAXValueAttribute as String) as? NSNumber,
               [0.0,1.0].contains(value.doubleValue) {candidate["binaryAXValue"]=value.intValue}
            candidates.append(candidate)
            need(candidates.count<=64,"bounded synthetic grid census exceeded")
        }
        need(ensureForeground()==rect,"foreground changed around read-only grid census")
        coreEmit(["pid":pid,"window":expected,"operation":operation,"locatorOnly":true,"readOnly":true,"globalInputPosted":false,"expectedGridId":gridId,"expectedListId":listId,"expectedTabId":tabId,"windowRect":[rect.minX,rect.minY,rect.maxX,rect.maxY],"visited":scan.visited,"ownedNodes":scan.rows.count,"prunedNativeChrome":scan.prunedNativeChrome,"listboxDescendants":listboxDescendants,"candidates":candidates,"staticGridAssessments":gridAssessments(scan.rows,rect),"foreignContentTraversed":false]);exit(0)
    }
    let allowedOps:Set<String> = ["restart-repositories","restart-create","restart-field-name","restart-field-path","restart-confirm-create","restart-grid","restart-selected"]
    if allowedOps.contains(operation) {
        let rect=ensureForeground()
        let ax=AXUIElementCreateApplication(pid)
        func nodeNames(_ item:AXUIElement)->[String] {
            [kAXTitleAttribute,kAXDescriptionAttribute,kAXPlaceholderValueAttribute].compactMap{attr(item,$0 as String) as? String}
        }
        func insideDialog(_ ancestry:[AXUIElement])->Bool{
            return ancestry.contains{ a in
                let role=nodeRole(a), subrole=attr(a,kAXSubroleAttribute as String) as? String
                return (role=="AXDialog" || subrole=="AXDialog" || (role=="AXGroup" && nodeNames(a).contains("Create a new repository"))) && nodeNames(a).contains("Create a new repository")
            }
        }
        func staticGridException(_ row:OwnedAXNode,_ rows:[OwnedAXNode])->StaticGridWitness? {
            guard operation=="restart-grid" else{return nil}
            return staticGridAssessment(row,rows,rect).1
        }
        func locate()->(AXUIElement,CGRect,String,StaticGridWitness?) {
            coreCheck()
            var result=[(AXUIElement,CGRect,String,StaticGridWitness?)]()
            let rows=walkOwnedAX(ax,rect).rows
            for row in rows {
                let item=row.item,ancestors=row.ancestors
                let role=nodeRole(item),names=nodeNames(item)
                var match=false
                var staticWitness:StaticGridWitness?=nil
                switch operation {
                case "restart-repositories": match=repositoryControl(row,rect)
                case "restart-create": match=role=="AXButton" && names.contains("Create") && !insideDialog(ancestors)
                case "restart-field-name": match=role=="AXTextField" && (names.contains("Name") || names.contains("repository name")) && insideDialog(ancestors)
                case "restart-field-path": match=role=="AXTextField" && (names.contains("Local path") || names.contains("Type, paste, or choose a folder…")) && insideDialog(ancestors)
                case "restart-confirm-create": match=role=="AXButton" && names.contains("Create repository") && insideDialog(ancestors)
                case "restart-grid":
                    if role=="AXStaticText" {staticWitness=staticGridException(row,rows);match=staticWitness != nil}
                    else {match=["AXRow","AXRadioButton","AXButton","AXListBoxOption","AXOption"].contains(role) && matchesId(item,gridId)}
                case "restart-selected": match=["AXRadioButton","AXTab","AXTabButton"].contains(role) && matchesId(item,tabId) && actualSelected(item)
                default: break
                }
                if match,let box=bounds(item),rect.contains(box),positive(item){result.append((item,box,role,staticWitness))}
            }
            coreCheck()
            if operation=="restart-grid" && result.count != 1 {
                let reports=gridAssessments(rows,rect)
                // Compact categorical reason list, no arbitrary labels or values.
                let reasons=reports.map{r in
                    let checks=r["checks"] as? [String:Bool] ?? [:]
                    return ["titleClass":r["titleClass"] ?? "unavailable","descriptionClass":r["descriptionClass"] ?? "unavailable","failed":checks.filter{!$0.value}.keys.sorted()] as [String:Any]
                }
                if let data=try? JSONSerialization.data(withJSONObject:reasons,options:[.sortedKeys]) {
                    FileHandle.standardError.write(Data("STATIC_GRID_PREDICATES ".utf8));FileHandle.standardError.write(data);FileHandle.standardError.write(Data([10]))
                }
            }
            need(result.count==1,"exact owned visible restart control missing or ambiguous")
            return result[0]
        }
        let (target,box,role,staticWitness)=locate()
        coreCheck()
        let indexNavigation=(env["GE_MAC_INDEX_ONLY"]=="1" || env["GE_MAC_SYNC_ONLY"]=="1" || env["GE_MAC_WORKTREE_ONLY"]=="1" || env["GE_MAC_MR_ONLY"]=="1" || env["GE_MAC_AGENT_ONLY"]=="1") && operation=="restart-repositories"
        let repositoryNavigation:[String:Any]=["id":"work-tab-repositories","label":"Repositories","role":"AXRadioButton","group":"Work documents","enabled":true,"bounds":[box.minX,box.minY,box.maxX,box.maxY]]
        if env["GE_MAC_RESTART_LOCATE_ONLY"]=="1" {
            need(ensureForeground()==rect,"foreground changed around read-only locator")
            var receipt:[String:Any]=["pid":pid,"window":expected,"operation":operation,"role":role,"bounds":[box.minX,box.minY,box.maxX,box.maxY],"locatorOnly":true]
            if let witness=staticWitness{receipt["staticGrid"]=witness.receipt()}
            if indexNavigation{receipt["repositoryNavigation"]=repositoryNavigation}
            coreEmit(receipt);exit(0)
        }
        if operation != "restart-selected" {
            guard let raw=env["GE_MAC_RESTART_EXPECTED_CONTROL"],let data=raw.data(using:.utf8),
                  let expectedControl=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any],
                  Set(expectedControl.keys)==Set(indexNavigation ? ["role","bounds","repositoryNavigation"] : (staticWitness == nil ? ["role","bounds"]:["role","bounds","staticGrid"])),
                  let expectedRole=expectedControl["role"] as? String,
                  let expectedBounds=expectedControl["bounds"] as? [NSNumber] else {need(false,"missing exact read-only control receipt");exit(1)}
            need(expectedRole==role && expectedBounds.map{$0.doubleValue}==[Double(box.minX),Double(box.minY),Double(box.maxX),Double(box.maxY)],"control identity geometry changed after readiness")
            if indexNavigation {
                guard let prior=expectedControl["repositoryNavigation"] as? [String:Any] else{need(false,"missing exact Repositories navigation witness");exit(1)}
                need(NSDictionary(dictionary:prior).isEqual(NSDictionary(dictionary:repositoryNavigation)),"Repositories navigation changed after locator")
            }
            if let witness=staticWitness {
                guard let prior=expectedControl["staticGrid"] as? [String:Any] else{need(false,"missing exact AXStaticText structural receipt");exit(1)}
                need(NSDictionary(dictionary:prior).isEqual(NSDictionary(dictionary:witness.receipt())),"AXStaticText structure changed after readiness")
            }
        }
        if operation=="restart-field-name" || operation=="restart-field-path" {
            let targetValue=operation=="restart-field-name" ? "FixtureRepo":root
            need((attr(target,kAXValueAttribute as String) as? String) == "","fresh synthetic field must be empty")
            let (again,newBox,newRole,newWitness)=locate()
            need(CFEqual(target,again) && newBox==box && newRole==role && newWitness==staticWitness && ensureForeground()==rect,"field identity changed")
            coreCheck()
            var settable=DarwinBoolean(false)
            need(AXUIElementIsAttributeSettable(target,kAXFocusedAttribute as CFString,&settable) == .success && settable.boolValue &&
                 AXUIElementSetAttributeValue(target,kAXFocusedAttribute as CFString,kCFBooleanTrue) == .success,"exact editable native focus unavailable")
            coreCheck()
            guard let focused=attr(ax,kAXFocusedUIElementAttribute as String),CFGetTypeID(focused)==AXUIElementGetTypeID() else {need(false,"exact actual focused element absent");exit(1)}
            need(CFEqual(focused,target) && ensureForeground()==rect,"actual focused native field changed")
            guard let down=CGEvent(keyboardEventSource:nil,virtualKey:0,keyDown:true),let up=CGEvent(keyboardEventSource:nil,virtualKey:0,keyDown:false) else {need(false,"cannot create targeted Unicode input");exit(1)}
            let units=Array(targetValue.utf16)
            units.withUnsafeBufferPointer{ data in
                down.keyboardSetUnicodeString(stringLength:data.count,unicodeString:data.baseAddress)
                up.keyboardSetUnicodeString(stringLength:data.count,unicodeString:data.baseAddress)
            }
            coreCheck();down.postToPid(pid);up.postToPid(pid);coreCheck()
            // Real native text-entry value must be observed before submit.
            for _ in 0..<30 {
                if (attr(target,kAXValueAttribute as String) as? String)==targetValue {break}
                usleep(100000)
            }
            need((attr(target,kAXValueAttribute as String) as? String)==targetValue && ensureForeground()==rect,"native text input or foreground changed")
            coreEmit(["pid":pid,"window":expected,"operation":operation,"nativeValue":targetValue,"globalInputPosted":false]);exit(0)
        }
        if operation=="restart-selected" {
            need(actualSelected(target) && matchesId(target,tabId) && ensureForeground()==rect,"exact selected semantic tab unavailable")
            coreEmit(["pid":pid,"window":expected,"id":tabId,"role":role,"selected":true,"foregroundOwned":true,"nativeAccessibility":true,"bounds":[box.minX,box.minY,box.maxX,box.maxY]]);exit(0)
        }
        let (again,newBox,newRole,newWitness)=locate()
        need(CFEqual(target,again) && newBox==box && newRole==role && newWitness==staticWitness && ensureForeground()==rect,"exact native control changed before press")
        var actions:CFArray?
        need(AXUIElementCopyActionNames(target,&actions) == .success && (actions as? [String])?.contains(kAXPressAction as String)==true,"actual native AXPress unavailable")
        coreCheck()
        need(AXUIElementPerformAction(target,kAXPressAction as CFString) == .success,"actual native AXPress refused")
        need(ensureForeground()==rect,"foreground changed after single native press")
        var receipt:[String:Any]=["pid":pid,"window":expected,"operation":operation,"id":operation=="restart-grid" ? gridId:"","role":role,"globalInputPosted":false]
        if let witness=staticWitness{receipt["staticGrid"]=witness.receipt()}
        if indexNavigation{receipt["repositoryNavigation"]=repositoryNavigation}
        coreEmit(receipt);exit(0)
    }
    if operation=="qual-sync-tools" || operation=="qual-worktree-list" {
        need(env["GE_MAC_LOCATOR_CONTINUATION"]=="1" && env["GE_MAC_RESTART_LOCATE_ONLY"]=="1","exact read-only qualification required")
        let sync=operation=="qual-sync-tools"
        need((sync && matrixLane=="core-git-local-sync") || (!sync && matrixLane=="core-worktree-repo"),"wrong qualification lane")
        let rect=ensureForeground(),ax=AXUIElementCreateApplication(pid)
        let scan=walkOwnedAX(ax,rect),rows=scan.rows
        let selectedId=sync ? tabId : "work-tab-all-worktrees"
        let tabs=rows.filter{claimsId($0.item,selectedId)}
        need(tabs.count==1 && matchesId(tabs[0].item,selectedId) && ["AXRadioButton","AXTab","AXTabButton"].contains(nodeRole(tabs[0].item)) && positive(tabs[0].item) && actualSelected(tabs[0].item),"exact selected qualification tab absent")
        guard let tb=bounds(tabs[0].item),rect.contains(tb) else{need(false,"qualification tab bounds");exit(1)}
        let ownerLabel=sync ? "FixtureRepo":"All worktrees"
        let ownerSubrole=sync ? "AXTabPanel":"AXLandmarkRegion"
        let namedAttrs=[kAXTitleAttribute as String,kAXDescriptionAttribute as String,kAXHelpAttribute as String,kAXValueAttribute as String]
        let categories:[String:String]=[
            "Repository tools":"repository-tools","Tools":"tools-visible","Push in progress":"push-in-progress","Sync":"sync-group",
            "FixtureRepo":"fixture-alpha","FixtureBeta":"fixture-beta","All worktrees":"all-worktrees","Open worktree":"open-worktree","Remove":"remove-forbidden",
            "FixtureWorktree":"fixture-branch","Linked":"linked","Current · Linked":"current-linked","Current · ":"current-prefix-exact","Current ·":"current-prefix-trimmed","Worktrees":"worktrees-tab",
            root:"fixture-root",root+"/FixtureLinkedAlpha":"linked-alpha-full",root+"/FixtureLinkedBeta":"linked-beta-full",
            "/FixtureLinkedAlpha":"linked-alpha-tail","/FixtureLinkedBeta":"linked-beta-tail"
        ]
        func owned(_ item:AXUIElement) {
            var owner:pid_t=0
            need(AXUIElementGetPid(item,&owner) == .success && owner==pid,"qualification node owner changed")
        }
        func category(_ item:AXUIElement)->[String:String] {
            owned(item)
            var result=[String:String]()
            for key in namedAttrs {
                if let value=attr(item,key) as? String {
                    result[key]=categories[value] ?? (value.isEmpty ? "empty":"other")
                } else {result[key]="absent-or-nonstring"}
            }
            return result
        }
        let knownRoles:Set<String>=["","other","AXUnknown","AXWindow","AXGroup","AXScrollArea","AXWebArea","AXTabGroup","AXRadioButton","AXTab","AXTabButton","AXButton","AXMenuButton","AXPopUpButton","AXMenuItem","AXList","AXComboBox","AXDisclosureTriangle","AXStaticText","AXHeading","AXTextField","AXTextArea","AXSearchField","AXCheckBox","AXLink","AXImage","AXMenu","AXMenuBar","AXScrollBar","AXTable","AXRow","AXCell","AXColumn","AXOutline","AXToolbar","AXSplitter","AXSplitGroup","AXDialog","AXLandmarkRegion","AXTabPanel","AXListItem","AXLandmarkNavigation","AXLandmarkMain","AXLandmarkComplementary","AXLandmarkSearch","AXLandmarkBanner","AXLandmarkContentInfo","AXLandmarkForm","AXApplication","AXDocument","AXLayoutArea","AXLayoutItem","AXSeparator","AXProgressIndicator","AXIncrementor","AXValueIndicator","AXSlider","AXDescriptionList","AXTerm","AXDefinition","AXSwitch","AXToggle"]
        func safeRole(_ value:String)->String {knownRoles.contains(value) ? value : "other"}
        let sections=rows.filter{ row in
            owned(row.item)
            let values=[kAXTitleAttribute,kAXDescriptionAttribute,kAXValueAttribute].compactMap{attr(row.item,$0 as String) as? String}
            return nodeRole(row.item)=="AXGroup" && attr(row.item,kAXSubroleAttribute as String) as? String==ownerSubrole && values.contains(ownerLabel)
        }
        need(sections.count==1,"unique exact qualification owner unavailable")
        let section=sections[0].item
        guard let sb=bounds(section),rect.contains(sb) else{need(false,"qualification owner bounds");exit(1)}
        let descendants=rows.filter{$0.ancestors.contains(where:{CFEqual($0,section)})}
        need(descendants.count<=768,"bounded qualification owner census exceeded")
        func node(_ item:AXUIElement)->[String:Any] {
            owned(item)
            guard let slot=rows.firstIndex(where:{CFEqual($0.item,item)}) else{need(false,"qualification node not in scan");exit(1)}
            let r=bounds(item)
            var box=[Double](),contained=false,ownerContained=false
            if let rr=r,[rr.minX,rr.minY,rr.maxX,rr.maxY].allSatisfy({$0.isFinite}),rr.minX<rr.maxX,rr.minY<rr.maxY {
                box=[Double(rr.minX),Double(rr.minY),Double(rr.maxX),Double(rr.maxY)]
                contained=rect.contains(rr);ownerContained=sb.contains(rr)
            }
            var actions:CFArray?
            let status=AXUIElementCopyActionNames(item,&actions)
            let names=actions as? [String] ?? []
            let enabled=attr(item,kAXEnabledAttribute as String) as? Bool
            let expanded=attr(item,kAXExpandedAttribute as String) as? Bool
            return ["slot":slot,"pid":pid,"role":safeRole(nodeRole(item)),"subrole":safeRole(attr(item,kAXSubroleAttribute as String) as? String ?? ""),"labels":category(item),"bounds":box,"contained":contained,"ownerContained":ownerContained,"enabled":enabled.map{$0 ? "yes":"no"} ?? "unsupported","expanded":expanded.map{$0 ? "yes":"no"} ?? "unsupported","pressAvailable":status == .success && names.contains(kAXPressAction as String),"showMenuAvailable":status == .success && names.contains(kAXShowMenuAction as String),"actionStatus":Int(status.rawValue)]
        }
        var candidates=[[String:Any]]()
        var roles=[String:Int]()
        for row in descendants {
            owned(row.item)
            let role=safeRole(nodeRole(row.item));roles[role,default:0]+=1
            let labels=Set(category(row.item).values)
            let known=labels.subtracting(["empty","other","absent-or-nonstring"])
            // Complete structural role census; detailed paths for every
            // source-relevant semantic node and button/list projection.
            let structural=["AXButton","AXMenuButton","AXPopUpButton","AXMenuItem","AXList","AXComboBox","AXDisclosureTriangle"].contains(role)
            var names:CFArray?
            let actionStatus=AXUIElementCopyActionNames(row.item,&names)
            let actionNames=names as? [String] ?? []
            let actionable=actionStatus == .success && (actionNames.contains(kAXPressAction as String) || actionNames.contains(kAXShowMenuAction as String))
            if known.isEmpty && !structural && !actionable {continue}
            need(candidates.count<128 && row.ancestors.count<32,"bounded qualification path census exceeded")
            candidates.append(["path":(row.ancestors+[row.item]).map{node($0)}])
        }
        need(ensureForeground()==rect,"qualification foreground changed")
        coreEmit(["schema":"macos-locator-qualification-v1","operation":operation,"pid":pid,"window":expected,"windowBounds":[rect.minX,rect.minY,rect.maxX,rect.maxY],"tab":["id":selectedId,"selected":true,"role":nodeRole(tabs[0].item),"bounds":[tb.minX,tb.minY,tb.maxX,tb.maxY]],"owner":node(section),"ownedDescendants":descendants.count,"roleCounts":roles,"candidates":candidates,"foreignContentTraversed":false,"locatorOnly":true,"noAction":true,"baselineAdmission":false,"caseAdmitted":false]);exit(0)
    }
    if operation=="qual-sync-menu" || operation=="qual-sync-dialog" {
        need(matrixLane=="core-git-local-sync" && env["GE_MAC_LOCATOR_CONTINUATION"]=="1" && env["GE_MAC_RESTART_LOCATE_ONLY"]=="1","exact popup diagnostic only")
        let rect=ensureForeground(),ax=AXUIElementCreateApplication(pid),scan=walkOwnedAX(ax,rect)
        let labels=["Repository tools","Sync","Push","Push — 1 commit to push to origin/main","Stash your changes and pull?","Stash and reapply","Cancel"]
        let roles:Set<String>=["AXGroup","AXMenu","AXMenuItem","AXButton","AXPopUpButton","AXDialog","AXStaticText","AXHeading","AXWindow","AXTabPanel"]
        func node(_ item:AXUIElement)->[String:Any]{
            var owner:pid_t=0;need(AXUIElementGetPid(item,&owner) == .success && owner==pid,"popup diagnostic owner changed")
            guard let slot=scan.rows.firstIndex(where:{CFEqual($0.item,item)}) else{need(false,"popup node not in exact scan");exit(1)}
            let role=nodeRole(item),sub=attr(item,kAXSubroleAttribute as String) as? String ?? ""
            let matches=[kAXTitleAttribute,kAXDescriptionAttribute,kAXHelpAttribute,kAXValueAttribute].compactMap{attr(item,$0 as String) as? String}.filter{labels.contains($0)}
            var box=[Double](),contained=false
            if let b=bounds(item),[b.minX,b.minY,b.maxX,b.maxY].allSatisfy({$0.isFinite}),b.minX<b.maxX,b.minY<b.maxY{box=[Double(b.minX),Double(b.minY),Double(b.maxX),Double(b.maxY)];contained=rect.contains(b)}
            var a:CFArray?;let status=AXUIElementCopyActionNames(item,&a)
            return ["slot":slot,"pid":pid,"role":roles.contains(role) ? role:"other","subrole":sub=="AXDialog" ? sub:(sub.isEmpty ? "":"other"),"labels":Array(Set(matches)).sorted(),"bounds":box,"contained":contained,"enabled":positive(item),"actionStatus":Int(status.rawValue),"pressAvailable":status == .success && (a as? [String])?.contains(kAXPressAction as String)==true]
        }
        var candidates=[[String:Any]]()
        for row in scan.rows {
            let n=node(row.item)
            if (n["labels"] as? [String])?.isEmpty != false{continue}
            need(candidates.count<64 && row.ancestors.count<32,"bounded popup diagnostic exceeded")
            candidates.append(["path":row.ancestors.map{node($0)}+[n]])
        }
        need(ensureForeground()==rect,"popup diagnostic foreground changed")
        coreEmit(["operation":operation,"pid":pid,"window":expected,"windowBounds":[rect.minX,rect.minY,rect.maxX,rect.maxY],"candidates":candidates,"locatorOnly":true,"noAction":true,"baselineAdmission":false,"foreignContentTraversed":false]);exit(0)
    }
    // Dedicated signed Git index/commit fixture only. No general action API.
    // Labels and ancestry are pinned to frozen ChangesPanel/CommitBox.
    if operation.hasPrefix("sync-") {
        need(env["GE_MAC_SYNC_ONLY"]=="1" && env["GITHUB_REF"]=="refs/heads/test/e2e-signed-macos-beta-cancel-recovery" && env["GE_MAC_INDEX_ACTION_ONLY"]==nil,"dedicated signed local sync only")
        let rect=ensureForeground(),ax=AXUIElementCreateApplication(pid)
        let pull="Pull — 1 commit to pull from origin/main",dialog="Stash your changes and pull?"
        let rules:[String:(String,String,String)]=[
            "sync-fetch":("Fetch","AXButton","Sync actions"),"sync-pull":(pull,"AXButton","Sync actions"),
            "sync-tools":("Repository tools","AXPopUpButton","FixtureRepo"),"sync-push":("Push","AXMenuItem","Repository tools"),
            "sync-offer":("Stash and reapply","AXButton",dialog),"sync-cancel":("Cancel","AXButton",dialog)]
        guard let (label,role,ancestorLabel)=rules[operation] else{need(false,"unknown exact sync control");exit(1)}
        func names(_ item:AXUIElement)->[String]{[kAXTitleAttribute,kAXDescriptionAttribute].compactMap{attr(item,$0 as String) as? String}}
        func sub(_ item:AXUIElement)->String{attr(item,kAXSubroleAttribute as String) as? String ?? ""}
        func boundsRow(_ box:CGRect)->[Double]{[Double(box.minX),Double(box.minY),Double(box.maxX),Double(box.maxY)]}
        let popup=operation=="sync-push" || operation=="sync-offer" || operation=="sync-cancel"
        func locate()->(AXUIElement,[String:Any]){
            coreCheck();let scan=walkOwnedAX(ax,rect),rows=scan.rows
            let tabs=rows.filter{claimsId($0.item,tabId)}
            var selected:[String:Any]?=nil
            if !popup {
                need(tabs.count==1 && matchesId(tabs[0].item,tabId) && ["AXRadioButton","AXTab","AXTabButton"].contains(nodeRole(tabs[0].item)) && positive(tabs[0].item) && actualSelected(tabs[0].item),"sync exact selected checkout unavailable")
                guard let box=bounds(tabs[0].item),rect.contains(box) else{need(false,"sync checkout geometry");exit(1)}
                selected=["id":tabId,"role":nodeRole(tabs[0].item),"bounds":boundsRow(box),"selected":true,"pid":pid,"window":expected,"kernelIdentity":coreIdentity]
            }
            func owner(_ item:AXUIElement)->Bool{
                if !names(item).contains(ancestorLabel){return false}
                if operation=="sync-tools"{return nodeRole(item)=="AXGroup" && sub(item)=="AXTabPanel"}
                if operation=="sync-push"{return nodeRole(item)=="AXMenu"}
                if popup{return nodeRole(item)=="AXGroup" && ancestorLabel==dialog}
                return nodeRole(item)=="AXGroup"
            }
            let owners=rows.filter{owner($0.item)},matches=rows.filter{nodeRole($0.item)==role && names($0.item).contains(label)}
            need(owners.count==1 && matches.count==1,"sync exact owner/candidate count "+String(owners.count)+"/"+String(matches.count))
            let item=matches[0],outer=owners[0].item
            guard let box=bounds(item.item),let outerBox=bounds(outer) else{need(false,"sync control geometry missing");exit(1)}
            need(positive(item.item) && rect.contains(outerBox) && outerBox.contains(box) && item.ancestors.filter{CFEqual($0,outer)}.count==1,"sync exact owner geometry/ancestry missing")
            var a:CFArray?;let status=AXUIElementCopyActionNames(item.item,&a)
            need(status == .success && (a as? [String])?.contains(kAXPressAction as String)==true,"sync native AXPress missing")
            if operation=="sync-tools"{
                need(attr(item.item,kAXExpandedAttribute as String) as? Bool==false &&
                     attr(item.item,kAXTitleAttribute as String) as? String=="Repository tools" &&
                     attr(item.item,kAXDescriptionAttribute as String) as? String=="Repository tools","exact qualified Tools projection changed")
                let banners=item.ancestors.filter{nodeRole($0)=="AXGroup" && sub($0)=="AXLandmarkBanner"}
                need(banners.count==1 && item.ancestors.count>=2 && CFEqual(item.ancestors[item.ancestors.count-2],banners[0]) && nodeRole(item.ancestors.last!)=="AXGroup" &&
                     rows.filter{CFEqual($0.item,banners[0]) && $0.ancestors.filter{CFEqual($0,outer)}.count==1}.count==1,"exact qualified Tools header ancestry changed")
                guard let bannerBox=bounds(banners[0]),let groupBox=bounds(item.ancestors.last!),outerBox.contains(bannerBox),bannerBox.contains(groupBox),groupBox.contains(box) else{need(false,"exact qualified Tools ancestry geometry changed");exit(1)}
            }
            var protectedDialog:[String:Any]?=nil
            if operation=="sync-offer" || operation=="sync-cancel" {
                let heading=rows.filter{nodeRole($0.item)=="AXHeading" && (names($0.item).contains(dialog) || attr($0.item,kAXValueAttribute as String) as? String==dialog) && $0.ancestors.last.map{CFEqual($0,outer)}==true}
                let cancel=rows.filter{nodeRole($0.item)=="AXButton" && names($0.item).contains("Cancel") && $0.ancestors.last.map{CFEqual($0,outer)}==true}
                let forbidden=rows.filter{nodeRole($0.item)=="AXButton" && names($0.item).contains("Stash and reapply") && $0.ancestors.last.map{CFEqual($0,outer)}==true}
                need(heading.count==1 && cancel.count==1 && forbidden.count==1 && !CFEqual(cancel[0].item,forbidden[0].item),"exact protected dialog heading/buttons changed")
                guard let hb=bounds(heading[0].item),let cb=bounds(cancel[0].item),let fb=bounds(forbidden[0].item),outerBox.contains(hb),outerBox.contains(cb),outerBox.contains(fb),cb != fb else{need(false,"exact protected dialog geometry changed");exit(1)}
                var ca:CFArray?
                need(positive(cancel[0].item) && AXUIElementCopyActionNames(cancel[0].item,&ca) == .success && (ca as? [String])?.contains(kAXPressAction as String)==true,"exact protected Cancel unavailable")
                need(operation=="sync-cancel" ? CFEqual(item.item,cancel[0].item):CFEqual(item.item,forbidden[0].item),"wrong protected dialog target")
                protectedDialog=["headingRole":"AXHeading","headingLabel":dialog,"headingBounds":boundsRow(hb),"cancelRole":"AXButton","cancelLabel":"Cancel","cancelBounds":boundsRow(cb),"cancelEnabled":true,"cancelPressAvailable":true,"forbiddenRole":"AXButton","forbiddenLabel":"Stash and reapply","forbiddenBounds":boundsRow(fb)]
            }
            if operation=="sync-push" {
                let groups=item.ancestors.filter{nodeRole($0)=="AXGroup" && names($0).contains("Sync")}
                need(groups.count==1,"exact Sync group missing")
                let help=attr(item.item,kAXHelpAttribute as String) as? String ?? ""
                need(help.isEmpty || help=="Push — 1 commit to push to origin/main","foreign Push description")
            }
            var witness:[String:Any]=["pid":pid,"window":expected,"operation":operation,"label":label,"role":role,"ancestorLabel":ancestorLabel,"ancestorRole":nodeRole(outer),"ancestorSubrole":sub(outer),"bounds":boundsRow(box),"ancestorBounds":boundsRow(outerBox),"windowBounds":boundsRow(rect),"enabled":true,"unique":true,"pressAvailable":true,"actionStatus":Int(status.rawValue),"popup":popup]
            if let d=protectedDialog{witness["protectedDialog"]=d}
            if operation=="sync-tools"{
                let banner=item.ancestors[item.ancestors.count-2],group=item.ancestors.last!
                witness["qualifiedProjection"]=["title":"Repository tools","description":"Repository tools","expanded":false,"bannerRole":"AXGroup","bannerSubrole":"AXLandmarkBanner","bannerBounds":boundsRow(bounds(banner)!),"groupRole":"AXGroup","groupBounds":boundsRow(bounds(group)!)]
            }
            if let sel=selected{witness["repoTab"]=sel}
            coreCheck();return (item.item,witness)
        }
        let (target,witness)=locate()
        if env["GE_MAC_RESTART_LOCATE_ONLY"]=="1"{coreEmit(["pid":pid,"window":expected,"operation":operation,"locatorOnly":true,"control":witness]);exit(0)}
        need(operation != "sync-offer","dirty stash offer is read-only, never approve")
        guard let raw=env["GE_MAC_RESTART_EXPECTED_CONTROL"],let data=raw.data(using:.utf8),let prior=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any] else{need(false,"sync prior exact control missing");exit(1)}
        need(NSDictionary(dictionary:prior).isEqual(NSDictionary(dictionary:witness)),"sync control changed since locate")
        let (again,current)=locate()
        need(CFEqual(target,again) && NSDictionary(dictionary:current).isEqual(NSDictionary(dictionary:witness)) && ensureForeground()==rect,"sync control identity changed before press")
        coreCheck();need(AXUIElementPerformAction(target,kAXPressAction as CFString) == .success,"sync exact one-shot native action refused")
        need(ensureForeground()==rect,"sync foreground changed after action")
        coreEmit(["pid":pid,"window":expected,"operation":operation,"control":witness,"once":true,"globalInputPosted":false]);exit(0)
    }
    if operation.hasPrefix("wt-") {
        need(env["GE_MAC_WORKTREE_ONLY"]=="1" && env["GITHUB_REF"]=="refs/heads/test/e2e-signed-macos-beta-cancel-recovery" && env["GE_MAC_INDEX_ACTION_ONLY"]==nil,"exact dedicated signed Mac Worktree lane only")
        let rect=ensureForeground(),ax=AXUIElementCreateApplication(pid)
        func names(_ item:AXUIElement)->Set<String>{Set([kAXTitleAttribute,kAXDescriptionAttribute,kAXValueAttribute].compactMap{attr(item,$0 as String) as? String})}
        func sub(_ item:AXUIElement)->String{attr(item,kAXSubroleAttribute as String) as? String ?? ""}
        func box(_ r:CGRect)->[Double]{[Double(r.minX),Double(r.minY),Double(r.maxX),Double(r.maxY)]}
        func fixtureID(_ name:String)->String {
            need(["FixtureLinkedAlpha","FixtureLinkedBeta"].contains(name),"foreign linked fixture")
            guard let raw=try? JSONSerialization.data(withJSONObject:["repository",root+"/"+name],options:[.withoutEscapingSlashes]),let identity=String(data:raw,encoding:.utf8) else{need(false,"fixture tab identity");exit(1)}
            return "work-tab-"+encoded(identity)
        }
        let isAlpha=operation=="wt-open-alpha" || operation=="wt-selected-alpha"
        let targetName=isAlpha ? "FixtureLinkedAlpha":"FixtureLinkedBeta"
        let otherName=isAlpha ? "FixtureLinkedBeta":"FixtureLinkedAlpha"
        if operation=="wt-selected-alpha" || operation=="wt-selected-beta" {
            let rows=walkOwnedAX(ax,rect).rows
            let target=fixtureID(targetName),other=fixtureID(otherName)
            let matches=rows.filter{claimsId($0.item,target)},others=rows.filter{claimsId($0.item,other)}
            need(matches.count==1 && matchesId(matches[0].item,target) && ["AXRadioButton","AXTab","AXTabButton"].contains(nodeRole(matches[0].item)) && actualSelected(matches[0].item) && positive(matches[0].item),"wrong exact linked selected tab")
            guard let b=bounds(matches[0].item),rect.contains(b) else{need(false,"linked selected geometry");exit(1)}
            need(isAlpha ? others.isEmpty : others.count==1,"wrong other linked tab cardinality")
            if !isAlpha {need(matchesId(others[0].item,other) && ["AXRadioButton","AXTab","AXTabButton"].contains(nodeRole(others[0].item)) && attr(others[0].item,kAXSelectedAttribute as String) as? Bool==false,"other same-branch linked tab not conclusively unselected")}
            coreEmit(["pid":pid,"window":expected,"operation":operation,"target":targetName,"id":target,"role":nodeRole(matches[0].item),"bounds":box(b),"selected":true,"otherId":other,"otherCount":others.count,"otherSelected":false,"globalInputPosted":false]);exit(0)
        }
        func locate()->(AXUIElement,[String:Any]){
            coreCheck();let rows=walkOwnedAX(ax,rect).rows
            if operation=="wt-manage" || operation=="wt-all" {
                let label=operation=="wt-manage" ? "Manage all worktrees":"Worktrees"
                let id=operation=="wt-manage" ? "":"work-tab-all-worktrees"
                let found=rows.filter{ row in
                    names(row.item).contains(label) && (operation=="wt-manage" ? nodeRole(row.item)=="AXButton" : ["AXRadioButton","AXTab","AXTabButton"].contains(nodeRole(row.item)) && matchesId(row.item,id))
                }
                need(found.count==1 && positive(found[0].item),"exact Worktree navigation unavailable")
                guard let b=bounds(found[0].item),rect.contains(b) else{need(false,"Worktree navigation geometry");exit(1)}
                var actions:CFArray?;need(AXUIElementCopyActionNames(found[0].item,&actions) == .success && (actions as? [String])?.contains(kAXPressAction as String)==true,"Worktree navigation AXPress absent")
                return (found[0].item,["operation":operation,"label":label,"id":id,"role":nodeRole(found[0].item),"bounds":box(b),"windowBounds":box(rect),"unique":true,"pressAvailable":true])
            }
            need(operation=="wt-open-alpha" || operation=="wt-open-beta","unknown exact Worktree action")
            // Qualified native projection: exact All worktrees landmark,
            // one direct structural AXGroup, two direct same-branch AXGroup
            // children, and each direct exact Open worktree AXButton.
            let sections=rows.filter{nodeRole($0.item)=="AXGroup" && sub($0.item)=="AXLandmarkRegion" && names($0.item).contains("All worktrees")}
            need(sections.count==1,"exact All worktrees landmark unavailable")
            let section=sections[0].item
            let selectedTabs=rows.filter{claimsId($0.item,"work-tab-all-worktrees")}
            need(selectedTabs.count==1 && matchesId(selectedTabs[0].item,"work-tab-all-worktrees") && actualSelected(selectedTabs[0].item) && positive(selectedTabs[0].item),"exact selected Worktrees tab unavailable")
            let buttons=rows.filter{nodeRole($0.item)=="AXButton" && attr($0.item,kAXTitleAttribute as String) as? String=="Open worktree" && $0.ancestors.filter{CFEqual($0,section)}.count==1}
            need(buttons.count==2,"exact two linked worktree buttons unavailable")
            var witnessed=[[String:Any]](),target:AXUIElement?=nil,shared:AXUIElement?=nil,distinctRows=[AXUIElement]()
            for button in buttons {
                guard let si=button.ancestors.firstIndex(where:{CFEqual($0,section)}),button.ancestors.count==si+3 else{need(false,"qualified direct group chain changed");exit(1)}
                let container=button.ancestors[si+1],row=button.ancestors[si+2]
                need(nodeRole(container)=="AXGroup" && nodeRole(row)=="AXGroup" && sub(row).isEmpty && !distinctRows.contains(where:{CFEqual($0,row)}),"qualified direct row role or distinctness changed")
                if let prior=shared{need(CFEqual(prior,container),"foreign row container")}else{shared=container}
                distinctRows.append(row)
                let direct=rows.filter{$0.ancestors.count>0 && CFEqual($0.ancestors.last!,row)}
                let leaves=rows.filter{nodeRole($0.item)=="AXStaticText" && $0.ancestors.filter{CFEqual($0,row)}.count==1}
                let roster:[(String,String)]=[("FixtureRepo","FixtureLinkedAlpha"),("FixtureBeta","FixtureLinkedBeta")]
                let matches=roster.filter{ pair in
                    let (o,n)=pair
                    // Observe exact AXValue for five distinct source text
                    // leaves, and independent exact AXHelp owner group.
                    let vals=leaves.compactMap{attr($0.item,kAXValueAttribute as String) as? String}
                    let expected=[o,"FixtureWorktree","Linked",root,"/"+n]
                    let foreign=o=="FixtureRepo" ? "FixtureBeta":"FixtureRepo"
                    let other=n=="FixtureLinkedAlpha" ? "/FixtureLinkedBeta":"/FixtureLinkedAlpha"
                    let ownGroup=direct.filter{nodeRole($0.item)=="AXGroup" && attr($0.item,kAXHelpAttribute as String) as? String==o}
                    return expected.allSatisfy{v in vals.filter{$0==v}.count==1} && !vals.contains(foreign) && !vals.contains(other) && ownGroup.count==1 &&
                        leaves.filter{attr($0.item,kAXValueAttribute as String) as? String==o && $0.ancestors.contains(where:{CFEqual($0,ownGroup[0].item)})}.count==1
                }
                need(matches.count==1,"qualified two-repo same-branch identity changed")
                let (owner,linked)=matches[0]
                // Actual beta-phase prior census: exact Alpha row was disabled
                // with no AXPress; its kind was separate exact Linked, not a
                // combined Current · Linked value. Never infer unknown text.
                let nonTargetDisabled=operation=="wt-open-beta" && linked=="FixtureLinkedAlpha"
                var alphaTab:[String:Any]?=nil
                var prefixWitness:[[String:Any]]=[]
                if nonTargetDisabled {
                    let tid=fixtureID("FixtureLinkedAlpha"),alpha=rows.filter{claimsId($0.item,tid)}
                    need(alpha.count==1 && matchesId(alpha[0].item,tid) && ["AXRadioButton","AXTab","AXTabButton"].contains(nodeRole(alpha[0].item)) && attr(alpha[0].item,kAXSelectedAttribute as String) as? Bool==false && positive(alpha[0].item) && attr(button.item,kAXEnabledAttribute as String) as? Bool==false,"foreign or enabled non-target Alpha row")
                    guard let ab=bounds(alpha[0].item),rect.contains(ab) else{need(false,"non-target Alpha tab geometry changed");exit(1)}
                    alphaTab=["id":tid,"role":nodeRole(alpha[0].item),"selected":false,"bounds":box(ab)]
                    // Source exact Current prefix, only if actually observed
                    // as a separate owned leaf. It is not an authorization.
                    let kindLeaf=leaves.filter{attr($0.item,kAXValueAttribute as String) as? String=="Linked"}
                    need(kindLeaf.count==1,"split Linked leaf unavailable")
                    let kindParent=kindLeaf[0].ancestors.last!
                    let prefixes=leaves.filter{leaf in
                        let val=attr(leaf.item,kAXValueAttribute as String) as? String
                        return (val=="Current · " || val=="Current ·") && leaf.ancestors.last.map{CFEqual($0,kindParent)}==true
                    }
                    need(prefixes.count<=1,"ambiguous actual Current prefix")
                    for leaf in prefixes {
                        guard let lb=bounds(leaf.item),let rb=bounds(row),rb.contains(lb) else{need(false,"actual Current prefix geometry changed");exit(1)}
                        prefixWitness.append(["category":attr(leaf.item,kAXValueAttribute as String) as? String=="Current · " ? "current-prefix-exact":"current-prefix-trimmed","bounds":box(lb),"role":"AXStaticText"])
                    }
                    let removes=direct.filter{nodeRole($0.item)=="AXButton" && attr($0.item,kAXTitleAttribute as String) as? String=="Remove"}
                    need(removes.count==1 && attr(removes[0].item,kAXEnabledAttribute as String) as? Bool==false,"non-target Alpha disabled Remove witness changed")
                    var removeActions:CFArray?
                    need(AXUIElementCopyActionNames(removes[0].item,&removeActions) == .success && !(removeActions as? [String] ?? []).contains(kAXPressAction as String),"non-target Alpha Remove action state changed")
                }
                guard let rb=bounds(row),let cb=bounds(button.item),let lb=bounds(container),let sb=bounds(section),rect.contains(sb),sb.contains(lb),lb.contains(rb),rb.contains(cb) else{need(false,"qualified row/button geometry changed");exit(1)}
                let expected=Set([owner,"FixtureWorktree","Linked",root,"/"+linked])
                let actualLeaves=leaves.filter{if let v=attr($0.item,kAXValueAttribute as String) as? String{return expected.contains(v)};return false}
                need(actualLeaves.count==5,"qualified exact path leaves not distinct")
                var leafReceipts=[[String:Any]]()
                for leaf in actualLeaves {
                    guard let b=bounds(leaf.item),rb.contains(b),let v=attr(leaf.item,kAXValueAttribute as String) as? String,expected.contains(v) else{need(false,"qualified text leaf geometry changed");exit(1)}
                    leafReceipts.append(["label":v,"role":"AXStaticText","bounds":box(b)])
                }
                let ownerGroups=direct.filter{nodeRole($0.item)=="AXGroup" && attr($0.item,kAXHelpAttribute as String) as? String==owner}
                guard ownerGroups.count==1,let ob=bounds(ownerGroups[0].item),rb.contains(ob) else{need(false,"qualified owner group geometry changed");exit(1)}
                var actions:CFArray?;let status=AXUIElementCopyActionNames(button.item,&actions)
                need(status == .success,"qualified row native action roster unavailable")
                let press=(actions as? [String])?.contains(kAXPressAction as String)==true
                let enabled=positive(button.item)
                need(nonTargetDisabled ? (!enabled && !press) : (enabled && press),"qualified linked native AXPress unavailable")
                var receipt:[String:Any]=["owner":owner,"linked":linked,"branch":"FixtureWorktree","kind":"Linked","rowRole":"AXGroup","rowSubrole":"","rowBounds":box(rb),"controlRole":"AXButton","controlBounds":box(cb),"containerRole":"AXGroup","containerBounds":box(lb),"sectionRole":"AXGroup","sectionSubrole":"AXLandmarkRegion","sectionBounds":box(sb),"ownerGroupRole":"AXGroup","ownerGroupHelp":owner,"ownerGroupBounds":box(ob),"leaves":leafReceipts,"pressAvailable":press,"actionStatus":Int(status.rawValue),"enabled":enabled,"nonTargetDisabledAfterAlpha":nonTargetDisabled,"currentPrefixWitness":prefixWitness]
                if let alpha=alphaTab{receipt["alphaTab"]=alpha;receipt["removeDisabled"]=true;receipt["removePressAvailable"]=false;receipt["removeActionStatus"]=0}
                witnessed.append(receipt)
                if linked==targetName{need(target==nil && enabled && press && !nonTargetDisabled,"ambiguous or disabled exact linked target");target=button.item}
            }
            need(Set(witnessed.compactMap{$0["linked"] as? String})==Set(["FixtureLinkedAlpha","FixtureLinkedBeta"]),"wrong exact two-row roster")
            guard let selected=target else{need(false,"target linked checkout absent");exit(1)}
            return (selected,["operation":operation,"target":targetName,"projection":"qualified-direct-groups-v1","rows":witnessed,"windowBounds":box(rect)])
        }
        let (target,witness)=locate()
        if env["GE_MAC_RESTART_LOCATE_ONLY"]=="1"{coreEmit(["pid":pid,"window":expected,"operation":operation,"locatorOnly":true,"control":witness]);exit(0)}
        guard let raw=env["GE_MAC_RESTART_EXPECTED_CONTROL"],let data=raw.data(using:.utf8),let prior=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any] else{need(false,"Worktree prior exact locator missing");exit(1)}
        need(NSDictionary(dictionary:prior).isEqual(NSDictionary(dictionary:witness)),"Worktree control changed after locator")
        let (again,now)=locate();need(CFEqual(again,target) && NSDictionary(dictionary:now).isEqual(NSDictionary(dictionary:witness)) && ensureForeground()==rect,"Worktree control changed before press")
        coreCheck();need(AXUIElementPerformAction(target,kAXPressAction as CFString) == .success,"exact Worktree one-shot native action refused")
        need(ensureForeground()==rect,"Worktree foreground changed")
        coreEmit(["pid":pid,"window":expected,"operation":operation,"control":witness,"once":true,"globalInputPosted":false]);exit(0)
    }
    if operation.hasPrefix("mr-") {
        need(env["GE_MAC_MR_ONLY"]=="1" && env["GITHUB_REF"]=="refs/heads/test/e2e-signed-macos-core-matrix" && env["GE_MAC_INDEX_ACTION_ONLY"]==nil,"exact dedicated signed Mac MR only")
        let rect=ensureForeground(),ax=AXUIElementCreateApplication(pid)
        guard let head=env["GE_MAC_MR_HEAD"],head.range(of:"^[0-9a-f]{40}$",options:.regularExpression) != nil,
              let raw=try? JSONSerialization.data(withJSONObject:["127.0.0.1","team/project",4],options:[.withoutEscapingSlashes]),let ident=String(data:raw,encoding:.utf8) else{need(false,"wrong exact synthetic MR identity");exit(1)}
        let mrId="work-tab-"+encoded(ident),title="Fixture signed MR scope",file="fixture-mr.txt"
        func names(_ item:AXUIElement)->Set<String>{Set([kAXTitleAttribute,kAXDescriptionAttribute,kAXValueAttribute].compactMap{attr(item,$0 as String) as? String})}
        func sub(_ item:AXUIElement)->String{attr(item,kAXSubroleAttribute as String) as? String ?? ""}
        func box(_ r:CGRect)->[Double]{[Double(r.minX),Double(r.minY),Double(r.maxX),Double(r.maxY)]}
        func selected(_ rows:[OwnedAXNode],_ id:String)->[String:Any]{
            let tabs=rows.filter{claimsId($0.item,id)}
            need(tabs.count==1 && matchesId(tabs[0].item,id) && ["AXRadioButton","AXTab","AXTabButton"].contains(nodeRole(tabs[0].item)) && positive(tabs[0].item) && actualSelected(tabs[0].item),"exact selected MR/Repo tab absent")
            guard let b=bounds(tabs[0].item),rect.contains(b) else{need(false,"exact selected MR/Repo geometry");exit(1)}
            return ["id":id,"role":nodeRole(tabs[0].item),"bounds":box(b),"selected":true]
        }
        if operation=="mr-read-diff" || operation=="mr-read-review" || operation=="mr-selected" {
            need(env["GE_MAC_RESTART_LOCATE_ONLY"]=="1","MR read-only operation only")
            let rows=walkOwnedAX(ax,rect).rows,selection=selected(rows,mrId)
            var witness:[String:Any]=["operation":operation,"pid":pid,"window":expected,"selected":selection,"windowBounds":box(rect),"locatorOnly":true,"noAction":true,"globalInputPosted":false]
            if operation=="mr-read-diff" {
                let groups=rows.filter{nodeRole($0.item)=="AXGroup" && names($0.item).contains("Diff of "+file)}
                need(groups.count==1,"exact source diff group absent")
                guard let outer=bounds(groups[0].item),rect.contains(outer) else{need(false,"diff group geometry");exit(1)}
                var tokens=[[String:Any]]()
                for token in ["FIXTURE_MR_OLD_LINE","FIXTURE_MR_NEW_HEAD_LINE"] {
                    let nodes=rows.filter{ row in
                        guard ["AXStaticText","AXTextArea"].contains(nodeRole(row.item)),row.ancestors.filter({CFEqual($0,groups[0].item)}).count==1 else{return false}
                        return names(row.item).contains(where:{$0.split(separator:"\n").contains(where:{$0.trimmingCharacters(in:.whitespaces)==token})})
                    }
                    need(nodes.count==1,"exact read-only diff token unavailable or ambiguous")
                    var settable=DarwinBoolean(false)
                    let status=AXUIElementIsAttributeSettable(nodes[0].item,kAXValueAttribute as CFString,&settable)
                    need((status == .success && !settable.boolValue) || (status == .attributeUnsupported && nodeRole(nodes[0].item)=="AXStaticText"),"diff token not conclusively read-only")
                    guard let b=bounds(nodes[0].item),outer.contains(b) else{need(false,"diff token outside source group");exit(1)}
                    tokens.append(["token":token,"role":nodeRole(nodes[0].item),"bounds":box(b),"readOnly":true])
                }
                witness["group"]="Diff of "+file;witness["groupBounds"]=box(outer);witness["tokens"]=tokens
            }
            if operation=="mr-read-review" {
                let labels=rows.filter{nodeRole($0.item)=="AXHeading" && names($0.item).contains("Quick Run")}
                let expectedText="Review 4 · 1 Changed files · HEAD "+String(head.prefix(8))
                let text=rows.filter{nodeRole($0.item)=="AXStaticText" && names($0.item).contains(String(expectedText))}
                need(labels.count==1 && text.count==1,"exact native review HEAD/file count absent")
                guard let b=bounds(text[0].item),rect.contains(b) else{need(false,"review context geometry");exit(1)}
                witness["reviewContext"]=String(expectedText);witness["bounds"]=box(b)
            }
            coreEmit(witness);exit(0)
        }
        func locate()->(AXUIElement,[String:Any]){
            coreCheck();let rows=walkOwnedAX(ax,rect).rows
            let repoScope=operation=="mr-repo-pulls" || operation=="mr-open-row",selection=selected(rows,repoScope ? tabId:mrId)
            var found=[OwnedAXNode](),label="",ancestorLabel="",ancestorRole="",mode=""
            if operation=="mr-repo-pulls" {
                label="Merge Requests";ancestorLabel="FixtureRepo";ancestorRole="AXGroup"
                found=rows.filter{row in ["AXRadioButton","AXTab","AXTabButton"].contains(nodeRole(row.item)) && names(row.item).contains(label) && row.ancestors.filter{nodeRole($0)=="AXGroup" && sub($0)=="AXTabPanel" && names($0).contains(ancestorLabel)}.count==1}
            } else if operation=="mr-open-row" {
                label=title;ancestorLabel="FixtureRepo";ancestorRole="AXGroup"
                for row in rows where nodeRole(row.item)=="AXButton" && row.ancestors.filter({nodeRole($0)=="AXGroup" && sub($0)=="AXTabPanel" && names($0).contains(ancestorLabel)}).count==1 {
                    let agg=names(row.item).contains{ value in
                        let name=value.split(whereSeparator:{$0.isWhitespace}).joined(separator:" ")
                        return name.range(of:"^Fixture signed MR scope ! ?4(?: (?:Pipeline: ?)?(?:Not available|—))?(?: (?:Author: ?)?@fixture-user Open(?: (?:Pipeline: ?)?(?:Not available|—))? 1 year ago (?:Target branch: ?)?main)?$",options:.regularExpression) != nil
                    }
                    let leaves=rows.filter{nodeRole($0.item)=="AXStaticText" && $0.ancestors.filter{CFEqual($0,row.item)}.count==1}
                    let t=leaves.filter{names($0.item).contains(title)},i=leaves.filter{!names($0.item).intersection(["!4","! 4"]).isEmpty}
                    if agg || (t.count==1 && i.count==1 && !CFEqual(t[0].item,i[0].item)){found.append(row);mode=agg ? "exact-aggregate":"two-distinct-leaves"}
                }
            } else if operation=="mr-changes" || operation=="mr-review" {
                label=operation=="mr-changes" ? "Changes (1)":"Review";ancestorLabel="Review sections";ancestorRole="AXGroup"
                found=rows.filter{row in nodeRole(row.item)=="AXButton" && names(row.item).contains(label) && row.ancestors.filter{nodeRole($0)=="AXGroup" && sub($0)=="AXLandmarkNavigation" && names($0).contains(ancestorLabel)}.count==1}
            } else if operation=="mr-file" {
                label=file;ancestorLabel="Changed files";ancestorRole="AXOutline"
                found=rows.filter{row in nodeRole(row.item)=="AXRow" && names(row.item).contains(label) && row.ancestors.filter{nodeRole($0)=="AXOutline" && names($0).contains(ancestorLabel)}.count==1}
            } else{need(false,"unknown signed MR operation")}
            need(found.count==1 && positive(found[0].item),"exact source MR control absent or ambiguous")
            guard let b=bounds(found[0].item),rect.contains(b) else{need(false,"MR native control geometry");exit(1)}
            var actions:CFArray?;need(AXUIElementCopyActionNames(found[0].item,&actions) == .success && (actions as? [String])?.contains(kAXPressAction as String)==true,"exact source native MR AXPress absent")
            return (found[0].item,["operation":operation,"label":label,"role":nodeRole(found[0].item),"ancestorLabel":ancestorLabel,"ancestorRole":ancestorRole,"mode":mode,"selected":selection,"bounds":box(b),"windowBounds":box(rect),"unique":true,"pressAvailable":true])
        }
        let (target,witness)=locate()
        if env["GE_MAC_RESTART_LOCATE_ONLY"]=="1"{coreEmit(["pid":pid,"window":expected,"operation":operation,"locatorOnly":true,"control":witness]);exit(0)}
        guard let raw=env["GE_MAC_RESTART_EXPECTED_CONTROL"],let data=raw.data(using:.utf8),let prior=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any] else{need(false,"MR prior exact locator missing");exit(1)}
        need(NSDictionary(dictionary:prior).isEqual(NSDictionary(dictionary:witness)),"MR control changed after locator")
        let (again,current)=locate();need(CFEqual(target,again) && NSDictionary(dictionary:current).isEqual(NSDictionary(dictionary:witness)) && ensureForeground()==rect,"MR control changed before press")
        coreCheck();need(AXUIElementPerformAction(target,kAXPressAction as CFString) == .success,"exact MR native one-shot action refused")
        need(ensureForeground()==rect,"MR foreground changed")
        coreEmit(["pid":pid,"window":expected,"operation":operation,"control":witness,"once":true,"globalInputPosted":false]);exit(0)
    }
    if operation.hasPrefix("agent-") {
        need(env["GE_MAC_AGENT_ONLY"]=="1","exact signed Agent lane required")
        let rect=ensureForeground(),ax=AXUIElementCreateApplication(pid)
        let labels=["agent-tools":"Repository tools","agent-menu":"Agent","agent-delegate":"Delegate a task","agent-first":"Describe a task for the agent","agent-next":"Reply to the agent","agent-send":"Send","agent-stop":"Stop","agent-first-result":"Fixture first native session response","agent-next-result":"Fixture exact resumed native session response"]
        guard let label=labels[operation] else{need(false,"unknown fixed Agent operation");exit(1)}
        let inputs=["agent-first","agent-next"],reads=["agent-delegate","agent-stop","agent-first-result","agent-next-result"]
        let roles=["agent-tools":["AXButton","AXPopUpButton"],"agent-menu":["AXMenuItem"],"agent-delegate":["AXRadioButton","AXTab","AXTabButton"],"agent-first":["AXTextArea"],"agent-next":["AXTextArea"],"agent-send":["AXButton"],"agent-stop":["AXButton"],"agent-first-result":["AXStaticText"],"agent-next-result":["AXStaticText"]]
        func labelMatches(_ item:AXUIElement,_ exact:String)->Bool {
            [kAXTitleAttribute,kAXDescriptionAttribute,kAXValueAttribute,kAXPlaceholderValueAttribute].compactMap{attr(item,$0 as String) as? String}.contains(exact)
        }
        func boxReceipt(_ box:CGRect)->[CGFloat]{[box.minX,box.minY,box.maxX,box.maxY]}
        func locateAgent()->(AXUIElement,[String:Any]) {
            coreCheck();let scan=walkOwnedAX(ax,rect),rows=scan.rows
            let tabs=rows.filter{claimsId($0.item,tabId)}
            need(tabs.count==1 && matchesId(tabs[0].item,tabId) && ["AXRadioButton","AXTab","AXTabButton"].contains(nodeRole(tabs[0].item)) && positive(tabs[0].item) && actualSelected(tabs[0].item),"exact selected Agent checkout unavailable")
            guard let tabBox=bounds(tabs[0].item),rect.contains(tabBox) else{need(false,"exact Agent checkout geometry");exit(1)}
            let matching=rows.filter{roles[operation]!.contains(nodeRole($0.item)) && labelMatches($0.item,label)}
            need(matching.count==1,"exact Agent native label/role unavailable; count="+String(matching.count))
            let row=matching[0],target=row.item
            guard let box=bounds(target),rect.contains(box) else{need(false,"exact Agent control geometry unavailable");exit(1)}
            let ancestors=row.ancestors.filter{item in
                if operation=="agent-menu"{return nodeRole(item)=="AXMenu" && labelMatches(item,"Repository tools")}
                return nodeRole(item)=="AXGroup" && (attr(item,kAXSubroleAttribute as String) as? String)=="AXTabPanel" && labelMatches(item,"FixtureRepo")
            }
            need(ancestors.count==1,"exact Agent containing menu/checkout panel unavailable")
            guard let ownerBox=bounds(ancestors[0]),rect.contains(ownerBox),ownerBox.contains(box) else{need(false,"exact Agent containing geometry unavailable");exit(1)}
            if operation=="agent-delegate"{need(actualSelected(target),"Delegate a task is not selected")}
            if !operation.hasSuffix("-result"){need(positive(target),"exact Agent native control disabled")}
            if inputs.contains(operation) {need((attr(target,kAXValueAttribute as String) as? String)=="","unexpected Agent composer contents")}
            var actions:CFArray?
            let actionStatus=AXUIElementCopyActionNames(target,&actions)
            let press=actionStatus == .success && (actions as? [String])?.contains(kAXPressAction as String)==true
            if !inputs.contains(operation) && !reads.contains(operation){need(press,"exact Agent AXPress unavailable")}
            var receipt:[String:Any]=["operation":operation,"label":label,"role":nodeRole(target),"bounds":boxReceipt(box),"ownerRole":nodeRole(ancestors[0]),"ownerBounds":boxReceipt(ownerBox),"windowBounds":boxReceipt(rect),"tabId":tabId,"tabBounds":boxReceipt(tabBox),"tabSelected":true,"pressAvailable":press,"pid":pid,"window":expected,"unique":true]
            if inputs.contains(operation){receipt["emptyDraft"]=(attr(target,kAXValueAttribute as String) as? String)==""}
            coreCheck();return(target,receipt)
        }
        let (target,witness)=locateAgent()
        if env["GE_MAC_RESTART_LOCATE_ONLY"]=="1" {
            coreEmit(["pid":pid,"window":expected,"operation":operation,"locatorOnly":true,"control":witness]);exit(0)
        }
        need(!reads.contains(operation),"read-only Agent observation cannot act")
        guard let raw=env["GE_MAC_RESTART_EXPECTED_CONTROL"],let data=raw.data(using:.utf8),let prior=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any] else{need(false,"missing exact Agent locator witness");exit(1)}
        need(NSDictionary(dictionary:prior).isEqual(NSDictionary(dictionary:witness)),"exact Agent control changed since locator")
        let (again,current)=locateAgent()
        need(CFEqual(again,target) && NSDictionary(dictionary:current).isEqual(NSDictionary(dictionary:witness)) && ensureForeground()==rect,"exact Agent control changed before input")
        var targetOwner:pid_t=0
        need(AXUIElementGetPid(target,&targetOwner) == .success && targetOwner==pid,"exact Agent target owner changed")
        if inputs.contains(operation){
            let value=operation=="agent-first" ? "FIXTURE_AGENT_START Inspect the private checkout without editing." : "FIXTURE_AGENT_CONTINUE Resume the exact prior session without editing."
            need(witness["emptyDraft"] as? Bool==true,"nonempty Agent composer")
            var settable=DarwinBoolean(false)
            need(AXUIElementIsAttributeSettable(target,kAXFocusedAttribute as CFString,&settable) == .success && settable.boolValue && AXUIElementSetAttributeValue(target,kAXFocusedAttribute as CFString,kCFBooleanTrue) == .success,"exact native composer focus unavailable")
            guard let focused=attr(ax,kAXFocusedUIElementAttribute as String),CFGetTypeID(focused)==AXUIElementGetTypeID() else{need(false,"exact composer focus unavailable");exit(1)}
            need(CFEqual(focused,target) && ensureForeground()==rect,"exact composer focus changed")
            guard let down=CGEvent(keyboardEventSource:nil,virtualKey:0,keyDown:true),let up=CGEvent(keyboardEventSource:nil,virtualKey:0,keyDown:false) else{need(false,"exact composer keypair unavailable");exit(1)}
            let units=Array(value.utf16)
            units.withUnsafeBufferPointer{data in
                down.keyboardSetUnicodeString(stringLength:data.count,unicodeString:data.baseAddress)
                up.keyboardSetUnicodeString(stringLength:data.count,unicodeString:data.baseAddress)
            }
            need(AXUIElementGetPid(target,&targetOwner) == .success && targetOwner==pid,"exact composer owner changed")
            coreCheck();down.postToPid(pid);up.postToPid(pid);coreCheck()
            for _ in 0..<30 {
                if attr(target,kAXValueAttribute as String) as? String==value{break}
                usleep(100000)
            }
            need(attr(target,kAXValueAttribute as String) as? String==value && ensureForeground()==rect,"exact composer value unavailable")
            coreEmit(["pid":pid,"window":expected,"operation":operation,"control":witness,"nativeValue":value,"once":true,"globalInputPosted":false]);exit(0)
        }
        coreCheck();need(AXUIElementPerformAction(target,kAXPressAction as CFString) == .success,"exact native Agent press refused")
        need(ensureForeground()==rect,"foreground changed after one Agent press")
        coreEmit(["pid":pid,"window":expected,"operation":operation,"control":witness,"once":true,"globalInputPosted":false]);exit(0)
    }
    if operation.hasPrefix("index-") {
        need(env["GE_MAC_INDEX_ONLY"]=="1","signed Git index scope required")
        if env["GE_MAC_INDEX_CENSUS_ONLY"]=="1" {
            need(operation=="index-scope" || operation=="index-census","diagnostic-only index operation refuses stage or commit controls")
        } else {need(env["GE_MAC_INDEX_ACTION_ONLY"]=="1","exact reviewed action lane required")}
        let rect=ensureForeground(),ax=AXUIElementCreateApplication(pid)
        // #297 exact Stage all AXButton appeared after the observed All files
        // switch cleared, but the source listbox ancestor was not exposed as
        // expected. Observe only this owned synthetic checkout; no action.
        if operation=="index-census" {
            need(env["GE_MAC_INDEX_ACTION_ONLY"]=="1" && env["GE_MAC_INDEX_CENSUS_ONLY"]==nil && env["GE_MAC_RESTART_LOCATE_ONLY"]=="1","exact read-only grouped index census scope required")
            let scan=walkOwnedAX(ax,rect),rows=scan.rows
            let tabs=rows.filter{claimsId($0.item,tabId)}
            need(tabs.count==1 && matchesId(tabs[0].item,tabId) && ["AXRadioButton","AXTab","AXTabButton"].contains(nodeRole(tabs[0].item)) && positive(tabs[0].item) && actualSelected(tabs[0].item),"exact selected census checkout unavailable")
            guard let tabBounds=bounds(tabs[0].item),rect.contains(tabBounds) else{need(false,"exact census checkout geometry");exit(1)}
            let tab:[String:Any]=["id":tabId,"role":nodeRole(tabs[0].item),"bounds":[tabBounds.minX,tabBounds.minY,tabBounds.maxX,tabBounds.maxY],"selected":true,"enabled":true,"pid":pid,"window":expected,"kernelIdentity":coreIdentity]
            let labels:Set<String>=["Stage all","Unstage all","Changes (1)","Staged (1)","Changed files","All files","Working changes","Commit","Commit form","Commit title","Commit (1) to main","0 staged files","1 staged file","e2e-file.txt","FixtureRepo"]
            let namedAttrs=[kAXTitleAttribute as String,kAXDescriptionAttribute as String,kAXPlaceholderValueAttribute as String,kAXValueAttribute as String]
            func safeRole(_ value:String)->String { value.range(of:"^AX[A-Za-z0-9]{1,64}$",options:.regularExpression) != nil ? value : (value.isEmpty ? "" : "other") }
            func matchedLabels(_ item:AXUIElement)->[String:String]{
                var owner:pid_t=0
                need(AXUIElementGetPid(item,&owner) == .success && owner==pid,"census label owner changed")
                var result=[String:String]()
                for key in namedAttrs {
                    if let value=attr(item,key) as? String,labels.contains(value){result[key]=value}
                }
                return result
            }
            func pathNode(_ item:AXUIElement)->[String:Any] {
                var owner:pid_t=0
                need(AXUIElementGetPid(item,&owner) == .success && owner==pid,"census owned path changed")
                guard let slot=rows.firstIndex(where:{CFEqual($0.item,item)}) else{need(false,"census node not in owned traversal");exit(1)}
                let role=safeRole(nodeRole(item)),subrole=safeRole(attr(item,kAXSubroleAttribute as String) as? String ?? "")
                var box=[Double](),contained=false
                if let r=bounds(item),[r.minX,r.minY,r.maxX,r.maxY].allSatisfy({$0.isFinite}),r.minX<r.maxX,r.minY<r.maxY {
                    box=[Double(r.minX),Double(r.minY),Double(r.maxX),Double(r.maxY)]
                    contained=rect.contains(r)
                }
                return ["slot":slot,"pid":pid,"role":role,"subrole":subrole,"labels":matchedLabels(item),"bounds":box,"contained":contained]
            }
            var candidates=[[String:Any]]()
            for row in rows {
                let matched=matchedLabels(row.item)
                if matched.isEmpty{continue}
                need(candidates.count<64 && row.ancestors.count<32,"bounded census candidates or path exceeded")
                let path=(row.ancestors+[row.item]).map{pathNode($0)}
                var actions:CFArray?
                let actionStatus=AXUIElementCopyActionNames(row.item,&actions)
                let press=actionStatus == .success && (actions as? [String])?.contains(kAXPressAction as String)==true
                candidates.append(["path":path,"enabled":positive(row.item),"pressAvailable":press,"actionStatus":Int(actionStatus.rawValue)])
            }
            need(!candidates.isEmpty && ensureForeground()==rect,"empty or changed exact native census")
            coreEmit(["schema":"macos-index-owned-census-v1","operation":operation,"pid":pid,"window":expected,"windowBounds":[rect.minX,rect.minY,rect.maxX,rect.maxY],"repoTab":tab,"ownedNodes":rows.count,"visited":scan.visited,"prunedNativeChrome":scan.prunedNativeChrome,"foreignContentTraversed":false,"candidates":candidates,"locatorOnly":true,"noAction":true,"baselineAdmission":false]);exit(0)
        }
        let phaseLabels=["index-scope":"All files","index-stage":"Stage all","index-unstage":"Unstage all","index-disclose":"Commit","index-title":"Commit title","index-commit":"Commit (1) to main"]
        guard let label=phaseLabels[operation] else{need(false,"unknown exact Git control");exit(1)}
        let listControl=operation=="index-stage" || operation=="index-unstage"
        // Frozen ChangesPanel remembers the clean checkout's initial All files
        // scope. Only its exact owned Working changes switch may clear it.
        let scopeControl=operation=="index-scope"
        let ancestorLabel=scopeControl ? "Working changes" : (listControl ? "Changed files":"Commit form")
        let allowedAncestorRoles=["AXGroup"] // #304 actual Changed files AXGroup, Commit form AXGroup/AXLandmarkRegion
        let wantedRoles=scopeControl ? ["AXCheckBox"] : [operation=="index-title" ? "AXTextField":"AXButton"]
        func names(_ item:AXUIElement)->[String]{
            [kAXTitleAttribute,kAXDescriptionAttribute,kAXPlaceholderValueAttribute].compactMap{attr(item,$0 as String) as? String}
        }
        func selectedRepo(_ rows:[OwnedAXNode])->[String:Any]?{
            let tabs=rows.filter{claimsId($0.item,tabId)}
            guard tabs.count==1 && matchesId(tabs[0].item,tabId) &&
                ["AXRadioButton","AXTab","AXTabButton"].contains(nodeRole(tabs[0].item)) &&
                positive(tabs[0].item) && actualSelected(tabs[0].item),
                let box=bounds(tabs[0].item),rect.contains(box) else{return nil}
            return ["id":tabId,"role":nodeRole(tabs[0].item),"bounds":[box.minX,box.minY,box.maxX,box.maxY],"selected":true,"enabled":true,"pid":pid,"window":expected,"kernelIdentity":coreIdentity]
        }
        func locate()->(AXUIElement,[String:Any]){
            coreCheck();let rows=walkOwnedAX(ax,rect).rows
            guard let repoTab=selectedRepo(rows) else{need(false,"exact selected Git fixture tab unavailable");exit(1)}
            let ancestors=rows.filter{allowedAncestorRoles.contains(nodeRole($0.item)) && names($0.item).contains(ancestorLabel)}
            let matching=rows.filter{wantedRoles.contains(nodeRole($0.item)) && names($0.item).contains(label)}
            // Keep the failure categorical; never emit arbitrary AX names/values.
            need(ancestors.count==1 && matching.count==1,"exact Git control "+label+" ancestorCount="+String(ancestors.count)+" controlCount="+String(matching.count))
            let row=matching[0],ancestor=ancestors[0].item
            guard let box=bounds(row.item),let outer=bounds(ancestor) else{need(false,"exact Git control geometry unavailable");exit(1)}
            need(positive(row.item) && rect.contains(outer) && outer.contains(box) &&
                 row.ancestors.filter{CFEqual($0,ancestor)}.count==1,"exact Git control ownership/ancestry/geometry unavailable")
            var actions:CFArray?
            let actionStatus=AXUIElementCopyActionNames(row.item,&actions)
            let press=actionStatus == .success && (actions as? [String])?.contains(kAXPressAction as String)==true
            if operation != "index-title" {need(press,"exact Git native AXPress unavailable")}
            var receipt:[String:Any]=["pid":pid,"window":expected,"operation":operation,"label":label,"role":nodeRole(row.item),"ancestorLabel":ancestorLabel,"ancestorRole":nodeRole(ancestor),"bounds":[box.minX,box.minY,box.maxX,box.maxY],"ancestorBounds":[outer.minX,outer.minY,outer.maxX,outer.maxY],"windowBounds":[rect.minX,rect.minY,rect.maxX,rect.maxY],"enabled":true,"unique":true,"exactSelectedRepo":true,"repoTab":repoTab,"pressAvailable":press,"actionStatus":Int(actionStatus.rawValue)]
            if listControl {
                // Actual #304 owned census: AXGroup/empty subrole Changed files,
                // inside exact FixtureRepo AXTabPanel and complementary landmark.
                func sub(_ item:AXUIElement)->String{(attr(item,kAXSubroleAttribute as String) as? String) ?? ""}
                func dual(_ item:AXUIElement,_ value:String)->Bool{
                    (attr(item,kAXTitleAttribute as String) as? String)==value &&
                    (attr(item,kAXDescriptionAttribute as String) as? String)==value
                }
                let panels=row.ancestors.filter{nodeRole($0)=="AXGroup" && sub($0)=="AXTabPanel" && dual($0,"FixtureRepo")}
                let landmarks=row.ancestors.filter{nodeRole($0)=="AXGroup" && sub($0)=="AXLandmarkComplementary" && names($0).allSatisfy{$0.isEmpty}}
                need(sub(ancestor)=="" && dual(ancestor,"Changed files") && panels.count==1 && landmarks.count==1,"exact #304 changed-files ownership unavailable")
                guard let panelBox=bounds(panels[0]),let landmarkBox=bounds(landmarks[0]) else{need(false,"changed-files owner geometry unavailable");exit(1)}
                let path=row.ancestors
                guard let panelIndex=path.firstIndex(where:{CFEqual($0,panels[0])}),let landmarkIndex=path.firstIndex(where:{CFEqual($0,landmarks[0])}),let groupIndex=path.firstIndex(where:{CFEqual($0,ancestor)}) else{need(false,"changed-files owner ancestry missing");exit(1)}
                need(panelIndex<landmarkIndex && landmarkIndex<groupIndex && rect.contains(panelBox) && panelBox.contains(landmarkBox) && landmarkBox.contains(outer),"changed-files ancestor order or geometry differs")
                receipt["ancestorSubrole"]=""
                receipt["ownerPanel"]=["role":"AXGroup","subrole":"AXTabPanel","title":"FixtureRepo","description":"FixtureRepo","bounds":[panelBox.minX,panelBox.minY,panelBox.maxX,panelBox.maxY]]
                receipt["ownerLandmark"]=["role":"AXGroup","subrole":"AXLandmarkComplementary","bounds":[landmarkBox.minX,landmarkBox.minY,landmarkBox.maxX,landmarkBox.maxY]]
            } else if !scopeControl {
                need((attr(ancestor,kAXSubroleAttribute as String) as? String)=="AXLandmarkRegion","exact #304 Commit form landmark unavailable")
                receipt["ancestorSubrole"]="AXLandmarkRegion"
            }
            if scopeControl {
                // Core-AAM maps ARIA switch to AXCheckBox / AXSwitch subrole.
                need(attr(row.item,kAXSubroleAttribute as String) as? String=="AXSwitch","exact All files native switch subrole unavailable")
                receipt["subrole"]="AXSwitch"
                guard let value=attr(row.item,kAXValueAttribute as String) as? NSNumber,
                      value.doubleValue==0 || value.doubleValue==1 else{need(false,"exact All files switch checked value unavailable");exit(1)}
                receipt["checked"]=value.doubleValue==1
            }
            if operation=="index-disclose"{
                need(attr(row.item,kAXExpandedAttribute as String) as? Bool==false,"exact collapsed Commit disclosure unavailable")
                let titles=rows.filter{nodeRole($0.item)=="AXTextField" && names($0.item).contains("Commit title") && $0.ancestors.filter{CFEqual($0,ancestor)}.count==1 && bounds($0.item).map{rect.contains($0)}==true}
                need(titles.isEmpty,"Commit title already visible; refuse disclosure")
                receipt["collapsed"]=true
            }
            if operation=="index-title"{need(attr(row.item,kAXValueAttribute as String) as? String=="","exact empty Commit title unavailable")}
            coreCheck();return (row.item,receipt)
        }
        let (target,witness)=locate()
        if env["GE_MAC_RESTART_LOCATE_ONLY"]=="1"{
            coreEmit(["pid":pid,"window":expected,"operation":operation,"locatorOnly":true,"control":witness]);exit(0)
        }
        guard let raw=env["GE_MAC_RESTART_EXPECTED_CONTROL"],let data=raw.data(using:.utf8),let prior=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any] else{need(false,"missing exact prior Git locator");exit(1)}
        need(NSDictionary(dictionary:prior).isEqual(NSDictionary(dictionary:witness)),"exact Git control changed after locator")
        let (again,current)=locate()
        need(CFEqual(target,again) && NSDictionary(dictionary:current).isEqual(NSDictionary(dictionary:witness)) && ensureForeground()==rect,"exact Git control changed before action")
        if scopeControl {need(witness["checked"] as? Bool==true,"All files already unchecked; refuse toggle")}
        if operation=="index-title"{
            let value="Released GUI commit fixture"
            var settable=DarwinBoolean(false)
            need(AXUIElementIsAttributeSettable(target,kAXFocusedAttribute as CFString,&settable) == .success && settable.boolValue &&
                 AXUIElementSetAttributeValue(target,kAXFocusedAttribute as CFString,kCFBooleanTrue) == .success,"exact Commit title focus unavailable")
            guard let focused=attr(ax,kAXFocusedUIElementAttribute as String),CFGetTypeID(focused)==AXUIElementGetTypeID() else{need(false,"exact Commit focus missing");exit(1)}
            need(CFEqual(focused,target) && ensureForeground()==rect,"exact Commit title focus changed")
            guard let down=CGEvent(keyboardEventSource:nil,virtualKey:0,keyDown:true),let up=CGEvent(keyboardEventSource:nil,virtualKey:0,keyDown:false) else{need(false,"cannot create exact native title keypair");exit(1)}
            let units=Array(value.utf16)
            units.withUnsafeBufferPointer{ data in
                down.keyboardSetUnicodeString(stringLength:data.count,unicodeString:data.baseAddress)
                up.keyboardSetUnicodeString(stringLength:data.count,unicodeString:data.baseAddress)
            }
            coreCheck();down.postToPid(pid);up.postToPid(pid);coreCheck()
            for _ in 0..<30{
                if attr(target,kAXValueAttribute as String) as? String==value{break}
                usleep(100000)
            }
            need(attr(target,kAXValueAttribute as String) as? String==value && ensureForeground()==rect,"exact title value unavailable")
            coreEmit(["pid":pid,"window":expected,"operation":operation,"control":witness,"once":true,"nativeValue":value,"globalInputPosted":false]);exit(0)
        }
        coreCheck()
        need(AXUIElementPerformAction(target,kAXPressAction as CFString) == .success,"exact Git native AXPress refused")
        need(ensureForeground()==rect,"foreground changed after single native Git press")
        coreEmit(["pid":pid,"window":expected,"operation":operation,"control":witness,"once":true,"globalInputPosted":false]);exit(0)
    }
    #else
    need(false,"core kernel identity helper unavailable");exit(1)
    #endif
}

need(false, "unknown fixture operation")
