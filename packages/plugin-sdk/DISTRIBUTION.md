# GitEverything Extension SDK / CLI distribution

**Version:** 1.0.0-preview.2 (SDK preview API). This developer artifact is not GitEverything's signed App installer, an OS sandbox guarantee, or evidence of real Pi/OpenCode provider authentication.

## Official download

The canonical [GitEverything Plugin Worker and SDK workflow](https://github.com/flowforever/GitEverything/actions/workflows/plugin-worker-tests.yml) produces a versioned SDK artifact after a successful **master** run. Open that run's Artifacts and download the entry whose name begins with `SDK-verified-master-1.0.0-preview.2-`; compare its full source SHA, tree SHA and run number against `sdk-distribution.json`. A `SDK-candidate-pr-` artifact is for review only, not an official master distribution.

The workflow records the SDK, standalone API and developer CLI tarballs (all version `1.0.0-preview.2`) and three inert example packages. It records the actual exact tarballs, SHA-256 and npm-compatible SHA-512 SRI, full member hashes, and the result of installing those same tarball files offline. It uses the existing GitHub Actions artifact channel (retention 90 days), not the App's updater release, which has a separate signed asset set. Permanent public SDK GitHub Release assets may be promoted separately after approval; this workflow never publishes a GitHub release or to npm. The package remains `private: true` to prevent unintended registry publication. A GitHub login may be needed for the artifact download.

The owner can also dispatch the existing workflow on **master**, specifying the exact source SHA, source tree SHA and SDK version. That mode runs the SDK artifact job only, not Rust Worker/App builds. Wrong scope/source/version fails closed.

## Verify and install

Extract the downloaded GitHub artifact archive into an empty directory. In that directory, verify all raw tarballs against both hashes in the manifest:

```bash
node --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const proof = JSON.parse(readFileSync('sdk-distribution.json'));
assert.equal(proof.channel, 'verified-master');
assert.equal(proof.sdkVersion, '1.0.0-preview.2');
assert.equal(proof.smoke.actualOfflineNpmInstall, true);
for (const artifact of proof.artifacts) {
  assert.match(artifact.filename, /^giteverything-[A-Za-z0-9._-]+\.tgz$/);
  const bytes = readFileSync(artifact.filename);
  assert.equal(bytes.length, artifact.size);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), artifact.sha256);
  assert.equal('sha512-' + createHash('sha512').update(bytes).digest('base64'), artifact.integrity);
}
console.log('Exact SDK artifact bytes verified');
JS
```

Create a fresh developer project and install the **verified local tarball** rather than resolving an unknown npm registry package:

```bash
npm init --yes
npm install --offline --ignore-scripts --no-audit --no-fund ./giteverything-plugin-sdk-1.0.0-preview.2.tgz ./giteverything-plugin-api-1.0.0-preview.2.tgz ./giteverything-plugin-cli-1.0.0-preview.2.tgz
```

If installing from another directory, provide the path to that verified tarball. The SDK, API and CLI packages are dependency-free, and the CLI includes its exact reviewed private SDK/API source closure. Node and TypeScript must meet the repository toolchain versions. For a complete synthetic smoke, install the other three verified local example tarballs as well; their filenames and hashes are in the same manifest. These examples are inert declarative packages.

## SDK examples

```js
import { encodeUserModeHostOperation } from '@giteverything/plugin-sdk/user-mode-host';
const request = encodeUserModeHostOperation({ op: 'context' });
console.log(new TextDecoder().decode(request)); // typed request bytes, not permission
```

```js
import { createCapabilityClient } from '@giteverything/plugin-sdk/capability-services';
// Pass only your actual GitEverything-approved native host transport.
// No arbitrary endpoint, provider identifier, or implicit capability grant.
```

The package exports typed declarations for every SDK entry. The files `examples/distribution-smoke.mjs` and `examples/distribution-smoke.mts` inside the installed SDK are the exact offline consumer smoke sources used by CI. Copy them into a developer project containing the verified SDK/example packages; the JavaScript smoke arguments are the App source version and SDK version, and TypeScript runs in strict NodeNext mode. SDK validation and request encoding do not themselves enable an Extension, bind a provider, or grant platform permissions.

## Developer CLI

After installing the exact tarballs, the `ge-plugin` CLI can create and check an inert package in your own new local directory:

```bash
./node_modules/.bin/ge-plugin init example.dashboard --template structured-dashboard --directory ./dashboard
./node_modules/.bin/ge-plugin validate ./dashboard --app-version 0.15.111
./node_modules/.bin/ge-plugin test ./dashboard --app-version 0.15.111
./node_modules/.bin/ge-plugin pack ./dashboard --app-version 0.15.111 --out ./dashboard.geplugin
```

Use the actual compatible App version you are targeting; the sample value identifies the existing formal baseline, not a new native release. The CLI writes only the explicit new directory/archive; `test` is an offline contract check, not runtime execution. On Windows, use `node_modules\\.bin\\ge-plugin.cmd`.

The SDK also ships the separate Harness status CLI:

```bash
./node_modules/.bin/ge-harness-release status pi 1.12.0
```

On Windows, invoke `node_modules\.bin\ge-harness-release.cmd status pi 1.12.0`. This command reports provider capability status and deliberately returns unverified/false for actual provider interoperability and release eligibility. The `prepare` and `verify` commands accept an explicit offline dossier directory; they never fetch a provider account, execute an adapter, acquire signing credentials, or authorize native execution. See the SDK's Harness documentation.

A separate version promotion and public distribution decision is required for npm registry publishing. An authenticated npm organization/account is not presumed. SDK Preview and real packaged runtime evidence remain separate.
