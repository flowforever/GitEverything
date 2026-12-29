"""One-time exact Mac local synthetic network diagnostic only."""
import hashlib,json,os,pathlib,stat,subprocess
P=pathlib.Path; ROOT=P(__file__).resolve().parent.parent
BASE='c0d24eb598144a04bfec0d7e0ca6feff424e933e'
TREE='ff91e5f47074eceb82299b624a11ebda75fb9bf9'
ORIGINAL='4d2703504d4cb02742b6e7ab59b186fe92986e51'; ORIGINAL_TREE='d4b6c1ef2d36219843b7566f3c5ca08816203aff'
MASTER='4f96949d91202bbd7b57c26a2caee21fad082305'; MASTER_TREE='4282a65ae5e4cf75a166e3fc62720219f68278ba'
REPO='flowforever/GitEverything'; REPO_ID=1460836179; OWNER_ID=1191872
REF='refs/heads/test/e2e-macos-sandbox-synthetic-diagnostic'
SELF='scripts/e2e-macos-sandbox-synthetic-scope.py'
WORKFLOW='.github/workflows/e2e-regression.yml'
MARKER=b'__MAC_SCOPE_SHA__'
PINS={'scripts/e2e-macos-sandbox-synthetic.py': '85b89a94434f8a22c13e530ddce197c6e3b494f343561aa070e6c821d3f93ff4', 'scripts/e2e-macos-sandbox-synthetic.test.py': '146de610ad561c1b68de2eb488545094722aa962a490ff9654c6114488a1f63f', 'test/e2e/packaged/macos-synthetic-network-client.c': 'a3441ff8ed74c36d8d3bc050d92b4bc555958dc037f99503d7dd2257a5c00600', '.github/workflows/e2e-regression.yml': 'a6da88626ba06280d4913dbf384787133ec3494419ac550ed9a5ceb52442946a'}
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
    need(text(root,'show','-s','--format=%P','HEAD')==BASE and text(root,'rev-parse',BASE+'^{tree}')==TREE and text(root,'show','-s','--format=%P',BASE)==ORIGINAL and text(root,'rev-parse',ORIGINAL+'^{tree}')==ORIGINAL_TREE and text(root,'show','-s','--format=%P',ORIGINAL)==MASTER and text(root,'rev-parse',MASTER+'^{tree}')==MASTER_TREE and not text(root,'status','--porcelain','--untracked-files=all'),'wrong exact base/dirty checkout')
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
