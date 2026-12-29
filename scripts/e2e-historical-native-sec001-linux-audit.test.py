"""Offline scope and mutation checks; actual archive replay when supplied."""
import copy, importlib.util, os, pathlib, unittest, zipfile
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('sec001',HERE/'e2e-historical-native-sec001-linux-audit.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class ExactSec001(unittest.TestCase):
    def test_fixed_scope_and_row_only(self):
        p=m.proof(HERE.parent);r=m.expected(HERE.parent,'GE-SEC-001','linux')
        self.assertEqual(r['sourceRuns'],list(p['rawScenarios'].values()))
        self.assertEqual(r['testedSourceSha'],'daa9a81ae704f0580e3c2aa00e1b02854b38ad75')
        self.assertFalse(p['caseAdmitted']);self.assertTrue(p['encodedMetadataAuthorityObservedOnly'])
        for c,platform in [('GE-SEC-002','linux'),('GE-SEC-001','windows'),('GE-SEC-001','macos')]:
            with self.assertRaises(ValueError):m.expected(HERE.parent,c,platform)
        with self.assertRaises(ValueError):m.producer_raw(b'incorrect archive',p)
    def test_exact_source_scope_exception_only(self):
        from unittest.mock import patch
        base=[b'tree',m.h.BT.encode()]
        with patch.object(m.h,'git',side_effect=base+[m.MAC_TEST_HELPER.encode()+b'\0',m.MAC_TEST_HELPER_BLOB.encode()]):
            m.source_paths(HERE.parent,'head','tree')
        for extra,blob in ((b'src/lib/unsafe.ts\0',m.MAC_TEST_HELPER_BLOB.encode()),(m.MAC_TEST_HELPER.encode()+b'\0',b'wrong'),(m.MAC_TEST_HELPER.encode()+b'\0scripts/other.swift\0',m.MAC_TEST_HELPER_BLOB.encode())):
            with patch.object(m.h,'git',side_effect=base+[extra,blob]),self.assertRaises(ValueError):
                m.source_paths(HERE.parent,'head','tree')
    @unittest.skipUnless(os.environ.get('GE_SEC001_ACTUAL_RAW_DIRECTORY'),'exact historical ZIP directory for local actual semantic replay')
    def test_actual_six_archives_and_tamper_negative(self):
        root=pathlib.Path(os.environ['GE_SEC001_ACTUAL_RAW_DIRECTORY'])
        p=m.proof(HERE.parent);read=lambda i:(root/f'{i}.zip').read_bytes()
        self.assertEqual(m.replay_raw(p,read),p)
        for mode in ('snapshot','symlink','clipboard','account','metadata'):
            pin=p['rawScenarios']['linux/'+mode]
            with m.h.open_zip(read(pin['artifactId']),pin['size'],pin['sha256']) as z:
                report=m.h.parse(z.read('native-case-evidence.json' if mode=='symlink' else 'forge-gui-evidence.json'))
                m.report_mode(mode,report)
                changed=copy.deepcopy(report)
                if mode=='symlink':changed['checks'][-1]['details']['linuxKernelNoAccessObserved']=False
                elif mode=='snapshot':changed['checks'][0]['details']['receipts'][1]['denied']=False
                elif mode=='clipboard':changed['checks'][0]['details']['hostileInputs']=2
                elif mode=='account':changed['securityObservations'][0]['provider403']=False
                else:changed['securityObservations'][1]['encodedAuthorityObservedOnly']=False
                with self.assertRaises(ValueError):m.report_mode(mode,changed)
                if mode!='symlink':
                    changed=copy.deepcopy(report);changed['comparisonAfter']=[]
                    with self.assertRaises(ValueError):m.report_mode(mode,changed)
        p=copy.deepcopy(p);p['rawScenarios']['linux/account']['artifactId']=p['rawScenarios']['linux/metadata']['artifactId']
        with self.assertRaises(ValueError):m.replay_raw(p,read)
if __name__=='__main__':unittest.main()
