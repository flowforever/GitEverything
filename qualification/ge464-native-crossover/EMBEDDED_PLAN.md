# Held upgraded Mac-only native lifetime comparison
Exact source ancestry: independently verified old native liveness 3/3
a4b263e6bbd447eddecd5678ab3f06888d2334fd, strict old-engine lifecycle candidate
1c072c04638290f044c454e012ecd1c3f485a896 and external CSP-safe probe CSS delta.
This separate fixture is not the old-engine branch, not product, not signed,
and never historical evidence. Exact held package identities: tauri=2.13.1,
runtime-wry=2.14.0, wry=0.58.3, build=2.8.1, target Mac objc2=0.6.4.
Stable published crates checksums verified, archive source for Wry/tauri/
runtime and objc2 verified; native API source grounded. Generate real
Cargo.lock on hosted runner, reject incompatible version/checksum/duplicate
engine; never hand-edit artificial lock. Both old and upgraded native
fixtures have exactly the same original liveness requirements, same
host-owned synthetic text/image, fresh separate local-run profile.
Original old version explicitly blocked Mac replacement because Wry0.57.0
retains view/manager on Drop. Upstream #1960 release Wry0.58.2 removes
manual extra retains and corrects IPC/custom-protocol ownership, 0.58.3
actual published archive verified; compatible Tauri stable release requires
tao0.38, new GTK0.19/WebKitGTK3 (Linux type-level breaking), Win
WebView2-com0.39, MSRV1.92. This is a Mac-only held comparison.
No product dependencies changed. See https://github.com/tauri-apps/wry/commit/d503291b2216b34b9c148dbaa441b8c661e4b199.
Use new dedicated exact branch ge464-native-mac-upgrade-qualification,
directory qualification/ge464-native-mac-next and matching root workflow.
Actual native process with identical OS liveness gate and real input,
macOS native child WKWebView/controller zeroing weak pointers + actual
parent subview membership, no extra strong refs crossing callback. Genuine
close via Tauri only after exact native checkpoint/seal and old source
fence; weak view and controller MUST both nil and actual subview absence,
native parent/peer intact, before generation2 creation, restored text+scroll
and genuine second trusted OS key. Distinct controllers in this fixture
required, shared-controller lifecycle separately qualified. No unsafe
retain/release balance, process kill, main window destroy or weak fake.
No weak nil or detach receipt by deadline => fail, no recreate. Old
renderer stale lease check is host test, not a fabricated dead IPC.
Original strict 4.9-7s fault, real native menu, peer/main350ms, >=12 rounds,
>=3 selected peer receipts unchanged. Driver requires new phase-specific
native child destroyed, actual restored key, replacement pass and actual
exit=0. No claim of memory reclaim, unique renderer process, arbitrary
hard-hang native destruction, repeated eviction, product native state or
signed release. Future default Independent WebViews OFF.

## Held native memory/cpu/latency crossover (separate synthetic branch)

Source parent exact c1ab32ca61f361f9ec885a455f5547ac43160aba, successful
actual upgraded Mac lifecycle run53273853715. This new candidate reuses
that run's actual Cargo.lock bytes (SHA256 e4a9e53377c7ba48e51f1ea06831331f5ebc936d63fc349e20d8f93c7275f40c;
Git blob47f411fd539f3adafce93459a13262171aeeae2c), no new/fabricated resolver.
One build, exact --locked graph. Prior genuine 5s native menu/trusted peer,
weak lifetime and generation2 restore fixture still runs first, same binary,
original thresholds unchanged. New mode only GE464_CROSSOVER_MODE=yes on
isolated synthetic benchmark branch; actual product app not involved.

Each fresh benchmark process has one native shell and 1/5/10/20 logical
documents, initially one real native content view. All content synthetic
read-only: 2000 DOM rows and exact file/revision/draft/scroll proof. No
provider calls, user data, code mutation, AI/PTY task, or product state.
Exact real NSView visibility verified for every live view, one visible
content; capacity0 keeps active only, capacity1 may retain exactly one
hidden spare. Before retirement native worker obtains actual DOM checkpoint
(draft/file first+last row and scroll), writes durable synthetic state,
fences old exact label/generation, requests only actual Tauri child close;
independent actual native zeroing Weak nil for view AND distinct controller,
exact parent subview absence, original native window/shell/other live peers
required. No raw pointer release, process kill, hidden-as-reclaimed claim,
nor new child capacity until actual destruction receipt. Fresh generation
actual ready restores deterministic acknowledged state, warm hit proves
retained DOM and scroll without rewrite. Exact pure expectation model checks
native measured creates/destroys/hits plus actual live count, all real native
receipts parsed by Python driver: each fresh ready, durable checkpoint,
source fence, native destruction, warm state-ready and matching logical
doc/generation selection. Actual shell pulse after every selection;
latency from controlled native host actor request (native main tick,
checkpoint, retirement or warm visibility, create/recreate and actual
correct-state DOM receipt) NOT trusted user click-to-ready. Original
same-binary native real keyboard/fault test separate precondition. Process
family data is not unique per-renderer attribution or product benchmark.

Pilot default one paired repetition, 40 actual selections (two full 20-doc
round-robins or A/B/A alternating), 5 s initial idle, post-switch idle,
shell-only reclaim; scale1 no switch, scale5/10/20 one real switch to
populate warm spare before rest. 12 sampled policy/scenario processes plus
2 un-sampled locality controls. Fresh local non-persistent WebKit context
per actual view, same synthetic revision/data, same native build for both
policies; random paired order deterministic seed464. Per-process cap150s,
global pilot cap900s, job30min including build and previous native gate;
fail closed if budget reached/unrun scenario, never silently fewer.
Full explicit per-scenario shard --full --scenario {locality20,roundrobin20,
scale1,scale5,scale10,scale20}: 5 paired repeats, 100 actual selections
(locality/round-robin), rest/reclaim120s; one shard cap3h/900s per process,
not all six serially in 30min. Future multi-job full run must reuse exact
built binary/lock, same artifact digest where compared; no repeated product
build. Pilot numbers descriptive only; p50/p95/p99 exact per-run nearest
rank, actual sampled rest min/median/last and peak plus lower-bound CPU,
sampler overhead and 0-sampler controls. No claim of true absolute peak,
statistical significance or full app budget from 40-switch pilot.

Process samples every250ms during switches, 1s rest, startup and reclaim
with root PID+start exact, repeated process table membership and root
identity verification. Mac public proc_pid_rusage rusage_info_v0
phys_footprint, resident separately, CPU raw Mach absolute units converted
using actual mach_timebase_info numerator/denominator (XNU task_power_info_locked
usage.rm_time_mach, official source blob205ac1358dc60a8e98f13de1219c41b8565a1cc9,
https://github.com/apple-oss-distributions/xnu/blob/main/osfmk/kern/task.c).
Actual previously observed WebKit XPC service PPID1 (WebContent4279/4348/4349
& Networking4336 vs app PID4233), cannot assume their ownership. Report sum
of observed exact root/descendant per-process footprint (not unique physical
RAM; may undercount or double-account sharing), missing and CPU churn
counts, separate *unassigned* newly observed WebKit candidate footprint
and identities; not total or causal attribution, no arbitrary process kill.
Baseline pre-existing detached helpers remain unassigned and may be reused/
omitted. CPU observed same-identity deltas / interval lower bound, missing
or departed process final counters not inferred. Linux adapter uses
/proc/smaps_rollup PSS and start tick/CPU conversion; actual local synthetic
child test 37,615,616 bytes PSS, ~0.995 core, sampler1.79ms, not GitEverything.
Windows adapter reads exact process creation time/PID and
GetProcessMemoryInfo PrivateUsage commit, working set separate; not private
working set/physical RAM, no local Windows proof. Mac sampler/Win adapter
native runtime pending; synthetic Mac benchmark first, old Linux/Win real
single lifecycle gates retained separately. Before native cross-platform
performance comparison generalize actual platform-specific lifecycle adapters
and same workload; don't compare incomparable OS metrics. Only owned
fixture child process is stopped on failure. No process reaping/reclaim
conclusion simply from native weak nil or hidden view.

## Future actual product integration gates (not implemented)

Shared Tauri/Wry runtime upgrade changes every renderer even while
Independent WebViews is OFF. Separate compatibility and lock/toolchain/
bundler/dependency review first; no production runtime bump in this branch.
Named same-package legacy upgraded control on all three actual OS:
fresh install/default OFF (including missing or invalid config), existing
user explicitly persisted OFF across restart, normal original single-renderer
shell, correctness and performance vs current signed stable. Actual trusted
IPC/invoke and asset/custom protocol URL navigation/loading, detached MR
focus/native close, image drag/drop/clipboard/paste and ownership receipt,
Linux packaged WebKit/GTK dynamic linkage and supported distro packaging,
Windows WebView2 runtime/native menu/accelerator behavior, Mac WebKit
custom-scheme lifecycle, real signed package installs/updater, modal/search/
review/diff/Settings in three layouts Light/Dark. Source audit default
capability windows:["main"] applies every embedded child, custom invoke
source must be actual native-injected per-view identity + generation broker,
least privilege; no widening. Qualify upgraded legacy control first, then
explicit ON only with actual safe host checkpoint/session/image/task/
AI/PTY owner integration, rollback OFF/restart preserves all user state,
qualified supported platform only. Initial default OFF for all users/new
installs. Unsupported stays legacy with visible reason, no silent migrate.
Product memory/latency must be measured using verified same signed packages
(the existing E2E workflow), real repository/diff/user-click synthetic
fixtures, exact phase/UI and PSS/private/footprint attribution caveats;
this held pilot cannot replace product estimates or default policy.
