"""Bounded exact historical Diff layer replay; never edits canonical admissions."""
import argparse, collections, json, re, subprocess
from pathlib import Path
import importlib.util
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('historical',HERE/'e2e-historical-scope-audit.py')
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
req=h.req
PROOF=HERE.parent/'test/e2e/catalog/historical-diff-layers-proof.json'
PROOF_SHA='47cd55b4fbfaa91f1ea3480f1751341d36f911ddc11f44601005012ff28f6a68'
CANDIDATES=PROOF.with_name('historical-diff-layers-candidates.json')
RUN=52089505285
HEAD='b2a6be1cf1b495a7c156af8b8f8893f53fba989b'
SOURCE='d0ae9725ba0f52e87448aaf6f60fdad9a0ff572a'
TREE='090214a979472d9041f135bff4e88ebe3e944c11'
CASES={f'GE-DIF-{n:03}' for n in (1,2,3,4,5,6,8,10,11,12,13,14,15)}
SHARDS={'core','review','lifecycle','work','diff'}
def proof():
    raw=PROOF.read_bytes();req(h.sha(raw)==PROOF_SHA,'reviewed policy digest changed')
    p=h.parse(raw)
    req(set(p['contract'])==set(p['renderer'])==set(p['scope'])==set(p['semanticReview'])==CASES,'case roster')
    req((p['sourceSha'],p['sourceTree'],p['headSha'],p['run'],p['attempt'],p['wholeWorkflowConclusion'])==(SOURCE,TREE,HEAD,RUN,1,'failure'),'policy context')
    req(set(p['artifacts'])==SHARDS|{'canonical','contract'},'artifact roster')
    return p
def source(repo,p):
    h.local_source(repo,SOURCE,TREE)
    req(h.git(repo,'rev-parse',HEAD+'^{tree}').decode().strip()==TREE,'PR head tree differs')
    req(HEAD in h.git(repo,'show','-s','--format=%P',SOURCE).decode().split(),'tested merge not tied to PR head')
    def read(path):return h.git(repo,'show',SOURCE+':'+path)
    for path,digest in p['sourcePins'].items():
        req(h.sha(read(path))==digest,'reviewed source bytes differ: '+path)
    historical=h.parse(read('test/e2e/catalog/cases.json'))
    current=h.parse((Path(repo)/'test/e2e/catalog/cases.json').read_bytes())
    for catalog in (historical,current):
        for key,scope in p['scope'].items():
            row=[r for r in catalog['cases'] if r['id']==key]
            req(len(row)==1 and all(row[0][f]==v for f,v in scope.items()),'frozen acceptance changed: '+key)
    c=h.parse(read('test/e2e/catalog/assertions.json'))['cases']
    r=h.parse(read('test/e2e/catalog/renderer-assertions.json'))['checks']
    for key in CASES:
        req(collections.Counter((a['path'],a['title']) for row in c if row['id']==key for a in row['assertions'])==collections.Counter(map(tuple,p['contract'][key])),'contract registry mismatch: '+key)
        req(collections.Counter((a['suite'],a['id'],a['check'],v) for a in r if a['id']==key for v in a['variants'])==collections.Counter(map(tuple,p['renderer'][key])),'renderer registry mismatch: '+key)
def context(d):
    req(d['sourceSha']==SOURCE and d['sourceTree']==TREE and d['sourceIdentity']==h.ident(SOURCE,TREE) and d['platform']=='linux','raw source identity')
def contract(z,p):
    req(set(z.namelist())=={'contract-case-evidence.json','vitest-report.json','vitest-run.log'},'contract archive roster')
    raw=z.read('vitest-report.json');d=h.parse(z.read('contract-case-evidence.json'));v=h.parse(raw);context(d)
    req(d['githubRunId']==str(RUN) and d['profile']=='all-contract' and d['outcome']=='passed' and d['exitCode']==0 and d['reportSha256']==h.sha(raw)=='f47c4801cca0614ffb847f8e357af21e38488e6404492a3d61f8c620043318f0','contract result identity')
    req(d['actualTests']=={'total':5815,'passed':5815,'failed':0,'pending':0} and v['success'] is True and v['numTotalTests']==v['numPassedTests']==5815 and v['numFailedTests']==v['numPendingTests']==v['numTodoTests']==0,'contract complete test result')
    rows=collections.defaultdict(list)
    for f in v['testResults']:
        prefix='/home/runner/work/GitEverything/GitEverything/'
        req(f['name'].startswith(prefix) and f['status']=='passed','failed test file or wrong path')
        for a in f['assertionResults']:rows[(f['name'][len(prefix):],a['title'])].append(a)
    req(sum(map(len,rows.values()))==5815,'raw test count mismatch')
    req(sum(len(c['assertions']) for c in d['cases'])==866,'raw named contract count mismatch')
    for key in CASES:
        c=[c for c in d['cases'] if c['id']==key]
        req(len(c)==1 and c[0]['level']=='contract' and c[0]['platform']=='linux' and c[0]['coverage']=='partial-subchecks' and c[0]['result']=='subchecks-passed','contract case result')
        req(collections.Counter((a['path'],a['title']) for a in c[0]['assertions'])==collections.Counter(map(tuple,p['contract'][key])),'missing/duplicate contract title')
        for a in c[0]['assertions']:
            matches=rows[a['path'],a['title']]
            req(len(matches)==1 and matches[0]['status']==a['status']=='passed' and matches[0]['fullName']==a['fullName'] and matches[0]['failureMessages']==[],'unproven exact named title')
def marker(row):
    req(set(row)=={'suite','id','check','variant','result'} and row['result']=='passed','invalid renderer marker')
    return tuple(row[k] for k in ('suite','id','check','variant'))
def renderer(z,shards,p):
    prov=h.parse(z.read('artifact-provenance.json'));plan=h.parse(z.read('renderer-shard-plan.json'));b=h.parse(z.read('browser-suite-result.json'));d=h.parse(z.read('renderer-case-evidence.json'))
    for o in (plan,b,d):context(o)
    req((prov['run'],prov['attempt'],prov['head'],prov['source'],prov['tree'],prov['serial'])==(RUN,1,HEAD,SOURCE,TREE,None),'canonical shard provenance')
    req(prov['shards']=={k:p['artifacts'][k] for k in SHARDS},'shard producer pins')
    req(plan['shards']==p['shards'] and plan['planSha256']==b['planSha256']==p['planSha256'],'shard plan identity')
    req(plan['sourceRun']==b['sourceRun']==str(RUN) and plan['runAttempt']==b['runAttempt']=='1' and plan['profile']==b['profile']=='daily' and b['conclusion']=='passed','canonical plan/run outcome')
    req(d['githubRunId']==str(RUN) and d['outcome']=='subchecks-passed' and d['coverage']=='partial-subchecks' and d['layer']=='renderer-e2e' and d['errors']==[],'renderer report outcome')
    suite_names=[v for values in p['shards'].values() for v in values]
    req(len(suite_names)==len(set(suite_names))==36 and {v['name'] for v in plan['suites']}==set(suite_names),'suite partition')
    req(len(b['steps'])==len({s['name'] for s in b['steps']})==48 and b['steps'][-1]=={'name':'renderer-case-evidence','conclusion':'passed'} and all(s['conclusion']=='passed' and s['exitCode']==0 and not s['timedOut'] for s in b['steps'][:-1]),'canonical step outcome')
    actual=[]
    for key,sz in shards.items():
        sr=h.parse(sz.read('shard-result.json'));context(sr)
        req((sr['shard'],sr['planSha256'],sr['sourceRun'],sr['runAttempt'],sr['conclusion'],sr['profile'])==(key,p['planSha256'],str(RUN),'1','passed','daily'),'shard result context')
        req(all(s['conclusion']=='passed' and s['exitCode']==0 and not s['timedOut'] for s in sr['steps']),'failed shard step')
        prefix='shards/'+key+'/'
        req(set(sz.namelist())=={n[len(prefix):] for n in z.namelist() if n.startswith(prefix)},'missing/extra shard members')
        for n in sz.namelist():req(sz.read(n)==z.read(prefix+n),'shard member bytes differ')
        for suite in p['shards'][key]:
            raw=sz.read(suite+'.log');req(raw==z.read(suite+'.log'),'canonical suite log differs')
            matches=[]
            for line in raw.decode('utf-8').splitlines():
                if line.startswith('GE_RENDERER_CHECK '):
                    row=h.parse(line.removeprefix('GE_RENDERER_CHECK '))
                    req(set(row)=={'id','check','variant'},'unexpected raw marker')
                    matches.append((suite,row['id'],row['check'],row['variant']))
            if suite=='modal':req(not matches,'markerless modal changed')
            actual.extend(matches)
    report=[marker(r) for r in d['checks']]
    req(len(actual)==len(set(actual))==len(report)==len(set(report))==586 and set(actual)==set(report),'actual unique log/report marker parity')
    for key in CASES:
        req(collections.Counter(x for x in actual if x[1]==key)==collections.Counter(map(tuple,p['renderer'][key])),'missing/extra exact renderer layer markers')
def result(p):
    layers=[{'case':key,'level':level,'platform':'linux','assertionCount':len(p[kind][key]),'caseAdmitted':False} for key in sorted(CASES) for kind,level in [('contract','contract'),('renderer','renderer-e2e')] if not(key=='GE-DIF-003' and kind=='contract')]
    return {'schemaVersion':1,'candidateOnly':True,'caseAdmitted':False,'canonicalAdmissionChanged':False,'nativeCredit':False,'physicalCredit':False,'signedCredit':False,'wholeWorkflowConclusion':'failure','proofSha256':PROOF_SHA,'sourceSha':SOURCE,'sourceTree':TREE,'run':RUN,'attempt':1,'candidateCount':len(layers),'eligibleLayers':layers,'priorOverlap':{'case':'GE-DIF-003','level':'contract','platform':'linux','newCandidateCount':0},'potentialWholeTwoLayerCases':sorted(CASES-{'GE-DIF-013'}),'partialOnly':['GE-DIF-013'],'excluded':['GE-DIF-007','GE-DIF-009']}
def replay(repo,raw,p):
    source(repo,p)
    zs={k:h.open_zip(raw[k],v['metadataSize'],v['sha256'],limit=256*1024*1024) for k,v in p['artifacts'].items()}
    try:
        contract(zs['contract'],p);renderer(zs['canonical'],{k:zs[k] for k in SHARDS},p)
    finally:
        for z in zs.values():z.close()
    return result(p)
def audit(repo,get=h.old.github_get):
    p=proof();ctx={'run':RUN,'attempt':1,'head':HEAD,'source':SOURCE}
    run=h.parse(get(f'actions/runs/{RUN}'));commit=h.parse(get(f'git/commits/{SOURCE}'))
    h.api.validate_run(run,commit,ctx,TREE)
    req(run['status']=='completed' and run['conclusion']=='failure','whole workflow conclusion changed')
    jobs=h.jobs_of(get,RUN);arts=h.arts_of(get,RUN)
    failed=[j for j in jobs if j['id']==161064704698]
    req(len(failed)==1 and failed[0]['name']=='native-macos' and failed[0]['conclusion']=='failure','original native failure absent')
    raw={}
    for key,v in p['artifacts'].items():
        if key=='contract':name='contract';artifact=f'e2e-contract-{RUN}-attempt-1';steps=('Full Vitest run with explicit named contract subchecks',)
        elif key=='canonical':name='renderer';artifact=f'e2e-renderer-{RUN}-attempt-1';steps=('Validate exact shard membership and artifact provenance guards','Authenticate every fresh exact-run shard ZIP','Reconstruct canonical report with the original renderer oracle','Publish renderer summary and catalog coverage')
        else:name=f'Renderer shadow shard ({key})';artifact=v['name'];steps=('Run fresh named renderer shard',)
        h.exact_job(jobs,v['jobId'],name,RUN,HEAD,steps)
        h.exact_artifact(get,arts,RUN,HEAD,v['artifactId'],artifact,v['metadataSize'],v['sha256'])
        h.upload_log(get,v['jobId'],artifact,v['sha256'],v['artifactId'])
        raw[key]=get(f"actions/artifacts/{v['artifactId']}/zip")
    return replay(repo,raw,p)
def main():
    a=argparse.ArgumentParser();a.add_argument('--raw-dir',type=Path);a.add_argument('--verify-manifest',action='store_true');args=a.parse_args()
    p=proof()
    out=replay(HERE.parent,{k:(args.raw_dir/f"351-{v['artifactId']}.zip").read_bytes() for k,v in p['artifacts'].items()},p) if args.raw_dir else audit(HERE.parent)
    if args.verify_manifest:req(out==h.parse(CANDIDATES.read_bytes()),'candidate manifest differs')
    print(json.dumps(out,ensure_ascii=False,sort_keys=True,indent=2))
if __name__=='__main__':main()
