// Read-only Finder AX destination check. Never requests TCC/AppleEvents,
// launches, activates, sends input, closes a window or reads unrelated paths.
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

func check(_ test: Bool, _ reason: String) {
    if !test { FileHandle.standardError.write(Data((reason + "\n").utf8)); exit(1) }
}
func canonical(_ p: String) -> String { URL(fileURLWithPath:p).standardizedFileURL.resolvingSymlinksInPath().path }
func emit(_ v: [String:Any]) {
    do { FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:v,options:[.sortedKeys])); FileHandle.standardOutput.write(Data([10])) }
    catch { check(false,"Cannot encode native proof") }
}
func attr(_ element: AXUIElement,_ name: String) -> CFTypeRef? {
    var value: CFTypeRef?; return AXUIElementCopyAttributeValue(element,name as CFString,&value) == .success ? value : nil
}
func axURL(_ value: CFTypeRef?) -> URL? {
    guard let value=value else {return nil}
    let url = (value as? URL) ?? (value as? String).flatMap {URL(string:$0)}
    guard let url=url, url.isFileURL, (url.host == nil || url.host == "" || url.host == "localhost") else {return nil}
    return url
}
func axElement(_ value: CFTypeRef?) -> AXUIElement? {
    guard let v=value, CFGetTypeID(v)==AXUIElementGetTypeID() else{return nil}
    return (v as! AXUIElement)
}
func rect(_ w: AXUIElement) -> CGRect? {
    guard let p=attr(w,kAXPositionAttribute),let s=attr(w,kAXSizeAttribute),
          CFGetTypeID(p)==AXValueGetTypeID(),CFGetTypeID(s)==AXValueGetTypeID() else{return nil}
    var origin=CGPoint.zero; var size=CGSize.zero
    guard AXValueGetValue(p as! AXValue,.cgPoint,&origin),AXValueGetValue(s as! AXValue,.cgSize,&size),size.width>0,size.height>0 else{return nil}
    return CGRect(origin:origin,size:size)
}
let env=ProcessInfo.processInfo.environment
check(env["GITHUB_ACTIONS"]=="true" && env["RUNNER_ENVIRONMENT"]=="github-hosted" && env["RUNNER_OS"]=="macOS" && env["GITHUB_REF"]=="refs/heads/test/e2e-native-functional-frozen" && env["GITHUB_EVENT_NAME"]=="workflow_dispatch" && env["GE_FROZEN_DESKTOP_SCENARIO"]=="desktop-repo-file-manager" && env["GE_FROZEN_DESKTOP_RUNTIME"]=="1" && CommandLine.arguments.count==1,"Wrong isolated file manager observer scope")
guard let root=env["GE_NATIVE_DIR"],let temp=env["RUNNER_TEMP"],let repo=env["GE_NATIVE_REPO"],let phase=env["GE_FILE_MANAGER_PHASE"] else{exit(1)}
check(canonical(root)==root && URL(fileURLWithPath:root).deletingLastPathComponent().path==canonical(temp) && URL(fileURLWithPath:root).lastPathComponent.range(of:"^ge-native-mac\\.[A-Za-z0-9]+$",options:.regularExpression) != nil && repo==root+"/home/FixtureCheckout" && canonical(repo)==repo && canonical(repo+"/.git")==repo+"/.git","Wrong isolated fixture path")
check(["capability","before","after"].contains(phase),"Wrong observer phase")
let trusted=AXIsProcessTrusted()
if phase=="capability" {emit(["observer":"FinderAX","phase":phase,"existingGrant":trusted,"accessRequested":false,"noObserverNavigation":true]);exit(trusted ? 0:1)}
check(trusted,"No existing AX grant for current native observer; no access requested")
guard let pidText=env["GE_NATIVE_PID"],let appPid=Int32(pidText),appPid>0,let app=NSRunningApplication(processIdentifier:appPid),let appExe=app.executableURL,canonical(appExe.path)==root+"/gitdesktop" else{exit(1)}
let finders=NSRunningApplication.runningApplications(withBundleIdentifier:"com.apple.finder")
check(finders.count==1,"Cannot identify exact running Finder")
let finder=finders[0];let expectedFinder="/System/Library/CoreServices/Finder.app/Contents/MacOS/Finder"
check(finder.executableURL.map {canonical($0.path)}==canonical(expectedFinder),"Wrong Finder executable")
let fpid=finder.processIdentifier;let f=AXUIElementCreateApplication(fpid)
guard let ws=attr(f,kAXWindowsAttribute) as? [AXUIElement],ws.count<=128 else{check(false,"Finder window AX capability unavailable");exit(1)}
let focused=axElement(attr(f,kAXFocusedWindowAttribute))
let front=NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0
var unknown=0;var matches:[[String:Any]]=[]
for w in ws {
    let docs=[axURL(attr(w,kAXDocumentAttribute)),axURL(attr(w,kAXURLAttribute))].compactMap{$0}
    if docs.isEmpty {unknown+=1;continue}
    let paths=Set(docs.map {canonical($0.path)})
    if paths.count != 1 {unknown+=1;continue}
    guard paths.first==repo else{continue}
    let isFocused=focused.map {CFEqual($0,w)} ?? false
    var owned:[UInt32]=[]
    if let bounds=rect(w),let all=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] {
        for item in all {
            guard (item[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value==fpid,
                  (item[kCGWindowLayer as String] as? NSNumber)?.intValue==0,
                  let raw=item[kCGWindowBounds as String] as? [String:Any],
                  let got=CGRect(dictionaryRepresentation:raw as CFDictionary),
                  abs(got.minX-bounds.minX)<=1, abs(got.minY-bounds.minY)<=1, abs(got.width-bounds.width)<=1, abs(got.height-bounds.height)<=1,
                  let id=(item[kCGWindowNumber as String] as? NSNumber)?.uint32Value else{continue}
            owned.append(id)
        }
    }
    matches.append(["path":repo,"documentURL":docs[0].absoluteString,"ownerPid":fpid,"ownerExe":expectedFinder,"foreground":front==fpid && isFocused,"windowIDs":owned,"visible":owned.count==1])
}
emit(["observer":"FinderAX","phase":phase,"existingGrant":true,"appPid":appPid,"foregroundPid":front,"shellObserved":ws.count,"unknown":unknown,"matches":matches,"noObserverNavigation":true,"accessRequested":false])
