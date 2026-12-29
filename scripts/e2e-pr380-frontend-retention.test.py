import hashlib, importlib.util, io, json, os, pathlib, subprocess, sys, unittest, zipfile
p=pathlib.Path(__file__).with_name("e2e-pr380-frontend-retention.py")
spec=importlib.util.spec_from_file_location("gate",p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Checks(unittest.TestCase):
    def test_exact_delta(self):
        a={"old":("100644","a"*40)};b={"old":("100644","b"*40),"new":("100644","c"*40)}
        pins={"old":(a["old"],b["old"]),"new":(None,b["new"])}
        m.exact_delta(a,b,pins)
        for bad in ({**b,"src/main.ts":("100644","d"*40)},{"old":b["old"]},{**b,"new":("100755","c"*40)}):
            with self.assertRaises(ValueError):m.exact_delta(a,bad,pins)
    def archive(self,name="proof.json"):
        b=io.BytesIO()
        with zipfile.ZipFile(b,"w") as z:z.writestr(name,b"{}")
        raw=b.getvalue();return raw,(1,len(raw),hashlib.sha256(raw).hexdigest(),"fixture")
    def test_exact_safe_archive(self):
        raw,pin=self.archive()
        with m.archive(raw,pin) as z:self.assertEqual(z.namelist(),["proof.json"])
        with self.assertRaises(ValueError):m.archive(raw+b"x",pin)
        raw,pin=self.archive("../escape")
        with self.assertRaises(ValueError):m.archive(raw,pin)
    def test_exact_log_digest_no_waiver(self):
        raw=b"2026-12-29T00:00:00Z actual\n"
        self.assertEqual(m.canonical_log(raw,m.sha(raw)),["actual"])
        self.assertEqual(m.canonical_log(raw.replace(b"\n",b"\r\n"),m.sha(raw)),["actual"])
        with self.assertRaises(ValueError):m.canonical_log(raw+b"bad",m.sha(raw))
    def test_focused_receipt_never_equivalent(self):
        self.assertNotEqual(m.OLD_HEAD,m.DIAG_HEAD)
        self.assertEqual(m.OLD_TREE,"6f334eefff91f72c1805d9e54117fc199cb8db30")
        self.assertEqual(sum(row[2] for row in m.VITEST.values()),5772)
    def test_receipt_source_mixed_cannot_pass(self):
        before={};after={"script":("100644","a"*40)}
        with self.assertRaises(ValueError):m.exact_delta(before,after,{})
    def test_required_aggregate_fail_closed(self):
        workflow=(m.ROOT/m.WORKFLOW).read_text()
        scope="github.event_name == 'pull_request' && github.event.pull_request.number == 380 && github.repository_id == '1460836179' && github.repository == 'flowforever/GitEverything'"
        pred="if: always() && !cancelled() && ((needs.pr380_frontend_retention.result == 'skipped' && !("+scope+")) || (needs.pr380_frontend_retention.result == 'success' && needs.pr380_frontend_retention.outputs.retained == 'true' && ("+scope+")))"
        self.assertEqual(workflow.count(pred),2)
        self.assertIn("  build:\n    needs: [checks, vitest]\n    if: always()",workflow)
        # Directly invoke the existing required aggregate, not a replacement
        # implementation. A skipped/cancelled/failed actual prerequisite is red.
        cases=[("success","success",True),("skipped","skipped",False),("failure","success",False),("success","skipped",False),("cancelled","success",False)]
        for checks,vitest,ok in cases:
            r=subprocess.run(["node",str(m.ROOT/"scripts/check-needs-success.mjs")],env={**os.environ,"NEEDS_JSON":json.dumps({"checks":{"result":checks},"vitest":{"result":vitest}})},capture_output=True)
            self.assertEqual(r.returncode==0,ok)
    def test_v4_retains_only_completed_frontend(self):
        workflow=(m.ROOT/m.WORKFLOW).read_text()
        self.assertNotIn("Complete only exact PR380 default preferences geometry",workflow)
        self.assertIn("Record exact completed prior frontend checks, not fresh execution",workflow)
        for name in ("Install pnpm","Install Node","Install dependencies","Typecheck and bundle","Validate modal geometry in Chrome",
                     "Validate desktop, repository and review geometry in Chrome","Lint and format check","Node suites needing node_modules (enforced)"):
            self.assertIn(f"      - name: {name}\n        if: needs.pr380_frontend_retention.outputs.retained != 'true'",workflow)
        self.assertIn("      - name: Retain synthetic visual checks\n        if: always() && needs.pr380_frontend_retention.outputs.retained != 'true'",workflow)
        self.assertEqual(len(m.expected_v3_markers()),26)
        self.assertEqual([r["variant"] for r in m.expected_v3_markers() if r["check"]=="actual-markdown-four-modes-exact-synthetic-sides-and-reload"],["vertical/light","compact/dark","horizontal/light"])
        self.assertEqual(m.V3_RUN,52584621587)
        self.assertEqual(m.V3_AGGREGATE,162711574829)
    def test_wrong_d2d_receipt_or_visual_is_red(self):
        for f in (m.v3_retention_archive,m.v3_visual_archive,m.v3_checks_log):
            with self.assertRaises(ValueError):f(b"not actual completed evidence")
    def test_v5_preserves_exact_v4_required_aggregate(self):
        self.assertEqual(m.V4_RUN,52630338809)
        self.assertEqual(m.V4_AGGREGATE,162867167058)
        self.assertEqual(m.V4_RECEIPT[0],18190468643)
        self.assertEqual(len(m.V4_LOGS),5)
        with self.assertRaises(ValueError):m.v4_retention_archive(b"not actual V4 receipt")
        with self.assertRaises(ValueError):m.checked_v4_log(b"not exact V4 log",m.V4_GATE)
    def test_v6_retains_exact_v5_required_aggregate(self):
        self.assertEqual(m.V5_RUN,52636656275)
        self.assertEqual(m.V5_AGGREGATE,162888338975)
        self.assertEqual(m.V5_RECEIPT[0],18192029010)
        self.assertEqual(len(m.V5_LOGS),5)
        with self.assertRaises(ValueError):m.v5_retention_archive(b"not actual V5 receipt")
        with self.assertRaises(ValueError):m.checked_v5_log(b"not exact V5 log",m.V5_GATE)
if __name__=="__main__":unittest.main()
