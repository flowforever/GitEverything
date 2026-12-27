import copy
import hashlib
import importlib.util
import io
import json
import pathlib
import tempfile
import unittest
import zipfile

SPEC = importlib.util.spec_from_file_location("shadow", pathlib.Path(__file__).with_name("e2e-renderer-shadow-artifacts.py"))
M = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(M)
CTX = {"run": 123, "attempt": 2, "head": "a"*40, "source": "b"*40}
TREE = "c"*40
TIME = "2026-12-27T00:00:00Z"
END = "2026-12-27T00:02:00Z"


def enc(value):
    return json.dumps(value).encode()


def archive(files):
    raw=io.BytesIO()
    with zipfile.ZipFile(raw,"w") as z:
        for name,value in files.items():
            z.writestr(name,value)
    return raw.getvalue()


def test_data():
    run={"id":123,"run_attempt":2,"repository":{"id":M.REPO_ID},"event":"pull_request","head_branch":M.BRANCH,"head_sha":CTX["head"],"path":M.WORKFLOW}
    commit={"sha":CTX["source"],"tree":{"sha":TREE},"parents":[{"sha":CTX["head"]}]}
    jobs=[]
    artifacts=[]
    zip_bytes={}
    prefix="e2e-renderer-shadow-123-attempt-2-"
    entries=[(f"Renderer shadow shard ({s})",prefix+s) for s in M.SHARDS]+[("renderer","e2e-renderer-123-attempt-2")]
    for i,(job,name) in enumerate(entries,1):
        jobs.append({"id":100+i,"name":job,"run_id":123,"run_attempt":2,"status":"completed","conclusion":"success","started_at":TIME,"completed_at":END,"head_sha":CTX["head"]})
        data=archive({"shard-result.json":"{}"}) if job!="renderer" else archive({"browser-suite-result.json":"{}"})
        artifacts.append({"id":200+i,"name":name,"expired":False,"workflow_run":{"id":123,"head_sha":CTX["head"],"repository_id":M.REPO_ID},"size_in_bytes":len(data),"digest":"sha256:"+hashlib.sha256(data).hexdigest()})
        zip_bytes[200+i]=data
    return run,commit,jobs,artifacts,zip_bytes


def get_stub(data, override=None):
    run,commit,jobs,artifacts,zips=data
    def get(endpoint):
        if override and endpoint in override:
            return override[endpoint]
        if endpoint=="actions/runs/123":return enc(run)
        if endpoint==f"git/commits/{CTX['source']}":return enc(commit)
        if endpoint.startswith("actions/runs/123/attempts/2/jobs?"):return enc({"total_count":len(jobs),"jobs":jobs})
        if endpoint.startswith("actions/runs/123/artifacts?"):return enc({"total_count":len(artifacts),"artifacts":artifacts})
        if endpoint.startswith("actions/artifacts/"):
            parts=endpoint.split("/")
            id=int(parts[2])
            if len(parts)==4:return zips[id]
            return enc(next(a for a in artifacts if a["id"]==id))
        raise ValueError("unexpected API query")
    return get


class ShadowArtifactTests(unittest.TestCase):
    def test_scope_exact_repo_pr_branch_event_only(self):
        event={"number":351,"pull_request":{"head":{"ref":M.BRANCH,"sha":CTX["head"],"repo":{"id":M.REPO_ID,"full_name":M.REPO}},"base":{"repo":{"id":M.REPO_ID}}}}
        env={"GITHUB_ACTIONS":"true","GITHUB_REPOSITORY":M.REPO,"GITHUB_EVENT_NAME":"pull_request","GITHUB_HEAD_REF":M.BRANCH,"GITHUB_SHA":CTX["source"],"GITHUB_RUN_ID":"123","GITHUB_RUN_ATTEMPT":"2"}
        self.assertEqual(M.exact_scope(event,env),CTX)
        for bad in [{"GITHUB_EVENT_NAME":"schedule"},{"GITHUB_REPOSITORY":"untrusted/repo"},{"GITHUB_HEAD_REF":"master"},{"GITHUB_RUN_ATTEMPT":"1x"}]:
            with self.assertRaises(ValueError):M.exact_scope(event,{**env,**bad})
        for number in [350,352]:
            with self.assertRaises(ValueError):M.exact_scope({**event,"number":number},env)
        wrong=copy.deepcopy(event);wrong["pull_request"]["head"]["repo"]["id"]=1
        with self.assertRaises(ValueError):M.exact_scope(wrong,env)

    def test_successful_exact_api_verification_and_strict_unpack(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d)/"shadow"
            M.download(root,CTX,TREE,get_stub(test_data()))
            p=json.loads((root/"artifact-provenance.json").read_text())
            self.assertEqual(set(p["shards"]),set(M.SHARDS))
            self.assertEqual(p["source"],CTX["source"])
            self.assertEqual(p["attempt"],2)
            self.assertEqual(len({s["artifactId"] for s in p["shards"].values()}),5)
            self.assertTrue((root/"serial.zip").is_file())
            self.assertTrue(all((root/"input"/s/"shard-result.json").is_file() for s in M.SHARDS))

    def reject(self, data=None, override=None, **kwargs):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):
                M.download(pathlib.Path(d)/"shadow",CTX,TREE,get_stub(data or test_data(),override),**kwargs)

    def test_run_checkout_and_attempt_mismatch(self):
        for field,value in [("run_attempt",1),("head_sha","d"*40),("head_branch","master"),("path","other.yml")]:
            data=test_data();data[0][field]=value;self.reject(data)
        data=test_data();data[1]["tree"]["sha"]="d"*40;self.reject(data)
        data=test_data();data[1]["parents"]=[];self.reject(data)

    def test_failed_matrix_and_missing_duplicate_wrong_attempt_jobs_fail_closed(self):
        self.reject(matrix_result="failure")
        data=test_data();data[2][0]["conclusion"]="failure";self.reject(data)
        data=test_data();data[2].pop(0);self.reject(data)
        data=test_data();data[2].append({**data[2][0],"id":999});self.reject(data)
        data=test_data();data[2][0]["run_attempt"]=1;self.reject(data)
        data=test_data();data[2][0]["status"]="in_progress";self.reject(data)

    def test_artifact_name_run_digest_metadata_and_raw_zip_fail_closed(self):
        data=test_data();data[3].pop(0);self.reject(data)
        data=test_data();data[3].append({**data[3][0],"id":999});self.reject(data)
        data=test_data();data[3][0]["workflow_run"]["repository_id"]=1;self.reject(data)
        data=test_data();data[3][0]["expired"]=True;self.reject(data)
        data=test_data();data[3][0]["digest"]=None;self.reject(data)
        data=test_data();self.reject(data,{"actions/artifacts/201":enc({**data[3][0],"digest":"sha256:"+"0"*64})})
        self.reject(override={"actions/artifacts/201/zip":b"bad bytes"})
        data=test_data();bad=archive({"wrong-file":"x"});data[4][201]=bad;data[3][0]["digest"]="sha256:"+hashlib.sha256(bad).hexdigest();self.reject(data)

    def test_canonical_requires_all_five_fresh_shards_without_serial(self):
        data=test_data()
        data[2].pop()
        data[3].pop()
        data[4].pop(206)
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d)/"canonical"
            M.download(root,CTX,TREE,get_stub(data),canonical=True,serial_result=None)
            p=json.loads((root/"artifact-provenance.json").read_text())
            self.assertIsNone(p["serial"])
            self.assertFalse((root/"serial.zip").exists())
            self.assertEqual(set(p["shards"]),set(M.SHARDS))
            self.assertEqual(p["scope"],"controlled canonical renderer shards; partial subchecks only")
            self.assertTrue(all((root/"input"/s/"shard-result.json").is_file() for s in M.SHARDS))

    def test_canonical_fails_closed_on_serial_result_duplicate_or_missing_shard(self):
        self.reject(canonical=True,serial_result=None) # prior canonical artifact exists
        data=test_data();data[3].pop();self.reject(data,canonical=True,serial_result="success")
        for failure in ("missing","failed","wrong-attempt","digest","size","extra"):
            data=test_data();data[3].pop()
            if failure=="missing":data[3].pop(0)
            if failure=="failed":data[2][0]["conclusion"]="failure"
            if failure=="wrong-attempt":data[2][0]["run_attempt"]=1
            if failure=="digest":data[3][0]["digest"]="sha256:"+"0"*64
            if failure=="size":data[3][0]["size_in_bytes"]+=1
            if failure=="extra":data[3].append({**data[3][0],"id":999})
            self.reject(data,canonical=True,serial_result=None)
        self.reject(canonical=True,serial_result=None,matrix_result="cancelled")
        self.reject(canonical=True,serial_result=None,matrix_result="skipped")

    def test_scoped_workflow_keeps_mandatory_job_and_original_serial_route(self):
        workflow=pathlib.Path(__file__).parent.parent.joinpath(".github/workflows/e2e-regression.yml").read_text()
        renderer=workflow.split("  renderer:\n",1)[1].split("  renderer-shadow-shard:\n",1)[0]
        matrix=workflow.split("  renderer-shadow-shard:\n",1)[1].split("  native-linux:\n",1)[0]
        scope=next(line.strip()[4:] for line in matrix.splitlines() if line.startswith("    if: "))
        self.assertIn("CONTROLLED_SHARDS: "+scope,renderer)
        self.assertIn("needs: [renderer-shadow-shard]",renderer)
        self.assertIn("if: ${{ always() && !cancelled() }}",renderer)
        self.assertIn('test "$SHARD_RESULT" = success',renderer)
        self.assertIn('test "$SHARD_RESULT" = skipped',renderer)
        self.assertIn("node scripts/run-e2e-browser.mjs",renderer)
        self.assertIn("scripts/e2e-renderer-shadow-artifacts.py --canonical",renderer)
        self.assertIn("scripts/e2e-renderer-shards.mjs merge",renderer)
        self.assertIn("matrix:\n        shard: [core, review, lifecycle, work, diff]",matrix)
        self.assertIn("fail-fast: false",matrix)
        self.assertEqual(renderer.count("name: e2e-renderer-${{ github.run_id }}-attempt-${{ github.run_attempt }}"),2)
        self.assertIn("needs: [renderer, contract, backend-contract",workflow)
        self.assertIn('test "$RENDERER_RESULT" = success',workflow)

    def test_serial_failure_is_not_a_comparable_speed_result(self):
        data=test_data();data[2][-1]["conclusion"]="failure"
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d)/"shadow"
            M.download(root,CTX,TREE,get_stub(data),serial_result="failure")
            self.assertFalse((root/"serial.zip").exists())
            (root/"result").mkdir()
            (root/"result/browser-suite-result.json").write_bytes(enc({"conclusion":"passed","sourceSha":CTX["source"],"sourceTree":TREE,"sourceRun":"123","runAttempt":"2"}))
            (root/"result/renderer-case-evidence.json").write_bytes(enc({"outcome":"subchecks-passed"}))
            M.compare(root)
            report=json.loads((root/"comparison.json").read_text())
            self.assertFalse(report["comparable"])
            self.assertNotIn("jobWallDifferenceSeconds",report)

    def test_comparison_requires_same_source_passed_serial_and_same_raw_marker_inventory(self):
        marker={"id":"GE-APP-003","check":"x","variant":"v"}
        line="GE_RENDERER_CHECK "+json.dumps(marker)+"\n"
        check={"suite":"desktop",**marker,"result":"passed"}
        serial={"conclusion":"passed","sourceSha":CTX["source"],"sourceTree":TREE,"sourceRun":"123","steps":[{"name":"desktop","conclusion":"passed","exitCode":0}]}
        evidence={"outcome":"subchecks-passed","sourceSha":CTX["source"],"sourceTree":TREE,"githubRunId":"123","checks":[check]}
        for bad in (None,"source","raw","status"):
            with tempfile.TemporaryDirectory() as d:
                root=pathlib.Path(d)/"shadow"
                data=test_data()
                s=copy.deepcopy(serial)
                if bad=="source":s["sourceSha"]="d"*40
                if bad=="status":s["conclusion"]="failed"
                raw=archive({"browser-suite-result.json":enc(s),"renderer-case-evidence.json":enc(evidence),"desktop.log":line if bad!="raw" else ""})
                data[4][206]=raw
                data[3][-1]["digest"]="sha256:"+hashlib.sha256(raw).hexdigest()
                data[3][-1]["size_in_bytes"]=len(raw)
                M.download(root,CTX,TREE,get_stub(data))
                (root/"result").mkdir()
                (root/"result/browser-suite-result.json").write_bytes(enc({**serial,"runAttempt":"2"}))
                (root/"result/renderer-case-evidence.json").write_bytes(enc(evidence))
                (root/"result/renderer-shard-plan.json").write_bytes(enc({"suites":[{"name":"desktop"}]}))
                (root/"result/desktop.log").write_text(line)
                if bad is None:
                    M.compare(root)
                    self.assertTrue(json.loads((root/"comparison.json").read_text())["comparable"])
                else:
                    with self.assertRaises(ValueError):M.compare(root)


if __name__=="__main__":
    unittest.main()
