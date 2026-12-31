# Tab-switch renderer performance (#402)

Run this against the shared `test/desktop-layout-browser/build-all.mjs`
production-component fixture output. No build is needed for each scenario.
The `frontend.yml` workflow runs it against the same output that drives the
existing geometry checks and retains the JSON and PNGs alongside their artifacts.

```sh
GE_VISUAL_FIXTURE_DIST=/tmp/ge-fixtures node test/desktop-layout-browser/build-all.mjs
GE_VISUAL_FIXTURE_DIST=/tmp/ge-fixtures GE_TAB_PERF_OUTPUT=/tmp/tab-switch.json \
  GE_TAB_PERF_CAPTURE_DIR=/tmp/tab-switch node test/tab-switch-browser/check.mjs
```

Use `CHROME_BIN` for a local Chrome executable. To compare a prior commit, build
that source's same fixtures once and use `GE_TAB_PERF_BASELINE=1` when running
this script against its output. That option only omits the new retained-pane
assertions; browser input and timing definitions are the same.

The trace records trusted pointer clicks and Enter activations from event capture
through the first rendered-frame **opportunity** where the target is selected,
the first opportunity with visible target content (real code rows in Changes),
and three consecutive usable frames. It also records maximum frame gap and
keyboard-focus location. It uses six cycles per regular variant, one initial and
five warm, plus two reduced-motion cycles. Three real rapid clicks with no
readiness wait must finish on the last target, and a previously visited Changes
pane must be the same DOM node, retain a nonzero same-file scroll offset within
four CSS pixels, and be hidden/inert while another section is active. It checks
Horizontal, Vertical and Compact, light/dark, and four- and 104-file requests.

## Observed local comparison

Same Chrome for Testing headless version 159.0.8154.112, synthetic fixtures;
released reference `aac2f540665f6c282ac2887d21b29e463c2ac0cd` versus this change.
116 timed interactions per revision, seven rapid-click sequences, seven candidate
captures. Both runs passed. Timing is an observed local comparison, not a
hard cross-machine threshold; concurrent tests on the shared machine affected
outliers. No native WebView, physical refresh-rate, real remote API or full
installed-package claim is made. Cold means first section visit after fixture
initialization, not cold application startup or empty remote cache.

Warm first selection / usable settle (p50/p95 milliseconds):

| Fixture | First selection before → after | Usable settle before → after |
| --- | ---: | ---: |
| Workspace Horizontal | 28.1/143.2 → 21.3/53.6 | 60.1/181.5 → 51.6/130.9 |
| Workspace Vertical | 30.9/130.5 → 31.1/75.9 | 56.5/152.4 → 45.4/98.7 |
| Workspace Compact | 28.5/194.0 → 24.2/137.2 | 56.6/241.1 → 40.8/155.3 |
| MR Changes, 104 files, Vertical | 155.2/198.2 → 144.3/153.0 | 196.3/240.9 → 191.7/206.4 |
| MR Changes, 104 files, Compact | 180.3/342.6 → 136.5/165.1 | 227.6/390.0 → 194.1/216.1 |
| MR Changes, 4 files, Horizontal | 110.8/123.5 → 86.2/386.1 | 142.6/143.5 → 111.5/411.8 |

The four-file MR median improved, but the candidate run had a slow outlier;
not every p95 improved. Cold results are included in the JSON, not presented as
an improvement: first visits still mount the component normally. We do not add
an artificial delay or hide slow loading behind a transition. Existing route
motion is preserved, and reduced motion skips the geometric selection animation.
