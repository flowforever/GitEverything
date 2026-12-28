# Historical Diff/Navigation layer candidates

Independent candidate inventory only, not an admission, release gate, physical
test, or package test. Original #351 run 52089505285 attempt 1 failed overall
(native macOS and other native failures remain). Exact tested synthetic merge
d0ae9725ba0f52e87448aaf6f60fdad9a0ff572a and PR head
b2a6be1cf1b495a7c156af8b8f8893f53fba989b have the same tree
090214a979472d9041f135bff4e88ebe3e944c11, equivalent to the released
0.15.111 product by the reviewed test-only source delta guard.

The verifier checks 5815 successful Vitest assertions / 866 named assertions,
the actual canonical 586 unique real Chromium markers across 36 suites
(including the mandatory markerless modal), and every raw byte of each of the
five independently authenticated shard ZIPs against canonical copies. It
checks exact frozen case journey and required matrix, reviewed source-pinned
contract and browser oracles, raw per-case membership and results, and
original failed workflow outcome. Service dependencies are synthetic fixtures;
browser wheel events do not constitute physical or packaged-native input.

There are 26 layer proofs over 13 Cases, but DIF003 contract/Linux overlaps
the previously identified #153 IT candidate. The resulting inventory adds
**25 unique candidate layers**, with 12 possible complete two-layer Cases
(including the DIF003 union). DIF013 remains partial: its required Linux,
Windows, macOS native and Mac physical evidence is not established. DIF007
remains incomplete (full shortcut journeys required), and DIF009 is already
canonical and is not counted. No change to canonical evidence is proposed.

Replay exact archived inputs without a build:

```sh
python3 -B scripts/e2e-historical-diff-layers-audit.py --raw-dir /path/to/raw --verify-manifest
GE_DIFF_HISTORICAL_RAW_DIR=/path/to/raw python3 -B scripts/e2e-historical-diff-layers-audit.test.py
```

The raw directory contains all seven `351-<artifactId>.zip` artifacts pinned
in the proof manifest. The live mode (no raw directory) requires authenticated
GitHub GET access and exact historical Git objects. It verifies original
run/job metadata, artifact metadata/digests, upload logs, exact tested source
and raw content. No test rebuild or new run is required for replay.
