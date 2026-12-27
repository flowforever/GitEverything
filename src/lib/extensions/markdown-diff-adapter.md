# Host rendered Markdown Diff contributor

`ge.diff.markdown` is a fixed internal, host-owned professional Diff
contribution: `diff.markdown.view` and `diff.markdown.toolbar`. It owns
the shared eligibility, Raw/New/Old/Diff mode ordering, temporary fallback,
explicit mode selection diagnostic and render-plan decision used by the
existing read-only and staging Diff hosts. Unknown provider IDs cannot
resolve a renderer. The returned plan chooses only today's built-in
`MarkdownSinglePreview`, `MarkdownVerifiedSingle` and
`MarkdownComparePreview` components. No plugin callback, renderer code,
native command or raw HTML API is exposed to packages.

Core retains the existing global preference key and default Diff mode.
A missing counterpart falls back for display only and never overwrites the
remembered mode. The old-only New-preview shortcut can still select the
existing fallback. Actual preference writing, focus rescue, diff pane
selection/settlement/staging and line composer protections stay in the
existing Core surfaces. A retained or preparing pane may render read-only
to settle, but held, disabled or mismatched file/revision actions cannot
change the global preference. Temporary Raw landing is scoped to the exact
selected comparison and current preference; stale callbacks cannot apply it
to another file or revised comparison or persist it.

The built-in renderer mounts only for an eligible Markdown path with a
declared side and a non-Raw request. A supplied verified snapshot cannot
grant access to an absent side or turn an undeclared revision into the
working tree for relative images. The existing lazy file queries, byte/char
limits, Markdown/MDX cleaning, DOM sanitizer, image and diagram policies,
read-only caret, Space hunk navigation, and all existing visual components
remain unchanged. Staged/unstaged Git write operations stay outside the
contributor. The separate single-source Markdown preview is not migrated
by this Diff-only contribution.

Tests compare original mode policy to adapter output, exercise actual
single/paired rendered snapshots and no-read disabled cases, existing
Space/caret/preferences/selector behavior and stale/held/revised actions.
These are local renderer and contract tests, not external plugin execution
or native/package evidence.
