# Built-in repository Forge read contribution

This fixed trusted host contribution owns existing native read routes for
repository PR/MR lists (array and capped page), branch duplicate lookup,
list CI/review/mergeability metadata, detail and revision/commit diff,
conversation timeline, and issue list/detail/timeline.

The existing Core API façade retains the same exports, typed IPC commands,
arguments and result shapes. Existing actual list, prefetch, detail, review
and issue query hooks still own their exact keys, repo/lens identity,
filters, pagination, retry, stale/partial-data and selected revision gates.
The native dispatcher still determines the actual GitHub/GitLab/Bitbucket
provider, credentials and permissions from the host checkout and lens. No
new provider callback or external URL, account override, HTTP/CLI execution
or write authority is introduced. Bitbucket issue support is not invented.

CI run provider, My Work queue, thread-specific APIs, notification polling
and feature-specific account/permission pickers remain separate existing
surfaces. Every issue/review mutation, consent and auth path is unchanged.
Synthetic transport checks exercise exact current query and revision behavior;
existing renderer regressions verify actual list/detail UI. No real provider
or native authentication is exercised, nor third-party Forge runtime installed.
