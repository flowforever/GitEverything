# Host Repository Tasks contribution

`ge.repo-tasks` is a host-owned internal built-in. Its two existing UI
contribution surfaces are `repo.tools.tasks` and `app.palette.runTask`.
They share the personal registered task catalog and repository identity
scope, rather than independently finding and passing arbitrary task bodies to
the run store.

- Discovery is read-only. It returns only the current opted-in catalog,
  preserving the global/identity/raw-path scope policy and order. The panel
  still manages tasks outside the current repository; those are not runnable.
- A Run action receives a task ID, not a command, CWD, interpreter, body or
  new arguments. It resolves exactly one matching task from the current
  host-owned query snapshot, denies unsettled/changed identity, disabled,
  invalidated or replaced catalog, unknown or foreign task and newer user
  navigation. The palette's deferred callback is bound to the action's repo
  and interaction epoch before the dialog closes, so it cannot execute after
  switching repositories or another navigation.
- Actual confirmation and execution remain exclusively in the existing Core
  task-run state machine and terminal. File-first-run, confirmation choice,
  replacing a running task, per-run arguments and rerun semantics are unchanged.
  Existing native commands, PTY command interpretation and argument parsing,
  saved-task editor, consent and app-global delete confirmation are untouched.
  There is no new background task or automation trigger.

This is not a third-party execution API: discovery does not grant execution
authority and arbitrary manifest task bodies/callbacks cannot register here.
The task registry remains in the user's app data, never repo content.
External executable plugins need separate authenticated activation, permissions,
host broker scope and OS process isolation before a controlled public API
could be considered.

Local parity tests exercise actual Tasks panel row/menu, palette search and
Enter, actual Core pending confirmation, Cancel, ephemeral per-run argv input,
existing file-first-run and replacement gates, and denial after a catalog,
identity or repo/action change. The terminal view and OS process are deliberately
not mounted; these tests do not claim a native script execution or new package.
