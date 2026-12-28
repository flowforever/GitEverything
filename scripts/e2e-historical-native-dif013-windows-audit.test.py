import copy,importlib.util,json,os,pathlib,unittest,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location('dif013',ROOT/'scripts/e2e-historical-native-dif013-windows-audit.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Test(unittest.TestCase):
    def test_exact_single_windows_native_candidate_no_automatic_admission(self):
        p=m.proof(ROOT);self.assertEqual(p['eligible'],[{'caseId':'GE-DIF-013','layer':'native','platform':'windows','scenarios':['edge','coast']}]);self.assertFalse(p['caseAdmitted']);self.assertFalse(p['canonicalAdmissionChanged']);self.assertFalse(p['physicalCredit']);self.assertEqual(p['canonicalNativeDenominator'],96)
        self.assertEqual([m.expected(ROOT,m.CASE,m.PLATFORM)],json.loads((ROOT/'test/e2e/catalog/historical-native-dif013-windows-candidates.json').read_text())['candidateRows'])
        self.assertEqual(len(m.expected(ROOT,m.CASE,m.PLATFORM)['sourceRuns']),2)
        for c,p in [(m.CASE,'macos'),(m.CASE,'linux'),('GE-DIF-007','windows')]:
            with self.assertRaises(ValueError):m.expected(ROOT,c,p)
    def test_wrong_raw_digest_rejected(self):
        prod=m.scope(ROOT)['rawProducer']
        for label in m.PINS:
            with self.assertRaises(ValueError):m.raw(label,b'not authenticated raw',prod)
    def test_missing_or_false_marker_rejected(self):
        for label in m.PINS:
            c={'id':m.CASE,'name':'wrong','result':'passed','details':{}}
            with self.assertRaises(ValueError):m.exact_flags(label,c)
    def test_exact_only_extra_native_helper_blob_no_shared_widening(self):
        extra=f'100644 blob {m.EXTRA_TEST_BLOB}\t{m.EXTRA_TEST_HELPER}'
        m.exact_source_paths([m.EXTRA_TEST_HELPER,'scripts/e2e-native-owned-edge-journey.mjs'],extra)
        for paths,record in [([m.EXTRA_TEST_HELPER,'src/App.tsx'],extra),([m.EXTRA_TEST_HELPER,'scripts/e2e-native-other.swift'],extra),([m.EXTRA_TEST_HELPER],extra.replace(m.EXTRA_TEST_BLOB,'0'*40)),([],extra)]:
            with self.assertRaises(ValueError):m.exact_source_paths(paths,record)
    def test_fixed_actual_job_scope_negative_source_mode_and_duplicate(self):
        for label,roster in m.JOB_ROSTER.items():
            pin=m.PINS[label];rows=[{'id':k,'name':v[0],'conclusion':v[1],'status':'completed','run_id':pin['runId'],'run_attempt':1,'head_sha':pin['sourceSha']} for k,v in roster.items()]
            m.validate_roster(label,rows)
            for bad in [rows[:-1],rows+[rows[0]],[{**rows[0],'head_sha':'0'*40},*rows[1:]],[{**rows[0],'run_attempt':2},*rows[1:]],[{**rows[0],'conclusion':'failure'},*rows[1:]]]:
                with self.assertRaises(ValueError):m.validate_roster(label,bad)
        with self.assertRaises(ValueError):m.local_source(ROOT,m.PINS['edge']['sourceSha'],'0'*40)
    @unittest.skipUnless(os.environ.get('GE_DIF013_RAW_DIR'),'optional offline replay of exact original raw; live audit mandatory')
    def test_actual_two_raws_and_many_mutation_negatives(self):
        path=pathlib.Path(os.environ['GE_DIF013_RAW_DIR']);p=m.proof(ROOT)
        for label,name in [('edge','ge-186-win-edge-raw.zip'),('coast','ge-192-win-coast-raw.zip')]:
            raw=(path/name).read_bytes();self.assertEqual(m.raw(label,raw,p['rawProducer']),p['verifiedRaw'][label])
        with zipfile.ZipFile(path/'ge-192-win-coast-raw.zip') as z:actual=json.loads(z.read('owned-edge-boundary-coast.json'))
        for mutate in [
            lambda a:a['trace']['events'][0].__setitem__('trusted',False),
            lambda a:a['trace']['events'][0].__setitem__('mode',1),
            lambda a:a['trace']['events'][1].__setitem__('dy',400),
            lambda a:a['trace']['events'].pop(),
            lambda a:a['trace']['events'][3].__setitem__('time',a['trace']['events'][0]['time']+180),
            lambda a:a['receipt']['receipt'][1].__setitem__('wheelData',120),
            lambda a:a['receipt']['receipt'][0].__setitem__('pid',1),
            lambda a:a['trace']['samples'][0].__setitem__('top',2000),
            lambda a:a['trace']['samples'][2].__setitem__('armed',True),
            lambda a:a['trace']['samples'][2].__setitem__('path','b-edge.txt'),
            lambda a:a['trace']['samples'].__delitem__(slice(-35,None)),
        ]:
            b=copy.deepcopy(actual);mutate(b)
            with self.assertRaises(ValueError):m.trace('coast','boundary-coast',b)
if __name__=='__main__':unittest.main()
