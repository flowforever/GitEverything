"""Exact historical frozen Linux SEC002 synthetic raw cohort. No signed or general network authority."""
import argparse,hashlib,importlib.util,io,json,pathlib,re,sys,zipfile,stat
def req(x,msg):
 if not x:raise ValueError(msg)
def strictints(a):
 return all(type(x) is int for x in a)
def sha(b):return hashlib.sha256(b).hexdigest()
RUN=52487543335;SOURCE="72f4b2b2d0e24bcfaeddfb1c5b8157d40fd635bb";TREE="a1783fa1a053fc17b97a4873def3990303859f21";BASE="12e765ef63790bd41900bcd0164e088ae2a8b520";BASE_TREE="bdaa0a50a89c8b4f76e02c0655bef056438c1043";SCENARIO="forge-gui-security-clipboard"
PROD=17968088513;PROD_SHA="c40f2b440d369fcffeba85e34cc214976c5f8345c9eaff2916678048671d74b9";BINARY="70541d7ff8c40bed9642b51774f4081c245ade5788bb10bb95daddcec2853779";DRIVER="1a8a17d58e5bfa6652a234ec1e16e0f7f2e7031e6b6285daa589e5c733f743c5";MANIFEST="060de4ed80b72c3a0c4474f5f3d48e0087d02aa04975cb8bffb522aae4a45131";CONFIG="051dedb0c60ac30a7ad5fc2eec2fd7049adf82092f84bc36cddb654e3b75fe8c"
KNOWN=(b"synthetic-e2e-token",b"synthetic-hook-payload-must-not-persist",rb"SYNTHETIC-PRIVATE-[0-9a-f-]{36}",rb"GE-SYNTHETIC-EXPORT-PRIVATE-[0-9a-f-]{36}")
def scan(b):
 req(not any(re.search(v,b,re.I) for v in KNOWN),"known synthetic secret pattern in raw evidence")
def expected_network():
 counts={"beforeProbe":0,"afterFirstProbe":1,"afterFirstPositive":1,"phases":[{"input":i,"before":1,"afterFocus":1,"afterObservation":1,"afterScreenshot":1} for i in [1,2,3]],"beforeSecondProbe":1,"afterSecondProbe":2,"afterSecondPositive":2,"afterClose":2}
 obs=[{"label":"before-probe","count":0},{"label":"after-first-probe","count":1},{"label":"after-first-positive","count":1}]
 obs.extend({"label":f"input-{i}-{p}","count":1} for i in [1,2,3] for p in ["before","after-focus","after-observation","after-screenshot"])
 obs.extend({"label":p,"count":n} for p,n in [("before-second-probe",1),("after-second-probe",2),("after-second-positive",2),("after-close",2)])
 details={"privateLoopbackListener":True,"independentReachabilityBeforeAfter":True,"deniedTcpConnections":0,"cumulativeCounters":counts,"approvedBeforeAfter":[5,6],"hostileInputs":3,"actualX11Clipboard":True,"watchUnchanged":True,"gitUnchanged":True,"partialCase":True}
 return [{"caseId":"GE-SEC-002","name":"actual unapproved loopback clipboard destinations produce zero cumulative TCP through both probes and complete observer retirement","result":"passed","details":details}],obs
def report(q):
 req(q["schemaVersion"]==1 and q["journey"]=="security-clipboard" and q["scenario"]==SCENARIO and q["platform"]=="linux" and q["sourceSha"]==SOURCE and q["sourceTree"]==TREE and q["githubRunId"]==str(RUN) and q["securityPhase"]=="network" and q["outcome"]=="subchecks-passed","wrong exact new actual report")
 req(q["sourceIdentity"]=={"sourceSha":SOURCE,"sourceTree":TREE,"baselineSha":BASE,"baselineTree":BASE_TREE,"checkedBase":BASE,"sourceRelation":"exact-product-test-only-delta","productEquivalent":True,"nonTestChanges":[],"releaseVerified":False},"wrong frozen product identity")
 req(q["caseAdmitted"] is False and q["realAccountUsed"] is False and q["remoteWrites"] is False and q["applicationSha256"]==BINARY and q["localGitObservedStateUnchanged"] is True and q["comparisonBefore"]==q["comparisonAfter"] and q["beforeGit"]==q["afterGit"],"wrong synthetic/Git/remote scope")
 req(q["securityNetworkSeedProof"]=={"openClipboardMergeRequests":True,"exactPrivateSeed":True,"autoFetch":False,"analyticsEnabled":False,"recordReplay":False} and all(type(x) is bool for x in q["securityNetworkSeedProof"].values()),"missing exact actual pre-UI private clipboard seed readback")
 checks,obs=expected_network();req(q["checks"]==checks and q["securityNetworkObservations"]==obs,"wrong exact absolute counter/check roster")
 # Decode type strictly: Python True == 1, False == 0 is not a numeric receipt.
 actual=q["checks"][0]["details"];c=actual["cumulativeCounters"];req(strictints([actual["deniedTcpConnections"],actual["hostileInputs"],*actual["approvedBeforeAfter"],*([v for k,v in c.items() if k!="phases"]),*[v for row in c["phases"] for v in row.values()],*[x["count"] for x in q["securityNetworkObservations"]]]),"wrong integer counter types")
 req(all(x["method"]=="GET" or x["method"]=="POST" and x["path"]=="/api/graphql" for x in q["appRequests"]),"unexpected remote write")
 for i in [5,6]:req(any(x["host"]=="gitlab.e2e.test" and x["method"]=="GET" and x["path"]==f"/api/v4/projects/team%2Fproject/merge_requests/{i}" for x in q["cliProcessTraces"]),"missing actual positive app-owned CLI request")
 return {"actualCounterObservations":len(obs),"actualTotalAcceptedConnections":2,"knownProbeConnections":2,"deniedTcpConnections":0}
def network_raw(b,expected_size,expected_sha):
 req(len(b)==expected_size and sha(b)==expected_sha,"wrong actual archive size/digest")
 with zipfile.ZipFile(io.BytesIO(b)) as z:
  names=z.namelist();req(len(names)==len(set(names)) and 0<len(names)<40 and sum(x.file_size for x in z.infolist())<4*1024*1024 and z.testzip() is None,"bad exact raw ZIP")
  for x in z.infolist():
   p=pathlib.PurePosixPath(x.filename);req(not p.is_absolute() and ".." not in p.parts and "\\" not in x.filename and not stat.S_ISLNK(x.external_attr>>16),"unsafe archive path")
   scan(z.read(x.filename))
  j=lambda n:json.loads(z.read(n));q=j("forge-gui-evidence.json");proof=report(q);p=j("frozen-build-frozen-provenance.json");m=j("frozen-build-manifest.json")
  req(p["currentTest"]["run"]==RUN and p["currentTest"]["source"]==SOURCE and p["currentTest"]["tree"]==TREE and p["currentTest"]["attempt"]==1 and p["currentTest"]["scenario"]==SCENARIO and p["currentTest"]["sourceIdentity"]==q["sourceIdentity"] and p["historicalBuild"]["artifact"]["artifactId"]==PROD and p["historicalBuild"]["artifact"]["sha256"]==PROD_SHA and p["historicalBuild"]["manifestSha256"]==MANIFEST and p["historicalBuild"]["binarySha256"]==BINARY and p["historicalBuild"]["driverSha256"]==DRIVER and p["caseResultsReused"] is False and p["signedReleaseClaim"] is False and p["currentBuildByteEquivalenceClaim"] is False,"wrong immutable producer/consumer")
  req(sha(z.read("frozen-build-manifest.json"))==MANIFEST and sha(z.read("frozen-build-test-config.json"))==CONFIG and m["files"]["gitdesktop"]["sha256"]==BINARY and m["files"]["tauri-driver"]["sha256"]==DRIVER,"wrong exact staged build")
  n=j("network-isolation.json");f=j("forge-host-isolation-summary.json");c=j("shadow-cleanup.json");pr=j("shadow-process-summary.json")
  req(n["sourceSha"]==SOURCE and n["githubRunId"]==str(RUN) and n["scenario"]==SCENARIO and n["result"]=="passed" and n["childExitCode"]==0 and n["uid"]>0 and n["gid"]>0 and n["supplementaryGroups"]==[] and n["parentNetns"]!=n["privateNetns"] and n["parentMountns"]!=n["privateMountns"] and n["networkBefore"]==n["networkAfter"],"wrong actual isolated kernel network and UID scope")
  req(all(n[x] is True for x in ["capabilitiesDropped","noNewPrivileges","credentialEnvironmentAllowlistOnly","freshGhConfig","freshGlabConfig","sysfsRemountedPrivate","loopbackOnly","noNonLoopbackRoutes"]) and n["defaultRoute"] is False,"wrong actual network flags")
  for k in ["networkBefore","networkAfter"]:req(n[k]["interfaces"]==n[k]["sysfsInterfaces"]==["lo"] and n[k]["nonLoopbackRoutes"]==0 and n[k]["defaultRoute"] is False,"wrong actual route roster")
  req(f["sourceSha"]==SOURCE and f["githubRunId"]==str(RUN) and f["hostStateBefore"]==f["hostStateAfter"] and f["hostStateUnchanged"] is True and f["childExitCode"]==0 and c=={"removedExactFixture":True,"childExitCode":0},"wrong host/fixture cleanup")
  req(pr["fixtureRoot"]==n["fixtureRoot"] and pr["allExited"] is True and pr["binaryUnchanged"] is True and pr["sha256"]==BINARY and len(pr["launches"])==1,"wrong actual process retirement")
  launch=pr["launches"][0];pid=launch["pid"];start=launch["start"];e=j(f"shadow-exec-{pid}-{start}.json");l=j(f"shadow-launch-{pid}-{start}.json");req(e["actualProcExe"] is True and e["exactProfile"] is True and e["uid"]==n["uid"] and e["fixtureRoot"]==n["fixtureRoot"] and e["binary"]==n["fixtureRoot"]+"/gitdesktop" and e["sha256"]==BINARY and e["pid"]==pid and e["start"]==start and all(e[k]==l[k] for k in ["fixtureRoot","binary","sha256","pid","start"]),"wrong actual owned native process identity")
  req(j("shadow-driver-summary.json")=={"driverSha256":DRIVER},"wrong actual unchanged driver")
  for i in [1,2,3]:req(z.read(f"forge-security-clipboard-{i}.png")[:8]==b"\x89PNG\r\n\x1a\n","missing raw actual screenshots")
  return {"source":SOURCE,"tree":TREE,"run":RUN,"sha256":expected_sha,"bytes":expected_size,"crcMembers":len(names),"exactFrozenProducer":PROD,"knownFixturePatternHits":0,"noNativeAdmissionYet":True,**proof}
HERE=pathlib.Path(__file__).resolve().parent
def load(name):
    spec=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
d=load('e2e-historical-native-diagnostics-audit');h=d.h
sec=load('e2e-historical-native-sec001-linux-audit')
KEYS={('GE-SEC-002','linux')};POLICY='native-frozen-sec002-linux-v1';FILE='test/e2e/catalog/historical-native-sec002-linux-proof.json'
BRANCH='test/e2e-native-functional-frozen'
H_HEAD='8293521f41191dad54faecc152bf8aa1d4967093';H_TREE='61ed97825fc8ce1e0a90ad80a434b1101210e5f9'
H_RUN=52445287496;H_JOB=162238174015;H_ART=18113012862;H_SIZE=184436;H_SHA='8584a0efea907ef2a1d92195715e790e06c5be0cec95887680fa7a9f41bc9227'
N_JOB=162377513145;N_ART=18129119231;N_SIZE=215930;N_SHA='c3a57a88c8fb8a48a4f65e96a6e57dbcde967697e3f5b5985c1804a2c3387f5a'
def info(run,job,art,size,digest,head,tree):
    return dict(runId=run,runAttempt=1,jobId=job,artifactId=art,size=size,sha256=digest,sourceSha=head,sourceTree=tree)
PINS={k:info(v[0],v[2],v[3],v[4],v[5],v[6],v[7]) for k,v in d.PINS.items()}
PINS['linux/hook-payload']=info(H_RUN,H_JOB,H_ART,H_SIZE,H_SHA,H_HEAD,H_TREE)
PINS['linux/network']=info(RUN,N_JOB,N_ART,N_SIZE,N_SHA,SOURCE,TREE)
HOOK_BLOBS={'scripts/e2e-native-agent-progress-candidate.mjs':'0b1db73500ebf34c0f584a6a04d1f6be8713562f','scripts/e2e-native-agent-progress.mjs':'8d45acacd0f4a1e5b6c4afdc5f892ef04de6662b','scripts/e2e-native-supplemental.mjs':'94dd1a74e468e2cfcf8b00f7a561ddf433daaae0'}
NETWORK_BLOBS={'scripts/e2e-native-forge-security-clipboard.mjs':'349d6d888506b62b04680d4ee93523f726d2b87e','scripts/e2e-native-forge-gui.mjs':'9b3b8b8c46825da0520a3d82c25fd1cd98d1b168','scripts/e2e-native-forge-mr-journey.mjs':'5a8d5ff352f2dda430499fbd7d761726fe525709'}
SCOPE_JOBS={**{v[0]:v[1] for v in d.PINS.values()},H_RUN:162237986589,RUN:162377233637}
CATEGORIES=['unapproved-private-loopback-destination-cumulative-refusal','synthetic-private-canary-malformed-storage-and-explicit-copy','typed-private-diagnostic-export-cancel-and-no-automatic-copy','actual-artifact-and-job-log-known-synthetic-pattern-absence','supplemental-shipped-hook-payload-exclusion']
SOURCE_BLOBS={**d.SCRIPT_BLOBS,H_HEAD:HOOK_BLOBS,SOURCE:NETWORK_BLOBS}
def verify_sources(root):
    for key,r in PINS.items():
        if key in d.PINS:d.source(root,r['sourceSha'],r['sourceTree'])
        else:sec.source_paths(root,r['sourceSha'],r['sourceTree'])
    for head,paths in SOURCE_BLOBS.items():
        for path,blob in paths.items():req(h.git(root,'rev-parse',head+':'+path).decode().strip()==blob,'wrong exact SEC002 assertion source')
def hook_raw(b,producer):
    with h.open_zip(b,H_SIZE,H_SHA) as z:
        req(len(z.namelist())==23,'wrong Hook raw roster')
        for name in z.namelist():scan(z.read(name))
        j=lambda n:h.parse(z.read(n))
        v=j('frozen-build-frozen-provenance.json');m=j('frozen-build-manifest.json');q=j('native-case-evidence.json');n=j('network-isolation.json');pr=j('shadow-process-summary.json');summary=j('agent-hook-candidate-summary.json');obs=j('native-agent-hook-observations.json')
        req(v['historicalBuild']['artifact']==producer['artifact'] and v['historicalBuild']['job']==producer['job'] and m==producer['manifest'] and v['historicalBuild']['binarySha256']==BINARY and v['signedReleaseClaim'] is False and v['caseResultsReused'] is False and v['currentTest']=={'run':H_RUN,'attempt':1,'source':H_HEAD,'tree':H_TREE,'scenario':'agent-hook-candidate','sourceIdentity':h.ident(H_HEAD,H_TREE)},'wrong exact Hook producer/source')
        req(q['sourceSha']==H_HEAD and q['sourceTree']==H_TREE and q['githubRunId']==str(H_RUN) and q['scenario']=='agent-hook-candidate' and q['outcome']=='subchecks-passed' and q['sourceIdentity']==h.ident(H_HEAD,H_TREE),'wrong exact actual Hook report')
        marker=[x for x in q['checks'] if x['name']=='native hook refuses wrong-checkout and malformed Codex session opens and inbox excludes payload']
        req(marker==[{'id':'GE-AG-001','name':'native hook refuses wrong-checkout and malformed Codex session opens and inbox excludes payload','details':{'negativeOnly':True,'entry':'direct-native-ipc-and-shipped-hook-process','syntheticProvider':True,'noUserFiles':True,'notUiOrRealProvider':True},'result':'passed'}],'wrong exact Hook payload refusal')
        req(n['result']=='passed' and n['childExitCode']==0 and n['loopbackOnly'] is True and n['noNonLoopbackRoutes'] is True and n['credentialEnvironmentAllowlistOnly'] is True and n['parentNetns']!=n['privateNetns'] and n['parentMountns']!=n['privateMountns'] and n['networkBefore']==n['networkAfter'],'wrong actual Hook isolation')
        req(pr['fixtureRoot']==n['fixtureRoot'] and pr['allExited'] is True and pr['binaryUnchanged'] is True and pr['sha256']==BINARY and j('shadow-cleanup.json')=={'removedExactFixture':True,'childExitCode':0} and j('shadow-driver-summary.json')=={'driverSha256':DRIVER},'wrong Hook actual cleanup')
        F=['native-case-evidence.json','network-isolation.json','native-agent-hook-observations.json']
        req(summary['rawSha256']=={f:sha(z.read(f)) for f in F} and summary['sourceSha']==H_HEAD and summary['sourceTree']==H_TREE and summary['githubRunId']==str(H_RUN) and summary['candidateMarkers']==5 and summary['result']=='candidate-subchecks-passed' and summary['nativeCellAdmitted'] is False,'wrong actual independent Hook summary')
        req(len(obs['hookReceipts'])==10 and all(strictints([x['exitCode'],x['stdoutBytes'],x['stderrBytes']]) and [x['exitCode'],x['stdoutBytes'],x['stderrBytes']]==[0,0,0] for x in obs['hookReceipts']),'wrong actual Hook process stream absence')
        req(obs['wrongCheckout']['repoPath']==obs['repo'] and re.search('not recorded for the selected worktree',obs['wrongCheckout']['error'],re.I) and obs['invalidSession']['repoPath']==obs['worktree'] and re.search('Invalid Codex session ID',obs['invalidSession']['error'],re.I),'missing actual Hook context refusal')
    return {'artifactId':H_ART,'archiveSha256':H_SHA,'rawVerified':True,'crcMembers':23,'knownSyntheticPatternHits':0,'supplementalHookReceipts':10}
def diagnostic_raw(name,b,producer):
    proof=d.raw(name,b,producer)
    with h.open_zip(b,PINS[name]['size'],PINS[name]['sha256']) as z:
        req(len(z.namelist())==21,'wrong diagnostic actual archive roster')
        for n in z.namelist():scan(z.read(n))
    return {**proof,'crcMembers':21,'knownSyntheticPatternHits':0}
def read_network(b):
    x=network_raw(b,N_SIZE,N_SHA)
    req(x['crcMembers']==16,'wrong exact network raw roster')
    return {'artifactId':N_ART,'archiveSha256':N_SHA,'rawVerified':True,'crcMembers':16,'knownSyntheticPatternHits':0,'actualCounterObservations':19,'actualTotalAcceptedConnections':2,'knownProbeConnections':2,'deniedTcpConnections':0,'actualPrivateSeedReadback':True}
def checked_default():
    return {**{key:{'artifactId':r['artifactId'],'archiveSha256':r['sha256'],'rawVerified':True,'crcMembers':21,'knownSyntheticPatternHits':0} for key,r in PINS.items() if key in d.PINS},'linux/hook-payload':{'artifactId':H_ART,'archiveSha256':H_SHA,'rawVerified':True,'crcMembers':23,'knownSyntheticPatternHits':0,'supplementalHookReceipts':10},'linux/network':{'artifactId':N_ART,'archiveSha256':N_SHA,'rawVerified':True,'crcMembers':16,'knownSyntheticPatternHits':0,'actualCounterObservations':19,'actualTotalAcceptedConnections':2,'knownProbeConnections':2,'deniedTcpConnections':0,'actualPrivateSeedReadback':True}}
def scope():
    return {'schemaVersion':1,'repository':h.REPO,'repositoryId':h.REPO_ID,'baseline':{'sha':h.B,'tree':h.BT},'policy':POLICY,'canonicalNativeDenominator':96,'canonicalAdmissionChanged':False,'caseAdmitted':False,'eligible':[{'caseId':'GE-SEC-002','layer':'native','platform':'linux','scenarios':list(PINS)}],'rawScenarios':PINS,'rawProducer':{'context':d.f.PRIOR,'tree':d.f.TREE,'job':d.JOB,'artifact':d.ART,'manifestSha256':d.f.MANIFEST,'binarySha256':d.f.BINARY,'driverSha256':d.f.DRIVER},'assertionSourceBlobs':SOURCE_BLOBS,'requiredCategories':CATEGORIES,'arbitraryRealSecretsOrAllNetworkDestinationsClaimed':False,'realAccountClaimed':False,'signedReleaseClaimed':False,'physicalCredit':False,'priorSampledNetworkNotCredited':True}
def proof(root):
    b=(root/FILE).read_bytes();req(sha(b)==SHA,'exact SEC002 fixed manifest')
    want={**scope(),'verifiedRaw':checked_default(),'verifiedJobLogs':{key:{'matchedActualUpload':True,'knownSyntheticPatternHits':0} for key in PINS}}
    req(h.parse(b)==want,'wrong exact one-cell historical SEC002 proof');return want
def expected(root,case,platform):
    req((case,platform) in KEYS,'unreviewed SEC002 cell');p=proof(root);runs=list(p['rawScenarios'].values());latest=max(runs,key=lambda r:r['runId'])
    return dict(id=case,platform=platform,conclusion='passed',scope='historical-native-instrumented-functional',baselineSha=h.B,baselineTree=h.BT,policy=POLICY,runId=latest['runId'],runAttempt=1,testedSourceSha=latest['sourceSha'],testedTree=latest['sourceTree'],proofFile=FILE,proofSha256=SHA,sourceRuns=runs)
def replay_raw(read,producer):
    checked={}
    for key,r in PINS.items():
        b=read(r['artifactId'])
        if key in d.PINS:checked[key]=diagnostic_raw(key,b,producer)
        elif key=='linux/hook-payload':checked[key]=hook_raw(b,producer)
        else:checked[key]=read_network(b)
    req(checked==checked_default(),'exact joined actual raw differs')
    return checked
def audit(root,get=h.old.github_get):
    verify_sources(root)
    producer=h.verify_producer(get,root);req(producer['job']==d.JOB and producer['artifact']==d.ART,'wrong exact immutable live producer')
    logs={}
    for key,r in PINS.items():
        run=r['runId'];head=r['sourceSha'];tree=r['sourceTree'];jid=r['jobId'];aid=r['artifactId'];size=r['size'];digest=r['sha256']
        h.exact_run(get,run,head,tree,BRANCH);jobs=h.jobs_of(get,run);arts=h.arts_of(get,run)
        sj=[x for x in jobs if x['id']==SCOPE_JOBS[run]]
        req(len(sj)==1 and sj[0]['head_sha']==head and sj[0]['status']=='completed' and sj[0]['conclusion']=='success','wrong actual scope job')
        if key in d.PINS:
            label=key.split('/')[1];step=d.PINS[key][8];steps=(step,)
        elif key=='linux/hook-payload':
            label='agent-hook-candidate';steps=('Verify exact coordinated Linux row and actual isolated native journey','Verify unadmitted Hook actual raw observations')
        else:
            label='sec002-network';steps=('Actual isolated SEC002 cumulative network subcheck only',)
        h.exact_job(jobs,jid,f'NON-ADMISSION native WebDriver functional E2E ({label})',run,head,('Authenticate immutable prior raw binary and current frozen test source, no build',*steps,'Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'))
        name=f'nonadmission-frozen-native-functional-{label}-{run}-attempt-1'
        h.exact_artifact(get,arts,run,head,aid,name,size,digest)
        log=get(f'actions/jobs/{jid}/logs');h.old.verify_upload_job(log,name,{'artifactId':aid,'sha256':digest})
        scan(log);logs[key]={'matchedActualUpload':True,'knownSyntheticPatternHits':0}
    checked=replay_raw(lambda aid:get(f'actions/artifacts/{aid}/zip'),producer)
    return {**scope(),'verifiedRaw':checked,'verifiedJobLogs':logs}
SHA='d7088a548bab5db22cefcac1087cc7a3d4a8a8d35bd5f5ef5f59742962262ada'
if __name__=='__main__':
    root=HERE.parent;p=argparse.ArgumentParser();p.add_argument('--raw-directory',type=pathlib.Path);p.add_argument('--verify-manifest',action='store_true');a=p.parse_args()
    if a.raw_directory:
        verify_sources(root);prod=d.producer_raw((a.raw_directory/f'{PROD}.zip').read_bytes());checked=replay_raw(lambda aid:(a.raw_directory/f'{aid}.zip').read_bytes(),prod)
        req(checked==proof(root)['verifiedRaw'],'raw replay differs');print(json.dumps({'actualRawVerified':checked,'liveJobLogsNotRechecked':True,'caseAdmitted':False},indent=2))
    else:
        result=audit(root);req(result==proof(root),'actual live SEC002 raw/log replay differs');print(json.dumps(result,indent=2))
