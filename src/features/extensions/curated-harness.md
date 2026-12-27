# OpenCode curated host catalog entry (closed)

Settings > Extensions now reads the reserved `giteverything.opencode`
descriptor from the native registry response, separately from installed
declarative packages. This is a fixed Core contribution, not an npm package,
binary selection, provider installation or execution permission.

- The native registry's transient response is authoritative about the
  **unavailable** grant. The persisted registry schema, package acquisition,
  source snapshots, Enable/Disable and Developer Mode remain unchanged.
  The reserved publisher namespace is already excluded from third-party
  manifests. Installed declarative packages cannot supply this entry.
- The closed native dispatch authorization returns no permit, even for its
  exact reserved identity. It consults existing native selection readiness;
  even if selection becomes available later it cannot authorize a launch
  without independently verified signed profile and native grant authority.
  The status receipt is never a dispatch credential.
- The Settings panel accepts only the exact closed native receipt. Missing,
  unknown, duplicate, extra-field or fabricated enabled states remain
  unavailable, including while registry freshness is being checked. It offers
  no activation or executable selection control in this build. The useful
  action opens the ordinary AI Settings page, where existing OpenCode
  configuration and ordinary host execution policy remain unchanged; this
  does not modify or save existing defaults, nor initiate an agent run.
  When AI features are hidden the navigation action is omitted.
- The next real activation must bind independently verified signed/pinned
  adapter and executable/transport identity, explicit native one-use scoped
  user consent and exact package/checkout/account/generation at dispatch and
  event publication. This must be separate from declarative Enabled. Native
  process confinement, selected binary/loader/dependency or authenticated
  local peer/account evidence remain separate prerequisites.
- Current renderer tests exercise actual Extensions Settings and ordinary AI
  Settings navigation with synthetic host status; native tests check fixed
  closed authorization and persistence/install/enable separation. No actual
  provider, credentials, external executable or package activation is tested.
