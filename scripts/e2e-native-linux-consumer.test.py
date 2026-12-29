import importlib.util
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import urllib.error
spec=importlib.util.spec_from_file_location("consumer",Path(__file__).with_name("e2e-native-linux-consumer.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class ConsumerTest(unittest.TestCase):
    def records(self):
        run={"id":m.RUN,"run_attempt":1,"status":"completed","conclusion":"failure","event":"workflow_dispatch","head_sha":m.PRODUCER,"head_branch":m.old.BRANCH,"path":m.WORKFLOW,"repository":{"id":1460836179},"head_repository":{"id":1460836179}}
        steps=[{"name":n,"status":"completed","conclusion":"success"} for n in ("Verify exact reviewed current Linux source and scope","Authenticate exact previous failed native slot","Verify exact native fixture guards and diagnostic","Build one instrumented nonproduction Linux test executable","Upload immutable native test executable BEFORE the consumer")]
        steps.extend([{"name":"Authenticate exact uploaded artifact service and archive","status":"completed","conclusion":"failure"},{"name":"Verify retained executable and run original full native scenario prerequisites","status":"completed","conclusion":"skipped"}])
        job={"id":m.JOB,"run_id":m.RUN,"run_attempt":1,"status":"completed","conclusion":"failure","name":"Current Linux Native failed-slot retained producer and consumer","steps":steps}
        a={"id":m.ART,"name":m.NAME,"size_in_bytes":m.SIZE,"digest":"sha256:"+m.DIGEST,"expired":False,"workflow_run":{"id":m.RUN,"head_sha":m.PRODUCER,"head_branch":m.old.BRANCH,"repository_id":1460836179,"head_repository_id":1460836179}}
        return run,job,a
    def test_exact_producer_metadata(self):
        m.validate_producer(*self.records())
        for part,key,value in [(0,"head_sha","0"*40),(0,"conclusion","success"),(1,"id",1),(1,"run_attempt",2),(2,"id",1),(2,"digest","sha256:"+"0"*64),(2,"expired",True)]:
            items=self.records();items[part][key]=value
            with self.assertRaises(ValueError):m.validate_producer(*items)
        items=self.records();items[1]["steps"][-1]["conclusion"]="success"
        with self.assertRaises(ValueError):m.validate_producer(*items)
    def test_bounded_read_only_metadata_retry_and_auth_denial(self):
        class Fake:
            def __init__(self,codes):self.codes=list(codes);self.requests=[]
            def open(self,r,timeout):
                self.requests.append(r);code=self.codes.pop(0)
                if code!=200:raise urllib.error.HTTPError(r.full_url,code,"hidden",{},io.BytesIO())
                return object()
        with patch.dict(os.environ,{"GH_TOKEN":"inert-fixture-test"}):
            f=Fake([404,429,503,200]);sleeps=[]
            m.response(f"actions/artifacts/{m.ART}",f,sleeps.append)
            self.assertEqual(sleeps,[1,2,4]);self.assertEqual(len(f.requests),4)
            for code in (401,403,400):
                f=Fake([code]);sleeps=[]
                with self.assertRaises(ValueError):m.response(f"actions/artifacts/{m.ART}",f,sleeps.append)
                self.assertFalse(sleeps);self.assertEqual(len(f.requests),1)
    def test_runtime_mismatch_fail_closed(self):
        actual=dict(m.TOOLS);actual["tauriDriverCargoRegistration"]=""
        with patch.object(m,"verify_image"),patch.object(m,"save_context"),patch.object(m.old,"tools",return_value=actual):m.verify_runtime()
        for k in ("imageVersion","webkitDriverSha256","dpkgRosterSha256","rustcSha256","cargoSha256","node","pnpm"):
            actual=dict(m.TOOLS);actual[k]="wrong"
            with patch.object(m,"verify_image"),patch.object(m,"save_context"),patch.object(m.old,"tools",return_value=actual):
                with self.assertRaises(ValueError):m.verify_runtime()
    def test_runtime_mismatch_receipt_exact_before_refusal(self):
        actual=dict(m.TOOLS);actual["tauriDriverCargoRegistration"]=""
        actual["cargoSha256"]="0"*64
        with patch.object(m,"verify_image"),patch.object(m,"save_context") as save,patch.object(m.old,"tools",return_value=actual):
            with self.assertRaisesRegex(ValueError,"cargoSha256"):m.verify_runtime("consume")
            r=save.call_args.args[0]
            self.assertEqual(r["mismatchedFields"],["cargoSha256"]);self.assertFalse(r["qualified"]);self.assertFalse(r["nativeLaunchAuthorizedByThisReceipt"])
            self.assertEqual(r["fields"]["cargoSha256"],{"expected":m.TOOLS["cargoSha256"],"actual":"0"*64,"matches":False})
    def test_actual_receipt_written_before_refusal(self):
        roster=b"fixture-pkg:amd64=1.0-1\nfixture-lib:all=2:2.3+test~1\n"
        actual=dict(m.TOOLS);actual["tauriDriverCargoRegistration"]="";actual["cargoSha256"]="0"*64;actual["dpkgRosterSha256"]=m.sha(roster)
        with tempfile.TemporaryDirectory() as d:
            out=Path(d)/"ge-native-retained-evidence";out.mkdir()
            with patch.dict(os.environ,{"RUNNER_TEMP":d,"GE_E2E_OUTPUT_DIR":str(out)}),patch.object(m,"verify_image"),patch.object(m.old,"tools",return_value=actual),patch.object(m.old,"command",return_value=roster):
                with self.assertRaisesRegex(ValueError,"cargoSha256,dpkgRosterSha256"):m.verify_runtime("consume")
            record=m.json.loads((out/"runtime-context-consume.json").read_bytes())
            self.assertEqual(record["mismatchedFields"],["cargoSha256","dpkgRosterSha256"])
            self.assertEqual((out/"runtime-dpkg-roster.txt").read_bytes(),roster)
            self.assertFalse(record["qualified"])
    def test_bad_archive_or_manifest_refuses(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"wrong.zip";p.write_bytes(b"fake")
            with self.assertRaises(ValueError):m.archive_contents(p)
        with self.assertRaises(ValueError):m.validate_manifest(b"{}")
    def test_staged_and_actual_launch_bytes_cannot_be_substituted(self):
        binaries={"gitdesktop":b"synthetic1","tauri-driver":b"synthetic2","test-config.json":b"config"}
        files={n:{"sha256":m.sha(b),"size":len(b)} for n,b in binaries.items()}
        with tempfile.TemporaryDirectory() as d,patch.object(m,"scope"),patch.object(m,"verify_runtime"),patch.object(m,"archive_contents",return_value=({"fixed":True},binaries)),patch.object(m,"validate_manifest",return_value={"fixed":True}),patch.object(m,"FILES",files):
            p=Path(d)
            for name,data in {**binaries,"manifest.json":b"fixed"}.items():
                (p/name).write_bytes(data);(p/name).chmod(0o500 if name in {"gitdesktop","tauri-driver"} else 0o400)
            m.check_stage(p,"inert-archive");m.check_launch(p,"inert-archive")
            q=p/"gitdesktop";q.chmod(0o700);q.write_bytes(b"tampered!!");q.chmod(0o500)
            with self.assertRaises(ValueError):m.check_stage(p,"inert-archive")
            with self.assertRaises(ValueError):m.check_launch(p,"inert-archive")
    def test_exact_consumer_route_no_build_and_old_jobs_restored(self):
        source=Path(m.WORKFLOW).read_text()
        previous=m.old.command("git","show",m.PARENT+":"+m.WORKFLOW).decode()
        prefix,job=source.split("  current-linux-retained-context-qualified:\n")
        guard="(github.event_name != 'workflow_dispatch' || github.ref_name != '"+m.BRANCH+"')"
        self.assertEqual(prefix.count(guard),10);self.assertEqual(prefix.replace(guard+" && ",""),previous)
        self.assertNotIn("pnpm tauri build",job);self.assertNotIn("cargo install",job);self.assertNotIn("pnpm install",job)
        self.assertLess(job.index("Authenticate original retained producer"),job.index("Qualify exact runtime fields and only then run retained Linux Native"))
        self.assertIn("--retained-native-consumer",job)
    def test_scope_refuses_local(self):
        with patch.dict(os.environ,{},clear=True):
            with self.assertRaises(ValueError):m.scope()
if __name__=="__main__":unittest.main()
