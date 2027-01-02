# Bounded project YAML decoder

This is a shared, data-only primitive tree decoder for static project discovery
and Node package dependency resolution. It advances the preceding pure Node
stage's explicit raw pnpm YAML gap, but does not register a runtime provider or
replace the current MR navigation engine. The scanner and resolver must use
one host-scoped decoder, rather than separate permissive YAML parsers.

`decodeSafeProjectYaml(text)` returns `parsed` with a JSON-like primitive
value, or `invalid`, `unsupported`, or `capped` with a typed reason. It uses
the pinned existing YAML library version 2.9.1 and a strict YAML 1.2 core AST.
No `toJS`, dynamic callbacks, tag constructors, merge expansion, or executable
project configuration: aliases, anchors, explicit tags, merge keys, complex
keys, duplicate mapping keys, malformed/multi-document input, unsupported
versions and unsafe numeric values fail closed. Maps have null prototypes.
Bound input, AST node count/depth and scalar/key size; the host also owns
overall resource/deadline/cancellable worker execution.

`resolvePnpmLockText(text, issuer, dependency)` decodes raw YAML, then invokes
the independently tested pure pnpm v9 metadata locator. Unsupported/malformed
data does not fall back to another lock/project/issuer. The actual artifact,
source revision, recorded peer context, realpath boundary and provenance are
still checked by the future host adapter. Pnpm v6 and other lock formats
remain explicitly unsupported. Navigation does not install dependencies,
evaluate package code, run project commands or mutate a worktree; intentional
user task execution remains a separate feature.

The direct dependency and root lock importer are intentionally minimal.
`yaml@2.9.1` already exists in both package and snapshot metadata, so no
unrelated dependency resolution is introduced. The existing integrity entry
is retained unchanged. Tests use the already-installed exact package and
exercise real source decoder code, including the actual repository lock
with the pinned direct dependency, plus deterministic peer-version fixtures.
No package install, App build, native execution or historical E2E credit.
