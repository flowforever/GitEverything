"""Historical *synthetic fixture* proof only. Not a release signature or current native test."""
import hashlib,json,re
import prior as p
RUN=52407925517;JOB=162112558832
JOBS={'windows-fork-release-policy':162112464487,'offline-preview-updater':162112464738,'dmg_scope':162112464775,'signed-macos-dmg-fixture':JOB}
ALLOWLIST=('fork_stable_requires_its_own_feed_version_and_filename','production_requires_exact_versioned_repo_and_dmg','staging_requires_its_own_https_origin_and_named_disk_image','failed_disk_image_open_does_not_request_quit','opens_before_requesting_guarded_quit')
PREFIX='test preview_update::macos::tests::'
ACTUAL='downloads_and_quarantines_signed_dmg'
def normalized(raw):
    text=raw.decode('utf-8').replace('\r\n','\n')
    p.req(len(text)>0 and len(text)<4*1024*1024,'bad source DMG job log')
    return text
def canonical_sha(raw):return hashlib.sha256(normalized(raw).encode()).hexdigest()
def actual_lines(raw):
    s=normalized(raw)
    rows=[]
    for l in s.splitlines():
        m=re.match(r'^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z (.*)$',l)
        if m:rows.append(m[1])
    p.req(len(rows)>100,'incomplete actual DMG job log')
    return rows
def one(rows,pred,label):
    found=[i for i,x in enumerate(rows) if pred(x)]
    p.req(len(found)==1,'ambiguous/missing exact DMG '+label)
    return found[0]
def verify_log(raw):
    rows=actual_lines(raw)
    allowed=[one(rows,lambda x,n=n:x==PREFIX+n+' ... ok',n) for n in ALLOWLIST]
    ignored=one(rows,lambda x:x==PREFIX+ACTUAL+' ... ignored, requires disposable signed DMG, key and local HTTPS fixture from Actions','allowlist ignored fixture')
    first=one(rows,lambda x:re.fullmatch(r'test result: ok\. 5 passed; 0 failed; 1 ignored; 0 measured; \d+ filtered out; finished in \d+\.\d+s',x) is not None,'allowlist aggregate')
    actual=one(rows,lambda x:x==PREFIX+ACTUAL+' ... ok','actual signed native fixture')
    second=one(rows,lambda x:re.fullmatch(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out; finished in \d+\.\d+s',x) is not None,'actual fixture aggregate')
    create=one(rows,lambda x:re.fullmatch(r'hdiutil: verify: checksum of ".*/GitDesktop-Preview-macos-universal\.dmg" is VALID',x) is not None,'generated disk checksum')
    downloaded=one(rows,lambda x:re.fullmatch(r'hdiutil: verify: checksum of ".*/GitDesktop-Preview-[A-Za-z0-9]+\.dmg" is VALID',x) is not None,'downloaded disk checksum')
    attach=one(rows,lambda x:re.fullmatch(r'/dev/disk\d+\s+GUID_partition_scheme\s*',x) is not None,'actual disk attach')
    mount=one(rows,lambda x:re.fullmatch(r'/dev/disk\d+s\d+\s+41504653-0000-11AA-AA11-0030654\s+/(?:private/)?var/folders/[^\n]+',x) is not None,'actual APFS mount')
    eject=one(rows,lambda x:re.fullmatch(r'"disk\d+" ejected\.',x) is not None,'actual disk detach')
    p.req(max(allowed+[ignored])<first<create<downloaded<attach<mount<eject<actual<second,'wrong actual allowlist/fixture log phase ordering')
    p.req(not any(x.startswith('test preview_update::macos::tests::') and ('FAILED' in x or '... failed' in x) for x in rows),'actual native test failure')
    return dict(allowlistTests=list(ALLOWLIST),allowlistCount=5,actualSignedFixture=ACTUAL,fixtureCount=1,generatedDiskChecksum=True,downloadedDiskChecksum=True,actualReadOnlyMountAndDetach=True,syntheticDisposableFixtureOnly=True,freshDmgFixtureRun=False,releaseVerified=False,caseAdmitted=False,nativeCredit=False)
def verify_checkout(raw):
    rows=actual_lines(raw)
    # Checkout fetch target, HEAD merge line, and exact SHA printed by
    # actions/checkout all bind the native test to the real prior PR merge.
    fetch=one(rows,lambda x:x.startswith("[command]") and x.endswith("+"+p.SOURCE+":refs/remotes/pull/367/merge"),"exact merge fetch")
    checkout=one(rows,lambda x:x==f"HEAD is now at {p.SOURCE[:7]} Merge {p.HEAD} into {p.BASE366}","exact merge checkout")
    gitlog=one(rows,lambda x:x.startswith("[command]") and x.endswith("git log -1 --format=%H"),"checkout Git SHA command")
    sha=one(rows,lambda x:x==p.SOURCE,"exact printed checkout SHA")
    strip=lambda x:re.sub(r"\x1b\[[0-9;]*m","",x)
    cargo=one(rows,lambda x:strip(x)=="cargo test --locked --manifest-path src-tauri/Cargo.toml preview_update::macos::tests","actual allowlist command")
    shell=one(rows,lambda x:strip(x)=="bash .github/scripts/check-preview-macos-dmg.sh","actual fixture command")
    p.req(fetch<checkout<gitlog<sha<cargo<shell,"wrong exact checkout/fixture command ordering")
    return dict(priorCheckoutSha=p.SOURCE,actualAllowlistCommand=True,actualDmgFixtureCommand=True)
def verify_live(root,base,pin,get_pr,get,logs):
    p.verify_remote(base,get_pr,get)
    oldg,_=p.old_modules(root);api=oldg.module(root,'e2e-post365-evidence-reuse.py').api
    r=json.loads(get(f'actions/runs/{RUN}'))
    p.req(r['id']==RUN and r['run_attempt']==1 and r['head_sha']==p.HEAD and r['head_branch']==p.OLD_BRANCH and r['event']=='pull_request' and r['path'].split('@')[0]=='.github/workflows/preview-updater-check.yml' and r['repository']['id']==r['head_repository']['id']==p.RID and r['status']=='completed' and r['conclusion']=='success','wrong actual #367 preview updater workflow')
    jobs=api.listed(get,f'actions/runs/{RUN}/attempts/1/jobs','jobs');raw_by={x['name']:x for x in jobs}
    p.req(set(raw_by)==set(JOBS) and len(raw_by)==len(jobs),'wrong preview fixture job roster')
    ctx=dict(run=RUN,attempt=1,head=p.HEAD,source=p.SOURCE)
    for n,i in JOBS.items():
        j=raw_by[n];p.req(j['id']==i and j['head_sha']==p.HEAD,'wrong exact preview job identity')
        api.validate_job(j,n,ctx,True)
    j=raw_by['signed-macos-dmg-fixture']
    p.req(j['labels']==['macos-26-intel'] and j['runner_group_name']=='GitHub Actions' and j['runner_name'].startswith('GitHub Actions '),'wrong actual hosted Intel runner')
    for name,num in (('Compile and test the native DMG URL allowlist',8),('Download, verify, quarantine and mount a real DMG without Apple credentials',9)):
        q=api.exact_one(j['steps'],name,'actual native DMG fixture');p.req(q['number']==num and q['status']=='completed' and q['conclusion']=='success','actual native DMG step failed')
    raw=logs(f'actions/jobs/{JOB}/logs')
    p.req(isinstance(pin,dict) and set(pin)=={'run','job','attempt','normalizedLogSha256','normalizedLogBytes'} and pin['run']==RUN and pin['job']==JOB and pin['attempt']==1 and pin['normalizedLogSha256']==canonical_sha(raw) and pin['normalizedLogBytes']==len(normalized(raw).encode()),'wrong actual prior fixture log pin')
    return dict(authenticatedPredecessor=dict(run=RUN,job=JOB,attempt=1,source=p.SOURCE,tree=p.TREE,priorHost='macos-26-intel',normalizedLogSha256=pin['normalizedLogSha256'],normalizedLogBytes=pin['normalizedLogBytes']),**verify_checkout(raw),**verify_log(raw))
