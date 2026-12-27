// Read-only diagnostic of the current hosted probe process's existing grant.
// Never requests access, changes TCC, posts input, activates a window or
// reads any user's app, window contents, credentials, or accessibility data.
import CoreGraphics
import Foundation

let env = ProcessInfo.processInfo.environment
guard env["GITHUB_ACTIONS"] == "true",
      env["RUNNER_OS"] == "macOS",
      env["GE_MAC_INPUT_PREFLIGHT_ONLY"] == "1",
      let sha = env["GITHUB_SHA"],
      sha.range(of: "^[a-f0-9]{40}$", options: .regularExpression) != nil,
      let runID = env["GITHUB_RUN_ID"],
      runID.range(of: "^[0-9]+$", options: .regularExpression) != nil,
      let attempt = env["GITHUB_RUN_ATTEMPT"],
      attempt.range(of: "^[0-9]+$", options: .regularExpression) != nil
else { fatalError("Hosted macOS capability-only diagnostic required") }

let granted = CGPreflightPostEventAccess()
let report: [String: Any] = [
    "schemaVersion": 1,
    "scope": "Current probe process only; no future process grant, native GUI or physical-device evidence",
    "platform": "macos",
    "sourceSha": sha,
    "githubRunId": runID,
    "runAttempt": attempt,
    "capability": "CGPreflightPostEventAccess",
    "existingGrant": granted,
    "outcome": granted ? "existing-grant-observed" : "unavailable-no-grant",
    "accessRequested": false,
    "permissionsChanged": false,
    "nativeInputPosted": false,
    "appIdentityVerified": false,
    "caseAdmitted": false
]
let data = try JSONSerialization.data(withJSONObject: report, options: [.prettyPrinted, .sortedKeys])
FileHandle.standardOutput.write(data)
FileHandle.standardOutput.write(Data([0x0a]))
