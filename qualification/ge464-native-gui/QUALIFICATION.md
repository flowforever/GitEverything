# Held GE464 actual native GUI qualification (not product)
Baseline flowforever/GitEverything 48127ac559877495e8d6f6f09ddb170476224670.
Tauri 2.12.2, tauri-build 2.7.2, tauri-runtime-wry 2.12.1, Wry 0.57.0
from the baseline Cargo.lock. Standalone exact top-level engine pins,
fresh dependency resolution; save generated Cargo.lock as evidence. This
fixture does not claim byte-identical full transitive production dependency
graph. To reproduce completed runs, reuse their artifact Cargo.lock and
verify its digest; cargo build --locked. No product target, plugin, real
repository, provider, credentials, signing keys or network access from JS.
The only synthetic content is embedded index.html and fixture.js.

## Host contract and actual native path
Copied immutable host_registry.rs, its tests, and tauri_native_controls.rs
from reviewed manifest 1c2a54b7cefbae37c8978bd75d222ac90ec7fe8b38946a9e902968744cd3377d.
They are not changed. An independent native actor owns Registry and
FixtureSeats. Actual Tauri Command injects WebviewWindow label rather than
accepting source label in JS payload. JS cannot invoke control, journal,
resource ownership, destroy or replacement. Actual native app menu accelerator
is pressed through OS input by external runner (Linux xdotool, Windows foreground
PID/title checked SendKeys, macOS System Events foreground PID/host title checked).
App on_menu_event calls only real bounded control sender; no direct queue
injection by actor or renderer, no synthetic menu event. Registry selects B;
FixtureSeats requests actual native show, focus and hide. Actual Focused event
and is_focused verify selected native peer. A real run_on_main_thread callback
separately witnesses GUI event-loop responsiveness. Every round requires
both distinct real shell and B WebView IPC replies plus the main-loop callback
within 350ms. After native switch, actual B registry-owned heartbeat sequence
receipts also must succeed; no inferred connectivity from eval return.

The fixture creates three actual separate native WebviewWindow windows
in ONE Tauri app, same local origin, platform defaults and no forced unique
WebView data stores. These are intentionally not the production main window
with child views, and are NOT guaranteed independent renderer processes.
The external process tree observation only corroborates engine presence
and lineage, not one-to-one WebView renderer PID mapping; macOS WebKit
XPC children may be absent from simple parent PID chains. No process-specific
isolation claim merely because three HWNDs/NSWindows exist.
If OS input not permitted (particularly hosted macOS accessibility / Aqua
session / menu focus, or Windows interactive desktop), native web process
shared, main event loop blocked or peer stalls, the qualification FAILS.
No fallback echo/synthetic dispatch/JS fake timing; keep failure evidence.
The separate windows test is a necessary experiment, not final same-window
native product architecture or signed GUI admission.

A healthy shell, A and B IPC baseline must be observed before starting A.
A sends a real begin receipt, locally loops for 5000ms, then sends actual
end report. Its selected owner is probed on actual registry clock; old
renderer response before end is rejected. After three misses, actual
registry suspect state and recovery/close refusal prove fail-closed
while renderer still alive. At least 12 independent native/peer rounds,
three selected B heartbeat receipts and actual menu event and focus during
fault required. Fault wall bracket 4900–7000ms. No quiet success after
recovery; actor and external watchdog have bounded total runtime.

Native journal writes a fixture text write-ahead intent, syncs and renames
fresh file, returns exact DurableReceipt, then gives A actual apply IPC and
waits for applied receipt before fault. On Unix directory sync also called.
On Windows file sync and fresh rename only; no power-loss durability claim.
An embedded PNG is staged by native and ownership transferred with exact
receipt after write/sync/rename. Native host-owned bytes are retained after
replacement, close refuses until resource settled. This does NOT claim
actual AI/PTY/native mutation retention: existing 16 pure tests cover typed
authority but production migration remains necessary. No code editing,
provider requests or actual user data. No replay of pending operation.
After actual busy loop end, A responds to a new pulse and the synthetic
editor, which has no editable form or work, can be sealed. Only explicitly
enabled GE464_SYNTHETIC_DESTROY=yes permits fixture generation transition.
The old A native WindowEvent::Destroyed must arrive; successful destroy
request alone is not evidence. Then exact registry generation2 replacement
is built, actual new Ready and pulse, stale old lease denied, journal and
image bytes preserved. Separate close transition consumes an actual
replacement native Destroyed event; B remains usable. No destruction of
other windows; external timeout kills only its own child fixture PID.

## Run and hosted scope
Place this directory under qualification/ge464-native-gui. Install same
native prerequisites as normal Tauri on platform. With Rust 1.101.0:
python3 verify_manifest.py
cargo generate-lockfile
python3 verify_engine.py
cargo test --locked --bin ge464-native-gui-fixture
cargo build --locked --bin ge464-native-gui-fixture
On Linux X11: xvfb-run -a -s '-screen 0 1280x900x24' sh -c 'openbox & python3 run_fixture.py'
Windows or macOS requires real interactive desktop: python3 run_fixture.py.
evidence directory must be new; temp journal must be new. Logs and exact
generated lock are collected by workflow even on failure.
Workflow is deliberately named-branch-push only, contents read, no signing
secrets, not a normal product build and not historical E2E admission.
Copy workflow/ge464-native-gui-qualification.yml into .github/workflows
only on reviewed dedicated qualification branch with exact sources.
Check existing repository workflow triggers before any push: this fixture
workflow alone cannot prevent other preexisting generic push triggers.
No branch/push/dispatch authorized or performed here.

## Platform qualification after initial fixture
- macOS: if shared default WKWebView scheduling fails, isolate content helper
  process per bounded active group, preserve native control plane. Avoid
  assuming deprecated WKProcessPool implies distinct web-content processes.
  Add actual helper PID and native WK termination event mapping and real
  same-window embedding qualification only if feasible. Native menus and
  keyboard accessibility separately verified on real Apple Silicon signed
  package after implementation; not this unsigned fixture.
- Windows: if default shared WebView2 scheduling fails, separate user data
  folders/environment per independent group, record bound browser/renderer
  process identity through WebView2 process APIs, actual native process
  failure event. Same-app separate windows vs same-window rendering separate.
- Linux: if same-origin WebKitGTK sharing fails, separate helper process;
  native WebKit process termination and exact surface binding. Existing
  X11-only hosted run is not Wayland or signed package proof.
- Before shipping: migrate real drafts to write-ahead host receipt; stage
  images, AI, PTY, native pending mutations must have proven ownership
  transfer or block recovery. Real menu/close/shell peer-only path must
  never emit control into hung JS. Then qualify native shell plus actual
  embedded document surfaces with 20 open contexts, fault/peer/shell
  interaction, reactivation and session preservation, actual signed
  production distribution. No old ledger admission from synthetic fixture.

## Current evidence
Local Rust 1.101 exact reviewed host 16/16 tests rerun. New fixture main.rs
Rust AST parsing only, not Tauri typecheck. JS syntax and Python scripts AST
syntax checked. Linux environment lacks Cargo and native development
headers/display; no new dependency download, native GUI compile or run.
Hosted test is expected to reveal real platform capability/blockers, not
guaranteed green. Do not describe as verified native isolation.
