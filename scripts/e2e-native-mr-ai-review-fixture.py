#!/usr/bin/python3 -I
"""Synthetic native review CLI. No external process, network, real provider or writes outside strict receipts."""
import hashlib,json,os,re,signal,sys,time
from pathlib import Path
class Refusal(Exception): pass
def need(value):
    if not value: raise Refusal("Unexpected synthetic review context")
def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()
def emit(out,value):
    out.write(json.dumps(value,separators=(",",":"))+"\n");out.flush()
SKILL="FixtureReviewSkill"
PROMPT="FIXTURE_NATIVE_REVIEW_PROMPT"
SKILL_RESULT="### [LOW] [NEW] fixture.txt:1 — Fixture native skill result\nEvidence: synthetic after text.\nImpact: synthetic review only."
PROMPT_RESULT="### [LOW] [NEW] fixture.txt:1 — Fixture native prompt result\nEvidence: synthetic after text. Reference !272 is synthetic."
def validate_plan(p):
    need(set(p)=={"tag","mode","model","head","base","focus","result"})
    step=p["tag"].removeprefix("native-review-");need(step in ("skill","cancel","prompt") and p["tag"]=="native-review-"+step)
    need(p["mode"]==("review-cancel" if step=="cancel" else "review-ok"))
    need(p["model"]=="fixture-model" and re.fullmatch(r"[0-9a-f]{40}",p["head"]) and re.fullmatch(r"[0-9a-f]{40}",p["base"]) and p["head"]!=p["base"])
    need(p["focus"]==(PROMPT if step=="prompt" else SKILL));need(p["result"]==(PROMPT_RESULT if step=="prompt" else SKILL_RESULT))
def check_prompt(text,p,record):
    validate_plan(p);need(isinstance(text,str) and len(text)<=131072)
    need("Synthetic change 4" in text and "fixture.txt" in text and "-before" in text and "+after" in text)
    need("local-staged" not in text and "local-unstaged" not in text and "Synthetic change 5" not in text)
    expected=('Review focus explicitly selected by the user:\n'+PROMPT) if p["focus"]==PROMPT else ('User-selected focus: use the installed "'+SKILL+'" skill.')
    need(expected in text)
    record("prompt",{"sha256":digest(text),"exactFocus":p["focus"],"mrTitle":"Synthetic change 4","file":"fixture.txt","diffVerified":True,"excludedDirtyBytes":True})
def probes(argv,out):
    if argv==["--version"]:out.write("codex-cli 0.0.0-fixture\n")
    elif argv==["login","status"]:out.write("Logged in using ChatGPT (isolated synthetic fixture)\n")
    elif argv==["debug","models"]:emit(out,{"models":[{"slug":"fixture-model","visibility":"list","priority":1,"supported_in_api":True}]})
    else:return False
    out.flush();return True
def invoke(argv,inp,out,cwd,p,record,hold):
    if probes(argv,out):return 0
    validate_plan(p);need(argv[:6]==["--cd",cwd,"--ask-for-approval","never","--sandbox","read-only"])
    need(argv[6:10]==["-m","fixture-model","exec","--json"] and argv[-1:]==["-"])
    config=argv[10:-1]
    while config:
        need(len(config)>=2 and config[0]=="-c")
        need(re.fullmatch(r'model_reasoning_effort="(?:low|medium|high|xhigh)"',config[1]) or re.fullmatch(r'mcp_servers\.gitdesktop(?:\.(?:command|args|env|enabled))?=.{1,8000}',config[1]));config=config[2:]
    text=inp.read(131073);need(len(text)<=131072)
    record("native-start",{"kind":"review","cwd":cwd,"pid":os.getpid(),"model":"fixture-model","sandbox":"read-only","argvSha256":digest(json.dumps(argv,separators=(",",":")))})
    check_prompt(text,p,record)
    emit(out,{"type":"thread.started","thread_id":"fixture-"+p["tag"]})
    emit(out,{"type":"item.started","item":{"type":"command_execution","command":"cat fixture.txt"}})
    record("ready",{"pid":os.getpid()});hold()
    if p["mode"]=="review-cancel":raise Refusal("Cancellation fixture was not stopped")
    emit(out,{"type":"item.completed","item":{"type":"agent_message","text":p["result"]}})
    emit(out,{"type":"turn.completed"});record("done",{"sha256":digest(p["result"])})
    return 0
def main():
    root=Path(__file__).resolve(strict=True).parents[2]
    need(re.fullmatch(r"ge-native-e2e\.[A-Za-z0-9]+",root.name) and root.stat().st_uid==os.getuid() and root.stat().st_mode&0o077==0)
    need({p.name for p in Path("/sys/class/net").iterdir()}=={"lo"})
    need(all(r.split()[0]=="lo" and r.split()[1]!="00000000" for r in Path("/proc/net/route").read_text().splitlines()[1:]))
    need(Path(os.environ["HOME"]).resolve(strict=True)==root/"home")
    fixture=root/"agent-review-fixture";exe=fixture/"bin"/"codex";need(Path(__file__).resolve(strict=True)==exe and exe.stat().st_uid==os.getuid() and exe.stat().st_mode&0o077==0)
    if probes(sys.argv[1:],sys.stdout):return 0
    cwd=Path.cwd().resolve(strict=True);need(cwd.is_relative_to(root) and (cwd/".git").exists())
    path=fixture/"plan.json";journal=fixture/"journal";need(path.resolve(strict=True)==path and journal.resolve(strict=True)==journal and path.stat().st_size<=32768)
    p=json.loads(path.read_text());validate_plan(p)
    def record(kind,data):
        with (journal/(p["tag"]+"."+kind+".json")).open("x",encoding="utf8") as f:json.dump(data,f)
    def hold():
        if p["mode"]=="review-cancel":time.sleep(45);return
        gate=journal/(p["tag"]+".release");deadline=time.monotonic()+40
        while time.monotonic()<deadline:
            if gate.exists():need(not gate.is_symlink() and gate.read_text()=="release\n");return
            time.sleep(.05)
        raise Refusal("Fixture release gate timeout")
    signal.alarm(60);return invoke(sys.argv[1:],sys.stdin,sys.stdout,str(cwd),p,record,hold)
if __name__=="__main__":
    try:sys.exit(main())
    except (Refusal,KeyError,ValueError,OSError,IndexError,TypeError):print("Synthetic review refused unexpected context",file=sys.stderr);sys.exit(76)
