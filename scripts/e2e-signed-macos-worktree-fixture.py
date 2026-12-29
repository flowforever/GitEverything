"""Independent read-only Git oracle and non-admitting native worktree receipts."""
import hashlib,importlib.util,json,posixpath,os,pathlib,re,shutil,subprocess,sys
P=pathlib.Path
spec=importlib.util.spec_from_file_location('restart',P(__file__).with_name('e2e-signed-winmac-open-restart-proof.py'))
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
NAMES=('FixtureRepo','FixtureBeta','FixtureLinkedAlpha','FixtureLinkedBeta')
BRANCH='FixtureWorktree';FILE='fixture.txt'
BYTES=(b'synthetic signed restart fixture\n',b'synthetic independent beta fixture\n')
def need(ok,msg):
    if not ok:raise ValueError(msg)
def norm(s):return posixpath.normcase(posixpath.normpath(s))
def sha(b):return hashlib.sha256(b).hexdigest()
def blob(b):return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
def tree(b):
    entry=b'100644 '+FILE.encode()+b'\0'+bytes.fromhex(blob(b));return hashlib.sha1(b'tree '+str(len(entry)).encode()+b'\0'+entry).hexdigest()
def expected_pair(name):return (NAMES[0],NAMES[2],BYTES[0]) if name in (NAMES[0],NAMES[2]) else (NAMES[1],NAMES[3],BYTES[1])
def check_root(root):
    need(isinstance(root,str) and re.fullmatch(r'/[^\x00]+/ge-signed-mac-delivery\.[a-z0-9_]{8}',root) and norm(root)==norm(posixpath.abspath(root)),'nonprivate fixture root')
def validate_git(rows,root):
    check_root(root);need(set(rows)==set(NAMES),'wrong exact checkout roster')
    for name,s in rows.items():
        owner,linked,b=expected_pair(name);common=posixpath.join(root,owner,'.git');is_link=name==linked
        need(set(s)=={'root','common','gitdir','head','tree','branch','status','remotes','history','refs','index','trackedSha256','worktrees'},'wrong Git snapshot schema')
        need(norm(s['root'])==norm(posixpath.join(root,name)) and norm(s['common'])==norm(common) and norm(s['gitdir'])==norm(posixpath.join(common,'worktrees',linked) if is_link else common),'wrong worktree ownership')
        need(s['branch']==(BRANCH if is_link else 'main') and s['status']==s['remotes']=='' and s['history']=='1' and re.fullmatch('[a-f0-9]{40}',s['head']) and s['tree']==tree(b) and s['trackedSha256']==sha(b) and s['index']==f'100644 {blob(b)} 0\t{FILE}','wrong fixture Git objects or clean state')
        need(set(s['refs'].splitlines())=={f'{s["head"]} refs/heads/main',f'{s["head"]} refs/heads/{BRANCH}'},'wrong exact same-branch refs')
        w=s['worktrees'];need(isinstance(w,list) and len(w)==2 and all(set(x)=={'path','head','branch'} for x in w),'wrong worktree inventory')
        need({(norm(x['path']),x['head'],x['branch']) for x in w}=={(norm(posixpath.join(root,owner)),s['head'],'refs/heads/main'),(norm(posixpath.join(root,linked)),s['head'],'refs/heads/'+BRANCH)},'wrong exact linked worktree inventory')
        need(s['head']==rows[owner]['head']==rows[linked]['head'],'linked and primary HEAD mismatch')
    need(rows[NAMES[0]]['head']!=rows[NAMES[1]]['head'] and rows[NAMES[0]]['common']!=rows[NAMES[1]]['common'],'same-branch other repo not distinct')
def snapshot(root,env):
    need(env.get('GIT_ALLOW_PROTOCOL')=='file' and env.get('GIT_CONFIG_NOSYSTEM')=='1','wrong exact file-only Git environment')
    root=P(root).resolve(strict=True);temp=P(env['RUNNER_TEMP']).resolve(strict=True);check_root(str(root));need(root.parent==temp and not root.is_symlink(),'wrong fixture parent')
    exe=shutil.which('git');need(exe,'Git missing')
    rows={}
    for name in NAMES:
        p=root/name;need(p.resolve(strict=True)==p and p.is_dir() and not p.is_symlink(),'aliased checkout')
        owner,linked,b=expected_pair(name);main=root/owner/'.git';actual=main if name==owner else main/'worktrees'/linked
        for item in (main,actual,p/'.git',p/FILE):
            need(item.resolve(strict=True)==item and not item.is_symlink(),'aliased fixed Git item')
        def g(*args):return subprocess.check_output([exe,'--no-optional-locks','-C',str(p),*args],env=env,timeout=15)
        def t(*args):return g(*args).decode('utf8').rstrip('\r\n')
        need((p/FILE).read_bytes()==g('show','HEAD:'+FILE)==g('show',':'+FILE)==b and g('stash','list')==b'','unexpected tracked bytes/stash')
        raw=t('worktree','list','--porcelain');blocks=raw.split('\n\n');worktrees=[]
        for block in blocks:
            lines=block.splitlines();need(len(lines)==3 and lines[0].startswith('worktree ') and lines[1].startswith('HEAD ') and lines[2].startswith('branch '),'unreviewed worktree inventory')
            worktrees.append({'path':lines[0][9:],'head':lines[1][5:],'branch':lines[2][7:]})
        rows[name]={'root':t('rev-parse','--show-toplevel'),'common':t('rev-parse','--path-format=absolute','--git-common-dir'),'gitdir':t('rev-parse','--absolute-git-dir'),'head':t('rev-parse','HEAD'),'tree':t('rev-parse','HEAD^{tree}'),'branch':t('branch','--show-current'),'status':t('status','--porcelain=v1','--untracked-files=all'),'remotes':t('remote'),'history':t('rev-list','--count','HEAD'),'refs':t('show-ref'),'index':t('ls-files','--stage'),'trackedSha256':sha(b),'worktrees':worktrees}
    validate_git(rows,str(root));return rows

def setup(root,env):
    root=P(root).resolve(strict=True);check_root(str(root));need(root.parent==P(env["RUNNER_TEMP"]).resolve(strict=True) and env.get("GIT_ALLOW_PROTOCOL")== "file" and env.get("GIT_CONFIG_NOSYSTEM")=="1","wrong fixture setup boundary")
    need(all(not (root/n).exists() for n in NAMES),"fixture repositories already exist")
    exe=shutil.which("git");need(exe,"exact Git unavailable")
    for name,linked,payload in ((NAMES[0],NAMES[2],BYTES[0]),(NAMES[1],NAMES[3],BYTES[1])):
        p=root/name;p.mkdir()
        def g(*args):subprocess.check_output([exe,"-C",str(p),*args],env=env,timeout=15)
        g("init","-b","main")
        for k,v in (("user.name","GitEverything Synthetic"),("user.email","test@example.invalid"),("commit.gpgsign","false"),("core.autocrlf","false")):g("config","--local",k,v)
        (p/FILE).write_bytes(payload);g("add","--",FILE);g("commit","-m","synthetic fixture baseline")
        g("worktree","add","-b",BRANCH,str(root/linked))
    return snapshot(root,env)

def verify_receipts(out):
    def load(name):
        spec=importlib.util.spec_from_file_location(name,P(__file__).with_name(name+".py"));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
    mac=load("e2e-signed-macos-core-kernel-proof");delivery=load("e2e-packaged-macos-portable-delivery")
    out=P(out).resolve(strict=True)
    def read(n):return r.read(out/n)
    base=read("wt-baseline.json");root=base["root"];git=base["git"];validate_git(git,root);root=P(root)
    need(root.parent==P("/Users/runner/work/_temp") and base["registration"]==sorted([{"name":n,"path":str(root/n)} for n in NAMES[:2]],key=lambda x:x["name"]),"wrong exact hosted private root registration")
    ready=read("wt-kernel-readiness.json");win=ready["window"];k=ready["kernelIdentity"];pid=win["pid"];window=win["window"];frame=mac.traversal(win["ready"]["axTraversal"])["windowRect"]
    bundle=root/"install/GitEverything.app";exe=str(bundle/"Contents/MacOS/gitdesktop-flowforever")
    need(mac.kernel(k,pid,exe)==k and win["kernelIdentity"]==k and win["foregroundVerified"] is True,"wrong exact owned startup")
    def owned(x):return x["pid"]==pid and x["window"]==window and x["kernelIdentity"]==k
    copied=read("wt-copied-package.json");pkg=read("native-ui-package-proof.json");name,size,digest=r.SLOTS["macos"]
    runtime=read("wt-runtime.json")
    need(owned(runtime) and runtime["exe"]==exe and runtime["exeSha256"]==copied["exactExecutableSha256"] and runtime["sourceAssetSha256"]==digest[7:] and runtime["packageUnchanged"] is True and runtime["profile"]==str(root/"home/Library/Application Support/io.github.flowforever.gitdesktop"),"wrong exact runtime identity")
    need(copied["bundle"]==str(bundle) and copied["nativeCodeSignVerified"] is True and copied["actualMountReadOnly"] is True and copied["readOnlyAttach"] is True and pkg["asset"]=={"name":name,"bytes":size,"digest":digest} and tuple(pkg["producer"][x] for x in ("jobId","artifactId","metadataSize","sha256"))==r.PRODUCERS["macos"],"wrong signed DMG")
    for phase,op in (("repositories","restart-repositories"),("manage","wt-manage"),("alpha","wt-open-alpha"),("all","wt-all"),("beta","wt-open-beta")):
        loc=read("wt-"+phase+"-locator.json");act=read("wt-"+phase+"-action.json")
        need(owned(loc) and owned(act) and loc["operation"]==act["operation"]==op and loc["locatorOnly"] is True and act["globalInputPosted"] is False,"wrong exact native owner/action")
        if phase=="repositories":need(loc["repositoryNavigation"]==act["repositoryNavigation"] and loc["repositoryNavigation"]["id"]=="work-tab-repositories" and loc["role"]==act["role"]=="AXRadioButton","wrong exact Repositories navigation");continue
        c=loc["control"];need(act["control"]==c and act["once"] is True and c["windowBounds"]==frame,"wrong one-shot Worktree control pair")
        if phase in ("manage","all"):
            need(c["label"]==("Manage all worktrees" if phase=="manage" else "Worktrees") and c["id"]==("" if phase=="manage" else "work-tab-all-worktrees") and c["role"] in (("AXButton",) if phase=="manage" else ("AXRadioButton","AXTab","AXTabButton")) and c["pressAvailable"] is c["unique"] is True and mac.contained(frame,c["bounds"]),"wrong exact Worktree navigation control")
            continue
        qualification=load("e2e-signed-macos-locator-qualification-scope")
        prefix="wt-" if phase=="alpha" else "wt-beta-"
        first=read(prefix+"qualification-first.json");second=read(prefix+"qualification-second.json")
        need(first==second,"wrong stable Worktree census")
        qualification.verify_census(first,"qual-worktree-list",k,win,"work-tab-all-worktrees")
        qualification.match_census_action(first,c,op,str(root))
        target=NAMES[2] if phase=="alpha" else NAMES[3];other=NAMES[3] if phase=="alpha" else NAMES[2]
        need(c["target"]==target and c["projection"]=="qualified-direct-groups-v1" and len(c["rows"])==2 and {x["linked"] for x in c["rows"]}==set(NAMES[2:]),"wrong exact qualified same-branch two-row roster")
        need(c["rows"][0]["containerBounds"]==c["rows"][1]["containerBounds"] and c["rows"][0]["sectionBounds"]==c["rows"][1]["sectionBounds"] and c["rows"][0]["rowBounds"]!=c["rows"][1]["rowBounds"] and c["rows"][0]["controlBounds"]!=c["rows"][1]["controlBounds"],"wrong shared container/distinct controls")
        for row in c["rows"]:
            owner,linked,_=expected_pair(row["linked"])
            current=phase=="beta" and linked==NAMES[2]
            need(row["owner"]==owner and row["branch"]==BRANCH and row["kind"]=="Linked" and row["rowRole"]=="AXGroup" and row["rowSubrole"]=="" and row["controlRole"]=="AXButton" and row["containerRole"]=="AXGroup" and row["sectionRole"]=="AXGroup" and row["sectionSubrole"]=="AXLandmarkRegion" and row["ownerGroupRole"]=="AXGroup" and row["ownerGroupHelp"]==owner and mac.contained(frame,row["sectionBounds"]) and mac.contained(row["sectionBounds"],row["containerBounds"]) and mac.contained(row["containerBounds"],row["rowBounds"]) and mac.contained(row["rowBounds"],row["controlBounds"]) and mac.contained(row["rowBounds"],row["ownerGroupBounds"]),"wrong exact qualified row identity/geometry")
            need(row["enabled"] is (not current) and row["pressAvailable"] is (not current) and row["nonTargetDisabledAfterAlpha"] is current and row["actionStatus"]==0 and (linked!=target or row["enabled"] is row["pressAvailable"] is True),"wrong qualified target action state")
            if current:
                a=row["alphaTab"];need(a["id"]==r.ids(str(root/NAMES[2]),"macos")["tab"] and a["role"] in ("AXRadioButton","AXTab","AXTabButton") and a["selected"] is False and mac.contained(frame,a["bounds"]) and row["removeDisabled"] is True and row["removePressAvailable"] is False and row["removeActionStatus"]==0,"wrong exact non-target Alpha state")
            else:need(not {"alphaTab","removeDisabled","removePressAvailable","removeActionStatus"}.intersection(row),"unexpected non-target state")
            need(len(row["currentPrefixWitness"])<=1 and all(current and x["category"] in ("current-prefix-exact","current-prefix-trimmed") and x["role"]=="AXStaticText" and mac.contained(row["rowBounds"],x["bounds"]) for x in row["currentPrefixWitness"]),"unexpected actual prefix witness")
            leaves=row["leaves"];labels=[x["label"] for x in leaves]
            need(len(labels)==len(set(labels))==5 and set(labels)=={owner,BRANCH,row["kind"],str(root),"/"+linked} and all(x["role"]=="AXStaticText" and mac.contained(row["rowBounds"],x["bounds"]) for x in leaves),"wrong exact qualified split row text identity/geometry")
            need(mac.contained(row["ownerGroupBounds"],next(x["bounds"] for x in leaves if x["label"]==owner)),"wrong qualified independent owner group")
        selected=read("wt-"+phase+"-selected.json");s=selected["selected"];shot=selected["screenshot"]
        need(owned(s) and owned(shot) and s["id"]==r.ids(str(root/target),"macos")["tab"] and s["target"]==target and s["selected"] is True and s["otherSelected"] is False and s["otherId"]==r.ids(str(root/other),"macos")["tab"] and s["otherCount"]==(0 if phase=="alpha" else 1) and s["role"] in ("AXRadioButton","AXTab","AXTabButton") and mac.contained(frame,s["bounds"]) and selected["git"]==git,"wrong actual selected linked checkout")
        need(shot["path"]=="wt-"+phase+".png" and r.png(out/shot["path"])["sha256"]==shot["sha256"],"wrong exact selected screenshot")
    need({x.name for x in out.glob("wt-*-action.json")}=={"wt-"+p+"-action.json" for p in ("repositories","manage","alpha","all","beta")},"unexpected Worktree native action")
    end=read("wt-exit.json");need(end["kernelIdentity"]==end["request"]["kernelIdentity"]==k and end["postExitGit"]==git,"wrong post-exit Git or ownership")
    delivery.validate_exit(win,end["request"],end["retired"],end["exitCode"],cleanup_signal_used=False)
    cleanup=read("wt-cleanup.json")
    need(cleanup=={"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"noFixtureAppRunning":True,"forcedCleanup":False,"realProfileAbsent":True,"signedAssetUnchanged":True,"baselineAdmission":False},"wrong private cleanup")
    intent=read("wt-recovery-intent.json")
    need(intent=={"priorAlphaActualRetained":True,"freshAlphaRequiredForExactBetaState":True,"priorAlphaCreditRepeated":False,"priorRun":52573329035,"priorArtifact":18164614786,"baselineAdmission":False},"wrong failure-only recovery intent")
    return {"scope":"actual signed Mac linked worktree candidate; fresh Alpha is required Beta setup; receipt review required","baselineAdmission":False,"caseAdmitted":False,"priorAlphaCreditRepeated":False,"criteria":["actual-linked-checkout-exact-common-git-dir","same-branch-other-repo-no-cross-selection","actual-open-linked-worktree"]}
