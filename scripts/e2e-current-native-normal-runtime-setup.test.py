import importlib.util, unittest
from unittest.mock import patch,call
from pathlib import Path
P=Path(__file__).with_name("e2e-current-native-normal-runtime-setup.py")
S=importlib.util.spec_from_file_location("setup",P);M=importlib.util.module_from_spec(S);S.loader.exec_module(M)
def fake_sim(plan):
 lines=[f"{sum(v[0] is not None for v in plan.values())} upgraded, {sum(v[0] is None for v in plan.values())} newly installed, 0 to remove and 226 not upgraded."]
 for k,(old,new) in plan.items():lines.append("Inst "+k+(" ["+old+"]" if old else "")+" ("+new+" Ubuntu ["+k.split(":")[1]+"])")
 for k,(_,new) in plan.items():lines.append("Conf "+k+" ("+new+" Ubuntu ["+k.split(":")[1]+"])")
 return ("\n".join(lines)+"\n").encode()
class SetupTests(unittest.TestCase):
 def setUp(self):
  self.expected=M.read_expected(M.ROOT);self.before=dict(self.expected)
  for k,(old,new) in M.TRANSITIONS.items():
   if old is None:self.before.pop(k)
   else:self.before[k]=old
 def test_direct_pins(self):self.assertEqual(len(M.direct_args(self.expected)),19);self.assertTrue(all("=" in x for x in M.direct_args(self.expected)))
 def test_exact_full_old_to_new(self):
  plan=M.planned(self.expected,self.before);self.assertEqual(plan,M.TRANSITIONS)
  r=M.decode_simulation(fake_sim(plan),plan);self.assertEqual((r["upgraded"],r["new"],r["removed"]),(31,238,0))
 def test_exact_or_subset(self):
  self.assertEqual(M.planned(self.expected,self.expected),{})
  k=next(iter(M.TRANSITIONS));partial=dict(self.expected);old,new=M.TRANSITIONS[k]
  if old is None:partial.pop(k)
  else:partial[k]=old
  plan=M.planned(self.expected,partial);self.assertEqual(plan,{k:[old,new]});M.decode_simulation(fake_sim(plan),plan)
 def test_unknown_extra_or_missing(self):
  for x in ({**self.before,"bad:amd64":"1"}, {k:v for k,v in self.before.items() if k!=next(k for k in self.before if k not in M.TRANSITIONS)}):
   with self.assertRaises(ValueError):M.planned(self.expected,x)
 def test_unknown_or_third_version(self):
  for k in (next(k for k in self.before if k not in M.TRANSITIONS),next(k for k,v in M.TRANSITIONS.items() if v[0] is not None)):
   with self.assertRaises(ValueError):M.planned(self.expected,{**self.before,k:"0-unreviewed"})
 def test_wrong_simulations(self):
  plan=M.planned(self.expected,self.before);raw=fake_sim(plan)
  for bad in (raw+b"Remv bsdutils [1]\n",raw.replace(b"31 upgraded",b"32 upgraded",1),raw.replace(b"Inst ",b"Conf ",1),raw.replace(b"Ubuntu [amd64]",b"Ubuntu [i386]",1),raw.replace(b"over",b"wrong") + b"Inst unexpected (1 Ubuntu [amd64])\n",raw.replace(b"bsdutils:amd64",b"unknown:amd64",1),raw.replace(M.TRANSITIONS["bsdutils:amd64"][0].encode(),b"0-wrong",1)):
   with self.assertRaises(ValueError):M.decode_simulation(bad,plan)
 def test_actual_exact_and_wrong(self):
  plan=M.planned(self.expected,self.before)
  lines=["31 upgraded, 238 newly installed, 0 to remove and 226 not upgraded."]+["Unpacking "+k+" ("+v[1]+")"+(" over ("+v[0]+")" if v[0] is not None else "")+" ..." for k,v in plan.items()]
  raw=("\n".join(lines)+"\n").encode();self.assertEqual(M.decode_actual(raw,plan)["actualTransitionCount"],269)
  for bad in (raw+b"Removing unrelated ...\n",raw.replace(b"31 upgraded",b"30 upgraded",1),raw.replace(b"bsdutils:amd64",b"foreign:amd64",1),raw.replace(M.TRANSITIONS["bsdutils:amd64"][0].encode(),b"0-wrong",1)):
   with self.assertRaises(ValueError):M.decode_actual(bad,plan)
 def test_fixed_nonremoving_command_lists(self):
  plan=M.planned(self.expected,self.before);sim=fake_sim(plan)
  lines=["31 upgraded, 238 newly installed, 0 to remove and 226 not upgraded."]+["Unpacking "+k+" ("+v[1]+")"+(" over ("+v[0]+")" if v[0] is not None else "")+" ..." for k,v in plan.items()]
  applied=("\n".join(lines)+"\n").encode()
  raw=lambda d:"".join(k+"="+v+"\n" for k,v in d.items()).encode()
  before,expected=raw(self.before),raw(self.expected)
  self.assertEqual(M.sha(expected),M.ROSTER_SHA)
  with patch.object(M,"verify_host"),patch.object(M,"read_expected",return_value=self.expected),patch.object(M,"system_program",side_effect=lambda p:p),patch.object(M,"actual_roster",side_effect=[before,before,before,expected]),patch.object(M,"command",side_effect=[b"",sim,applied]) as cmd:
   receipt=M.prepare_runtime(M.ROOT)
  args=M.direct_args(self.expected);base=["/usr/bin/sudo","-n","/usr/bin/apt-get"]
  self.assertEqual(cmd.call_args_list,[call(base+["update"],180),call(base+["--simulate","--no-remove","install","-y",*args],180),call(base+["--no-remove","install","-y",*args],600)])
  self.assertEqual(receipt["finalDpkgSha256"],M.ROSTER_SHA)
 def test_duplicate_and_malformed_roster(self):
  for raw in (b"pkg:amd64=1\npkg:amd64=2\n",b"bad\n"):
   with self.assertRaises(ValueError):M.parse_roster(raw)
if __name__=="__main__":unittest.main()
