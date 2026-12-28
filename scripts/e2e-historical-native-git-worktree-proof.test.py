import importlib.util,json,pathlib,unittest,os
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location('v3',ROOT/'scripts/e2e-historical-native-git-worktree-proof.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class FixedProof(unittest.TestCase):
    def test_exact_five_whole_cells_and_explicit_scope(self):
        p=m.proof(ROOT); self.assertEqual(len(p['eligible']),5);self.assertEqual(len(p['verifiedRaw']),7)
        self.assertFalse(p['canonicalAdmissionChanged']);self.assertFalse(p['caseAdmitted'])
        self.assertEqual(p['canonicalNativeDenominator'],96)
        rows=[m.expected(ROOT,c,p) for c,p in m.CELLS]
        self.assertEqual(rows,json.loads((ROOT/'test/e2e/catalog/historical-native-git-worktree-v3-candidates.json').read_text())['candidateRows'])
        for c,p in [('GE-REP-002','macos'),('GE-WT-002','macos'),('GE-GIT-004','macos'),('GE-WT-003','linux')]:
            with self.assertRaises(ValueError):m.expected(ROOT,c,p)
    def test_missing_failed_duplicate_or_false_flag_refused(self):
        row={'id':'GE-WT-003','name':'exact','result':'passed','details':{'actual':True}}
        self.assertEqual(m.row_details([row],'GE-WT-003',['exact'],[['actual']]),[{'actual':True}])
        for bad in [[],[row,row],[{**row,'name':'other'}],[{**row,'result':'failed'}],[{**row,'details':{'actual':1}}]]:
            with self.assertRaises(ValueError):m.row_details(bad,'GE-WT-003',['exact'],[['actual']])
    def test_bad_archive_refused(self):
        for name,pin in m.PINS.items():
            with self.assertRaises(ValueError):m.supplemental_raw(name,b'not-the-raw-archive',{},None)
    @unittest.skipUnless(os.environ.get('GE_V3_RAW_DIR'),'optional exact authenticated raw archive replay; hosted live audit mandatory')
    def test_actual_raw(self):
        root=pathlib.Path(os.environ['GE_V3_RAW_DIR']);old=m.d.proof(ROOT)
        def raw(i):return (root/f'{i}.zip').read_bytes()
        for name,pin in m.PINS.items():
            platform=name.split('/')[0]; b=raw(pin[3])
            if platform=='linux':
                # Semantic/unit replay only, not full producer/API authentication; mandatory live audit is separate.
                with m.h.open_zip(b,pin[4],pin[5]) as z:
                    q=m.h.parse(z.read('frozen-build-frozen-provenance.json'));p={k:q['historicalBuild'][k] for k in ('job','artifact')};p['manifest']=m.h.parse(z.read('frozen-build-manifest.json'))
                r=m.supplemental_raw(name,b,p,None)
            else:
                p=old['rawProducers'][platform]
                with m.h.open_zip(raw(p['artifact']['artifactId']),p['artifact']['metadataSize'],p['artifact']['sha256'],256*1024*1024) as z:manifest=m.h.parse(z.read('manifest.json'))
                r=m.supplemental_raw(name,b,p,manifest)
            self.assertTrue(r['rawVerified'])
        for platform in ('windows','macos'):
            p=old['rawProducers'][platform];pin=old['rawScenarios'][platform+'/core'];b=raw(pin['artifact'])
            with m.h.open_zip(raw(p['artifact']['artifactId']),p['artifact']['metadataSize'],p['artifact']['sha256'],256*1024*1024) as z:manifest=m.h.parse(z.read('manifest.json'))
            self.assertTrue(m.d.raw(platform+'/core',pin,b,p,manifest)['rawVerified'])
            with m.h.open_zip(b,pin['size'],pin['sha256']) as z:m.core(platform,z)
if __name__=='__main__':unittest.main()
