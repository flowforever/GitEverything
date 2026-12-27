"""Signed 0.15.111 Linux external UI Git scenarios.

Mounted read-only as /case.py by the disposable package-only runner. No app
build, embedded WebDriver, JavaScript/DOM, production data or external remote.
Before launch only, seed exact synthetic Git fixture(s). Every tested mutation
after launch comes from the real visible application; independent Git reads
record exact outcomes. Partial journeys are explicitly identified.
"""
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

SCENARIOS = {"GE-GIT-001", "GE-GIT-002", "GE-GIT-003", "GE-GIT-004", "GE-WT-001", "GE-WT-002", "GE-WT-003", "GE-REP-001", "GE-GIT-002-push", "GE-GIT-002-conflict", "GE-GIT-003-overlap", "GE-REP-001-clone", "GE-REP-001-picker", "GE-REP-002", "GE-REP-006", "GE-GIT-003-detached", "GE-WT-002-remove"}
BASE = b"base\n"
CHANGED = b"base\nchanged\n"
FILE = "e2e-file.txt"
BRANCH = "FixtureWorktree"


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def paths():
    require(os.environ.get("GE_PACKAGED_CONTAINER") == "offline-fixture", "Offline hosted fixture only")
    root = Path(os.environ["GE_UI_ROOT"])
    repo = Path(os.environ["GE_UI_REPO"])
    profile = Path(os.environ["GE_UI_PROFILE"])
    require(root.resolve(strict=True) == root and root.parent == Path("/tmp") and re.fullmatch(r"ge-packaged-ui\.[A-Za-z0-9]{6}", root.name) is not None, "Unexpected exact fixture root")
    require(repo.resolve(strict=True) == repo and root in repo.parents and (repo / ".git").is_dir(), "Unexpected primary fixture checkout")
    require(profile.resolve(strict=True) == profile and root in profile.parents, "Unexpected fixture profile")
    require(os.environ.get("GIT_ALLOW_PROTOCOL") == "file" and os.environ.get("GIT_CONFIG_NOSYSTEM") == "1" and os.environ.get("GIT_CONFIG_GLOBAL") == str(root/"gitconfig") and (root/"gitconfig").is_file() and not (root/"gitconfig").is_symlink(), "Git isolation missing")
    for k in ["GIT_DIR","GIT_WORK_TREE","GIT_COMMON_DIR","GIT_INDEX_FILE","GIT_OBJECT_DIRECTORY","GIT_ALTERNATE_OBJECT_DIRECTORIES"]:
        require(not os.environ.get(k), "Unsafe Git scope override "+k)
    require(os.environ["GE_UI_CASE"] in SCENARIOS, "Unknown exact packaged case")
    return root, repo, profile


def git(repo, *args, mutate=False):
    # Writes only before app launch via explicit fixture seed. No blanket Git
    # execution after launch; readers never create commits, refs or files.
    reads = {"rev-parse","status","ls-files","diff","log","show","branch","remote","stash","worktree","ls-tree","for-each-ref","rev-list"}
    require(mutate or (args[0] in reads and not (args[0]=="stash" and args[1]!="list") and not (args[0]=="worktree" and args[1]!="list") and not (args[0]=="branch" and args[1:]!=("--show-current",)) and not (args[0]=="remote" and args[1:] not in ((),("get-url","origin"),))), "Reader attempted a mutation")
    r=subprocess.run(["git","--no-optional-locks","-C",str(repo),*args],capture_output=True,timeout=20)
    require(r.returncode==0,"Git failed: "+r.stderr.decode(errors="replace"))
    return r.stdout


def write_fixture(repo,*args):
    require("--seed" in sys.argv,"Fixture mutation forbidden after app launch")
    return git(repo,*args,mutate=True)


def init_repo(repo):
    repo.mkdir(mode=0o700)
    write_fixture(repo,"init","-b","main")
    write_fixture(repo,"config","user.name","GitEverything Test")
    write_fixture(repo,"config","user.email","test@example.invalid")
    write_fixture(repo,"config","commit.gpgsign","false")


def seed_tracked(repo, timestamp=None):
    require(not (repo/FILE).exists() and not git(repo,"remote"),"Unexpected existing fixture file/remote")
    for k,v in (("user.name","GitEverything Test"),("user.email","test@example.invalid"),("commit.gpgsign","false")):
        write_fixture(repo,"config",k,v)
    (repo/FILE).write_bytes(BASE)
    write_fixture(repo,"add","--",FILE)
    if timestamp is None:
        write_fixture(repo,"commit","-m","fixture tracked baseline")
    else:
        # Exact synthetic dates only, before app launch.
        previous={k:os.environ.get(k) for k in ("GIT_AUTHOR_DATE","GIT_COMMITTER_DATE")}
        try:
            os.environ["GIT_AUTHOR_DATE"]=timestamp
            os.environ["GIT_COMMITTER_DATE"]=timestamp
            write_fixture(repo,"commit","-m","fixture tracked baseline")
        finally:
            for k,value in previous.items():
                if value is None:os.environ.pop(k,None)
                else:os.environ[k]=value


def register_fixture(profile,repo,name):
    p=profile/"settings.json"
    require(p.is_file() and not p.is_symlink(),"Launcher did not seed exact profile settings")
    j=json.loads(p.read_text())
    recent=j["settings"]["recentRepos"]
    require(not any(x["path"]==str(repo) for x in recent),"Duplicate fixture checkout")
    recent.append({"name":name,"path":str(repo),"lastOpenedAt":"2026-12-25T00:00:00Z"})
    p.write_text(json.dumps(j))


def seed(case,root,repo,profile):
    seed_tracked(repo,"2020-01-01T12:00:00Z" if case=="GE-WT-002" else None)
    if case in ("GE-GIT-001","GE-GIT-003","GE-GIT-004"):
        (repo/FILE).write_bytes(CHANGED)
        if case=="GE-GIT-003":
            write_fixture(repo,"branch","FixtureBranch")
    elif case=="GE-GIT-002":
        bare=root/"FixtureRemote.git"
        bare.mkdir(mode=0o700)
        write_fixture(bare,"init","--bare","-b","main")
        url=bare.as_uri()
        write_fixture(repo,"remote","add","origin",url)
        write_fixture(repo,"push","-u","origin","main")
        peer=root/"FixturePeer"
        # All clone/remote activity is local file-only synthetic fixture setup.
        write_fixture(root,"clone","--branch","main",url,str(peer))
        write_fixture(peer,"config","user.name","GitEverything Test")
        write_fixture(peer,"config","user.email","test@example.invalid")
        write_fixture(peer,"config","commit.gpgsign","false")
        (peer/"incoming.txt").write_bytes(b"synthetic remote incoming\n")
        write_fixture(peer,"add","--","incoming.txt")
        write_fixture(peer,"commit","-m","fixture remote incoming")
        write_fixture(peer,"push","origin","main")
    elif case in ("GE-GIT-002-push", "GE-GIT-002-conflict", "GE-REP-001-clone"):
        bare=root/"FixtureRemote.git"
        bare.mkdir(mode=0o700)
        write_fixture(bare,"init","--bare","-b","main")
        url=bare.as_uri()
        write_fixture(repo,"remote","add","origin",url)
        write_fixture(repo,"push","-u","origin","main")
        if case=="GE-GIT-002-push":
            (repo/FILE).write_bytes(CHANGED)
            write_fixture(repo,"add","--",FILE)
            write_fixture(repo,"commit","-m","fixture local outgoing")
        elif case=="GE-GIT-002-conflict":
            peer=root/"FixturePeer"
            write_fixture(root,"clone","--branch","main",url,str(peer))
            for k,v in (("user.name","GitEverything Test"),("user.email","test@example.invalid"),("commit.gpgsign","false")):
                write_fixture(peer,"config",k,v)
            (peer/FILE).write_bytes(b"remote overlap\n")
            write_fixture(peer,"add","--",FILE)
            write_fixture(peer,"commit","-m","fixture remote overlap")
            write_fixture(peer,"push","origin","main")
            (repo/FILE).write_bytes(CHANGED)
        else:
            (root/"FixtureCloneDest").mkdir(mode=0o700)
    elif case=="GE-GIT-003-detached":
        (repo/FILE).write_bytes(CHANGED)
        write_fixture(repo,"add","--",FILE)
        write_fixture(repo,"commit","-m","fixture newer head")
    elif case=="GE-GIT-003-overlap":
        write_fixture(repo,"checkout","-b","FixtureOverlap")
        (repo/FILE).write_bytes(b"other branch overlap\n")
        write_fixture(repo,"add","--",FILE)
        write_fixture(repo,"commit","-m","fixture conflicting branch")
        write_fixture(repo,"checkout","main")
        (repo/FILE).write_bytes(CHANGED)
    elif case=="GE-REP-001-picker":
        second=root/"FixturePickerRepo"
        init_repo(second)
        seed_tracked(second)
        (root/"FixtureNotRepo").mkdir(mode=0o700)
    elif case=="GE-REP-002":
        scan=root/"FixtureScanParent"
        scan.mkdir(mode=0o700)
        first=scan/"FixtureScanAlpha"
        init_repo(first)
        seed_tracked(first)
        nested=first/"FixtureScanNested"
        init_repo(nested)
        seed_tracked(nested)
        write_fixture(first,"worktree","add","-b",BRANCH,str(scan/"FixtureScanLinked"),"main")
        bare=scan/"FixtureScanBare.git"
        bare.mkdir(mode=0o700)
        write_fixture(bare,"init","--bare","-b","main")
        (scan/"FixtureScanNotRepo").mkdir(mode=0o700)
    elif case=="GE-WT-003":
        # Clean at launch. External synthetic editor writes after actual
        # Changes is visible; no claim agent/session events are present.
        pass
    elif case in ("GE-WT-001","GE-WT-002","GE-WT-002-remove"):
        second=root/"FixtureBeta"
        init_repo(second)
        seed_tracked(second,"2021-01-01T12:00:00Z" if case=="GE-WT-002" else None)
        register_fixture(profile,second,"FixtureBeta")
        if case in ("GE-WT-002","GE-WT-002-remove"):
            for primary,name in ((repo,"FixtureLinkedAlpha"),(second,"FixtureLinkedBeta")):
                write_fixture(primary,"worktree","add","-b",BRANCH,str(root/name),"main")
            if case=="GE-WT-002-remove":
                (root/"FixtureLinkedAlpha"/FILE).write_bytes(CHANGED)


def wait_for(predicate,label,timeout=35):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        result=predicate()
        if result:
            return result
        time.sleep(.25)
    raise RuntimeError("Timed out actual Git: "+label)


def head(repo):return git(repo,"rev-parse","HEAD").decode().strip()
def branch(repo):return git(repo,"branch","--show-current").decode().strip()
def index(repo):return git(repo,"ls-files","--stage").decode().strip()
def status(repo):return git(repo,"status","--porcelain=v1").decode().strip()
def refs(repo):return git(repo,"for-each-ref","--format=%(refname) %(objectname)")
def stash(repo):return git(repo,"stash","list","--format=%H").decode().splitlines()


def state(repo):
    return {"head":head(repo),"branch":branch(repo),"index":index(repo),
            "refs":refs(repo).decode(),"status":status(repo),
            "file":(repo/FILE).read_bytes().hex(),"stashes":stash(repo)}


def expect_primary(repo,original,dirty):
    require(head(repo)==original["head"] and branch(repo)=="main" and index(repo)==original["index"],"Fixture HEAD/branch/index changed")
    require((repo/FILE).read_bytes()==(CHANGED if dirty else BASE),"Fixture working file differs")
    require(status(repo)==("M "+FILE if dirty else ""),"Fixture status differs")
    require(not git(repo,"remote"),"Unexpected remote")


def open_repo(ui,name):
    ui.open_repositories()
    ui.expect_repositories_surface()
    ui.click_text(name)
    ui.expect_text("Changes")
    ui.screenshot("selected-repo-"+name)


def git_commit(ui,repo):
    original=state(repo)
    require(original["status"]=="M "+FILE and original["stashes"]==[] and original["branch"]=="main","Unexpected dirty baseline")
    ui.expect_text("Stage all")
    ui.click_text("Stage all")
    wait_for(lambda:git(repo,"show",":"+FILE)==CHANGED and status(repo)=="M  "+FILE,"Stage exact file")
    staged=index(repo)
    require(head(repo)==original["head"] and branch(repo)=="main" and (repo/FILE).read_bytes()==CHANGED and refs(repo).decode()==original["refs"],"Stage modified protected files/refs")
    ui.expect_text("Unstage all")
    ui.screenshot("stage-index-exact")
    ui.record("GE-GIT-001","actual released GUI Stage all with one exact modified file updates index only",{"head":head(repo),"index":staged,"workingBytesUnchanged":True,"refsUnchanged":True})
    ui.click_text("Unstage all")
    wait_for(lambda:index(repo)==original["index"] and status(repo)=="M "+FILE,"Unstage exact file")
    require(state(repo)==original,"Unstage did not restore exact initial dirty state")
    ui.expect_text("Stage all")
    ui.record("GE-GIT-001","actual released GUI Unstage restores exact original index and preserves dirty file/HEAD",{"head":head(repo),"index":index(repo),"workingBytesUnchanged":True})
    ui.click_text("Stage all")
    wait_for(lambda:index(repo)==staged and status(repo)=="M  "+FILE,"Restage exact file")
    # 1 staged file is text inside the actual disclosure button; avoids an
    # ambiguous bare Commit OCR word in the rest of the window.
    ui.click_text("1 staged file")
    ui.click_text("Commit title")
    message="Released GUI commit fixture"
    ui.type_text(message)
    ui.expect_text(message)
    ui.expect_text("Commit (1) to main")
    ui.screenshot("commit-draft-exact")
    require(head(repo)==original["head"] and index(repo)==staged and (repo/FILE).read_bytes()==CHANGED,"Draft unexpectedly changed repo")
    ui.click_text("Commit (1) to main")
    new=wait_for(lambda:head(repo) if head(repo)!=original["head"] else None,"GUI commit")
    require(git(repo,"rev-list","--parents","-n1",new).decode().split()==[new,original["head"]],"Unexpected commit parent/history")
    require(git(repo,"log","-1","--format=%s").decode().strip()==message,"Wrong actual message")
    require(git(repo,"show",new+":"+FILE)==CHANGED,"Wrong actual committed bytes")
    require(index(repo)==staged and status(repo)=="" and branch(repo)=="main","Wrong final index/branch/status")
    require((repo/FILE).read_bytes()==CHANGED and not git(repo,"remote"),"Unexpected working bytes/remote")
    tree=git(repo,"ls-tree","-r",new).decode().strip()
    mode,oid,stage_path=staged.split(maxsplit=2)
    require(stage_path=="0\t"+FILE and tree==mode+" blob "+oid+"\t"+FILE,"Committed tree is not exact staged index")
    if hasattr(ui,"git_checkpoint"):
        ui.git_checkpoint("commit",{"oldHead":original["head"],"newHead":new,"tree":tree,
            "index":index(repo),"status":status(repo),"commitMessage":message,"state":state(repo)})
    ui.expect_text("No local changes")
    ui.screenshot("commit-clean-exact")
    ui.record("GE-GIT-001","actual released GUI Commit exact parent, message, staged object, sole path, clean index and working bytes",{"oldHead":original["head"],"newHead":new,"tree":git(repo,"rev-parse",new+"^{tree}").decode().strip(),"stagedIndex":staged,"commitMessage":message,"workingBytesUnchanged":True,"singleCommit":True})


def git_branch(ui,repo):
    original=state(repo)
    require(original["status"]=="M "+FILE and original["branch"]=="main","Unexpected branch dirty fixture")
    target="FixtureBranch"
    require(git(repo,"rev-parse","refs/heads/"+target).decode().strip()==original["head"],"Wrong fixture branch start")
    def select(from_branch,to):
        ui.click_text(from_branch)
        ui.click_text(to)
    select("main",target)
    ui.expect_text("You have changes in progress")
    ui.screenshot("dirty-branch-confirm")
    require(state(repo)==original,"Branch changed before confirmation")
    ui.click_text("Cancel")
    require(state(repo)==original,"Branch cancellation changed exact dirty state")
    ui.expect_text("Stage all")
    ui.record("GE-GIT-003","actual released GUI dirty checkout cancellation preserves branch HEAD index and tracked bytes",{"branch":"main","head":head(repo),"partialCase":True})
    select("main",target)
    ui.expect_text("You have changes in progress")
    ui.click_text("Bring changes")
    wait_for(lambda:branch(repo)==target,"same-head Bring changes")
    require(head(repo)==original["head"] and index(repo)==original["index"] and (repo/FILE).read_bytes()==CHANGED and not stash(repo),"Bring changed protected Git state")
    ui.expect_text("Stage all")
    select(target,"main")
    ui.expect_text("You have changes in progress")
    ui.click_text("Bring changes")
    wait_for(lambda:branch(repo)=="main","return main with dirty bytes")
    require(state(repo)==original,"Roundtrip branch data changed")
    ui.screenshot("branch-bring-return")
    ui.record("GE-GIT-003","actual released GUI same-head Bring changes switches and restores branch without losing tracked bytes or stashing",{"head":head(repo),"partialCase":True,"remainingGap":"detached checkout and overlapping branch refusal still required"})


def origin_head_target(repo):
    # The exact synthetic fixture can acquire an origin/HEAD symbolic alias
    # on modern Git fetch. Never accept a direct ref or an arbitrary alias.
    q=subprocess.run(["git","--no-optional-locks","-C",str(repo),"symbolic-ref","--quiet","refs/remotes/origin/HEAD"],capture_output=True,timeout=10)
    require(q.returncode in (0,1),"Unable to observe exact symbolic tracking alias")
    return q.stdout.decode().strip() if q.returncode==0 else None


def exact_fetch_transition(before,after,old,new,before_alias,after_alias,bare_before,bare_after):
    oldrow=f"refs/remotes/origin/main {old}"
    newrow=f"refs/remotes/origin/main {new}"
    rows=before["refs"].splitlines()
    require(rows.count(oldrow)==1 and all(r.startswith(("refs/heads/main ","refs/remotes/origin/main ","refs/remotes/origin/HEAD ")) for r in rows),"Unexpected pre-Fetch refs")
    oldalias=f"refs/remotes/origin/HEAD {old}"; newalias=f"refs/remotes/origin/HEAD {new}"
    require(before_alias in (None,"refs/remotes/origin/main") and ((oldalias in rows)==(before_alias is not None)),"Invalid pre-Fetch symbolic alias")
    require(after_alias in (None,"refs/remotes/origin/main") and not (before_alias and not after_alias),"Unexpected/missing symbolic tracking alias")
    expected=[newrow if r==oldrow else newalias if r==oldalias else r for r in rows]
    if after_alias and not before_alias:expected.append(newalias)
    require(after=={**before,"refs":"".join(r+"\n" for r in sorted(expected))} and bare_before==bare_after,"Fetch changed local state, unexpected refs or bare remote")


def observe_fetch(ui,kind,before,after,old,new,before_alias,after_alias,bare_before,bare_after):
    if hasattr(ui,"git_observation"):
        ui.git_observation(kind,{"before":before,"after":after,"oldTracking":old,"newTracking":new,
            "beforeOriginHeadTarget":before_alias,"afterOriginHeadTarget":after_alias,
            "bareBefore":bare_before.decode(),"bareAfter":bare_after.decode()})


def git_sync(ui,root,repo):
    bare=exact_remote(root,repo)
    bare_before=refs(bare)
    before=state(repo)
    require(before["status"]=="" and before["branch"]=="main","Unexpected sync fixture state")
    remote=head(bare)
    tracking=git(repo,"rev-parse","refs/remotes/origin/main").decode().strip()
    require(tracking==before["head"] and remote!=tracking,"Incoming exact remote SHA not established")
    before_alias=origin_head_target(repo)
    ui.click_text("Fetch")
    wait_for(lambda:git(repo,"rev-parse","refs/remotes/origin/main").decode().strip()==remote,"actual remote tracking Fetch")
    after_fetch=state(repo);after_alias=origin_head_target(repo);bare_after=refs(bare)
    observe_fetch(ui,"fetch-unverified",before,after_fetch,tracking,remote,before_alias,after_alias,bare_before,bare_after)
    exact_fetch_transition(before,after_fetch,tracking,remote,before_alias,after_alias,bare_before,bare_after)
    require(head(bare)==remote,"Fetch changed bare remote HEAD")
    if hasattr(ui,"git_checkpoint"):ui.git_checkpoint("fetch",{"before":before,"after":after_fetch,"bareRefs":bare_before.decode(),"remote":remote})
    ui.screenshot("actual-fetch-exact")
    ui.record("GE-GIT-002","actual released GUI Fetch advances exact isolated local file remote tracking ref without modifying local HEAD/index/bytes",{"old":tracking,"new":remote,"remote":bare.as_uri(),"partialCase":True})
    ui.click_text("Pull 1")
    wait_for(lambda:head(repo)==remote,"actual fast-forward pull")
    require(branch(repo)=="main" and status(repo)=="" and (repo/"incoming.txt").read_bytes()==b"synthetic remote incoming\n" and (repo/FILE).read_bytes()==BASE,"Pull exact branch/content mismatch")
    require(head(bare)==remote and refs(bare)==bare_before and state(repo)["refs"]==after_fetch["refs"].replace("refs/heads/main "+before["head"]+"\n","refs/heads/main "+remote+"\n"),"Pull changed bare remote or unintended local refs")
    if hasattr(ui,"git_checkpoint"):ui.git_checkpoint("pull",{"after":state(repo),"bareRefs":refs(bare).decode(),"remote":remote})
    if hasattr(ui,"_changes_only_clean"):ui._changes_only_clean()
    else:ui.expect_text("No local changes")
    ui.record("GE-GIT-002","actual released GUI fast-forward Pull reaches exact isolated remote SHA and incoming bytes",{"head":remote,"partialCase":True,"remainingGap":"Push, offline, conflict and refusal still require independent actual checks"})


def external_watcher(ui,root,repo):
    before=state(repo)
    require(before["status"]=="" and before["branch"]=="main","Unexpected watcher fixture")
    ui.expect_text("No local changes")
    # This is an external synthetic editor action, not an app mutation or AI
    # hook simulation. Never write app state or claim agent attribution.
    require((repo/FILE).resolve()==repo/FILE and root in repo.parents,"Synthetic file outside owned fixture")
    (repo/FILE).write_bytes(CHANGED)
    ui.expect_text(FILE)
    ui.expect_text("Stage all")
    require(status(repo)=="M "+FILE and head(repo)==before["head"] and index(repo)==before["index"],"Watcher unexpectedly mutated fixture")
    ui.screenshot("external-editor-change-visible")
    ui.record("GE-WT-003","actual released Changes UI observes external synthetic tracked edit without altering index or HEAD",{"path":FILE,"partialCase":True,"remainingGap":"actual agent hook/session, multi-file Follow Latest and observation pause not tested"})

def stash_action(ui,label,title):
    ui.click_text("main")
    ui.click_text(label)
    ui.expect_text(title)


def git_stash(ui,repo):
    original=state(repo)
    stash_action(ui,"Stash all changes…","Stash all changes?")
    ui.click_text("Cancel")
    require(state(repo)==original,"Cancelled Stash altered state")
    ui.expect_text("Stage all")
    stash_action(ui,"Stash all changes…","Stash all changes?")
    require(state(repo)==original,"Stash changed before confirmation")
    ui.click_text("Stash changes")
    sh=wait_for(lambda:stash(repo)[0] if len(stash(repo))==1 and status(repo)=="" else None,"Stash exact tracked content")
    expect_primary(repo,original,False)
    require(git(repo,"rev-parse",sh+"^1").decode().strip()==original["head"] and git(repo,"show",sh+":"+FILE)==CHANGED,"Wrong stash object")
    ui.expect_text("No local changes")
    ui.record("GE-GIT-004","actual released GUI Stash cancel preserves exact state then confirmed Stash records exact content/parent and cleans checkout",{"stash":sh,"head":head(repo),"cancelPreserved":True,"indexUnchanged":True,"partialCase":True})
    stash_action(ui,"View stashes (1)…","Stashes")
    # Only one exact stash object exists; actual visible selected detail must
    # enable Apply/Pop. No private stash identity or synthetic row state.
    ui.click_text("stash@{0}")
    ui.click_text("Apply")
    ui.expect_text("Apply stash@{0}?")
    ui.click_text("Apply stash")
    wait_for(lambda:(repo/FILE).read_bytes()==CHANGED and stash(repo)==[sh],"Apply exact stash")
    expect_primary(repo,original,True)
    ui.record("GE-GIT-004","actual released GUI Apply restores exact tracked content and keeps sole stash object",{"stash":sh,"partialCase":True})
    ui.keys("Escape")
    ui.expect_text("Stage all")
    stash_action(ui,"Discard all changes…","Discard all changes?")
    ui.click_text("Cancel")
    expect_primary(repo,original,True)
    require(stash(repo)==[sh],"Cancel discarded stash")
    stash_action(ui,"Discard all changes…","Discard all changes?")
    ui.click_text("Discard all")
    wait_for(lambda:status(repo)=="" and stash(repo)==[sh],"confirmed tracked discard")
    expect_primary(repo,original,False)
    ui.expect_text("No local changes")
    stash_action(ui,"View stashes (1)…","Stashes")
    ui.click_text("stash@{0}")
    ui.click_text("Pop")
    ui.expect_text("Pop stash@{0}?")
    ui.click_text("Pop stash")
    wait_for(lambda:stash(repo)==[] and (repo/FILE).read_bytes()==CHANGED,"Pop exact sole stash")
    expect_primary(repo,original,True)
    ui.screenshot("stash-pop-exact")
    ui.record("GE-GIT-004","actual released GUI Discard cancel and confirm preserve stash; Pop restores exact bytes and removes sole object",{"stash":sh,"head":head(repo),"partialCase":True,"remainingGap":"multiple stash refusal/conflict not tested by this journey"})


def create_linked(ui,root,primary,name):
    original=state(primary)
    require(original["status"]=="" and original["branch"]=="main","Primary must be clean")
    linked=root/name
    require(not linked.exists() and not linked.is_symlink(),"Linked destination already exists")
    ui.click_text("Worktrees",region=ui.navigation_region())
    ui.click_text("New worktree")
    ui.expect_text("Branch name")
    # Explicit label association selects the actual textbox without guessed offsets.
    ui.click_text("Branch name")
    ui.keys("ctrl+a")
    ui.type_text(BRANCH)
    ui.expect_text(BRANCH)
    ui.click_text("Folder")
    ui.keys("ctrl+a")
    ui.type_text(str(linked))
    ui.expect_text(str(linked))
    ui.expect_text("Based on")
    ui.screenshot("worktree-create-"+name)
    require(state(primary)==original and not linked.exists(),"Worktree changed before Create")
    ui.click_text("Create worktree")
    wait_for(lambda:(linked/".git").is_file(),"actual linked worktree "+name)
    common=git(linked,"rev-parse","--path-format=absolute","--git-common-dir").decode().strip()
    require(Path(common).resolve()==(primary/".git").resolve(),"Created linked checkout has wrong common Git dir")
    require(head(linked)==original["head"] and branch(linked)==BRANCH and status(linked)=="" and index(linked)==original["index"],"Wrong linked SHA/branch/index")
    require(head(primary)==original["head"] and branch(primary)=="main" and status(primary)=="" and index(primary)==original["index"],"Primary modified")
    if hasattr(ui,"git_checkpoint"):
        ui.git_checkpoint("worktree-"+name,{"primary":str(primary),"linked":str(linked),
            "gitCommonDir":common,"expectedPrimaryHead":original["head"],
            "primaryState":state(primary),"linkedState":state(linked)})
    exact_open=hasattr(ui,"open_linked_exact")
    if exact_open:
        post_create=(state(primary),state(linked))
        ui.open_linked_exact(name,primary,linked)
        require((state(primary),state(linked))==post_create,"Opening linked checkout altered exact Git state")
        # Distinct stable fixture labels fix the observed #92 report collision.
        ui.record("GE-WT-001","actual released GUI creates and opens exact linked Changes: "+name,{"primary":str(primary),"linked":str(linked),"head":head(linked),"branch":BRANCH,"gitCommonDir":common,"selectedExactLinkedTab":True,"cleanChanges":True,"gitStateUnchangedOnOpen":True,"partialCase":True})
    else:
        ui.expect_text(name)
        ui.record("GE-WT-001","actual released GUI creates independent linked checkout with exact branch, common Git dir, HEAD/index and unchanged primary",{"primary":str(primary),"linked":str(linked),"head":head(linked),"branch":BRANCH,"gitCommonDir":common,"partialCase":True})
    return linked


def worktree_create(ui,root,repo):
    first=create_linked(ui,root,repo,"FixtureLinkedAlpha")
    open_repo(ui,"FixtureBeta")
    second=create_linked(ui,root,root/"FixtureBeta","FixtureLinkedBeta")
    require(git(first,"rev-parse","--absolute-git-dir")!=git(second,"rev-parse","--absolute-git-dir"),"Same-name linked Git dir conflated")
    if hasattr(ui,"switch_linked_exact"):
        paths=(repo,first,root/"FixtureBeta",second)
        before=tuple(state(p) for p in paths)
        for name in ("FixtureLinkedAlpha","FixtureLinkedBeta"):
            ui.switch_linked_exact(name)
            require(tuple(state(p) for p in paths)==before,"Cross-repo linked selection changed Git state")
        ui.record("GE-WT-001","actual released GUI switches exact same-name linked Changes across independent repositories",{"first":str(first),"second":str(second),"sameBranch":BRANCH,"differentGitDirs":True,"selectedExactLinkedTabs":True,"cleanChanges":True,"fourGitStatesUnchanged":True,"partialCase":True})
    else:
        ui.record("GE-WT-001","actual released GUI same-name linked Worktree creation in two independent repos",{"first":str(first),"second":str(second),"sameBranch":BRANCH,"differentGitDirs":True,"partialCase":True,"remainingGap":"exact transit to each linked changes tab needs external UI row identity"})


def worktree_inventory(ui,root,repo):
    first=root/"FixtureLinkedAlpha"; second=root/"FixtureLinkedBeta"
    before=[state(repo),state(root/"FixtureBeta"),state(first),state(second)]
    ui.open_repositories()
    ui.expect_text("Local repositories")
    ui.click_text("Manage")
    ui.expect_text("Showing 2 of 2 linked worktrees")
    ui.expect_text("Newest HEAD first")
    first_row=ui.expect_text(repo.name)
    second_row=ui.expect_text("FixtureBeta")
    require(second_row[1]<first_row[1],"Newest HEAD first does not display newer exact owner first")
    ui.screenshot("global-linked-exact-newest-two")
    require([state(repo),state(root/"FixtureBeta"),state(first),state(second)]==before,"Read-only manager changed Git fixtures")
    ui.click_text("Newest HEAD first")
    ui.keys("Down","Return")
    ui.expect_text("Oldest HEAD first")
    first_row=ui.expect_text(repo.name)
    second_row=ui.expect_text("FixtureBeta")
    require(first_row[1]<second_row[1],"Oldest HEAD first does not display older exact owner first")
    ui.screenshot("global-linked-exact-oldest-two")
    ui.record("GE-WT-002","actual released global manager shows two independent linked rows excluding primary checkouts and changes exact owner order with real sort selection",{"first":str(first),"second":str(second),"headFirst":head(first),"headSecond":head(second),"partialCase":True})
    ui.click_text("Search repo, branch or path")
    ui.type_text(first.name)
    ui.expect_text("Showing 1 of 1 linked worktrees")
    ui.expect_text(repo.name)
    ui.click_text("Open worktree")
    ui.expect_text(first.name)
    ui.screenshot("global-open-exact-filtered-row")
    require([state(repo),state(root/"FixtureBeta"),state(first),state(second)]==before,"Read-only manager/open changed Git fixtures")
    ui.record("GE-WT-002","actual released global manager filters unique linked row and opens its visible worktree tab",{"linked":str(first),"partialCase":True,"remainingGap":"dirty/clean Remove confirmation and exact primary protection remain untested"})


def recent_paths(profile):
    # Read-only independent persistence oracle for repository registration.
    p=profile/"settings.json"
    require(p.is_file() and not p.is_symlink(),"Unexpected private profile settings")
    rows=json.loads(p.read_text())["settings"]["recentRepos"]
    paths=[x["path"] for x in rows]
    require(len(paths)==len(set(paths)),"Duplicate persisted repository path")
    return set(paths)


def exact_remote(root,repo):
    bare=root/"FixtureRemote.git"
    require(bare.resolve(strict=True)==bare and bare.is_dir(),"Exact synthetic bare remote missing")
    require(git(repo,"remote").decode().strip()=="origin","Unexpected remote")
    require(git(repo,"remote","get-url","origin").decode().strip()==bare.as_uri(),"Unexpected fetch destination")
    require(git(repo,"remote","get-url","origin")==subprocess.check_output(["git","--no-optional-locks","-C",str(repo),"remote","get-url","--push","origin"],timeout=10),"Unexpected push destination")
    return bare


def git_push(ui,root,repo):
    bare=exact_remote(root,repo)
    before=state(repo); remote=head(bare)
    require(before["status"]=="" and before["branch"]=="main" and git(repo,"rev-list","--parents","-n1",before["head"]).decode().split()==[before["head"],remote],"Unexpected one-commit outgoing fixture")
    bare_refs=refs(bare)
    require(bare_refs==(f"refs/heads/main {remote}\n").encode(),"Unexpected additional bare remote refs")
    ui.click_text("Push 1")
    wait_for(lambda:head(bare)==before["head"],"actual local file-only Push")
    require(head(repo)==before["head"] and index(repo)==before["index"] and status(repo)=="" and (repo/FILE).read_bytes()==CHANGED,"Push changed local checkout")
    require(git(bare,"show","HEAD:"+FILE)==CHANGED and refs(bare)==bare_refs.replace(remote.encode(),before["head"].encode()),"Push did not update sole exact target with expected bytes")
    require(git(repo,"rev-parse","refs/remotes/origin/main").decode().strip()==before["head"],"Push tracking ref mismatch")
    after=state(repo)
    previous_tracking=f"refs/remotes/origin/main {remote}\n";next_tracking=f"refs/remotes/origin/main {before['head']}\n"
    require(before["refs"].count(previous_tracking)==1 and after=={**before,"refs":before["refs"].replace(previous_tracking,next_tracking)},"Push changed unrelated local refs or checkout state")
    if hasattr(ui,"git_checkpoint"):ui.git_checkpoint("push",{"before":before,"after":after,"bareBefore":bare_refs.decode(),"bareAfter":refs(bare).decode()})
    ui.screenshot("push-bare-exact")
    ui.record("GE-GIT-002","actual released GUI Push advances sole isolated file-only origin/main to exact local SHA and tree without altering local state",{"oldRemote":remote,"newRemote":head(bare),"partialCase":True})


def git_pull_conflict(ui,root,repo):
    bare=exact_remote(root,repo)
    before=state(repo); remote=head(bare); bare_refs=refs(bare)
    require(before["status"]=="M "+FILE and before["branch"]=="main" and not stash(repo) and remote!=before["head"],"Unexpected dirty conflict fixture")
    require(git(bare,"show","HEAD:"+FILE)==b"remote overlap\n","Remote overlap absent")
    tracking=git(repo,"rev-parse","refs/remotes/origin/main").decode().strip()
    require(tracking in (before["head"],remote),"Unexpected dirty tracking revision")
    before_alias=origin_head_target(repo)
    ui.click_text("Fetch")
    wait_for(lambda:git(repo,"rev-parse","refs/remotes/origin/main").decode().strip()==remote,"Fetch conflict tracking")
    after=state(repo);after_alias=origin_head_target(repo);bare_after=refs(bare)
    observe_fetch(ui,"dirty-fetch-unverified",before,after,tracking,remote,before_alias,after_alias,bare_refs,bare_after)
    exact_fetch_transition(before,after,tracking,remote,before_alias,after_alias,bare_refs,bare_after)
    before=after
    ui.click_text("Pull 1")
    ui.expect_text("Stash your changes and pull?")
    ui.expect_text("Stash and reapply")
    require(state(repo)==before and refs(bare)==bare_refs,"Actual Pull changed state before consent")
    ui.click_text("Cancel")
    ui.expect_text("Stage all")
    require(state(repo)==before and refs(bare)==bare_refs,"Actual Pull cancel changed protected state")
    if hasattr(ui,"git_checkpoint"):ui.git_checkpoint("dirty-pull-cancel",{"before":before,"after":state(repo),"bareRefs":refs(bare).decode()})
    ui.record("GE-GIT-002","actual released GUI overlapping dirty Pull requests stash/reapply and explicit Cancel preserves all exact refs index and dirty bytes",{"local":head(repo),"remote":remote,"partialCase":True,"remainingGap":"offline remote failure and confirmed merge conflict recovery"})


def git_branch_overlap(ui,repo):
    before=state(repo)
    require(before["status"]=="M "+FILE and before["branch"]=="main" and not stash(repo),"Unexpected branch conflict fixture")
    target="FixtureOverlap"
    require(git(repo,"show",target+":"+FILE)==b"other branch overlap\n","Missing conflicting target content")
    ui.click_text("main")
    ui.click_text(target)
    ui.expect_text("You have changes in progress")
    ui.click_text("Bring changes")
    ui.expect_text("git would overwrite them.",timeout=30)
    require(state(repo)==before,"Refused dirty branch checkout changed Git state")
    ui.click_text("Cancel")
    ui.expect_text("Stage all")
    require(state(repo)==before,"Cancel after refused checkout changed Git state")
    ui.record("GE-GIT-003","actual released GUI overlapping dirty branch Bring changes is refused and Cancel preserves exact HEAD index refs and working bytes",{"target":target,"head":head(repo),"partialCase":True,"remainingGap":"detached checkout"})


def repo_clone(ui,root,repo,profile):
    bare=exact_remote(root,repo); before=state(repo); remote_refs=refs(bare)
    dest=root/"FixtureCloneDest"; valid=dest/"FixtureRemote"; invalid=dest/"FixtureMissing"
    require(dest.resolve(strict=True)==dest and not list(dest.iterdir()),"Clone target not empty")
    original=recent_paths(profile)
    def fill_url(url):
        ui.click_text("Repository URL or owner/name")
        ui.keys("ctrl+a")
        ui.type_text(url)
    def submit():
        _,_,_,y=ui.expect_text("Clone submodules")
        w,h=ui.geometry()
        ui.click_text("Clone",region=(0,y+1,w,h))
    ui.open_repositories()
    ui.expect_repositories_surface()
    ui.click_text("Clone")
    ui.expect_text("Clone a repository")
    # Disambiguate URL tab from the dialog description using its measured title.
    ui.click_text("URL")
    fill_url((root/"FixtureMissing.git").as_uri())
    ui.click_text("Local path")
    ui.keys("ctrl+a")
    ui.type_text(str(dest))
    ui.expect_text("Clones into")
    submit()
    ui.expect_text("does not appear to be a git repository",timeout=30)
    ui.expect_text("Clone a repository")
    require(recent_paths(profile)==original and not invalid.exists() and not valid.exists(),"Failed clone left an invalid recent or destination")
    ui.record("GE-REP-001","actual released GUI invalid local file clone reports failure and leaves no registered or partial checkout",{"partialCase":True})
    fill_url(bare.as_uri())
    submit()
    wait_for(lambda:(valid/".git").is_dir(),"actual GUI clone")
    ui.expect_text("Changes")
    wait_for(lambda:recent_paths(profile)==original|{str(valid)},"new exact cloned registration")
    require(head(valid)==head(bare)==head(repo) and branch(valid)=="main" and index(valid)==index(repo) and status(valid)=="" and (valid/FILE).read_bytes()==BASE,"Wrong clone HEAD branch index content")
    require(git(valid,"remote","get-url","origin").decode().strip()==bare.as_uri() and git(valid,"rev-parse","--absolute-git-dir")!=git(repo,"rev-parse","--absolute-git-dir"),"Clone git identity mismatch")
    require(state(repo)==before and refs(bare)==remote_refs,"Clone changed source or bare refs")
    ui.screenshot("clone-retry-exact")
    ui.record("GE-REP-001","actual released GUI local file clone retry opens distinct checkout with exact registered path HEAD branch origin index and bytes",{"clone":str(valid),"sha":head(valid),"partialCase":True,"remainingGap":"native picker Cancel and invalid selection separate lane"})


def xcmd(*args):
    return subprocess.check_output(args,text=True,timeout=15).strip()


def native_dialog(ui,title,root,folder=None):
    # GTK native picker is accepted only when the exact visible active XID is
    # distinct from the main webview, belongs to the same verified app PID/exe,
    # and its actual visible X11 title equals the exact user-entry dialog.
    # Portal/other-process ownership cannot be proven here: fail closed.
    deadline=time.monotonic()+15
    dialog=None
    while time.monotonic()<deadline:
        active=int(xcmd("xdotool","getactivewindow"))
        if active!=ui.window_id:
            dialog=active
            break
        time.sleep(.2)
    require(dialog is not None,"Native chooser did not become active")
    def verify():
        require(Path(f"/proc/{ui.pid}/exe").resolve(strict=True)==ui.exe,"App executable changed")
        require(int(xcmd("xdotool","getactivewindow"))==dialog,"Native chooser no longer active")
        require(int(xcmd("xdotool","getwindowpid",str(dialog)))==ui.pid,"Native chooser does not belong to exact fixture app PID")
        require(xcmd("xdotool","getwindowname",str(dialog))==title,"Native chooser unexpected exact title")
    def key(*keys):
        verify()
        subprocess.run(["xdotool","key","--clearmodifiers",*keys],check=True,timeout=15)
    verify()
    def capture(suffix):
        verify()
        proof=ui.evidence/f"{ui.index:04d}-native-dialog-{dialog}-{suffix}.png"
        require(not proof.exists(),"Native dialog proof would overwrite")
        subprocess.run(["import","-window",str(dialog),str(proof)],check=True,timeout=15)
        require(proof.is_file() and proof.stat().st_size>0,"Missing actual native picker screenshot")
        ocr=subprocess.check_output(["tesseract",str(proof),"stdout","--psm","11"],text=True,stderr=subprocess.DEVNULL,timeout=15)
        path=proof.with_suffix(".txt")
        path.write_text(ocr)
        from hashlib import file_digest
        with proof.open("rb") as f:digest=file_digest(f,"sha256").hexdigest()
        return {"name":proof.name,"sha256":digest,"ocr":path.name},ocr
    proof,ocr=capture("initial")
    require("Cancel" in ocr.split() and any(x in ocr.split() for x in ("Open","Select","Choose")),"Exact owned GTK chooser controls not observable")
    evidence=[proof]
    if folder is None:key("Escape")
    else:
        require(folder.resolve(strict=True)==folder and root in folder.parents and folder.is_dir(),"Picker path outside owned fixture")
        key("ctrl+l")
        verify()
        subprocess.run(["xdotool","type","--clearmodifiers","--",str(folder)],check=True,timeout=15)
        proof,ocr=capture("typed")
        evidence.append(proof)
        require(str(folder) in ocr,"Typed exact isolated path not visible in native chooser")
        key("Return")
        # Some GTK pickers enter the folder first. Never issue a second Enter
        # without fresh visual proof of the exact folder and owned active picker.
        time.sleep(.7)
        if int(xcmd("xdotool","getactivewindow"))==dialog:
            proof,ocr=capture("entered")
            evidence.append(proof)
            require(folder.name in ocr.split(),"Second picker confirmation lacks exact visible folder")
            key("Return")
    wait_for(lambda:int(xcmd("xdotool","getactivewindow"))==ui.window_id,"native picker returned main app")
    ui.verify()
    return evidence


def repo_picker(ui,root,repo,profile):
    before=state(repo); other=root/"FixturePickerRepo"; bad=root/"FixtureNotRepo"
    other_state=state(other); original=recent_paths(profile)
    for folder in (None,bad,other):
        ui.expect_repositories_surface()
        ui.click_text("Open repository")
        proof=native_dialog(ui,"Open repository",root,folder)
        if folder is None:
            ui.expect_repositories_surface()
            require(recent_paths(profile)==original,"Cancelled picker changed registration")
            ui.record("GE-REP-001","actual released native owned GTK picker Escape cancellation leaves exact registered checkouts unchanged",{"dialogScreenshot":proof,"partialCase":True})
        elif folder==bad:
            ui.expect_text("is not a git repository.")
            require(recent_paths(profile)==original,"Invalid picker added row")
            ui.record("GE-REP-001","actual released native GTK picker invalid folder reports non-Git and leaves no recent",{"dialogScreenshot":proof,"partialCase":True})
        else:
            ui.expect_text("Changes")
            wait_for(lambda:recent_paths(profile)==original|{str(other)},"exact selected picker repo registration")
            require(state(repo)==before and state(other)==other_state,"Picker modified Git fixtures")
            ui.record("GE-REP-001","actual released native GTK picker valid retry opens exact synthetic repo and registers distinct path without Git change",{"dialogScreenshot":proof,"repo":str(other),"head":head(other),"partialCase":True})


def repo_auto_scan(ui,root,repo,profile):
    scan=root/"FixtureScanParent"; first=scan/"FixtureScanAlpha"; nested=first/"FixtureScanNested"; linked=scan/"FixtureScanLinked"; bare=scan/"FixtureScanBare.git"
    before=[state(repo),state(first),state(nested),state(linked)]
    original=recent_paths(profile)
    ui.expect_repositories_surface()
    ui.click_text("Auto Scan")
    proof=native_dialog(ui,"Choose a folder to scan for Git repositories",root,scan)
    ui.expect_text("Auto Scan results")
    ui.expect_text("Available to add: 2")
    ui.expect_text("FixtureScanAlpha/FixtureScanNested")
    require(recent_paths(profile)==original,"Auto Scan registered rows before explicit confirmation")
    ui.click_text("Add all (2)")
    ui.expect_text("Repositories added: 2.")
    wait_for(lambda:recent_paths(profile)==original|{str(first),str(nested)},"exact two main checkout registrations")
    require([state(repo),state(first),state(nested),state(linked)]==before,"Auto Scan changed source Git fixtures")
    require(str(linked) not in recent_paths(profile) and str(bare) not in recent_paths(profile),"Auto Scan included forbidden linked or bare")
    ui.record("GE-REP-002","actual released native Auto Scan discovers nested main checkout only and explicit Add all persists exact two paths excluding linked/bare/nonGit",{"dialogScreenshot":proof,"added":[str(first),str(nested)],"partialCase":True,"remainingGap":"selectively add one and re-scan without duplicate"})


def repo_menu(ui,repo,profile):
    before=state(repo)
    def menu(name):
        x0,y0,x1,y1=ui.expect_text(name)
        ui.verify()
        subprocess.run(["xdotool","mousemove","--window",str(ui.window_id),str((x0+x1)//2),str((y0+y1)//2),"click","3"],check=True,timeout=15)
    def clipboard():
        ui.verify()
        return subprocess.check_output(["xclip","-selection","clipboard","-o"],timeout=10)
    require(__import__("shutil").which("xclip") is not None,"Actual X11 clipboard reader not installed")
    for label,value in (("Copy repo name",repo.name),("Copy repo path",str(repo))):
        menu(repo.name)
        ui.click_text(label)
        require(clipboard()==value.encode(),"Actual system clipboard mismatch")
        ui.screenshot("repo-copy-"+label.split()[-1])
        ui.record("GE-REP-006","actual released repository context menu "+label+" copies exact OS clipboard bytes",{"value":value,"partialCase":True})
    menu(repo.name)
    ui.click_text("Create alias...")
    ui.expect_text("Create alias")
    ui.click_text("Alias")
    ui.type_text("FixtureAliasVisible")
    ui.click_text("Save")
    ui.expect_text("FixtureAliasVisible")
    require(state(repo)==before and recent_paths(profile)=={str(repo)},"Alias unexpectedly changed Git path/data")
    menu("FixtureAliasVisible")
    ui.click_text("Copy repo name")
    require(clipboard()==repo.name.encode(),"Alias changed actual copied repo name")
    ui.screenshot("repo-alias-copy-real-name")
    ui.record("GE-REP-006","actual released repository alias changes visible card but copy still writes original exact Git name",{"display":"FixtureAliasVisible","copied":repo.name,"partialCase":True,"remainingGap":"default Review clone and external IDE/Terminal/Explorer actions"})



def right_click_text(ui,phrase):
    x0,y0,x1,y1=ui.expect_text(phrase)
    ui.verify()
    w,h=ui.geometry()
    x,y=(x0+x1)//2,(y0+y1)//2
    require(0<=x<w and 0<=y<h,"Context menu click outside actual window")
    subprocess.run(["xdotool","mousemove","--window",str(ui.window_id),str(x),str(y),"click","3"],check=True,timeout=15)


def git_detached(ui,repo):
    before=state(repo)
    parent=git(repo,"rev-parse","HEAD^").decode().strip()
    require(before["branch"]=="main" and before["status"]=="" and before["head"]!=parent and (repo/FILE).read_bytes()==CHANGED,"Unexpected clean two-revision fixture")
    require(git(repo,"show",parent+":"+FILE)==BASE,"Exact historical bytes missing")
    ui.click_text("View history",region=ui.navigation_region())
    def action():
        # First actual list-row selection, then its real native context menu.
        ui.click_text("fixture tracked baseline")
        right_click_text(ui,"fixture tracked baseline")
        ui.click_text("Checkout commit")
        ui.expect_text("Check out commit "+parent[:7]+"?")
        require(state(repo)==before,"Checkout changed before explicit confirmation")
    action()
    ui.click_text("Cancel")
    require(state(repo)==before,"Detached checkout cancellation changed repo")
    action()
    # Disambiguate the prompt title from the actual lower confirm button.
    _,_,_,y=ui.expect_text("Check out commit "+parent[:7]+"?")
    w,h=ui.geometry()
    ui.click_text("Check out commit",region=(0,y+1,w,h))
    wait_for(lambda:head(repo)==parent and branch(repo)=="","detached exact parent SHA")
    require(refs(repo).decode()==before["refs"] and status(repo)=="" and (repo/FILE).read_bytes()==BASE and git(repo,"show",":"+FILE)==BASE,"Detached checkout refs/index/content mismatch")
    ui.expect_text("Detached HEAD")
    ui.screenshot("detached-history-exact")
    ui.record("GE-GIT-003","actual released History checkout Cancel preserves state; explicit confirm detaches to exact historical SHA/index/bytes without rewriting branch refs",{"before":before["head"],"detached":parent,"partialCase":True})
    ui.click_text("Detached HEAD")
    ui.click_text("main")
    wait_for(lambda:branch(repo)=="main" and head(repo)==before["head"],"return main from historical checkout")
    require(state(repo)==before,"Returned branch did not restore exact baseline")
    ui.screenshot("detached-return-main")
    ui.record("GE-GIT-003","actual released branch selection returns from detached historical SHA to exact original main state",{"head":head(repo),"partialCase":True})


def path_crop_region(width,height,title,warning):
    # Both anchors are independently OCR-observed actual text in the same modal.
    # In the failed raw signed screenshot, the path is in the box immediately
    # above "Removing the folder". Crop is observation-only, never a click.
    tx,ty,tx1,ty1=title
    wx,wy,wx1,wy1=warning
    require(abs(tx-wx)<=8 and 50<wy-ty1<180 and tx<width//2 and wy<height,"Unexpected owned removal modal geometry")
    region=(max(0,tx-7),max(ty1+1,wy-64),min(width,width-tx+2),wy-4)
    x0,y0,x1,y1=region
    require(0<=x0<x1<=width and 0<=y0<y1<=height,"Invalid removal path OCR crop")
    return region


def read_path_pixels(screenshot,region,out):
    x0,y0,x1,y1=region
    subprocess.run(["convert",str(screenshot),"-crop",f"{x1-x0}x{y1-y0}+{x0}+{y0}","+repage","-colorspace","Gray","-filter","Lanczos","-resize","300%","-threshold","82%",str(out)],check=True,timeout=20)
    # This whitelist does not contain the expected path or any target data.
    # 82% high-contrast OCR was verified against authenticated raw screenshot;
    # no fuzzy match, substitution, inferred letters or hidden UI state.
    return subprocess.check_output(["tesseract",str(out),"stdout","--psm","7","-c","tessedit_char_whitelist=ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789./_-"],text=True,stderr=subprocess.DEVNULL,timeout=20).strip()


def exact_removal_dialog_path(ui,expected):
    title=ui.expect_text("Delete this worktree?")
    warning=ui.expect_text("Removing the folder")
    width,height=ui.geometry()
    region=path_crop_region(width,height,title,warning)
    source=ui.screenshot("removal-exact-path")
    processed=source.with_suffix(".path-ocr.png")
    ocr=source.with_suffix(".path-ocr.txt")
    observed=read_path_pixels(source,region,processed)
    ocr.write_text(observed+"\n")
    from hashlib import file_digest
    def digest(path):
        with path.open("rb") as f:return file_digest(f,"sha256").hexdigest()
    ui.last.update({"pathOcr":ocr.name,"pathOcrSha256":digest(ocr),"pathCrop":processed.name,"pathCropSha256":digest(processed),"region":list(region),"literalObservedPath":observed})
    require(observed==str(expected),"Actual removal dialog path OCR not exact: "+repr(observed))
    return dict(ui.last)


def removal_action_region(ui):
    # Actual verified Cancel button locates the footer. Search right of this
    # observed anchor, not the entire dimmed dashboard, before real input.
    cancel=ui.expect_text("Cancel")
    title=ui.expect_text("Delete this worktree?")
    width,height=ui.geometry()
    x0,y0,x1,y1=cancel
    require(x0>width//2 and y0>title[3],"Unexpected removal footer position")
    region=(x1+1,max(0,y0-15),min(width,width-title[0]+10),min(height,y1+15))
    require(region[0]<region[2] and region[1]<region[3],"Invalid modal footer crop")
    return region


def worktree_remove(ui,root,repo):
    first=root/"FixtureLinkedAlpha"; second=root/"FixtureLinkedBeta"; beta=root/"FixtureBeta"
    before=[state(repo),state(beta),state(first),state(second)]
    require(before[2]["status"]=="M "+FILE and before[3]["status"]=="","Wrong clean/dirty linked fixture")
    for linked,primary in ((first,repo),(second,beta)):
        require((linked/".git").is_file() and linked.resolve(strict=True)==linked and root in linked.parents,"Unsafe linked fixture path")
        require(Path(git(linked,"rev-parse","--path-format=absolute","--git-common-dir").decode().strip()).resolve()==(primary/".git").resolve(),"Wrong common Git dir")
    ui.open_repositories()
    ui.expect_repositories_surface()
    ui.click_text("Manage")
    ui.expect_text("Showing 2 of 2 linked worktrees")
    filter_phrase="Search repo, branch or path"
    def select(name,count):
        nonlocal filter_phrase
        ui.click_text(filter_phrase)
        ui.keys("ctrl+a")
        ui.type_text(name)
        filter_phrase=name
        ui.expect_text(count)
        # Exact unique Remove button is the only linked row after filtering.
        ui.click_text("Remove")
        return exact_removal_dialog_path(ui,root/name)
    preview=select(first.name,"Showing 1 of 1 linked worktrees")
    ui.expect_text(FILE)
    ui.expect_text("Force remove",region=removal_action_region(ui))
    require([state(repo),state(beta),state(first),state(second)]==before,"Removal mutated before consent")
    ui.click_text("Cancel")
    ui.expect_text("Showing 1 of 1 linked worktrees")
    require([state(repo),state(beta),state(first),state(second)]==before,"Cancel altered checkout data or refs")
    ui.record("GE-WT-002","actual released global Worktree dirty Remove displays exact tracked file and force confirmation; Cancel keeps both linked checkout bytes, refs, and index",{"path":str(first),"exactDialogPathEvidence":preview,"partialCase":True})
    preview=select(first.name,"Showing 1 of 1 linked worktrees")
    ui.expect_text(FILE)
    ui.expect_text("Force remove",region=removal_action_region(ui))
    ui.click_text("Force remove",region=removal_action_region(ui))
    wait_for(lambda:not first.exists() and str(first) not in git(repo,"worktree","list","--porcelain").decode(),"exact dirty worktree removal")
    require(state(repo)==before[0] and state(beta)==before[1] and state(second)==before[3],"Dirty removal damaged primary/sibling Git fixtures")
    ui.screenshot("global-dirty-remove-exact")
    ui.record("GE-WT-002","actual released global manager explicit Force remove deletes exact dirty linked checkout only and keeps both primary trees, sibling and branch refs",{"removed":str(first),"exactDialogPathEvidence":preview,"partialCase":True})
    preview=select(second.name,"Showing 1 of 1 linked worktrees")
    ui.expect_text("Remove worktree",region=removal_action_region(ui))
    ui.click_text("Remove worktree",region=removal_action_region(ui))
    wait_for(lambda:not second.exists() and str(second) not in git(beta,"worktree","list","--porcelain").decode(),"exact clean worktree removal")
    require(state(repo)==before[0] and state(beta)==before[1],"Clean removal changed primary Git fixtures")
    ui.expect_text("Showing 0 of 0 linked worktrees")
    ui.record("GE-WT-002","actual released global manager clean Remove deletes only linked checkout, both primary paths/HEAD/index/branch refs remain exact",{"removed":str(second),"exactDialogPathEvidence":preview,"partialCase":True,"remainingGap":"primary removal disabled user route separately"})



def main():
    root,repo,profile=paths()
    case=os.environ["GE_UI_CASE"]
    if sys.argv[1:]==["--seed"]:
        seed(case,root,repo,profile)
        return
    require(not sys.argv[1:],"Unexpected scenario arguments")
    spec=importlib.util.spec_from_file_location("release_ui",Path("/ui-driver.py"))
    driver=importlib.util.module_from_spec(spec)
    sys.modules[spec.name]=driver
    spec.loader.exec_module(driver)
    ui=driver.ExternalUIDriver.from_env()
    if case=="GE-REP-001-clone":repo_clone(ui,root,repo,profile);return
    if case in ("GE-REP-001-picker","GE-REP-002","GE-REP-006"):
        ui.open_repositories()
        ui.expect_repositories_surface()
        if case=="GE-REP-001-picker":repo_picker(ui,root,repo,profile)
        elif case=="GE-REP-002":repo_auto_scan(ui,root,repo,profile)
        else:repo_menu(ui,repo,profile)
        return
    if case=="GE-WT-002-remove":worktree_remove(ui,root,repo);return
    if case=="GE-WT-002":
        worktree_inventory(ui,root,repo)
        return
    open_repo(ui,repo.name)
    if case=="GE-GIT-001":git_commit(ui,repo)
    elif case=="GE-GIT-002":git_sync(ui,root,repo)
    elif case=="GE-GIT-003":git_branch(ui,repo)
    elif case=="GE-GIT-002-push":git_push(ui,root,repo)
    elif case=="GE-GIT-002-conflict":git_pull_conflict(ui,root,repo)
    elif case=="GE-GIT-003-overlap":git_branch_overlap(ui,repo)
    elif case=="GE-GIT-003-detached":git_detached(ui,repo)
    elif case=="GE-WT-003":external_watcher(ui,root,repo)
    elif case=="GE-GIT-004":git_stash(ui,repo)
    elif case=="GE-WT-001":worktree_create(ui,root,repo)
    elif case=="GE-REP-001":
        ui.record("GE-REP-001","actual released repository card opens repository Changes surface from locally seeded registration",{"repo":str(repo),"head":head(repo),"partialCase":True,"remainingGap":"native file picker and clone/error retry still required"})


if __name__=="__main__":
    main()
