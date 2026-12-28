# Host-owned CI read provider contribution

`ge.ci.github-actions`, `ge.ci.gitlab` and the existing Bitbucket pipeline
implementation `ge.ci.bitbucket` are fixed, host-owned read contributions.
The actual repository Actions panel, branch CI badge and selected run/job log
views now share this adapter. Discovery uses the current Core-detected provider
and its positive CI readiness; unknown provider IDs cannot register or route a
new callback. GitHub alone contributes its existing workflow list and the
facet-free read used by workflow glyphs. GitLab and Bitbucket preserve the
pipeline list without a GitHub workflow query.

The original Core hooks remain the data boundary. Exact checkout keys,
normalized server filters, page order and cache trimming, branch list
limit-1/notification list limit-20 modes, loading/partial/failed rows,
polling/refresh timing, and selected run/job log keys are unchanged. The
selected detail deliberately retains its existing pre-probe Core read for the
host's selected run, because native routing checks the checkout and selected
provider; the adapter does not accept a guest-supplied ID. The existing
expanded-only log behavior distinguishes Bitbucket step log references from
numeric job IDs. A failed log refresh retains the original text and error.

All CI writes (dispatch/re-run/cancel/manual play/approval), account and
credential brokerage, native provider routing, network destinations, job debug
AI, application navigation and notification eligibility still belong to Core.
No guest API, access to logs across an unrelated checkout, provider runtime or
independent lifecycle is introduced. In particular, this does not claim the
My Work/MR checks and artifact APIs are fully moved to a public ChecksProvider;
those surfaces still need an exact account/lens/commit-scoped contract before
third-party registration can be considered.

Parity tests use the actual shared Core transport hooks with synthetic native
responses to verify the registered provider/capability gates, GitHub-only
workflow/facet-free query, page/filter/checkout isolation, branch notifier
mode, exact run/job IDs, Bitbucket log reference separation and retained error.
Existing Actions list/facet/workflow/menu and branch badge component tests
retain actual interaction expectations. No real provider is contacted; these
are UT/IT, not native or signed-package evidence.
