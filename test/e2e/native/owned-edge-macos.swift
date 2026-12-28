// Hosted isolated Repo Diff wheel fixture only. Recheck the SAME helper's current
// existing permission, never request TCC access. No global/input-to-other-PID
// posting. Move first; click only after caller proves actual trusted row hit.
import AppKit
import CoreGraphics
import Darwin
import Foundation

func require(_ condition: Bool, _ reason: String) {
    if !condition {
        FileHandle.standardError.write(Data(("Blocked native target: " + reason + "\n").utf8))
        exit(1)
    }
}
func canonical(_ path: String) -> String {
    URL(fileURLWithPath: path).standardizedFileURL.resolvingSymlinksInPath().path
}
func emit(_ fields: [String: Any]) {
    do {
        let bytes = try JSONSerialization.data(withJSONObject: fields, options: [.sortedKeys])
        FileHandle.standardOutput.write(bytes)
        FileHandle.standardOutput.write(Data([0x0a]))
    } catch { require(false, "cannot serialize proof") }
}
struct NativeWindow: Decodable {
    let label: String
    let scale, innerX, innerY, innerWidth, innerHeight, outerX, outerY, outerWidth, outerHeight: CGFloat
}
struct Viewport: Decodable {
    let x: CGFloat, y: CGFloat, screenX: CGFloat, screenY: CGFloat
    let innerWidth: CGFloat, innerHeight: CGFloat, outerWidth: CGFloat, outerHeight: CGFloat
    let devicePixelRatio: CGFloat
    let nativeWindow: NativeWindow
}
let env = ProcessInfo.processInfo.environment
require(env["GITHUB_ACTIONS"] == "true" && env["RUNNER_OS"] == "macOS" &&
        env["GE_FROZEN_DESKTOP_SCENARIO"] == "desktop-repo-edge-native", "hosted isolated macOS Repo edge case only")
require(CommandLine.arguments.count == 1, "no arbitrary input arguments")
guard let root = env["GE_NATIVE_DIR"], let runnerTemp = env["RUNNER_TEMP"],
      let repo = env["GE_NATIVE_REPO"], let binary = env["GE_NATIVE_BIN"],
      let pidText = env["GE_NATIVE_PID"], let pid = Int32(pidText), pid > 0
else { require(false, "missing exact fixture identity"); exit(1) }
require(canonical(root) == root && URL(fileURLWithPath: root).deletingLastPathComponent().path == canonical(runnerTemp) &&
        URL(fileURLWithPath: root).lastPathComponent.range(of: "^ge-native-mac\\.[A-Za-z0-9]+$", options: .regularExpression) != nil,
        "fixture must be exact fresh hosted temp directory")
require(repo == root + "/home/FixtureCheckout" && canonical(repo) == repo &&
        canonical(repo + "/.git") == repo + "/.git" &&
        FileManager.default.fileExists(atPath: repo + "/.git") &&
        binary == root + "/gitdesktop" && canonical(binary) == binary &&
        FileManager.default.isExecutableFile(atPath: binary), "fixture checkout or executable redirected/missing")
// Strictly read-only failure evidence. This path exits before decoding a
// wheel plan, creating a CGEvent, or making any permission request.
if env["GE_OWNED_EDGE_DIAGNOSTIC_ONLY"] == "1" {
    guard let app = NSRunningApplication(processIdentifier: pid),
          let url = app.executableURL,
          NSWorkspace.shared.frontmostApplication?.processIdentifier == pid,
          !app.isTerminated && canonical(url.path) == binary
    else { require(false, "exact launched application is not already foreground"); exit(1) }
    guard let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]
    else { require(false, "no current GUI window list"); exit(1) }
    let owned = windows.filter { owner($0) == pid && ($0[kCGWindowLayer as String] as? NSNumber)?.intValue == 0 }
    guard owned.count == 1, let bounds = boundsFor(owned[0]), let id = (owned[0][kCGWindowNumber as String] as? NSNumber)?.uint32Value, id > 0
    else { require(false, "no unique exact owned Quartz window"); exit(1) }
    emit(["diagnosticOnly":true,"nativeInputPosted":false,"permissionsChanged":false,"pid":Int(pid),"windowID":id,
          "foreground":true,"existingGrant":CGPreflightPostEventAccess(),"ownedWindowCount":owned.count,
          "x":bounds.minX,"y":bounds.minY,"width":bounds.width,"height":bounds.height])
    exit(0)
}
require(env["GE_OWNED_EDGE_DIAGNOSTIC_ONLY"] == nil, "unexpected diagnostic mode")
guard let input = env["GE_OWNED_EDGE_VIEWPORT_JSON"], input.utf8.count < 2048,
      let v = try? JSONDecoder().decode(Viewport.self, from: Data(input.utf8))
else { require(false, "missing exact fixture viewport"); exit(1) }
let dimensionValues = [v.x,v.y,v.screenX,v.screenY,v.innerWidth,v.innerHeight,v.outerWidth,v.outerHeight,v.devicePixelRatio]
let n = v.nativeWindow
let geometry = [n.innerX,n.innerY,n.innerWidth,n.innerHeight,n.outerX,n.outerY,n.outerWidth,n.outerHeight]
require(dimensionValues.allSatisfy { $0.isFinite } && geometry.allSatisfy { $0.isFinite && $0.rounded(.down) == $0 } &&
        v.x.rounded(.down) == v.x && v.y.rounded(.down) == v.y &&
        v.x >= 0 && v.y >= 0 && v.x < v.innerWidth && v.y < v.innerHeight &&
        v.innerWidth >= 320 && v.innerHeight >= 240 && v.innerWidth <= 4096 && v.innerHeight <= 4096 &&
        n.label == "main" && n.scale == 1 && v.devicePixelRatio == 1 &&
        n.innerWidth == v.innerWidth && n.innerHeight == v.innerHeight &&
        n.outerWidth <= 4096 && n.outerHeight <= 4096 &&
        n.innerX >= n.outerX && n.innerY >= n.outerY &&
        n.innerX + n.innerWidth <= n.outerX + n.outerWidth &&
        n.innerY + n.innerHeight <= n.outerY + n.outerHeight, "invalid exact native viewport geometry")

struct Target {
    let id: UInt32
    let bounds: CGRect
    let point: CGPoint
}
func boundsFor(_ item: [String: Any]) -> CGRect? {
    guard let raw = item[kCGWindowBounds as String] as? [String: Any] else { return nil }
    return CGRect(dictionaryRepresentation: raw as CFDictionary)
}
func owner(_ item: [String: Any]) -> Int32? {
    (item[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value
}
func equalCoordinate(_ a: CGFloat, _ b: CGFloat) -> Bool { abs(a - b) <= 1 }
func verifyTarget() -> Target {
    // This is the very same process that will post; no inference from the
    // separate successful read-only grant diagnostic.
    require(CGPreflightPostEventAccess(), "no existing event-posting grant for this helper")
    guard let app = NSRunningApplication(processIdentifier: pid),
          let url = app.executableURL,
          NSWorkspace.shared.frontmostApplication?.processIdentifier == pid,
          !app.isTerminated && canonical(url.path) == binary
    else { require(false, "exact launched application is not already foreground"); exit(1) }
    guard let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]
    else { require(false, "no current GUI window list"); exit(1) }
    // Quartz reports on-screen windows front to back. Do not access names,
    // contents, other process metadata, or request screen recording.
    let owned = windows.filter { owner($0) == pid && ($0[kCGWindowLayer as String] as? NSNumber)?.intValue == 0 }
    guard owned.count == 1, let ownedRect = boundsFor(owned[0]),
          equalCoordinate(ownedRect.minX,n.outerX), equalCoordinate(ownedRect.minY,n.outerY),
          equalCoordinate(ownedRect.width,n.outerWidth), equalCoordinate(ownedRect.height,n.outerHeight)
    else { require(false,"native outer geometry does not match exact owning Quartz window"); exit(1) }
    let point = CGPoint(x: n.innerX + v.x, y: n.innerY + v.y)
    let covering = windows.filter { boundsFor($0)?.contains(point) == true }
    guard let top = covering.first, owner(top) == pid,
          let layer = (top[kCGWindowLayer as String] as? NSNumber)?.intValue, layer == 0,
          let id = (top[kCGWindowNumber as String] as? NSNumber)?.uint32Value, id > 0,
          let rect = boundsFor(top)
    else { require(false, "point is not in exact unobscured owning foreground window"); exit(1) }
    let matches = covering.filter { owner($0) == pid && ($0[kCGWindowLayer as String] as? NSNumber)?.intValue == 0 }
    require(matches.count == 1, "ambiguous owning window")
    require(rect == ownedRect && rect.contains(point), "owning window changed or point outside")
    return Target(id:id,bounds:rect,point:point)
}

struct Pulse: Decodable { let sign, pause: Int }
guard let planText=env["GE_OWNED_EDGE_PLAN_JSON"], planText.utf8.count < 4096,
      let plan=try? JSONDecoder().decode([Pulse].self,from:Data(planText.utf8)),
      !plan.isEmpty,plan.count <= 40,plan.allSatisfy({ ($0.sign == 1 || $0.sign == -1) && $0.pause >= 20 && $0.pause <= 100 }),
      plan.reduce(0,{$0+$1.pause}) <= 4000 else { require(false,"invalid bounded pulse plan");exit(1) }
let initial = verifyTarget()
for (index,pulse) in plan.enumerated() {
    let target=verifyTarget()
    require(target.id == initial.id && target.bounds == initial.bounds && target.point == initial.point,"exact owning geometry changed")
    guard let e=CGEvent(scrollWheelEvent2Source:nil,units:.pixel,wheelCount:1,wheel1:Int32(-40*pulse.sign),wheel2:0,wheel3:0)
    else { require(false,"failed to construct native pixel event");exit(1) }
    e.location=target.point
    e.flags=[]
    e.postToPid(pid)
    emit(["index":index,"sign":pulse.sign,"pause":pulse.pause,"pid":Int(pid),"windowID":target.id,
          "x":target.point.x,"y":target.point.y,"uptime":ProcessInfo.processInfo.systemUptime,
          "existingGrant":true,"permissionsChanged":false,"globalInputPosted":false])
    if index+1<plan.count { usleep(useconds_t(pulse.pause*1000)) }
}
