"""Historical business contract/IT candidate audit, not canonical or GUI/native E2E.
Only exact scheduled master #153 immutable successful contract job is eligible;
the overall workflow failed readiness and is never represented as passing.
"""
import pathlib,importlib.util,json,re,hashlib,argparse
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('historical',HERE/'e2e-historical-scope-audit.py')
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h);req=h.req
RUN=52180099630;HEAD='4ca15e66d6b4682a839b8c20665fc9afe94b2095';TREE='87b7908485a2e555ad3f26f3f2f7e60232fff156'
POLICY='historical-business-it-scheduled-153-v1'
CONTRACT=(161355236594,18003364027,267116,'687c117f74ee459552b72bdbd95b2fffca491b7d9dae5bae70d2f46e706bba94')
RENDERER=(161355236474,18005050307,15434916,'099f7ff9e9b5c1c0c88794cd550aaf6626a550815df2eef4cccfa92af7cd87f2')
SOURCE_HASHES={
 'src/test/mywork-existing-checkout.test.tsx':'ae59a689b71996322251e56282fa7f7ea43dbcad83fb30d5ee9dabe79b7dde7c',
 'src/test/recent-worktrees-panel.test.tsx':'74de01c9a10f812e0f4b38d41c3a308f1ee8c33ccfb912d81c41fa847d2ce553',
 'src/test/delete-worktree-preview.test.tsx':'16ef6e2a787cb4f0f59e4b6d1e311474290cdce25eb377a7f1bf02769bf04767',
 'src/test/all-files-context-menus.test.tsx':'f79e6e840b1bd849d74a168eea3ab9938953d54dd1f0ec89b3e3201fc0d1a2c4',
 'test/e2e/catalog/assertions.json':'7da7003bc775731c1c027e6b362b93fb79092d4fbe2cccc5ce1dbabe8bd0863f',
 'test/e2e/catalog/cases.json':'bc3b11b7cd2eb7a9b8de69d1d707a3d07f8a66688dc3f6f02744acb895aa14ed',
 '.github/workflows/push-preview.yml':'901631c2e1ef594cdd0faf937f00ba5d74961ed750d2d3f0850955d874e4e580'}
M='src/test/mywork-existing-checkout.test.tsx';W='src/test/recent-worktrees-panel.test.tsx';D='src/test/delete-worktree-preview.test.tsx';F='src/test/all-files-context-menus.test.tsx'
# Explicit reviewed complete business contract assertions, not count or file
# coverage. Registered names plus extra actual raw Vitest titles reviewed in
# the same exact source for negative/safety behavior.
REVIEWED={
 'GE-MY-004':[(M,x) for x in [
  'opens a new Repo tab for the exact issue without probing MR branches',
  'reuses an already-open matching Repo tab even when that checkout is absent from recents',
  'uses the explicit default when there are multiple verified clones',
  'refuses the same repo name on a different host and uses browser fallback without cloning',
  'opens remote-only issues in the browser when no local checkout is known',
  'a late origin proof cannot replace a newer issue selection']],
 'GE-WT-002':[(W,x) for x in [
  'lists all unique local worktrees across repositories by HEAD commit, excluding main checkouts and internal sessions',
  'uses linked-only passive reads, filters by repository, branch and path, and sorts known HEAD times',
  'filters status across unloaded rows, protects current and locked checkouts, and previews dirty removal',
  'opens the exact selected checkout and refreshes the inventory',
  'shows the empty state when only primary checkouts exist',
  'refreshes the worktree list without hiding its existing rows or counting main checkouts',
  'keeps timestamp ties stable and puts unknown commit times last without inventing dates',
  'opens the exact worktree path via click','opens the exact worktree path via keyboard',
  'retains loaded rows when one repository fails and offers a retry']]+[(D,x) for x in [
  'shows both statuses of a renamed file and untracked files, then explicitly forces removal',
  'requires a new confirmation when a new path appears','does not force a clean worktree',
  'prevents removal if the status read fails','keeps locked worktrees protected even with a known list']],
 'GE-DIF-003':[(F,x) for x in [
  'defaults All files to collapsed folders except the selected path; retains expansion across scope changes and filtering',
  'marks collapsed All Files ancestor folders with unique local changed-file counts',
  'shares compact icons, directory order, collapse/expand and reveal controls with MR files',
  'reveals an externally opened unchanged file without expanding unrelated folders',
  'reveals only the selected unchanged commit file after the inventory arrives',
  'lists the exact commit and uses the shared tree and context menu']]
}
NAMED={'GE-MY-004':REVIEWED['GE-MY-004'][:4],
       'GE-WT-002':REVIEWED['GE-WT-002'][:4]+REVIEWED['GE-WT-002'][10:],
       'GE-DIF-003':REVIEWED['GE-DIF-003'][:3]}
GAPS={
 'GE-MY-004':'Renderer only exact on/off-first-page selection; browser fallback/no clone not exercised there.',
 'GE-WT-002':'Renderer only scroll batch; real linked-only search/sort/open/clean/dirty removal and Cancel remain separate.',
 'GE-DIF-003':'Renderer checks positive folder count, not exact recursive count, collapsed/filter state or only-target ancestor reveal.',
 'GE-DIF-013':'Actual 13 pure gesture UTs are strong, but renderer only changed file identity, not exact adjacent/once after release; physical hardware remains separate.',
 'GE-MY-005':'Renderer watches/reload/unwatch but merged/closed queue transition not exercised; named contract merged limit is not successful merged list admission.',
 'GE-MR-006':'Contract association read-only resolver is covered, but actual remote Diff retention belongs to separate native/renderer proof.'
}
def checked_source(repo):
    req(h.git(repo,'rev-parse',HEAD+'^{tree}').decode().strip()==TREE and h.git(repo,'rev-parse',h.B+'^{tree}').decode().strip()==h.BT,'exact scheduled source/baseline tree')
    paths=h.git(repo,'diff','--name-only','--no-renames','-z',h.BT,TREE).decode().split('\0')
    req({p for p in paths if p and not any(re.fullmatch(x,p) for x in h.SAFE)}=={'.github/workflows/push-preview.yml'},'unexpected source delta')
    for path,digest in SOURCE_HASHES.items():req(h.sha(h.git(repo,'show',HEAD+':'+path))==digest,'named exact source blob changed: '+path)
    cases=h.parse(h.git(repo,'show',HEAD+':test/e2e/catalog/cases.json'))['cases'];rows={x['id']:x for x in cases}
    assertions=h.parse(h.git(repo,'show',HEAD+':test/e2e/catalog/assertions.json'))['cases'];catalog={x['id']:x for x in assertions}
    for k,expected in NAMED.items():
        req(rows[k]['scope']=='existing-product' and {'level':'contract','platform':'linux'} in rows[k]['required_matrix'] and not any(x['level']=='contract' and x['platform']=='linux' for x in rows[k]['verified_results']),'already admitted or wrong contract scope')
        req([(x['path'],x['title']) for x in catalog[k]['assertions']]==expected,'exact historical registered contract names differ')
def actual_contract_rows(c,v):
    req(c['actualTests']=={'total':5694,'passed':5694,'failed':0,'pending':0} and c['outcome']=='passed' and c['exitCode']==0,'exact full contract summary')
    req(v['success'] is True and (v['numTotalTests'],v['numPassedTests'],v['numFailedTests'],v['numPendingTests'],v['numTodoTests'])==(5694,5694,0,0,0),'exact underlying Vitest totals')
    req(len(v['testResults'])==len({t['name'] for t in v['testResults']}) and all(t['status']=='passed' for t in v['testResults']),'duplicate/failing actual test files')
    root='/home/runner/work/GitEverything/GitEverything/'
    actual={}
    for t in v['testResults']:
        req(t['name'].startswith(root),'unexpected report source path')
        for a in t['assertionResults']:
            key=(t['name'][len(root):],a['title'])
            if key in {x for names in REVIEWED.values() for x in names}:
                req(key not in actual and a['status']=='passed' and isinstance(a['fullName'],str) and bool(a['fullName']),'duplicate/failed exact reviewed assertion')
                actual[key]=a
    req(set(actual)=={x for names in REVIEWED.values() for x in names},'missing exact reviewed raw UT/IT assertion')
    req(len(c['cases'])==85 and len({x['id'] for x in c['cases']})==85,'unexpected named case report')
    out=[]
    for k,expected in NAMED.items():
        row=next(x for x in c['cases'] if x['id']==k)
        req(row['level']=='contract' and row['platform']=='linux' and row['coverage']=='partial-subchecks' and row['result']=='subchecks-passed','wrong named subcheck scope')
        rows=row['assertions'];req([(x['path'],x['title']) for x in rows]==expected,'missing/duplicate/wrong registered assertion')
        for x in rows:req(x['status']=='passed' and x['fullName']==actual[(x['path'],x['title'])]['fullName'],'registered assertion and underlying actual test differ')
        out.append({'caseId':k,'platform':'linux','layer':'contract','classification':'business-contract-IT','candidateOnly':True,'assertions':[{'path':p,'title':t,'fullName':actual[(p,t)]['fullName'],'result':'passed','registeredHistoricalName':(p,t) in expected} for p,t in REVIEWED[k]]})
    return out
def raw_contract(b):
    _,_,size,digest=CONTRACT
    with h.open_zip(b,size,digest) as z:
        req(set(z.namelist())=={'contract-case-evidence.json','vitest-report.json','vitest-run.log'},'wrong job artifacts')
        c=h.parse(z.read('contract-case-evidence.json'));v=z.read('vitest-report.json')
        req(c['schemaVersion']==1 and c['sourceSha']==HEAD and c['sourceTree']==TREE and c['sourceIdentity']==h.ident(HEAD,TREE) and c['platform']=='linux' and c['profile']=='all-contract' and c['githubRunId']==str(RUN) and c['reportSha256']==h.sha(v),'exact report identity/source/raw digest')
        return actual_contract_rows(c,h.parse(v))
def raw_renderer(b):
    _,_,size,digest=RENDERER
    with h.open_zip(b,size,digest) as z:
        r=h.parse(z.read('renderer-case-evidence.json'));req(r['schemaVersion']==1 and r['sourceSha']==HEAD and r['sourceTree']==TREE and r['sourceIdentity']==h.ident(HEAD,TREE) and r['githubRunId']==str(RUN) and r['layer']=='renderer-e2e' and r['platform']=='linux' and r['coverage']=='partial-subchecks' and r['outcome']=='subchecks-passed' and r['errors']==[],'exact renderer report scope')
        checks=r['checks'];req(len(checks)==132 and len({(x['id'],x['check'],x['variant']) for x in checks})==132 and all(x['result']=='passed' for x in checks),'renderer subcheck count/uniqueness')
        return {'namedSubchecks':132,'newWholeRendererCases':0,'candidateCredit':False,'gaps':GAPS}
def audit(repo,get=h.old.github_get):
    checked_source(repo);run=h.parse(get(f'actions/runs/{RUN}'));commit=h.parse(get(f'git/commits/{HEAD}'))
    req(run['id']==RUN and run['run_attempt']==1 and run['repository']['id']==h.REPO_ID and run['head_repository']['id']==h.REPO_ID and run['event']=='schedule' and run['head_branch']=='master' and run['head_sha']==HEAD and run['path'].split('@')[0]==h.WF and run['status']=='completed' and run['conclusion']=='failure' and commit['tree']['sha']==TREE and commit['sha']==HEAD,'exact scheduled unsuccessful overall run')
    jobs=h.jobs_of(get,RUN);arts=h.arts_of(get,RUN)
    fail=h.api.exact_one(jobs,'baseline-readiness','overall baseline readiness')
    req(fail['id']==161372968819 and fail['status']=='completed' and fail['conclusion']=='failure' and fail['head_sha']==HEAD and any(s['name']=='Require actual complete exact-source baseline evidence' and s['conclusion']=='failure' for s in fail['steps']),'failed readiness gate not proved')
    results={}
    for label,pin,steps,parser in [('contract',CONTRACT,('Full Vitest run with explicit named contract subchecks',),raw_contract),('renderer',RENDERER,('Run all existing renderer suites on production components','Publish renderer summary and catalog coverage'),raw_renderer)]:
        job,artifact,size,sha=pin;name=f'e2e-{label}-{RUN}-attempt-1'
        h.exact_job(jobs,job,label,RUN,HEAD,steps);h.exact_artifact(get,arts,RUN,HEAD,artifact,name,size,sha);h.upload_log(get,job,name,sha,artifact)
        results[label]=parser(get(f'actions/artifacts/{artifact}/zip'))
    return {'policy':POLICY,'sourceSha':HEAD,'sourceTree':TREE,'runId':RUN,'runAttempt':1,'wholeWorkflowConclusion':'failure','baselineReadinessConclusion':'failure','canonicalAdmissionChanged':False,'nativeCredit':False,'signedCredit':False,'rendererCredit':False,'caseAdmitted':False,'contractArtifact':dict(zip(('jobId','artifactId','size','sha256'),CONTRACT)),'rendererArtifact':dict(zip(('jobId','artifactId','size','sha256'),RENDERER)),'eligibleBusinessContractCandidates':results['contract'],'rendererGapAudit':results['renderer']}
PROOF_FILE='test/e2e/catalog/historical-business-it-153-proof.json'
CANDIDATE_FILE='test/e2e/catalog/historical-business-it-153-candidates.json'
PROOF_SHA='1619ba3d9eb927cbff8fb2fcec0afdc64de839e0d5f0a1a4e67d38e970927755'
def candidate_records(p,digest):
    req(p['policy']==POLICY and p['caseAdmitted'] is False and p['canonicalAdmissionChanged'] is False and p['rendererCredit'] is False and p['nativeCredit'] is False and p['wholeWorkflowConclusion']=='failure','candidate proof scope')
    rows=p['eligibleBusinessContractCandidates'];req([r['caseId'] for r in rows]==list(REVIEWED),'exact candidate cases')
    for r in rows:req(r['layer']=='contract' and r['platform']=='linux' and r['classification']=='business-contract-IT' and r['candidateOnly'] is True and [(a['path'],a['title']) for a in r['assertions']]==REVIEWED[r['caseId']],'exact candidate scope')
    return {'schemaVersion':1,'scope':'historical-business-contract-IT-candidates-only','canonicalAdmissionChanged':False,'nativeCredit':False,'rendererCredit':False,'signedCredit':False,'records':[{'caseId':r['caseId'],'platform':'linux','layer':'contract','status':'candidate-verified','runId':RUN,'attempt':1,'sourceSha':HEAD,'sourceTree':TREE,'proofFile':PROOF_FILE,'proofSha256':digest,'assertionCount':len(r['assertions'])} for r in rows]}
def verify_manifest(repo,get=h.old.github_get,live=audit):
    data=(repo/PROOF_FILE).read_bytes();req(h.sha(data)==PROOF_SHA,'fixed candidate manifest altered')
    p=h.parse(data);req(h.parse((repo/CANDIDATE_FILE).read_bytes())==candidate_records(p,PROOF_SHA),'candidate records changed')
    actual=live(repo,get);req(actual==p,'independent raw replay differs from pinned complete candidate manifest')
    return {'policy':POLICY,'candidateCount':len(p['eligibleBusinessContractCandidates']),'canonicalAdmissionChanged':False,'rendererCredit':False,'nativeCredit':False,'signedCredit':False,'caseAdmitted':False,'wholeWorkflowConclusion':'failure'}
if __name__=='__main__':
    cli=argparse.ArgumentParser();cli.add_argument('--repo',type=pathlib.Path,default=HERE.parent);cli.add_argument('--verify-manifest',action='store_true');a=cli.parse_args();print(json.dumps(verify_manifest(a.repo) if a.verify_manifest else audit(a.repo),indent=2))
