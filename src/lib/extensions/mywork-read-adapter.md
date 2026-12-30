# Built-in My Work read contribution

The fixed trusted host contribution owns actual GitLab/GitHub queue resolution,
current account and provider gates, personal/custom/team/watched/mentioned/
issue/todo reads, merged provider page and per-repository continuation routing.
The actual My Work screen delegates these reads to the adapter while keeping
its existing presentation and personal settings, selection, dialogs and
write handlers. The existing Core queries and pager are unchanged: same
provider/account, label, saved watch, MR status, query/author/label and refresh
generation; same typed IPC, cache keys, provider opt-out and late-result guard.

Refreshing is still explicit from existing UI. No read registers as a watch,
completes a Todo, edits labels or changes credentials. Watch add/remove and
custom queue persistence remain existing host-managed user actions. Background
preload, flyout counts, overview and clipboard/watch confirmation remain their
existing Core paths. There is no manifest registration of arbitrary provider
callbacks, network destinations, credentials or write APIs.

The new tests use real host queries with synthetic IPC to verify exact queue
scope, pagination request, saved watches and opt-out. Existing renderer suites
exercise the actual screen and watch/custom queue UI, with no live provider.
