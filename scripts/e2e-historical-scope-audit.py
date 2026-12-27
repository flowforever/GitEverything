"""Fixed historical candidate verifier, separate from current baseline admissions.
Never turns pilot job success or partial markers into a Case admission.
CLI performs actual authenticated GETs; injected get is for tests only.
"""
import argparse, hashlib, importlib.util, io, json, re, stat, subprocess, sys, zipfile
from pathlib import Path, PurePosixPath
HERE=Path(__file__).resolve().parent
def load(name):
    spec=importlib.util.spec_from_file_location(name,HERE/(name+'.py'))
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    return module
frozen=load('e2e-historical-proof-primitives')
old=frozen.old
api=old.api
signed=load('e2e-signed-core-historical')
HEAD='edf4e6300d27e44cb114235b9b1c8c244c596a01'
TREE='6241a5b773eac06eed6c8af057de7a0e91a7e32b'
RUN=52113413746
ATTEMPT=1
SCOPE_JOB=161141406782
B=frozen.BASELINE
BT=frozen.BASE_TREE
PIN={
    "profile-restart": (161141642991, 17977363094, 419062, "ff32487e8d349957af85650d411bc2e1a447eb94ef4572d10b2a50f7d01f61f7", 2),
    "picker-refusal": (161141643023, 17977159560, 850883, "f4221f2ded6ed420ac136e64041069931feec8bee5f7946a5ea3f071d475e9c9", 1),
    "clone": (161141642981, 17977653669, 425230, "8aad0dc52fb5eb3ec264e4596371ce1a5dab42fdae47324a1b068bd3a8498a26", 1),
    "core": (161141642980, 17977379935, 1467404, "b56f56ea16b21ffbccdbf48d4d2905e5decf560b54453311914c4bdf9ae3b85a", 1),
    "sync-failure": (161141643074, 17978535934, 669082, "b2ee33ddbfc1321eac4ac1ccf78e3236e10f79377ecc6b4b3789989fea95ba90", 1),
    "branch-gap": (161141643005, 17977842021, 555446, "5f999239c315e0f9b02110034d569a27c3b81b9e4b9b7f3dc19fda04f805c01a", 1),
    "stash-refusal": (161141643017, 17977374817, 554878, "457af04c58b757e68b9605257f23a42a90851d65d4ff90d55bcb71f9379c34e5", 1),
    "stash-pop-gap": (161141642993, 17977354975, 541613, "ecf927749c3d2ac333026c84c32210fafb2559cfd6a1a6ee49996563b61cdfc6", 1),
    "cross-repo-create": (161141642992, 17978185719, 868010, "97f42e8613b0d945f9f35aff782a3448ba0ae8b2703c278381ee1cb1afe76a59", 1),
    "global-worktrees": (161141642984, 17978026243, 1056623, "8dd56ff9982a0caf7c308a3e07c549bceb27dd27fa683073e38adbb7d03e3292", 1),
    "worktree-follow": (161141643146, 17977823711, 500739, "603f756395a353282bdcc307e04ef4aedfa28fa3810b5343db790a139c230ae1", 1),
}
CHECKS={
    "profile-restart": [["GE-APP-001","real fresh-profile WebView starts"],["GE-REP-001","native folder picker opens actual checkout and Changes"],["GE-GIT-001","real GUI Stage changes only index"],["GE-GIT-001","real GUI Unstage preserves working file and HEAD"],["GE-APP-001","real Linux app quit and fresh native process reopens exact durable checkout without duplicate tabs"],["GE-APP-002","native profile restart preserves real persisted layout zoom and checkout registration"]],
    "picker-refusal": [["GE-APP-001","real fresh-profile WebView starts"],["GE-REP-001","native folder picker opens actual checkout and Changes"],["GE-GIT-001","real GUI Stage changes only index"],["GE-GIT-001","real GUI Unstage preserves working file and HEAD"],["GE-REP-001","actual native GTK Cancel and invalid non-repository refusal leave exact repository list and tabs unchanged; valid retry reopens exact repo"],["GE-REP-001","actual GUI file-only Clone cancels refuses nonempty path retries and opens exact isolated checkout"]],
    "clone": [["GE-APP-001","real fresh-profile WebView starts"],["GE-REP-001","native folder picker opens actual checkout and Changes"],["GE-GIT-001","real GUI Stage changes only index"],["GE-GIT-001","real GUI Unstage preserves working file and HEAD"],["GE-REP-001","actual GUI file-only Clone cancels refuses nonempty path retries and opens exact isolated checkout"]],
    "core": [["GE-APP-001","real fresh-profile WebView starts"],["GE-REP-001","native folder picker opens actual checkout and Changes"],["GE-GIT-001","real GUI Stage changes only index"],["GE-GIT-001","real GUI Unstage preserves working file and HEAD"],["GE-GIT-001","real GUI Commit writes only exact staged tree, parent and message"],["GE-REP-006","actual native repository context menu copies exact name and checkout path to the OS clipboard"],["GE-GIT-004","actual stash confirmation cancel keeps tracked content; Stash creates exact object and restores HEAD file"],["GE-GIT-004","actual Apply restores tracked content and keeps exact stash object"],["GE-GIT-004","actual tracked Discard cancel preserves content and confirm restores exact HEAD without touching stash"],["GE-GIT-004","actual Pop restores exact content and removes only intended stash"],["GE-WT-001","real GUI creates worktree on exact branch, opens exact checkout tab"],["GE-WT-002","real dirty linked-worktree preview cancel preserves data; explicit force remove keeps main checkout and branch"],["GE-WT-002","real clean linked-worktree removal preserves primary checkout and branch; primary removal disabled"],["GE-GIT-003","actual clean switch to exact retained branch and back; same-head checkout preserved"],["GE-GIT-003","actual dirty branch switch cancel keeps exact tracked bytes, branch, HEAD and index; no stash"],["GE-GIT-003","actual explicit Bring changes switches same-head branch and back without dropping/stashing tracked bytes"],["GE-GIT-002","actual GUI Fetch changes exact remote-tracking ref only"],["GE-GIT-002","actual GUI fast-forward Pull reaches exact remote SHA and preserves unrelated file"],["GE-GIT-002","actual GUI Push updates only isolated remote branch to exact local commit"],["GE-GIT-002","actual dirty Pull cancellation preserves HEAD index uncommitted file and no stash"]],
    "sync-failure": [["GE-APP-001","real fresh-profile WebView starts"],["GE-REP-001","native folder picker opens actual checkout and Changes"],["GE-GIT-001","real GUI Stage changes only index"],["GE-GIT-001","real GUI Unstage preserves working file and HEAD"],["GE-REP-001","actual GUI file-only Clone cancels refuses nonempty path retries and opens exact isolated checkout"],["GE-GIT-002","actual unavailable file-only remote Fetch and Push fail explicitly; reconnect leaves exact local and bare refs and uncommitted bytes unchanged"],["GE-GIT-002","actual stale-tracking normal Push is rejected by divergent isolated remote without overwriting either branch or uncommitted bytes"],["GE-GIT-002","actual diverged FF Pull held; explicit merge conflict preserves three exact blobs and unrelated uncommitted bytes, Cancel and Abort restore exact pre-merge index and local branch"]],
    "branch-gap": [["GE-APP-001","real fresh-profile WebView starts"],["GE-REP-001","native folder picker opens actual checkout and Changes"],["GE-GIT-001","real GUI Stage changes only index"],["GE-GIT-001","real GUI Unstage preserves working file and HEAD"],["GE-REP-001","actual GUI file-only Clone cancels refuses nonempty path retries and opens exact isolated checkout"],["GE-GIT-003","actual History checkout cancel and confirmed exact detached commit"],["GE-GIT-003","actual dirty different-HEAD Bring changes refusal and Cancel retain exact branch, index, refs and working bytes"]],
    "stash-refusal": [["GE-APP-001","real fresh-profile WebView starts"],["GE-REP-001","native folder picker opens actual checkout and Changes"],["GE-GIT-001","real GUI Stage changes only index"],["GE-GIT-001","real GUI Unstage preserves working file and HEAD"],["GE-REP-001","actual GUI file-only Clone cancels refuses nonempty path retries and opens exact isolated checkout"],["GE-GIT-004","actual failed Apply refuses to overwrite exact staged and unstaged bytes; both stash objects retained"],["GE-GIT-004","actual failed Pop refuses to overwrite exact staged and unstaged bytes; both stash objects retained"]],
    "stash-pop-gap": [["GE-APP-001","real fresh-profile WebView starts"],["GE-REP-001","native folder picker opens actual checkout and Changes"],["GE-GIT-001","real GUI Stage changes only index"],["GE-GIT-001","real GUI Unstage preserves working file and HEAD"],["GE-REP-001","actual GUI file-only Clone cancels refuses nonempty path retries and opens exact isolated checkout"],["GE-GIT-004","actual exact newest stash Pop preserves older sibling object and slot, Cancel preserves both"],["GE-GIT-004","actual conflicted per-file Discard refusal preserves all three unmerged index stages, exact conflict bytes and sibling stash"]],
    "cross-repo-create": [["GE-APP-001","real fresh-profile WebView starts"],["GE-REP-001","native folder picker opens actual checkout and Changes"],["GE-GIT-001","real GUI Stage changes only index"],["GE-GIT-001","real GUI Unstage preserves working file and HEAD"],["GE-REP-001","actual GUI file-only Clone cancels refuses nonempty path retries and opens exact isolated checkout"],["GE-WT-001","actual GUI Create same-name branch in two independent repositories; exact HEAD/index, global list and both opened checkout identities"]],
    "global-worktrees": [["GE-APP-001","real fresh-profile WebView starts"],["GE-REP-001","native folder picker opens actual checkout and Changes"],["GE-GIT-001","real GUI Stage changes only index"],["GE-GIT-001","real GUI Unstage preserves working file and HEAD"],["GE-REP-001","actual GUI file-only Clone cancels refuses nonempty path retries and opens exact isolated checkout"],["GE-WT-001","actual global Worktrees opens distinct exact linked checkouts sharing branch name across independent repos"],["GE-WT-002","actual global All Worktrees lists only linked rows in both HEAD orders and exact repo-specific search/open"],["GE-WT-002","actual global manager dirty force Remove confirms exact linked path after Cancel; both primary states and branch refs preserved"],["GE-WT-002","actual global manager clean Remove confirms exact linked path after Cancel; both primary states and branch refs preserved"]],
    "worktree-follow": [["GE-APP-001","real fresh-profile WebView starts"],["GE-REP-001","native folder picker opens actual checkout and Changes"],["GE-GIT-001","real GUI Stage changes only index"],["GE-GIT-001","real GUI Unstage preserves working file and HEAD"],["GE-WT-003","actual native shipped hook reports two files before Git; independently real Git-confirmed files follow in exact order without stealing actual filter focus"],["GE-WT-004","actual native pending hook displays editing, completed hook switches to recent activity before Git edits"],["GE-WT-003","actual native Follow latest pause retains manual selection despite Git edit, resume does not replay old report and new confirmed edit follows"],["GE-WT-004","actual native observation scope disable hides active activity despite real Git edit; re-enable receives fresh pending/completed hook and exact Git row"]],
}
# Explicit fixed whole-case requirements. No wildcard/report-ID admission.
CASES={
    'GE-APP-001': ('profile-restart',),
    'GE-REP-001': ('picker-refusal','clone'),
    'GE-GIT-002': ('core','sync-failure'),
    'GE-GIT-003': ('core','branch-gap'),
    'GE-GIT-004': ('core','stash-refusal','stash-pop-gap'),
    'GE-WT-001': ('core','cross-repo-create','global-worktrees'),
    'GE-WT-002': ('core','global-worktrees'),
    'GE-WT-003': ('worktree-follow',),
}
# WT003 includes both scope-disable/activity subchecks recorded under WT004.
# GIT001 is already formal; do not emit a new candidate for it.
REPO='flowforever/GitEverything'
REPO_ID=1460836179
WF='.github/workflows/e2e-regression.yml'
CONFIG='051dedb0c60ac30a7ad5fc2eec2fd7049adf82092f84bc36cddb654e3b75fe8c'
SAFE=[
    r'test/e2e/.*',r'src/test/.*',r'test/(?:apple-review-browser|apple-repo-browser|desktop-layout-browser|modal-layout-browser)/.*',
    r'docs/quality/.*',r'\.github/workflows/e2e-[a-z-]+\.yml',
    r'scripts/e2e-native-macos-(?:input-preflight|context-target)\.swift',
    r'test/theme-surface-probe\.(?:mjs|d\.mts)',
    r'scripts/(?:audit-e2e-schedule|check-e2e-catalog|check-e2e-pr-scope|e2e-[a-z-]+|run-e2e-[a-z-]+)(?:\.test)?\.(?:mjs|sh|py|ps1)',
    r'scripts/e2e-(?:sec002|git-003|wt-001)-contract-policy(?:\.test)?\.(?:mjs|py)',
    r'scripts/e2e-packaged-macos-arm64-proof(?:\.test)?\.py',
    r'scripts/e2e-packaged-macos-arm64-smoke\.sh',
]
def req(v,m):
    if not v:raise ValueError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def unique(pairs):
    d={}
    for k,v in pairs:
        req(k not in d,'duplicate JSON key: '+k);d[k]=v
    return d
def parse(raw):return json.loads(raw,object_pairs_hook=unique)
def ident(head,tree):
    return {'sourceSha':head,'sourceTree':tree,'baselineSha':B,'baselineTree':BT,'checkedBase':B,
            'sourceRelation':'exact-product-test-only-delta','productEquivalent':True,'nonTestChanges':[],'releaseVerified':False}
def git(repo,*args):
    return subprocess.check_output(['git','-C',str(repo),*args],timeout=30)
def local_source(repo,head,tree,allow_docs=False):
    req(git(repo,'rev-parse',head+'^{tree}').decode().strip()==tree and git(repo,'rev-parse',B+'^{tree}').decode().strip()==BT,'local exact tree unavailable')
    paths=git(repo,'diff','--name-only','--no-renames','-z',BT,tree).decode().split('\0')
    req(all(not p or any(re.fullmatch(x,p) for x in SAFE) or (allow_docs and p in ('AGENTS.md','CLAUDE.md')) for p in paths),'product/source delta outside reviewed test-only paths')
def exact_run(get,run,head,tree,branch):
    r=parse(get(f'actions/runs/{run}'));c=parse(get(f'git/commits/{head}'))
    req(r['id']==run and r['run_attempt']==1 and r['repository']['id']==REPO_ID and r['head_repository']['id']==REPO_ID and r['event']=='workflow_dispatch' and r['head_branch']==branch and r['head_sha']==head and r['path'].split('@')[0]==WF,'wrong exact manual run identity')
    req(c['sha']==head and c['tree']['sha']==tree,'wrong actual source/tree')
    return r
def jobs_of(get,run):
    return api.listed(get,f'actions/runs/{run}/attempts/1/jobs','jobs')
def arts_of(get,run):
    return api.listed(get,f'actions/runs/{run}/artifacts','artifacts')
def exact_job(jobs,jid,name,run,head,steps=()):
    j=api.exact_one(jobs,name,'historical job')
    req(j['id']==jid and j['run_id']==run and j['run_attempt']==1 and j['head_sha']==head and j['status']=='completed' and j['conclusion']=='success','wrong/failing exact job')
    req(j['started_at'] and j['completed_at'] and api.stamp(j['completed_at'])>=api.stamp(j['started_at']),'invalid job chronology')
    for step in steps:
        st=[x for x in j['steps'] if x['name']==step]
        req(len(st)==1 and st[0]['status']=='completed' and st[0]['conclusion']=='success','missing/failing required step: '+step)
    return j
def exact_artifact(get,arts,run,head,aid,name,size,digest):
    a=api.exact_one(arts,name,'historical artifact')
    ctx={'run':run,'head':head}
    want={'artifactId':aid,'name':name,'sha256':digest,'metadataSize':size}
    direct=parse(get(f'actions/artifacts/{aid}'))
    req(api.validate_artifact(a,name,ctx)==api.validate_artifact(direct,name,ctx)==want,'actual API artifact mismatch')
    req(a['workflow_run']['head_repository_id']==REPO_ID and direct['workflow_run']['head_repository_id']==REPO_ID,'foreign artifact repository')
    return want
def upload_log(get,jid,name,digest,aid):
    old.verify_upload_job(get(f'actions/jobs/{jid}/logs'),name,{'artifactId':aid,'sha256':digest})
def open_zip(raw,size,digest,limit=64*1024*1024):
    req(len(raw)==size and sha(raw)==digest,'raw archive size/digest differs')
    z=zipfile.ZipFile(io.BytesIO(raw));items=z.infolist();names=z.namelist()
    req(0<len(names)<600 and len(names)==len(set(names)) and sum(x.file_size for x in items)<=limit,'unsafe archive size/duplicates')
    for x in items:
        p=PurePosixPath(x.filename)
        req(not p.is_absolute() and '..' not in p.parts and '\\' not in x.filename and not stat.S_ISLNK(x.external_attr>>16),'unsafe archive path')
    req(z.testzip() is None,'archive member CRC')
    return z
def verify_producer(get,repo):
    p=frozen.PRIOR
    api.validate_run(parse(get(f"actions/runs/{p['run']}")),parse(get(f"git/commits/{p['source']}")),p,frozen.TREE)
    local_source(repo,p['head'],frozen.TREE)
    j=api.exact_one(api.listed(get,f"actions/runs/{p['run']}/attempts/1/jobs",'jobs'),old.BUILD_JOB,'immutable builder')
    job=api.validate_job(j,old.BUILD_JOB,p);req(job['jobId']==frozen.JOB,'immutable producer job pin')
    name=old.artifact_name(old.BUILD_PREFIX,p)
    a=exact_artifact(get,arts_of(get,p['run']),p['run'],p['head'],frozen.ARTIFACT,name,frozen.SIZE,frozen.ARCHIVE)
    upload_log(get,frozen.JOB,name,frozen.ARCHIVE,frozen.ARTIFACT)
    raw=get(f'actions/artifacts/{frozen.ARTIFACT}/zip')
    with open_zip(raw,frozen.SIZE,frozen.ARCHIVE,256*1024*1024) as z:
        req(set(z.namelist())==old.BUILD_FILES,'historical builder members')
        m=parse(z.read('manifest.json'))
        req(sha(z.read('manifest.json'))==frozen.MANIFEST and sha(z.read('test-config.json'))==CONFIG,'historical manifest/config digest')
        req(m['context']==p and m['tree']==frozen.TREE and m['builderJobId']==frozen.JOB and m['sourceIdentity']==ident(p['source'],frozen.TREE),'historical builder source')
        for n in old.BUILD_FILES-{'manifest.json'}:
            with z.open(n) as stream: h=hashlib.file_digest(stream,'sha256').hexdigest()
            req(h==m['files'][n]['sha256'] and z.getinfo(n).file_size==m['files'][n]['size'],'historical builder member '+n)
        req(m['files']['gitdesktop']['sha256']==frozen.BINARY and m['files']['tauri-driver']['sha256']==frozen.DRIVER,'binary/driver pins')
    return {'manifest':m,'job':job,'artifact':a}
def verify_rows(s,rows):
    req(isinstance(rows,list) and [[x['id'],x['name']] for x in rows]==CHECKS[s] and len({(x['id'],x['name']) for x in rows})==len(rows),'wrong/missing/foreign/duplicate named marker')
    req(all(x['result']=='passed' and isinstance(x['details'],dict) for x in rows),'failed marker')
    # One actual archive digest also binds every detail. These high-value flags
    # make key safety predicates explicit in addition to the immutable bytes.
    flags={
       'profile-restart':[(4,('oldSessionRetired','exactRecent','userReopened'))],
       'picker-refusal':[(4,('originalGitUnchanged','protectedInvalidBytes','noPhantomRepo','validRetryExactTab')),(5,('cancelledNoPath','refusedPathUnchanged','noInvalidTabOrRecent','exactCloneIndex','sameBranchDistinctIdentity','originalCheckoutUnchanged','repeatReusesTab'))],
       'clone':[(4,('cancelledNoPath','refusedPathUnchanged','noInvalidTabOrRecent','exactCloneIndex','sameBranchDistinctIdentity','originalCheckoutUnchanged','repeatReusesTab'))],
       'core':[(4,('commitParentExact','commitTreeExact','commitMessageExact','committedFileExact','cleanWorkingTree')),(6,('cancelPreserved','stashContentExact','headIndexUnchanged')),(7,('exactContent','stashRetained','headIndexUnchanged')),(8,('cancelPreserved','trackedRestored','headIndexUnchanged')),(9,('exactContent','stackEmpty','headIndexUnchanged')),(10,('mainIndexUnchanged','linkedHeadVerified')),(11,('cancelPreservedDirtyFile','mainHeadUnchanged','mainIndexUnchanged','branchRetained','linkedRemoved')),(12,('primaryRemovalDisabled','cleanPreviewVerified','repoSearchExact','searchClearRestored','mainHeadUnchanged','mainIndexUnchanged','branchRetained','linkedRemoved')),(13,('returnedMain',)),(14,('cancelPreserved',)),(15,('returnedMain','exactDirtyBytes','noStash')),(16,('indexUnchanged','workingTreeUnchanged')),(17,('cleanIndex','unrelatedFilePreserved')),(18,('localHeadUnchanged','remoteContentExact')),(19,('headUnchanged','indexUnchanged','dirtyFilePreserved','noStash'))],
       'sync-failure':[(5,('fileOnly','explicitBothFailures','noQueuedWriteObservedAfterReconnect','exactLocalRefsIndexBytes','exactBareRefs')),(6,('exactRefsAndIndex','uncommittedBytesUnchanged','noForce')),(7,('ffOnlyHeld','conflictCancelledAbortPreserved','explicitAbortRestored','uncommittedBytesUnchanged','remoteAndOriginalUnchanged'))],
       'branch-gap':[(5,('cancelPreserved','exactDetachedBytes','refsUnchanged')),(6,('exactDirtyBytes','refsAndIndexUnchanged','noStash','disabledBringAfterRefusal'))],
       'stash-refusal':[(5,('refsUnchanged','stagedAndWorkingBytesUnchanged','bothStashesRetained','noUnmergedEntries','specificOverwriteRefusal')),(6,('refsUnchanged','stagedAndWorkingBytesUnchanged','bothStashesRetained','noUnmergedEntries','specificOverwriteRefusal'))],
       'stash-pop-gap':[(5,('exactDirtyBytes','indexAndBranchUnchanged','cancelPreserved','siblingBytesUnchanged')),(6,('indexStagesUnchanged','workingBytesUnchanged','specificRefusal'))],
       'cross-repo-create':[(5,('separateGitDirs','distinctRepoHeads','exactBothCreated','exactBothTabs','globalLinkedOnly','mainStatesUnchanged'))],
       'global-worktrees':[(5,('distinctGitDir','distinctRepoIdentity','exactBothTabs','mainStatesUnchanged')),(6,('linkedOnly','exactTwoRows','sameBranchAcrossBoth','exactSearchAndClear','noPhantomSearchMatch','exactBothOpen','mainStatesUnchanged')),(7,('dirty','cancelPreserved','exactPreview','linkedPathRemoved','exactGitDirRemoved','bothMainStatesUnchanged','bothBranchRefsPreserved')),(8,('cancelPreserved','exactPreview','linkedPathRemoved','exactGitDirRemoved','bothMainStatesUnchanged','bothBranchRefsPreserved'))],
       'worktree-follow':[(4,('syntheticHookPayload','noProviderClaim')),(5,('pendingToReported','syntheticHookPayload','noTrayClaim')),(6,('syntheticHookPayload',)),(7,('syntheticHookPayload','trayFilterNotClaimed'))],
    }
    for n,keys in flags[s]:
        req(all(rows[n]['details'].get(k) is True for k in keys),'missing exact safety predicate')
    if s=='sync-failure':req(len(set(rows[7]['details']['stageBlobs']))==3 and all(re.fullmatch('[0-9a-f]{40}',v) for v in rows[7]['details']['stageBlobs']),'actual conflict stages')
    if s=='global-worktrees':req(rows[8]['details']['dirty'] is False and rows[8]['details']['remainingPaths']==[],'actual clean removal')
    if s=='worktree-follow':
        req(rows[4]['details']['files']==['e2e-follow-a.txt','e2e-follow-b.txt'] and rows[6]['details']['paused']=='e2e-follow-c.txt' and rows[6]['details']['resumed']=='e2e-follow-d.txt' and rows[7]['details']['disabled']=='e2e-follow-e.txt' and rows[7]['details']['reconnected']=='e2e-follow-f.txt','exact ordered worktree file markers')
def verify_raw(s,raw,producer):
    _,_,size,digest,launches=PIN[s]
    with open_zip(raw,size,digest) as z:
        j=lambda n:parse(z.read(n))
        p=j('frozen-build-frozen-provenance.json');m=j('frozen-build-manifest.json');q=j('native-case-evidence.json');n=j('network-isolation.json');r=j('shadow-process-summary.json')
        req(p['schemaVersion']==1 and p['scope']==frozen.SCOPE and p['currentTest']=={'run':RUN,'attempt':1,'source':HEAD,'tree':TREE,'sourceIdentity':ident(HEAD,TREE),'scenario':s},'current exact test identity')
        h=p['historicalBuild']
        req(p['caseResultsReused'] is False and p['signedReleaseClaim'] is False and p['currentBuildByteEquivalenceClaim'] is False,'invalid scope claims')
        req(h=={'context':frozen.PRIOR,'tree':frozen.TREE,'job':producer['job'],'artifact':producer['artifact'],'manifestSha256':frozen.MANIFEST,'binarySha256':frozen.BINARY,'driverSha256':frozen.DRIVER},'historical provenance differs')
        req(sha(z.read('frozen-build-manifest.json'))==frozen.MANIFEST and sha(z.read('frozen-build-test-config.json'))==CONFIG and m==producer['manifest'] and p['consumerAbi']==m['abi'],'immutable manifest/config/ABI')
        req(q['platform']=='linux' and q['layer']=='native' and q['sourceSha']==HEAD and q['sourceTree']==TREE and q['sourceIdentity']==ident(HEAD,TREE) and q['githubRunId']==str(RUN) and q['outcome']=='subchecks-passed' and q.get('scenario')==(None if s=='core' else s),'case report identity')
        verify_rows(s,q['checks'])
        req(n['result']=='passed' and n['childExitCode']==0 and n['scenario']==s and n['githubRunId']==str(RUN) and n['sourceSha']==HEAD and n['uid']>0 and n['gid']>0 and n['supplementaryGroups']==[] and n['parentNetns']!=n['privateNetns'] and n['parentMountns']!=n['privateMountns'],'actual isolated namespace')
        req(all(n[k] is True for k in ('capabilitiesDropped','noNewPrivileges','credentialEnvironmentAllowlistOnly','freshGhConfig','freshGlabConfig','sysfsRemountedPrivate','loopbackOnly','noNonLoopbackRoutes')) and n['defaultRoute'] is False,'isolation flags')
        for k in ('networkBefore','networkAfter'):
            v=n[k];req(v['interfaces']==v['sysfsInterfaces']==['lo'] and v['nonLoopbackRoutes']==0 and v['defaultRoute'] is False,'network not loopback-only')
        req(re.fullmatch(r'/home/runner/work/_temp/ge-native-e2e\.[A-Za-z0-9]+',n['fixtureRoot']) and r['fixtureRoot']==n['fixtureRoot'] and r['allExited'] is True and r['binaryUnchanged'] is True and r['sha256']==frozen.BINARY and len(r['launches'])==launches and len({(v['pid'],v['start']) for v in r['launches']})==launches,'process lifecycle')
        for v in r['launches']:
            e=j(f"shadow-exec-{v['pid']}-{v['start']}.json");l=j(f"shadow-launch-{v['pid']}-{v['start']}.json")
            req(e['actualProcExe'] is True and e['exactProfile'] is True and e['uid']==n['uid'] and e['fixtureRoot']==n['fixtureRoot'] and e['binary']==n['fixtureRoot']+'/gitdesktop' and e['sha256']==frozen.BINARY and e['pid']==v['pid'] and e['start']==v['start'] and all(e[k]==l[k] for k in ('fixtureRoot','binary','sha256','pid','start')),'actual scoped process identity')
        req(j('shadow-driver-summary.json')=={'driverSha256':frozen.DRIVER} and j('shadow-cleanup.json')=={'removedExactFixture':True,'childExitCode':0},'driver/fixture cleanup')
        if s=='profile-restart':
            d=q['checks'][4]['details'];req(d['oldProcess']['pid']!=d['newProcess']['pid'] and d['oldProcess']['start']!=d['newProcess']['start'] and {(int(v['pid']),v['start']) for v in r['launches']}=={(int(d[k]['pid']),d[k]['start']) for k in ('oldProcess','newProcess')},'actual restart identity')
        pics=[a for a in z.namelist() if a.endswith('.png')];req(pics,'missing screenshots')
        for a in pics:signed.q.png(z,a)
        for row in q['checks']:
            req(all(a in pics for a in row['details'].get('screenshots',[])),'named screenshot missing')
        return {'scenario':s,'checkCount':len(q['checks']),'archiveSha256':digest,'rawVerified':True}
def native_audit(repo,get=old.github_get):
    exact_run(get,RUN,HEAD,TREE,'test/e2e-native-functional-frozen');local_source(repo,HEAD,TREE)
    jobs=jobs_of(get,RUN);arts=arts_of(get,RUN)
    exact_job(jobs,SCOPE_JOB,'NON-ADMISSION frozen functional exact scope',RUN,HEAD)
    producer=verify_producer(get,repo)
    checked={}
    for s,(jid,aid,size,digest,_) in PIN.items():
        exact_job(jobs,jid,f'NON-ADMISSION native WebDriver functional E2E ({s})',RUN,HEAD,('Authenticate immutable prior raw binary and current frozen test source, no build','Actual new native WebDriver E2E in exact fresh isolated fixture'))
        name=f'nonadmission-frozen-native-functional-{s}-{RUN}-attempt-1'
        exact_artifact(get,arts,RUN,HEAD,aid,name,size,digest);upload_log(get,jid,name,digest,aid)
        checked[s]=verify_raw(s,get(f'actions/artifacts/{aid}/zip'),producer)
    return {'policy':'native-frozen-historical-v1','source':HEAD,'tree':TREE,'run':RUN,'attempt':1,'platform':'linux','caseAdmitted':False,'scope':'actual immutable instrumented historical whole-case candidates; overall workflow not asserted successful; no signed/physical/performance claims','checks':checked,'eligible':[{'caseId':c,'layer':'native','platform':'linux','scenarios':list(v)} for c,v in CASES.items()]}
def signed_audit(repo,prior_dir,get=old.github_get):
    exact_run(get,signed.RUN,signed.HEAD,signed.TREE,'test/e2e-signed-package-pilot')
    local_source(repo,signed.HEAD,signed.TREE,allow_docs=True)
    pins_raw=git(repo,'show',signed.HEAD+':test/e2e/packaged/releases.json')
    req(sha(pins_raw)=='7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7','signed pinned release bytes')
    prior=signed.prior_proof(prior_dir);pins=parse(pins_raw);jobs=jobs_of(get,signed.RUN);arts=arts_of(get,signed.RUN);out=[]
    for platform,(pj,pa,ps,pd,cj,ca,cs,cd) in signed.P.items():
        yn='Windows' if platform=='windows' else 'Unix'
        runtime={'linux':'Linux','windows':'Windows NSIS','macos':'macOS DMG bundle'}[platform]
        exact_job(jobs,pj,f'NON-ADMISSION signed package producer ({platform})',signed.RUN,signed.HEAD,(f'Download and independently verify exact immutable signed release pair ({yn})','Bind transfer manifest to actual current producer job'))
        exact_job(jobs,cj,f'NON-ADMISSION released package ({platform} / upgrade-rollback)',signed.RUN,signed.HEAD,('Authenticate exact producer raw ZIP and independently verify signed payloads again',f'Actual released {runtime} package upgrade and rollback' if platform=='linux' else f'Actual released {runtime} upgrade and rollback'))
        for jid,aid,size,digest,name in ((pj,pa,ps,pd,f'nonadmission-signed-package-input-{signed.RUN}-attempt-1-{platform}'),(cj,ca,cs,cd,f'nonadmission-signed-package-ui-{signed.RUN}-attempt-1-{platform}-upgrade-rollback')):
            exact_artifact(get,arts,signed.RUN,signed.HEAD,aid,name,size,digest);upload_log(get,jid,name,digest,aid)
        out.append(signed.verify_raw(platform,get(f'actions/artifacts/{ca}/zip'),prior,pins))
    req(sum(len(x['eligibleCoreIds']) for x in out)==7,'unexpected signed candidate scope')
    return {'policy':'signed-prior-delivery-v1','source':signed.HEAD,'tree':signed.TREE,'run':signed.RUN,'attempt':1,'caseAdmitted':False,'scope':'separate signed critical delivery candidates only, prior independently verified cryptographic proof reused','eligible':out}
def main():
    p=argparse.ArgumentParser();p.add_argument('mode',choices=('native','signed'));p.add_argument('--repo',type=Path,required=True);p.add_argument('--prior-dir',type=Path);a=p.parse_args()
    if a.mode=='signed':req(a.prior_dir is not None,'signed prior cryptographic proof required')
    print(json.dumps(native_audit(a.repo) if a.mode=='native' else signed_audit(a.repo,a.prior_dir),indent=2,sort_keys=True))
if __name__=='__main__':main()
