"""One-time exact Mac local synthetic network diagnostic only."""
import hashlib,json,os,pathlib,stat,subprocess
P=pathlib.Path; ROOT=P(__file__).resolve().parent.parent
BASE='4f96949d91202bbd7b57c26a2caee21fad082305'
TREE='4282a65ae5e4cf75a166e3fc62720219f68278ba'
REPO='flowforever/GitEverything'; REPO_ID=1460836179; OWNER_ID=1191872
REF='refs/heads/test/e2e-macos-sandbox-synthetic-diagnostic'
SELF='scripts/e2e-macos-sandbox-synthetic-scope.py'
WORKFLOW='.github/workflows/e2e-regression.yml'
MARKER=b'__MAC_SCOPE_SHA__'
PINS={'.github/workflows/e2e-regression.yml': 'b63fab03d4dbb0bc61aef38ce9ce231a41c66a5cf2049ef2d1839b54223a82a1', 'scripts/e2e-macos-sandbox-synthetic.py': 'ae4cb5de405098b633b260627e9b72360d57c742976e0cd616273b672350d971', 'scripts/e2e-macos-sandbox-synthetic.test.py': '598cef0e0a036d05a28706b6b66a4e8d42bf16ca98c19b919f3a3bcb875852b4'}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def git(root,*args):return subprocess.check_output(['git','-C',str(root),*args],timeout=30)
def text(root,*args):return git(root,*args).decode().strip()
def event_scope(e,event,head):
    need(e.get('GITHUB_ACTIONS')=='true' and e.get('RUNNER_ENVIRONMENT')=='github-hosted' and e.get('RUNNER_OS') in ('Linux','macOS') and e.get('GITHUB_REPOSITORY')==REPO and e.get('GITHUB_REPOSITORY_ID')==str(REPO_ID) and e.get('GITHUB_REPOSITORY_OWNER_ID')==str(OWNER_ID) and e.get('GITHUB_REF')==REF and e.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and e.get('GITHUB_WORKFLOW_REF')==REPO+'/'+WORKFLOW+'@'+REF and head==e.get('GITHUB_SHA')==e.get('GITHUB_WORKFLOW_SHA'),'foreign exact diagnostic event')
    r=event['repository']
    need(r['id']==REPO_ID and r['full_name']==REPO and r['owner']['id']==OWNER_ID and r['owner']['login']=='flowforever' and event['ref'] in (REF,REF.removeprefix('refs/heads/')) and event['inputs']=={'profile':'daily'},'foreign exact diagnostic dispatch')
def scope(root=ROOT,e=os.environ):
    head=text(root,'rev-parse','HEAD');event=json.loads(P(e['GITHUB_EVENT_PATH']).read_bytes());event_scope(e,event,head)
    need(text(root,'show','-s','--format=%P','HEAD')==BASE and text(root,'rev-parse',BASE+'^{tree}')==TREE and not text(root,'status','--porcelain','--untracked-files=all'),'wrong exact base/dirty checkout')
    names=text(root,'diff','--name-only','--no-renames',BASE,head).splitlines()
    need(len(names)==len(set(names)) and set(names)==set(PINS)|{SELF},'wrong exact diagnostic source roster')
    text(root,'diff','--check',BASE,head)
    self_hash=hashlib.sha256((root/SELF).read_bytes()).hexdigest().encode()
    for name in names:
        p=root/name; info=p.lstat();need(p.is_file() and not p.is_symlink() and p.resolve(strict=True)==p and stat.S_ISREG(info.st_mode) and info.st_nlink==1 and 0<info.st_size<=1024*1024,'wrong exact diagnostic source file')
        raw=p.read_bytes();after=p.lstat();canonical=git(root,'show',head+':'+name)
        def key(s):return (s.st_dev,s.st_ino,s.st_size,s.st_mode,s.st_nlink,s.st_mtime_ns,s.st_ctime_ns)
        need(key(info)==key(after) and raw==canonical,'dirty actual diagnostic bytes')
        need(text(root,'ls-tree',head,'--',name)=='100644 blob '+hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()+'\t'+name,'wrong exact Git object mode or bytes')
        if name==WORKFLOW:
            marker=self_hash+b'  '+SELF.encode();need(raw.count(marker)==1,'missing exact self checksum')
            raw=raw.replace(marker,MARKER+b'  '+SELF.encode())
        if name!=SELF:need(hashlib.sha256(raw).hexdigest()==PINS[name],'changed reviewed diagnostic source')
    for name in ('src','src-tauri'):
        need(text(root,'rev-parse',head+':'+name)==text(root,'rev-parse',BASE+':'+name),'product source changed')
    return {'sourceSha':head,'sourceTree':text(root,'rev-parse',head+'^{tree}'),'syntheticOnly':True,'productBuild':False,'baselineAdmission':False,'caseAdmitted':False}
if __name__=='__main__':print(json.dumps(scope(),sort_keys=True))
