#!/usr/bin/python3 -I
"""Closed synthetic fixture; no real provider or user files. Mac hosted lane only."""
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
    root=P(env["GE_MAC_DELIVERY_ROOT"]);repo=root/"FixtureRepo";profile=root/"home/Library/Application Support/io.github.flowforever.gitdesktop"
    need(env.get("GE_MAC_AGENT_ONLY")=="1" and env.get("GE_SIGNED_NATIVE_UI")=="core-open-restart" and env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("RUNNER_OS")=="macOS","wrong exact synthetic lane")
    need(root.parent==P(env["RUNNER_TEMP"]).resolve(strict=True) and re.fullmatch(r"ge-signed-mac-delivery\.[a-z0-9_]{8}",root.name) and root.resolve(strict=True)==root and root.stat().st_uid==os.geteuid() and root.stat().st_mode&0o777==0o700,"wrong private root")
    need(repo.resolve(strict=True)==repo and (repo/".git").is_dir() and not (repo/".git").is_symlink(),"wrong primary checkout")
    need(profile.resolve(strict=True)==profile and env.get("HOME")==str(root/"home") and env.get("GD_SETTINGS_DIR")==str(profile) and env.get("CODEX_HOME")==str(root/"codex-home"),"wrong private profile")
    need(env.get("GIT_CONFIG_GLOBAL")==str(root/"gitconfig") and env.get("GIT_ALLOW_PROTOCOL")=="file" and env.get("GIT_CONFIG_NOSYSTEM")=="1" and not any(env.get(k) for k in ("GIT_DIR","GIT_WORK_TREE","GIT_COMMON_DIR","GIT_INDEX_FILE","GIT_OBJECT_DIRECTORY","GIT_ALTERNATE_OBJECT_DIRECTORIES","OPENAI_API_KEY","ANTHROPIC_API_KEY","GH_TOKEN","GITHUB_TOKEN","SSH_AUTH_SOCK")),"foreign Git/account configuration")
    # The frozen app sanitizes child PATH using login-shell capture; all fixture Git calls use a fixed absolute executable instead of inherited PATH.
    need(not any(env.get(k) for k in ("GIT_EXEC_PATH","GIT_CONFIG_COUNT","GIT_CONFIG_PARAMETERS","GIT_SSH_COMMAND","GIT_ASKPASS")),"unexpected Git execution override")
    return root,repo,profile
def fixture_cli():
    root,repo,profile=paths();exe=root/"bin/codex";journal=root/"agent-journal"
    need(P(__file__).resolve(strict=True)==exe and exe.stat().st_mode&0o777==0o700 and journal.resolve(strict=True)==journal,"wrong fixture executable")
    a=sys.argv[1:]
    if a==["--version"]:print("codex-cli 0.0.0-fixture");return
    if a==["login","status"]:print("Logged in using ChatGPT (isolated synthetic fixture)");return
    if a==["debug","models"]:print(json.dumps({"models":[{"slug":MODEL,"visibility":"list","priority":1,"supported_in_api":True}]}));return
    seq=argv_mode(a);cwd=P.cwd().resolve(strict=True);seed=read(root/"agent-seed.json")
    need(cwd.parent.parent==profile/"worktrees" and re.fullmatch("[a-f0-9]{16}",cwd.parent.name) and re.fullmatch("[a-f0-9]+",cwd.name) and (cwd/".git").is_file() and not (cwd/".git").is_symlink(),"foreign execution checkout")
    verify_git(seed["git"],state(repo),state(cwd),repo,cwd,cwd.name)
    tracked=verify_tracked(cwd);need(tracked==verify_tracked(repo)==seed["trackedSha256"] and digest(exe)==seed["fixtureSha256"],"foreign Worktree/executable bytes")
    prompt=sys.stdin.read(131073);validate_prompt(seq,prompt)
    if seq:
        prev=read(journal/"0.start.json");done=read(journal/"0.done.json")
        need(prev["cwd"]==str(cwd) and prev["thread"]==THREAD and done=={"thread":THREAD,"result":RESULTS[0]},"prior exact synthetic context missing")
    else:need(not any(journal.iterdir()),"unexpected prior execution")
    need(os.getpid()>1 and os.getppid()>1 and os.getpgid(0)==os.getpid(),"unexpected native child group")
    write(journal/f"{seq}.start.json",{"seq":seq,"thread":THREAD,"cwd":str(cwd),"argv":a,"pid":os.getpid(),"ppid":os.getppid(),"pgid":os.getpgid(0),"promptSha256":textsha(prompt),"trackedSha256":tracked})
    gate=journal/f"{seq}.release"
    wait(lambda:gate.is_file() and not gate.is_symlink() and gate.read_text()=="release\n","explicit harness release",35)
    print(json.dumps({"type":"thread.started","thread_id":THREAD}),flush=True)
    print(json.dumps({"type":"item.completed","item":{"type":"agent_message","text":RESULTS[seq]}}),flush=True)
    print(json.dumps({"type":"turn.completed"}),flush=True)
    write(journal/f"{seq}.done.json",{"thread":THREAD,"result":RESULTS[seq]})
def verify_child(row,actual,seq,app_pid):
    need(row["seq"]==seq and row["thread"]==THREAD and argv_mode(row["argv"])==seq and type(row["pid"]) is int and row["pid"]>1 and row["ppid"]==app_pid and row["pgid"]==row["pid"],"wrong child journal identity")
    need(actual["pid"]==row["pid"] and actual["ppid"]==app_pid and actual["pgid"]==row["pid"] and all(actual[k] is True for k in ("argvExact","cwdExact","executableExact")) and re.fullmatch("[1-9][0-9]*",actual["startSeconds"]) and re.fullmatch("[0-9]{1,6}",actual["startMicroseconds"]) and int(actual["startMicroseconds"])<1000000,"wrong actual kernel child identity")
def git(repo,*args):
    need(args[0] in {"rev-parse","for-each-ref","ls-files","status","remote","worktree","show","branch"} and (args[0]!="worktree" or args==("worktree","list","--porcelain")) and (args[0]!="remote" or len(args)==1) and (args[0]!="branch" or args==("branch","--show-current")),"post-seed Git writes forbidden")
    return subprocess.check_output(["/usr/bin/git","--no-optional-locks","-C",str(repo),*args],text=True,timeout=15).strip()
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
if __name__=="__main__":
    need(P(__file__).name=="codex","fixture not directly launched")
    fixture_cli()
