"""Actual hosted ARM Preview delivery oracles only. No UI input, provider
connection, permissions changes, or formal admission. Private fixture data."""
import importlib.util,json,os,plistlib,re,stat,subprocess,sys,time
from pathlib import Path
HERE=Path(__file__).resolve().parent
def load(name):
    spec=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
profile=load('e2e-refactor-coexistence-profile')
artifacts=load('e2e-local-context-preview-artifacts')
need=profile.need
MODE=artifacts.MODE
CROSS=load('e2e-local-context-cross-preview-artifacts')

def preflight():
    e=os.environ
    mode=e.get('GE_PREVIEW_DELIVERY_MODE',MODE)
    need(mode in (MODE,CROSS.MODE),'unknown delivery mode')
    cross=mode==CROSS.MODE
    a=CROSS if cross else artifacts
    need(e['GITHUB_ACTIONS']=='true' and e['RUNNER_ENVIRONMENT']=='github-hosted' and e['RUNNER_OS']=='macOS' and e['GITHUB_REPOSITORY_ID']=='1460836179' and e['GITHUB_REPOSITORY']=='flowforever/GitEverything','not exact hosted ARM consumer')
    temp=Path(e['RUNNER_TEMP']).resolve(strict=True);out=Path(e['GE_E2E_OUTPUT_DIR']).resolve(strict=True)
    need(out==temp/'ge-packaged-macos-evidence','wrong fresh hosted output')
    p=profile.jsonread(profile.regular(out/'coexistence-input-provenance.json'))
    need(p['scope']==('non-admission cross-build-only ARM Preview delivery and signed stable' if cross else 'non-admission new local companion Preview delivery and signed stable') and p['variant']==a.PLATFORM and p['platform']=='macos' and
        p['consumer']['source']==e['GITHUB_SHA'] and str(p['consumer']['run'])==e['GITHUB_RUN_ID'] and str(p['consumer']['attempt'])==e['GITHUB_RUN_ATTEMPT'] and
        p['packageBuildExecuted'] is False and p['caseResultsReused'] is False,'wrong exact current consumer provenance')
    pins=a.pins(profile.jsonread(a.ROOT/('test/e2e/packaged/local-context-cross-preview-pins.json' if cross else 'test/e2e/packaged/local-context-preview-pins.json')))
    pp=p['preview'];m=pp['manifest'];s=m['productScope'];r=pins['platforms'][a.PLATFORM]
    need(pp['productSource']==pins['preview'] and pp['manifestSha256']==r['manifestSha256'] and
        pp['validationReceiptSha256']==r['validationReceiptSha256'] and s['kind']==mode and s['sourceSha']==artifacts.SOURCE and s['sourceTree']==artifacts.TREE and
        pp['producer']['artifactId']==r['artifactId'] and pp['producer']['jobId']==r['jobId'] and pp['producer']['sha256']==r['archiveSha256'] and
        p['stable']['signedStableVersion']=='0.15.111','foreign or historical package provenance')
    input_dir=Path(e['GE_PREVIEW_DIR'])
    need(input_dir.resolve(strict=True)==temp/'ge-preview-input' and not input_dir.is_symlink(),'wrong exact staged Preview root')
    receipt=profile.regular(input_dir/'refactor-preview-v3-validation.json')
    need(profile.digest(receipt)==r['validationReceiptSha256'],'staged gate validation receipt changed')
    q=m['packageEvidence']
    if cross:
        need(s['runtimeArchitectureVerified'] is False and q['runtimeArchitectureVerified'] is False and 'nativeRunnerArchitecture' not in q and q['buildHostArchitecture']=='x86_64' and q['targetArchitecture']=='arm64' and q['architectures']==['arm64'],'wrong staged cross-build provenance')
    else:
        need(q['architectureScope']=='single-native' and q['nativeRunnerArchitecture']=='arm64','cross producer forbidden in native lane')
    return p

def root_paths():
    preflight()
    return profile.paths('macos')

def registration_paths(home):
    paths=[home/'.codex/hooks.json',home/'.claude/settings.json',home/'.claude.json',
        home/'.copilot/mcp-config.json',home/'.local/bin/gitdesktop-mcp',home/'.local/bin/gitdesktop']
    for base in ('Google/Chrome','Microsoft Edge'):
        paths.append(home/'Library/Application Support'/base/'NativeMessagingHosts/io.github.flowforever.giteverything_browser.json')
    return paths

def registration_inventory(paths,root,allow_created):
    rows={}
    for p in paths:
        if not p.exists() and not p.is_symlink():rows[str(p)]={'exists':False};continue
        need(allow_created,'pre-existing registration/config file; refuse to read')
        need(p.parent.resolve(strict=True)==p.parent,'redirected registration parent; refuse')
        if p.is_symlink():
            target=p.resolve(strict=True);need(target.is_relative_to(root/'install/GitEverything.app'),'unexpected registration alias; refuse')
            rows[str(p)]={'symlink':os.readlink(p)}
        else:
            st=p.lstat();need(stat.S_ISREG(st.st_mode) and st.st_uid==os.geteuid() and st.st_size<=1024*1024,'unsafe registration file; refuse')
            rows[str(p)]={'sha256':profile.digest(p)}
    return rows

def registrations(phase):
    root,_,out,*_=root_paths();paths=registration_paths(Path.home())
    fresh=out/'registrations-prelaunch-absent.json'
    if phase=='fresh':
        profile.write(fresh,registration_inventory(paths,root,False));return
    need(all(v=={'exists':False} for v in profile.jsonread(profile.regular(fresh)).values()),'registration prelaunch absent proof missing')
    rows=registration_inventory(paths,root,True)
    if phase=='before':profile.write(out/'registrations-stable-before-preview.json',rows)
    elif phase=='after':
        profile.write(out/'registrations-after-preview-removal.json',rows)
        need(rows==profile.jsonread(profile.regular(out/'registrations-stable-before-preview.json')),'Preview altered stable registration state')
    else:raise ValueError('unknown registration proof phase')

def git_state():
    root,_,out,*_=root_paths();rows={}
    env={'PATH':'/usr/bin:/bin','HOME':str(root),'GIT_CONFIG_NOSYSTEM':'1','GIT_CONFIG_GLOBAL':'/dev/null','GIT_ALLOW_PROTOCOL':'','GIT_OPTIONAL_LOCKS':'0','GIT_TERMINAL_PROMPT':'0','LC_ALL':'C'}
    for role in ('stable-FixtureRepo','preview-FixtureRepo','preview-LinkedFixture'):
        p=root/role;need(p.is_dir() and not p.is_symlink() and p.resolve()==p,'wrong exact synthetic fixture checkout')
        def git(*args):return subprocess.check_output(['/usr/bin/git','--no-pager','--no-replace-objects','-c','protocol.allow=never','-c','core.fsmonitor=false','-C',str(p),*args],env=env,timeout=10,text=True).strip()
        head=git('rev-parse','--verify','HEAD^{commit}');need(re.fullmatch(r'[0-9a-f]{40,64}',head),'wrong fixture HEAD')
        need(git('status','--porcelain')=='','fixture checkout unexpectedly modified')
        rows[role]={'head':head,'refs':git('show-ref','--head'),'worktrees':git('worktree','list','--porcelain'),'common':git('rev-parse','--path-format=absolute','--git-common-dir'),'gitdir':git('rev-parse','--absolute-git-dir')}
    need(rows['preview-FixtureRepo']['common']==rows['preview-LinkedFixture']['common'] and
        rows['preview-FixtureRepo']['gitdir']!=rows['preview-LinkedFixture']['gitdir'] and
        rows['stable-FixtureRepo']['common']!=rows['preview-FixtureRepo']['common'],'fixture repositories/Worktree not independent')
    return rows,out
def git_proof(phase):
    rows,out=git_state();profile.write(out/('delivery-git-'+phase+'.json'),rows)
    if phase=='after':need(rows==profile.jsonread(profile.regular(out/'delivery-git-before.json')),'fixture Git state changed while running packages')

def stable_quiescence():
    root,parent,out,*_=root_paths();p=profile.regular(parent/profile.STABLE/'settings.json')
    deadline=time.monotonic()+60;last=None;since=None;rows=[]
    while time.monotonic()<deadline:
        now=time.monotonic();sha=profile.digest(p)
        if sha!=last:since=now;last=sha
        rows.append({'sha256':sha,'bytes':p.stat().st_size,'mtimeNs':p.stat().st_mtime_ns})
        if now-since>=15:
            profile.write(out/'delivery-stable-quiescence.json',{'observations':rows,'settledSha256':sha,'settledSeconds':now-since});return
        time.sleep(.5)
    profile.write(out/'delivery-stable-quiescence.json',{'observations':rows,'settledSha256':None})
    raise ValueError('stable synthetic settings did not settle before Preview startup')

def bundle():
    root,_,out,*_,p=root_paths()
    app=root/'install/GitEverything Refactor Preview.app';stable=root/'install/GitEverything.app'
    def info(bundle):return plistlib.loads(profile.regular(bundle/'Contents/Info.plist').read_bytes())
    q=info(app);b=info(stable)
    need(q['CFBundleIdentifier']==profile.PREVIEW and q['CFBundleExecutable']==artifacts.old.BIN and
        q['CFBundleShortVersionString']==p['preview']['manifest']['version'] and b['CFBundleIdentifier']==profile.STABLE and
        b['CFBundleExecutable']=='gitdesktop-flowforever' and b['CFBundleShortVersionString']=='0.15.111','actual copied bundle identity differs')
    need(not any(q.get(k) for k in ('NSServices','CFBundleURLTypes','CFBundleDocumentTypes')),'unexpected Preview external bundle registration declarations')
    bins=app/'Contents/MacOS'
    need(sorted(x.name for x in bins.iterdir())==[artifacts.old.BIN],'unexpected Preview executable roster')
    exe=profile.regular(bins/artifacts.old.BIN)
    need(os.access(exe,os.X_OK),'Preview binary not executable')
    details=profile.regular(out/'preview-signature-details.log').read_text()
    need('Signature=adhoc' in details.splitlines() and 'TeamIdentifier=not set' in details.splitlines() and
        'Identifier='+profile.PREVIEW in details.splitlines(),'copied Preview is not exact ad-hoc identity')
    need(not any('native-companion-fixture' in x.name or 'ge-plugin-host-' in x.name or 'giteverything-plugin-worker' in x.name for x in app.rglob('*')),'unexpected fixture/worker bundle member')
    profile.write(out/'delivery-bundle-identity.json',{'stableIdentifier':b['CFBundleIdentifier'],'previewIdentifier':q['CFBundleIdentifier'],
        'stableVersion':b['CFBundleShortVersionString'],'previewVersion':q['CFBundleShortVersionString'],
        'previewBinarySha256':profile.digest(exe),'previewArchitecture':'arm64','previewAdHocIntegrity':True,'notarized':False,
        'previewWorkerExecutableAbsent':True,'previewNativeFixtureExecutableAbsent':True})

def receipt():
    root,_,out,*_,p=root_paths()
    def j(name):return profile.jsonread(profile.regular(out/name))
    stable_initial=j('stable-initial.json');preview_initial=j('preview-initial.json');preview_restart=j('preview-restarted.json');stable_after=j('stable-after-removal.json')
    need(stable_initial['pid']!=preview_initial['pid'] and stable_initial['pid']==stable_after['pid'] and
        stable_initial['binary']==stable_after['binary']==str(root/'install/GitEverything.app/Contents/MacOS/gitdesktop-flowforever') and
        preview_initial['binary']==preview_restart['binary']==str(root/'install/GitEverything Refactor Preview.app/Contents/MacOS/giteverything-refactor-preview'),'actual owned app window identities differ')
    need(stable_initial['window']==stable_after['window'] and preview_initial['window']!=stable_initial['window'],'stable window did not survive exact Preview lifecycle')
    need(not (root/'install/GitEverything Refactor Preview.app').exists() and (root/'install/GitEverything.app').is_dir(),'actual side-by-side removal not verified')
    stable=j('profiles-stable-running.json')['stable']
    need(stable['settingsSha256']==j('delivery-stable-quiescence.json')['settledSha256'],'stable baseline was not settled')
    for phase in ('both-running','preview-restarted','preview-uninstalled'):
        need(j('profiles-'+phase+'.json')['stable']==stable,'stable profile changed')
    for stem in ('stable-initial','preview-initial','preview-restarted','stable-after-removal'):
        need(profile.regular(out/(stem+'.png')).stat().st_size>0,'owned window screenshot missing')
    for role in ('stable','preview'):
        before=profile.regular(out/(role+'-bin.sha256')).read_bytes()
        after=profile.regular(out/(role+'-bin-after.sha256')).read_bytes()
        need(before==after and re.match(rb'^[0-9a-f]{64}  ',before),'actual executable digest changed')
    need(j('delivery-git-before.json')==j('delivery-git-after.json'),'fixture Git state changed')
    need(j('registrations-stable-before-preview.json')==j('registrations-after-preview-removal.json'),'registration state changed')
    arch=j('native-preview-architecture.json')
    need(arch['runnerArchitecture']=='arm64' and arch['previewBinaryArchitecture']=='arm64','missing actual ARM runtime architecture evidence')
    cross=p['preview']['manifest']['productScope']['kind']==CROSS.MODE
    profile.write(out/'local-context-preview-delivery-result.json',{
        'schemaVersion':1,'scope':'actual hosted ARM64 copied DMG installation/coexistence/restart/removal only',
        'previewBuildScope':CROSS.MODE if cross else MODE,'previewBuildHostArchitecture':'x86_64' if cross else 'arm64','consumerRuntimeArchitecture':'arm64','source':p['preview']['productSource'],'consumer':p['consumer'],'stableSignedVersion':'0.15.111','previewAdHocSignatureIntegrity':True,
        'bothActualOwnedWindows':True,'stableSurvivedPreviewRemoval':True,'stableProfileAndBinaryUnchanged':True,'fixtureGitUnchanged':True,
        'previewRestarted':True,'actualLocalContextNativeUi':False,'providerAccountVerified':False,'providerExecution':False,'connectionAuthorized':False,
        'productionAuthority':False,'notarized':False,'gatekeeperVerified':False,'physicalDeviceVerified':False,'networkIsolationVerified':False,'formalAdmission':False})
if __name__=='__main__':
    action=sys.argv[1]
    if action=='preflight':preflight()
    elif action.startswith('registrations-'):registrations(action.removeprefix('registrations-'))
    elif action.startswith('git-'):git_proof(action.removeprefix('git-'))
    elif action=='stable-quiescence':stable_quiescence()
    elif action=='bundle':bundle()
    elif action=='receipt':receipt()
    else:raise ValueError('unknown exact delivery operation')
