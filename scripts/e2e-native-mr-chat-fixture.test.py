import io,json,unittest
from pathlib import Path
ns={"__name__":"fixture_test"};exec(Path(__file__).with_name("e2e-native-mr-chat-fixture.py").read_text(),ns)
cwd="/tmp/ge-native-e2e.ABC123/signed-forge-X/FixtureLinked"; base="a"*40;head="b"*40
def plan(step):
 return {"tag":"native-chat-"+step,"mode":{"first":"chat-steer","cancel":"chat-cancel-resume","resume":"chat-resume"}[step],"model":"fixture-model","thread":"fixture-native-mr-chat-thread","turn":"fixture-turn-"+step,"approval":"on-request","reviewer":"auto_review","cwd":cwd,"base":base,"head":head,"required":["FIXTURE_CHAT_"+step.upper()],"forbidden":["local-staged","local-unstaged"],"followup":"FIXTURE_CHAT_FOLLOWUP","mrUrl":"https://gitlab.e2e.test/team/project/-/merge_requests/4","expectedFirst":step=="first","result":{"first":"Fixture first complete","cancel":"Fixture forbidden cancelled completion","resume":"Fixture resumed complete"}[step]}
def prompt(p,steer=False):
 return (("MR: "+p["mrUrl"]+"\n") if p["expectedFirst"] and not steer else "")+"Section: Changes\n<current-file>\nPath: fixture.txt\nBefore: "+base+":fixture.txt\nAfter: "+head+":fixture.txt\n</current-file>\nPermission mode: Read-only\nWorking checkout: "+cwd+"\n<user-message>\n"+(p["followup"] if steer else p["required"][0])+"\n</user-message>"
def wire(p,wrong_thread=False):
 req={"cwd":cwd,"sandbox":"read-only","model":p["model"],"approvalPolicy":"on-request","approvalsReviewer":"auto_review"}
 if not p["expectedFirst"]:req.update(threadId="wrong" if wrong_thread else p["thread"],excludeTurns=True)
 msgs=[{"id":1,"method":"initialize","params":{}},{"method":"initialized"},{"id":2,"method":"config/read","params":{"cwd":cwd,"includeLayers":False}},{"id":3,"method":"thread/start" if p["expectedFirst"] else "thread/resume","params":req},{"id":4,"method":"turn/start","params":{"threadId":p["thread"],"input":[{"type":"text","text":prompt(p)}],"approvalPolicy":"on-request","approvalsReviewer":"auto_review","sandboxPolicy":{"type":"readOnly","networkAccess":False}}}]
 if p["expectedFirst"]:msgs.append({"id":5,"method":"turn/steer","params":{"threadId":p["thread"],"expectedTurnId":p["turn"],"input":[{"type":"text","text":prompt(p,True)}]}})
 return "\n".join(map(json.dumps,msgs))+"\n"
class Unit(unittest.TestCase):
 def run_fixture(self,p,hold=lambda:None,wrong=False):
  out=io.StringIO();log=[];rc=ns["invoke"](["app-server","--listen","stdio://"],io.StringIO(wire(p,wrong)),out,cwd,p,lambda k,v:log.append((k,v)),hold);return rc,out.getvalue(),dict(log)
 def test_exact_native_prompt_and_steering(self):
  p=plan("first");rc,out,log=self.run_fixture(p);self.assertEqual(rc,0);self.assertIn("turn/completed",out);self.assertEqual(log["steer"]["turn"],p["turn"]);self.assertTrue(log["prompt"]["exactMrLink"]);self.assertFalse(log["steer-prompt"]["exactMrLink"]);self.assertEqual(log["prompt"]["head"],head)
 def test_resume_exact_original_thread(self):
  p=plan("resume");holds=[];rc,out,log=self.run_fixture(p,hold=lambda:holds.append("released"));self.assertEqual(rc,0);self.assertEqual(log["native-start"]["thread"],p["thread"]);self.assertTrue(log["native-start"]["resumed"]);self.assertFalse(log["prompt"]["exactMrLink"]);self.assertEqual(log["ready"]["pid"],log["native-start"]["pid"]);self.assertEqual(holds,["released"])
 def test_cancel_has_no_success(self):
  p=plan("cancel");out=io.StringIO();log=[]
  with self.assertRaises(ns["Refusal"]):ns["invoke"](["app-server","--listen","stdio://"],io.StringIO(wire(p)),out,cwd,p,lambda k,v:log.append((k,v)),lambda:None)
  self.assertIn("ready",dict(log));self.assertNotIn("done",dict(log));self.assertNotIn("turn/completed",out.getvalue())
 def test_reject_foreign_wrong_revision_and_dirty_data(self):
  p=plan("first");text=prompt(p)
  for bad in [text.replace(head,base),text.replace("/merge_requests/4","/merge_requests/5"),text+"local-staged",text.replace(cwd,"/foreign"),text.replace("Permission mode: Read-only","Permission mode: Allow edits")]:
   with self.assertRaises(ns["Refusal"]):ns["check_prompt"](bad,p,lambda *_:None)
 def test_reject_wrong_resume(self):
  with self.assertRaises(ns["Refusal"]):self.run_fixture(plan("resume"),wrong=True)
if __name__=="__main__":unittest.main(verbosity=2)
