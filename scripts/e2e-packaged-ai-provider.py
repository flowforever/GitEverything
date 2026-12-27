#!/usr/bin/python3 -I
"""Closed synthetic Codex CLI fixture for signed GitEverything release UI E2E.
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
def check_prompt(text,plan,record):
    need(all(x in text for x in plan["required"]))
    need(all(x not in text for x in plan.get("forbidden",[])))
    record("prompt",{"sha256":digest(text),"matched":plan["required"],"excluded":plan.get("forbidden",[])})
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
def review(argv,inp,out,cwd,plan,record,hold):
    need(argv[:6]==["--cd",cwd,"--ask-for-approval","never","--sandbox","read-only"])
    args=argv[6:]
    if args[:1]==["-m"]: need(args[1]==plan["model"]);args=args[2:]
    else: need(not plan["model"])
    need(args[:2]==["exec","--json"] and args[-1:]==["-"])
    config_pairs(args[2:-1]);text=inp.read(131073);need(len(text)<=131072)
    record("native-start",{"kind":"review","cwd":cwd,"argv":argv,"pid":os.getpid()});check_prompt(text,plan,record)
    emit(out,{"type":"thread.started","thread_id":plan["thread"]})
    emit(out,{"type":"item.started","item":{"type":"command_execution","command":"cat fixture.txt"}})
    if plan["mode"]=="review-cancel":
        record("ready",{"pid":os.getpid()});hold();raise Refusal("Cancellation fixture was not stopped")
    if plan.get("hold_for_release"):
        record("ready",{"pid":os.getpid()});hold()
    if plan["mode"]=="review-error": return 7
    emit(out,{"type":"item.completed","item":{"type":"agent_message","text":plan["result"]}})
    emit(out,{"type":"turn.completed"});record("done",{"sha256":digest(plan["result"])})
    return 0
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
    record("native-start",{"kind":"chat","cwd":cwd,"thread":plan["thread"],"resumed":resume,"approval":policy})
    check_prompt(prompt_text(turn["input"]),plan,record)
    tid=plan["turn"];reply(out,4,{"turn":{"id":tid,"status":"inProgress"}})
    def event(method,extra): emit(out,{"method":method,"params":{"threadId":plan["thread"],"turnId":tid,**extra}})
    event("item/agentMessage/delta",{"itemId":"msg","delta":"Fixture streaming "})
    if mode in ("chat-cancel","chat-cancel-resume"):
        record("ready",{"pid":os.getpid()});hold();raise Refusal("Cancellation fixture was not stopped")
    if mode=="chat-steer":
        q=read_rpc(inp,"turn/steer");p=q["params"]
        need(q.get("id")==5 and p.get("threadId")==plan["thread"] and p.get("expectedTurnId")==tid)
        text=prompt_text(p["input"]);need(text==plan["followup"])
        record("steer",{"thread":plan["thread"],"turn":tid,"sha256":digest(text)})
        reply(out,5,{"turnId":tid})
    event("item/completed",{"item":{"type":"agentMessage","id":"msg","text":"Fixture streaming "+plan["result"]}})
    event("turn/completed",{"turn":{"id":tid,"status":"completed"}})
    record("done",{"thread":plan["thread"],"turn":tid,"sha256":digest("Fixture streaming "+plan["result"])})
    return 0
def invoke(argv,inp,out,cwd,plan,record,hold):
    if probes(argv,out): return 0
    if plan["mode"].startswith("review-"): return review(argv,inp,out,cwd,plan,record,hold)
    if plan["mode"].startswith("chat-"): return app_server(argv,inp,out,cwd,plan,record,hold)
    raise Refusal("Unexpected fixture mode")
def main():
    root=Path((os.environ.get("GE_RELEASE_E2E_ROOT") or os.environ["GE_UI_ROOT"]));need(root.is_absolute() and root.resolve(strict=True)==root and root.stat().st_mode&0o077==0)
    home=root/"home";need(Path(os.environ["HOME"]).resolve(strict=True)==home)
    fixture=root/"agent-fixture";exe=fixture/"bin"/"codex";need(Path(__file__).resolve(strict=True)==exe and exe.stat().st_mode&0o077==0)
    argv=sys.argv[1:]
    if probes(argv,sys.stdout):return 0
    cwd=Path.cwd().resolve(strict=True);need(cwd.is_relative_to(root) and (cwd/".git").exists())
    p=fixture/"plan.json";journal=fixture/"journal";need(p.resolve(strict=True)==p and journal.resolve(strict=True)==journal and p.stat().st_size<=32768)
    plan=json.loads(p.read_text());need(re.fullmatch(r"[a-z0-9-]{1,50}",plan["tag"]))
    need(plan["mode"] in ("review-ok","review-error","review-cancel","chat-steer","chat-resume","chat-cancel","chat-cancel-resume","chat-ok"))
    need(isinstance(plan["required"],list) and bool(plan["required"]) and all(isinstance(x,str) and (x.startswith("FIXTURE_") or x=="FixtureReviewSkill") for x in plan["required"]))
    need(all(isinstance(x,str) and x.startswith("FIXTURE_") for x in plan.get("forbidden",[])))
    need(plan["model"]=="fixture-model" and re.fullmatch(r"[A-Za-z0-9-]{1,80}",plan["thread"]) and re.fullmatch(r"[A-Za-z0-9-]{1,80}",plan.get("turn","unused")))
    need(isinstance(plan["result"],str) and plan["result"].startswith("Fixture "))
    if "cwd" in plan: need(cwd==Path(plan["cwd"]).resolve(strict=True))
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
