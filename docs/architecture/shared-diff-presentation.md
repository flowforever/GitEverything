# Shared Diff Viewer presentation

The renderer separates presentation from repository mutation. Default split/inline is unchanged; single-side Expand/Restore overlays the existing code surface without adding a heading. Exact owner identity scopes mode across files within a review document or local comparison, not globally. An absent side is explicit; staging and discard require restoration of the normal comparison.

Gutter-only mode retains semantic addition/deletion edges, including a boundary when the corresponding side has no line. Hover shows the actual opposite hunk from the verified patch, not a synthetic row or inferred text. Inline word backgrounds are also neutralized.

Blame is opt-in in split, inline and single-side layouts. Native reads are bounded and carry exact full revision, source, canonical path and expected line text. A mutable index/worktree snapshot requires a digest. Unavailable/stale/uncommitted lines never manufacture commit attribution. The hover is a bounded exact commit detail read; selecting a verified committed line invokes the common path History dialog with the full commit and line, and only verified provider associations can navigate to an MR.

Component and pure-model tests use synthetic fixtures and simulated native responses. Native command enforcement and the History dialog have separate coverage. Full compiled renderer, actual native WebView and signed-package validation are still required.
