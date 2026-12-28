# Historical Windows DIF013 candidate (not canonical admission)

Frozen release source: `12e765ef63790bd41900bcd0164e088ae2a8b520`, tree
`bdaa0a50a89c8b4f76e02c0655bef056438c1043`.

The exact Windows native business gesture can be considered only as a union of
two independently authenticated real sessions against the same original
instrumented executable (producer artifact 17978790862, SHA256
1871653bbc9e05e03fc8a0ece8bb063d632bbb9f9b5e71e0e58d70b79fcca7c0, executable
cf056fa4bb7f0815376585847ff4e2e02315fc60af6494b797da86d5739dcfb0).

| Raw | Actual outcome |
| --- | --- |
| #186 run 52211253490 / job 161455644131 / artifact 18016746992 | 55 trusted pixel WheelEvents, interior-to-edge latch, short release, deliberate adjacent next/previous, actual armed reversal. |
| #192 run 52215777067 / job 161470097488 / artifact 18017548190 | 43 trusted pixel WheelEvents. Seven exact native SendInput magnitudes 480,360,240,120,120,120,120 become 400,300,200,100,100,100,100 CSS-pixel deltas; starts at the already-reached edge, three strict declines before 180ms, held 283.8ms total, observed quiet release 527.2ms, never armed or switched; deliberate contrast afterward reaches adjacent file at exact top. |

The window, actual focus, HWND/PID and pointer ownership are verified per pulse;
the fixture's working bytes, HEAD, refs and index remain exact in both sessions.
Both sessions use the shared Repo Single File Diff implementation. At least the
native Windows Case is now semantically covered; actual *physical* Mac trackpad
momentum is a separate required cell, and Linux/macOS native remain incomplete.
These artifacts are instrumented frozen native evidence, not signed package
or canonical baseline workflow evidence.

Run `python3 -B scripts/e2e-historical-native-dif013-windows-audit.test.py` for
fixed-manifest/negative unit guards; set `GE_DIF013_RAW_DIR` to the directory
of the authenticated #186 and #192 raw ZIPs for optional exact raw replay.
Mandatory before any ledger admission:
`python3 -B scripts/e2e-historical-native-dif013-windows-audit.py --verify-manifest`
with read-only repository GitHub API authentication and exact historical source
objects. The verifier authenticates the producer raw bytes, both run/job
rosters, source trees, upload metadata and semantic traces. Its single
candidate row is separate from the historical ledger until reviewed.
