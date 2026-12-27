# Built-in Security Findings contribution

`ge.security` is a fixed, host-owned read-only provider contribution. The
existing Repo Security Findings list and detail mount the same typed query
router, retaining the existing Core Forge read commands, cache keys, page
limits, error/availability envelopes, and UI. No third-party manifest or
runtime can register this provider, submit a query body, pass a network
destination, authorize a scan, read secrets, or perform writes through it.

- GitHub: existing repository-wide Dependabot, code scanning, secret scanning
  **metadata**, and advisory reads.
- GitLab: existing selected pipeline report categories, including current
  artifact availability and partial/forbidden/expired states.
- Bitbucket: existing selected commit Code Insights, with original availability.
- A hidden, unsupported or not-ready provider does not initiate a findings read.
  An already selected foreign-provider finding cannot render stale cached
  detail or expose a retry for the previous provider. Cache objects themselves
  are not erased.
- Existing rendering, grouping, sorting, filters, row selections, pagination,
  and explicit external link actions remain in host UI. Core retains account,
  selected repository, credential, and URI authorization.

This is the built-in security read routing part of the approved migration
table, not a complete public Security Provider runtime, a new scanner, or a
migration of the Code TODO provider, Forge credentials, Security Audit/AI
Review, or broker permissions. Third-party registration, on-disk built-in
installation/disablement and all platform native verification remain separate.
The local focused tests mount the actual list/detail components with a
synthetic native transport boundary; they are UT/IT, not a native E2E result.
