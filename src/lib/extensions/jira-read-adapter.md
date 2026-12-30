# Built-in Jira read provider

The trusted built-in `ge.jira` now contributes repository Jira queue and issue
detail reads, review issue previews and account-scoped project catalog reads.
The existing queue/detail hooks and Review hover use this adapter directly;
account-scoped catalog resolution uses the same provider.

Core still resolves the repository/link, chooses the current site/project and
credential revision, owns cache identity, native IPC, permission probes, and
all account/keychain operations. Every adapter read uses the original
pre/post-I/O credential fence; the provider returns the unchanged typed
native DTO, including resolved agile fields. There is no separate plugin
cache, native credential, arbitrary URL or network request, field schema
override, or writable provider callback. Review preview stays lazy and the
existing HTML sanitizer, browser links, stale-catalog/account fallback,
query keys, mutation invalidation and user-mediated write actions are unchanged.

This is an internal built-in host contribution, not a third-party Jira runtime.
Jira write/consent flows, MR linked-chip drafting probes, project picker, full
provider field-map customization and real account integration remain outside
this migration. The adapter cannot be registered or replaced by a manifest,
and does not grant any external plugin Jira access.
