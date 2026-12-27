// Hosted isolated Stash fixture only. Recheck the SAME helper's current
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
        env["GE_NATIVE_DESKTOP_GIT_SCENARIO"] == "desktop-stash-complete", "hosted isolated macOS Stash case only")
require(CommandLine.arguments.count == 1, "no arbitrary input arguments")
guard let root = env["GE_NATIVE_DIR"], let runnerTemp = env["RUNNER_TEMP"],
      let repo = env["GE_NATIVE_REPO"], let binary = env["GE_NATIVE_BIN"],
      let pidText = env["GE_NATIVE_PID"], let pid = Int32(pidText), pid > 0,
      let input = env["GE_MAC_CONTEXT_TARGET_JSON"], input.utf8.count < 2048,
      let v = try? JSONDecoder().decode(Viewport.self, from: Data(input.utf8))
else { require(false, "missing exact fixture identity/viewport"); exit(1) }
require(canonical(root) == root && URL(fileURLWithPath: root).deletingLastPathComponent().path == canonical(runnerTemp) &&
        URL(fileURLWithPath: root).lastPathComponent.range(of: "^ge-native-mac\\.[A-Za-z0-9]+$", options: .regularExpression) != nil,
        "fixture must be exact fresh hosted temp directory")
require(repo == root + "/home/FixtureCheckout" && canonical(repo) == repo &&
        canonical(repo + "/.git") == repo + "/.git" &&
        FileManager.default.fileExists(atPath: repo + "/.git") &&
        binary == root + "/gitdesktop" && canonical(binary) == binary &&
        FileManager.default.isExecutableFile(atPath: binary), "fixture checkout or executable redirected/missing")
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
func event(_ type: CGEventType, _ button: CGMouseButton, _ target: Target) -> CGEvent {
    guard let e = CGEvent(mouseEventSource:nil, mouseType:type, mouseCursorPosition:target.point, mouseButton:button)
    else { require(false,"failed to construct targeted event"); exit(1) }
    e.flags = []
    return e
}
let initial = verifyTarget()
func proof(_ phase: String, _ target: Target) -> [String: Any] {
    ["phase":phase,"existingGrant":true,"pid":Int(pid),"windowID":target.id,
     "coordinateMode":"tauri-native-inner-exact",
     "x":target.point.x,"y":target.point.y,"windowX":target.bounds.minX,"windowY":target.bounds.minY,
     "windowWidth":target.bounds.width,"windowHeight":target.bounds.height,
     "innerX":n.innerX,"innerY":n.innerY,"innerWidth":n.innerWidth,"innerHeight":n.innerHeight,
     "accessRequested":false,"permissionsChanged":false,"globalInputPosted":false]
}
// Non-click movement only, sent directly to the exact app PID, never global.
event(.mouseMoved,.right,initial).postToPid(pid)
emit(proof("move-posted",initial))
// No click unless caller verifies an actual trusted movement over this exact
// conflict row and unchanged viewport/active checkout. EOF/timeout stops.
alarm(20)
let confirmation = readLine()
alarm(0)
require(confirmation == "confirmed-exact-conflict-row", "trusted row-hit confirmation absent")
let final = verifyTarget()
require(initial.id == final.id && initial.bounds == final.bounds && initial.point == final.point, "owned window changed since verified movement")
// One fixed secondary-click pair, same target and PID. No other input route.
let down = event(.rightMouseDown,.right,final)
let up = event(.rightMouseUp,.right,final)
down.setIntegerValueField(.mouseEventClickState,value:1)
up.setIntegerValueField(.mouseEventClickState,value:1)
down.postToPid(pid)
up.postToPid(pid)
emit(proof("context-posted",final))
