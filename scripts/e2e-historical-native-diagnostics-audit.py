"""Fixed historical Linux NAT007 union; not canonical, signed, physical or SEC002."""
import argparse, importlib.util, json, pathlib, re, struct
HERE=pathlib.Path(__file__).resolve().parent
def module(name):
    s=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
h=module('e2e-historical-scope-audit');f=h.frozen;req=h.req
POLICY='native-frozen-linux-diagnostics-v1'
FILE='test/e2e/catalog/historical-native-diagnostics-proof.json'
BRANCH='test/e2e-native-functional-frozen'
# Exact two successful Linux jobs; neither whole overall run is asserted green.
PINS={
 'linux/diagnostics':(52113413746,161141406782,161141643071,17978365468,180538,'be5acaa7773b129355cf30fc2704a369efd91bd045337c8da25a1234d669d779','edf4e6300d27e44cb114235b9b1c8c244c596a01','6241a5b773eac06eed6c8af057de7a0e91a7e32b','Actual new native WebDriver E2E in exact fresh isolated fixture',18482,'21151'),
 'linux/diagnostics-export':(52158014488,161284104940,161284294598,17995780226,182408,'f7e77ba925896f4848f65208b36cd1c270107cb0fb1a4bc58c0a4fea347346ef','afb33733617b4882c2f7e4a56e6ad11776d0f712','0832e014f262a0bb16b4804b9485216242bfce6d','Actual new isolated native diagnostics and hostile clipboard controls (non-admission)',19276,'14929')
}
SCRIPT_BLOBS={
 PINS['linux/diagnostics'][6]:{'scripts/e2e-native-diagnostics-privacy.mjs':'2aed5567c353a1904aded823c86104cfb68f71a8'},
 PINS['linux/diagnostics-export'][6]:{'scripts/e2e-native-diagnostics-privacy.mjs':'17ea82ad61bf903231d5f1024955e747dd55cf21','scripts/e2e-native-diagnostics-export.mjs':'97086fe2f0a047281a157b9f64ceec135e5845cb','scripts/e2e-native-diagnostic-save-linux.py':'33706aa21292ca0a19a0460318c15b5906f7732e'}
}
JOB={'conclusion':'success','durationSeconds':801.0,'end':'2026-12-27T09:57:02Z','jobId':161064704460,'name':'Native Linux shadow build (not baseline admission)','start':'2026-12-27T09:43:41Z'}
ART={'artifactId':17968088513,'metadataSize':31388175,'name':'e2e-native-linux-build-shadow-52089505285-attempt-1','sha256':'c40f2b440d369fcffeba85e34cc214976c5f8345c9eaff2916678048671d74b9'}
def row(id,name,details):return dict(id=id,name=name,details=details,result='passed')
def yes(*keys):return dict.fromkeys(keys,True)
BASE=[
 row('GE-APP-001','real fresh-profile WebView starts',yes('tauri')),
 row('GE-REP-001','native folder picker opens actual checkout and Changes',{'branch':'main','headUnchanged':True}),
 row('GE-GIT-001','real GUI Stage changes only index',yes('exactIndex','headUnchanged','workingFileUnchanged','branchUnchanged')),
 row('GE-GIT-001','real GUI Unstage preserves working file and HEAD',yes('indexRestored','workingFileUnchanged','headUnchanged','branchUnchanged'))]
EXPORT_HASH='e80564ed4054d4961013f4bf822238301938424d358815d542de0ba7d788b9f5'
ROWS={
 'linux/diagnostics':BASE+[
 row('GE-SEC-002','native diagnostics malformed storage private error and explicit copy only',yes('realNativeBackend','actualOsClipboard','malformedSyntheticStorageRejected','exactTimeRange','retry','noRawCanaryInVisibleReport')),
 row('GE-NAT-007','native diagnostics generated report and explicit exact clipboard copy',yes('realNativeBackend','actualOsClipboard','exactPreview','rangeAndRetry'))],
 'linux/diagnostics-export':BASE+[
 row('GE-NAT-007','actual native custom range inclusive boundary and 30-day retention fixture',yes('realNativeBackend','exactCustomRange','exactRetentionRows','partialCase')),
 row('GE-NAT-007','actual native Save dialog cancellation and exact private UTF-8 export',{**yes('realNativeBackend','actualOsSaveDialog','canceledNoFile','exactBytes','clipboardUnchanged','partialCase'),'postSaveTypedRefreshRows':2,'byteLength':317,'sha256':EXPORT_HASH}),
 row('GE-SEC-002','actual native explicit private diagnostic export contains only typed range rows',{**yes('actualOsSaveDialog','noAutomaticCopy','exactTypedRows','partialCase'),'byteLength':317,'sha256':EXPORT_HASH})]}
def check_rows(name,rows):
    req(rows==ROWS[name] and len({(x['id'],x['name']) for x in rows})==len(rows),'wrong, failed, foreign or incomplete historical diagnostic marker')
def producer_raw(raw):
    with h.open_zip(raw,f.SIZE,f.ARCHIVE,256*1024*1024) as z:
        req(set(z.namelist())==h.old.BUILD_FILES,'original frozen producer roster')
        m=h.parse(z.read('manifest.json'));req(h.sha(z.read('manifest.json'))==f.MANIFEST and h.sha(z.read('test-config.json'))==h.CONFIG,'original exact manifest/config')
        req(m['context']==f.PRIOR and m['tree']==f.TREE and m['builderJobId']==f.JOB and m['sourceIdentity']==h.ident(f.PRIOR['source'],f.TREE),'historical source/build identity')
        for n in h.old.BUILD_FILES-{'manifest.json'}:
            b=z.read(n);req(m['files'][n]=={'sha256':h.sha(b),'size':len(b)} and b,'exact original member '+n)
        b=z.read('gitdesktop');req(b[:6]==b'\x7fELF\x02\x01' and struct.unpack('<H',b[18:20])[0]==62 and h.sha(b)==f.BINARY and h.sha(z.read('tauri-driver'))==f.DRIVER,'actual native x86_64 ELF and exact driver')
    return {'manifest':m,'job':JOB,'artifact':ART}
def raw(name,bytes_,producer):
    run,_,jid,aid,size,sha,source,tree,_,pid,start=PINS[name];scenario=name.split('/')[1]
    with h.open_zip(bytes_,size,sha) as z:
        j=lambda n:h.parse(z.read(n))
        v=j('frozen-build-frozen-provenance.json');m=j('frozen-build-manifest.json');q=j('native-case-evidence.json');n=j('network-isolation.json');pr=j('shadow-process-summary.json')
        req(v=={'schemaVersion':1,'scope':f.SCOPE,'currentTest':{'run':run,'attempt':1,'source':source,'tree':tree,'sourceIdentity':h.ident(source,tree),'scenario':scenario},'historicalBuild':{'context':f.PRIOR,'tree':f.TREE,'job':producer['job'],'artifact':producer['artifact'],'manifestSha256':f.MANIFEST,'binarySha256':f.BINARY,'driverSha256':f.DRIVER},'consumerAbi':m['abi'],'caseResultsReused':False,'signedReleaseClaim':False,'currentBuildByteEquivalenceClaim':False},'exact no-build historical producer/current source')
        req(m==producer['manifest'] and h.sha(z.read('frozen-build-manifest.json'))==f.MANIFEST and h.sha(z.read('frozen-build-test-config.json'))==h.CONFIG,'exact embedded producer bytes')
        req(q['schemaVersion']==1 and q['platform']=='linux' and q['layer']=='native' and q['sourceSha']==source and q['sourceTree']==tree and q['sourceIdentity']==h.ident(source,tree) and q['githubRunId']==str(run) and q['outcome']=='subchecks-passed' and q['scenario']==scenario,'historical raw native report identity')
        check_rows(name,q['checks'])
        root=n['fixtureRoot'];req(n['result']=='passed' and n['childExitCode']==0 and n['scenario']==scenario and n['githubRunId']==str(run) and n['sourceSha']==source and n['uid']>0 and n['gid']>0 and n['supplementaryGroups']==[] and n['parentNetns']!=n['privateNetns'] and n['parentMountns']!=n['privateMountns'],'actual isolated disposable namespace')
        req(all(n[k] is True for k in ('capabilitiesDropped','noNewPrivileges','credentialEnvironmentAllowlistOnly','freshGhConfig','freshGlabConfig','sysfsRemountedPrivate','loopbackOnly','noNonLoopbackRoutes')) and n['defaultRoute'] is False,'actual isolation flags')
        for k in ('networkBefore','networkAfter'):
            w=n[k];req(w['interfaces']==w['sysfsInterfaces']==['lo'] and w['nonLoopbackRoutes']==0 and w['defaultRoute'] is False,'actual loopback-only')
        req(re.fullmatch(r'/home/runner/work/_temp/ge-native-e2e\.[A-Za-z0-9]+',root) and pr=={'fixtureRoot':root,'allExited':True,'binaryUnchanged':True,'sha256':f.BINARY,'launches':[{'pid':pid,'start':start}]},'actual private exact process exit')
        e=j(f'shadow-exec-{pid}-{start}.json');l=j(f'shadow-launch-{pid}-{start}.json')
        req(e['actualProcExe'] is True and e['exactProfile'] is True and e['uid']==n['uid'] and e['fixtureRoot']==root and e['binary']==root+'/gitdesktop' and e['sha256']==f.BINARY and e['pid']==pid and e['start']==start and all(e[k]==l[k] for k in ('fixtureRoot','binary','sha256','pid','start')),'actual scoped binary/profile identity')
        req(j('shadow-driver-summary.json')=={'driverSha256':f.DRIVER} and j('shadow-cleanup.json')=={'removedExactFixture':True,'childExitCode':0},'actual native fixture cleanup')
        pics=[x for x in z.namelist() if x.endswith('.png')];req(pics,'missing actual native screenshot')
        for x in pics:h.signed.q.png(z,x)
        # Report payload intentionally remains private: the actual scoped source
        # asserts typed rows/bytes, exact range, clipboard and retention before
        # emitting these fixed receipts. Do not require raw secret/canary bytes.
    return {'artifactId':aid,'archiveSha256':sha,'rawVerified':True}
def source(root,head,tree):
    h.local_source(root,head,tree)
    for name,blob in SCRIPT_BLOBS[head].items():
        req(h.git(root,'rev-parse',head+':'+name).decode().strip()==blob,'exact reviewed historical diagnostic assertion source '+name)
def scope():
    pins={}
    for name,(run,_,job,aid,size,sha,head,tree,*_) in PINS.items():pins[name]=dict(runId=run,runAttempt=1,jobId=job,artifactId=aid,size=size,sha256=sha,sourceSha=head,sourceTree=tree)
    return {'schemaVersion':1,'repository':h.REPO,'repositoryId':h.REPO_ID,'baseline':{'sha':h.B,'tree':h.BT},'policy':POLICY,'canonicalNativeDenominator':96,'canonicalAdmissionChanged':False,'caseAdmitted':False,'eligible':[{'caseId':'GE-NAT-007','layer':'native','platform':'linux','scenarios':list(PINS)}],'rawScenarios':pins,'rawProducers':{'linux':{'context':f.PRIOR,'tree':f.TREE,'job':JOB,'artifact':ART,'manifestSha256':f.MANIFEST,'binarySha256':f.BINARY,'driverSha256':f.DRIVER}},'assertionSourceBlobs':SCRIPT_BLOBS}
def audit(root,get=h.old.github_get):
    producer=h.verify_producer(get,root);req(producer['job']==JOB and producer['artifact']==ART,'actual exact original producer metadata')
    checked={}
    for name,(run,sid,jid,aid,size,sha,head,tree,step,*_) in PINS.items():
        h.exact_run(get,run,head,tree,BRANCH);source(root,head,tree)
        jobs=h.jobs_of(get,run);arts=h.arts_of(get,run)
        h.exact_job(jobs,sid,'NON-ADMISSION frozen functional exact scope',run,head)
        scenario=name.split('/')[1]
        h.exact_job(jobs,jid,f'NON-ADMISSION native WebDriver functional E2E ({scenario})',run,head,('Authenticate immutable prior raw binary and current frozen test source, no build',step,'Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'))
        artifact=f'nonadmission-frozen-native-functional-{scenario}-{run}-attempt-1'
        h.exact_artifact(get,arts,run,head,aid,artifact,size,sha);h.upload_log(get,jid,artifact,sha,aid)
        checked[name]=raw(name,get(f'actions/artifacts/{aid}/zip'),producer)
    return {**scope(),'verifiedRaw':checked}
def proof(root):
    b=(root/FILE).read_bytes();req(h.sha(b)==SHA,'fixed historical diagnostics manifest digest')
    p=scope();want={**p,'verifiedRaw':{n:{'artifactId':v['artifactId'],'archiveSha256':v['sha256'],'rawVerified':True} for n,v in p['rawScenarios'].items()}}
    req(h.parse(b)==want,'exact one historical Linux diagnostic Case');return want
def expected(root,case,platform):
    req((case,platform)==('GE-NAT-007','linux'),'unreviewed historical Native cell')
    p=proof(root);runs=list(p['rawScenarios'].values());latest=max(runs,key=lambda x:x['runId'])
    return {'id':case,'platform':platform,'conclusion':'passed','scope':'historical-native-instrumented-functional','baselineSha':h.B,'baselineTree':h.BT,'policy':POLICY,'runId':latest['runId'],'runAttempt':1,'testedSourceSha':latest['sourceSha'],'testedTree':latest['sourceTree'],'proofFile':FILE,'proofSha256':SHA,'sourceRuns':runs}
SHA='1162944ebf01686c661c47b02a93e57ecca27ee83b416f8b0b0b307a9573d1f6'
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--verify-manifest',action='store_true');p.add_argument('--raw-directory',type=pathlib.Path);a=p.parse_args()
    if a.raw_directory:
        h.local_source(HERE.parent,f.PRIOR['head'],f.TREE)
        producer=producer_raw((a.raw_directory/f'{f.ARTIFACT}.zip').read_bytes());checked={}
        for name,(_,_,_,aid,_,_,head,tree,*_) in PINS.items():
            source(HERE.parent,head,tree);checked[name]=raw(name,(a.raw_directory/f'{aid}.zip').read_bytes(),producer)
        result={**scope(),'verifiedRaw':checked}
    else:result=audit(HERE.parent)
    if a.verify_manifest:req(result==proof(HERE.parent),'actual historical replay differs')
    print(json.dumps(result,indent=2))
