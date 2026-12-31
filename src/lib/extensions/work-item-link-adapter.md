# Host-owned work-item link contribution: ge.jira

This change migrates the existing read-only Jira work-item recognition into a
single host-owned contribution adapter. The registered built-in ID is
`ge.jira`. Its three actual consumers are:

- `repo.linkedReferences`: existing branch/commit/PR callers keep
  `extractJiraKeys`, and the real Jira reference row projects one candidate per
  key with first-source attribution. Exact linked project, order, cached title,
  no-reference query suppression and marked Issues navigation remain unchanged.
- `review.plainTextLinks`: the existing MR title/commit text link renderer
  consumes the same provider's original plaintext subject policy, preserving
  explicit URLs, links and inline/fenced code.
- `review.sanitizedMarkdownLinks`: the existing sanitized Markdown pipeline
  consumes the provider's text-node candidates, and still strips user-supplied
  markers before host rendering, preserving links/code and unrecognized keys.

The host declares which of these surfaces the known built-in provides, and
unknown provider IDs/surfaces leave original text or the empty reference list.
Consumer APIs and UX remain available without third-party packages; there is
no new plugin dependency, account setting, or migration. The two existing
recognition policies are intentionally not unified into a broader regex:
repository references only match the linked project, while Review resolves
configured project catalogs by the existing exact account/credential context.
Jira connection/catalog/credential-scope, HTTPS URL construction, preview,
actual API queries and external navigation remain host-owned and unchanged.
Selecting a link, showing a preview, or enabling a configured account retains
the original authorization and timing; no new data transfer is introduced.

This is an internal typed contribution contract for actual existing behavior,
not a third-party SDK permission, runtime activation, or migrated Jira work
queue. External provider registration, account/broker API, independently
disableable built-in lifecycle, and Jira work queue/field-map/write APIs still
need the full platform implementation and independent validation. No claim
that a third-party plugin can read Jira credentials, make network calls,
supply executable code/matchers, or perform writes is made here.
