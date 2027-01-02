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
A invokes begin IPC without awaiting the Promise, locally loops for 5000ms
and invokes end IPC within that same synchronous JS task. Every report
carries a renderer-local epoch/phase, monotonic elapsed ms and incrementing
sequence; these are synthetic fixture-only, not a production clock or trust
mechanism. Its selected owner is probed on actual registry clock. A pulse
received before native minimum 4900ms, or whose same-epoch renderer phase,
elapsed or sequence does not prove execution after the full loop, rejects.
A demonstrably post-loop pulse received before end IPC may be buffered as
evidence; end IPC is still required and must establish lower JS sequence
and elapsed time than all such pulses. A native receive-order inversion
does not excuse an early response or substitute for actual end timing.
Only rounds and native menu/focus evidence before the conservative 4900ms
native cutoff earn fault-period qualification. After three misses, actual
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

### Second hosted round and isolated correction
Exact predecessor 7cd840695083c3fe0621d9faa07b2afa93d820c7, workflow
53256714794, Windows job 164926186787 and Linux job 164926187115:
Tauri compilation and existing 16 registry tests passed, then both GUI
runs failed "fault view responded before loop ended" before native key.
No begin/old pulse timing or JS phase was logged, so neither proves
cross-view freeze nor success. The old fixture awaited begin promise and
allowed queued probes to execute before busy loop started; alternatively,
native IPC receipt order could invert after end. New exact same-task JS
and separate strict Rust fault-evidence checks resolve these ambiguities.
The 350ms native/peer deadlines, 12 rounds, 3 selected peer heartbeat
receipts, actual OS event, real window focus/destruction, journal,
ownership and generation gates remain. The correction additionally counts
only rounds before the 4900ms conservative boundary.
Local: unchanged registry 16/16; four pure fault-evidence tests; one actual
5s JS event-loop test with mocked transport and delayed begin promise.
Exact predecessor fails that test (yields before loop). Native GUI itself
still requires genuine hosted execution; no replacement run was made here.

### macOS second-round input blocker and isolated fixture bundle
The actual macOS arm64 job 164926187083 on the same predecessor compiled
Tauri and native Rust tests 16/16, reached AWAIT_NATIVE_KEY, but System
Events failed before input: exact spawned PID 3987 was absent as an
application process (-1719 Invalid index). This is an observed actual OS
input blocker; it is not a completed native isolation result.

The Mac-only harness now creates a fresh isolated APPL bundle in its own
temporary directory, with Info.plist matching the synthetic Tauri bundle
identifier, CFBundleExecutable, regular application flags, and actual
already-built native executable copied byte-for-byte (SHA256 checked).
Tauri explicitly requests Regular activation policy. The harness still
spawns that exact executable as its own child, preserving PID/exit/kill
authority; it does not install, sign, search for or launch another app.
Before the fault starts, osacompile compiles the exact native input script.
During the actual fault, the bounded native AppleScript verifies
NSRunningApplication for exact PID, bundle identifier, regular activation
policy and canonical executable URL, then verifies the same PID and unique
host window title in System Events, raises it, checks actual foreground
application/window and sends one OS Cmd+Option+J. A specific native-input
receipt is recorded separately alongside actual Rust MenuEvent, Focused,
peer/main-loop evidence. No direct queue/JS event, no permission changes,
no TCC bypass, no fallback target, no automatic retry of the key.
If the hosted runner has no Aqua registration or lacks the required
Accessibility/Automation grant, fail with exact error; the fixture does
not assume registration merely because an APPL-shaped directory exists.
Non-macOS native input logic and all clock/receipt/generation gates remain
unchanged. Local mac_bundle_test.py (two filesystem/plist/executability
tests) passes; no claim of local AppleScript compile or Mac GUI execution.

### Third actual hosted round and isolated fourth fixture correction
Exact predecessor 391e63a46b44f77119b43e5dee03be79741d8dea, run
53258614167, all jobs terminal:
- Linux 164932220149: actual Tauri compile, pure 20/20, real FAULT_BEGIN
  06:15:38.954Z, AWAIT_NATIVE_KEY 06:15:39.693Z, actual native
  MenuEvent 06:15:39.820Z, then global 45-second process watchdog
  06:15:41.966Z. The global timer expired about 3 seconds into the
  required 5-second fault because earlier startup had consumed it.
  This is a partial native control observation, not qualified isolation.
- macOS 164932220295: actual Tauri compile, pure 20/20, FAULT_BEGIN,
  AWAIT_NATIVE_KEY, NSRunningApplication exact PID registered, reached
  executable URL validation and failed path spelling (-2700). No actual
  key or native isolation outcome. The cause of the path mismatch is not
  yet known; /private/var-vs-/var is a hypothesis, not verified.
- Windows 164932219757: failed POSIX macOS bundle-mode test, 438 != 493
  and nonexecutable check not meaningful on Windows. Actual Windows GUI
  did not run in this round.

Fourth held correction separates the process startup cap (120s) and
total process cap (180s; external child watchdog 185s) from the actual
native 7s fault deadline. The latter is enforced by an independent timer
against the real native begin Instant, including any blocked native eval,
control or event-loop call; startup budget cannot extend it. Required
4.9–7s native interval, 350ms peer/main-loop deadlines, 12 qualifying
rounds, three selected peer heartbeat receipts, actual native menu/focus
and journal/ownership/destruction/recovery gates remain. Added explicit
startup/baseline/round/recovery phase markers. FAULT_QUALIFIED is labeled
partial (recovery not yet verified) and the runner still requires the
existing final PASS with successful process exit.

On macOS, compare actual NSRunningApplication executable URL and expected
NSURL canonical path with the same pre-launch fixture file identity
(device+inode from POSIX stat), not path-string spelling alone. Both
canonical paths must resolve to the exact expected stat identity;
a different path/file with equal bytes or basename remains denied.
Log actual, expected and supplied paths and exact identity before key.
Exact PID, regular policy, bundle, unique host window, actual focus and
actual OS input remain required; no fallback or permission bypass.

The POSIX filesystem regression executes Linux/macOS only; unchanged
actual JavaScript same-task regression executes all three, and actual
Windows native GUI remains mandatory. Local pure Rust 20/20, JS1/1, POSIX
filesystem 3/3 (two original tests unchanged plus symlink same-file versus
distinct equal-content copy identity). Rust AST and Python/YAML/manifest
checks pass. No new native execution conducted locally.

### Fourth actual run: macOS/Linux pass, Windows native key unresolved
Exact source 9aea67d12413dba8141a484e8e667eed93688b6e,
run 53259586971, actual Windows job 164935292165:
FAULT_BEGIN at 06:25:04.735Z, AWAIT_NATIVE_KEY 06:25:05.498Z,
70 qualifying rounds by native 4451ms; actual end at native 5000ms,
renderer 5000ms, three old post-end pulses received. Native menu control
was never observed; external SendKeys returned and driver seen_key=True,
but the actor correctly failed. A returned SendKeys call is not a native
menu event. Exact reason for missing Ctrl+Alt+J delivery is unverified;
WebView2/native accelerator routing is a plausible explanation, not a
confirmed engine defect. No Windows hard-isolation pass.

The same exact source already passed genuine Linux job 164935291734
(fault4999ms, 79 rounds, peer/shell max35ms, native main max0ms, 33 selected
peer receipts) and macOS arm64 job 164935292004 (fault4991ms, 33 rounds,
peer/shell max309ms, native main max165ms, nine selected peer receipts).
Both actual native menu/focus, old and replacement native Destroyed,
generation1->2, stale-owner denial, journal and staged-resource
preservation, and close verified. These remain evidence for separate
native windows in the same app, NOT same-window embedding, signed product
or per-WebView process mapping. Do not retroactively claim changed source
already ran.

### Windows-only actual app-owned keyboard menu route, held fifth fixture
On Windows only, ask the actual host native window to focus before fault.
This is not a menu action or document selection. During the actual fault
and only after the existing suspect/refusal gate, external Python uses
documented Win32 APIs to enumerate unique visible exact host HWND/PID/title,
ordinary foreground activation, verify real foreground, inspect GetMenu
and exact sole Fixture submenu and sole enabled Select next fixture document
action. Actual SendInput Alt enters native menu mode; GetGUIThreadInfo
must prove exact native menu owner and active host HWND, and root is
highlighted. Actual Down opens the popup, optionally another Down selects
its sole item if not already highlighted. Recheck exact menu owner, popup,
highlight, root/item text, enabled state, native command ID and foreground,
then send one actual Enter. Missing native menu state, wrong HWND/PID,
unavailable focus, modifier held or unexpected popup rejects. No direct
WM_COMMAND/PostMessage, direct callback, simulated Tauri menu event,
renderer JS input or permission bypass. The actual actor still requires
genuine native MenuEvent during the strict 4.9s qualifying window.
This qualifies actual Windows native menu KEYBOARD control via
Alt/Down/Enter if hosted pass; it deliberately DOES NOT qualify
Ctrl+Alt+J accelerator delivery on Windows. Linux/macOS retain actual
original accelerator path unchanged. Receipt is saved separately; no
receipt substitutes for actor's final proof. Same actual 350ms peer/main
deadline, 12 rounds, three selected peer probes, 4.9–7s fault, focus,
destruction, generation, journal/ownership and close gates unchanged.

Win32 primary references:
- https://learn.microsoft.com/en-us/windows/desktop/api/winuser/nf-winuser-getmenu
- https://learn.microsoft.com/en-us/windows/desktop/api/winuser/nf-winuser-getguithreadinfo
- https://learn.microsoft.com/en-us/windows/desktop/api/winuser/nf-winuser-getmenustate
- https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput
- https://learn.microsoft.com/en-us/windows/win32/menurc/wm-menuselect

Local: five logic/ABI checks with fake Win32 interface (not native input
proof), unchanged Rust 20/20, JavaScript1/1, POSIX3/3, AST/Python/YAML
syntax/manifest. The Windows-only logic regression runs in hosted job
before unchanged actual native GUI. Native Windows execution only from
genuine hosted run; no local Windows API execution or signed product proof.

### Fifth actual Windows run and final bounded direct-popup diagnostic
Exact checkout 59c7d971cb36f58a59edba4ce4cd5db586c4b8a8, workflow
53263518022, Windows job164947651788: actual native host HWND0x301c6,
PID4092, exact root/action command1000 and menu text verified; actual Alt
root menu mode and owner verified 07:04:41.628Z during fault. The old
predicate rejected the subsequent Down at07:04:42.005Z ("Down did not
open exact native app popup"). It did not record actual post-Down
GUITHREADINFO flags, active HWND, popup HWND, HMENU or geometry, so the
reason remains unknown. Both Windows Ctrl+Alt+J accelerator and actual
native menu keyboard route remain unqualified at that exact source.

Microsoft documents GUITHREADINFO flags as one or more thread-state
values, not a proof of the identity of a dropdown or a guarantee that
both menu-mode bits must be set for every actual menu. In contrast,
GetMenuBarInfo(host, OBJID_MENU,1) identifies the root HMENU and submenu
window HWND; GetMenuBarInfo(that popup HWND,OBJID_CLIENT,1) identifies
the popup HMENU, item focus and geometry. GetMenuItemRect(NULL, exact
submenu HMENU,0) reports item geometry meaningful only for the displayed
popup. The final bounded diagnostic now requires all direct proofs:
host foreground/PID/title, exact root HMENU, visible submenu HWND
from root, same PID/thread, exact native menu owner, active host or
verified popup HWND, at least one documented menu-mode bit and not
system menu mode, exact popup HMENU, popup focus, nonempty overlapping
direct item geometry, exact unchanged enabled sole action and item
focus/highlight before Enter. Per-stage actual flags/owner/active/root/
popup identities/rectangle/state logged when changes occur. Alt root
gate remains identical. The same real Alt/Down[/Down]/Enter path and
each 0.2s polling bound remain; no new fallback or synthetic action,
no relaxation of 350ms/4.9–7s/12 rounds/three peer receipts, genuine
MenuEvent/focus/recovery/final PASS. This direct identity proof is
stronger than guessing popup state from a single flag; if it fails
again, do not keep blindly modifying keyboard menu predicates. Report
actual bounded native control limitation and qualify a dedicated native
control-plane architecture separately (Windows native host control outside
WebView2 scheduling, actual input and recovery, same-window/production
evidence). Windows accelerator remains unverified regardless of this route.

Primary official references:
- https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-guithreadinfo
- https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-menubarinfo
- https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getmenubarinfo
- https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getmenuitemrect

Local pure Win32 interface logic/ABI seven tests (two extra tests cover
flag variants with direct identity and reject wrong popup PID/HMENU/
visibility/focus/geometry), unchanged Rust20/20, POSIX3/3 and JavaScript1/1.
These are not actual Windows APIs or GUI evidence. No actual native
execution or change to product source here.
