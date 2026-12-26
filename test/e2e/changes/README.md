# PR E2E change records

Every product-affecting PR adds or updates one JSON record here. It is a
reviewable registration, **not execution evidence**. Keep the new/changed
case's executable test paths in the catalog, update the master plan for new
case identities, and run the separately required CI/renderer/native matrix.

Example (illustrative):

```json
{
  "kind": "fix",
  "rationale": "Keep the current file visible when a neighboring Diff hydrates.",
  "fragments": ["changelog.d/fixed-continuous-review-hydration.md"],
  "cases": ["GE-DIF-006", "GE-DIF-015"],
  "assertions": ["test/apple-review-browser/check-preferences.mjs"]
}
```

A user-visible feature or bug fix requires a changed registered executable
test. A new feature additionally updates its case catalog/plan. No
"internal" designation may cover a user-facing changelog; for genuinely
internal deltas, list relevant Cases or explicitly explain why behavior is
unchanged with `internal_no_behavior_change: true`. A scope record alone
cannot certify any passing Case, platform, or baseline.
