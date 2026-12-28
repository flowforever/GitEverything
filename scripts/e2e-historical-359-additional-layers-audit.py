#!/usr/bin/env python3
"""Exact frozen-source #359 contract/Chromium union, not canonical admission."""
import argparse,importlib.util,json,os,pathlib,re,subprocess
HERE=pathlib.Path(__file__).resolve().parent;ROOT=HERE.parent
P=ROOT/'test/e2e/catalog/historical-359-additional-layers-proof.json';C=P.with_name('historical-359-additional-layers-candidates.json')
PS='cf8907022f65280ecd7c15622427da63921b2392ef33ea86ae72e636ff9d3693';CS='c23776e46858fe773643db0f5cb9402187857965c0322047fa3da0b7c4e82452'
def mod(name,file):
    s=importlib.util.spec_from_file_location(name,HERE/file);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
h=mod('historical','e2e-historical-scope-audit.py');frozen=mod('frozen','e2e-historical-frozen-layers-audit.py');req=h.req;sha=h.sha;j=h.parse
INTEGRATION_BASE="a3561f64e70c341bf88a2aac978aeb42d7605a43"
INTEGRATION_TREE="09f3b9acbc0baef3ed18b2f5372e6be21d558124"
OWN_PATHS={"docs/quality/E2E-HISTORICAL-359-ADDITIONAL-LAYERS.md","scripts/e2e-historical-359-additional-layers-audit.py","scripts/e2e-historical-359-additional-layers-audit.test.py","test/e2e/catalog/historical-359-additional-layers-candidates.json","test/e2e/catalog/historical-359-additional-layers-proof.json"}
AGENT_PATHS={"docs/quality/E2E-HISTORICAL-AGENT-PROGRESS-CONTRACT.md","scripts/e2e-historical-agent-progress-contract-audit.py","scripts/e2e-historical-agent-progress-contract-audit.test.py","test/e2e/catalog/historical-agent-progress-contract-candidates.json","test/e2e/catalog/historical-agent-progress-contract-proof.json"}
# Exact one-time post-#362 product-equivalence reuse roster. Each named
# package/native helper is separately reviewed and authenticates the actual
# #362 sealed receipts; the historical Catalog still runs both live proofs.
REUSE_PATHS={".github/workflows/e2e-regression.yml","scripts/e2e-post362-evidence-reuse.py","scripts/e2e-post362-evidence-reuse.test.py","test/e2e/packaged/post362-evidence-reuse.json","scripts/e2e-pr-package-candidate-reuse.py","scripts/e2e-pr-package-candidate.mjs","scripts/e2e-pr-package-candidate.test.mjs","scripts/e2e-packaged-pair.py","scripts/e2e-packaged-pair.test.py"}
PREVIEW_PATHS={".github/workflows/push-preview.yml","scripts/e2e-historical-proof-scope.py","scripts/e2e-post362-preview-no-build.py","scripts/e2e-post362-preview-no-build.test.py"}
INTEGRATION_PATHS=OWN_PATHS|AGENT_PATHS|REUSE_PATHS|PREVIEW_PATHS|{".github/workflows/e2e-catalog.yml","scripts/e2e-historical-proof-primitives.py","scripts/e2e-historical-git-diff-proof-scope.test.py","scripts/e2e-historical-frozen-batch-proof-scope.test.py"}
FLAGS={'candidateOnly':True,'caseAdmitted':False,'canonicalAdmissionChanged':False,'nativeCredit':False,'signedCredit':False,'physicalCredit':False}
KEYS=sorted(['GE-GIT-002/contract/linux','GE-GIT-002/renderer-e2e/linux','GE-GIT-003/renderer-e2e/linux','GE-GIT-004/contract/linux','GE-GIT-004/renderer-e2e/linux','GE-INT-004/contract/linux','GE-INT-004/renderer-e2e/linux','GE-WT-001/renderer-e2e/linux','GE-WT-002/renderer-e2e/linux'])
def read_fixed(path,digest):
    b=path.read_bytes();req(sha(b)==digest,'changed immutable proof manifest');return j(b)
def proof():
    p=read_fixed(P,PS);req(all(p[k] is v for k,v in FLAGS.items()) and p['candidateKeys']==KEYS and len(KEYS)==9,'wrong fixed candidate policy');return p
def read_source(repo,ref,p):return h.git(repo,'show',ref+':'+p)
def text(repo,*a):return h.git(repo,*a).decode().strip()
def exact_file(repo,ref,path,digest):
    ls=text(repo,'ls-tree',ref,'--',path);req(re.fullmatch(r'100644 blob [0-9a-f]{40}\t'+re.escape(path),ls) is not None,'wrong exact source file mode/path: '+path)
    raw=read_source(repo,ref,path);req(sha(raw)==digest,'wrong exact source bytes: '+path);return raw
def key(x):return (x['suite'],x['id'],x['check'],x['variant'])
def source_check(repo,p):
    n=p['newSource'];o=p['priorSource'];baseline=p['baselineSha'];snap=p['snapshot']
    req(text(repo,'rev-parse',baseline+'^{tree}')==p['baselineTree'] and text(repo,'rev-parse',snap+'^{tree}')==p['snapshotTree'],'wrong frozen/current reviewed snapshot')
    req(text(repo,'rev-parse',n['sha']+'^{tree}')==n['tree'] and text(repo,'show','-s','--format=%P',n['sha']).split()==n['parents'] and text(repo,'rev-parse',n['head']+'^{tree}')==n['tree'],'wrong exact #359 merge source')
    req(text(repo,'rev-parse',o['sha']+'^{tree}')==o['tree'],'wrong exact #351 source')
    for s in (n['sha'],o['sha']):
        subprocess.run(['git','-C',str(repo),'merge-base','--is-ancestor',baseline,s],check=True,timeout=15)
        paths=h.git(repo,'diff','--name-only','--no-renames','-z',baseline,s).decode().split('\0');outside={x for x in paths if x and not any(re.fullmatch(y,x) for y in h.SAFE)}
        expected=set(p['reviewedNonGenericPathPins']) if s==n['sha'] else set();req(outside==expected,'unexpected historical product/source delta')
        for path in outside:
            for ref,digest in p['reviewedNonGenericPathPins'][path].items():exact_file(repo,ref,path,digest)
        for path,digest in p['reviewedSourcePins'][s].items():exact_file(repo,s,path,digest)
    # No candidate credit can overlap any previously admitted layer. Snapshot
    # is the actual #361 merged tree, not a moving product/release baseline.
    def snapj(name):return j(read_source(repo,snap,'test/e2e/catalog/'+name+'.json'))
    cases=snapj('cases')['cases'];matrix={f"{c['id']}/{r['level']}/{r['platform']}" for c in cases if c['scope']=='existing-product' for r in c['required_matrix']}
    verified={f"{c['id']}/{r['level']}/{r['platform']}" for c in cases for r in c['verified_results'] if r.get('conclusion')=='passed' or r.get('status')=='passed'}
    verified|={r['id']+'/native/'+r['platform'] for r in snapj('historical-native')['verifiedResults']}
    verified|={r['caseId']+'/'+r['layer']+'/'+r['platform'] for r in snapj('historical-business-it-153-candidates')['records']}
    verified|={r['case']+'/'+r['level']+'/'+r['platform'] for r in snapj('historical-diff-layers-candidates')['eligibleLayers']}
    verified|=set(snapj('historical-frozen-layers-candidates')['candidateKeys'])
    req(len(matrix)==288 and len(verified)==159 and set(KEYS)<=matrix-verified,'candidate overlaps prior exact frozen/canonical evidence')
    req(sha(read_source(repo,snap,'test/e2e/catalog/historical-frozen-layers-proof.json'))==p['priorFrozenProofSha'],'changed previous independently audited #351 proof')
    registry=j(read_source(repo,n['sha'],'test/e2e/catalog/assertions.json'))['cases'];rows={r['id']:r for r in registry}
    for case,names in p['contractRows'].items():req([(r['path'],r['title']) for r in rows[case]['assertions']]==[(r['path'],r['title']) for r in names],'wrong exact contract registry')
    for s,c in [(n['sha'],p['renderer359Rows']),(o['sha'],p['renderer351Prerequisites'])]:
        reg=j(read_source(repo,s,'test/e2e/catalog/renderer-assertions.json'))['checks'];all_keys={(x['suite'],x['id'],x['check'],v) for x in reg for v in x['variants']};req({key(x) for x in c}<=all_keys,'wrong exact renderer registry')

def ident(d,s):
    req(d['sourceSha']==s['sha'] and d['sourceTree']==s['tree'] and d['sourceIdentity']==h.ident(s['sha'],s['tree']) and str(d.get('githubRunId',d.get('sourceRun')))==str(s['run']),'wrong exact archive source identity')
def contract(raw,p):
    s=p['newSource'];a,job,size,digest=s['artifacts']['contract']
    with h.open_zip(raw,size,digest) as z:
        req(set(z.namelist())=={'contract-case-evidence.json','vitest-report.json','vitest-run.log'},'wrong contract archive roster');d=j(z.read('contract-case-evidence.json'));vraw=z.read('vitest-report.json');v=j(vraw);ident(d,s)
        req(d['schemaVersion']==1 and d['platform']=='linux' and d['profile']=='all-contract' and d['outcome']=='passed' and d['exitCode']==0 and d['reportSha256']==sha(vraw) and d['actualTests']=={'total':5715,'passed':5715,'failed':0,'pending':0},'wrong full contract totals')
        req(v['success'] is True and tuple(v[k] for k in ('numTotalTests','numPassedTests','numFailedTests','numPendingTests','numTodoTests'))==(5715,5715,0,0,0),'wrong underlying actual Vitest totals')
        files=v['testResults'];req(len(files)==len({x['name'] for x in files}) and all(x['status']=='passed' for x in files),'duplicate/failing Vitest suite')
        expected={(r['path'],r['title']):r['fullName'] for rows in p['contractRows'].values() for r in rows};actual={};prefix='/home/runner/work/GitEverything/GitEverything/'
        for f in files:
            req(f['name'].startswith(prefix),'unexpected Vitest path')
            for a in f['assertionResults']:
                k=(f['name'][len(prefix):],a['title'])
                if k in expected:req(k not in actual and a['status']=='passed' and a['fullName']==expected[k],'duplicate, failed or wrong actual reviewed Vitest assertion');actual[k]=a['fullName']
        req(actual==expected and len(actual)==23,'missing exact actual reviewed business contract assertions')
        rows={x['id']:x for x in d['cases']};req(len(rows)==len(d['cases'])==85 and sum(len(x['assertions']) for x in rows.values())==388,'wrong full named contract roster')
        for c,names in p['contractRows'].items():
            r=rows[c];req(r['level']=='contract' and r['platform']=='linux' and r['coverage']=='partial-subchecks' and r['result']=='subchecks-passed','wrong named contract scope')
            req([{k:a[k] for k in ('path','title','fullName')} for a in r['assertions']]==names and all(a['status']=='passed' for a in r['assertions']),'missing/wrong registered raw assertion')
        return actual

def renderer(raw,p,prior=False):
    s=p['priorSource'] if prior else p['newSource'];pin=s['artifact'] if prior else s['artifacts']['renderer'];a,job,size,digest=pin;wanted=p['renderer351Prerequisites'] if prior else p['renderer359Rows'];count=586 if prior else 147
    with h.open_zip(raw,size,digest,limit=256*1024*1024) as z:
        d=j(z.read('renderer-case-evidence.json'));ident(d,s);req(d['schemaVersion']==1 and d['platform']=='linux' and d['layer']=='renderer-e2e' and d['coverage']=='partial-subchecks' and d['outcome']=='subchecks-passed' and d['errors']==[],'wrong actual renderer report scope')
        rows=d['checks'];req(len(rows)==count==len({key(x) for x in rows}) and all(x['result']=='passed' for x in rows),'duplicate/failed renderer results')
        selected=[x for x in rows if x['id'] in {y['id'] for y in wanted}];req(selected==wanted,'missing/wrong exact selected renderer markers')
        receipt=j(z.read('browser-suite-result.json'));ident(receipt,s);req(receipt['conclusion']=='passed' and all(x['conclusion']=='passed' and x.get('exitCode',0)==0 and not x.get('timedOut',False) for x in receipt['steps']),'actual renderer suite failed')
        for suite in {x['suite'] for x in wanted}:
            steps=[x for x in receipt['steps'] if x['name']==suite];req(len(steps)==1,'missing/duplicate exact executed suite')
            log=z.read(suite+'.log');
            if prior:
                nested=[n for n in z.namelist() if n.startswith('shards/') and n.endswith('/'+suite+'.log')];req(len(nested)==1 and z.read(nested[0])==log,'wrong old canonical shard/log binding')
            markers=[j(x[len(b'GE_RENDERER_CHECK '):]) for x in log.splitlines() if x.startswith(b'GE_RENDERER_CHECK ')]
            for x in wanted:
                if x['suite']==suite:
                    match=[y for y in markers if (y['id'],y['check'],y['variant'])==(x['id'],x['check'],x['variant'])];req(len(match)==1,'missing/duplicate actual raw marker')
        return selected

def checked_run(get,s,p):
    for suffix,attempt,conclusion in [('/attempts/1',1,'cancelled'),('',2,'success')]:
        r=j(get(f"actions/runs/{s['run']}{suffix}"));req(r['id']==s['run'] and r['run_attempt']==attempt and r['event']=='pull_request' and r['head_sha']==s['head'] and r['head_branch']==s['branch'] and r['path'].split('@')[0]==h.WF and r['repository']['id']==r['head_repository']['id']==h.REPO_ID and r['status']=='completed' and r['conclusion']==conclusion,'wrong exact historical attempt identity/conclusion')
    c=j(get('git/commits/'+s['sha']));req(c['sha']==s['sha'] and c['tree']['sha']==s['tree'] and [x['sha'] for x in c['parents']]==s['parents'],'wrong actual historical PR merge source')
def load_live(p,get):
    s=p['newSource'];checked_run(get,s,p);jobs=h.api.listed(get,f"actions/runs/{s['run']}/attempts/1/jobs",'jobs');arts=h.arts_of(get,s['run']);result={}
    for label,steps in [('contract',('Full Vitest run with explicit named contract subchecks',)),('renderer',('Run all existing renderer suites on production components','Publish renderer summary and catalog coverage'))]:
        aid,job,size,digest=s['artifacts'][label];name=f"e2e-{label}-{s['run']}-attempt-1";h.exact_job(jobs,job,label,s['run'],s['head'],steps);h.exact_artifact(get,arts,s['run'],s['head'],aid,name,size,digest);h.upload_log(get,job,name,digest,aid);result[label]=get(f'actions/artifacts/{aid}/zip')
    return result

def replay(repo,raw,get=None):
    p=proof();source_check(repo,p);contract(raw['contract'],p);renderer(raw['renderer'],p);renderer(raw['prior'],p,True)
    receipt=read_fixed(C,CS);req(receipt['proofSha256']==PS and receipt['candidateKeys']==KEYS and receipt['candidateCount']==9 and all(receipt[k] is v for k,v in FLAGS.items()),'wrong fixed candidate receipt');return receipt

def audit(repo,get=h.old.github_get):
    p=proof();source_check(repo,p);raw=load_live(p,get);fp=frozen.proof();req(sha(frozen.PROOF.read_bytes())==p['priorFrozenProofSha'] and fp['rawArtifacts']['renderer']==p['priorSource']['artifact'],'different prior reviewed #351 renderer proof')
    raw['prior']=frozen.live_input(repo,fp,get)('renderer');return replay(repo,raw)

def offline(repo,rawdir):return replay(repo,{k:(rawdir/n).read_bytes() for k,n in {'contract':'ge-359-stash-contract.zip','renderer':'ge-359-stash-renderer.zip','prior':'ge-351-stash-renderer.zip'}.items()})

def verify_integration(repo,base,head,changed,same,tied):
    if not (OWN_PATHS|AGENT_PATHS)&changed:return False
    req(same and tied and base==INTEGRATION_BASE and text(repo,'rev-parse',base+'^{tree}')==INTEGRATION_TREE,'wrong exact new historical integration base/context')
    req(changed==INTEGRATION_PATHS,'unexpected exact historical integration path roster')
    # Preserve all previously admitted ledgers, reviewed source proof and
    # canonical Cases; new keys are candidate-only and separately inventoried.
    for name in ('cases.json','signed-core.json','historical-native.json','historical-frozen-layers-candidates.json','historical-frozen-layers-proof.json','historical-diff-layers-candidates.json','historical-business-it-153-candidates.json'):
        path='test/e2e/catalog/'+name;req(read_source(repo,base,path)==read_source(repo,head,path),'prior historical/canonical/signed input changed: '+path)
    # #362 modifies candidate mappings, not verified evidence. Recompute the
    # actual merged parent union as well as the immutable old frozen snapshot.
    def current(name):return j(read_source(repo,base,'test/e2e/catalog/'+name+'.json'))
    cases=current('cases')['cases'];matrix={f"{c['id']}/{r['level']}/{r['platform']}" for c in cases if c['scope']=='existing-product' for r in c['required_matrix']}
    canonical={f"{c['id']}/{r['level']}/{r['platform']}" for c in cases for r in c['verified_results'] if r.get('conclusion')=='passed' or r.get('status')=='passed'}
    old_native={r['id']+'/native/'+r['platform'] for r in current('historical-native')['verifiedResults']};old_it={r['caseId']+'/'+r['layer']+'/'+r['platform'] for r in current('historical-business-it-153-candidates')['records']};old_diff={r['case']+'/'+r['level']+'/'+r['platform'] for r in current('historical-diff-layers-candidates')['eligibleLayers']};old_frozen=set(current('historical-frozen-layers-candidates')['candidateKeys'])
    before=canonical|old_native|old_it|old_diff|old_frozen;new=set(KEYS)|{'GE-AG-002/contract/linux'}
    req((len(matrix),len(canonical),len(old_native),len(old_it),len(old_diff),len(old_frozen),len(before),len(new))==(288,15,27,3,25,89,159,10) and new<=matrix-before and len(before|new)==169 and sum(len(c['verifiedResults']) for c in current('signed-core')['cells'])==12,'actual integrated evidence union changed or overlaps')
    req(subprocess.run(['git','-C',str(repo),'diff','--quiet','--no-renames',base,head,'--','src','src-tauri','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','vite.config.ts','vitest.config.ts','index.html','Cargo.toml','Cargo.lock','tsconfig*.json','.node-version','patches','biome.json'],timeout=30).returncode==0,'historical integration changed product/build input')
    return True

def combined_receipt(nine,agent):
    req(nine['candidateKeys']==KEYS and nine['candidateCount']==9 and agent['candidateKeys']==['GE-AG-002/contract/linux'] and agent['candidateCount']==1,'wrong exact reviewed candidate sets')
    for r in (nine,agent):req(r['candidateOnly'] is True and r['caseAdmitted'] is False and r['canonicalAdmissionChanged'] is False and r['nativeCredit'] is False and r['signedCredit'] is False and r['physicalCredit'] is False,'wrong candidate-only credit scope')
    keys=sorted(set(nine['candidateKeys'])|set(agent['candidateKeys']));req(len(keys)==10,'duplicate additional historical candidate keys')
    return {'auditPerformed':True,'candidateOnly':True,'caseAdmitted':False,'canonicalAdmissionChanged':False,'nativeCredit':False,'signedCredit':False,'physicalCredit':False,'candidateCount':10,'candidateKeys':keys,'priorUniqueEvidenceCells':159,'prospectiveUniqueEvidenceCells':169,'canonicalVerifiedCells':15,'signedCoreVerifiedCells':12,'historicalNativeVerifiedCells':27,'nineLayerReceipt':nine,'agentContractReceipt':agent}

def pr_check(repo):
    guard=mod('scope_guard','e2e-historical-proof-scope.py');base,head,changed,same,tied=guard.exact_context(repo,os.environ)
    if not verify_integration(repo,base,head,changed,same,tied):return {'auditPerformed':False,'candidateOnly':True,'reason':'reviewed #359 proof inputs unchanged'}
    p=proof()
    for ref,tree in [(p['newSource']['sha'],p['newSource']['tree']),(p['priorSource']['sha'],p['priorSource']['tree'])]:
        if subprocess.run(['git','-C',str(repo),'cat-file','-e',ref+'^{commit}'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode:
            subprocess.run(['git','-C',str(repo),'fetch','--no-tags','https://github.com/flowforever/GitEverything.git',ref],check=True,timeout=90)
        req(text(repo,'rev-parse',ref+'^{tree}')==tree,'wrong fetched immutable source')
    # Both independent fixed receipts must be live-authenticated. Share only
    # identical metadata/raw retrieval within this run, never test credits.
    cache={}
    def get(endpoint):
        if endpoint not in cache:cache[endpoint]=h.old.github_get(endpoint)
        return cache[endpoint]
    nine=audit(repo,get);agent=mod('agent_progress','e2e-historical-agent-progress-contract-audit.py').audit(repo,get)
    return combined_receipt(nine,agent)

def main():
    a=argparse.ArgumentParser();a.add_argument('--repo',type=pathlib.Path,default=ROOT);a.add_argument('--local',type=pathlib.Path);a.add_argument('--verify-manifest',action='store_true');a.add_argument('--pr-check',action='store_true');x=a.parse_args();req(not(x.local and (x.verify_manifest or x.pr_check)) and not(x.verify_manifest and x.pr_check),'offline replay is not live verification');r=pr_check(x.repo) if x.pr_check else offline(x.repo,x.local) if x.local else audit(x.repo);print(json.dumps(r,indent=2))
if __name__=='__main__':main()
