import hashlib
import importlib.util
import io
from pathlib import Path
import tempfile
import unittest
import warnings
import zipfile

spec = importlib.util.spec_from_file_location("unpack", Path(__file__).with_name("e2e-renderer-shard-unpack.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def archive(entries):
    content = io.BytesIO()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        with zipfile.ZipFile(content, "w") as z:
            for name, body in entries:
                z.writestr(name, body)
    return content.getvalue()


class ShardUnpackTest(unittest.TestCase):
    def check(self, entries, accepted):
        data = archive(entries)
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "shard"
            digest = hashlib.sha256(data).hexdigest()
            if accepted:
                module.unpack(data, digest, out)
                self.assertEqual((out / "shard-result.json").read_text(), "{}")
                self.assertEqual((out / "nested/log").read_bytes(), b"raw")
            else:
                with self.assertRaises(ValueError):
                    module.unpack(data, digest, out)
                self.assertFalse(out.exists())

    def test_regular(self):
        self.check([("shard-result.json", "{}"), ("nested/log", "raw")], True)

    def test_duplicate_traversal_file_shadow_missing_manifest(self):
        for other in ["shard-result.json", "../outside", "/absolute", "a/../x", "a\\x", "C:/x", "shard-result.json/log"]:
            self.check([("shard-result.json", "{}"), (other, "x")], False)
        self.check([("log", "x")], False)

    def test_symlink_digest_and_stale_destination(self):
        info = zipfile.ZipInfo("link")
        info.create_system = 3
        info.external_attr = 0o120777 << 16
        self.check([("shard-result.json", "{}"), (info, "/outside")], False)
        data = archive([("shard-result.json", "{}")])
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "shard"
            with self.assertRaises(ValueError):
                module.unpack(data, "0" * 64, out)
            out.mkdir()
            with self.assertRaises(ValueError):
                module.unpack(data, hashlib.sha256(data).hexdigest(), out)


if __name__ == "__main__":
    unittest.main()
