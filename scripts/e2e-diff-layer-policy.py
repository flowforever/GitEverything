"""Independently fixed raw-log requirements for the complete Diff contract.

This must be combined with exact raw report, source, run/job and artifact
integrity validation. No renderer, native or physical proof is admitted here.
"""
_GESTURE = "src/test/pr-file-edge-gesture.test.ts"

DIFF_LAYER_CONTRACT_POLICY = {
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
