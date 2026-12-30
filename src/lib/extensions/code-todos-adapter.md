# Host-owned Code TODO Provider contribution

`ge.code-todos` is a fixed, host-owned built-in contribution for the existing
`repo.codeTodos.list` and `repo.codeTodos.detail` surfaces. Its discovery
returns only immutable provider metadata, the original five case-sensitive
markers and the existing 2,000-hit cap. Unknown provider names are refused.
The list and selected detail now route through the same provider adapter;
no third-party manifest can register executable matchers, supply an arbitrary
scan command, or request access to a repository or filesystem.

The existing Core query and native boundary remain unchanged:

- A scan belongs to the open checkout, not a remote or a different linked
  worktree. Canonical original marker ordering preserves the existing query
  keys, per-marker-set cache, cap, active-tab gate, and all-off suppression.
  Explicit rescan uses the same active/nonempty gate. Results, truncation,
  error/retry and retained-last-result states are not transformed.
- The selected TODO's details use the unchanged exact worktree blame query.
  Only a failed blame with no loaded data falls back to the selected working
  file read. A failed refresh retaining attribution does not read disk again.
  Rescan invalidates only the existing TODO cache prefix of this checkout.
- The existing renderers still own filtering, grouping, collapse, selection,
  virtualized keyboard navigation, text coloring and the selected row's
  identity. The existing local issue editor, clipboard and external-editor
  actions stay with Core, with the original user actions and draft behavior.
  The contribution does not write files, promote an issue, launch processes,
  contact external services or read credentials.

This migration is internal typed provider routing, not a new guest permission,
public filesystem API, independent package installation/disablement, or
completed WASM/native plugin lifecycle. Native Git marker recognition and
filesystem authorization are unchanged. Third-party registration needs the
separate versioned provider protocol and broker-authorized exact snapshot.

Parity tests exercise the actual panel/detail/hook against the existing
synthetic native transport: exact marker order/cap/checkout, no hidden/empty
scan, cache isolation, real rows and selection, filtering and collapsed groups,
retained failed scan and retry, tracked attribution, CRLF-safe untracked
fallback, unchanged issue draft, failed preview retry and stale-line rescan.
Only jsdom viewport projection is stubbed for rows; this is component/contract
coverage, not native Git or packaged-host execution proof.
