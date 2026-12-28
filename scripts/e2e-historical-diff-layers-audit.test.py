import copy, importlib.util, json, os, pathlib, unittest, zipfile
HERE=pathlib.Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location('audit',HERE/'e2e-historical-diff-layers-audit.py')
a=importlib.util.module_from_spec(s);s.loader.exec_module(a)
class Archive:
    def __init__(self,z,changes=None):self.z=z;self.changes=changes or {}
    def read(self,n):return self.changes[n] if n in self.changes else self.z.read(n)
    def namelist(self):return self.z.namelist()
def mutilate(z,n,change):
    d=json.loads(z.read(n));change(d);return Archive(z,{n:json.dumps(d).encode()})
class Tests(unittest.TestCase):
    def test_fixed_manifest(self):
        p=a.proof();r=a.result(p)
        self.assertEqual(r,a.h.parse(a.CANDIDATES.read_bytes()))
        self.assertEqual((r['candidateCount'],len(r['potentialWholeTwoLayerCases'])),(25,12))
        self.assertEqual(len({(v['case'],v['level'],v['platform']) for v in r['eligibleLayers']}),25)
        self.assertFalse(any(v['caseAdmitted'] for v in r['eligibleLayers']))
        self.assertEqual(r['partialOnly'],['GE-DIF-013'])
    def test_wrong_source(self):
        with self.assertRaisesRegex(ValueError,'raw source'):a.context({'sourceSha':'0'*40,'sourceTree':a.TREE})
    def test_wrong_marker(self):
        for row in ({'suite':'nav','id':'GE-DIF-001','check':'x','variant':'y','result':'failure'}, {'suite':'nav','id':'GE-DIF-001','check':'x','variant':'y','result':'passed','extra':True}):
            with self.assertRaisesRegex(ValueError,'invalid renderer'):a.marker(row)
    @unittest.skipUnless(os.environ.get('GE_DIFF_HISTORICAL_RAW_DIR'),'authenticated seven ZIPs not staged')
    def test_actual_raw_and_negatives(self):
        p=a.proof();root=pathlib.Path(os.environ['GE_DIFF_HISTORICAL_RAW_DIR'])
        raw={k:(root/f"351-{v['artifactId']}.zip").read_bytes() for k,v in p['artifacts'].items()}
        self.assertEqual(a.replay(HERE.parent,raw,p),a.h.parse(a.CANDIDATES.read_bytes()))
        z={k:a.h.open_zip(raw[k],v['metadataSize'],v['sha256'],limit=256*1024*1024) for k,v in p['artifacts'].items()}
        try:
            for change in (lambda d:d.update(sourceSha='0'*40), lambda d:d.update(outcome='failed'), lambda d:next(c for c in d['cases'] if c['id']=='GE-DIF-001')['assertions'].pop(), lambda d:next(c for c in d['cases'] if c['id']=='GE-DIF-001')['assertions'].__setitem__(0,copy.deepcopy(next(c for c in d['cases'] if c['id']=='GE-DIF-001')['assertions'][1]))):
                with self.assertRaises(ValueError):a.contract(mutilate(z['contract'],'contract-case-evidence.json',change),p)
            shards={k:z[k] for k in a.SHARDS}
            for change in (lambda d:d.update(sourceSha='0'*40),lambda d:d['checks'].pop(),lambda d:d['checks'].__setitem__(0,copy.deepcopy(d['checks'][1])),lambda d:d['checks'][0].update(result='failed')):
                with self.assertRaises(ValueError):a.renderer(mutilate(z['canonical'],'renderer-case-evidence.json',change),shards,p)
            with self.assertRaises(ValueError):a.renderer(mutilate(z['canonical'],'artifact-provenance.json',lambda d:d.update(serial={})),shards,p)
            wrong={**shards,'diff':Archive(z['diff'],{'navigation.log':b'not actual'})}
            with self.assertRaises(ValueError):a.renderer(z['canonical'],wrong,p)
            with self.assertRaises(ValueError):a.h.open_zip(raw['contract']+b'x',p['artifacts']['contract']['metadataSize'],p['artifacts']['contract']['sha256'])
        finally:
            for archive in z.values():archive.close()
if __name__=='__main__':unittest.main()
