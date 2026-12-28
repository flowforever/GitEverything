"""Pure exact provenance and safe delivery guard tests. No native execution."""
import copy,importlib.util,json,tempfile,unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location('candidate',Path(__file__).with_name('e2e-local-context-preview-artifacts.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
spec=importlib.util.spec_from_file_location('delivery',Path(__file__).with_name('e2e-local-context-preview-delivery.py'))
d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
def fixture():
    p={'source':'a'*40,'tree':'b'*40,'run':9,'attempt':1,'runNumber':4,'version':'1.2.3'}
    name='GitEverything Refactor Preview_1.2.3_aarch64.dmg';payload=b'synthetic DMG bytes'
    gate={'runId':m.GATE_RUN,'attempt':1,'sourceSha':m.SOURCE,'sourceTree':m.TREE,'conclusion':'success','jobs':[]}
    receipt=json.dumps({'identity':{'sourceSha':m.SOURCE,'sourceTree':m.TREE,'packagingCommit':p['source'],'packagingTree':p['tree']},'gate':gate}).encode()
    s={'kind':m.MODE,'sourceSha':m.SOURCE,'sourceTree':m.TREE,'packagingCommit':p['source'],'packagingTree':p['tree'],'validation':gate,
       'workerExecutableAbsent':True,'nativeFixtureExecutableAbsent':True,'externalProviderExecutionClaim':False,'workerActivationClaim':False,
       'stableRelease':False,'notarized':False,'installedUiVerified':False}
    manifest={'channel':'refactor-preview','commit':p['source'],'runNumber':p['runNumber'],'runAttempt':1,'version':p['version'],'platform':'macOS',
        'identifier':m.old.ID,'productName':m.old.NAME,'binary':m.old.BIN,'stableRelease':False,'updaterEnabled':False,'externalRegistrationsEnabled':False,'signing':'ad-hoc-not-notarized',
        'installer':{'filename':name,'bytes':len(payload),'sha256':m.shared.digest(payload)},
        'packageEvidence':{'binary':m.old.BIN,'identifier':m.old.ID,'architectures':['arm64'],'finderService':False,'architectureScope':'single-native','nativeRunnerArchitecture':'arm64','adHocSignatureIntegrityVerified':True,'workerExecutableAbsent':True,'nativeFixtureExecutableAbsent':True},
        'productScope':s,'validationReceiptSha256':m.shared.digest(receipt)}
    raw=json.dumps(manifest).encode();r={'jobId':1,'artifactId':2,'archiveSha256':'c'*64,'archiveBytes':500,'installerName':name,'installerSha256':m.shared.digest(payload),'installerBytes':len(payload),'manifestSha256':m.shared.digest(raw),'validationReceiptSha256':m.shared.digest(receipt)}
    files={name:payload,'gitdesktop-preview-build.json':raw,'refactor-preview-v3-validation.json':receipt}
    return p,r,files,manifest
class Guards(unittest.TestCase):
    def test_unpopulated_old_or_wrong_architecture_pins_fail(self):
        p,r,_,_=fixture()
        good={'schemaVersion':1,'status':'pinned-exact-local-context-preview-v3','preview':p,'platforms':{m.PLATFORM:r}}
        self.assertEqual(m.pins(good),good)
        for bad in [dict(good,status='awaiting-actual-new-arm64-preview-producer',preview=None,platforms={}),dict(good,preview=dict(p,source=m.old.EXPECTED_MAC_NATIVE['source'])),dict(good,platforms={'macos-x86_64':r}),dict(good,platforms={m.PLATFORM:dict(r,installerName='../'+r['installerName'])})]:
            with self.assertRaises(ValueError):m.pins(bad)
    def test_new_exact_three_members_and_scope_fail_closed(self):
        p,r,files,manifest=fixture()
        check=lambda g:self.assertEqual(g,manifest['productScope']['validation'])
        self.assertEqual(m.preview_members(files,p,r,check)[1],files[r['installerName']])
        for f in [dict(files,foreign=b'x'),{k:v for k,v in files.items() if k!='refactor-preview-v3-validation.json'},dict(files,**{'refactor-preview-v3-validation.json':b'changed'}),dict(files,**{r['installerName']:b'tamper'})]:
            with self.assertRaises(ValueError):m.preview_members(f,p,r,check)
        for k,v in [('notarized',True),('workerExecutableAbsent',False),('nativeFixtureExecutableAbsent',False),('externalProviderExecutionClaim',True),('installedUiVerified',True),('sourceSha','f'*40),('packagingTree','f'*40),('kind','prior-preview')]:
            obj=copy.deepcopy(manifest);obj['productScope'][k]=v;raw=json.dumps(obj).encode()
            with self.assertRaises(ValueError):m.preview_members(dict(files,**{'gitdesktop-preview-build.json':raw}),p,dict(r,manifestSha256=m.shared.digest(raw)),check)
    def test_source_gate_not_complete_or_wrong_source_rejected_before_fetch(self):
        _,_,_,manifest=fixture();g=manifest['productScope']['validation']
        get=lambda key:json.dumps({'id':m.GATE_RUN,'run_attempt':1,'head_sha':m.SOURCE,'repository':{'id':m.api.REPO_ID},'head_repository':{'id':m.api.REPO_ID},'run_number':203,'event':'workflow_dispatch','head_branch':'test/plugin-platform-v1.1-compile','path':'.github/workflows/e2e-regression.yml','status':'in_progress','conclusion':None} if key.startswith('actions/') else {'sha':m.SOURCE,'tree':{'sha':m.TREE}})
        with self.assertRaises(ValueError):m.validate_gate(g,get)
        with self.assertRaises(ValueError):m.validate_gate(dict(g,sourceSha='f'*40),get)
    def test_registration_preflight_never_reads_preexisting_file_or_foreign_link(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t);p=root/'synthetic';q=root/'other'
            self.assertEqual(d.registration_inventory([p],root,False),{str(p):{'exists':False}})
            p.write_bytes(b'synthetic only')
            with self.assertRaises(ValueError):d.registration_inventory([p],root,False)
            q.symlink_to(p)
            with self.assertRaises(ValueError):d.registration_inventory([q],root,True)
            self.assertEqual(d.registration_inventory([p],root,True)[str(p)]['sha256'],m.shared.digest(b'synthetic only'))
if __name__=='__main__':unittest.main()
