// Optional hosted ARM smoke only. Observe the executing process architecture
// via public AppKit NSRunningApplication.executableArchitecture, not lipo.
import AppKit
import CoreGraphics
import Foundation
import MachO
import Darwin

struct Failure: Error, CustomStringConvertible {
    let description: String
}
func require(_ condition: Bool, _ message: String) throws {
    if !condition { throw Failure(description: message) }
}
func real(_ url: URL) -> String {
    url.resolvingSymlinksInPath().standardizedFileURL.path
}
func waitFor(_ seconds: Double, _ body: () throws -> Bool) throws -> Bool {
    let deadline = ProcessInfo.processInfo.systemUptime + seconds
    repeat {
        if try body() { return true }
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
    } while ProcessInfo.processInfo.systemUptime < deadline
    return false
}
func json(_ data: [String: Any], _ url: URL) throws {
    let bytes = try JSONSerialization.data(withJSONObject: data, options: [.prettyPrinted, .sortedKeys])
    try bytes.write(to: url, options: [.withoutOverwriting])
}
func ownedVisibleWindows(_ pid: pid_t) -> [(UInt32, Double, Double)]? {
    guard let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return nil }
    let matching = all.compactMap { w -> (UInt32, Double, Double)? in
        guard let owner = w[kCGWindowOwnerPID as String] as? NSNumber,
              let layer = w[kCGWindowLayer as String] as? NSNumber,
              let id = w[kCGWindowNumber as String] as? NSNumber,
              let bounds = w[kCGWindowBounds as String] as? [String: Any],
              let width = bounds["Width"] as? NSNumber,
              let height = bounds["Height"] as? NSNumber,
              owner.int32Value == pid, layer.intValue == 0,
              width.doubleValue > 200, height.doubleValue > 200
        else { return nil }
        return (id.uint32Value, width.doubleValue, height.doubleValue)
    }
    return matching
}
func window(_ pid: pid_t) -> (UInt32, Double, Double)? {
    guard let matching = ownedVisibleWindows(pid), matching.count == 1 else { return nil }
    return matching[0]
}

func smoke() throws {
#if !arch(arm64)
    throw Failure(description: "Smoke observer must itself run as ARM64")
#endif
    try require(CommandLine.arguments.count == 4, "usage: helper app bundle/executable evidence-directory")
    let bundle = URL(fileURLWithPath: CommandLine.arguments[1])
    let binary = URL(fileURLWithPath: CommandLine.arguments[2])
    let out = URL(fileURLWithPath: CommandLine.arguments[3])
    let bundleId = "io.github.flowforever.gitdesktop"
    try require(real(binary) == real(bundle) + "/Contents/MacOS/gitdesktop-flowforever", "Unexpected executable path")
    try require(NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).isEmpty, "Refuse pre-existing app instance")
    let log = out.appendingPathComponent("app-arm64.log")
    try require(!FileManager.default.fileExists(atPath: log.path), "App log already exists")
    try require(FileManager.default.createFile(atPath: log.path, contents: nil), "Cannot create exact app log")
    let handle = try FileHandle(forWritingTo: log)
    defer { try? handle.close() }
    let p = Process()
    p.executableURL = binary
    p.standardOutput = handle
    p.standardError = handle
    let launchedAt = Date().timeIntervalSince1970
    try p.run()
    let pid = p.processIdentifier
    // Failure cleanup only: this Process owns the child; no broad name-based
    // kill, no permission changes, and no forced exit counts as success.
    defer {
        if p.isRunning {
            p.terminate()
            _ = try? waitFor(5) { !p.isRunning }
            if p.isRunning { _ = Darwin.kill(pid, SIGKILL); _ = try? waitFor(5) { !p.isRunning } }
        }
    }
    var app: NSRunningApplication?
    var selectedWindow: (UInt32, Double, Double)?
    let running = try waitFor(40) {
        try require(p.isRunning, "Exact copied app exited before visible window")
        guard let candidate = NSRunningApplication(processIdentifier: pid),
              candidate.isFinishedLaunching,
              let actualBinary = candidate.executableURL,
              let actualBundle = candidate.bundleURL,
              let launchDate = candidate.launchDate else { return false }
        try require(candidate.processIdentifier == pid && candidate.bundleIdentifier == bundleId, "Wrong running application")
        try require(real(actualBinary) == real(binary) && real(actualBundle) == real(bundle), "Wrong running bundle/executable")
        try require(candidate.executableArchitecture == Int(CPU_TYPE_ARM64), "Running application is not ARM64")
        try require(launchDate.timeIntervalSince1970 >= launchedAt - 2 && launchDate.timeIntervalSince1970 <= Date().timeIntervalSince1970 + 1, "Stale launch identity")
        guard let actualWindow = window(pid), !candidate.isHidden else { return false }
        app = candidate
        selectedWindow = actualWindow
        return true
    }
    try require(running, "No exact ARM64 application/window")
    guard let application = app, let w = selectedWindow, let launched = application.launchDate else {
        throw Failure(description: "Missing exact runtime identity")
    }
    let observedAt = Date().timeIntervalSince1970
    // Sustain the same visible owned layer-0 window, not a transient launch.
    RunLoop.current.run(until: Date(timeIntervalSinceNow: 5))
    func verifySame() throws {
        try require(p.isRunning, "Exact app exited while observed")
        guard let current = NSRunningApplication(processIdentifier: pid),
              let currentBinary = current.executableURL,
              let currentBundle = current.bundleURL,
              let currentWindow = window(pid)
        else { throw Failure(description: "Exact app/window disappeared") }
        try require(current.isEqual(application) && current.launchDate == launched && current.executableArchitecture == Int(CPU_TYPE_ARM64), "Running process identity or architecture changed")
        try require(real(currentBinary) == real(binary) && real(currentBundle) == real(bundle), "Running path changed")
        try require(currentWindow.0 == w.0 && !current.isHidden, "Visible owned window changed")
    }
    try verifySame()
    let screenshot = out.appendingPathComponent("copied-app-arm64.png")
    try require(!FileManager.default.fileExists(atPath: screenshot.path), "Screenshot already exists")
    let capture = Process()
    capture.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    capture.arguments = ["-x", "-l", String(w.0), screenshot.path]
    try capture.run()
    defer { if capture.isRunning { capture.terminate() } }
    let captured = try waitFor(15) { !capture.isRunning }
    try require(captured, "Window screenshot timed out")
    try require(capture.terminationReason == .exit && capture.terminationStatus == 0, "Window screenshot failed (no permission fallback)")
    try require(FileManager.default.fileExists(atPath: screenshot.path), "Missing exact window screenshot")
    try verifySame()
    let stableAt = Date().timeIntervalSince1970
    let actualCPUType = application.executableArchitecture
    // Normal AppKit quit request and exact child exit status; signal exit or
    // forced termination is never considered a successful smoke.
    try require(application.terminate(), "Normal termination request refused")
    let exited = try waitFor(20) { !p.isRunning }
    try require(exited, "App did not exit normally")
    p.waitUntilExit()
    try require(p.terminationReason == .exit && p.terminationStatus == 0, "App exited nonzero or by signal")
    let retired = try waitFor(5) {
        NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).filter { !$0.isTerminated }.isEmpty
    }
    try require(retired, "Exact bundle still registered after exit")
    try require(ownedVisibleWindows(pid)?.isEmpty == true, "Owned visible window remains or window list unavailable after app exit")
    try json([
        "schemaVersion": 1,
        "architectureProbe": "NSRunningApplication.executableArchitecture",
        "executingCPUType": actualCPUType,
        "executingArchitecture": "arm64",
        "observerArchitecture": "arm64",
        "pid": Int(pid),
        "bundleId": bundleId,
        "bundlePath": real(bundle),
        "executablePath": real(binary),
        "requestedLaunchAt": launchedAt,
        "actualLaunchAt": launched.timeIntervalSince1970,
        "observedAt": observedAt,
        "stableAt": stableAt,
        "exitedAt": Date().timeIntervalSince1970,
        "windowId": Int(w.0),
        "windowOwnerPid": Int(pid),
        "windowLayer": 0,
        "windowWidth": w.1, "windowHeight": w.2,
        "visibleWindowStable": true,
        "sameProcessValidatedBeforeQuit": true,
        "normalTerminateRequested": true,
        "exitReason": "exit",
        "exitStatus": Int(p.terminationStatus),
        "applicationRetired": true,
        "ownedWindowGone": true,
        "screenshot": screenshot.lastPathComponent
    ], out.appendingPathComponent("arm64-runtime.json"))
}
do { try smoke() }
catch {
    FileHandle.standardError.write(Data("ARM64 smoke failure: \(error)\n".utf8))
    exit(1)
}
