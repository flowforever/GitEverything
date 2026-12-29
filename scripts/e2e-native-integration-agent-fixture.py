#!/usr/bin/python3 -I
"""Fixed local synthetic CLI for guarded Research/Automation native candidates."""
import hashlib,json,os,sys
from pathlib import Path
TOPIC="Fixture: compare two local design alternatives"
REPORT="# Fixture Research Result\n\nSynthetic local report (no real web source)."
REVIEW="### [LOW] [NEW] integration.txt:1 — Fixture Automation Result\nEvidence: fixture-automation-after.\nImpact: synthetic local review only."
THREAD="00000000-0000-4000-8000-000000000079"
MODEL="fixture-model"
def req(x):
 if not x:raise ValueError("Unexpected fixed synthetic fixture context")
def sha(t):return hashlib.sha256(t.encode()).hexdigest()
def argv_for(mode,repo):
 if mode=="research":return ["exec","-s","read-only","-c",'web_search="live"', "--skip-git-repo-check","--json","-m",MODEL,"-"]
 req(mode=="automation")
 return ["--cd",repo,"--ask-for-approval","never","--sandbox","read-only","-m",MODEL,"exec","--json","-"]
def validate_prompt(mode,text):
 req(isinstance(text,str) and len(text)>0 and len(text)<=131072)
 if mode=="research":
  tail="## Repository\nFixtureCheckout\n\n## Topic\n"+TOPIC+"\n\nExplore the landscape (repo + web), then surface several distinct directions with prior art."
  req(text.startswith("You are a research agent in BRAINSTORM mode for a software project. You have READ-ONLY tools") and text.endswith(tail) and text.count(TOPIC)==1)
 else:
  req(mode=="automation" and "Fixture Native Automation PR" in text and "integration.txt" in text and "-fixture-automation-before" in text and "+fixture-automation-after" in text and "e2e-file.txt" not in text and "Fixture Decoy PR" not in text)
 return sha(text)
def event(x):print(json.dumps(x),flush=True)
def run():
 exe=Path(__file__).resolve(strict=True);root=exe.parents[2];base=root/"integration-agent";repo=root/"home"/"FixtureCheckout"
 req(exe==base/"bin"/"codex" and root.name.startswith("ge-native-e2e.") and root.stat().st_uid==os.getuid() and root.stat().st_mode&0o077==0 and Path(os.environ["HOME"]).resolve(strict=True)==root/"home")
 req({x.name for x in Path("/sys/class/net").iterdir()}=={"lo"} and all(r.split()[0]=="lo" and r.split()[1]!="00000000" for r in Path("/proc/net/route").read_text().splitlines()[1:]))
 argv=sys.argv[1:]
 if argv==["--version"]:print("codex-cli 0.0.0-fixture");return
 if argv==["login","status"]:print("Logged in using ChatGPT (synthetic fixture)");return
 if argv==["debug","models"]:event({"models":[{"slug":MODEL,"visibility":"list","priority":1,"supported_in_api":True}]});return
 mode=(base/"mode").read_text();req(mode in ("research","automation") and Path.cwd().resolve(strict=True)==repo and argv==argv_for(mode,str(repo)))
 data=sys.stdin.read(131073);promptsha=validate_prompt(mode,data)
 parent=os.getppid();start=Path(f"/proc/{parent}/stat").read_text().rsplit(")",1)[1].strip().split()[19];parentexe=os.readlink(f"/proc/{parent}/exe");req(parentexe==str(root/"gitdesktop"))
 result=REPORT if mode=="research" else REVIEW
 with (base/"started.json").open("x",encoding="utf8") as f:json.dump({"mode":mode,"cwd":str(repo),"argv":argv,"promptSha256":promptsha,"parentPid":parent,"parentStart":start,"parentExe":parentexe,"resultSha256":sha(result)},f)
 event({"type":"thread.started","thread_id":THREAD})
 event({"type":"item.completed","item":{"type":"agent_message","text":result}})
 event({"type":"turn.completed"})
if __name__=="__main__":
 try:run()
 except (ValueError,OSError,KeyError,IndexError,TypeError):print("Fixed synthetic integration CLI refused unexpected context",file=sys.stderr);sys.exit(76)
