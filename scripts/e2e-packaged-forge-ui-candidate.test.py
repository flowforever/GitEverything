"""Guard tests only; no fake UI evidence or signed package claim."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec=importlib.util.spec_from_file_location("candidate",Path(__file__).with_name("e2e-packaged-forge-ui-candidate.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Guards(unittest.TestCase):
    def test_read_observes_only_exact_fixture_watches_without_writing_profile(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve();profile=root/"profile";profile.mkdir();p=profile/"settings.json"
            p.write_text(json.dumps({"settings":{"myWorkWatchedMergeRequests":[m.URL(4)],"unrelated":"synthetic ignored"}}))
            before=p.read_bytes()
            value,digest=m.exact_private_settings(root,profile)
            self.assertEqual(value,[m.URL(4)]);self.assertEqual(len(digest),64)
            self.assertEqual(p.read_bytes(),before)
            self.assertEqual(m.wait_watches(lambda:(value,digest),[m.URL(4)],timeout=0)["actualPersistedWatches"],[m.URL(4)])
            with self.assertRaisesRegex(ValueError,"did not match"):
                m.wait_watches(lambda:(value,digest),[],timeout=0)
    def test_refuses_nonfixture_or_duplicate_urls_and_symlink_profile(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve();profile=root/"profile";profile.mkdir();p=profile/"settings.json"
            for values in [[m.URL(4),m.URL(4)],["https://example.invalid/not-fixture"]]:
                p.write_text(json.dumps({"settings":{"myWorkWatchedMergeRequests":values}}))
                with self.assertRaises(ValueError):m.exact_private_settings(root,profile)
            alias=root/"alias";alias.symlink_to(profile,target_is_directory=True)
            with self.assertRaisesRegex(ValueError,"noncanonical"):m.exact_private_settings(root,alias)
    def test_no_negative_OCR_or_ambiguous_duplicate_box_as_pass(self):
        with self.assertRaisesRegex(ValueError,"non-recognition"):
            m.wait_exact_count(None,"anything",0,None,timeout=0)
        class ObservationStub:
            def _observe(self,phrase,region):return [(1,2,3,4),(1,2,3,4)]
        with self.assertRaisesRegex(ValueError,"occurrence count differs"):
            m.wait_exact_count(ObservationStub(),"Synthetic change 257",2,None,timeout=0)

    def test_exact_provider_selection_refuses_wrong_choice_and_ambiguous_control(self):
        from types import SimpleNamespace as S
        node=S(name="Work provider",states={"VISIBLE":True,"SHOWING":True})
        selected=S(get_name=lambda:"GitHub",get_process_id=lambda:12)
        iface=object()
        api=S(Selection=S(get_n_selected_children=lambda x:1,get_selected_child=lambda x,i:selected))
        ax=S(api=api,scan=lambda *a:[node],_identity=lambda n:"one",_objects={"one":[S(get_selection_iface=lambda:iface)]})
        ui=S(ax=ax,adapter=S(guarded_pid=lambda pid,d:None),d=None,_record=lambda *args:None)
        m.exact_provider_selection(ui,"GitHub",timeout=0)
        with self.assertRaisesRegex(ValueError,"not exposed"):
            m.exact_provider_selection(ui,"GitLab",timeout=0)
        ax.scan=lambda *a:[node,node]
        with self.assertRaisesRegex(ValueError,"ambiguous"):
            m.exact_provider_selection(ui,"GitHub",timeout=0)

if __name__=="__main__":unittest.main()
