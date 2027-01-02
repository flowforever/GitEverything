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
