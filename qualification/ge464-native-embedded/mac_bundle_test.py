"""Filesystem/Info.plist checks only, no claim of locally running macOS."""
import tempfile, pathlib, plistlib, unittest
from run_fixture import prepare_mac_bundle, MAC_BUNDLE_ID, file_identity
class MacBundleTests(unittest.TestCase):
    def test_copies_exact_built_executable_and_foreground_bundle(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=pathlib.Path(tmp)
            binary=root/"ge464-native-gui-fixture"
            binary.write_bytes(b"synthetic fixture executable bytes")
            binary.chmod(0o755)
            out=prepare_mac_bundle(binary,root)
            self.assertEqual(out.read_bytes(),binary.read_bytes())
            self.assertEqual(out.stat().st_mode & 0o777,0o755)
            self.assertEqual(out.parent.name,"MacOS")
            info=plistlib.loads((out.parent.parent/"Info.plist").read_bytes())
            self.assertEqual(info["CFBundleIdentifier"],MAC_BUNDLE_ID)
            self.assertEqual(info["CFBundleExecutable"],binary.name)
            self.assertEqual(info["CFBundlePackageType"],"APPL")
            self.assertFalse(info["LSUIElement"])
            self.assertFalse(info["LSBackgroundOnly"])
            with self.assertRaises(FileExistsError):prepare_mac_bundle(binary,root)
    def test_stat_identity_accepts_same_file_alias_not_equal_content_copy(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=pathlib.Path(tmp);binary=root/"real-binary"
            binary.write_bytes(b"same bytes")
            alias=root/"alias";alias.symlink_to(binary)
            other=root/"other-binary";other.write_bytes(binary.read_bytes())
            self.assertEqual(file_identity(binary),file_identity(alias))
            self.assertNotEqual(file_identity(binary),file_identity(other))
    def test_refuses_nonexecutable_copy(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=pathlib.Path(tmp);binary=root/"bad-binary"
            binary.write_bytes(b"not executable");binary.chmod(0o600)
            with self.assertRaisesRegex(RuntimeError,"not executable"):
                prepare_mac_bundle(binary,root)
if __name__=="__main__":unittest.main()
