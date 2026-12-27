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
struct Viewport: Decodable {
    let x: CGFloat, y: CGFloat, screenX: CGFloat, screenY: CGFloat
    let innerWidth: CGFloat, innerHeight: CGFloat, outerWidth: CGFloat, outerHeight: CGFloat
    let devicePixelRatio: CGFloat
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
require(dimensionValues.allSatisfy { $0.isFinite } && v.x.rounded(.down) == v.x && v.y.rounded(.down) == v.y &&
        v.x >= 0 && v.y >= 0 && v.x < v.innerWidth && v.y < v.innerHeight &&
        v.innerWidth >= 320 && v.innerHeight >= 240 && v.innerWidth <= 4096 && v.innerHeight <= 4096 &&
        v.devicePixelRatio >= 1 && v.devicePixelRatio <= 4, "invalid viewport geometry")
// Actual hosted WKWebView (15th run): outerWidth/Height both zero,
// nonzero off-screen screenY, but valid exact inner DOM viewport. Only this
// narrowly identified Intel 1x case may use verified window-relative geometry.
let missingOuterGeometry = v.outerWidth == 0 && v.outerHeight == 0 && v.devicePixelRatio == 1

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
// #76 actual 1x embedded WK viewport 1280x768, screenshot/native window
// 1280x800 and exact conflict row at viewport y224 (no origin offset).
// Only permit this single observed surplus geometry for a non-click move.
// Caller must independently prove trusted exact DOM x/y and row before click.
func relativeHeight(_ rect: CGRect) -> Bool {
    equalCoordinate(rect.height,v.innerHeight) ||
      (v.innerWidth == 1280 && v.innerHeight == 768 && rect.width == 1280 && rect.height == 800)
}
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
    var point = CGPoint(x: v.screenX + v.x, y: v.screenY + v.y)
    if missingOuterGeometry {
        // No arbitrary offset, search, probing click, or global activation.
        // Only a unique current owned normal window at exactly the DOM inner
        // size can provide its origin. Later trusted row movement is still
        // mandatory before a click, independently on the actual WebView.
        guard owned.count == 1, let rect = boundsFor(owned[0]),
              equalCoordinate(rect.width,v.innerWidth), relativeHeight(rect),
              rect.minX.isFinite && rect.minY.isFinite
        else {
            // Only dimensions of the exact already-verified fixture PID;
            // never log other process identities, names, or window content.
            let sizes = owned.compactMap { boundsFor($0) }.prefix(4).map { "\($0.width)x\($0.height)" }.joined(separator: ",")
            require(false, "missing DOM outer geometry and no unique owned exact-inner-size window (owned count: " + String(owned.count) + ", owned sizes: " + sizes + ")")
            exit(1)
        }
        point = CGPoint(x: rect.minX + v.x, y: rect.minY + v.y)
    }
    let covering = windows.filter { boundsFor($0)?.contains(point) == true }
    guard let top = covering.first, owner(top) == pid,
          let layer = (top[kCGWindowLayer as String] as? NSNumber)?.intValue, layer == 0,
          let id = (top[kCGWindowNumber as String] as? NSNumber)?.uint32Value, id > 0,
          let rect = boundsFor(top)
    else { require(false, "point is not in exact unobscured owning foreground window"); exit(1) }
    let matches = covering.filter { owner($0) == pid && ($0[kCGWindowLayer as String] as? NSNumber)?.intValue == 0 }
    require(matches.count == 1, "ambiguous owning window")
    if missingOuterGeometry {
        require(owned.count == 1 && boundsFor(owned[0]) == rect &&
                equalCoordinate(rect.width,v.innerWidth) && relativeHeight(rect) &&
                equalCoordinate(point.x, rect.minX + v.x) && equalCoordinate(point.y, rect.minY + v.y),
                "Owned window relative viewport geometry changed")
    } else {
        require(equalCoordinate(rect.minX, v.screenX) && equalCoordinate(rect.minY, v.screenY) &&
                equalCoordinate(rect.width,v.innerWidth) && equalCoordinate(rect.height,v.innerHeight) &&
                equalCoordinate(rect.width,v.outerWidth) && equalCoordinate(rect.height,v.outerHeight),
                "DOM global viewport and owned Quartz window coordinates differ")
    }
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
     "coordinateMode":missingOuterGeometry ? (equalCoordinate(target.bounds.height,v.innerHeight) ? "owned-window-relative-zero-outer" : "owned-window-relative-zero-outer-observed-32") : "dom-global-exact",
     "x":target.point.x,"y":target.point.y,"windowX":target.bounds.minX,"windowY":target.bounds.minY,
     "windowWidth":target.bounds.width,"windowHeight":target.bounds.height,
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
