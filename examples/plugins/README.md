# Declarative preview examples

- `review-skill-pack/`: an inline review prompt profile only. It is not a
  runnable agent, AI session, or imported executable Skill.
- `repo-dashboard/`: host-renderable, static dashboard text. Live branch,
  Worktree and CI information is explicitly unavailable.

Validate each directory separately with the local CLI. Neither example
requests permissions, declares runtime entry points, or auto-activates.
These examples are development data, not public marketplace packages.

- `mywork-dashboard`: permission-free static information in the `myWork.queue` slot, alongside (not replacing) the existing Work Queues. Requires a host preview supporting that slot; no live work/account/repository data, actions or code.
