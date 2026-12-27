"""Synthetic, exact coexistence profile + input hash oracles (no app state mutation after seed)."""
import hashlib,json,os,stat,sys,time
from pathlib import Path
STABLE='io.github.flowforever.gitdesktop';PREVIEW='io.github.flowforever.giteverything.refactor-preview'
NAMES={'linux':'GitDesktop-Flowforever-linux-x86_64.AppImage','windows':'GitDesktop-Flowforever-windows-x86_64.exe','macos':'GitDesktop-Flowforever-macos-universal.dmg'}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def digest(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def jsonread(path):return json.loads(path.read_bytes())
def write(path,data):
    with path.open('x',encoding='utf8') as f:json.dump(data,f,indent=2)
def regular(p):
    need(p.is_file() and not p.is_symlink() and not getattr(p,'is_junction',lambda:False)(),'not exact regular fixture file');return p

def paths(platform):
    if platform=='linux':
        need(os.environ.get('GE_PACKAGED_CONTAINER')=='offline-fixture' and {p.name for p in Path('/sys/class/net').iterdir()}=={'lo'},'not offline Linux fixture')
        root=Path(os.environ['GE_COEXIST_ROOT']).resolve(strict=True);need(root.parent==Path('/tmp') and root.name.startswith('ge-packaged-ui.'),'wrong Linux profile root')
        parent=root/'data';out=Path('/evidence');packages=Path('/packages');preview=Path('/preview')
    else:
        need(os.environ['GITHUB_ACTIONS']=='true' and os.environ['RUNNER_ENVIRONMENT']=='github-hosted' and os.environ['RUNNER_OS']=={'windows':'Windows','macos':'macOS'}[platform],'not disposable hosted package runtime')
        temp=Path(os.environ['RUNNER_TEMP']).resolve();root=Path(os.environ['GE_COEXIST_ROOT']).resolve(strict=True);need(root.parent==temp and root.name.startswith('ge-preview-coexist.'),'wrong hosted fixture root')
        parent=Path(os.environ['APPDATA']) if platform=='windows' else Path.home()/'Library/Application Support'
        out=Path(os.environ['GE_E2E_OUTPUT_DIR']);packages=Path(os.environ['GE_PACKAGED_DIR']);preview=Path(os.environ['GE_PREVIEW_DIR'])
        need(out.resolve()==temp/f'ge-packaged-{platform}-evidence' and packages.resolve()==temp/'ge-packaged-input' and preview.resolve()==temp/'ge-preview-input','wrong authenticated input paths')
    need(parent.is_dir() and not parent.is_symlink(),'unsafe profile parent')
    p=jsonread(regular(out/'coexistence-input-provenance.json'));need(p['platform']==platform and p['consumer']['source']==os.environ['GITHUB_SHA'] and str(p['consumer']['run'])==os.environ['GITHUB_RUN_ID'] and str(p['consumer']['attempt'])==os.environ['GITHUB_RUN_ATTEMPT'] and p['packageBuildExecuted'] is False,'wrong exact runtime provenance')
    return root,parent,out,packages,preview,p

def verify_input(platform):
    root,parent,out,packages,preview,p=paths(platform)
    manifest=p['preview']['manifest'];need(p.get('schemaVersion')==2 and manifest['commit']==p['preview']['productSource']['source'] and manifest['productScope']['kind']=='declarative-source-review-v2' and manifest['packageEvidence']['workerExecutableAbsent'] is True and manifest['productScope']['workerIncluded'] is False and manifest['productScope']['passiveSessionIncluded'] is False and manifest['productScope']['passiveRegistryStampIncluded'] is False and manifest['productScope']['workerProvenanceIncluded'] is False and set(p['preview']['nativeQualityGuards'])=={'linux','windows'} and p['preview']['nativeQualityGuards']['linux']['result']['passed']==36 and p['preview']['nativeQualityGuards']['windows']['result']['passed']==33,'wrong V2 runtime input');file=regular(preview/manifest['installer']['filename']);need(digest(file)==manifest['installer']['sha256'] and file.stat().st_size==manifest['installer']['bytes'],'preview runtime bytes not authenticated')
    need(digest(regular(preview/'gitdesktop-preview-build.json'))==p['preview']['manifestSha256'],'preview manifest changed')
    proof=regular(out/'updater-signature-verification.json');need(digest(proof)==p['stable']['proofSha256'],'stable crypto proof changed')
    signed=next(r for r in jsonread(proof)['releases'] if r['version']=='0.15.111')['assets'][0]
    need(signed['payloadSignatureVerified'] is True and signed['trustedCommentSignatureVerified'] is True,'missing stable signatures')
    stable=regular(packages/'0.15.111'/NAMES[platform]);download=jsonread(regular(out/'download.json'));asset=next(a for a in next(r for r in download['releases'] if r['version']=='0.15.111')['assets'] if a['name']==stable.name)
    need(asset['digest']=='sha256:'+digest(stable) and asset['bytes']==stable.stat().st_size,'stable runtime payload differs')
    return file

def seed(platform):
    root,parent,out,*_=paths(platform);verify_input(platform)
    for identity,role in ((STABLE,'stable'),(PREVIEW,'preview')):
        profile=parent/identity;need(not profile.exists() and not profile.is_symlink(),'preexisting profile; refuse')
        profile.mkdir(mode=0o700);repo=root/(role+'-FixtureRepo');need(repo.is_dir() and not repo.is_symlink(),'missing exact fixture checkout')
        write(profile/'settings.json',{'settings':{'recentRepos':[{'path':str(repo),'name':repo.name,'lastOpenedAt':'2026-12-25T00:00:00Z'}],'analyticsEnabled':False,'recordReplay':False,'seenAnalyticsNotice':True,'autoCheckUpdates':False,'autoFetch':False,'closeToTray':False,'theme':'light','uiLanguage':'en'}})
        write(profile/'coexistence-sentinel.json',{'fixture':root.name,'role':role,'identity':identity})
    snapshot(platform,'seed','light')

def wait_stable_quiescence(platform):
    # Windows #86 captured only a blank client when its baseline was taken.
    # Caller must first prove actual rendered stable UI and owned process.
    need(platform=='windows','Windows-only stable startup quiescence')
    root,parent,out,*_=paths(platform);profile=parent/STABLE
    need(profile.is_dir() and not profile.is_symlink(),'unsafe exact stable fixture')
    need(jsonread(regular(profile/'coexistence-sentinel.json'))=={'fixture':root.name,'role':'stable','identity':STABLE},'wrong private stable sentinel')
    p=regular(profile/'settings.json');deadline=time.monotonic()+60;last=None;since=None;observations=[]
    while time.monotonic()<deadline:
        now=time.monotonic();raw=p.read_bytes();sha=hashlib.sha256(raw).hexdigest()
        if sha!=last:since=now;last=sha
        observations.append({'timeNs':time.time_ns(),'settingsSha256':sha,'bytes':len(raw),'mtimeNs':p.stat().st_mtime_ns})
        if now-since>=15:
            write(out/'stable-settings-quiescence.json',{'observations':observations,'settledSha256':sha,'settledSeconds':now-since});return
        time.sleep(.5)
    write(out/'stable-settings-quiescence.json',{'observations':observations,'settledSha256':None})
    raise ValueError('stable settings did not settle before preview launch')

def snapshot(platform,phase,want):
    root,parent,out,*_=paths(platform);need(want in ('light','dark') and phase in ('seed','stable-running','both-running','preview-theme','preview-restarted','preview-uninstalled'),'unknown phase')
    rows={}
    for identity,role in ((STABLE,'stable'),(PREVIEW,'preview')):
        profile=parent/identity;need(profile.is_dir() and not profile.is_symlink(),'actual independent profile missing')
        sentinel=regular(profile/'coexistence-sentinel.json');need(jsonread(sentinel)=={'fixture':root.name,'role':role,'identity':identity},'profile sentinel changed')
        settings=regular(profile/'settings.json');raw=settings.read_bytes()
        if platform=='windows':
            # Exact private synthetic profile bytes only; save before any
            # assertion so failure can distinguish startup vs cross-write.
            with (out/('profile-settings-'+phase+'-'+role+'.json')).open('xb') as f:f.write(raw)
        value=json.loads(raw)['settings'];repo=root/(role+'-FixtureRepo');need(value['analyticsEnabled'] is False and value['autoFetch'] is False and value['autoCheckUpdates'] is False and value['theme']==('light' if role=='stable' else want),'isolated theme/opt-out differs')
        need(len(value['recentRepos'])==1 and Path(value['recentRepos'][0]['path']).resolve()==repo.resolve() and value['recentRepos'][0]['name']==repo.name,'exact synthetic checkout state changed/crossed')
        extension=profile/'extensions-v1'/'registry.json';extension_digest=digest(regular(extension)) if extension.exists() or extension.is_symlink() else None
        rows[role]={'extensionRegistrySha256':extension_digest,'profile':str(profile),'settingsSha256':hashlib.sha256(raw).hexdigest(),'sentinelSha256':digest(sentinel),'theme':value['theme'],'repo':str(repo)}
    # Save actual bytes/hash observation before assert; strict comparison
    # stays unchanged, and never rebaseline after Preview starts.
    write(out/('profiles-'+phase+'.json'),rows)
    if platform=='windows' and phase=='stable-running':
        quiet=jsonread(regular(out/'stable-settings-quiescence.json'));need(rows['stable']['settingsSha256']==quiet['settledSha256'],'stable settings changed between quiescence and baseline')
    if phase not in ('seed','stable-running'):
        prior=jsonread(regular(out/'profiles-stable-running.json'))['stable'];need(rows['stable']==prior,'stable settings/sentinel bytes changed while preview ran')

def registrations(platform,phase):
    _,_,out,*_=paths(platform);home=Path.home()
    candidates=[home/".codex/hooks.json",home/".claude/settings.json",home/".claude.json",home/".copilot/mcp-config.json",home/".local/bin/gitdesktop-mcp",home/".local/bin/gitdesktop"]
    if platform=="macos":
        for base in ("Google/Chrome","Microsoft Edge"):
            candidates.append(home/"Library/Application Support"/base/"NativeMessagingHosts/io.github.flowforever.giteverything_browser.json")
    rows={}
    for q in candidates:
        if q.is_symlink():rows[str(q)]={"symlink":os.readlink(q)}
        elif q.is_file():rows[str(q)]={"sha256":digest(q)}
        else:rows[str(q)]={"exists":q.exists()}
    if phase=="after":need(rows==jsonread(regular(out/"stable-registration-before.json")),"shared browser/agent/PATH file registrations changed")
    write(out/("stable-registration-"+phase+".json"),rows)

def wait_theme(platform):
    root,parent,out,*_=paths(platform);p=parent/PREVIEW/'settings.json';deadline=time.monotonic()+25
    while time.monotonic()<deadline:
        try:
            if jsonread(p)['settings']['theme']=='dark':return
        except (OSError,ValueError,KeyError):pass
        time.sleep(.25)
    raise ValueError('actual preview UI did not persist dark into its own profile')

if __name__=='__main__':
    command,platform,*rest=sys.argv[1:]
    if command=='input':print(verify_input(platform))
    elif command=='version':
        verify_input(platform);print(paths(platform)[-1]['preview']['manifest']['version'])
    elif command=='seed':seed(platform)
    elif command=='snapshot':snapshot(platform,*rest)
    elif command=='wait-theme':wait_theme(platform)
    elif command=='wait-stable-quiescence':wait_stable_quiescence(platform)
    elif command=='registrations':registrations(platform,*rest)
    else:raise ValueError('unknown exact runtime command')
