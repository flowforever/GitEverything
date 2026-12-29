"""Stable updater configuration and source guard contract; not crypto or install."""
import json
import pathlib
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


class UpdaterSourceContract(unittest.TestCase):
    def test_GE_CONTRACT_NAT004_version_bound_signatures_and_exact_handoff_guard(self):
        # Call the actual frozen config generator, with deliberately inert
        # synthetic public-key text. No release signing key, network, package,
        # download, signature verification or installer is involved.
        program = """
import { configFor, endpoint, identifier } from "./.github/scripts/fork-stable-release.mjs";
const synthetic = Buffer.from("untrusted comment: minisign public key for a synthetic test\\n").toString("base64");
const result = Object.fromEntries(["linux","windows","macos"].map(platform => {
  const config = configFor("0.15.111", synthetic, platform);
  return [platform, {id:config.identifier, version:config.version,
    endpoint:config.plugins.updater.endpoints, keyMatches:config.plugins.updater.pubkey===synthetic,
    requireSignedVersion:config.plugins.updater.requireSignedVersion}];
}));
console.log(JSON.stringify({endpoint, identifier, result}));
"""
        result = json.loads(subprocess.check_output(
            ["node", "--input-type=module", "-e", program], cwd=ROOT, timeout=15,
            text=True,
        ))
        self.assertEqual(result["identifier"], "io.github.flowforever.gitdesktop")
        self.assertTrue(result["endpoint"].startswith("https://github.com/"))
        expected = {"id": result["identifier"], "version": "0.15.111",
                    "endpoint": [result["endpoint"]], "keyMatches": True,
                    "requireSignedVersion": True}
        self.assertEqual(result["result"], dict.fromkeys(("linux","windows","macos"), expected))

        # The native DMG preparation code refuses wrong app identity and
        # absent version-bound signature configuration before checking; exact
        # displayed version and known expected asset before actual download;
        # only then writes a quarantine-marked local artifact. Static source
        # ordering is not actual cryptographic verification.
        source = (ROOT/"src-tauri/src/preview_update.rs").read_text()
        body = source.split("async fn prepare_disk_image<R: Runtime>(", 1)[1].split("#[cfg(test)]", 1)[0]
        tokens = [
            "![PRODUCTION, STAGING, FORK_STABLE_IDENTIFIER].contains",
            'updater["requireSignedVersion"].as_bool() != Some(true)',
            "let update = builder",
            "if update.version != version",
            "!expected_asset(&config.identifier, endpoint, &update.download_url, version)",
            "let bytes = update.download(",
            "disk_image.write_all(&bytes)",
            "com.apple.quarantine",
        ]
        offsets = [body.index(token) for token in tokens]
        self.assertEqual(offsets, sorted(set(offsets)))


if __name__ == "__main__":
    unittest.main(verbosity=2)
