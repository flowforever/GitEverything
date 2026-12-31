# Disposable Mac PR candidate DMG recovery

Run 53012112475, #405 packaged-macos job 164144241917: universal Cargo
release targets completed in 24m23s + 30m28s; Tauri produced and signed
GitEverything.app. Finder-style bundle_dmg.sh intermediate disk eject failed
(Resource busy). The producer EXIT trap deleted the ephemeral updater private
key; no sealed candidate DMG was uploaded. The original disposable hosted
runner is gone. Do not fabricate the artifact, rerun the whole matrix, upload
a private key, or detach a guessed disk. An unsigned app cannot be re-signed
into the original ephemeral updater trust lineage in another job.

## Durable disposable candidate recipe

Only the Mac PR candidate producer changes. Tauri builds and signs the
universal .app exactly once, with the original same candidate configuration
and ephemeral updater signing context. The helper verifies actual bundle ID,
version, executable, both architectures and deep strict code signature. It
copies just that app using ditto into a fresh private staging directory with
the conventional Applications symlink (no key or source receipt inside the
DMG). It creates a compressed read-only DMG directly from that directory.
No Finder interstitial writable-image scripting/eject, no app compilation
again, no new signing identity, no alternate candidate release channel.

The helper validates the image, attaches it read-only at a known private path,
checks hdiutil plist image/mount/device ownership and exact root roster, checks
both architectures, signature, version/ID, and an exact whole-app file/link/
permission digest against the original. On cleanup it detaches only the
same owned image+mount, retrying bounded resource-busy failures. Unknown
ownership, changed device, malformed image, missing checks, or unresolved
detach is a hard failure. It verifies the detached image again, records
source/run/attempt/config/digest/ownership receipt, and the existing caller
version-signs the final image using the original ephemeral key. The existing
seal verifies that receipt against actual source/config/DMG bytes and still
verifies the stable old package and ephemeral new package signatures. Old
retained candidate artifacts continue through their exact predecessor gates.

The direct DMG is a **disposable PR installer**, not a claim of production
Finder layout, notarization, or stable online updater behavior. Release,
preview publication, frozen historical and existing PR candidate route
conditions are unmodified. The helper's local negative tests run on any
platform. Before enabling it in regular PR CI, qualify the exact helper on a
canonical hosted disposable Mac job with its own same-job ephemeral candidate
signing context; verify that user's actual installer flow still runs and
the post-upload immutable sealed artifact is authenticated. If no exact
same-job app or compatible trusted sealed candidate exists, one new Mac
candidate build is unavoidable for this route; do not repeat Linux/Windows
builds just to diagnose Mac packaging.

## #405 exact test-only source alternative

Published .112 comes from aac2f540. #405 actual merge 78ddf489 differs
from that source by precisely three desktop-layout-browser fixture texts and
six manual screenshot WebP files. Native/renderer/contract and Linux/Win
candidate package actual runs were green; Mac candidate remains failed.
Independent exact source review established all 4352 remaining Git tree rows
identical and no new/removed valid Tailwind utility candidate from the three
fixture text changes (locked Tailwind 4.3.5). The current separately hosted
published qualification ran .111/.112 signed installers with actual checks
3 Linux, 5 Windows and 3 macOS. It does not establish the PR's ephemeral
candidate or transform a failed job into pass.

A future released-current-source PR route should be an explicit independently
reviewed package route, not a skip or historical admission. It must bind the
exact canonical PR/head/base/merge tree and reviewed changed blobs, exact
product build-closure proof including Tailwind and embedded resource inputs,
immutable stable release pins and detached signatures, then launch the actual
signed installers in a fresh matrix slot with current source/run evidence.
Preserve mandatory current Contract/Renderer/Native and PR owner/gate checks.
Results must be distinctly labelled published-package current-test-only
validation, not ephemeral PR candidate success. Reject any mixed runtime or
build-input change, unknown product closure or stale branch/receipt. #406
changes product browser extension, so #405 equivalence and artifacts cannot
apply. Until the new route and current exact workflow gate are independently
reviewed and executed, #405's existing Mac candidate gate remains unresolved.
