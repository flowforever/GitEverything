# Declarative preview examples

- `review-skill-pack/`: an inline review prompt profile only. It is not a
  runnable agent, AI session, or imported executable Skill.
- `repo-dashboard/`: host-renderable, static dashboard text. Live branch,
  Worktree and CI information is explicitly unavailable.

Validate each directory separately with the local CLI. Neither example
requests permissions, declares runtime entry points, or auto-activates.
These examples are development data, not public marketplace packages.

- `mywork-dashboard`: permission-free static information in the `myWork.queue` slot, alongside (not replacing) the existing Work Queues. Requires a host preview supporting that slot; no live work/account/repository data, actions or code.

- `structured-dashboard`: permission-free flat typed table/progress/button ViewModel at Repo and My Work locations. Local table search/sort and explicit closed host routes only; no live data or guest runtime.

- `passive-workflow-guide`: permission-free static checklist at Repository Changes, History and Worktrees; MR Conversation, Changes and Review; and My Work Issues. Install this local folder in a Preview that supports these exact slots. No commands, live data or guest runtime.

- `markdown-stack-guide`: source-only permission-free Markdown and grouped read-only widgets in Repo, MR Review and My Work. Requires a host built with the new DSL; the delivered V5 Preview does not support these new node types.

## Packaging the private developer examples

Run `node packages/plugin-sdk/distribution.mjs --out /absolute/new/ge-sdk-dist`
from the repository root. It produces npm-compatible private tarballs for
`structured-dashboard`, `harness-descriptor` and `passive-workflow-guide`, plus the developer SDK. The
example package has only `manifest.json`, `README.md` and safe npm metadata;
`private: true`, no scripts, dependencies, binaries or execution authority.

- **Local directory:** In the appropriate isolated GitEverything Preview's
  Extensions settings, select the `examples/plugins/structured-dashboard`
  directory and review its manifest before installing; if the host supports
  these view slots, enable the declarative package and open a Repo or My Work
  view. For the Harness descriptor, use the corresponding directory; it is
  metadata only and cannot be enabled to execute an agent.
- **GitHub URL:** The corresponding directory URL pinned at an actual commit,
  e.g. `https://github.com/flowforever/GitEverything/tree/<commit>/examples/plugins/structured-dashboard`,
  can resolve via the existing source preview mechanism; it must contain only
  the allowed inert files. Use a real commit SHA, not the example placeholder.
- **npm:** The tarball metadata uses `@giteverything/example-structured-dashboard`
  (or `@giteverything/example-harness-descriptor`) at `1.0.0`. The npm-name
  installer resolves a registry package; **these private tarballs are not
  published**, so those names are only tested through a synthetic registry.
  The real local directory is the available app installation route for these
  examples. Do not send the SDK tarball to the app installer.

All paths require explicit package review/consent. Matching package bytes do
not establish publisher trust or a provider connection, and source-lock digests
remain distinct for different provenance. The tests do not exercise a real
native app installation or any external service.
