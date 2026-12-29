"""Offline exact synthetic prompt/argv oracles, not hosted native evidence."""
import importlib.util,pathlib,unittest
p=pathlib.Path(__file__).with_name("e2e-native-integration-agent-fixture.py");spec=importlib.util.spec_from_file_location("fixture",p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_research_prompt_model_and_rejection(self):
  text="You are a research agent in BRAINSTORM mode for a software project. You have READ-ONLY tools\n\n## Repository\nFixtureCheckout\n\n## Topic\n"+m.TOPIC+"\n\nExplore the landscape (repo + web), then surface several distinct directions with prior art."
  self.assertEqual(m.validate_prompt("research",text),m.sha(text));self.assertEqual(m.argv_for("research","/fixture")[1:5],["-s","read-only","-c",'web_search="live"'])
  for bad in (text+"x",text.replace(m.TOPIC,"other"),text.replace("READ-ONLY","write"),text.replace("FixtureCheckout","wrong")):
   with self.assertRaises(ValueError):m.validate_prompt("research",bad)
 def test_automation_exact_local_comparison_no_dirty_or_foreign(self):
  text="Fixture Native Automation PR\nintegration.txt\n-fixture-automation-before\n+fixture-automation-after"
  self.assertEqual(m.validate_prompt("automation",text),m.sha(text));self.assertEqual(m.argv_for("automation","/fixture")[:6],["--cd","/fixture","--ask-for-approval","never","--sandbox","read-only"])
  for bad in (text.replace("Fixture Native Automation PR","other"),text.replace("-fixture-automation-before","wrong"),text+"\ne2e-file.txt",text+"\nFixture Decoy PR"):
   with self.assertRaises(ValueError):m.validate_prompt("automation",bad)
if __name__=="__main__":unittest.main()
