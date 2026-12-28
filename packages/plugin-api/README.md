# GitEverything Plugin API, declarative preview

API version 1.0.0, manifest schema version 1. This package describes the narrow
preview accepted by the host, not the complete proposed platform. No plugin
runtime, RPC transport, tool execution or third-party package registry is
exposed here. Both TypeScript types and the JSON Schema are in this directory;
the SDK validator reads the same schema and adds semantic restrictions
(including UTF-8 byte limits, publisher namespace, reserved device names,
unique IDs, nonempty contributions, exact compatibility, and duplicate JSON
keys). The Rust host remains the installation authority.

The preview version range subset is exact stable `x.y.z`, caret
`^x.y.z`, or bounded `>=x.y.z <x.y.z`. Numeric components are u32; wildcard,
tilde, prerelease ranges, and OR ranges are not accepted. The actual host
version may have a preview suffix; compatibility evaluates its numeric core.
The API version is independent from the host version.

Permission names describe requests, **not grants**. This preview does not
grant capabilities, and any requested capability prevents enablement. The
only supported contributions are inert review prompt profiles and static
host-owned Repo dashboard text. Neither executes a command; no live Git,
Forge, AI, process or network access is available through SDK validation.

The native preview summary includes its exact package SHA-256 digest, normalized
contribution arrays, and the source `local-directory`. That digest is emitted
by the Rust host, not generated or trusted by the SDK. Preview compatibility
uses the source Cargo engine version (0.14.0 in this checkout), independently
of the preview installer bundle version.

The schema also accepts dedicated manifest schemaVersion 2 inert Harness
descriptors. A descriptor has exactly one `contributes.agentAdapters` entry,
no permissions or other contributions, and runtime `declarative`.
`SCHEMA_VERSION` remains the ordinary v1 default;
`HARNESS_DESCRIPTOR_SCHEMA_VERSION` identifies the separate metadata-only
format. See the SDK README and the committed example. The declared profile
digest, provider version and capability labels do not prove availability,
authentication, pairing or execution authorization.
