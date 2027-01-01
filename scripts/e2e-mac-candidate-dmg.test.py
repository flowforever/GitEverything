import importlib.util
import pathlib
import subprocess
import tempfile
import unittest
from unittest.mock import patch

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
    def unmounted(self,*devices):
        return {"images":[{"image-path":str(self.image),"system-entities":[{"dev-entry":d} for d in devices]}]}
    def cleanup_sequence(self,states,expected=None):
        calls=[];sleeps=[];seq=iter(states)
        M.detach_owned(self.image,self.mount,self.dev if expected is None else expected,query=lambda:next(seq),detach=lambda:calls.append(1),sleep=sleeps.append)
        return calls,sleeps
    def test_transient_unmounted_image_polls_without_second_detach(self):
        self.assertEqual(self.cleanup_sequence([self.info(),self.unmounted(self.dev),{"images":[]}]),([1],[1]))
    def test_empty_stale_exact_record_after_owned_detach(self):
        self.assertEqual(self.cleanup_sequence([self.info(),self.unmounted()]),([1],[]))
    def test_known_parent_partition_roster_may_disappear_in_stages(self):
        attached=self.info()
        attached["images"][0]["system-entities"].insert(0,{"dev-entry":"/dev/disk47"})
        self.assertEqual(self.cleanup_sequence([attached,self.unmounted("/dev/disk47",self.dev),self.unmounted("/dev/disk47"),self.unmounted()]),([1],[1,2]))
    def test_still_attached_unmounted_devices_never_detached_by_guess(self):
        calls=[];sleeps=[]
        seq=iter([self.info()]+[self.unmounted(self.dev)]*4)
        with self.assertRaisesRegex(ValueError,"remains attached"):
            M.detach_owned(self.image,self.mount,self.dev,query=lambda:next(seq),detach=lambda:calls.append(1),sleep=sleeps.append)
        self.assertEqual(calls,[1]);self.assertEqual(sleeps,[1,2,3])
    def test_unqualified_initial_unmounted_record_is_fail_closed(self):
        calls=[]
        with self.assertRaisesRegex(ValueError,"Unqualified"):
            M.detach_owned(self.image,self.mount,self.dev,query=lambda:self.unmounted(self.dev),detach=lambda:calls.append(1),sleep=lambda _:None)
        self.assertEqual(calls,[])
    def test_post_detach_unknown_device_or_other_location_rejected(self):
        bad=[self.unmounted("/dev/disk48"),self.info(mount=self.root/"other-mount"),self.unmounted(self.dev,self.dev)]
        for info in bad:
            with self.subTest(info=info),self.assertRaises(ValueError):
                self.cleanup_sequence([self.info(),info])
    def test_post_detach_foreign_image_mount_or_device_reassignment_rejected(self):
        bad=[self.info(image=self.root/"foreign.dmg",mount=self.root/"different-mount"),
             self.info(image=self.root/"foreign.dmg",device="/dev/disk48s1")]
        for info in bad:
            with self.subTest(info=info),self.assertRaises(ValueError):
                self.cleanup_sequence([self.info(),info])
    def test_post_detach_os_mount_check_rejects_inconsistent_info(self):
        with patch.object(M.os.path,"ismount",return_value=True),self.assertRaisesRegex(ValueError,"remains mounted"):
            self.cleanup_sequence([self.info(),self.unmounted()])
    def test_additional_mounted_entity_before_detach_rejected(self):
        info=self.info()
        info["images"][0]["system-entities"].append({"dev-entry":"/dev/disk47s2","mount-point":str(self.root/"other")})
        calls=[]
        with self.assertRaises(ValueError):
            M.detach_owned(self.image,self.mount,self.dev,query=lambda:info,detach=lambda:calls.append(1),sleep=lambda _:None)
        self.assertEqual(calls,[])
    def test_post_detach_ambiguous_exact_image_rejected(self):
        info=self.unmounted()
        info["images"]+=info["images"]
        with self.assertRaises(ValueError):self.cleanup_sequence([self.info(),info])
    def test_post_detach_malformed_info_is_not_completion(self):
        with self.assertRaisesRegex(ValueError,"Malformed"):
            self.cleanup_sequence([self.info(),{}])
    def test_foreign_parent_partition_claim_before_detach_rejected(self):
        info=self.info()
        info["images"][0]["system-entities"].insert(0,{"dev-entry":"/dev/disk47"})
        info["images"].append({"image-path":str(self.root/"other.dmg"),"system-entities":[{"dev-entry":"/dev/disk47"}]})
        calls=[]
        with self.assertRaisesRegex(ValueError,"device ownership"):
            M.detach_owned(self.image,self.mount,self.dev,query=lambda:info,detach=lambda:calls.append(1),sleep=lambda _:None)
        self.assertEqual(calls,[])
    def test_device_node_lag_polls_even_after_empty_image_info(self):
        with patch.object(M.os.path,"lexists",side_effect=[True,False]) as known:
            self.assertEqual(self.cleanup_sequence([self.info(),self.unmounted(),{"images":[]}]),([1],[1]))
        self.assertEqual([c.args[0] for c in known.call_args_list],[self.dev,self.dev])
    def test_persistent_device_node_blocks_seal_without_second_detach(self):
        states=iter([self.info(),self.unmounted()]+[{"images":[]}]*3);calls=[]
        with patch.object(M.os.path,"lexists",return_value=True),self.assertRaisesRegex(ValueError,"remains attached"):
            M.detach_owned(self.image,self.mount,self.dev,query=lambda:next(states),detach=lambda:calls.append(1),sleep=lambda _:None)
        self.assertEqual(calls,[1])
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
