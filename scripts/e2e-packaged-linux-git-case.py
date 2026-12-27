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

SCENARIOS = {"GE-GIT-001", "GE-GIT-002", "GE-GIT-003", "GE-GIT-004", "GE-WT-001", "GE-WT-002", "GE-WT-003", "GE-REP-001"}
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
    elif case=="GE-WT-003":
        # Clean at launch. External synthetic editor writes after actual
        # Changes is visible; no claim agent/session events are present.
        pass
    elif case in ("GE-WT-001","GE-WT-002"):
        second=root/"FixtureBeta"
        init_repo(second)
        seed_tracked(second,"2021-01-01T12:00:00Z" if case=="GE-WT-002" else None)
        register_fixture(profile,second,"FixtureBeta")
        if case=="GE-WT-002":
            for primary,name in ((repo,"FixtureLinkedAlpha"),(second,"FixtureLinkedBeta")):
                write_fixture(primary,"worktree","add","-b",BRANCH,str(root/name),"main")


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
    ui.keys("ctrl+t")
    ui.expect_text("Local repositories")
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


def git_sync(ui,root,repo):
    bare=root/"FixtureRemote.git"
    require(bare.resolve()==bare and bare.is_dir() and not bare.is_symlink(),"Exact local bare remote missing")
    require(git(repo,"remote").decode().strip()=="origin" and git(repo,"remote","get-url","origin").decode().strip()==bare.as_uri(),"Unexpected remote")
    before=state(repo)
    require(before["status"]=="" and before["branch"]=="main","Unexpected sync fixture state")
    remote=head(bare)
    tracking=git(repo,"rev-parse","refs/remotes/origin/main").decode().strip()
    require(tracking==before["head"] and remote!=tracking,"Incoming exact remote SHA not established")
    ui.click_text("Fetch")
    wait_for(lambda:git(repo,"rev-parse","refs/remotes/origin/main").decode().strip()==remote,"actual remote tracking Fetch")
    require(head(repo)==before["head"] and index(repo)==before["index"] and status(repo)=="" and (repo/FILE).read_bytes()==BASE and head(bare)==remote,"Fetch overwrote local/remote state")
    ui.screenshot("actual-fetch-exact")
    ui.record("GE-GIT-002","actual released GUI Fetch advances exact isolated local file remote tracking ref without modifying local HEAD/index/bytes",{"old":tracking,"new":remote,"remote":bare.as_uri(),"partialCase":True})
    ui.click_text("Pull 1")
    wait_for(lambda:head(repo)==remote,"actual fast-forward pull")
    require(branch(repo)=="main" and status(repo)=="" and (repo/"incoming.txt").read_bytes()==b"synthetic remote incoming\n" and (repo/FILE).read_bytes()==BASE,"Pull exact branch/content mismatch")
    require(head(bare)==remote,"Pull changed bare remote")
    ui.expect_text("No local changes")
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
    ui.click_text("Worktrees")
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
    ui.expect_text(name)
    ui.record("GE-WT-001","actual released GUI creates independent linked checkout with exact branch, common Git dir, HEAD/index and unchanged primary",{"primary":str(primary),"linked":str(linked),"head":head(linked),"branch":BRANCH,"gitCommonDir":common,"partialCase":True})
    return linked


def worktree_create(ui,root,repo):
    first=create_linked(ui,root,repo,"FixtureLinkedAlpha")
    open_repo(ui,"FixtureBeta")
    second=create_linked(ui,root,root/"FixtureBeta","FixtureLinkedBeta")
    require(git(first,"rev-parse","--absolute-git-dir")!=git(second,"rev-parse","--absolute-git-dir"),"Same-name linked Git dir conflated")
    ui.record("GE-WT-001","actual released GUI same-name linked Worktree creation in two independent repos",{"first":str(first),"second":str(second),"sameBranch":BRANCH,"differentGitDirs":True,"partialCase":True,"remainingGap":"exact transit to each linked changes tab needs external UI row identity"})


def worktree_inventory(ui,root,repo):
    first=root/"FixtureLinkedAlpha"; second=root/"FixtureLinkedBeta"
    before=[state(repo),state(root/"FixtureBeta"),state(first),state(second)]
    ui.keys("ctrl+t")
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
    ui.expect_text("Showing 1 of 2 linked worktrees")
    ui.expect_text(repo.name)
    ui.click_text("Open worktree")
    ui.expect_text(first.name)
    ui.screenshot("global-open-exact-filtered-row")
    require([state(repo),state(root/"FixtureBeta"),state(first),state(second)]==before,"Read-only manager/open changed Git fixtures")
    ui.record("GE-WT-002","actual released global manager filters unique linked row and opens its visible worktree tab",{"linked":str(first),"partialCase":True,"remainingGap":"dirty/clean Remove confirmation and exact primary protection remain untested"})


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
    if case=="GE-WT-002":
        worktree_inventory(ui,root,repo)
        return
    open_repo(ui,repo.name)
    if case=="GE-GIT-001":git_commit(ui,repo)
    elif case=="GE-GIT-002":git_sync(ui,root,repo)
    elif case=="GE-GIT-003":git_branch(ui,repo)
    elif case=="GE-WT-003":external_watcher(ui,root,repo)
    elif case=="GE-GIT-004":git_stash(ui,repo)
    elif case=="GE-WT-001":worktree_create(ui,root,repo)
    elif case=="GE-REP-001":
        ui.record("GE-REP-001","actual released repository card opens repository Changes surface from locally seeded registration",{"repo":str(repo),"head":head(repo),"partialCase":True,"remainingGap":"native file picker and clone/error retry still required"})


if __name__=="__main__":
    main()
