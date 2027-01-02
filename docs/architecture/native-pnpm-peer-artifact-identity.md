# Native exact pnpm peer variant artifact identity

Supersedes initial non-peer-only installed package resolver, retaining the
explicit native exact package-folder consent and hardlink source proof.
Current checkout pnpm v9 lock format: exact importer specifier/reference and
full package snapshot locator, base registry package/version. A peer variant
also requires native read-only actual local node_modules/.modules.yaml
(isolated layout version 5, concrete pnpm version, actual virtual store
directory and maximum filename length), held same-checkout virtual-store
lock.yaml proving the exact same importer specifier/reference and package
snapshot. Both installed metadata file identities and hashes are retained
alongside current issuer, manifest and lock proof, re-read at grant/read.
Compute the exact expected store leaf from the full peer locator; the actual
one importer package symlink/junction must match this exact native path. No
same-name/version match, basename guessing, symlink walk or arbitrary store
search. The native file/folder picker still approves only exact package root.
No package code, PnP loader, manager, network, download, installation or
checkout. Actual file source identity remains SHA-256.

Version-specific known pnpm filename format:
- v9 uses peer parentheses/separator encoding and historical MD5/RFC4648
  lower-case base32 truncation compatibility (filename mapping only,
  not security trust).
- v10 uses identical encoded registry locator and SHA-256 first 32 hex
  characters if over the installed max length or mixed case.
- v11.25.0 actual locally installed bundled implementation has same SHA-256
  short-hash rule; other v11 versions fail closed until separately verified.
- Nested peer suffixes and already encoded peer graph tokens are supported
  for bounded ASCII registry refs. Alias/link/nonregistry/patch_hash and
  ambiguous/missing installed layout, external peer store lock, hoisted/PnP
  pnpm layout remain explicitly unavailable. Native package grant is not
  permission to read arbitrary external store metadata; local installed lock
  must be in this exact registered checkout. No malicious-same-user or atomic
  filesystem guarantee.

Primary references:
- [pnpm v9.15.9 dependency path](https://raw.githubusercontent.com/pnpm/pnpm/v9.15.9/packages/dependency-path/src/index.ts)
- [pnpm v9.15.9 base32 filename hash](https://raw.githubusercontent.com/pnpm/pnpm/v9.15.9/packages/crypto.base32-hash/src/index.ts)
- [pnpm v10.26.0 dependency path](https://raw.githubusercontent.com/pnpm/pnpm/v10.26.0/packages/dependency-path/src/index.ts)
- [pnpm v10.26.0 SHA filename hash](https://raw.githubusercontent.com/pnpm/pnpm/v10.26.0/crypto/hash/src/index.ts)
- [pnpm v10.26.0 installed modules metadata](https://raw.githubusercontent.com/pnpm/pnpm/v10.26.0/pkg-manager/modules-yaml/src/index.ts)

Actual independent local data-only proof on already-installed pnpm 11.25.0
isolated layout5: current root and installed .pnpm/lock.yaml importer rows,
actual link via readlink and package.json manifest. All 30/30 direct peer
variants tested matched computed exact store paths and package identities;
6 hashed and 21 nested, zero mismatches. No package code executed or install;
this is not compiled Rust/UI proof. 6 source/decoder assertions passed. Native
fixture authored with two same-version peer variants and wrong actual link/
stale installed-lock rejection; MD5/SHA compatibility vectors authored and
independently calculated in local Node crypto. Native Rust unavailable here,
no actual CI/native admission or historical E2E credit.
