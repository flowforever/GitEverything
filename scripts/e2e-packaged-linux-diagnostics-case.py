"""External signed-release diagnostic export and privacy subchecks."""
import datetime as dt,hashlib,importlib.util,json,os,re,subprocess,sys,time,uuid
from pathlib import Path
HEADER='GitEverything diagnostic report\n'
def require(ok,msg):
    if not ok: raise RuntimeError(msg)
def now():return time.time_ns()//1_000_000
def digest(b):return hashlib.sha256(b).hexdigest()
def paths():
    root=Path(os.environ['GE_UI_ROOT']);profile=Path(os.environ['GE_UI_PROFILE'])
    require(os.getenv('GE_PACKAGED_CONTAINER')=='offline-fixture' and os.getenv('GE_UI_CASE')=='nat-diagnostics','wrong fixture lane')
    require(root.resolve(strict=True)==root and root.parent==Path('/tmp') and re.fullmatch(r'ge-packaged-ui\.[A-Za-z0-9]{6}',root.name) and root.stat().st_uid==os.getuid() and not root.stat().st_mode&0o077,'wrong private root')
    require(profile==root/'data/io.github.flowforever.gitdesktop' and profile.resolve(strict=True)==profile and os.getenv('XDG_DATA_HOME')==str(root/'data') and os.getenv('HOME')==str(root/'home'),'wrong private app data')
    return root,profile
def checked_file(p):
    require(p.resolve(strict=True)==p and p.is_file() and not p.is_symlink() and p.stat().st_uid==os.getuid() and p.stat().st_nlink==1,'unexpected diagnostic store')
    return p.read_bytes()
def replace(p,b):
    checked_file(p)
    new=p.with_name('.ge-e2e-'+uuid.uuid4().hex)
    with new.open('xb') as f:f.write(b)
    os.chmod(new,0o600);os.replace(new,p)
def clip(d,write=None):
    d.verify()
    cmd=['xclip','-selection','clipboard', '-o' if write is None else '-i']
    r=subprocess.run(cmd,input=write,stdout=subprocess.PIPE if write is None else subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=10)
    require(r.returncode==0,'actual isolated clipboard failed')
    return r.stdout if write is None else None
def wait(p,msg,timeout=15):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        v=p()
        if v:return v
        time.sleep(.25)
    raise RuntimeError(msg)
def timestamp(s):return round(dt.datetime.fromisoformat(s.replace('Z','+00:00')).timestamp()*1000)
def oracle(raw, expected, hours, t0,t1,canary):
    require(raw.startswith(HEADER.encode()) and 0<len(raw)<=512*1024,'actual report header/size')
    s=raw.decode('utf-8')
    require('\nApp version at export: 0.15.111\n' in s and '\nPlatform: linux (x86_64)\n' in s and canary not in s,'actual report identity/privacy')
    bounds=re.findall(r'^Range \(UTC\): ([^ ]+) to ([^\n]+)$',s,re.M);require(len(bounds)==1,'wrong UTC range header')
    a,b=map(timestamp,bounds[0]);require(t0<=b<=t1 and a==b-hours*3600000,'wrong actual UTC range')
    lines=s.splitlines();require(len(lines)==5+len(expected) and lines[4]=='','unexpected report text')
    rows=[]
    for line in lines[5:]:
        m=re.fullmatch(r'(\d{4}-\d\d-\d\dT\S+Z)  ([a-z_.]+)(?: (.*))?',line)
        require(m is not None,'unparsed report event')
        date,code,extra=m.groups();n=timestamp(date)
        require(a<=n<=b and extra is None,'unexpected report row details/time')
        rows.append((n,code))
    require(rows==sorted(expected) and len(rows)==len(expected),'wrong exact report rows')
    require('review_workbench.finding_draft_added' not in s,'expired marker leaked')
    return {'hours':hours,'startMs':a,'endMs':b,'rows':rows,'reportSha256':digest(raw)}
def load():
    spec=importlib.util.spec_from_file_location('external_ui','/ui-driver.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m.ExternalUIDriver.from_env()
def find_visible(d,target,anchors):
    for i in range(8):
        matches=d._observe(target,None)
        if len(matches)==1:return
        require(not matches,'ambiguous visible target')
        point=None
        for text in anchors:
            boxes=d._observe(text,None)
            if len(boxes)==1:point=boxes[0];break
        require(point is not None,'no visible unique scroll anchor')
        x0,y0,x1,y1=point;d.verify();x=(x0+x1)//2;y=(y0+y1)//2
        w,h=d.geometry(); require(0<=x<w and 0<=y<h,'scroll anchor outside window')
        subprocess.run(['xdotool','mousemove','--window',str(d.window_id),str(x),str(y),'click','--repeat','3','5'],check=True,timeout=15)
        time.sleep(.6)
    raise RuntimeError('actual target never revealed by bounded scroll: '+target)
def actual_report(d,store,records,hours,canary,sentinel,expected,phase):
    label='Last 2 hours' if hours==2 else 'Last 24 hours'
    find_visible(d,label,['Diagnostic logs','Generate log report']);d.click_text(label)
    replace(store,json.dumps(records).encode());clip(d,sentinel)
    wait(lambda:clip(d)==sentinel,'clipboard sentinel not installed')
    find_visible(d,'Generate log report',['Diagnostic logs',label]);t0=now();d.click_text('Generate log report')
    find_visible(d,'Copy report',['Diagnostic logs','Generate log report']);d.expect_text('Copy report');t1=now()
    require(clip(d)==sentinel,'Generate silently wrote clipboard')
    d.click_text('Copy report')
    raw=wait(lambda:(v if v!=sentinel else None) if (v:=clip(d)) else None,'explicit Copy report did not write OS clipboard')
    evidence=oracle(raw,expected,hours,t0,t1,canary)
    d.expect_text('Report copied.')
    persisted=json.loads(checked_file(store));require(all(x['event']!='review_finding_draft_added' for x in persisted),'actual expired record retained')
    evidence.update({'explicitCopy':True,'generationDidNotCopy':True,'retentionPruned':True,'partialCase':True,'scope':'actual clipboard report, no exact preview/save/custom claim'})
    d.record('GE-NAT-007','actual released '+str(hours)+'h diagnostic report '+phase+' uses exact UTC events, prunes expired record, explicit copy only',evidence)
def main():
    root,profile=paths()
    if sys.argv[1:]==['--seed']:return
    require(not sys.argv[1:],'unknown args')
    d=load();d.keys('ctrl+comma')
    find_visible(d,'About',['Automations','Agent integrations','Jira connections','External editor']);d.click_text('About')
    find_visible(d,'Diagnostic logs',['App version','Check for updates']);d.expect_text('Diagnostic logs')
    store=profile/'support-diagnostics.json';original=checked_file(store)
    require(any(x.get('event')=='app_started' for x in json.loads(original)),'actual app diagnostic store not observed')
    t=now();records=[{'at':t-60000,'event':'shell_folder_open_failed'},{'at':t-10800000,'event':'browser_handoff_failed'},{'at':t-2678400000,'event':'review_finding_draft_added'}]
    canary='SYNTHETIC-PRIVATE-'+uuid.uuid4().hex;sentinel=('SYNTHETIC-CLIPBOARD-'+uuid.uuid4().hex).encode()
    try:
        actual_report(d,store,records,2,canary,sentinel,[(t-60000,'shell_folder.open_failed')],'initial')
        actual_report(d,store,records,24,canary,sentinel,[(t-10800000,'browser.handoff_failed'),(t-60000,'shell_folder.open_failed')],'daily')
        malformed=json.dumps([{'at':now()-1000,'event':'ui_error','payload':canary}]).encode()
        replace(store,malformed);clip(d,sentinel);wait(lambda:clip(d)==sentinel,'sentinel not installed')
        find_visible(d,'Generate log report',['Diagnostic logs','Last 24 hours']);d.click_text('Generate log report')
        find_visible(d,'Could not generate the local report.',['Generate log report','Diagnostic logs']);d.expect_text('Could not generate the local report.')
        require(clip(d)==sentinel and checked_file(store)==malformed,'malformed payload overwritten or clipboard changed')
        d.record('GE-SEC-002','actual released malformed synthetic diagnostic payload rejected with generic UI error and unchanged clipboard/storage',{'partialCase':True,'malformedStoreSha256':digest(malformed),'noClaimFullNegativeAccessibility':True})
        actual_report(d,store,records,2,canary,sentinel,[(t-60000,'shell_folder.open_failed')],'retry')
    finally:
        replace(store,original);clip(d,b'SYNTHETIC-DIAGNOSTICS-COMPLETE')
if __name__=='__main__':main()
