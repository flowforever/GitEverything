# My Work Dashboard

A permission-free declarative example in the host's `myWork.queue` slot. Install and explicitly enable this package in a compatible preview, then use **Extension dashboards** beside Work Queues to view or hide its static guide. Existing MR/PR, To-do, Issues and custom queues remain unchanged.

The data is author-written text only. It does not read live account, repository, Git, MR, issue or CI information, run code, register a command or request permissions. Older hosts without this contribution location reject the manifest.

**Preview downgrade:** An older Preview using the same extension profile cannot validate an installed `myWork.queue` manifest. Its v1 registry validates all installed snapshots and may make the entire declarative extension list unavailable. This fails closed; it is not supported rollback compatibility. Use an isolated profile for older Preview versions, or explicitly uninstall new-slot packages in the newer Preview before downgrading. Stable and experimental Preview profiles remain separate. Shared-profile downgrade preserving existing extensions is a separate stable-release prerequisite.
