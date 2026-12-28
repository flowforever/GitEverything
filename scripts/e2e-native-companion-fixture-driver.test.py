import hashlib
import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("fixture_driver", Path(__file__).with_name("e2e-native-companion-fixture-driver.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class GuardTests(unittest.TestCase):
    def test_exact_receipt_fail_closed(self):
        r = {k: True for k in m.RECEIPT_TRUE}
        r["productionAuthority"] = False
        good = [m.RECEIPT_PREFIX + json.dumps(r)]
        self.assertEqual(m.validate_receipt(good, True), r)
        self.assertIsNone(m.validate_receipt([], False))
        for lines, allow in ((good, False), ([], True), (good * 2, True)):
            with self.assertRaises(AssertionError):
                m.validate_receipt(lines, allow)
        for key in r:
            altered = dict(r)
            altered[key] = not altered[key]
            with self.assertRaises(AssertionError):
                m.validate_receipt([m.RECEIPT_PREFIX + json.dumps(altered)], True)

    def test_duplicate_json_and_oversize_log_denied(self):
        with self.assertRaises(ValueError):
            m.strict_json('{"productionAuthority":true,"productionAuthority":false}')
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "log"
            p.write_bytes(b"x" * (1024 * 1024 + 1))
            with self.assertRaises(AssertionError):
                m.bounded_log(p)

    def test_exact_file_identity_and_digest_fail_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "fixture"
            p.write_bytes(b"synthetic")
            p.chmod(0o700)
            digest = hashlib.sha256(b"synthetic").hexdigest()
            m.exact_hash(p, digest)
            with self.assertRaises(AssertionError):
                m.exact_hash(p, "0"*64)
            other = Path(tmp) / "symlink"
            other.symlink_to(p)
            with self.assertRaises(OSError):
                m.exact_hash(other, digest)
            hard = Path(tmp) / "hardlink"
            os.link(p, hard)
            with self.assertRaises(AssertionError):
                m.exact_hash(p, digest)

    def test_private_owner_root_rejects_modes_and_symlinks(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            self.assertEqual(m.private_root(root), root)
            root.chmod(0o755)
            with self.assertRaises(AssertionError):
                m.private_root(root)
            root.chmod(0o700)
            path = root / "link"
            path.symlink_to(root, target_is_directory=True)
            with self.assertRaises(AssertionError):
                m.private_root(path)

if __name__ == "__main__":
    unittest.main()
