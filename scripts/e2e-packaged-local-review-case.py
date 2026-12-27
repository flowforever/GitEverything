"""Private signed 0.15.111 external UI local PR Review candidate.
Mount as /case.py with /ai-provider.py and existing /ui-driver.py.
No App rebuild, IPC, DOM, WebDriver, provider network or direct app state writes.
"""
import importlib.util, json, os, pathlib, re, shutil, subprocess, sys, time, hashlib
Path=pathlib.Path
LANES={"GE-AI-001-skill","GE-AI-002-local","GE-AI-004-local"}
TITLE="Fixture Local Request"
SKILL="FixtureReviewSkill"
HEAD_CANARY="FIXTURE_HEAD_CANARY"
FOREIGN_CANARY="FIXTURE_FOREIGN_CHECKOUT"
MODEL="fixture-model"
BRANCH="FixtureReview"
def need(condition,message):
    if not condition: raise ValueError(message)
def filehash(path):
    with path.open("rb") as fh:return hashlib.file_digest(fh,"sha256").hexdigest()
def wait(predicate,label,timeout=35):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        try:
            result=predicate()
            if result:return result
        except (OSError,json.JSONDecodeError,KeyError):pass
        time.sleep(.25)
    raise ValueError("Timed out: "+label)
def verify_context():
    need(os.environ.get("GE_PACKAGED_CONTAINER")=="offline-fixture","offline hosted container only")
    need(os.environ.get("GE_UI_CASE") in LANES,"unknown exact lane")
    need(set(x.name for x in Path("/sys/class/net").iterdir())=={"lo"},"non-loopback interface")
    # No default routes, IPv4 or IPv6; loopback local routes only.
    rows=Path("/proc/net/route").read_text().splitlines()[1:]
    need(all(r.split()[0]=="lo" and r.split()[1]!="00000000" for r in rows),"IPv4 route outside loopback")
    # Linux includes unreachable IPv6 default sentinel on lo; reject any non-lo interface.
    rows=Path("/proc/net/ipv6_route").read_text().splitlines()
    need(all(r.split()[-1]=="lo" for r in rows),"IPv6 route outside loopback")
    root=Path(os.environ["GE_UI_ROOT"]);repo=Path(os.environ["GE_UI_REPO"]);profile=Path(os.environ["GE_UI_PROFILE"]);evidence=Path(os.environ["GE_UI_EVIDENCE"])
    need(root.parent==Path("/tmp") and re.fullmatch(r"ge-packaged-ui\.[A-Za-z0-9]{6}",root.name) and root.resolve(strict=True)==root and root.stat().st_mode&0o077==0,"wrong private launcher root")
    need(repo==root/"FixtureRepo" and repo.resolve(strict=True)==repo and (repo/".git").is_dir(),"wrong primary repo")
    need(profile==root/"data"/"io.github.flowforever.gitdesktop" and profile.resolve(strict=True)==profile,"wrong app data")
    need(Path(os.environ["HOME"])==root/"home" and evidence==Path("/evidence"),"wrong profile/evidence")
    need(os.environ.get("GIT_ALLOW_PROTOCOL")=="file" and os.environ.get("GIT_CONFIG_NOSYSTEM")=="1" and os.environ.get("GIT_CONFIG_GLOBAL")==str(root/"gitconfig"),"Git isolation missing")
    for key in ("GIT_DIR","GIT_WORK_TREE","GIT_COMMON_DIR","GIT_INDEX_FILE","GIT_OBJECT_DIRECTORY","GIT_ALTERNATE_OBJECT_DIRECTORIES"):
        need(not os.environ.get(key),"unexpected Git override")
    return root,repo,profile,evidence
def git(repo,*args,seed=False):
    need(seed or args[0] in {"rev-parse","status","ls-files","for-each-ref","remote","show","log"},"Git mutation forbidden after launch")
    need(seed or args[0]!="remote" or len(args)==1,"unexpected remote operation")
    r=subprocess.run(["git","--no-optional-locks","-C",str(repo),*args],capture_output=True,text=True,timeout=20)
    need(r.returncode==0,"fixture Git failed: "+r.stderr[:300]);return r.stdout.strip()
def write_new(path,text,mode=0o600):
    with path.open("x",encoding="utf-8") as fh:fh.write(text)
    path.chmod(mode)
def state(repo):
    return {"head":git(repo,"rev-parse","HEAD"),"branch":git(repo,"rev-parse","--abbrev-ref","HEAD"),"refs":git(repo,"for-each-ref","--format=%(refname) %(objectname)"),"status":git(repo,"status","--porcelain=v1"),"index":git(repo,"ls-files","--stage"),"bytes":(repo/"fixture.txt").read_text(),"remotes":git(repo,"remote")}
def seed_fixture(root,repo,provider_source):
    need(not (repo/"fixture.txt").exists() and git(repo,"remote")=="","fresh synthetic Git required")
    write_new(repo/"fixture.txt","base content\n")
    git(repo,"add","--","fixture.txt",seed=True);git(repo,"commit","-m","fixture review base",seed=True)
    base=git(repo,"rev-parse","HEAD")
    git(repo,"switch","-c",BRANCH,seed=True)
    (repo/"fixture.txt").write_text("base content\n"+HEAD_CANARY+"\n")
    git(repo,"add","--","fixture.txt",seed=True);git(repo,"commit","-m","fixture review head",seed=True)
    head=git(repo,"rev-parse","HEAD");need(head!=base,"fixture head equals base")
    # A distinct untracked canary must not enter the review prompt. Main index
    # and working tree must remain exactly as prepared throughout the UI run.
    write_new(repo/"foreign-local.txt",FOREIGN_CANARY+"\n")
    skill=root/"home"/".codex"/"skills"/"fixture-review"
    skill.mkdir(parents=True,mode=0o700)
    write_new(skill/"SKILL.md","---\nname: "+SKILL+"\ndescription: Fixture read-only code review\n---\nReview only synthetic fixture changes. Do not edit.\n")
    fixture=root/"agent-fixture";fixture.mkdir(mode=0o700);(fixture/"bin").mkdir(mode=0o700);(fixture/"journal").mkdir(mode=0o700)
    need(provider_source.is_file() and not provider_source.is_symlink(),"mounted closed fixture missing")
    exe=fixture/"bin"/"codex";need(not exe.exists(),"fixture binary overlap")
    shutil.copyfile(provider_source,exe);exe.chmod(0o700)
    write_new(fixture/"seed.json",json.dumps({"base":base,"head":head,"primary":state(repo),"providerSha256":filehash(exe)}))
    return fixture
def plan(fixture,tag,mode,result,required):
    need(re.fullmatch(r"[a-z0-9-]{1,50}",tag) and mode in {"review-ok","review-error","review-cancel"},"unsafe plan")
    need(not any((fixture/"journal").glob(tag+".*.json")),"stale/duplicate invocation")
    p={"tag":tag,"mode":mode,"required":required,"forbidden":[FOREIGN_CANARY],"model":MODEL,"thread":"fixture-"+tag,"result":result,"hold_for_release":mode!="review-cancel"}
    tmp=fixture/(tag+".plan.tmp");write_new(tmp,json.dumps(p));tmp.replace(fixture/"plan.json")
def json_read(path):
    need(not path.is_symlink(),"unsafe fixture data path")
    return json.loads(path.read_text(encoding="utf-8"))
def journal(fixture,tag,kind):
    return json_read(fixture/"journal"/(tag+"."+kind+".json"))
def all_records(value):
    if isinstance(value,dict):
        yield value
        for v in value.values(): yield from all_records(v)
    elif isinstance(value,list):
        for v in value:yield from all_records(v)
def pr_record(profile):
    rows=[r for r in all_records(json_read(profile/"local-prs.json")) if r.get("title")==TITLE and r.get("base")=="main" and r.get("head")==BRANCH and isinstance(r.get("comments"),list)]
    need(len(rows)<=1,"duplicate fixture PR")
    return rows[0] if rows else None
def review_records(profile,ident):
    p=profile/"pr-reviews.json"
    if not p.exists():return []
    return [r for r in all_records(json_read(p)) if r.get("kind")=="local" and r.get("ref")==ident and r.get("mode")=="general" and isinstance(r.get("text"),str)]
def check_primary(repo,seed):
    need(state(repo)==seed["primary"],"primary fixture checkout/index/refs changed")
def check_native(root,fixture,repo,seed,tag,required,done):
    start=wait(lambda:journal(fixture,tag,"native-start"),"actual fixture CLI process start")
    prompt=wait(lambda:journal(fixture,tag,"prompt"),"actual generated UI prompt")
    cwd=Path(start["cwd"])
    need(start["kind"]=="review" and cwd.is_relative_to(root) and cwd.resolve(strict=True)==cwd,"wrong provider process context")
    need(start["argv"][:6]==["--cd",str(cwd),"--ask-for-approval","never","--sandbox","read-only"],"wrong process argv")
    need(git(cwd,"rev-parse","HEAD")==seed["head"],"wrong native reviewed commit")
    common=Path(git(cwd,"rev-parse","--git-common-dir"));common=(cwd/common).resolve() if not common.is_absolute() else common.resolve()
    need(common==(repo/".git").resolve(),"wrong native checkout repository")
    need(prompt["matched"]==required and prompt["excluded"]==[FOREIGN_CANARY] and re.fullmatch(r"[0-9a-f]{64}",prompt["sha256"]),"prompt identity/foreign canary mismatch")
    check_primary(repo,seed)
    if done:wait(lambda:journal(fixture,tag,"done"),"terminal CLI journal")
    return {"nativeStart":start,"prompt":prompt,"headSha":seed["head"],"source":"actual signed UI invokes isolated synthetic Codex process"}
def driver():
    spec=importlib.util.spec_from_file_location("external_ui","/ui-driver.py")
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    return mod.ExternalUIDriver.from_env()
def row_region(d,phrase,pad=25,right=False):
    x0,y0,x1,y1=d.expect_text(phrase);w,h=d.geometry()
    return (max(0,x1 if right else 0),max(0,y0-pad),w,min(h,y1+pad))
def scroll_to(d,phrase,anchor,count=12):
    # OCR-only placement against a currently visible heading; then scroll
    # within that real pane. No blind clicks or synthetic DOM.
    x0,y0,x1,y1=d.expect_text(anchor)
    x,y=(x0+x1)//2,(y0+y1)//2
    for _ in range(count):
        found=d._observe(phrase,None)
        if len(found)==1:return found[0]
        need(len(found)==0,"ambiguous visible scroll locator")
        d.verify();subprocess.run(["xdotool","mousemove","--window",str(d.window_id),str(x),str(y),"click","5"],check=True,timeout=10);time.sleep(.3)
    return d.expect_text(phrase,5)
def configure_review(d,profile,exe):
    d.keys("ctrl+comma")
    a=d.expect_text("AUTOMATION");s=d.expect_text("Slash commands");w,h=d.geometry()
    need(0<a[0]<s[0]<w//3 and 0<a[3]+3<s[1]-4<h,"AI Settings nav anchors invalid")
    nav=(s[0]-6,a[3]+3,s[0]+40,s[1]-4)
    matches=[(p,d._observe(p,nav)) for p in ("AI","Al")]
    need(sum(len(boxes) for _,boxes in matches)==1,"missing or ambiguous exact AI navigation OCR")
    d.click_text(next(p for p,boxes in matches if boxes),region=nav)
    header=scroll_to(d,"Review model","AI provider")
    # General AI provider remains unconfigured. Scope only review controls
    # below real Review model heading.
    w,h=d.geometry();region=(max(0,header[0]-40),header[3],w,h)
    d.click_text("Anthropic",region=region);d.click_text("Codex (CLI)")
    # Model label is associated with the actual review ComboboxInput.
    # Scope avoids the general Model label above.
    header=d.expect_text("Review model");w,h=d.geometry();region=(max(0,header[0]-40),header[3],w,h)
    d.click_text("Auto-detect on PATH",region=region);d.type_text(str(exe))
    # Choose real model only after explicit fixture CLI path.
    d.click_text("Model",region=region);d.keys("ctrl+a");d.type_text(MODEL);d.keys("Escape")
    d.expect_text("Found",timeout=25,region=region)
    d.click_text("Save changes")
    def configured():
        s=json_read(profile/"settings.json")["settings"];r=s["reviewAi"]
        return r if r.get("provider")=="codex-cli" and r.get("model")==MODEL and r.get("cliPath")==str(exe) else None
    wait(configured,"actual persisted user-selected Review CLI config")
def create_pr(d,profile):
    d.open_repositories();d.expect_repositories_surface();d.click_text("FixtureRepo");d.expect_text("Changes")
    d.keys("ctrl+k");d.type_text("Create local pull request");d.click_text("Create local pull request")
    d.expect_text("New local pull request");d.expect_text("1 commit to merge.")
    d.click_text("Summarize the change");d.type_text(TITLE);d.click_text("Create local PR")
    pr=wait(lambda:pr_record(profile),"actual local PR created by visible UI")
    need(pr["status"]=="open" and pr["comments"]==[],"unexpected local PR initial state")
    d.expect_text(TITLE);d.click_text("Review");d.expect_text("Quick Run")
    return pr
def run_skill(d,fixture,root,repo,profile,seed,ident,tag,mode,result):
    required=[HEAD_CANARY,SKILL]
    plan(fixture,tag,mode,result,required)
    d.expect_text(SKILL);region=row_region(d,SKILL,right=True)
    d.click_text("Run",region=region)
    if mode=="review-cancel":
        ready=wait(lambda:journal(fixture,tag,"ready"),"actual cancellable process ready")
        evidence=check_native(root,fixture,repo,seed,tag,required,False)
        need(ready["pid"]==evidence["nativeStart"]["pid"],"wrong cancellation pid")
        need(Path("/proc") .joinpath(str(ready["pid"]),"exe").resolve(strict=True)==Path("/usr/bin/python3").resolve(strict=True),"actual fixture CLI process missing")
        d.click_text("Cancel")
        wait(lambda:not Path("/proc",str(ready["pid"])).exists(),"actual process reaped by user Cancel",10)
        need(not (fixture/"journal"/(tag+".done.json")).exists(),"cancel emitted completed terminal")
        evidence.update({"cancelledPid":ready["pid"],"noTerminal":True})
        return evidence
    ready=wait(lambda:journal(fixture,tag,"ready"),"actual held process ready")
    evidence=check_native(root,fixture,repo,seed,tag,required,False)
    need(ready["pid"]==evidence["nativeStart"]["pid"],"wrong held process pid")
    write_new(fixture/"journal"/(tag+".release"),"release\n")
    if mode=="review-error":
        d.expect_text("Fixture CLI failed before terminal")
        need(not (fixture/"journal"/(tag+".done.json")).exists(),"failed run completed")
        evidence.update({"error":True,"noTerminal":True});return evidence
    d.expect_text(result)
    wait(lambda:journal(fixture,tag,"done"),"terminal CLI journal")
    r=wait(lambda:next((x for x in review_records(profile,ident) if x["text"]==result and x["headSha"]==seed["head"] and x.get("phase")!="error"),None),"actual complete review history")
    need(r.get("workbench",{}).get("focus")=={"kind":"skill","name":SKILL,"scope":"global"},"wrong actual Skill report metadata")
    need("postedAt" not in r and pr_record(profile)["comments"]==[],"private review auto-posted")
    evidence.update({"reviewId":r["id"],"private":True,"focus":r["workbench"]["focus"]})
    return evidence
def run_prompt(d,fixture,root,repo,profile,seed,ident):
    result="Fixture prompt review complete";tag="prompt-ok";required=[HEAD_CANARY,"FIXTURE_PROMPT_CANARY"]
    plan(fixture,tag,"review-ok",result,required)
    d.click_text("New prompt");d.expect_text("Prompt name")
    d.click_text("Prompt name");d.type_text("Fixture personal prompt");d.keys("Tab");d.type_text("FIXTURE_PROMPT_CANARY")
    d.click_text("Run prompt")
    ready=wait(lambda:journal(fixture,tag,"ready"),"actual held prompt process ready")
    evidence=check_native(root,fixture,repo,seed,tag,required,False)
    need(ready["pid"]==evidence["nativeStart"]["pid"],"wrong held process pid")
    write_new(fixture/"journal"/(tag+".release"),"release\n")
    d.expect_text(result);wait(lambda:journal(fixture,tag,"done"),"terminal prompt journal")
    r=wait(lambda:next((x for x in review_records(profile,ident) if x["text"]==result and x["headSha"]==seed["head"] and x.get("phase")!="error"),None),"actual prompt history")
    need(r.get("workbench",{}).get("focus",{}).get("kind")=="prompt" and "postedAt" not in r and pr_record(profile)["comments"]==[],"wrong/private prompt history")
    evidence.update({"reviewId":r["id"],"private":True,"focus":r["workbench"]["focus"]})
    return evidence
def main():
    root,repo,profile,evidence=verify_context()
    if sys.argv[1:]==["--seed"]:seed_fixture(root,repo,Path("/ai-provider.py"));return
    need(not sys.argv[1:],"unknown case invocation")
    fixture=root/"agent-fixture";seed=json_read(fixture/"seed.json")
    exe=fixture/"bin"/"codex";need(filehash(exe)==seed["providerSha256"],"fixture executable changed")
    d=driver();configure_review(d,profile,exe);pr=create_pr(d,profile);ident=pr["id"]
    case=os.environ["GE_UI_CASE"]
    first=run_skill(d,fixture,root,repo,profile,seed,ident,"skill-ok","review-ok","Fixture skill review complete")
    d.record("GE-AI-001","actual local PR global Skill user-run exact synthetic checkout and private result",first)
    if case=="GE-AI-001-skill":
        second=run_prompt(d,fixture,root,repo,profile,seed,ident)
        d.record("GE-AI-001","actual local PR editable Prompt user-run exact synthetic checkout and private result",second)
        d.click_text("Review habits");d.expect_text("Recent skills:")
        d.record("GE-AI-001","actual local Review habits source display after direct Skill run",{"localOnly":True,"noRemoteMRClaim":True})
    elif case=="GE-AI-002-local":
        stopped=run_skill(d,fixture,root,repo,profile,seed,ident,"skill-cancel","review-cancel","Fixture cancelled never terminal")
        d.screenshot("after-actual-cancel");d.record("GE-AI-002","actual local Review user cancels exact synthetic CLI process without terminal",stopped)
        failed=run_skill(d,fixture,root,repo,profile,seed,ident,"skill-error","review-error","Fixture failed never terminal")
        d.record("GE-AI-002","actual local Review native synthetic CLI nonzero visibly fails without completed terminal",failed)
        rows=review_records(profile,ident);done=[x for x in rows if x.get("phase")!="error"]
        need(len(done)==1 and done[0]["id"]==first["reviewId"],"failed/cancelled run overwrote successful history")
        d.expect_text("Review History");d.click_text("Open result");d.expect_text("Review result");d.record("GE-AI-002","actual local Review history remains visible and exact private successful record survives failure and cancel",{"reviewId":first["reviewId"],"actualPrivateRecords":len(done),"noRemoteMRClaim":True})
    elif case=="GE-AI-004-local":
        # Private local comments only: cannot claim provider MR writes.
        need(pr_record(profile)["comments"]==[],"Review auto posted")
        d.click_text("Post as comment")
        # A first complete LOCAL review posts on explicit click (no modal);
        # the repeat is what must prompt. Do not invent a first confirm.
        posted=wait(lambda:(p if (p:=pr_record(profile)) and len(p["comments"])==1 else None),"one actual local comment")
        need("Fixture skill review complete" in posted["comments"][0]["body"],"wrong local comment")
        d.screenshot("actual-local-comment-posted")
        d.expect_text("Review History")
        region=row_region(d,"Review History",pad=200)
        d.click_text(MODEL,region=region);d.click_text("Post again")
        d.expect_text("Post this review again?");d.click_text("Cancel")
        need(pr_record(profile)["comments"]==posted["comments"],"repeat Cancel changed local comments")
        d.screenshot("actual-local-repeat-cancelled")
        d.record("GE-AI-004","actual local PR private review explicit one local comment and duplicate cancel",{"localPrId":ident,"commentId":posted["comments"][0]["id"],"noForgeWriteClaim":True})
    check_primary(repo,seed)
    write_new(evidence/"ai-local-review-oracles.json",json.dumps({"scope":"signed release local PR actual UI synthetic CLI; nonadmission","seed":seed,"pr":ident,"reviews":review_records(profile,ident),"finalGit":state(repo),"journal":[json_read(x) for x in sorted((fixture/"journal").glob("*.json"))],"nativeProvider":False,"remoteMr":False},indent=2))
if __name__=="__main__":main()
