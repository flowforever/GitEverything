# ge-plugin CLI, offline developer preview

Run with Node.js 24 from the checkout; no package manager or network required.

```bash
node packages/plugin-cli/cli.mjs init company.review --template review-skill --directory ./company-review
node packages/plugin-cli/cli.mjs validate ./company-review --app-version 0.15.111
node packages/plugin-cli/cli.mjs validate examples/plugins/repo-dashboard --app-version 0.15.111
node packages/plugin-cli/cli.mjs init company.work --template mywork-dashboard --directory ./company-work
node packages/plugin-cli/cli.mjs validate examples/plugins/mywork-dashboard --app-version 0.15.111
node packages/plugin-cli/cli.mjs init company.structure --template structured-dashboard --directory ./company-structure
node packages/plugin-cli/cli.mjs validate examples/plugins/structured-dashboard --app-version 0.15.111
node packages/plugin-cli/cli.mjs pack ./company-structure --app-version 0.15.111 --out ./company-structure-1.0.0.geplugin
node --test packages/plugin-cli/cli.test.mjs
```

The CLI creates an inert manifest in a **new directory**, never overwrites
existing work, and validates explicit local packages containing manifest.json,
optional README.md and one LICENSE/LICENSE.txt. It rejects unsupported files,
links, executable files, malformed UTF-8, unexpected manifest fields, excessive
sizes, unrecognized requested permissions and incompatible engines. Its
checks are advisory; the host must independently validate immutable snapshots.

`ge-plugin pack <directory> --app-version <version> --out <new.geplugin>`
takes the exact validated UTF-8 bytes, including optional README and one
LICENSE/LICENSE.txt, and writes a deterministic uncompressed ZIP32
(`manifest.json` plus those documentation files only). It uses fixed
timestamps and non-executable regular-file modes; no hidden files, code,
links, archive directories, or arbitrary resources are included. The output
must be a new file outside the source directory, with an existing canonical
parent directory. No existing files are overwritten. A failed exclusive write
may leave a new incomplete output without a success receipt; the CLI does not
automatically delete or overwrite it. Identical input bytes
produce identical archive bytes and SHA-256. The JSON receipt includes the
archive SHA-256 and the same content digest used by the immutable source
resolver. Package size, manifest compatibility, exact file identity and
the existing strict archive parser are checked before a successful receipt.

The resulting unsigned `.geplugin` is suitable as an inert artifact for the
existing GitHub Release asset acquisition format. The app still resolves
immutable source metadata independently, validates package bytes, installs
only with explicit consent, and starts disabled. Generating the archive
does not establish publisher trust, issue permissions, publish an asset, or
enable a plugin. Schema v2 Harness descriptors remain metadata-only and
not enable-eligible. No direct local archive installation is implied by this
CLI command. Current declarative packages only: WASM/component/assets and
signed catalog packaging are not supported here.

No command installs or runs anything. No sign/dev/publish, GitHub/npm source
resolution in this CLI, WASM execution, trusted native adapter or live
dashboard/AI access is implemented in this preview. Unsupported commands
exit nonzero rather than simulate execution. Examples are synthetic data.
