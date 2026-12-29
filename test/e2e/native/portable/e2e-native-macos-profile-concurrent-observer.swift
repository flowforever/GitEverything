// Read-only owned window census; never activates, posts input, or queries AX.
import AppKit
import CoreGraphics
import Foundation
import Darwin
func need(_ value:Bool,_ message:String){if !value{FileHandle.standardError.write(Data((message+"\n").utf8));exit(1)}}
func canonical(_ path:String)->String{URL(fileURLWithPath:path).resolvingSymlinksInPath().standardizedFileURL.path}
let e=ProcessInfo.processInfo.environment
need((CommandLine.arguments.count==1 || CommandLine.arguments.count==2 || CommandLine.arguments.count==4) && e["GITHUB_ACTIONS"]=="true" && e["RUNNER_ENVIRONMENT"]=="github-hosted" && e["RUNNER_OS"]=="macOS" && e["GITHUB_REPOSITORY"]=="flowforever/GitEverything" && e["GITHUB_EVENT_NAME"]=="workflow_dispatch" && e["GITHUB_REF"]=="refs/heads/test/e2e-native-macos-profile-concurrent" && e["GE_FROZEN_DESKTOP_RUNTIME"]=="1" && e["GE_FROZEN_DESKTOP_SCENARIO"]=="desktop-profile-concurrent" && e["GE_MAC_PROFILE_CONCURRENT"]=="1","wrong exact hosted observer route")
guard let root=e["GE_NATIVE_DIR"],let temp=e["RUNNER_TEMP"],let binary=e["GE_NATIVE_BIN"],let pidText=e["GE_NATIVE_PID"],let pid=Int32(pidText),pid>1 else{need(false,"missing exact fixture");exit(1)}
need(canonical(root)==root && URL(fileURLWithPath:root).deletingLastPathComponent().path==canonical(temp) && URL(fileURLWithPath:root).lastPathComponent.range(of:"^ge-native-mac\\.[A-Za-z0-9]+$",options:.regularExpression) != nil && binary==root+"/gitdesktop" && canonical(binary)==binary,"wrong exact fixture root/binary")
func identity()->[String:String]{
 var sec:UInt64=0,usec:UInt64=0;var parent:UInt32=0,uid:UInt32=0,euid:UInt32=0
 let ok=binary.withCString{ ge_handoff_identity(pid,$0,&sec,&usec,&parent,&uid,&euid) }
 need(ok==1 && sec>0 && usec<1000000 && parent>1,"actual kernel process rejected")
 return ["pid":String(pid),"parent":String(parent),"uid":String(uid),"euid":String(euid),"start":String(sec)+":"+String(usec),"binary":binary]
}
let first=identity()
need(first["parent"]==e["GE_NATIVE_PARENT_PID"],"wrong actual owned direct parent")
func emit(_ receipt:[String:Any]){
 let raw=try! JSONSerialization.data(withJSONObject:receipt,options:[.sortedKeys]);FileHandle.standardOutput.write(raw);FileHandle.standardOutput.write(Data([10]))
}
if CommandLine.arguments.count==2 {
 need(CommandLine.arguments[1]=="identity","wrong exact read-only invocation")
 emit(first);exit(0)
}
need(NSWorkspace.shared.frontmostApplication?.processIdentifier==pid,"exact application not foreground")
guard let all=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] else{need(false,"no owned window census");exit(1)}
var rows=[[String:Any]]()
for item in all{
 guard (item[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value==pid,(item[kCGWindowLayer as String] as? NSNumber)?.intValue==0 else{continue}
 guard let number=item[kCGWindowNumber as String] as? NSNumber,number.uint32Value>0,let raw=item[kCGWindowBounds as String] as? [String:Any],let rect=CGRect(dictionaryRepresentation:raw as CFDictionary) else{need(false,"unknown owned window geometry");exit(1)}
 let b=[rect.minX,rect.minY,rect.maxX,rect.maxY];need(b.allSatisfy{$0.isFinite} && rect.width>0 && rect.height>0 && rect.width<=8192 && rect.height<=8192,"invalid owned geometry")
 rows.append(["id":String(number.uint32Value),"pid":String(pid),"bounds":b])
}
need(rows.count>=1 && rows.count<=2 && Set(rows.compactMap{$0["id"] as? String}).count==rows.count,"wrong exact owned visible window count")
need(identity()==first && NSWorkspace.shared.frontmostApplication?.processIdentifier==pid,"native identity/foreground changed during observation")
if CommandLine.arguments.count==4 {
 need(CommandLine.arguments[1]=="quit" && first["start"]==CommandLine.arguments[2] && rows.count==1 && rows[0]["id"] as? String==CommandLine.arguments[3],"wrong exact native Quit target")
 guard let app=NSRunningApplication(processIdentifier:pid),let executable=app.executableURL else{need(false,"owned application unavailable");exit(1)}
 need(canonical(executable.path)==binary && !app.isTerminated && identity()==first,"native Quit identity changed")
 // Exact owned application only. Apple's normal termination request, never
 // forceTerminate, global keyboard input, UX coordinate or TCC change.
 need(app.terminate(),"owned normal application termination refused")
 emit(["normalQuitRequested":true,"forceTerminate":false,"nativeInputPosted":false,"pid":String(pid),"window":CommandLine.arguments[3],"start":first["start"]!]);exit(0)
}
need(CommandLine.arguments.count==1,"wrong read-only census invocation")
let receipt:[String:Any]=["identity":first,"foreground":rows[0]["id"]!,"windows":rows,"readOnly":true,"nativeInputPosted":false]
emit(receipt)
