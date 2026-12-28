// Download only two exact public stable releases and verify immutable size,
// digest, BUILD.json identity and its own digests before executing a package.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";

export const installers = {
  linux: "GitDesktop-Flowforever-linux-x86_64.AppImage",
  windows: "GitDesktop-Flowforever-windows-x86_64.exe",
  macos: "GitDesktop-Flowforever-macos-universal.dmg",
};

export function validateReleasePins(pins, manifest) {
  assert.equal(pins.schemaVersion, 1);
  assert.equal(pins.repository, "flowforever/GitEverything");
  assert.equal(pins.repositoryId, 1460836179);
  assert.equal(pins.baseline.tag, manifest.release_tag);
  assert.equal(pins.baseline.commit, manifest.release_sha);
  assert.deepEqual(pins.baseline.assets, manifest.package_digests);
  const expected = [
    "BUILD.json",
    "fork-stable.json",
    ...Object.values(installers).flatMap((x) => [x, x + ".sig"]),
  ].sort();
  for (const release of [pins.previous, pins.baseline]) {
    assert.match(release.version, /^0\.15\.\d+$/);
    assert.equal(release.tag, "fork-v" + release.version);
    assert.match(release.commit, /^[a-f0-9]{40}$/);
    assert.deepEqual(release.assets.map((a) => a.name).sort(), expected);
    for (const a of release.assets) {
      assert.ok(
        Number.isSafeInteger(a.bytes) &&
          a.bytes > 0 &&
          a.bytes <= 200 * 1024 * 1024,
      );
      assert.match(a.digest, /^sha256:[a-f0-9]{64}$/);
    }
  }
  assert.equal(pins.previous.version, "0.15.110");
  assert.equal(pins.baseline.version, "0.15.111");
  assert.notEqual(pins.previous.commit, pins.baseline.commit);
}

export function validateBuild(build, release) {
  assert.equal(build.commit, release.commit);
  assert.equal(build.version, release.version);
  for (const a of release.assets.filter((x) => x.name !== "BUILD.json"))
    assert.equal(build.files[a.name], a.digest.slice("sha256:".length));
  assert.equal(Object.keys(build.files).length, release.assets.length - 1);
}

export function checkDownloadUrl(url) {
  const u = new URL(url);
  assert.equal(u.protocol, "https:");
  assert.ok(!u.username && !u.password && !u.port);
  assert.ok(
    [
      "github.com",
      "release-assets.githubusercontent.com",
      "objects.githubusercontent.com",
    ].includes(u.hostname),
    "Unexpected asset redirect host",
  );
  return u;
}
export async function fetchAsset(release, asset, dest) {
  let url = checkDownloadUrl(
    "https://github.com/flowforever/GitEverything/releases/download/" +
      release.tag +
      "/" +
      asset.name,
  );
  let response;
  for (let i = 0; i < 6; i++) {
    response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(180000),
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get("location");
    assert.ok(location, "Redirect lacks location");
    await response.body?.cancel();
    url = checkDownloadUrl(new URL(location, url));
  }
  assert.equal(response.status, 200);
  assert.ok(response.body);
  const partial = dest + ".partial";
  let size = 0;
  const hash = createHash("sha256");
  try {
    await pipeline(
      Readable.fromWeb(response.body),
      new Transform({
        transform(chunk, _enc, callback) {
          size += chunk.length;
          if (size > asset.bytes)
            return callback(new Error("Asset larger than pinned size"));
          hash.update(chunk);
          callback(null, chunk);
        },
      }),
      createWriteStream(partial, { flags: "wx", mode: 0o600 }),
    );
    assert.equal(size, asset.bytes);
    assert.equal("sha256:" + hash.digest("hex"), asset.digest);
    await rename(partial, dest);
    return { name: asset.name, bytes: size, digest: asset.digest };
  } catch (e) {
    await rm(partial, { force: true });
    throw e;
  }
}
async function main() {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  const platform = process.argv[2];
  assert.ok(Object.hasOwn(installers, platform));
  assert.equal(
    { linux: "Linux", windows: "Windows", macos: "macOS" }[platform],
    process.env.RUNNER_OS,
  );
  const dir = path.resolve(process.env.GE_PACKAGED_DIR);
  assert.ok(dir.startsWith(path.resolve(process.env.RUNNER_TEMP) + path.sep));
  const pins = JSON.parse(
    await readFile("test/e2e/packaged/releases.json", "utf8"),
  );
  const manifest = JSON.parse(
    await readFile("docs/quality/baseline/manifest.json", "utf8"),
  );
  validateReleasePins(pins, manifest);
  await mkdir(dir, { recursive: false });
  const report = [];
  for (const release of [pins.previous, pins.baseline]) {
    const out = path.join(dir, release.version);
    await mkdir(out);
    const subset = release.assets.filter((x) =>
      [
        "BUILD.json",
        "fork-stable.json",
        installers[platform],
        installers[platform] + ".sig",
      ].includes(x.name),
    );
    const assets = [];
    for (const asset of subset)
      assets.push(await fetchAsset(release, asset, path.join(out, asset.name)));
    const build = JSON.parse(
      await readFile(path.join(out, "BUILD.json"), "utf8"),
    );
    validateBuild(build, release);
    report.push({
      version: release.version,
      tag: release.tag,
      commit: release.commit,
      buildIdentityVerified: true,
      assets,
    });
  }
  // No independent cryptographic updater signature claim: these exact
  // downloaded bytes are matched to published digest and release proof.
  console.log(
    JSON.stringify(
      {
        platform,
        releases: report,
        scope:
          "Pinned public release bytes and BUILD identity only. Runtime and installed verification separate.",
      },
      null,
      2,
    ),
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  await main();
