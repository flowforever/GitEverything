"""Optional independent exact V2 local declarative extension probe.
Only authentic signed stable + unsigned V2 isolated fixture. No IPC/DOM/network,
no provider or repository write, no registry seed or executable plugin.
"""
import hashlib,importlib.util,json,os,sys,time
from pathlib import Path
FIXTURE_SHA='6f564558fcf069bc3c5e01c79b1cbb9a6f3a8f538626e729d32c267cec4fa1e1'
def require(ok,msg):
    if not ok:raise ValueError(msg)
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    m=importlib.util.module_from_spec(spec);sys.modules[name]=m;spec.loader.exec_module(m)
    return m
def fixture_bytes(path):
    require(path.is_file() and not path.is_symlink(),'fixture manifest not exact file')
    raw=path.read_bytes()
    require(hashlib.sha256(raw).hexdigest()==FIXTURE_SHA,'fixture manifest byte mismatch')
    m=json.loads(raw)
    require(m['runtime']=={'kind':'declarative'} and m['permissions']==[] and m['activationEvents']==[] and m['id']=='example.review-skill-pack' and m['version']=='1.0.0','fixture cannot execute')
    return raw
def content_digest(raw):
    n=b'manifest.json'
    return hashlib.sha256(len(n).to_bytes(8,'big')+n+len(raw).to_bytes(8,'big')+raw).hexdigest()
def check_registry(value,raw,phase,version):
    require(set(value)=={'schemaVersion','developerMode','packages'} and value['schemaVersion']==1 and value['developerMode'] is True,'unexpected exact registry schema/mode')
    if phase=='developer':
        require(value['packages']==[],'unexpected installed package')
    else:
        require(len(value['packages'])==1,'expected one actual local package')
        row=value['packages'][0]
        require(set(row)=={'snapshot','enabledForAppVersion'},'unexpected remote or executable origin')
        require(row['snapshot']=={'manifestJson':raw.decode('utf8'),'docs':{},'digest':content_digest(raw)},'exact inert package bytes/digest differ')
        require(row['enabledForAppVersion']==(version if phase=='enabled' else None),'wrong explicit persisted enable/disable state')
def runtime():
    profile=load('coexist_profile','/profile.py')
    root,parent,out,_,_,p=profile.paths('linux')
    profile.verify_input('linux')
    require(p['variant']=='linux-extensions' and os.environ.get('GE_COEXIST_EXTENSION_UI')=='1','not selected independent V2 extension lane')
    return profile,root,parent,out,p
def prepare():
    profile,root,parent,out,p=runtime()
    raw=fixture_bytes(Path('/extension-manifest.json'))
    folder=root/'ReviewSkillFixture'
    require(not folder.exists() and not folder.is_symlink(),'nonfresh extension source')
    folder.mkdir(mode=0o700)
    (folder/'manifest.json').write_bytes(raw)
    require(not (parent/profile.PREVIEW/'extensions-v1'/'registry.json').exists(),'registry unexpectedly present before app launch')
def observe(phase,profile,root,parent,out,p):
    raw=fixture_bytes(root/'ReviewSkillFixture'/'manifest.json')
    version=p['preview']['manifest']['version']
    reg=parent/profile.PREVIEW/'extensions-v1'/'registry.json'
    stable=parent/profile.STABLE/'extensions-v1'/'registry.json'
    deadline=time.monotonic()+25;last=''
    while time.monotonic()<deadline:
        require(not stable.exists() and not stable.is_symlink(),'stable extension registry changed')
        try:
            require(reg.parent.resolve(strict=True)==reg.parent and not reg.parent.is_symlink(),'unsafe registry parent')
            data=profile.regular(reg).read_bytes()
            check_registry(json.loads(data),raw,phase,version)
            profile.write(out/('extensions-registry-'+phase+'-'+os.environ['GE_UI_PID']+'.json'),{'sha256':hashlib.sha256(data).hexdigest(),'registry':json.loads(data),'exactPreviewVersion':version,'stableRegistryAbsent':True})
            return
        except (OSError,ValueError,KeyError) as e:last=str(e);time.sleep(.2)
    raise ValueError('Actual GUI registry state did not persist: '+phase+': '+last)
def journey(restart=False):
    profile,root,parent,out,p=runtime()
    from ui_driver import ExternalUIDriver
    from diff_ax import AccessibilityObserver
    evidence=out/('extensions-restart-ui' if restart else 'extensions-install-ui')
    evidence.mkdir(mode=0o700)
    d=ExternalUIDriver(os.environ['GE_UI_WINDOW_ID'],os.environ['GE_UI_PID'],os.environ['GE_UI_EXE'],evidence,'preview-v2-extensions')
    a=AccessibilityObserver(d)
    roles=('push button','toggle button','radio button','page tab','tab','button')
    switch=('switch','toggle button','check box')
    d.keys('ctrl+comma')
    # AX capability must be real; no fuzzy OCR or blind coordinates for switch.
    receipt={'settingsExtensions':a.click('Extensions',roles)}
    receipt['localButton']=a.expect('Install from folder',roles)
    receipt['remoteButtonPresentOnly']=a.expect('Install from GitHub or npm',roles)
    if restart:
        receipt['enabledButton']=a.expect('Disable',roles,positive=('ENABLED','SENSITIVE'))
        observe('enabled',profile,root,parent,out,p)
        d.screenshot('actual-enabled-after-restart')
    else:
        receipt['developer']=a.click('Developer mode',switch)
        observe('developer',profile,root,parent,out,p)
        receipt['chooseFolder']=a.click('Install from folder',roles)
        g=load('owned_gtk_picker','/git-case.py')
        receipt['picker']=g.native_dialog(d,'Choose extension directory',root,root/'ReviewSkillFixture')
        receipt['installDisabled']=a.click('Install disabled',roles)
        observe('disabled',profile,root,parent,out,p)
        receipt['enable']=a.click('Enable',roles)
        observe('enabled',profile,root,parent,out,p)
        receipt['enabledButton']=a.expect('Disable',roles,positive=('ENABLED','SENSITIVE'))
        d.screenshot('actual-enabled')
    profile.write(evidence/'actual-extensions-observation.json',{'receipt':receipt,'scope':'local inert manifest only; no remote acquisition/provider/worker','restart':restart})
    require(fixture_bytes(root/'ReviewSkillFixture'/'manifest.json')==fixture_bytes(Path('/extension-manifest.json')),'original local package changed')
if __name__=='__main__':
    if sys.argv[1]=='prepare':prepare()
    elif sys.argv[1]=='install':journey()
    elif sys.argv[1]=='restart':journey(True)
    else:raise ValueError('unknown exact probe')
