"""Pure local guards; never pretend UI executed."""
import importlib.util,json,tempfile,unittest
from pathlib import Path
HERE=Path(__file__).resolve().parent;ROOT=HERE.parent
spec=importlib.util.spec_from_file_location('ui',HERE/'e2e-refactor-preview-plugin-ui.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Guards(unittest.TestCase):
    def fixtures(self):
        return {id:m.fixture_raw(id,ROOT/'test/e2e/packaged'/('refactor-preview-dashboard-manifest.json' if id.endswith('dashboard') else 'refactor-preview-v2-local-manifest.json')) for id in m.FIXTURES}
    def test_exact_inert_manifest_bytes_and_digest(self):
        raws=self.fixtures()
        self.assertEqual(set(raws),set(m.FIXTURES))
        for id,raw in raws.items():
            with tempfile.TemporaryDirectory() as tmp:
                p=Path(tmp).resolve()/'manifest.json';p.write_bytes(raw+b' ')
                with self.assertRaises(ValueError):m.fixture_raw(id,p)
                p.write_bytes(raw.replace(b'\n',b'\r\n'))
                with self.assertRaises(ValueError):m.fixture_raw(id,p)
    def test_exact_registry_positive_and_foreign_snapshot_rejections(self):
        raws=self.fixtures()
        def row(id,enabled):
            return {'snapshot':{'manifestJson':raws[id].decode(),'docs':{},'digest':m.digest_manifest(raws[id])},'enabledForAppVersion':m.VERSION if enabled else None}
        state={'schemaVersion':1,'developerMode':True,'packages':[]}
        m.validate_registry(state,{},raws)
        for id in raws:
            for enabled in (False,True):
                r=row(id,enabled);v=dict(state,packages=[r]);m.validate_registry(v,{id:enabled},raws)
                for bad in [dict(r,remoteOrigin={}),dict(r,enabledForAppVersion='3.28.1'),dict(r,snapshot=dict(r['snapshot'],digest='0'*64))]:
                    with self.assertRaises(ValueError):m.validate_registry(dict(state,packages=[bad]),{id:enabled},raws)
                with self.assertRaises(ValueError):m.validate_registry(dict(state,packages=[r,r]),{id:enabled},raws)
        both={id:True for id in raws};m.validate_registry(dict(state,packages=[row(id,True) for id in raws]),both,raws)
    def test_exact_native_clipboard_readback_and_uploadable_synthetic_evidence(self):
        folder=Path('/tmp/ge-packaged-ui.fixture/ReviewSkillFixture');sentinel=b'not the target'
        m.exact_chooser_clipboard(str(folder).encode(),folder,sentinel)
        for invalid in [sentinel,str(folder).lower().encode(),str(folder).encode()+b'\n',b'/tmp/other']:
            with self.assertRaises(ValueError):m.exact_chooser_clipboard(invalid,folder,sentinel)
        source=(HERE/'e2e-refactor-preview-plugin-ui.py').read_text()
        self.assertIn('evidence.chmod(0o755)',source)
        picker=source.split('def native_extension_picker(',1)[1].split('def install(',1)[0]
        self.assertIn("getwindowpid",picker);self.assertIn("getactivewindow",picker)
        self.assertIn("key('ctrl+a','ctrl+c')",picker)
        self.assertLess(picker.index('exact_chooser_clipboard(actual,folder,sentinel)'),picker.index("key('Return')"))
        self.assertNotIn("ctrl+v",picker)
    def test_footer_controls_exact_individual_labels_no_casefold_or_wrong_modal(self):
        self.assertEqual(m.exact_footer_tokens("Cancel\n","Open |\n"),{"cancel":"Cancel","confirm":"Open"})
        for left,right in [("cancel","Open"),("Cancel","Save"),("Open","Cancel"),("","Open"),("Cancel","Open Select"),("Cancel Cancel","Open"),("Cancel Open","Open")]:
            with self.assertRaises(ValueError):m.exact_footer_tokens(left,right)
        source=(HERE/'e2e-refactor-preview-plugin-ui.py').read_text()
        function=source.split("def native_extension_picker(",1)[1].split("def install(",1)[0]
        self.assertIn("footer_control_crops",function)
        self.assertLess(function.index("exact_footer_tokens"),function.index("key('ctrl+l')"))
        self.assertLess(function.index("exact_chooser_clipboard(actual,folder,sentinel)"),function.index("key('Return')"))
    def test_workflow_only_exact_single_ui_job_no_build_or_stable_install(self):
        s=(ROOT/'.github/workflows/e2e-regression.yml').read_text()
        self.assertIn("refs/heads/test/e2e-refactor-preview-v2-plugin-ui",s)
        self.assertIn("docker run --rm --network none",s)
        self.assertIn("actions: read",s)
        for forbidden in ('pnpm tauri build','cargo build','fetch_stable','refactor-coexistence-linux.sh','strategy:','matrix:'):
            self.assertNotIn(forbidden,s)
        stage=(HERE/'e2e-refactor-preview-plugin-artifact.py').read_text()
        self.assertIn("co.fetch_preview('linux',pin)",stage)
        self.assertNotIn('fetch_stable',stage)
        self.assertIn("'stableAppLaunched':False",stage)
    def test_no_provider_execution_or_registry_seed_in_actual_journey(self):
        text=(HERE/'e2e-refactor-preview-plugin-ui.py').read_text()
        self.assertNotIn('Run prompt',text)
        self.assertNotIn("write(profile/'extensions-v1'",text)
        self.assertIn('localProfileUseNotClaimed',text)
        self.assertIn('remoteMrNotTested',text)
        self.assertIn('providerSettingsUnchanged',text)
        self.assertIn('exact_no_review(profile)',text)
if __name__=='__main__':unittest.main()
