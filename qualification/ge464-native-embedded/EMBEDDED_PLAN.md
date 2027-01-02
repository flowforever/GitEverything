# #464: Same-native-window isolation qualification and safe migration
HELD synthetic only. No production default change, no normal package build.
Current production source audited at exact master
421d00749a356e03fba24198b20ab3b5fd4b3822 (#465 merged). Existing held
successful native experiment exact120b214547151867fa7b07371d6de63de836fe16,
workflow53264724230, all3 actual PASS, distinct native windows in one
Tauri application; artifact hashes/evidence in separate durable note.
This candidate is the next narrower experiment: actual same-native-parent
embedded children, responsiveness, native selection and real focused peer
input during synthetic fault. It deliberately does NOT qualify native child
destruction, renderer process mapping, recovery, signed product or hard
arbitrary-JS isolation.

## Exact production findings
- src/App.tsx blob 6bf0c88df86a3046ccf65299a05433b29faa2009 lines532–659:
  shell, titlebars and WorkDocumentBar plus ReviewDocumentPanels and
  RepositoryView are one React tree and one renderer. App-level portals
  deliver repo/MR toolbar/chat to shell. Settings/help remain same tree.
- src/features/review-windows/ReviewDocumentPanels.tsx
  8a6c6e80050d27117f781464481234932264eeb4 lines27–100: #465 memo panel,
  hidden Activity and exact [id,repoPath] retainedAttachmentHost.
  Good for render fanout and owner sweep; does not separate JS scheduling.
- WorkDocumentBar.tsx b10455eabacba0913451308be21e6c78874a4658 retains exact
  draft/attachment close guard, navigation and all layout behaviors.
- src/main.tsx bfb5d149fdb9137b9eb20cc76b9044364145cb19 lines44–48,93–120:
  getCurrentWindow().label selects App/detached routes, one QueryClient
  per complete React startup. A child in main shares WINDOW label; blindly
  loading current index boots full App, global links, analytics,
  listeners and duplicated work. Need explicit shell/content boot role
  from verified child identity, not URL-derived authority.
- src-tauri/Cargo.toml 1087a247ae12d523b0a0c60b12c0e0b728b78050 lines21–44:
  existing native-companion-fixture separate binary precedent; shipped
  Tauri features tray-icon, no unstable. tauri.conf.json
  9b674eb6f396bbba9ad5193ef4ce1b26a79cba15 has single window; actual
  product release overlays remain independent. No normal config change.
- src-tauri/src/lib.rs 34ba84aa2fd9dea0a6cb9d2ffc353357a2c4cda1 lines150–176,
  253–266: managed HostContexts attach_main_window on actual main
  WebviewWindow. Main WindowEvent::Destroyed clears SourcePreviews
  and retires broker. Main is authority and must survive document fault.
  Normal invoke_handler registers numerous native commands.
- app_menu.rs 2f2af2503a458107442fede3e4211643f85a0036 lines219–237 emits into
  renderer; existing setup macOS only. tray.rs
  0a24e42acc680145bfe9af0d1628020d1ce7b3d1 lines236,248 forwards detached
  close to JS. Need native-direct recovery/selection commands outside
  renderer. Preserve ordinary app menu actions and draft/modal guards.
- review_windows.rs d991585a53f07d5b302e58dd9d92464c6ebd4f93 and
  repo_windows.rs d99870835b99c56779f5378a47b0d9c8fe20c26b build detached
  windows on same app/index.html, unique WINDOW labels and ready/return
  IPC; no explicit process isolation or same-window layout.
- review bridge.ts 6df6ad419b6a731efc4dc05956710decf0e33c20 lines58–82
  captureReview refuses active/cancelling/queued AI Chat and staged image
  owners because Channel belongs to original renderer. Failed JS cannot
  capture its own snapshot. Existing guard remains fail-closed.
- Terminal.tsx d586be9fda0bedbbf45f31d85166e4530245271c lines127–131 calls
  ptyClose on unmount; pty.rs 116a93000d36d93a450be4a1a170012a7b6a8921
  actually tears down task/process with generation controls. Before UI
  replacement, move subscription attach/detach outside process ownership.
  Explicit Stop remains user action; no cancel/restart on remount.

## Mandatory security seam before any production child added to main
Existing default capability src-tauri/capabilities/default.json
8fbb437e8b54fd2430422d675e8305430cff5990 matches windows:["main"] and
grants core/window, opener, store, dialog, updater, process, broad HTTP
including arbitrary http/https. Tauri capability semantics: if a window
matches, ALL its webviews get that capability regardless of webview labels;
multiple capabilities union permissions. Adding child views to current
main would inherit broad authority even with narrow new child ACL.
Existing review/repo capabilities 1e0e56d0… and 3deb9b99… match detached
WINDOW labels, cannot safely repurpose them for embedded children.
Also Tauri app commands registered in invoke_handler are available by
default to all app windows/webviews unless explicit app command permissions
are established. Per-webview plugin ACL alone is insufficient.

Before product activation:
1. Move main capabilities to exact shell WEBVIEW label; remove parent-main
   broad window match. Define least-privileged content webview roles with
   exact native labels; no wildcard where roles differ; no direct
   updater/process/shell/personal stores/provider credential access.
2. Explicit app-command allowlist/deny-default; native command gateway
   injects actual Webview identity, checks host-owned lease/document/
   generation/native incarnation/revision/path policy. Parent Window label
   not authority; payload-supplied label/nonce not source proof. Native user
   confirmation for writes/recovery remains separate, existing extension/
   checkout/provider authorization unchanged.
3. Native HostContexts continue owning true main authority; migrate
   specifically scoped shell principal only after existing host-attached
   native commands adapted. Never grant content a main or detached
   capability merely because it occupies same window.
4. Local trusted frontend entry only; block external navigation/popups in
   content, no new remote/global API exposure. Production current CSP is
   null in base config; review effective release config and supply separate
   constrained content CSP/permissions. Synthetic new fixture embeds only
   bounded local test HTML/CSS/JS.
5. Test denied custom/plugin commands from wrong child, stale generation,
   same window different child, provider/repo/revision mismatch, detached
   owner and shell. Verify no new broad capability inherited by wildcard,
   no automatic provider write, session/task execution or extension
   permission. Release-blocking security gate.

## Architecture and UI parity
Actual native parent stays stable. Host actor (Rust) owns exact document
identity/order/focus/history, native fallback recovery menu/tray,
bounds, renderer leases and journal. Protected shell view displays
tab/sidebar/titlebar snapshots, not source of truth; it cannot block native
fallback if its own renderer hangs. Content views render MR/Repo only,
separate navigation state, scoped immutable data; no full App duplication,
no hidden action-only RepositoryView with global authority.
One selected child or bounded warm pool, not 20 full engines by default.
Create on demand; park/evict only after native acknowledged journal and
task/attachment ownership safe. Preserve open tabs/history/drafts; switch
while content suspect. No auto reload legacy unknown edits.

Cross-document portals cannot target shell DOM. Replace toolbar/chat
portal with typed shell action descriptors and exact guarded commands,
selection/version ownership, availability and keyboard/accessibility focus.
Keep three layouts (horizontal/expanded/compact), themes/zoom/titlebar
centerlines, 8px gutters/46px compact rail, all modal/focus guards, no
additional detached windows by default. Native child position/size
coordinated from verified shell layout snapshots with logical/physical
scale conversion and native layout epoch; CSS clipping/z-index cannot
cross native surfaces. Modal spanning parent needs native hide/disable
child or native overlay and verified focus trap. Test search popovers,
context menu, drag bounds, sidebar resize, wallpaper opacity, tooltips,
zoom, IME/accessibility, high DPI and native drag.
Native fallback controls always available; selected child real user
action proof cannot rely on JS focus alone.

## Process and lifetime boundaries (separate from selected-peer proof)
Tauri 2.12.2 Window::add_child requires desktop unstable feature; child
Webview::set_focus/position/size/close available, fixed bounds unless
auto resize enabled. Create on worker after setup to avoid synchronous
Windows WebView2 event-handler deadlock. Webview command args inject
actual child label, unlike parent Window. Public Tauri generic WebviewEvent
in exact runtime family exposes drag/drop, not native child Destroyed,
focus or process termination proof. Do not fabricate native destruction
from close() return, app.get_webview missing, parent Destroyed or timeout.
Actual engine termination and native child-view destruction are distinct:
if process-lost already observed, only managed acknowledged editor and
safe resources recovered; if view removed but process continues, prove
exact child disconnected/fenced without killing group.

- Windows: WebView2 shares browser+renderer process groups per UDF;
  a renderer can serve multiple views using same UDF. First held child
  fixture uses default/shared origin as observation, not guarantee.
  Dedicated private UDF/environment per protected shell and bounded
  content group for stronger isolation, public BrowserProcessId,
  Environment.GetProcessInfos / ProcessExtendedInfos where supported,
  ProcessFailed and BrowserProcessExited receipts. Map actual view to
  environment/group and associated frames; shared browser ID not unique
  renderer PID. Native HWND/topology proves geometry not process mapping.
  No terminating entire shared environment or deleting live owner UDF.
- macOS: WKWebView content process is separate from app, but newer WebKit
  explicitly deprecates multiple WKProcessPools to force separation.
  Separate WKWebsiteDataStore isolates browsing data, not unique renderer PID.
  Wry/Tauri data-store ID not strict process isolation. Public
  WKNavigationDelegate webViewWebContentProcessDidTerminate reports exact
  view's content loss; preserve original navigation delegate/ownership and
  fail closed if unsupported callbacks. No private WebKit PID APIs, no
  different WKWebViews=unique process claim. Shared failure disqualifies
  hard isolation. Signed helper owning separate native content window as
  last resort or separately engineered cross-process compositor/renderer
  with actual IME/input/accessibility; no silent tab-to-window UX change.
- Linux: WebKitGTK related-view may share process/network; historically
  multiple secondary processes mostly per-view but allows sharing,
  process-model API deprecated. WebContext/store labels not PID proof.
  WebKitGTK web-process-terminated exact view + native widget destroy
  receipts; page-id not renderer PID. Test X11 child and Wayland separately
  (Wry X11 child vs GTK Fixed/container). No broad process-name kill.
  If same-window groups cannot be proven, isolate helper processes and
  disclose any embedding/Wayland UX limitation.

## Native durable operation ownership before destructive recovery
Host write-ahead journal for MR comment/description/thread/chat input,
draft slots and selected scroll/file/commit; native exact revision/version
receipt precedes visible committed edit, no implicit recovery of unsent
legacy input. Attachments host/generation-owned, not sweep on remount;
pending stage/attachment holds block unsafe close/replace.
Move PTY to host session; recovered view attaches to output ring and exact
session, subscriptions detach without ptyClose; explicit Stop only.
AI Chat host controller owns running session, stream, queued sends and
abort; attach exact stream/turn with bounded receipt/replay of output,
never resend on timeout or recreate active native task.
Git/provider/native mutation stable operation ID, intent and authoritative
completion receipt independent of renderer; pending op not copied/retried.
Explicit native recovery approval and typed exact engine-loss/destroy receipt
with generation fence. If no proof, park old owner, allow switch, read-only
last acknowledged preview/wait, disclose uncertainty; preserve user edits
and current close policy.

## Held minimal embedded qualification now
Standalone folder, distinct synthetic identifier and workflow branch,
only Tauri unstable feature in this fixture. Actual one Window and three
child views via add_child; shell top and A/B side-by-side fixed nonoverlap
960×640 logical, check parent count, three child labels, exact parent
identity, positions/sizes against actual native scale. Default same
origin/storage (baseline observation, NOT per-process guarantee).
Native menu actual key reused from sixth successful fixture; Windows actual
menu Alt/Down/Enter only, CtrlAltJ unverified. Actual selected B native
Webview.set_focus on same parent, second external actual OS key z after
armed receipt, only B with actual trusted keydown/document.hasFocus can
report exact native label and one-shot token. No synthesized JS key or
direct native callback. Host/shell+peer IPC and native main loop throughout
actual A synchronous 5-second fault, same 350ms per-round, >=12 qualifying
rounds, >=3 selected peer heartbeat receipts, native menu and trusted
focused B input before 4900ms, real begin/end 4.9–7s, watchdogs unchanged.
Synthetic journal/staged PNG ownership preserved, suspect destruction/close
refused; NO child close/recreate/destructive recovery. Different final
marker PASS native_gui_same_window_embedded_probe with
child_destroy_not_qualified=true. Driver demands both actual keys and
successful process exit. Do not count as previous full recovery PASS.
A/B both visible nonoverlap; actual selected full-area hide/show/reparent,
overlapping overlays and three real layouts are next qualification.
Process snapshots only observation, no engine-to-view PID mapping here.
All changed source exclusively standalone fixture, never production import.

## Subsequent gates
A. Compile/run exact minimal probe all three OS; real same-window focus
   and key, no blind route retries. If default group sharing fails,
   compare explicit Win UDF / Mac data store+public termination / Linux
   context variants with process/group identity receipts & platform
   adapter. If strict isolation cannot be proven, retain native safe
   fallback and propose helper/engine alternatives for product decision.
B. Actual same-window child loss/close/replacement adapters, exact
   view/engine process grouping, stale generation and independent peer/shell
   through crash (not just busy loop), safe checkpoint, 20 open documents
   and bounded active pool; close/reopen, rapid switching, hidden/minimized,
   resize/DPI, keyboard/modal/IME/accessibility and three layouts.
C. Production authority/draft/task migration and security gates before
   enabling any product child. Opt-in only after actual qualification;
   existing #465 safe performance fix remains default.
D. Native signed package formal E2E reuse already produced signed package,
   no repeated builds for E2E. Fault injection standalone non-admitting
   fixture only; no historical E2E admission nor signed product claim.

Primary documentation:
https://docs.rs/tauri/2.12.2/tauri/window/struct.Window.html
https://docs.rs/tauri/2.12.2/tauri/webview/struct.WebviewBuilder.html
https://docs.rs/tauri/latest/tauri/webview/struct.Webview.html
https://docs.rs/tauri/latest/tauri/enum.WebviewEvent.html
https://v2.tauri.app/reference/acl/capability/
https://v2.tauri.app/security/capabilities/
https://learn.microsoft.com/microsoft-edge/webview2/concepts/process-model
https://learn.microsoft.com/microsoft-edge/webview2/concepts/process-related-events
https://developer.apple.com/documentation/webkit/wkprocesspool
https://developer.apple.com/documentation/webkit/wknavigationdelegate/webviewwebcontentprocessdidterminate(_:)
https://webkitgtk.org/reference/webkit2gtk/stable/class.WebView.html
https://webkitgtk.org/reference/webkit2gtk/stable/signal.WebView.web-process-terminated.html
https://docs.rs/wry/0.57.0/wry/struct.WebContext.html

Local no Cargo/WebKitGTK development headers/display; actual native child
compile/run not performed. AST syntax and local pure Rust20/20, JS2/2,
Win32 logic7/7, POSIX3/3 from candidate. No branch/push/CI triggered.
Native child API, positioning, focus/permission and shared renderer
constraints remain actual hosted qualification.

## First actual embedded run and bounded startup correction
Exact b4bcc8fba1e0e440da9f949899463955e5d26891, run53266576507:
Linux164957314647 native children created then actual shell dimension205
vs requested150 before fault. Windows164957314577 native children created
then actual parent client geometry insufficient before fault (old code
assumed requested logical960×640 after native chrome/menu). Actual cause
of Linux205 is not proven; GTK natural allocation or client/menu geometry
plausible. macOS164957314418 actual three native child geometries exact,
native fault begin and await key; exact NSRunningApplication bundle/path/
identity observed but System Events process PID absent/ambiguous during
fault, no genuine key. All three terminal failures; no embedded isolation
pass/fail conclusion about shared scheduling.

Correction: use measured stable actual native parent inner client dimensions
and DPI scale, deterministic exact integer physical rectangles: shell top
40% (avoid natural minimum), remaining content divided in two at floor
half width, final pane gets odd pixel. Request physical position/size.
After actual Ready perform one explicit parent-derived native layout
transaction, wait bounded for exact native allocations, reject client
resize, invalid dimensions, any position/size mismatch; log actual parent
and all expected/actual rectangles. Pure test exact odd pixels, DPI
example and invalid sizes; exact tiling/nonoverlap, no tolerance increase.
Compact fixture HTML CSS removes unnecessary natural content minimum.
At pre-fault and after fault verify exact same native client/geometry.

Mac-only preflight before the fault clock: exact copied executable/PID/
bundle/stat/regular NSRunningApplication identity, public activation
request, bounded System Events exact process/unique host title and actual
foreground verification. No key in preflight. Driver sends a synthetic
readiness receipt into its fresh fixture journal, actor matches exact PID
and awaits only bounded time; never counts as actual MenuEvent or trusted
key. Actual fault native accelerator and subsequent B key still genuine
same previous checks/timing; no TCC bypass, no alternate target or fake
input. Failure of Aqua/Accessibility or native registration is explicit
startup blocker. Same native 4.9–7s/350ms/12 rounds/3 peer heartbeat/trusted
B key, ownership refusal and final marker unchanged.

Local extra geometry pure3/3, existing Rust20/20, JS2/2, Win logic7/7,
POSIX3/3, AST/Python/hash. No actual new native run here.

## Second actual embedded run: exact GTK backend diagnosis and held native adapter
Exact source36e2c2abef5393793177621fcd1811ca32a02af3, run53268007862,
all terminal. Independently verified artifact ZIP SHA256/CRC + exact source:
- macOS arm64 job164961831255 artifact18453431857 SHA256
  dc3e849b9480f2ef845ddabcfe494604ad345a40e9631f3f8f64cc7dcc4e0e24,
  actual one native parent960×640 and exact four native tilings, PID3633
  verified preflight and actual menu + real trusted peer z. Fault4998ms,
  35 rounds, peer171ms main163ms,19 selected peer receipts, actual PASS.
- Windows job164961831217 artifact18453327837 SHA256
  1e007a3d8a207d653eecbbdac9cea4ba765f9e227bc0323038f099e7acb3d911,
  actual one native parent960×620 and exact four native tilings, PID9044
  HWND0x400b8, native menu Alt/Down/Enter + actual trusted peer z.
  Fault5000ms,76 rounds,peer16ms main9ms,32 selected peer, actual PASS.
  Accelerator CtrlAltJ remains unverified. Both passes explicitly
  child_destroy_not_qualified, recovery_blocked, synthetic journal/resource
  retained. No native child destruction or unique process mapping.
- Linux job164961830944 artifact18453796215 SHA256
  06a8d0754b7a370597c9a07e80ad6f3735ac3e89c144bb76ac5b9f488aadae1e,
  actual client960×640 scale1, all three Wry reported (0,0 960×205),
  despite physical layout request. No actual fault. Not a scheduling
  result. Same exact Cargo.lock SHA256
  1ccc70df9f45c2627800f3d2675e692b9cf733535daecbd2b1c109d3d6bcf1a0
  for all jobs. Exact 26 source/manifest remote blob readbacks match.

Exact upstream source diagnosis (not DPI or timeout guess):
- tauri-apps/tauri tag tauri-v2.12.2,
  crates/tauri-runtime-wry/Cargo.toml blob48e05138e59009b0a84b9f57a5aee02e0d355ef3
  proves runtime2.12.1 and Wry0.57.0. Runtime lib.rs
  f69fff8060d8647ffa77b1a47319896b1734a35d lines5171–5174 creates Linux
  WindowChild with default_vbox() / build_gtk(vbox); Windows/Mac lines5176–5182
  use build_as_child. SetSize/SetPosition lines3741–3781 forward to Wry
  set_bounds, getters3847–3863 use Wry bounds.
- tauri-apps/wry tag wry-v0.57.0 src/webkitgtk/mod.rs blob
  1bf2a6f5c75ac39e986f1ecceb4426d5e11ea243 lines689–715 GtkBox branch
  pack_start(webview,true,true,0), no requested absolute bounds; only
  GtkFixed branch sets size_request and put and is_in_fixed_parent true.
  bounds() lines934–960 non-X11 branch reports allocated size but leaves
  position default0, set_bounds lines963–985 only applies native size/
  allocation when X11 child or is_in_fixed_parent, returns Ok otherwise.
  This explains three vertically allocated 205px children (615px total,
  leaving native menu band in 640px parent) and default x/y zero, not
  proof actual three overlapping. Generic Tauri Linux unstable child
  absolute positioning unavailable in this exact runtime path. No further
  Tauri set_position/set_size retries or relaxed epsilon.
- Tauri src/window/mod.rs blob56715440f38916081226e81fcad79f1b230f694e
  lines1780–1805 documents gtk_window/default_vbox main-thread access;
  webview/mod.rs blob980cab6afa53d99fd058d8cb268a9271a9fe1cac lines159–179,
  1797–1866 documents actual PlatformWebview::inner WebKitGTK and
  with_webview on main thread. These supported toolkit escape hatches
  enable a held native Linux adapter, not generic Tauri positioning.
  https://github.com/tauri-apps/tauri/blob/tauri-v2.12.2/crates/tauri-runtime-wry/src/lib.rs
  https://github.com/tauri-apps/wry/blob/wry-v0.57.0/src/webkitgtk/mod.rs
  https://github.com/tauri-apps/tauri/blob/tauri-v2.12.2/crates/tauri/src/window/mod.rs
  https://github.com/tauri-apps/tauri/blob/tauri-v2.12.2/crates/tauri/src/webview/mod.rs
  GTK native documented APIs https://docs.gtk.org/gtk3/class.Fixed.html
  https://docs.gtk.org/gtk3/method.Fixed.put.html
  https://docs.gtk.org/gtk3/method.Fixed.move.html
  https://docs.gtk.org/gtk3/method.Widget.translate_coordinates.html

Held Linux-only GtkFixed adapter: exact already-locked gtk0.18.2 and
webkit2gtk2.0.2 direct Linux dependencies. After Ready, actual native
with_webview captures exactly three owned child widgets on GUI thread.
Verify they all belong to exact native default GtkBox, actual native
ApplicationWindow contains it, exactly one remaining actual GtkMenuBar
preserved. Move only those three existing widgets to one native GtkFixed,
pack Fixed after preserved menu. No child view recreated/destroyed.
Native GTK controls size/position only: fixed.put/move_, child
set_size_request; don't rely on Wry is_in_fixed_parent flag (set only
at construction), Wry bounds or Tauri set_position/set_size return.
Main-thread bounded closures, no GTK object crosses worker. One actual
stable content-area layout from native Fixed allocation below separately
verified actual menu, exact logical integer tiling converted to physical
scale, one deterministic native toolkit allocation pass, then actual
widget allocated_width/height and translate_coordinates relative Fixed
AND actual GTK parent window; exact mapped widgets and same owner,
full client tiled by actual native menu plus content. Reject mismatch,
parent/client/menu changes, other unexpected widget, any overlap or
incomplete mapping. Existing real native menu+trusted actual peer key,
fault strict timing and host journal/resource gates unchanged. Mac/Win
code path unchanged. No GTK API typecheck/native run locally, pure geometry
4/4 and unchanged Rust20/20 JS2/2 Win logic7/7 POSIX3/3; AST/TOML/hash.
If actual toolkit adapter cannot preserve geometry/menu/IPC/focus safely,
report Linux embedded adapter unsupported and retain separate native-window
Linux qualification; do not blindly resize. Production GTK layout/lifetime
and Wayland still separate; direct reparent not a native child destroy or
process mapping proof.

## Held quiescent native child replacement (Linux and Windows only)

Third actual liveness run passed on all three platforms. This next candidate
preserves the original fault and exact native input qualification unchanged;
it adds a separate post-fault gate after a genuine quiescent synthetic
checkpoint (real textarea value, real scrollTop123, native durable state and
existing host-owned image). Refuses Close while host-owned image unsettled.
Native registry reserves replacement and fences old source before requesting
only A close. Linux observes actual exact GtkWidget destroy signal and native
detachment from existing GtkFixed, releases our held Widget clone, preserves
shell/peer/menu and puts new A2 native child into same fixed layout. Windows
captures WebView2 controller exact WRY_WEBVIEW native parent HWND and checks
same PID/thread/native parent/unique handle; verifies IsWindow(old)==false
before creating A2 and preserves host/shell/peer. No direct native destroy,
unrelated process kill, parent destroy, or claim that close return/map removal
is a lifecycle receipt. Bounded failure stops synthetic fixture, no retry.
Then native registry observes loss and finishes replacement generation2,
rejects old lease; actual A2 ready and exact code scroll/draft restore, genuine
second OS key to A2, real unchanged B IPC. Driver requires phase-specific
native receipt, restored input and final successful exit on Linux/Windows.
Old-source command fence rejects late A command invocation; stale lease check
is a direct host registry call, not an actual invocation from destroyed A.

macOS explicitly lifecycle-blocked: pinned Wry0.57.0 WKWebView Drop removes
from superview then retains view and manager. Do not manually release or
claim deallocation. Preserve original actual liveness gate and record blocked
result distinctly, not lifecycle pass. Wry0.58.2 PR1960 removes extra retains
and fixes related ownership issues, but Tauri-runtime-wry2.12.1 currently pins
0.57-compatible Wry; compatible released update and fresh native qualification
are separate work. No production dependencies or capability changes.

Actual native view destruction receipt is not actual native process reaping
or measured memory reclaimed; this candidate is a **single** controlled
quiescent replacement following a bounded fault, not closure during an
arbitrary hard hang, repeated dormant cache, or native production App proof.
Signed App, permissions, real draft/session ownership, process mapping and
memory/latency/CPU acceptance remain held; initial future independent mode OFF.
