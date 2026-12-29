"""A tiny synthetic Debian archive with non-executable ELF header bytes only."""
import importlib.util,os,pathlib,subprocess,tempfile,unittest,shutil
import preview_worker_v5_deb as m
spec=importlib.util.spec_from_file_location("headers",pathlib.Path(__file__).with_name("preview_worker_package.test.py"))
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
@unittest.skipUnless(os.name=="posix" and pathlib.Path("/usr/bin/dpkg-deb").exists(),"Debian archive fixture requires dpkg-deb")
class Checks(unittest.TestCase):
 def fixture(self,root,changes=None,script=False,foreign=False,arch="aarch64",link=False,old_icon=False,nested_desktop=False,extra_control=""):
  src=root/"source";src.mkdir();ctrl=src/"DEBIAN";ctrl.mkdir()
  fields={"Package":m.PACKAGE,"Version":"5.0.1","Architecture":"arm64","Maintainer":"Synthetic <fixture@example.invalid>","Description":"Synthetic inert header fixture"}
  fields.update(changes or {})
  (ctrl/"control").write_text("".join(f"{k}: {v}\n" for k,v in fields.items())+extra_control)
  (ctrl/"md5sums").write_text("synthetic inert test metadata\n")
  if script:(ctrl/"postinst").write_text("#!/bin/sh\nexit 0\n");(ctrl/"postinst").chmod(0o755)
  exe=src/"usr/bin"/m.stage.BIN;exe.parent.mkdir(parents=True);exe.write_bytes(h.header("linux",arch));exe.chmod(0o755)
  desktop=src/m.DESKTOP;desktop.parent.mkdir(parents=True)
  desktop.write_text("[Desktop Entry]\nName="+m.stage.NAME+"\nExec="+m.stage.BIN+"\nIcon="+m.stage.BIN+"\n")
  for rel,name in m.ICONS.items():
   icon=src/rel;icon.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(m.stage.ROOT/"src-tauri/icons"/name,icon)
  for rel in m.RESOURCE_FILES:
   f=src/rel;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(b"synthetic fixture")
  if old_icon:(src/next(iter(m.ICONS))).with_name("gitdesktop.png").write_bytes(b"x")
  if nested_desktop:
   other=desktop.parent/"nested/gitdesktop.desktop";other.parent.mkdir();other.write_bytes(b"x")
  payload=src/"usr/lib"/m.stage.NAME/"app-identity.json";payload.parent.mkdir(parents=True,exist_ok=True);payload.write_text("{}")
  if foreign:(exe.parent/"gitdesktop").write_bytes(b"x")
  if link:(payload.parent/"alias").symlink_to(payload)
  deb=root/"fixture.deb";subprocess.run(["/usr/bin/dpkg-deb","--root-owner-group","--build",str(src),str(deb)],check=True,capture_output=True)
  out=root/"inspect";out.mkdir()
  return deb,out
 def test_actual_metadata_no_install_and_header(self):
  with tempfile.TemporaryDirectory() as td:
   deb,out=self.fixture(pathlib.Path(td).resolve());r=m.inspect(deb,out,"5.0.1")
   self.assertEqual(r["architecture"],"arm64");self.assertEqual(r["packageFormat"],"deb");self.assertTrue(r["maintainerScriptsAbsent"]);self.assertTrue(r["actualInstallNotTested"]);self.assertEqual(r["appBinaryBytes"],128)
 def test_wrong_version_package_arch_or_replacement(self):
  for c in ({"Package":"gitdesktop"},{"Version":"5.0.2"},{"Architecture":"amd64"},{"Replaces":"gitdesktop"},{"rEpLaCeS":"gitdesktop"},{"breaks":"gitdesktop"}):
   with tempfile.TemporaryDirectory() as td:
    deb,out=self.fixture(pathlib.Path(td).resolve(),c)
    with self.assertRaises(ValueError):m.inspect(deb,out,"5.0.1")
 def test_script_foreign_file_wrong_binary_and_symlink_denied(self):
  for c in ({"script":True},{"foreign":True},{"arch":"x86_64"},{"link":True},{"old_icon":True},{"nested_desktop":True}):
   with tempfile.TemporaryDirectory() as td:
    deb,out=self.fixture(pathlib.Path(td).resolve(),**c)
    with self.assertRaises(ValueError):m.inspect(deb,out,"5.0.1")
 def test_case_fold_duplicate_and_paragraph_rejected_before_extraction(self):
  for text in ("Package: one\npACKAGE: two\n","Package: one\n\nVersion: two\n","Package: one\n Replaces: two\n"):
   with self.assertRaises(ValueError):m.fields(text)
  self.assertEqual(m.fields("Description: one\n two\n")["description"],"one")
if __name__=="__main__":unittest.main()
