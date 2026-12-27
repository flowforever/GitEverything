"""Actual signed package external integration subchecks, never admission."""
import importlib.util,json,os,re,subprocess,sys,time
from pathlib import Path
CASES={"int-tasks","int-todos"}
ARGV=["--label","hello world","|","$FIXTURE"]
def require(value,msg):
    if not value: raise RuntimeError(msg)
def paths():
    root=Path(os.environ["GE_UI_ROOT"]); repo=Path(os.environ["GE_UI_REPO"]); profile=Path(os.environ["GE_UI_PROFILE"]); case=os.environ["GE_UI_CASE"]
    require(os.environ.get("GE_PACKAGED_CONTAINER")=="offline-fixture" and case in CASES,"wrong container/lane")
    require(root.resolve(strict=True)==root and root.parent==Path("/tmp") and re.fullmatch(r"ge-packaged-ui\.[A-Za-z0-9]{6}",root.name) and root.stat().st_uid==os.getuid() and not root.stat().st_mode&0o077,"wrong private root")
    require(repo==root/"FixtureRepo" and repo.resolve(strict=True)==repo and (repo/".git").is_dir() and not (repo/".git").is_symlink(),"wrong repo")
    require(profile==root/"data/io.github.flowforever.gitdesktop" and profile.resolve(strict=True)==profile,"wrong profile")
    require(os.environ.get("HOME")==str(root/"home") and os.environ.get("XDG_DATA_HOME")==str(root/"data") and os.environ.get("GIT_ALLOW_PROTOCOL")=="file" and os.environ.get("GIT_CONFIG_NOSYSTEM")=="1" and os.environ.get("GIT_CONFIG_GLOBAL")==str(root/"gitconfig"),"wrong isolation")
    require(not any(os.getenv(k) for k in ("GIT_DIR","GIT_WORK_TREE","GIT_COMMON_DIR","GIT_INDEX_FILE","GIT_OBJECT_DIRECTORY","GIT_ALTERNATE_OBJECT_DIRECTORIES")),"Git scope override")
    return root,repo,profile,case
def git(repo,*args):
    require("--seed" in sys.argv or args[0] in ("rev-parse","ls-files","status","for-each-ref","remote","blame"),"post-launch Git mutation")
    r=subprocess.run(["git","--no-optional-locks","-C",str(repo),*args],capture_output=True,timeout=20)
    require(r.returncode==0,"fixture Git failed")
    return r.stdout.decode("utf-8")
def snapshot(repo):
    return [git(repo,*a) for a in [("rev-parse","HEAD"),("ls-files","--stage"),("status","--porcelain=v1"),("for-each-ref","--format=%(refname) %(objectname)"),("remote",)]]
def newtext(p,s):
    with p.open("x",encoding="utf-8") as f:f.write(s)
def task(id,name,scope):
    return dict(id=id,name=name,description="Synthetic read only argv",interpreter="python",source={"kind":"file","path":"scripts/inspect.py"},args="--preview",argDocs=[],confirmBeforeRun=True,scope=str(scope),runConfirmedIn=[])
def seed(root,repo,profile,case):
    require(not git(repo,"remote") and not git(repo,"status","--porcelain=v1"),"wrong seed state")
    if case=="int-tasks":
        (repo/"scripts").mkdir()
        script = "import json,os,sys\nfrom pathlib import Path\nROOT=Path("+repr(str(root))+")\nREPO=ROOT/'FixtureRepo'\nassert ROOT.resolve(strict=True)==ROOT and Path(__file__).resolve(strict=True)==REPO/'scripts/inspect.py' and Path.cwd().resolve()==REPO\nexpected="+repr(ARGV)+"\nok=sys.argv[1:]==expected\nwith (ROOT/'int003-task-receipt.json').open('x',encoding='utf-8') as f:json.dump({'cwd':str(REPO),'argv':expected if ok else [],'ok':ok,'pid':os.getpid()},f)\nif not ok:sys.exit(76)\nprint('Fixture task finished',flush=True)\nsys.exit(7)\n"
        compile(script,"synthetic-fixture","exec")
        newtext(repo/"scripts/inspect.py",script)
        git(repo,"add","--","scripts/inspect.py");git(repo,"commit","-m","Task fixture")
        other=root/"FixtureForeign";other.mkdir()
        git(other,"init","-b","main")
        newtext(profile/"scripts.json",json.dumps({"config":{"schemaVersion":1,"enabled":True,"tasks":[task("fixture-task","Fixture task",repo),task("foreign-task","Foreign task",other)]}}))
    else:
        (repo/"src").mkdir()
        newtext(repo/"src/fixture.ts","const first = true;\n// TODO: Fixture inspect state\n// FIXME(me): Fixture preserve exact source\nconst prose = 'TODO here is prose';\n")
        newtext(repo/"src/other.ts","// BUG: Fixture another source\n")
        git(repo,"add","--","src/fixture.ts","src/other.ts");git(repo,"commit","-m","TODO fixture")
        newtext(repo/"src/untracked.ts","// TODO: Fixture untracked note\n")
def driver():
    spec=importlib.util.spec_from_file_location("external_ui","/ui-driver.py");mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);return mod.ExternalUIDriver.from_env()
def until(p,msg,timeout=25):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        try:
            x=p()
            if x:return x
        except (FileNotFoundError,json.JSONDecodeError):pass
        time.sleep(.25)
    raise RuntimeError(msg)
def open_tool(d,name):
    d.open_repositories();d.expect_repositories_surface();d.expect_text("1 visible");d.click_text("FixtureRepo");d.expect_text("Changes");d.click_text("Tools");d.click_text(name)
def unchanged(d,repo,before):
    d.verify();require(snapshot(repo)==before,"actual Git fixture changed")
def tasks(d,root,repo,profile,before):
    p=profile/"scripts.json";receipt=root/"int003-task-receipt.json"
    original=p.read_bytes();initial=json.loads(original)["config"]["tasks"]
    require(not receipt.exists() and not receipt.is_symlink(),"unexpected receipt")
    open_tool(d,"Tasks")
    d.click_text("Other repositories");d.expect_text("Foreign task")
    d.click_text("Fixture task");d.expect_text("Arguments");d.expect_text("Synthetic read only argv")
    require(not receipt.exists() and p.read_bytes()==original,"task launched or config changed before confirm")
    d.click_text("Cancel");d.expect_text("Fixture task")
    require(not receipt.exists() and p.read_bytes()==original,"task cancellation changed receipt/config")
    unchanged(d,repo,before)
    d.record("GE-INT-003","actual released Tasks cancel leaves exact script unexecuted and config/Git unchanged",{"partialCase":True,"foreignTaskVisible":True,"noClaimDisabledA11y":True})
    d.click_text("Fixture task");d.expect_text("Arguments")
    d.keys("ctrl+a");d.type_text('--label "hello world" | $FIXTURE');d.expect_text("hello world")
    require(not receipt.exists(),"task launched before explicit Enter")
    d.keys("Return")
    row=until(lambda:json.loads(receipt.read_text()) if receipt.is_file() and not receipt.is_symlink() else None,"actual task receipt absent")
    require(row=={"cwd":str(repo),"argv":ARGV,"ok":True,"pid":row["pid"]} and type(row["pid"]) is int and row["pid"]>0,"wrong actual process receipt")
    d.expect_text("Fixture task finished");d.expect_text("Exited · 7")
    identity=git(repo,"rev-parse","--path-format=absolute","--git-common-dir").strip()
    def persisted():
        now=json.loads(p.read_text())["config"];items=now["tasks"]
        require(now["schemaVersion"]==1 and now["enabled"] is True and len(items)==2 and items[1]==initial[1],"foreign task/config changed")
        a=items[0];keys={str(repo),identity}
        require(a["scope"] in keys and {k:v for k,v in a.items() if k not in ("scope","runConfirmedIn")}=={k:v for k,v in initial[0].items() if k not in ("scope","runConfirmedIn")},"saved task changed")
        return a["runConfirmedIn"] if len(a["runConfirmedIn"])==1 and a["runConfirmedIn"][0] in keys else None
    confirmed=until(persisted,"actual task confirmation was not persisted")
    unchanged(d,repo,before)
    d.record("GE-INT-003","actual released task explicit keyboard confirmation runs exact literal argv and cwd once, exit 7, retains default argv",{"receipt":row,"confirmedRepo":confirmed,"partialCase":True})
def todos(d,root,repo,profile,before):
    open_tool(d,"Code TODOs")
    for marker in ("Fixture inspect state","Fixture preserve exact source","Fixture another source","Fixture untracked note"):d.expect_text(marker)
    d.record("GE-INT-004","actual released TODO scanner displays four synthetic tracked and untracked comments",{"partialCase":True,"noClaimExactAbsenceOrFilter":True})
    d.click_text("Fixture inspect state");d.expect_text("Added by GitEverything Test")
    line=git(repo,"blame","--line-porcelain","-L","2,2","--","src/fixture.ts")
    require("author GitEverything Test\n" in line and "\t// TODO: Fixture inspect state\n" in line,"wrong independent blame source")
    d.expect_text("const first = true;")
    unchanged(d,repo,before)
    d.record("GE-INT-004","actual released TODO detail resolves exact source and real Git blame author",{"head":before[0].strip(),"path":"src/fixture.ts","line":2,"partialCase":True})
def main():
    root,repo,profile,case=paths()
    if sys.argv[1:]==["--seed"]:seed(root,repo,profile,case);return
    require(not sys.argv[1:],"unknown args")
    d=driver();before=snapshot(repo);require(not before[-1],"unexpected remote")
    (tasks if case=="int-tasks" else todos)(d,root,repo,profile,before)
if __name__=="__main__":main()
