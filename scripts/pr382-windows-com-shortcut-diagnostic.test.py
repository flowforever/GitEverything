import importlib.util
import io
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

spec=importlib.util.spec_from_file_location("diagnostic",Path(__file__).with_name("pr382-windows-com-shortcut-diagnostic.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

def line(name,ms):
    return ("GE_COM_STAGE "+name+" "+str(ms)+"\r\n").encode("ascii")

class FakeProc:
    def __init__(self,output,exit_code=None):
        self.stdout=io.BytesIO(output);self.exit_code=exit_code;self.kills=0;self.waits=0
    def poll(self):return self.exit_code
    def kill(self):self.kills+=1;self.exit_code=1
    def wait(self,timeout):
        self.waits+=1
        if self.exit_code is None:raise subprocess.TimeoutExpired("owned",timeout)
        return self.exit_code

class Tests(unittest.TestCase):
    def test_ordered_exact_markers_and_no_sensitive_output(self):
        self.assertEqual(m.marker(line("startup",0),0,-1),{"stage":"startup","elapsedMs":0})
        for invalid in (line("save_ok",0),line("startup",0)+b"unexpected",b"GE_COM_STAGE startup -1\n",line("startup",120001),line("startup",1),b"private path error\r\n"):
            index=0;last=2 if invalid==line("startup",1) else -1
            self.assertIsNone(m.marker(invalid,index,last))
        self.assertIsNone(m.marker(line("done",100),len(m.STAGES),0))
    def test_complete_exact_process_receipt_requires_every_stage_and_exit_zero(self):
        p=FakeProc(b"".join(line(name,i) for i,name in enumerate(m.STAGES)),0)
        with patch.object(m.subprocess,"Popen",return_value=p) as spawn:
            result=m.supervise(["fixed","-Command"],{"PATH":"fixed"},Path("/fixture"))
        self.assertTrue(result["passed"]);self.assertEqual(result["nextExpected"],None);self.assertEqual(len(result["stages"]),len(m.STAGES))
        self.assertEqual(result["owned"],{"directReaped":True,"directExit":0,"directKilledOnFailure":False});self.assertEqual(p.kills,0);spawn.assert_called_once()
        p=FakeProc(b"".join(line(name,i) for i,name in enumerate(m.STAGES)),5)
        with patch.object(m.subprocess,"Popen",return_value=p):
            result=m.supervise(["fixed"],{},Path("/fixture"))
        self.assertFalse(result["passed"]);self.assertEqual(result["owned"]["directExit"],5);self.assertEqual(p.kills,0)
    def test_timeout_stops_only_exact_owned_child_once(self):
        p=FakeProc(b"",None)
        with patch.object(m,"STARTUP_SECONDS",0),patch.object(m.subprocess,"Popen",return_value=p):
            result=m.supervise(["fixed"],{},Path("/fixture"))
        self.assertFalse(result["passed"]);self.assertEqual(result["reason"],"overall or stage timeout");self.assertEqual(result["nextExpected"],"startup")
        self.assertEqual(p.kills,1);self.assertTrue(result["owned"]["directReaped"]);self.assertTrue(result["owned"]["directKilledOnFailure"])
    def test_unexpected_output_does_not_become_proof_or_expose_text(self):
        raw=b"arbitrary private path\r\n"
        p=FakeProc(line("startup",0)+raw,None)
        with patch.object(m.subprocess,"Popen",return_value=p):
            result=m.supervise(["fixed"],{},Path("/fixture"))
        self.assertFalse(result["passed"]);self.assertEqual(result["nextExpected"],"signature_begin");self.assertEqual(result["unexpectedOutput"],{"bytes":len(raw),"sha256":m.digest(raw)});self.assertNotIn("private path",str(result));self.assertEqual(p.kills,1)
    def test_reader_start_failure_still_reaps_exact_owned_process(self):
        p=FakeProc(b"",None)
        with patch.object(m.subprocess,"Popen",return_value=p),patch.object(m.threading.Thread,"start",side_effect=RuntimeError("failed start")):
            result=m.supervise(["fixed"],{},Path("/fixture"))
        self.assertFalse(result["passed"]);self.assertEqual(result["reason"],"supervision failure: RuntimeError");self.assertEqual(p.kills,1);self.assertTrue(result["owned"]["directReaped"]);self.assertFalse(result["pipeDrained"])
    def test_final_native_wait_cannot_accept_after_overall_deadline(self):
        p=FakeProc(b"".join(line(name,i) for i,name in enumerate(m.STAGES)),0)
        now=[0.0]
        def late_wait(timeout):
            self.assertGreater(timeout,0);self.assertLessEqual(timeout,5);now[0]=m.TOTAL_SECONDS+0.01;return 0
        with patch.object(m.time,"monotonic",side_effect=lambda:now[0]),patch.object(m.subprocess,"Popen",return_value=p),patch.object(p,"wait",side_effect=late_wait):
            result=m.supervise(["fixed"],{},Path("/fixture"))
        self.assertFalse(result["passed"]);self.assertEqual(result["reason"],"overall deadline exceeded at exact exit");self.assertEqual(p.kills,0);self.assertTrue(result["owned"]["directReaped"])
    def test_fixed_command_semantics_and_no_fallback(self):
        script=m.PS_COMMAND
        for marker in m.STAGES:self.assertEqual(script.count("Mark '"+marker+"'"),1)
        self.assertIn("Get-AuthenticodeSignature -LiteralPath $env:GE_DIAGNOSTIC_POWERSHELL",script)
        self.assertIn("New-Object -ComObject WScript.Shell",script)
        self.assertIn("$l.TargetPath=$env:GE_FIXTURE_TARGET",script)
        self.assertIn("$l.Save()",script)
        self.assertIn("$r=$s.CreateShortcut($env:GE_FIXTURE_LNK)",script)
        self.assertIn("$r.TargetPath -ne $env:GE_FIXTURE_TARGET",script)
        self.assertNotIn("ExecutionPolicy",script);self.assertNotIn("Start-Process",script)
if __name__=="__main__":unittest.main()
