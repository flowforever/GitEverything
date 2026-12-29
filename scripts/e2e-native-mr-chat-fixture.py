#!/usr/bin/python3 -I
"""Closed synthetic Codex CLI fixture for isolated native GitEverything MR Chat E2E.
No network, real providers, credentials, shell execution or repo writes.
Only external test harness may create plan/journal files inside private root.
"""
import hashlib, io, json, os, re, signal, sys, time
from pathlib import Path
class Refusal(Exception): pass
def need(v):
    if not v: raise Refusal("Unexpected synthetic fixture context")
def emit(out,v):
    out.write(json.dumps(v,separators=(",",":"))+"\n"); out.flush()
def digest(text): return hashlib.sha256(text.encode()).hexdigest()
def read_line(inp):
    s=inp.readline(131073); need(s and len(s)<=131072)
    v=json.loads(s); need(isinstance(v,dict)); return v
def read_rpc(inp,method):
    v=read_line(inp); need(v.get("method")==method)
    return v
def request(inp,method,ident):
    v=read_rpc(inp,method); need(v.get("id")==ident and isinstance(v.get("params"),dict));return v["params"]
def reply(out,ident,result): emit(out,{"id":ident,"result":result})
def prompt_text(items):
    need(isinstance(items,list) and len(items)==1 and items[0].get("type")=="text")
    text=items[0].get("text");need(isinstance(text,str) and len(text)<=131072);return text
def validate_plan(p):
    step=p["tag"].removeprefix("native-chat-")
    modes={"first":"chat-steer","cancel":"chat-cancel-resume","resume":"chat-resume"}
    canaries={"first":"FIXTURE_CHAT_FIRST","cancel":"FIXTURE_CHAT_CANCEL","resume":"FIXTURE_CHAT_RESUME"}
    need(step in modes and p["tag"]=="native-chat-"+step and p["mode"]==modes[step])
    need(p["required"]==[canaries[step]] and p["forbidden"]==["local-staged","local-unstaged"])
    need(p["followup"]=="FIXTURE_CHAT_FOLLOWUP" and p["mrUrl"]=="https://gitlab.e2e.test/team/project/-/merge_requests/4")
    need(p["model"]=="fixture-model" and p["thread"]=="fixture-native-mr-chat-thread" and p["turn"]=="fixture-turn-"+step)
    need(p["approval"]=="on-request" and p["reviewer"]=="auto_review" and p["expectedFirst"] is (step=="first"))
    need(re.fullmatch(r"[0-9a-f]{40}",p["base"]) and re.fullmatch(r"[0-9a-f]{40}",p["head"]) and p["base"]!=p["head"])
    need(isinstance(p["cwd"],str) and Path(p["cwd"]).is_absolute() and Path(p["cwd"]).name in ("FixtureCheckout","FixtureLinked"))
    need(p["result"]=={"first":"Fixture first complete","cancel":"Fixture forbidden cancelled completion","resume":"Fixture resumed complete"}[step])
def check_prompt(text,plan,record,steer=False):
    validate_plan(plan)
    required=[plan["followup"]] if steer else plan["required"]
    need(all(x in text for x in required))
    need(all(x not in text for x in plan["forbidden"]))
    expected_link=plan["expectedFirst"] and not steer
    # Exact MR link on initial turn only. Resume and steer reuse native thread.
    need(("MR: "+plan["mrUrl"] in text)==expected_link)
    need(not any(x in text for x in ("merge_requests/5","merge_requests/7","merge_requests/272")))
    need("Section: Changes" in text and "<current-file>" in text and "</current-file>" in text)
    need("Path: fixture.txt" in text and ("Before: "+plan["base"]+":fixture.txt") in text and ("After: "+plan["head"]+":fixture.txt") in text)
    need("Permission mode: Read-only" in text and "Working checkout: "+plan["cwd"] in text)
    need("<user-message>\n"+required[0]+"\n</user-message>" in text)
    record("steer-prompt" if steer else "prompt",{"sha256":digest(text),"matched":required,"excluded":plan["forbidden"],"exactMrLink":expected_link,"base":plan["base"],"head":plan["head"],"workingCheckout":plan["cwd"]})
def probes(argv,out):
    if argv==["--version"]: out.write("codex-cli 0.0.0-fixture\n")
    elif argv==["login","status"]: out.write("Logged in using ChatGPT (isolated synthetic fixture)\n")
    elif argv==["debug","models"]: emit(out,{"models":[{"slug":"fixture-model","visibility":"list","priority":1,"supported_in_api":True}]})
    else: return False
    out.flush();return True
def config_pairs(args,allow_web=False):
    while args:
        need(len(args)>=2 and args[0]=="-c")
        kv=args[1];need(re.fullmatch(r'model_reasoning_effort="(?:low|medium|high|xhigh)"',kv) or
            (allow_web and kv=='web_search="live"') or
            re.fullmatch(r'mcp_servers\.gitdesktop(?:\.(?:command|args|env|enabled))?=.{1,8000}',kv))
        args=args[2:]
def app_server(argv,inp,out,cwd,plan,record,hold):
    need(argv[:3]==["app-server","--listen","stdio://"])
    config_pairs(argv[3:])
    request(inp,"initialize",1);reply(out,1,{})
    read_rpc(inp,"initialized")
    config=request(inp,"config/read",2);need(config=={"cwd":cwd,"includeLayers":False})
    reply(out,2,{"config":{"mcp_servers":{}}})
    mode=plan["mode"]; resume=mode in ("chat-resume","chat-cancel-resume")
    method="thread/resume" if resume else "thread/start";p=request(inp,method,3)
    need(p.get("cwd")==cwd and p.get("sandbox")=="read-only" and (p.get("model","")==plan["model"]))
    policy=plan["approval"];need(p.get("approvalPolicy")==policy)
    reviewer=plan.get("reviewer")
    if policy=="on-request": need(reviewer in ("user","auto_review") and p.get("approvalsReviewer")==reviewer)
    else: need(policy=="never")
    if resume: need(p.get("threadId")==plan["thread"] and p.get("excludeTurns") is True)
    else: need("threadId" not in p)
    r={"thread":{"id":plan["thread"]},"cwd":cwd,"approvalPolicy":policy,"sandbox":{"type":"readOnly"}}
    if policy=="on-request": r["approvalsReviewer"]=reviewer
    reply(out,3,r)
    turn=request(inp,"turn/start",4);need(turn.get("threadId")==plan["thread"])
    need(turn.get("approvalPolicy")==policy and turn.get("sandboxPolicy")=={"type":"readOnly","networkAccess":False})
    if policy=="on-request": need(turn.get("approvalsReviewer")==reviewer)
    record("native-start",{"kind":"chat","cwd":cwd,"thread":plan["thread"],"resumed":resume,"approval":policy,"reviewer":reviewer,"sandbox":"read-only","pid":os.getpid()})
    check_prompt(prompt_text(turn["input"]),plan,record)
    tid=plan["turn"];reply(out,4,{"turn":{"id":tid,"status":"inProgress"}})
    def event(method,extra): emit(out,{"method":method,"params":{"threadId":plan["thread"],"turnId":tid,**extra}})
    event("item/agentMessage/delta",{"itemId":"msg","delta":"Fixture streaming "})
    if mode in ("chat-cancel","chat-cancel-resume"):
        record("ready",{"pid":os.getpid()});hold();raise Refusal("Cancellation fixture was not stopped")
    if mode=="chat-resume":
        # Keep the exact final resumed child alive until the external harness
        # proves the process identity and working checkout.
        record("ready",{"pid":os.getpid()});hold()
    if mode=="chat-steer":
        q=read_rpc(inp,"turn/steer");p=q["params"]
        need(q.get("id")==5 and p.get("threadId")==plan["thread"] and p.get("expectedTurnId")==tid)
        text=prompt_text(p["input"]);check_prompt(text,plan,record,steer=True)
        record("steer",{"thread":plan["thread"],"turn":tid,"sha256":digest(text),"followup":plan["followup"]})
        reply(out,5,{"turnId":tid})
    event("item/completed",{"item":{"type":"agentMessage","id":"msg","text":"Fixture streaming "+plan["result"]}})
    event("turn/completed",{"turn":{"id":tid,"status":"completed"}})
    record("done",{"thread":plan["thread"],"turn":tid,"sha256":digest("Fixture streaming "+plan["result"])})
    return 0
def invoke(argv,inp,out,cwd,plan,record,hold):
    if probes(argv,out): return 0
    validate_plan(plan)
    if plan["mode"].startswith("chat-"): return app_server(argv,inp,out,cwd,plan,record,hold)
    raise Refusal("Unexpected fixture mode")
def main():
    # Product sanitizer may remove custom env. Bind to the executable's own
    # canonical fixture directory and the same isolated private HOME instead.
    root=Path(__file__).resolve(strict=True).parents[2]
    need(re.fullmatch(r"ge-native-e2e\.[A-Za-z0-9]+",root.name) and root.stat().st_uid==os.getuid() and root.stat().st_mode&0o077==0)
    need({p.name for p in Path("/sys/class/net").iterdir()}=={"lo"})
    need(all(r.split()[0]=="lo" and r.split()[1]!="00000000" for r in Path("/proc/net/route").read_text().splitlines()[1:]))
    home=root/"home";need(Path(os.environ["HOME"]).resolve(strict=True)==home)
    fixture=root/"agent-fixture";exe=fixture/"bin"/"codex";need(Path(__file__).resolve(strict=True)==exe and exe.stat().st_uid==os.getuid() and exe.stat().st_mode&0o077==0)
    argv=sys.argv[1:]
    if probes(argv,sys.stdout):return 0
    cwd=Path.cwd().resolve(strict=True);need(cwd.is_relative_to(root) and (cwd/".git").exists())
    p=fixture/"plan.json";journal=fixture/"journal";need(p.resolve(strict=True)==p and journal.resolve(strict=True)==journal and p.stat().st_size<=32768)
    plan=json.loads(p.read_text());need(re.fullmatch(r"[a-z0-9-]{1,50}",plan["tag"]))
    validate_plan(plan);need(cwd==Path(plan["cwd"]).resolve(strict=True))
    def record(kind,data):
        with (journal/(plan["tag"]+"."+kind+".json")).open("x",encoding="utf-8") as f:json.dump(data,f)
    signal.alarm(60)
    def hold():
        if plan["mode"].endswith("cancel") or plan["mode"].endswith("cancel-resume"):
            time.sleep(45);return
        gate=journal/(plan["tag"]+".release")
        deadline=time.monotonic()+40
        while time.monotonic()<deadline:
            if gate.exists():
                need(not gate.is_symlink() and gate.read_text()=="release\n");return
            time.sleep(.05)
        raise Refusal("fixture release gate timed out")
    result=invoke(argv,sys.stdin,sys.stdout,str(cwd),plan,record,hold)
    if result==7:print("Fixture CLI failed before terminal",file=sys.stderr,flush=True)
    return result
if __name__=="__main__":
    try: sys.exit(main())
    except (Refusal,KeyError,ValueError,OSError,IndexError,TypeError):print("Synthetic fixture refused unexpected context",file=sys.stderr);sys.exit(76)
