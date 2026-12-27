"""Strict consumer archive and metadata negative tests; no network or installation."""
import copy,importlib.util,json,unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location('coexist',Path(__file__).with_name('e2e-refactor-coexistence-artifacts.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

def fixture():
    preview={**m.EXPECTED_PREVIEW,'runNumber':3,'version':'1.2.3'}
    payload=b'fixture package bytes';name='GitEverything_Refactor_Preview_1.2.3.AppImage'
    manifest={'channel':'refactor-preview','commit':preview['source'],'runNumber':3,'runAttempt':1,'version':'1.2.3','platform':'Linux','identifier':m.ID,'productName':m.NAME,'binary':m.BIN,'stableRelease':False,'updaterEnabled':False,'externalRegistrationsEnabled':False,'signing':'unsigned','installer':{'filename':name,'bytes':len(payload),'sha256':m.shared.digest(payload)},'packageEvidence':{'binary':m.BIN,'stableExecutableAbsent':True}}
    raw=json.dumps(manifest).encode();row={'jobId':11,'artifactId':21,'archiveSha256':'c'*64,'archiveBytes':100,'installerName':name,'installerSha256':m.shared.digest(payload),'installerBytes':len(payload),'manifestSha256':m.shared.digest(raw)}
    return preview,row,{'nested/'+name:payload,'outside/gitdesktop-preview-build.json':raw}
class Guards(unittest.TestCase):
    def test_unpopulated_and_duplicates_fail(self):
        with self.assertRaises(ValueError):m.pins({'schemaVersion':1,'status':'awaiting-exact-produced-artifacts','preview':None,'platforms':{}})
        p,r,_=fixture();rows={x:dict(r,installerName='GitEverything_Refactor_Preview'+m.EXT[x]) for x in m.MATRIX};v={'schemaVersion':1,'status':'pinned-exact-ready-platforms','preview':p,'platforms':rows}
        with self.assertRaises(ValueError):m.pins(v)
        for i,row in enumerate(rows.values()):row['artifactId']+=i;row['jobId']+=i
        self.assertIs(m.pins(v),v)
        v['platforms']={'linux':rows['linux']};self.assertIs(m.pins(v),v)
        v['platforms']={};
        with self.assertRaises(ValueError):m.pins(v)
    def test_exact_file_inventory_and_pins(self):
        p,r,files=fixture();self.assertEqual(m.preview_members(files,'linux',p,r)[1],b'fixture package bytes')
        for changed in [dict(files,extra=b'x'),{k:(v+b'x' if k.endswith('.AppImage') else v) for k,v in files.items()}]:
            with self.assertRaises(ValueError):m.preview_members(changed,'linux',p,r)
    def test_foreign_manifest_scope_even_if_hash_recomputed(self):
        for key,bad in [('stableRelease',True),('signing','production'),('updaterEnabled',True),('externalRegistrationsEnabled',True),('commit','f'*40),('platform','Windows'),('identifier','io.github.flowforever.gitdesktop')]:
            p,r,files=fixture();k='outside/gitdesktop-preview-build.json';value=json.loads(files[k]);value[key]=bad;files[k]=json.dumps(value).encode();r['manifestSha256']=m.shared.digest(files[k]);
            with self.assertRaises(ValueError):m.preview_members(files,'linux',p,r)
if __name__=='__main__':unittest.main()
