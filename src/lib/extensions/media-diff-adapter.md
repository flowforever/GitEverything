# Host-owned media Diff contribution
`ge.diff.media` is a fixed internal provider with `diff.media.compare`
and `diff.svg.toolbar`. It serves the existing local old/new ImagePanes and
verified MR comparison panes; the same SVG toolbar retains text/image behavior
in worktree and immutable MR source views. Core owns lazy reads, exact
repository/old-path/new-path/revision identities, comparison receipt checks,
retention, Git operations, accessibility, focus, and display.

The provider is a closed read-only plan over existing Core-owned read results.
Absent, pending, read failure, refused and image are distinct. The known
MIME roster is fixed; native sniffed types take precedence independently per
side. Verified MR bytes retain existing strict MIME/SVG-root checks. Local
comparison retains the historically byte-capped known-extension fallback
including BMP/ICO/SVG, not a new header-size safety promise. Oversized Core
responses remain refused. The Core constructs only an inert data image from
its own bytes, renders through `img` / existing lightbox, never injects SVG
markup, custom HTML, a frame, script or an external URL. An arbitrary MIME or
extension cannot introduce a new renderer. No plugin network, raw IO,
arbitrary renderer, external capability or command is exposed.

SVG mode still defaults to Text in comparisons and existing source-view
defaults are unchanged. Held/preparing panes render to settle but controls
and fullscreen are non-interactive, and an active line composer blocks
comparison mode changes. Exact selection/revision/content identity guards
callbacks; a same-file revision-byte change resets image measurements and
fullscreen rather than reusing an earlier image's state. Core remains
responsible for version bytes and for real platform decoder behavior.
