# Preview compatibility for passive slot packages

Packages declaring any of the newer static Repo/MR/My Work placement slots
are stored only in the isolated `extensions-passive-slots-v1/registry.json`
(schema 3). The older Preview's `extensions-v1/registry.json` is not migrated,
rewritten, or injected with an unsupported manifest. Older Preview versions
will continue to see their own compatible packages; new slot packages become
visible again when returning to a supporting Preview. Stable profile isolation
is unchanged.

The isolated store persists exact immutable snapshot bytes, source lock, and
content identity, always disabled. Enable is process-local and tied to the
current app version and held, immutable file identities/digests for both
registries. Restart, registry mutation, older-client rewrite, Developer Mode
exit, or version change revokes it. This deliberately requires fresh consent
instead of restoring permissions across downgrade/reinstall. The shelves are
passive only; no guest capability or executable runtime is granted.

Cross-namespace updates are refused atomically, before changing either
registry; the existing snapshot remains intact. The user may explicitly
uninstall/reinstall after reviewing the replacement. The newer reader serializes
namespace mutations using the existing legacy lock first. It rejects exact ID
collisions with old declarative packages, Harness descriptors, and executable
quarantine. An older executable cannot know about the newer namespace; if it
creates a duplicate ID during downgrade, the newer reader marks that ID
conflicted and disables its contributions, while retaining unrelated old
packages. The isolated conflict is displayed separately, with exact snapshot
uninstall available. An unavailable/corrupt isolated file does not remove old
packages or silently erase the new one.

There is no automatic recovery of a manually modified or pre-isolation private
prototype that already put an unsupported slot manifest into the old registry:
that unsafe profile is explicitly rejected. This compatibility boundary must
ship before the new-slot manifest support is exposed in a public Preview.
