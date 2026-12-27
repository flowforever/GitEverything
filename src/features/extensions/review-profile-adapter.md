# Host review profile parity

The existing Review Quick Run local MR suggestion and opted-in saved checklists
now use the same host draft projection as an immutable extension review profile.
The built-in IDs are internal host declarations, not installed packages, and
remain available when Developer Mode is off, the registry fails, or all
extensions are removed. Existing prompt text, localization, feedback preference,
recency ordering, editable UI, saves and explicit Run semantics are preserved.
No extra permission, runtime execution, provider traffic, repository read, or
storage migration is introduced by selecting a profile.

An external profile is still derived only from the authoritative enabled
zero-permission registry, and choosing it merely creates an editable text draft.
Before an explicit Run, the host revalidates the package version/digest and
checks that the exact repo/lens/MR/comparison/head and selected provider context
still match the selected profile. A retained component cannot run an old
asynchronous result after a context switch. No in-memory scope or profile text
is added to diagnostics.

This is a migration of read-only prompt selection, not of AI execution.
Installed CLI skills, saved prompt persistence/history, prompt-generation AI,
existing Codex and other providers, and the review session engine remain the
original host implementations. Repository dashboards remain static declarative
content already mounted by the host. No third-party plugin can access personal
review habits, invoke the provider, or perform Git/Forge operations through this
adapter.
