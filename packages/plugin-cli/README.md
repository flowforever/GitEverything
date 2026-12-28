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
node --test packages/plugin-cli/cli.test.mjs
```

The CLI creates an inert manifest in a **new directory**, never overwrites
existing work, and validates explicit local packages containing manifest.json,
optional README.md and one LICENSE/LICENSE.txt. It rejects unsupported files,
links, executable files, malformed UTF-8, unexpected manifest fields, excessive
sizes, unrecognized requested permissions and incompatible engines. Its
checks are advisory; the host must independently validate immutable snapshots.

Neither CLI command installs or runs anything. No pack/sign/dev/publish,
GitHub/npm source resolution, WASM execution, trusted native adapter or live
dashboard/AI access is implemented in this preview. Unsupported commands
exit nonzero rather than simulate execution. Examples are synthetic data.
