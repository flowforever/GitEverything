# Built-in desktop launcher providers

The editor and terminal fixed internal contributions own the existing four
discovery/launch IPC routes through the Core desktop API façade. Existing
Settings, Repository Tools/menu/list, selected file, Review checkout and
session/worktree callers retain their same explicit user action, chosen
program, exact target path and terminal kind/template. Missing editor still
falls back to Core's safe default open; container session host terminal stays
hidden. These internal providers do not expose a new plugin-to-process API.

The adapter neither parses shell text nor joins/escapes target paths; the
existing native launcher owns exact argv construction, directory checks,
Windows shim escaping, macOS bundle launch and scrubbed child environment.
No new shell, permissions, IPC, process environment, host program discovery
or manifest-selected executable is introduced. Existing typed native errors
propagate to the original host UI. Installed external plugins cannot invoke
or replace these providers.

Synthetic transport and actual renderer tests exercise repository tools,
session isolation/selection and default/error parity. No real external
program is started by the tests; actual OS security/argv behavior remains
the existing native contract and requires its independent native regression.
