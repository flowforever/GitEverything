// Exact external native Quit request for one disposable immutable instrumented app.
// No TCC requests, global input, force quit, or process signals.
import AppKit
import ApplicationServices
import CoreGraphics
import Darwin
import Foundation

func need(_ condition: Bool, _ detail: String) {
    if !condition {
        FileHandle.standardError.write(Data(("Blocked owned native restart: " + detail + "\n").utf8))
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
need(env["GITHUB_ACTIONS"] == "true" && env["RUNNER_ENVIRONMENT"] == "github-hosted" &&
     env["RUNNER_OS"] == "macOS" && env["GE_FROZEN_DESKTOP_SCENARIO"] == "desktop-app-restart" &&
     env["GITHUB_REPOSITORY"] == "flowforever/GitEverything" && env["GITHUB_REF"] == "refs/heads/test/e2e-native-functional-frozen" &&
     env["GITHUB_EVENT_NAME"] == "workflow_dispatch",
     "controlled immutable desktop restart only")
guard let temp = env["RUNNER_TEMP"], let root = env["GE_NATIVE_DIR"],
      let pidText = env["GE_NATIVE_PID"], let pid = Int32(pidText), pid > 1 else {
    need(false, "invalid fixture identity"); exit(1)
}
let rootURL = URL(fileURLWithPath: root)
need(root == canonical(root) && rootURL.deletingLastPathComponent().path == canonical(temp) &&
     rootURL.lastPathComponent.range(of: "^ge-native-mac\\.[A-Za-z0-9]{6}$", options: .regularExpression) != nil,
     "not an owned fixture root")
let binary = root + "/gitdesktop"
let bundleId = "io.github.flowforever.giteverything.e2e.mac"
need(env["GE_NATIVE_BIN"] == binary && env["GE_NATIVE_PROFILE"] == root + "/profile" &&
     canonical(binary) == binary && FileManager.default.isExecutableFile(atPath: binary),
     "wrong exact private executable/profile")
func appIdentity() -> NSRunningApplication {
    guard let app = NSRunningApplication(processIdentifier: pid), !app.isTerminated,
          let exe = app.executableURL, canonical(exe.path) == binary,
          app.bundleIdentifier == nil || app.bundleIdentifier == bundleId else {
        need(false, "not exact unbundled or isolated-E2E app process"); exit(1)
    }
    return app
}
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
// signed Mac global app observation (same actual native AX role). Read-only proof that this is the real UI,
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
func actualReady(_ rect: CGRect) -> [String: Any] {
    need(AXIsProcessTrusted() && CGPreflightPostEventAccess(), "existing native grants unavailable")
    let ax = AXUIElementCreateApplication(pid)
    guard let aw = attr(ax,kAXWindowsAttribute as String) as? [AXUIElement], aw.count == 1 else {
        need(false, "unique actual accessible window unavailable"); exit(1)
    }
    var queue = aw, seen = Set<CFHashCode>(), at = 0
    var matches = [CGRect]()
    var exactNameRoles = [String]()
    while at < queue.count && at < 5000 {
        let node = queue[at]; at += 1
        if !seen.insert(CFHash(node)).inserted { continue }
        var owner: pid_t = 0
        guard AXUIElementGetPid(node, &owner) == .success && owner == pid else { continue }
        let role = attr(node,kAXRoleAttribute as String) as? String
        let names = [kAXTitleAttribute,kAXDescriptionAttribute,kAXValueAttribute,kAXPlaceholderValueAttribute]
            .compactMap { attr(node,$0 as String) as? String }
        if names.contains("Repositories") { exactNameRoles.append(role ?? "<missing>") }
        if role == kAXRadioButtonRole as String && names.contains("Repositories"),
           let box = bounds(node), rect.contains(box) { matches.append(box) }
        if let children = attr(node,kAXChildrenAttribute as String) as? [AXUIElement] {
            queue.append(contentsOf: children)
        }
    }
    if matches.count != 1 { FileHandle.standardError.write(Data(("Exact owned Repositories AX roles: " + exactNameRoles.joined(separator: ",") + "\n").utf8)) }
    need(at == queue.count && at < 5000 && matches.count == 1,
         "exact visible owned Repositories AXRadioButton missing/ambiguous")
    let box = matches[0]
    return ["label":"Repositories","role":"AXRadioButton",
            "bounds":[box.minX,box.minY,box.maxX,box.maxY],"existingGrant":true]
}
let args = CommandLine.arguments
need(args.count == 2 || args.count == 3, "wrong operation arity")
let operation = args[1]
if operation == "window" && args.count == 2 {
    let (id, rect) = ownedWindow()
    emit(["pid": pid, "window": id, "binary": binary, "observedBundleId": appIdentity().bundleIdentifier ?? "", "width": rect.width, "height": rect.height])
    exit(0)
}
guard args.count == 3, let expected = UInt32(args[2]), expected > 0 else {
    need(false, "exact observed window required"); exit(1)
}
if operation == "ready" {
    let app = appIdentity()
    need(ownedWindow().0 == expected, "original owned window changed")
    need(AXIsProcessTrusted() && CGPreflightPostEventAccess(), "existing native input grants unavailable")
    // Activate only the exact app before reading the actual WKWebView AX tree,
    // as the previously verified signed global Mac journey did.
    if NSWorkspace.shared.frontmostApplication?.processIdentifier != pid {
        need(app.activate(options: []), "exact fixture activation refused")
        for _ in 0..<30 {
            if NSWorkspace.shared.frontmostApplication?.processIdentifier == pid { break }
            usleep(100000)
        }
    }
    let (id, rect) = ownedWindow()
    need(id == expected && NSWorkspace.shared.frontmostApplication?.processIdentifier == pid,
         "original owned foreground window changed before readiness")
    emit(["pid": pid, "window": id, "binary": binary, "observedBundleId": appIdentity().bundleIdentifier ?? "", "width": rect.width, "height": rect.height,
          "foregroundVerified": true, "ready": actualReady(rect)])
    exit(0)
}
if operation == "quit" {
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
    down.postToPid(pid)
    up.postToPid(pid)
    emit(["pid": pid, "window": expected, "binary": binary,
          "operation": "targeted native Cmd+Q", "foregroundVerified": true,
          "accessibilityExistingGrant": true, "eventExistingGrant": true,
          "permissionsChanged": false, "globalInputPosted": false, "signalSent": false])
    exit(0)
}
if operation == "retired" {
    // Run AFTER the launching parent has waited with actual status zero.
    errno = 0
    let absent = kill(pid, 0) == -1 && errno == ESRCH
    let appAbsent = NSRunningApplication(processIdentifier: pid).map { $0.isTerminated } ?? true
    let noBundle = !NSWorkspace.shared.runningApplications.contains {
        !$0.isTerminated && $0.executableURL.map { canonical($0.path) } == binary
    }
    let noWindow = !windows(false).contains {
        ($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == pid ||
        ($0[kCGWindowNumber as String] as? NSNumber)?.uint32Value == expected
    }
    need(absent && appAbsent && noBundle && noWindow,
         "exact process, executable or window not retired")
    emit(["pid": pid, "window": expected, "binary": binary,
          "pidAbsent": absent, "runningApplicationAbsent": appAbsent,
          "exactExecutableNotRunning": noBundle, "windowAbsent": noWindow,
          "windowServerAvailable": true])
    exit(0)
}
need(false, "unknown exact restart operation")
