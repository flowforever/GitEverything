import io,json,unittest
from pathlib import Path
ns={"__name__":"fixture_unit"};exec(Path(__file__).with_name("e2e-native-mr-ai-review-fixture.py").read_text(),ns)
cwd="/tmp/ge-native-e2e.ABC123/review";base="a"*40;head="b"*40
def p(step):
 return {"tag":"native-review-"+step,"mode":"review-cancel" if step=="cancel" else "review-ok","model":"fixture-model","head":head,"base":base,"focus":ns["PROMPT"] if step=="prompt" else ns["SKILL"],"result":ns["PROMPT_RESULT"] if step=="prompt" else ns["SKILL_RESULT"]}
def prompt(plan):return "# Synthetic change 4\nfixture.txt\n-before\n+after\n"+('Review focus explicitly selected by the user:\n'+ns["PROMPT"] if plan["focus"]==ns["PROMPT"] else 'User-selected focus: use the installed "'+ns["SKILL"]+'" skill.')
args=["--cd",cwd,"--ask-for-approval","never","--sandbox","read-only","-m","fixture-model","exec","--json","-"]
class Unit(unittest.TestCase):
 def test_skill_and_prompt(self):
  for step in ["skill","prompt"]:
   plan=p(step);out=io.StringIO();log=[];held=[]
   self.assertEqual(ns["invoke"](args,io.StringIO(prompt(plan)),out,cwd,plan,lambda k,v:log.append((k,v)),lambda:held.append(True)),0)
   self.assertEqual(held,[True]);l=dict(log);self.assertEqual(l["prompt"]["exactFocus"],plan["focus"]);self.assertEqual(l["ready"]["pid"],l["native-start"]["pid"]);self.assertEqual(l["done"]["sha256"],ns["digest"](plan["result"]));self.assertIn("turn.completed",out.getvalue())
 def test_cancel_no_terminal(self):
  plan=p("cancel");out=io.StringIO();log=[]
  with self.assertRaises(ns["Refusal"]):ns["invoke"](args,io.StringIO(prompt(plan)),out,cwd,plan,lambda k,v:log.append((k,v)),lambda:None)
  self.assertIn("ready",dict(log));self.assertNotIn("done",dict(log));self.assertNotIn("turn.completed",out.getvalue())
 def test_reject_prompt_wrong_mr_dirty_diff_focus(self):
  plan=p("skill");t=prompt(plan)
  for changed in [t.replace("Synthetic change 4","Synthetic change 5"),t.replace("+after","+different"),t+"local-staged",t.replace(ns["SKILL"],"OtherSkill")]:
   with self.assertRaises(ns["Refusal"]):ns["check_prompt"](changed,plan,lambda *_:None)
 def test_reject_wrong_model_write_argv(self):
  for a in [[x.replace("read-only","workspace-write") for x in args],[x.replace("fixture-model","wrong") for x in args],args+["--dangerous"]]:
   with self.assertRaises(ns["Refusal"]):ns["invoke"](a,io.StringIO(prompt(p("skill"))),io.StringIO(),cwd,p("skill"),lambda *_:None,lambda:None)
if __name__=="__main__":unittest.main(verbosity=2)
