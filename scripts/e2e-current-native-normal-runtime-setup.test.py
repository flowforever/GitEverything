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
  raw=(M.ROOT/"test/e2e/current-native-normal-runtime-dpkg-roster.txt").read_bytes()
  self.assertEqual(M.sha(raw),"b4454d8ed901b6a3da413fd32f9ea2cc780cc497d94851a2a1ccfc8cbd12a98c") # old exact roster is only a unit fixture
  self.expected=M.parse_roster(raw);self.before=dict(self.expected)
  for k,(old,new) in M.TRANSITIONS.items():
   if old is None:self.before.pop(k)
   else:self.before[k]=old
 def test_direct_pins(self):self.assertEqual(len(M.direct_args(self.expected)),19);self.assertTrue(all("=" in x for x in M.direct_args(self.expected)))
 def test_exact_full_old_to_new(self):
  plan=M.planned(self.expected,self.before);self.assertEqual(plan,M.TRANSITIONS)
  r=M.decode_simulation(fake_sim(plan),plan,self.expected);self.assertEqual((r["upgraded"],r["new"],r["removed"]),(31,238,0))
 def test_exact_or_subset(self):
  self.assertEqual(M.planned(self.expected,self.expected),{})
  k=next(iter(M.TRANSITIONS));partial=dict(self.expected);old,new=M.TRANSITIONS[k]
  if old is None:partial.pop(k)
  else:partial[k]=old
  plan=M.planned(self.expected,partial);self.assertEqual(plan,{k:[old,new]});M.decode_simulation(fake_sim(plan),plan,self.expected)
 def test_unknown_extra_or_missing(self):
  for x in ({**self.before,"bad:amd64":"1"}, {k:v for k,v in self.before.items() if k!=next(k for k in self.before if k not in M.TRANSITIONS)}):
   with self.assertRaises(ValueError):M.planned(self.expected,x)
 def test_unknown_or_third_version(self):
  for k in (next(k for k in self.before if k not in M.TRANSITIONS),next(k for k,v in M.TRANSITIONS.items() if v[0] is not None)):
   with self.assertRaises(ValueError):M.planned(self.expected,{**self.before,k:"0-unreviewed"})
 def test_wrong_simulations(self):
  plan=M.planned(self.expected,self.before);raw=fake_sim(plan)
  for bad in (raw+b"Remv bsdutils [1]\n",raw.replace(b"31 upgraded",b"32 upgraded",1),raw.replace(b"Inst ",b"Conf ",1),raw.replace(b"Ubuntu [amd64]",b"Ubuntu [i386]",1),raw.replace(b"over",b"wrong") + b"Inst unexpected (1 Ubuntu [amd64])\n",raw.replace(b"bsdutils:amd64",b"unknown:amd64",1),raw.replace(M.TRANSITIONS["bsdutils:amd64"][0].encode(),b"0-wrong",1)):
   with self.assertRaises(ValueError):M.decode_simulation(bad,plan,self.expected)
 def test_documented_empty_and_typed_annotations(self):
  plan=M.planned(self.expected,self.before);raw=fake_sim(plan)
  lines=raw.decode().splitlines();i=next(i for i,l in enumerate(lines) if l.startswith("Inst "));j=next(i for i,l in enumerate(lines) if l.startswith("Conf "))
  original=lines[i];current=original.split(" ")[1];untouched=[k for k in self.expected if k not in plan]
  active=[k for k in plan if k!=current]
  for suffix in (" []"," ["+current+" on "+active[0]+"]"," ["+current+" on "+active[0]+"] ["+active[1]+" on "+active[2]+"] []"," ["+current+" on "+active[0]+"] ["+untouched[0]+" "+untouched[1]+" ]"," ["+untouched[0]+" ]"):
   good=lines.copy();good[i]=original+suffix
   self.assertEqual(M.decode_simulation(("\n".join(good)+"\n").encode(),plan,self.expected)["transitionCount"],269)
  good=lines.copy();good[j]+=" []";M.decode_simulation(("\n".join(good)+"\n").encode(),plan,self.expected)
 def test_documented_suffix_rejects_untyped_broken_and_unknown(self):
  plan=M.planned(self.expected,self.before);lines=fake_sim(plan).decode().splitlines()
  i=next(i for i,l in enumerate(lines) if l.startswith("Inst "));j=next(i for i,l in enumerate(lines) if l.startswith("Conf "));current=lines[i].split(" ")[1]
  untouched=[k for k in self.expected if k not in plan];active=[k for k in plan if k!=current]
  for suffix in (" [secret-unrecognized:amd64 ]"," [word]"," ["+untouched[0]+"]"," ["+untouched[0]+" "+untouched[0]+" ]"," ["+current+" ]"," ["+untouched[0]+" on "+untouched[1]+"]"," ["+current+" on "+active[0]+"] [] []"," [] ["+current+" on "+active[0]+"]"," [[secret]]"," ["+current+" on secret-unrecognized:amd64]"):
   bad=lines.copy();bad[i]+=suffix
   with self.assertRaises(ValueError) as error:M.decode_simulation(("\n".join(bad)+"\n").encode(),plan,self.expected)
   msg=str(error.exception);self.assertIn("sha256=",msg);self.assertIn("bytes=",msg);self.assertNotIn("secret",msg);self.assertLess(len(msg),300)
  for row in ("Conf "+current+" broken",lines[j]+" ["+current+" on "+active[0]+"]","E: Conf Broken "+current,"Fatal, conflicts violated "+current):
   bad=lines.copy();bad[j]=row
   with self.assertRaises(ValueError):M.decode_simulation(("\n".join(bad)+"\n").encode(),plan,self.expected)
  # Source ShortBreaks excludes packages already operated on.
  k=next(k for k,x in enumerate(lines) if k>i and x.startswith("Inst "));bad=lines.copy();bad[k]+=" ["+current+" ]"
  with self.assertRaises(ValueError):M.decode_simulation(("\n".join(bad)+"\n").encode(),plan,self.expected)
 def test_exact_upstream_empty_and_multi_pair_examples(self):
  # Exact action rows from apt 2.8.4ubuntu0.1 integration tests, joined
  # here to a small independent artificial plan/summary for parser coverage.
  plan={"libdb-dev:amd64":["5.1.7","5.3.0"]};expected={k:v[1] for k,v in plan.items()}
  raw=b"1 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.\nInst libdb-dev [5.1.7] (5.3.0 unversioned [amd64]) []\nConf libdb-dev (5.3.0 unversioned [amd64])\n"
  self.assertEqual(M.decode_simulation(raw,plan,expected)["transitionCount"],1)
  plan={k:["1","2"] for k in ("libgl1-foo-glx:amd64","libgl1-foo-glx:i386","foo-driver:amd64")};expected={k:v[1] for k,v in plan.items()}
  rows=["3 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.","Inst libgl1-foo-glx [1] (2 stable [amd64]) [libgl1-foo-glx:amd64 on libgl1-foo-glx:i386] [libgl1-foo-glx:i386 on libgl1-foo-glx:amd64] [foo-driver:amd64 on libgl1-foo-glx:amd64] [libgl1-foo-glx:i386 foo-driver:amd64 ]","Inst libgl1-foo-glx:i386 [1] (2 stable [i386]) [foo-driver:amd64 on libgl1-foo-glx:amd64] [foo-driver:amd64 on libgl1-foo-glx:i386] [foo-driver:amd64 ]","Inst foo-driver [1] (2 stable [amd64]) []","Conf libgl1-foo-glx (2 stable [amd64])","Conf libgl1-foo-glx:i386 (2 stable [i386])","Conf foo-driver (2 stable [amd64])"]
  self.assertEqual(M.decode_simulation(("\n".join(rows)+"\n").encode(),plan,expected)["transitionCount"],3)
  rows[1]+="x"*(M.MAX_SIM_ROW+1)
  with self.assertRaises(ValueError) as error:M.decode_simulation(("\n".join(rows)+"\n").encode(),plan,expected)
  self.assertIn("oversize action row",str(error.exception));self.assertLess(len(str(error.exception)),300)
 def test_official_native_all_annotation_mapping(self):
  # apt's package iterator maps all→native, but version arch stays all.
  # Only the annotation token is normalized, never the actual action row.
  plan={"bar:amd64":["1","2"],"foo:all":["1","2"]};expected={"bar:amd64":"2","foo:all":"2","idle:all":"1","quiet:amd64":"1"}
  rows=["2 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.","Inst bar [1] (2 stable [amd64]) [foo:amd64 on bar:amd64] [foo:amd64 idle:amd64 ]","Inst foo [1] (2 stable [all]) []","Conf bar (2 stable [amd64])","Conf foo (2 stable [all])"]
  self.assertEqual(M.decode_simulation(("\n".join(rows)+"\n").encode(),plan,expected)["transitionCount"],2)
  self.assertEqual(M.canonical_annotation("foo:amd64",expected),"foo:all")
  self.assertEqual(M.canonical_annotation("bar:amd64",expected),"bar:amd64")
  self.assertEqual(M.canonical_annotation("foo:amd64",{**expected,"foo:amd64":"2"}),"foo:amd64")
  self.assertIsNone(M.canonical_annotation("foo:amd64",{**expected,"foo:i386":"2"}))
  for tok in ("foo:i386","foo:any","unknown:amd64"):
   self.assertIsNone(M.canonical_annotation(tok,expected))
  for replacement in (" [foo:i386 on bar:amd64]"," [foo:any on bar:amd64]"," [unknown:amd64 on bar:amd64]"," [idle:amd64 on quiet:amd64]"," [foo:amd64 foo:all ]"," [bar:amd64 ]"):
   bad=rows.copy();bad[1]="Inst bar [1] (2 stable [amd64])"+replacement
   with self.assertRaises(ValueError):M.decode_simulation(("\n".join(bad)+"\n").encode(),plan,expected)
  with self.assertRaises(ValueError):M.decode_simulation(("\n".join(rows)+"\n").encode(),plan,{**expected,"foo:i386":"2"})
  bad=rows.copy();bad[2]="Inst foo [1] (2 stable [amd64])"
  with self.assertRaises(ValueError):M.decode_simulation(("\n".join(bad)+"\n").encode(),plan,expected)
  bad=rows.copy();bad[2]+=" [foo:amd64 ]"
  with self.assertRaises(ValueError):M.decode_simulation(("\n".join(bad)+"\n").encode(),plan,expected)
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
  before,expected=M.canonical_roster(self.before),M.canonical_roster(self.expected)
  with patch.object(M,"verify_host"),patch.object(M,"dpkg_complete") as audit,patch.object(M,"system_program",side_effect=lambda p:p),patch.object(M,"actual_roster",side_effect=[before,before,before,expected]),patch.object(M,"command",side_effect=[b"",sim,applied]) as cmd:
   receipt=M.prepare_runtime(M.ROOT)
  args=M.direct_args(self.expected);base=["/usr/bin/sudo","-n","/usr/bin/apt-get"]
  self.assertEqual(cmd.call_args_list,[call(base+["update"],180),call(base+["--simulate","--no-remove","install","-y",*args],180),call(base+["--no-remove","install","-y",*args],600)])
  self.assertEqual(audit.call_count,4)
  self.assertEqual(receipt["finalDpkgSha256"],M.sha(expected));self.assertEqual(receipt["predictedDpkgSha256"],M.sha(expected))
 def test_exact_current_prediction_and_subset(self):
  before,expected=M.canonical_roster(self.before),M.canonical_roster(self.expected)
  self.assertEqual(M.PRODUCER_ROSTER_SHA,"b133a57fc05f3a9f4e93ac9ec797a50f75072690ac4c6e2554ec3a2d48898156")
  a,plan,b=M.qualify_current_host(before);self.assertEqual((a,plan,b),(self.expected,M.TRANSITIONS,expected))
  self.assertNotEqual(M.sha(b),M.PRODUCER_ROSTER_SHA) # distinct observed host, never equivalence
  a,plan,b=M.qualify_current_host(expected);self.assertEqual((a,plan,b),(self.expected,{},expected))
  p=dict(self.expected);k=next(iter(M.TRANSITIONS));p[k]=M.TRANSITIONS[k][0]
  a,plan,b=M.qualify_current_host(M.canonical_roster(p));self.assertEqual((a,plan,b),(self.expected,{k:M.TRANSITIONS[k]},expected))
 def test_unrelated_host_drift_allowed_but_exactly_preserved(self):
  idle=next(k for k in self.before if k not in M.TRANSITIONS and k not in M.DIRECT_PINS)
  for x in ({**self.before,"other-host-package:amd64":"1"},{k:v for k,v in self.before.items() if k!=idle},{**self.before,idle:"0-observed"}):
   expected,plan,raw=M.qualify_current_host(M.canonical_roster(x))
   self.assertEqual(plan,M.TRANSITIONS)
   self.assertEqual({k:v for k,v in expected.items() if k not in M.TRANSITIONS},{k:v for k,v in x.items() if k not in M.TRANSITIONS})
   self.assertNotEqual(M.sha(raw),M.PRODUCER_ROSTER_SHA)
 def test_prediction_refuses_required_missing_different_duplicate_arch_order(self):
  before=M.canonical_roster(self.before)
  required=next(k for k in M.DIRECT_PINS if k not in M.TRANSITIONS);upgrade=next(k for k,v in M.TRANSITIONS.items() if v[0] is not None);new=next(k for k,v in M.TRANSITIONS.items() if v[0] is None)
  wrong=[{k:v for k,v in self.before.items() if k!=required},{**self.before,required:"0-wrong"},{k:v for k,v in self.before.items() if k!=upgrade},{**self.before,upgrade:"0-wrong"},{**self.before,new:"0-wrong"},{**self.before,upgrade.split(":")[0]+":i386":"1"},{**self.before,new.split(":")[0]+":amd64":"1"}]
  for bad in wrong:
   with self.assertRaises(ValueError):M.qualify_current_host(M.canonical_roster(bad))
  for bad in (before+before.splitlines(keepends=True)[0],b"".join(reversed(before.splitlines(keepends=True))),before.replace(b"\n",b"\r\n"),before[:-1]):
   with self.assertRaises(ValueError):M.qualify_current_host(bad)
 def test_wrong_required_or_dpkg_audit_blocks_all_mutation(self):
  required=next(k for k in M.DIRECT_PINS if k not in M.TRANSITIONS)
  before=M.canonical_roster({**self.before,required:"0-wrong"})
  with patch.object(M,"verify_host"),patch.object(M,"dpkg_complete"),patch.object(M,"actual_roster",return_value=before),patch.object(M,"command") as cmd:
   with self.assertRaisesRegex(ValueError,"unsupported required current package version"):M.prepare_runtime(M.ROOT)
   cmd.assert_not_called()
  with patch.object(M,"verify_host"),patch.object(M,"system_program",side_effect=lambda p:p),patch.object(M,"actual_roster") as roster,patch.object(M,"command",return_value=b"unfinished") as cmd:
   with self.assertRaisesRegex(ValueError,"unfinished dpkg"):M.prepare_runtime(M.ROOT)
   cmd.assert_called_once_with(["/usr/bin/dpkg","--audit"],30,True);roster.assert_not_called()
 def test_success_receipt_distinct_host_scope(self):
  before=M.canonical_roster(self.expected)
  with patch.object(M,"verify_host"),patch.object(M,"dpkg_complete"),patch.object(M,"actual_roster",return_value=before),patch.object(M,"command") as cmd:
   r=M.prepare_runtime(M.ROOT)
   cmd.assert_not_called()
  self.assertTrue(r["qualifiedCurrentHostSetup"]);self.assertFalse(r["producerRuntimeEquivalent"]);self.assertEqual(r["qualificationScope"],"observed-current-host");self.assertEqual(r["finalDpkgSha256"],M.sha(before))
 def test_duplicate_and_malformed_roster(self):
  for raw in (b"pkg:amd64=1\npkg:amd64=2\n",b"bad\n"):
   with self.assertRaises(ValueError):M.parse_roster(raw)
if __name__=="__main__":unittest.main()
