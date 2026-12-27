"""Independently fixed raw-log requirements for the complete Diff contract.

This must be combined with exact raw report, source, run/job and artifact
integrity validation. No renderer, native or physical proof is admitted here.
"""
_GESTURE = "src/test/pr-file-edge-gesture.test.ts"

DIFF_LAYER_CONTRACT_POLICY = {
    "GE-DIF-002": {
        ("src/test/diff-mode-line-anchor.test.tsx", "restores the top line when the new layout's rows are in the same commit"),
        ("src/test/diff-mode-line-anchor.test.tsx", "unified to split to unified with no input returns the original line"),
        ("src/test/diff-mode-line-anchor.test.tsx", "layouts whose rows differ in height don't walk the line"),
        ("src/test/pr-full-file-view.test.tsx", "applies shared mode through continuous scroll and lazy remount"),
        ("src/test/pr-full-file-view.test.tsx", "restores the global mode when reopening, without reading every offscreen file"),
        ("src/test/pr-full-file-view.test.tsx", "offers retry when head preparation fails and leaves Diff reachable"),
        ("src/test/pr-full-file-view.test.tsx", "labels the readable side when the other is too large and offers one-click return to Diff"),
        ("src/test/hide-whitespace.test.tsx", "the layout radios follow the preference and write the pick"),
        ("src/test/hide-whitespace.test.tsx", "a narrow pane holds Split with its reason and writes nothing"),
        ("src/test/hide-whitespace.test.tsx", "the palette flips the layout on the read-only host, never while narrow"),
        ("src/test/hide-whitespace.test.tsx", "the palette flips the layout on the staging host, never while narrow"),
        ("src/test/view-preferences.test.tsx", "restores independent modes across mounted viewers and a fresh mount"),
        ("src/test/diff-viewer-typechange.test.tsx", "uses shared file paging and shares Full file across index and worktree"),
    },
    "GE-DIF-003": {
        ("src/test/all-files-context-menus.test.tsx", "defaults All files to collapsed folders except the selected path; retains expansion across scope changes and filtering"),
        ("src/test/all-files-context-menus.test.tsx", "marks collapsed All Files ancestor folders with unique local changed-file counts"),
        ("src/test/all-files-context-menus.test.tsx", "shares compact icons, directory order, collapse/expand and reveal controls with MR files"),
        ("src/test/all-files-context-menus.test.tsx", "reveals an externally opened unchanged file without expanding unrelated folders"),
        ("src/test/all-files-context-menus.test.tsx", "reveals only the selected unchanged commit file after the inventory arrives"),
        ("src/test/path-tree-changed-counts.test.ts", "counts unique paths recursively, not source-only or unrelated prefix paths"),
        ("src/test/pr-files-tree.test.tsx", "marks every changed ancestor in All files while leaving source-only branches plain"),
        ("src/test/pr-files-tree.test.tsx", "starts All files closed and expands one directory level without selecting files"),
        ("src/test/pr-files-tree.test.tsx", "filters all-file paths without replacing the current file or losing folder state, and reveal clears the filter"),
        ("src/test/pr-files-tree.test.tsx", "reveals a requested file through only its closed ancestors without taking header focus"),
    },
    "GE-DIF-012": {
        ("src/test/review-reference-engine.test.ts", "follows aliases and workspace packages across projects but excludes namesakes"),
        ("src/test/review-reference-engine.test.ts", "does not use a result from a different revision or an incomplete snapshot silently"),
        ("src/test/review-reference-engine.test.ts", "reports incomplete coverage rather than guessing a declaration without output configuration"),
        ("src/test/review-reference-engine.test.ts", "resolves only verified tracked stale output identity"),
        ("src/test/review-reference-engine.test.ts", "finds cross-package references with a missing shared declaration config, reporting partial coverage"),
        ("src/test/load-package-source.test.ts", "reads only lazy tracked imports from the chosen immutable package"),
        ("src/test/review-definition-navigation.test.tsx", "finds old-side references in unchanged files and restores the review"),
        ("src/test/review-definition-navigation.test.tsx", "finds new-side references in unchanged files and restores the review"),
        ("src/test/review-definition-navigation.test.tsx", "uses commit to open the exact external definition without replacing the diff"),
        ("src/test/review-definition-navigation.test.tsx", "uses version-tag to open the exact external definition without replacing the diff"),
        ("src/test/review-definition-navigation.test.tsx", "uses automatic to open the exact external definition without replacing the diff"),
        ("src/test/review-definition-navigation.test.tsx", "uses private-unbuilt to open the exact external definition without replacing the diff"),
        ("src/test/review-definition-navigation.test.tsx", "separates missing snapshot reads from the API diagnostics"),
        ("src/test/review-definition-navigation.test.tsx", "separates unsupported snapshot reads from the API diagnostics"),
        ("src/test/review-definition-navigation.test.tsx", "separates failed snapshot reads from the API diagnostics"),
        ("src/test/review-definition-navigation.test.tsx", "records the reference snapshot API failure without its private error payload"),
        ("src/test/review-definition-navigation.test.tsx", "opens a unique verified new-side source through the file browser while old-side stays in Peek"),
        ("src/test/review-definition-navigation.test.tsx", "finds literal text in the pinned cross-repository source tab"),
    },

    "GE-DIF-011": {
        ("src/test/review-definition-navigation.test.tsx", "opens an unbuilt workspace package with a private registry config from a matching local version tag"),
        ("src/test/review-definition-navigation.test.tsx", "opens a provable old-side same-file definition despite a full dependency budget"),
        ("src/test/review-definition-navigation.test.tsx", "opens a provable new-side same-file definition despite a full dependency budget"),
        ("src/test/review-definition-navigation.test.tsx", "keeps a known workspace package (tracked) in the same snapshot without a source picker"),
        ("src/test/review-definition-navigation.test.tsx", "keeps a known workspace package (missing) in the same snapshot without a source picker"),
        ("src/test/review-definition-navigation.test.tsx", "keeps a known workspace package (duplicate) in the same snapshot without a source picker"),
        ("src/test/review-definition-navigation.test.tsx", "underlines only the hovered identifier, with no request until click"),
        ("src/test/review-definition-navigation.test.tsx", "joins split syntax spans and removes the highlight when navigation is disabled"),
        ("src/test/review-definition-navigation.test.tsx", "keeps punctuation, comments, strings and keywords out of hover affordances"),
        ("src/test/review-definition.test.ts", "finds same-file functions for JavaScript"),
        ("src/test/review-definition.test.ts", "walks TSX through a re-export and the tracked alias config"),
        ("src/test/review-definition.test.ts", "does not reuse text or line positions from a different commit"),
        ("src/test/review-definition.test.ts", "opens unchanged subpath exports at the selected revision"),
        ("src/test/review-definition.test.ts", "does not pick an arbitrary duplicate package"),
        ("src/test/review-definition.test.ts", "resolves a shadowed lexical variable immediately at either revision"),
        ("src/test/review-definition.test.ts", "resolves a member explicitly declared in the same class"),
        ("src/test/review-definition.test.ts", "still requests dependencies for imported and inherited definitions"),
    },
    "GE-DIF-013": {
        (_GESTURE, title) for title in (
            "locks a fling inside the same file, including a long noisy acceleration (1)",
            "locks a fling inside the same file, including a long noisy acceleration (-1)",
            "requires fresh 120px held for at least 180ms and commits on release, not while fingers push (1)",
            "requires fresh 120px held for at least 180ms and commits on release, not while fingers push (-1)",
            "does not arm for distance alone or duration alone",
            "ignores a decelerating fling beginning at the boundary",
            "cancels even an armed gesture on reversal or entering another scroll range (1)",
            "cancels even an armed gesture on reversal or entering another scroll range (-1)",
            "keeps a release arm through harmless decay and subpixel sign noise",
            "discrete wheel switches when three notches span 180ms and consumes the rest of the burst (1)",
            "discrete wheel switches when three notches span 180ms and consumes the rest of the burst (-1)",
            "does not page a discrete fast burst from inside or a three-notch burst under 180ms",
            "pulls down at the top, lifts the bottom, and caps movement at 36 pixels",
        )
    } | {
        (
            "src/test/pr-continuous-files.test.tsx",
            "stops a fling, previews a fresh push and switches only after release; reversals cancel",
        ),
    },
}
