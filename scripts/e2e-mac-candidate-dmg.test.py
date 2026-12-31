import importlib.util
import pathlib
import subprocess
import tempfile
import unittest

spec=importlib.util.spec_from_file_location("dmg",pathlib.Path(__file__).with_name("e2e-mac-candidate-dmg.py"))
M=importlib.util.module_from_spec(spec);spec.loader.exec_module(M)
class OwnedMount(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=pathlib.Path(self.temp.name).resolve()
        self.image=self.root/"our.dmg"
        self.image.write_bytes(b"synthetic")
        self.mount=self.root/"our-mount";self.mount.mkdir()
        self.dev="/dev/disk47s1"
    def info(self,image=None,mount=None,device=None):
        return {"images":[{"image-path":str(image or self.image),"system-entities":[{"mount-point":str(mount or self.mount),"dev-entry":device or self.dev}]}]}
    def test_only_exact_image_mount_device(self):
        self.assertEqual(M.owned_mount(self.info(),self.image,self.mount),self.dev)
        self.assertIsNone(M.owned_mount({"images":[]},self.image,self.mount))
        with self.assertRaises(ValueError):M.owned_mount(self.info(image=self.root/"foreign.dmg"),self.image,self.mount)
        with self.assertRaises(ValueError):M.owned_mount(self.info(mount=self.root/"foreign-mount"),self.image,self.mount)
        with self.assertRaises(ValueError):M.owned_mount(self.info(device="/Users/runner"),self.image,self.mount)
    def test_ambiguous_mount_rejected(self):
        info=self.info();info["images"]+=info["images"]
        with self.assertRaises(ValueError):M.owned_mount(info,self.image,self.mount)
    def test_owned_detach_success(self):
        seq=iter([self.info(),{"images":[]}]);calls=[]
        M.detach_owned(self.image,self.mount,self.dev,query=lambda:next(seq),detach=lambda:calls.append(1),sleep=lambda _:None)
        self.assertEqual(calls,[1])
    def test_bounded_busy_retry(self):
        states=iter([self.info(),self.info(),self.info(),{"images":[]}]);calls=[]
        def detach():
            calls.append(1)
            if len(calls)==1:raise subprocess.CalledProcessError(1,["hdiutil"],stderr=b"Resource busy")
        sleeps=[]
        M.detach_owned(self.image,self.mount,self.dev,query=lambda:next(states),detach=detach,sleep=sleeps.append)
        self.assertEqual(calls,[1,1]);self.assertEqual(sleeps,[1])
    def test_never_detach_foreign_or_reassigned(self):
        calls=[]
        with self.assertRaises(ValueError):M.detach_owned(self.image,self.mount,self.dev,query=lambda:self.info(device="/dev/disk5"),detach=lambda:calls.append(1),sleep=lambda _:None)
        self.assertEqual(calls,[])
        with self.assertRaises(ValueError):M.detach_owned(self.image,self.mount,None,query=lambda:self.info(image=self.root/"foreign.dmg"),detach=lambda:calls.append(1),sleep=lambda _:None)
        self.assertEqual(calls,[])
    def test_nonbusy_failure_not_retried(self):
        calls=[]
        def detach():
            calls.append(1);raise subprocess.CalledProcessError(1,["hdiutil"],stderr=b"permission denied")
        with self.assertRaises(ValueError):M.detach_owned(self.image,self.mount,self.dev,query=self.info,detach=detach,sleep=lambda _:None)
        self.assertEqual(calls,[1])
    def test_busy_limit_requires_complete_detach(self):
        calls=[]
        def detach():
            calls.append(1);raise subprocess.CalledProcessError(1,["hdiutil"],stderr=b"resource busy")
        with self.assertRaises(ValueError):M.detach_owned(self.image,self.mount,self.dev,query=self.info,detach=detach,sleep=lambda _:None)
        self.assertEqual(calls,[1,1,1,1])
    def test_tree_detects_bytes_permissions_targets(self):
        app=self.root/"app";app.mkdir()
        p=app/"file";p.write_text("original");link=app/"link";link.symlink_to("file")
        digest=M.tree_digest(app)
        p.write_text("changed");self.assertNotEqual(digest,M.tree_digest(app))
        p.write_text("original");self.assertEqual(digest,M.tree_digest(app))
        p.chmod(0o700);self.assertNotEqual(digest,M.tree_digest(app))
        p.chmod(0o644);link.unlink();link.symlink_to("/foreign");self.assertNotEqual(digest,M.tree_digest(app))
    def test_fresh_output_path(self):
        self.assertEqual(M.canonical_child(self.root,self.root/"new"),self.root/"new")
        with self.assertRaises(ValueError):M.canonical_child(self.root,self.image)
        with self.assertRaises(ValueError):M.canonical_child(self.root,self.root.parent/"foreign")
if __name__=="__main__":unittest.main()
