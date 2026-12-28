# Structured Dashboard

Permission-free package data in the existing `repo.tab` and `myWork.queue` slots: native searchable/sortable tables, bounded progress values, and explicit buttons opening a small allowlist of Core views. This is not a live Git/CI/MR data provider. Search and sort remain local UI state. Buttons never receive repository paths, credentials, raw command IDs beyond the closed route enum, arbitrary URLs, executable callbacks, or provider access. They recheck the fresh enabled immutable package and current host context before navigating. Install preview buttons are disabled.

This preview implements flat `table`, `progress`, and `button` nodes only. Worker-produced updates, forms, charts, custom markup/script and arbitrary actions are not available. Older Preview hosts reject this manifest; use an isolated profile or explicitly uninstall unsupported new-slot packages before downgrading.
