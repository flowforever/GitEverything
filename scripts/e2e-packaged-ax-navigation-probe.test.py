import importlib.util
from pathlib import Path
import unittest
from unittest.mock import Mock
import tempfile

spec=importlib.util.spec_from_file_location('probe',Path(__file__).with_name('e2e-packaged-ax-navigation-probe.py'))
probe=importlib.util.module_from_spec(spec);spec.loader.exec_module(probe)
class Guard(unittest.TestCase):
    def test_actual_observation_requires_all_anchors(self):
        for fail in (None,'Open repository','All worktrees','Local repositories'):
            with tempfile.TemporaryDirectory() as tmp:
                d=Mock();d.evidence=Path(tmp);d.navigation_region.return_value=(0,0,1280,120)
                ax=Mock();ax.scan.return_value=[];ax.click.return_value={'nativeClick':[188,22]}
                def expect(name,*a,**kw):
                    if name==fail:raise ValueError('exact anchor absent')
                    return {'node':{'name':name}}
                ax.expect.side_effect=expect
                if fail:
                    with self.assertRaises(ValueError):probe.probe(ax,d)
                    d.record.assert_not_called();self.assertIn('capability-unavailable',(d.evidence/'ax-navigation-capability.json').read_text())
                else:
                    probe.probe(ax,d);d.record.assert_called_once();self.assertIn('capability-observed',(d.evidence/'ax-navigation-capability.json').read_text())
                ax.click.assert_called_once_with('Repositories',probe.NAV_ROLES,region=(0,0,1280,120))
    def test_exact_core_roster_no_producer_no_ocr_fallback(self):
        text=Path('.github/workflows/e2e-regression.yml').read_text();launch=Path('scripts/e2e-packaged-linux-ui.sh').read_text()
        self.assertEqual(text.count('scenario: ax-navigation-probe'),1)
        self.assertEqual(text.count('caseFile:'),5)
        for case,ax in [('GE-GIT-001','core-git'),('GE-REP-001','core-repo'),('GE-WT-001','core-worktree'),('diff-core','core-local-diff')]:
            self.assertEqual(text.count('scenario: '+case+', caseFile: e2e-packaged-ax-core.py, axScenario: '+ax),1)
        self.assertIn('download-prior ${{ matrix.platform }}',text)
        self.assertIn('axScenario: navigation-probe',text)
        self.assertIn('docker run --rm --network none',text)
        self.assertEqual(text.count('signed-package-consumer-windows:'),1);self.assertEqual(text.count('signed-package-consumer-macos:'),1)
        self.assertEqual(text.count('scenario: global-app-external'),2)
        self.assertIn('python3 /case.py --ready\nelse\npython3 -',launch)
        self.assertNotIn('expect_text(',Path(probe.__file__).read_text())
if __name__=='__main__':unittest.main()
