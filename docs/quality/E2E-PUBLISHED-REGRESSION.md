# Released-package regression (separate from historical and PR candidates)

Case family: GE-NAT-004 (published package launch/install),
GE-NAT-006 (synthetic storage preservation and old binary/bundle rollback),
GE-NAT-001 (Windows native shell verb install/open-folder/uninstall).
The checks are non-admitting; they do not add historical coverage. They do not
prove the actual online updater, macOS Gatekeeper/notarization, Linux FUSE,
physical hardware, or unreleased master runtime correctness.

The canonical standalone workflow downloads the two reviewed released versions
from tracked pins, verifying full asset roster, BUILD version/commit and updater
manifest plus detached signatures against the stable public key. Each of
Linux, Windows and macOS runs the actual selected installers once per workflow
execution. Test scripts can evolve without application compilation. Pin updates
must be reviewed against actual stable release metadata and exact asset bytes;
there is no mutable latest URL or automatic candidate fallback. The workflow
does not receive publication permissions or signing secrets.

## Qualification (verified, not canonical scheduled evidence)

Run [53019981121](https://github.com/flowforever/GitEverything/actions/runs/53019981121),
attempt 1, exact qualification source 9523eb0e809809fe1162ab40e2ac255edb1c5590.
The qualification push was a single reviewed test-only child of master
cd8c69eeb7183d3be280ce43b86a3dc184bcb2ca. All nine remote source Git blob IDs
matched the independently reviewed source. Hosted source-closure, stable
signature, real runtime and result-check steps succeeded on all three targets,
as did artifact upload. Downloads are bound to the exact published
0.15.111 and 0.15.112 releases. All three raw ZIP digests, member rosters/CRCs,
report SHA256 values, release pin manifests and old/upgrade/rollback window
and profile identities were independently checked. See
[E2E-PUBLISHED-QUALIFICATION-015112.json](E2E-PUBLISHED-QUALIFICATION-015112.json)
for exact artifact and case receipts. There were 3 Linux, 5 Windows and 3 macOS
passed subchecks, no application compilation. Linux built only fixture
container dependencies. These are qualification results, not proof of the
canonical scheduled route.

## Integration and activation

Stage A: land the separate master-only workflow with reviewed generalized
context. First execute the explicit manual workflow on canonical master;
require actual Linux/Windows/macOS result and exact source/run-bound evidence.
The qualification verified shared signed-package and runtime behavior,
but differs in event/ref/receipt labeling from canonical master. Do not
relabel it as canonical proof. Existing schedule, native/candidate, PR and
historical gates remain exactly unchanged in Stage A.

Stage B requires independent review after Stage A hosted manual success. Route
only normal scheduled package slots to the published workflow; preserve
Contract, Renderer, all native jobs and exact frozen/manual baseline readiness
independently. Scheduled readiness must explicitly require fresh published
matrix success, never count skipped jobs as pass. Do not merge a change that
routes PR candidates or historical validation through published-package proof.

### Stage A canonical master manual verification (2027-01-01)

[Run 53041861167](https://github.com/flowforever/GitEverything/actions/runs/53041861167),
attempt 1, exact canonical master source e7b6dfd24c77337a849c967b13f4526ad66dcae6.
All three hosted jobs succeeded (Linux 3, Windows 5, macOS 3). Raw ZIP SHA256,
member rosters, CRC, release pins, signatures verified by the hosted jobs,
and old/upgrade/rollback runtime/window/profile receipts were independently
checked. See [E2E-PUBLISHED-MASTER-015112.json](E2E-PUBLISHED-MASTER-015112.json).
This is fresh canonical manual evidence, not scheduled or historical admission.

### Stage B routing and reviewed release-pair rotation

Normal daily/weekly events use the same separate signed published-package
workflow; the new readiness job requires successful Contract, Renderer,
all three native platform jobs and the full reusable published matrix.
The original three PR-candidate/frozen package jobs and manual historical
baseline gate remain unchanged except for excluding schedule events.
The schedule audit also checks this topology on PRs.

Rotate the reviewed pins to official 0.15.112 and 0.15.113; the latter has
verified stable release ID 505848102, source cd67f7001a026913b850e37acff954d11b5aa2ea,
all eight asset byte digests, the three detached updater signatures and all
eight updater aliases. Do not interpret verification of the asset/signature
pins as evidence of a successful 0.15.113 installed runtime regression.
