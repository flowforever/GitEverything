#!/usr/bin/python3 -I
"""Non-admission signed Linux app-owned Agent Session with closed synthetic CLI.

The released executable is unchanged. Real native X11/AT-SPI input creates the
application's own linked Git checkout and session transcript. Only the disposable
local CLI supplies a deterministic response; never an account/provider/tool.
"""
import hashlib, importlib.util, json, os, pathlib, re, subprocess, sys, time
P=pathlib.Path
CASE="core-agent-session"
FIRST="FIXTURE_AGENT_START Inspect the private checkout without editing."
NEXT="FIXTURE_AGENT_CONTINUE Resume the exact prior session without editing."
THREAD="fixture-isolated-agent-thread"
MODEL="fixture-model"
RESULTS=("Fixture first native session response","Fixture exact resumed native session response")
TRACKED="FIXTURE_PRIVATE_TRACKED_BYTES\n"
def need(v,msg):
    if not v: raise ValueError(msg)
def read(p):
    if not p.exists() and not p.is_symlink():raise FileNotFoundError(p)
    need(p.is_file() and not p.is_symlink(),"nonregular fixture file")
    return json.loads(p.read_text(encoding="utf8"))
def write(p,v):
    with p.open("x",encoding="utf8") as f:json.dump(v,f,indent=2)
def digest(p):
    with p.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def textsha(s):return hashlib.sha256(s.encode()).hexdigest()
def wait(fn,what,timeout=35):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        try:
            x=fn()
            if x:return x
        except (FileNotFoundError,json.JSONDecodeError):pass
        time.sleep(.2)
    raise ValueError("timed out waiting for "+what)
def load(name,p):
    s=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(s);sys.modules[name]=m;s.loader.exec_module(m);return m
def paths(env=os.environ):
    root=P(env["GE_UI_ROOT"]);repo=root/"FixtureRepo";profile=root/"data/io.github.flowforever.gitdesktop"
    need(env.get("GE_PACKAGED_CONTAINER")=="offline-fixture" and env.get("GE_UI_CASE")==CASE and env.get("GE_UI_AX_SCENARIO")==CASE,"wrong exact lane")
    need(root.parent==P("/tmp") and re.fullmatch(r"ge-packaged-ui\.[A-Za-z0-9]{6}",root.name) and root.resolve(strict=True)==root and root.stat().st_uid==os.geteuid() and root.stat().st_mode&0o777==0o700,"wrong private root")
    need({p.name for p in P("/sys/class/net").iterdir()}=={"lo"} and all(x.split()[0]=="lo" and x.split()[1]!="00000000" for x in P("/proc/net/route").read_text().splitlines()[1:]),"external route")
    need(all(x.split()[-1]=="lo" for x in P("/proc/net/ipv6_route").read_text().splitlines()),"external IPv6 route")
    need(env.get("GE_UI_REPO")==str(repo) and repo.resolve(strict=True)==repo and (repo/".git").is_dir() and not (repo/".git").is_symlink(),"wrong primary checkout")
    need(env.get("GE_UI_PROFILE")==str(profile) and profile.resolve(strict=True)==profile and env.get("GE_UI_EVIDENCE")=="/evidence","wrong private profile")
    for k,v in {"HOME":root/"home","XDG_DATA_HOME":root/"data","XDG_CONFIG_HOME":root/"config","XDG_CACHE_HOME":root/"cache","XDG_RUNTIME_DIR":root/"runtime","GIT_CONFIG_GLOBAL":root/"gitconfig","GD_SETTINGS_DIR":profile}.items():
        need(env.get(k)==str(v) and not v.is_symlink(),"wrong private environment "+k)
    need(env.get("GIT_ALLOW_PROTOCOL")=="file" and env.get("GIT_CONFIG_NOSYSTEM")=="1" and not any(env.get(k) for k in ("GIT_DIR","GIT_WORK_TREE","GIT_COMMON_DIR","GIT_INDEX_FILE","GIT_OBJECT_DIRECTORY","GIT_ALTERNATE_OBJECT_DIRECTORIES")),"Git override")
    return root,repo,profile
def git(repo,*args):
    need(args[0] in {"rev-parse","for-each-ref","ls-files","status","remote","worktree","show","branch"} and (args[0]!="worktree" or args==("worktree","list","--porcelain")) and (args[0]!="remote" or len(args)==1) and (args[0]!="branch" or args==("branch","--show-current")),"post-seed Git writes forbidden")
    return subprocess.check_output(["git","--no-optional-locks","-C",str(repo),*args],text=True,timeout=15).strip()
def state(repo):
    return {k:git(repo,*a) for k,a in {"head":("rev-parse","HEAD"),"tree":("rev-parse","HEAD^{tree}"),"branch":("branch","--show-current"),"index":("ls-files","--stage"),"status":("status","--porcelain=v1","--untracked-files=all"),"remote":("remote",),"refs":("for-each-ref","--format=%(refname) %(objectname)"),"worktrees":("worktree","list","--porcelain"),"common":("rev-parse","--path-format=absolute","--git-common-dir")}.items()}
def verify_tracked(repo):
    file=repo/"fixture.txt"
    need(file.is_file() and not file.is_symlink() and file.read_text()==TRACKED and git(repo,"show","HEAD:fixture.txt")==TRACKED.strip(),"wrong actual tracked bytes")
    return digest(file)
def verify_git(before,main,linked,repo,wt,sid):
    need(re.fullmatch(r"[a-f0-9]+",sid) and wt.name==sid and wt!=repo,"wrong linked identity")
    branch="gd/session/"+sid
    need(all(main[k]==before[k] for k in ("head","tree","branch","index","status","remote","common")) and before["branch"]=="main" and before["remote"]=="","primary Git changed")
    need(main["refs"].splitlines()==["refs/heads/"+branch+" "+before["head"],"refs/heads/main "+before["head"]],"foreign/new refs or commit")
    need(linked["head"]==before["head"] and linked["tree"]==before["tree"] and linked["index"]==before["index"] and linked["status"]==linked["remote"]=="" and linked["branch"]==branch and linked["common"]==str(repo/".git") and linked["refs"]==main["refs"],"linked source/index changed")
    expected={"worktree "+str(repo)+"\nHEAD "+before["head"]+"\nbranch refs/heads/main","worktree "+str(wt)+"\nHEAD "+before["head"]+"\nbranch refs/heads/"+branch}
    need(set(main["worktrees"].split("\n\n"))==expected and linked["worktrees"]==main["worktrees"],"unexpected duplicate/foreign Worktree")
def argv_mode(argv):
    prefix=["exec","-s","workspace-write","-c","sandbox_workspace_write.network_access=true"]
    need(argv[:len(prefix)]==prefix,"unexpected native command/sandbox")
    tail=argv[len(prefix):];resume=tail[:2]==["resume",THREAD]
    if resume:tail=tail[2:]
    need(tail==["--skip-git-repo-check","--json","-c",'model_reasoning_effort="low"',"-m",MODEL,"-"],"foreign/thread-last/tool override")
    return 1 if resume else 0
def validate_prompt(turn,prompt):
    need(len(prompt)<=131072 and (prompt==NEXT if turn else prompt.endswith("\n\n"+FIRST) and NEXT not in prompt),"unexpected synthetic prompt")
def transcript(rows,repo,wt,before,count,turns):
    need(rows and all(isinstance(r,dict) for r in rows) and rows[0]["t"]=="session","missing real session header")
    head=rows[0];sid=head["id"]
    need(head["repoPath"]==str(repo) and head["worktreePath"]==str(wt) and head["base"]==before["head"] and head["agent"]=="codex" and head["isolation"]=="worktree" and head["model"]==MODEL and head["effort"]=="low" and head["branch"]=="gd/session/"+sid and not head.get("mcpServers"),"wrong session scope")
    need(len([x for x in rows if x["t"]=="session"])==1,"duplicate session")
    metas=[x["nativeSessionId"] for x in rows if x.get("nativeSessionId") is not None]
    need(metas==[THREAD] and all(x["t"] in ("session","turn","result","meta") for x in rows),"wrong native thread binding")
    sent=[x for x in rows if x["t"]=="turn"];results=[x for x in rows if x["t"]=="result"]
    need(len(sent)==len(results)==count,"extra/missing native turn")
    for i in range(count):
        need(sent[i]["seq"]==results[i]["seq"]==i and sent[i]["prompt"]==turns[i] and sent[i]["model"]==MODEL and results[i]["status"]=="done" and results[i]["narration"]==RESULTS[i] and results[i]["commitHash"] is None and results[i]["costUsd"] is None and results[i]["error"] is None,"wrong actual terminal/session data")
    return sid
def proc_fields(stat_line,status_text,pid):
    # /proc stat starttime is field 22; comm may have spaces or parentheses.
    need(stat_line.startswith(str(pid)+" (") and ")" in stat_line,"wrong proc stat pid")
    tail=stat_line.rsplit(")",1)[1].split();rows=re.findall(r"^PPid:\s*([0-9]+)$",status_text,re.M)
    need(len(tail)>=20 and len(rows)==1 and int(rows[0])==int(tail[1]),"actual proc PPid mismatch")
    return {"pid":pid,"ppid":int(rows[0]),"pgid":int(tail[2]),"start":tail[19]}

def proc_identity(pid):
    p=P("/proc")/str(pid)
    def once():
        fields=proc_fields(p.joinpath("stat").read_text(),p.joinpath("status").read_text(),pid)
        return {**fields,"exe":str(p.joinpath("exe").resolve(strict=True))}
    a=once();b=once();need(a==b,"process changed during independent identity reads");return a

def proc_start(p):return proc_identity(p)["start"]

def validate_process_identity(r,actual,app_now,expected_app,seq):
    need(app_now==expected_app,"owned app process start/identity changed")
    need(actual["pid"]==r["pid"] and actual["ppid"]==r["ppid"]==app_now["pid"] and actual["pgid"]==r["pgid"]==actual["pid"] and actual["start"]==r["procStart"] and actual["exe"]==r["exe"] and r["seq"]==seq,"independent native child PPid/start identity mismatch")

def fixture_cli():
    root,repo,profile=paths();exe=root/"home/.local/bin/codex";journal=root/"agent-journal"
    need(P(__file__).resolve(strict=True)==exe and exe.stat().st_mode&0o777==0o700 and journal.resolve(strict=True)==journal,"wrong fixture executable")
    a=sys.argv[1:]
    if a==["--version"]: print("codex-cli 0.0.0-fixture");return
    if a==["login","status"]: print("Logged in using ChatGPT (isolated synthetic fixture)");return
    if a==["debug","models"]: print(json.dumps({"models":[{"slug":MODEL,"visibility":"list","priority":1,"supported_in_api":True}]}));return
    seq=argv_mode(a);cwd=P.cwd().resolve(strict=True);seed=read(root/"agent-seed.json")
    need(cwd.parent.parent==profile/"worktrees" and re.fullmatch("[a-f0-9]{16}",cwd.parent.name) and cwd.name==re.sub("[^a-f0-9]","",cwd.name) and cwd.name and (cwd/".git").is_file() and not (cwd/".git").is_symlink(),"foreign execution checkout")
    verify_git(seed["git"],state(repo),state(cwd),repo,cwd,cwd.name)
    tracked=verify_tracked(cwd);need(tracked==verify_tracked(repo)==seed["trackedSha256"],"foreign Worktree bytes")
    prompt=sys.stdin.read(131073);validate_prompt(seq,prompt)
    if seq:
        prev=read(journal/"0.start.json");done=read(journal/"0.done.json")
        need(prev["cwd"]==str(cwd) and prev["thread"]==THREAD and done=={"thread":THREAD,"result":RESULTS[0]},"prior persisted synthetic context missing")
    else:need(not any(journal.iterdir()),"unexpected prior execution")
    pid=os.getpid();p=P("/proc")/str(pid);ppid=os.getppid()
    result={"seq":seq,"thread":THREAD,"cwd":str(cwd),"argv":a,"pid":pid,"ppid":ppid,"pgid":os.getpgid(pid),"procStart":proc_start(pid),"exe":str((p/"exe").resolve(strict=True)),"promptSha256":textsha(prompt),"trackedSha256":tracked}
    write(journal/f"{seq}.start.json",result)
    gate=journal/f"{seq}.release"
    wait(lambda:gate.is_file() and not gate.is_symlink() and gate.read_text()=="release\n","explicit harness release",35)
    print(json.dumps({"type":"thread.started","thread_id":THREAD}),flush=True)
    print(json.dumps({"type":"item.completed","item":{"type":"agent_message","text":RESULTS[seq]}}),flush=True)
    print(json.dumps({"type":"turn.completed"}),flush=True)
    write(journal/f"{seq}.done.json",{"thread":THREAD,"result":RESULTS[seq]})
def seed(root,repo,profile):
    initial=state(repo);need(initial["status"]==initial["remote"]=="" and initial["branch"]=="main" and initial["refs"]=="refs/heads/main "+initial["head"],"wrong fresh Git")
    # Before the signed app starts, seed only the exact new synthetic checkout.
    with (repo/"fixture.txt").open("x",encoding="utf8") as f:f.write(TRACKED)
    for args in (("add","--","fixture.txt"),("commit","-m","private agent fixture")):
        subprocess.run(["git","-C",str(repo),*args],check=True,timeout=15,stdout=subprocess.DEVNULL)
    initial=state(repo);tracked=verify_tracked(repo)
    need(initial["status"]==initial["remote"]=="" and initial["refs"]=="refs/heads/main "+initial["head"],"wrong committed seed")
    need(not (profile/"sessions").exists() and not (profile/"worktrees").exists(),"preseeded session refused")
    exe=root/"home/.local/bin/codex";exe.parent.mkdir(parents=True,mode=0o700)
    with exe.open("xb") as f:f.write(P(__file__).read_bytes())
    exe.chmod(0o700);(root/"agent-journal").mkdir(mode=0o700)
    settings_path=profile/"settings.json";settings=read(settings_path);s=settings["settings"]
    need(s["recentRepos"]==[{"path":str(repo),"name":repo.name,"lastOpenedAt":"2026-12-25T00:00:00Z"}] and all(s.get(k) is False for k in ("analyticsEnabled","recordReplay","autoCheckUpdates","autoFetch")),"unexpected seed settings")
    s.update(defaultAgent="codex",agentDefaults={"codex":{"model":MODEL,"effort":"low"}},agentIsolation="worktree",hideAi=False)
    settings_path.write_text(json.dumps(settings),encoding="utf8")
    write(root/"agent-seed.json",{"git":initial,"fixtureSha256":digest(exe),"trackedSha256":tracked})
def observe():
    root,repo,profile=paths();dmod=load("release_ui","/ui-driver.py");adapter=load("signed_ax","/diff-ax.py");c=load("core_ax","/core-ax.py")
    if sys.argv[1:]==["--ready"]:
        d=dmod.ExternalUIDriver(os.environ["GE_UI_WINDOW_ID"],os.environ["GE_UI_PID"],os.environ["GE_UI_EXE"],"/evidence/startup","startup");ui=c.CoreAX(d,adapter,root=root,profile=profile)
        ui.wait_ready();write(d.evidence/"ready.json",{"scope":"actual owned AX startup; no OCR fallback","observation":ui.last});return
    need(not sys.argv[1:],"wrong case args")
    f=load("diff_fixture","/diff-fixture.py");ev=P("/evidence");write(ev/"core-agent-package.json",f.check_package_proof(root,ev))
    d=dmod.ExternalUIDriver.from_env();ui=c.CoreAX(d,adapter,root=root,profile=profile);d.verify();app_identity=proc_identity(d.pid);need(app_identity["exe"]==str(d.exe),"wrong initial owned app process");seedrow=read(root/"agent-seed.json");before=seedrow["git"];exe=root/"home/.local/bin/codex";journal=root/"agent-journal"
    need(digest(exe)==seedrow["fixtureSha256"] and verify_tracked(repo)==seedrow["trackedSha256"] and state(repo)==before and not list(journal.iterdir()),"fixture changed before input")
    def input_text(label,value):
        roles={"entry","text"}
        ui.control(label,roles,click=True,positive=("EDITABLE",))
        ui.control(label,roles,positive=("EDITABLE","FOCUSED"))
        d.type_text(value)
        ui.control(label,roles,value=value,positive=("EDITABLE","FOCUSED"))
    def verify_proc(r,seq):
        pid=r["pid"];p=P("/proc")/str(pid);d.verify();app_now=proc_identity(d.pid);actual=proc_identity(pid);cmd=p.joinpath("cmdline").read_bytes().rstrip(b"\0").decode().split("\0")
        validate_process_identity(r,actual,app_now,app_identity,seq)
        need(r["seq"]==seq and r["thread"]==THREAD and argv_mode(r["argv"])==seq and r["ppid"]==d.pid and r["pgid"]==pid and os.getpgid(pid)==pid and proc_start(pid)==r["procStart"] and p.joinpath("cwd").resolve(strict=True)==P(r["cwd"]) and p.joinpath("exe").resolve(strict=True)==P(sys.executable).resolve(strict=True) and len(cmd)>=3 and cmd[1:3]==["-I",str(exe)] and cmd[3:]==r["argv"],"not actual exact spawned native CLI/argv/parent")
        need(digest(exe)==seedrow["fixtureSha256"] and r["trackedSha256"]==seedrow["trackedSha256"]==verify_tracked(repo)==verify_tracked(P(r["cwd"])),"fixture binary or tracked bytes changed")
        need(proc_identity(pid)==actual and proc_identity(d.pid)==app_identity,"native child/app identity changed after argv read")
        return {"pid":pid,"ppid":actual["ppid"],"procStart":actual["start"],"cmdline":cmd,"cwd":r["cwd"],"independentProc":actual,"verifiedAppProc":app_now}
    def read_transcript():
        items=list((profile/"sessions").glob("*.jsonl"))
        if not items:raise FileNotFoundError("actual transcript not yet written")
        need(len(items)==1 and not items[0].is_symlink(),"exact one app-native transcript")
        rows=[json.loads(line) for line in items[0].read_text().splitlines()];return items[0],rows
    try:
        ui.open_repositories();ui.expect_repositories_surface();ui.repo_card("FixtureRepo")
        ui._sync_target("Repository tools")
        ui.structural("Agent",{"menu item"},({"menu"},{"Repository tools"}),click=True)
        ui._active_repo()
        ui.control("Delegate a task",c.TABS,positive=("SELECTED",))
        input_text("Describe a task for the agent",FIRST)
        need(state(repo)==before and not list(journal.iterdir()),"process or Git activity before explicit Send")
        ui.control("Send",c.BUTTON,click=True)
        first=wait(lambda:read(journal/"0.start.json"),"initial native CLI");pr0=verify_proc(first,0);wt=P(first["cwd"]);sid=wt.name
        verify_git(before,state(repo),state(wt),repo,wt,sid)
        ui.control("Stop",c.BUTTON,positive=("ENABLED","SENSITIVE"))
        need(not (journal/"1.start.json").exists(),"extra native process while original busy")
        with (journal/"0.release").open("x") as h:h.write("release\n")
        wait(lambda:read(journal/"0.done.json"),"first actual CLI response")
        def check_first():
            p,rows=read_transcript()
            if not any(r.get("t")=="result" and r.get("seq")==0 for r in rows):return None
            need(p.stem==sid and transcript(rows,repo,wt,before,1,[FIRST])==sid,"wrong first session")
            return rows
        firstrows=wait(check_first,"native first terminal transcript")
        need(wait(lambda:not (P("/proc")/str(first["pid"])).exists(),"initial CLI exit"),"original process still alive")
        ui.readonly_copy(RESULTS[0]);ui.control("Reply to the agent",{"entry","text"},positive=("EDITABLE",))
        verify_git(before,state(repo),state(wt),repo,wt,sid)
        ui.record("GE-AG-001","actual signed native app creates exactly one isolated agent Worktree and captures original synthetic thread",{"partialCase":True,"nativeProcess":pr0,"sessionId":sid,"thread":THREAD})
        input_text("Reply to the agent",NEXT)
        ui.control("Send",c.BUTTON,click=True)
        second=wait(lambda:read(journal/"1.start.json"),"actual resumed CLI");pr1=verify_proc(second,1)
        need(second["cwd"]==first["cwd"] and second["pid"]!=first["pid"],"wrong exact resumed checkout/process")
        verify_git(before,state(repo),state(wt),repo,wt,sid)
        ui.control("Stop",c.BUTTON,positive=("ENABLED","SENSITIVE"))
        with (journal/"1.release").open("x") as h:h.write("release\n")
        wait(lambda:read(journal/"1.done.json"),"actual resumed CLI terminal")
        def check_second():
            p,rows=read_transcript()
            if not any(r.get("t")=="result" and r.get("seq")==1 for r in rows):return None
            need(p.stem==sid and transcript(rows,repo,wt,before,2,[FIRST,NEXT])==sid and rows[:len(firstrows)]==firstrows,"later turn changed original transcript")
            return rows
        rows=wait(check_second,"native resumed transcript");wait(lambda:not (P("/proc")/str(second["pid"])).exists(),"resumed CLI exit")
        ui.readonly_copy(RESULTS[1]);ui.control("Reply to the agent",{"entry","text"},positive=("EDITABLE",))
        verify_git(before,state(repo),state(wt),repo,wt,sid)
        need(verify_tracked(repo)==verify_tracked(wt)==seedrow["trackedSha256"],"actual tracked bytes changed")
        need({p.name for p in journal.iterdir()}=={f"{i}.{x}" for i in (0,1) for x in ("start.json","release","done.json")},"extra synthetic execution journal")
        d.verify();need(proc_identity(d.pid)==app_identity,"owned app process not continuously original")
        write(ev/"agent-session-transcript.json",rows);write(ev/"agent-session-native.json",{"first":first,"second":second,"actualProcesses":[pr0,pr1],"appProcess":app_identity,"seed":seedrow,"primary":state(repo),"linked":state(wt),"session":sid,"thread":THREAD,"noProvider":True,"caseAdmitted":False})
        ui.record("GE-AI-006","actual signed native Agent follows up on exact original session and checkout with two native turns and no duplicate process or unapproved Git write",{"partialCase":True,"sessionId":sid,"thread":THREAD,"nativeProcesses":[pr0,pr1],"actualTranscript":"agent-session-transcript.json"})
    finally:
        write(ev/"agent-session-ax-observations.json",ui.events)
if __name__=="__main__":
    if P(__file__).name=="codex":fixture_cli()
    elif sys.argv[1:]==["--seed"]:seed(*paths())
    else:observe()
