"""Independent actual #175 raw replay / targeted anti-false-pass tests.

Without the authenticated ZIP, only local static policy tests run. No fixture
can create a real result, and no Mac/physical claim is made by this test file.
"""
import importlib.util
import io
import json
import os
from pathlib import Path
import unittest
import zipfile

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("macdelivery", HERE / "e2e-signed-macos-delivery-historical.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
MANIFEST = m.ROOT / "test/e2e/catalog/historical-signed-macos-delivery-proof.json"


class FixedPolicy(unittest.TestCase):
    def test_candidate_policy_and_exact_proof_digest(self):
        self.assertEqual(m.sha(MANIFEST.read_bytes()), "92ad3eecccb376901f7769540a3f5e565115b3e68ddc379dfe0cb85e86735602")
        doc = m.parse(MANIFEST.read_bytes())
        self.assertIs(doc["caseAdmitted"], False)
        self.assertEqual(doc["signedCoreDenominator"], 27)
        self.assertEqual(len(doc["eligible"]), 1)
        self.assertEqual((doc["eligible"][0]["coreId"], doc["eligible"][0]["platform"]),
                         ("delivery-install-launch-remove", "macos"))
        self.assertEqual(doc["rawArtifact"], {"jobId": m.JOB, "artifactId": m.ARTIFACT,
                                              "size": m.SIZE, "sha256": m.DIGEST})
        self.assertEqual(doc["producerArtifact"], {"run": m.s.RUN, "jobId": m.P_JOB,
                "artifactId": m.P_ART, "size": m.P_SIZE, "sha256": m.P_DIGEST})

    def test_exact_json_types(self):
        self.assertFalse(m.exact_json({"wait": False}, {"wait": 0}))
        self.assertFalse(m.exact_json({"retired": 1}, {"retired": True}))
        self.assertTrue(m.exact_json({"retired": True, "wait": 0}, {"wait": 0, "retired": True}))


@unittest.skipUnless(os.environ.get("GE_SIGNED175_RAW"), "exact authenticated #175 raw ZIP required")
class ActualRawTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = Path(os.environ["GE_SIGNED175_RAW"]).read_bytes()
        cls.prior = m.s.prior_proof(m.ROOT / "docs/quality/baseline/evidence/historical-signature-proof-015110-015111")

    def changed(self, name, mutate):
        with zipfile.ZipFile(io.BytesIO(self.raw)) as z:
            doc = json.loads(z.read(name))
            mutate(doc)
            result = io.BytesIO()
            with zipfile.ZipFile(result, "w", zipfile.ZIP_DEFLATED) as out:
                for filename in z.namelist():
                    out.writestr(filename, json.dumps(doc).encode() if filename == name else z.read(filename))
        return zipfile.ZipFile(io.BytesIO(result.getvalue()))

    def test_actual_raw_matches_immutable_manifest(self):
        self.assertEqual(m.verify_raw(self.raw, self.prior), m.parse(MANIFEST.read_bytes()))
        m.h.local_source(m.ROOT, m.HEAD, m.TREE, allow_docs=True)
        m.h.local_source(m.ROOT, m.s.HEAD, m.s.TREE, allow_docs=True)

    def test_raw_checksum_size_and_membership_fail_closed(self):
        with self.assertRaises(ValueError):
            m.verify_raw(self.raw + b"x", self.prior)
        with self.changed("delivery-process-exit.json", lambda d: d.update(waitStatus=1)) as z:
            with self.assertRaises(ValueError):
                m.verify_semantics(z)

    def test_reject_abnormal_or_forced_wait_and_unretired_process(self):
        for field, value in (("waitStatus", -15), ("waitStatus", 143), ("waitStatus", False),
                             ("cleanupSignalUsed", True), ("gitUnchanged", False)):
            with self.subTest(field=field, value=value), self.changed(
                "delivery-process-exit.json", lambda d: d.update({field: value})) as z:
                with self.assertRaises(ValueError):
                    m.verify_semantics(z)
        for k in ("pidAbsent", "runningApplicationAbsent", "exactBundleNotRunning",
                  "windowAbsent", "windowServerAvailable"):
            with self.subTest(retirement=k), self.changed("delivery-process-exit.json",
                     lambda d: d["retired"].update({k: False})) as z:
                with self.assertRaises(ValueError):
                    m.verify_semantics(z)
        with self.changed("delivery-process-exit.json", lambda d: d["retired"].update(pid=4474)) as z:
            with self.assertRaises(ValueError):
                m.verify_semantics(z)

    def test_reject_wrong_target_key_or_native_permission_or_global_input(self):
        for field, value in (("operation", "SIGTERM"), ("signalSent", True), ("permissionsChanged", True),
                             ("globalInputPosted", True), ("foregroundVerified", False), ("eventExistingGrant", False),
                             ("accessibilityExistingGrant", False), ("pid", 4474), ("window", 75),
                             ("bundle", "/elsewhere"), ("binary", "/elsewhere")):
            with self.subTest(field=field), self.changed("delivery-native-quit.json",
                      lambda d: d.update({field: value})) as z:
                with self.assertRaises(ValueError):
                    m.verify_semantics(z)

    def test_reject_screenshot_or_accessibility_or_install_mismatch(self):
        for mutate in (lambda d: d["ready"].update(label="Other"), lambda d: d["ready"].update(role="AXButton"),
                       lambda d: d["ready"].update(existingGrant=1), lambda d: d.update(foregroundVerified=False),
                       lambda d: d["screenshot"].update(sha256="0"*64), lambda d: d.update(pid=1)):
            with self.changed("delivery-window.json", mutate) as z:
                with self.assertRaises(ValueError):
                    m.verify_semantics(z)
        for key in ("actualMountReadOnly", "localCodeSignVerified", "mountDetachedAfterCopy",
                    "profileAbsentBefore", "systemInstallAbsentBefore"):
            with self.changed("delivery-installed.json", lambda d: d.update({key: False})) as z:
                with self.assertRaises(ValueError):
                    m.verify_semantics(z)
        with self.changed("delivery-installed.json", lambda d: d["actualGitBefore"].update(index="wrong")) as z:
            with self.assertRaises(ValueError):
                m.verify_semantics(z)

    def test_reject_any_missing_removal_fact_and_duplicate_or_partial_marker(self):
        for key in m.REMOVAL:
            with self.subTest(removal=key), self.changed("delivery-removal.json", lambda d: d.update({key: False})) as z:
                with self.assertRaises(ValueError):
                    m.verify_semantics(z)
        for mutate in (lambda d: d.update(baselineAdmission=True), lambda d: d.update(sourceSha="0"*40),
                       lambda d: d["checks"].pop(), lambda d: d["checks"].append(d["checks"][0])):
            with self.changed("external-ui-report.json", mutate) as z:
                with self.assertRaises(ValueError):
                    m.verify_semantics(z)

    def test_reject_wrong_signed_current_provenance_and_wrong_package(self):
        for name, mutate in (
            ("producer-artifact-provenance.json", lambda d: d.update(caseResultsReused=True)),
            ("producer-artifact-provenance.json", lambda d: d["producer"].update(artifactId=1)),
            ("producer-artifact-provenance.json", lambda d: d.update(consumerSignatureReverified=False)),
            ("updater-signature-verification.json", lambda d: d.update(githubRunId="1")),
            ("native-ui-package-proof.json", lambda d: d.update(version="0.15.110")),
            ("native-ui-package-proof.json", lambda d: d["asset"].update(digest="sha256:"+"0"*64)),
        ):
            with self.changed(name, mutate) as z:
                with self.assertRaises(ValueError):
                    m.verify_cryptography(z, self.prior)


if __name__ == "__main__":
    unittest.main()
