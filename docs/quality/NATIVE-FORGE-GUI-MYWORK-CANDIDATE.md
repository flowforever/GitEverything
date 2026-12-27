# Gated native My Work Forge GUI journey (candidate, not admission)

Base: exact seventh #351 public head 5dafe2545af6eba2d932e108ca2841e3264b9fd4;
the genuine Forge protocol pilot has already passed six actual CLI steps on
hosted Linux. This follow-on is a separate, not-yet-executed GUI candidate.
The separate hosted pilot is scoped to draft PR #351 only; it does not alter product or the existing native matrix.

## Scope and architecture

Highest-value narrow read-only journey: My Work > real vertical-layout
"My MRs" authored scope; native search for `Synthetic change 257`; verify four
exact distinct URL rows (same IID/title across two providers and two
repositories). Real provider select GitHub and GitLab exposes exactly two
matching rows each, return All restores four. Search for synthetic 258 (assigned
only, not authored) must not show a row, then restore original positive results.
No MR open, clone, comments, approval, Watch, push or real remote actions.

Product `src-tauri/src/github/runner.rs::gh_bin`,
`forge/glab.rs::glab_bin`, `agent.rs::resolve_named` resolve actual binaries
from process PATH first (then known locations). `github/auth.rs::gh_work_hosts`
recognizes GH_HOST + nonempty GH_ENTERPRISE_TOKEN; GitLab account discovery
uses GITLAB_HOST + GITLAB_TOKEN and fresh synthetic GLAB_CONFIG_DIR. The
tested private TLS preflight uses exactly these provider credentials and
pin files, never user credentials. Prefix the dedicated root-owned
`/opt/ge-e2e-forge-bin` at app/driver launch. No product code or command
substitution. Real GitEverything native WebView, W3C driver, actual X11
keyboard input, real server-side CLI request flow.

The optional `forge-gui` scenario uses the **same** exact proven private
network/mount namespace, loopback-only routes, read-only hosts, private
namespaced port threshold, dropped caps, fresh configs and ephemeral CA as
the separate existing `forge` preflight. It intentionally requires the actual
test-built Tauri executable, unlike the CLI-only preflight. The real preflight
must pass inside that same namespace before launch. Actual source baseline
identity and downloaded official CLI pins persist in raw reports.

The synthetic server records only authenticated fixture routes. During the
GUI portion, it also observes candidate process metadata while the real CLI
awaits its reply: only matching private net/mount namespace, same UID, exact
pinned executable path and parent executable matching exact synthetic
GitEverything binary. No command lines or environment values read. Require
actual attributed user+queue requests for both providers after preflight.
If process metadata is inaccessible on the hosted runner, no credit: fail
closed rather than weaken process proof or substitute mock HTTP. The server
supports only reviewed read-only query routes (GraphQL search/status uses
POST as a read). The local synthetic repo HEAD/index/status/files/remotes
must remain unchanged. Report includes actual binary SHA-256.

## Scoped isolated hosted pilot (actual result pending)

Use a dedicated disposable amd64 GitHub-hosted Linux job. Install existing
native dependencies + pinned Tauri driver, pnpm, Rust, Node as the core
Linux native job. Download the **same verified** gh/glab DEBs to the existing
`RUNNER_TEMP/ge-forge-cli-archives` paths, following
`NATIVE-FORGE-PROTOCOL-PREFLIGHT.md`; provision exact pinned binaries.
Set `GE_NATIVE_SCENARIO=forge-gui`, an independent
`GE_E2E_OUTPUT_DIR=$RUNNER_TEMP/ge-native-forge-gui-evidence`, invoke:

```sh
python3 -B scripts/e2e-native-network-namespace.test.py
python3 -B scripts/e2e-native-forge-provision.test.py
node --test scripts/e2e-native-forge-{fixture,tls,preflight,gui}.test.mjs
python3 -B scripts/e2e-native-forge-provision.py
bash scripts/e2e-native-linux.sh
```

The shared native launcher builds exactly the test-only Tauri binary and
routes only the explicit `forge-gui` scenario to
`e2e-native-forge-gui-display.sh`; core and existing other supplemental
scenarios remain unchanged. The CLI-only pilot still has no app executable.
The GUI process environment passes only synthetic tokens from successfully
verified preflight, the ephemeral CA, exact private fixture paths and the
private display/DBus session. The GUI candidate does not call direct Tauri
IPC or change renderer storage/event state.

Required actual artifact members: `forge-gui-evidence.json` (explicit
candidate layer, six preflight checks, visible rows and positive/negative
filter journey, actual source, app/tool identity and per-request CLI parent
trace), `network-isolation.json` (final passed, exact private namespaces
and zero caps), `forge-host-isolation-summary.json` (outer host unchanged),
plus three real PNG screenshots and driver/window-manager logs.
Existing CLI-only actual proof does not constitute GUI execution. Any job
failure, absent request attribution, wrong row/count/author/URL, inaccessible
UI or nonmatching platform source blocks evidence. No physical, packaged,
native Case or full baseline admission is made.

Local checks are synthetic guard/protocol tests only:
15 Node tests (including fixture response/identity/trace guards and TLS),
10 namespace guard tests, 3 provisioning guard tests (actual DEB re-read
optional separately). This environment lacks actual hosted native Linux
driver/privileged namespace; no GUI run or local real CLI network claim.
