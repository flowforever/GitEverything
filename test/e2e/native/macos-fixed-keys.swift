// Only exact hosted isolated Worktrees/diagnostics fixture, fixed keys, no input
// to any other PID, no permission requests or global event posting.
import AppKit
import CoreGraphics
import Darwin
import Foundation
func need(_ ok: Bool,_ why:String){ if !ok { FileHandle.standardError.write(Data(("Blocked native oldest sort: "+why+"\n").utf8));exit(1) } }
func canonical(_ p:String)->String { URL(fileURLWithPath:p).standardizedFileURL.resolvingSymlinksInPath().path }
let e=ProcessInfo.processInfo.environment
need(e["GITHUB_ACTIONS"]=="true" && e["RUNNER_ENVIRONMENT"]=="github-hosted" && e["RUNNER_OS"]=="macOS" && ["desktop-global-worktrees","desktop-diagnostics","desktop-diagnostics-export"].contains(e["GE_NATIVE_DESKTOP_GIT_SCENARIO"] ?? ""),"hosted exact native fixture only")
let railDown=CommandLine.arguments.count==2 && CommandLine.arguments[1]=="diagnostic-rail-down" && ["desktop-diagnostics","desktop-diagnostics-export"].contains(e["GE_NATIVE_DESKTOP_GIT_SCENARIO"] ?? "")
let sortKeyboard = e["GE_NATIVE_DESKTOP_GIT_SCENARIO"] == "desktop-global-worktrees" && e["GE_NATIVE_MAC_SORT_KEYBOARD_ONLY"] == "1" && CommandLine.arguments.count == 2
let sortTab = sortKeyboard && CommandLine.arguments[1] == "global-tab"
let sortDown = sortKeyboard && CommandLine.arguments[1] == "global-down"
need(CommandLine.arguments.count==1 || railDown || sortTab || sortDown,"no arbitrary key arguments")
if e["GE_NATIVE_MAC_SORT_KEYBOARD_ONLY"] == "1" {
 need(sortTab || sortDown,"keyboard-only mode refuses popup key sequence")
 need(e["GITHUB_REPOSITORY"]=="flowforever/GitEverything" && e["GITHUB_REF"]=="refs/heads/test/e2e-native-functional-frozen" && e["GITHUB_EVENT_NAME"]=="workflow_dispatch" && e["GE_FROZEN_DESKTOP_RUNTIME"]=="1" && e["GE_NATIVE_MAC_SORT_PASSIVE_ONLY"] != "1","wrong keyboard-only frozen scope")
}
guard let root=e["GE_NATIVE_DIR"],let temp=e["RUNNER_TEMP"],let repo=e["GE_NATIVE_REPO"],let bin=e["GE_NATIVE_BIN"],let raw=e["GE_NATIVE_PID"],let pid=Int32(raw),pid>0 else {need(false,"missing exact fixture identity");exit(1)}
need(canonical(root)==root && URL(fileURLWithPath:root).deletingLastPathComponent().path==canonical(temp) && URL(fileURLWithPath:root).lastPathComponent.range(of:"^ge-native-mac\\.[A-Za-z0-9]+$",options:.regularExpression) != nil,"wrong real private fixture root")
need(repo==root+"/home/FixtureCheckout" && canonical(repo)==repo && canonical(repo+"/.git")==repo+"/.git" && FileManager.default.fileExists(atPath:repo+"/.git") && bin==root+"/gitdesktop" && canonical(bin)==bin && FileManager.default.isExecutableFile(atPath:bin),"wrong exact repo or app binary")
func foregroundWindow()->UInt32 {
 need(CGPreflightPostEventAccess(),"no existing event posting permission")
 guard let app=NSRunningApplication(processIdentifier:pid),let url=app.executableURL,!app.isTerminated,canonical(url.path)==bin,NSWorkspace.shared.frontmostApplication?.processIdentifier==pid else {need(false,"exact fixture not already foreground");exit(1)}
 guard let windows=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] else {need(false,"no actual window list");exit(1)}
 let owned=windows.filter { ($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value==pid && ($0[kCGWindowLayer as String] as? NSNumber)?.intValue==0 }
 guard owned.count==1,let id=(owned[0][kCGWindowNumber as String] as? NSNumber)?.uint32Value,id>0 else {need(false,"no unique owning normal window");exit(1)}
 return id
}
// Caller already proved focused enabled exact select and its ordered options.
let initial=foregroundWindow()
let sort=e["GE_NATIVE_DESKTOP_GIT_SCENARIO"]=="desktop-global-worktrees"
let keys:[CGKeyCode]=sortTab ? [48] : (sortDown ? [125] : (sort ? [125,36] : (railDown ? [125] : [43])))
for key in keys {
 need(foregroundWindow()==initial,"owning foreground window changed")
 guard let down=CGEvent(keyboardEventSource:nil,virtualKey:key,keyDown:true),let up=CGEvent(keyboardEventSource:nil,virtualKey:key,keyDown:false) else {need(false,"cannot make target key");exit(1)}
 let flags:CGEventFlags=(sort || railDown) ? [] : .maskCommand
 down.flags=flags;up.flags=flags;down.postToPid(pid);up.postToPid(pid)
 usleep(100_000)
}
let proof:[String:Any]=["pid":Int(pid),"windowID":initial,"operation":sortTab ? "fixed native worktree Tab" : (sortDown ? "fixed native worktree ArrowDown" : (sort ? "fixed native oldest sort keys" : (railDown ? "fixed native diagnostic rail ArrowDown" : "fixed native settings shortcut"))),"keys":sortTab ? ["Tab"] : (sortDown ? ["Down"] : (sort ? ["Down","Enter"] : (railDown ? ["Down"] : ["Cmd+,"]))),"globalInputPosted":false,"permissionsChanged":false]
let data=try JSONSerialization.data(withJSONObject:proof,options:[.sortedKeys])
FileHandle.standardOutput.write(data);FileHandle.standardOutput.write(Data([0x0a]))
