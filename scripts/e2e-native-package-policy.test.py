import copy
import importlib.util
import io
import json
import pathlib
import struct
import unittest
import zipfile
import zlib
import subprocess

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
spec = importlib.util.spec_from_file_location("policy", HERE / "e2e-native-package-policy.py")
policy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(policy)
PINS = json.loads((ROOT / "test/e2e/packaged/releases.json").read_text())
MANIFEST = json.loads((ROOT / "docs/quality/baseline/manifest.json").read_text())


def png():
    def chunk(typ, data):
        return struct.pack(">I", len(data))+typ+data+struct.pack(">I", zlib.crc32(typ+data))
    # Synthetic, valid >1000 byte PNG container for unit-test shape only.
    pixels = b"".join(b"\0"+bytes((x*y)%256 for x in range(256)) for y in range(256))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB",256,256,8,0,0,0,0))
            + chunk(b"IDAT",zlib.compress(pixels)) + chunk(b"IEND",b""))


def fixture():
    meta = {"repository":policy.REPOSITORY,"jobName":"packaged-windows","jobConclusion":"success",
            "runId":10,"attempt":1,"jobId":20,"artifactId":30,"headSha":"a"*40,
            "testedSourceSha":"b"*40,"testedTree":"c"*40,"artifactName":"e2e-packaged-windows-10-attempt-1"}
    steps = [{"name":n,"status":"completed","conclusion":"success"} for n in (
        "Verify exact public release inputs",
        "Actual NSIS install, in-place upgrade, launch and uninstall",
        "Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9")]
    source = {"sourceSha":meta["testedSourceSha"],"sourceTree":meta["testedTree"],
              "baselineSha":MANIFEST["merged_sha"],"baselineTree":MANIFEST["tree"],
              "checkedBase":MANIFEST["merged_sha"],"sourceRelation":"exact-product-test-only-delta",
              "productEquivalent":True,"nonTestChanges":[]}
    report = {"schemaVersion":1,"platform":"windows","layer":"packaged","githubRunId":"10",
              "sourceSha":meta["testedSourceSha"],"outcome":"subchecks-passed","scope":policy.SCOPE,
              "checks":[{"id":i,"name":n,"result":"passed"} for i,n in sorted(policy.CHECKS)]}
    for c in report["checks"]:
        if c["id"] == "GE-NAT-004":
            version = "0.15.110" if "0.15.110" in c["name"] else "0.15.111"
            c["details"] = {"version":version,"binaryVersion":version,"profileRetained":True}
    download = {"platform":"windows","releases":[{"version":p["version"],"tag":p["tag"],"commit":p["commit"],
        "buildIdentityVerified":True,"assets":[a for a in p["assets"] if a["name"] in (
            "BUILD.json","fork-stable.json",policy.ASSET,policy.ASSET+".sig")]} for p in (PINS["previous"],PINS["baseline"])]}
    files = {"source-identity.json":source,"packaged-windows-evidence.json":report,"download.json":download,
             "uninstall-state.json":{"remainingVerbs":[],"binaryRemains":False,"checkedAt":"2026-12-27T01:40:42+00:00"}}
    for index,(phase,version,label) in enumerate(policy.PHASES):
        profile = {"phase":phase,"sessionSha256":"d"*64,**{k:True for k in policy.PROFILES}}
        files[f"profile-preservation-{phase}.json"]=profile
        rows = [{"pid":5+index,"identity":str(100+index),"observedMonotonicNs":ns,"rssBytes":4096,"cpuSeconds":cpu}
                for ns,cpu in ((3000000,0.1),(4000000,0.2),(5004000000,0.3))]
        files[f"window-identity-{label}.json"]={"visibleMonotonicNs":2000000,"initial":rows[0]}
        files[f"package-performance-{label}.json"]={"schemaVersion":1,"platform":"Windows","architecture":"AMD64",
            "sourceSha":meta["testedSourceSha"],"githubRunId":"10","phase":phase,"version":version,
            "atVisible":rows[0],"before":rows[1],"after":rows[2],"startMonotonicNs":1000000,"visibleMonotonicNs":2000000,
            "launchToVisibleMs":1,"idleObservationMs":5000,"idleMainProcessCpuSeconds":0.1,"idleMainProcessRssBytes":4096}
        files[f"installed-{label}.png"]=png()
    return copy.deepcopy(files),meta,steps


def raw(files):
    stream=io.BytesIO()
    with zipfile.ZipFile(stream,"w",zipfile.ZIP_DEFLATED) as z:
        for name,value in files.items():
            z.writestr(name,value if isinstance(value,bytes) else json.dumps(value))
    return stream.getvalue()


def test_input(files,meta,steps):
    data=raw(files)
    digest=policy.sha256(data)
    meta={**meta,"artifactBytes":len(data),"artifactDigest":"sha256:"+digest}
    logs="\n".join([
        meta["headSha"],meta["testedSourceSha"],"HEAD is now at "+meta["testedSourceSha"][:7],
        "##[group]Run scripts/e2e-packaged-windows.ps1",
        "Verified profile storage: old","Verified profile storage: upgrade","Verified profile storage: rollback",
        f"SHA256 digest of uploaded artifact is {digest}",
        f"Artifact {meta['artifactName']} successfully finalized. Artifact ID {meta['artifactId']}",
    ])
    return data,dict(meta=meta,job_steps=steps,job_logs=logs,pins=PINS,manifest=MANIFEST)


class PolicyTests(unittest.TestCase):
    def test_only_exact_package_cell_supported(self):
        self.assertTrue(policy.classify("GE-NAT-001","packaged","windows"))
        for id in ("GE-NAT-001","GE-NAT-002","GE-NAT-004","GE-NAT-005","GE-NAT-006","GE-PERF-001","GE-PERF-002"):
            for level in ("native","physical","performance","renderer-e2e","contract"):
                self.assertFalse(policy.classify(id,level,"windows"))
        self.assertFalse(policy.classify("GE-NAT-001","packaged","macos"))

    def test_raw_prerequisites_never_claim_landed_or_physical(self):
        data,args=test_input(*fixture())
        result=policy.verify_raw_windows_shell(data,**args)
        self.assertFalse(result["landedTreeVerified"])
        self.assertFalse(result["physical"])
        self.assertFalse(result["performance"])

    def test_bad_raw_case_artifacts_rejected(self):
        changes=[
          ("uninstall-state.json","binaryRemains",True),
          ("uninstall-state.json","remainingVerbs",["some-verb"]),
          ("profile-preservation-upgrade.json","sessionSha256","e"*64),
          ("profile-preservation-rollback.json","watchRetained",False),
          ("window-identity-0.15.111.json","visibleMonotonicNs",2000001),
          ("package-performance-0.15.110.json","idleMainProcessRssBytes",100),
          ("source-identity.json","sourceTree","d"*40),
          ("source-identity.json","productEquivalent",False),
          ("packaged-windows-evidence.json","outcome","failed"),
        ]
        for name,key,value in changes:
            with self.subTest(name=name,key=key):
                files,meta,steps=fixture()
                files[name][key]=value
                data,args=test_input(files,meta,steps)
                with self.assertRaises(ValueError):
                    policy.verify_raw_windows_shell(data,**args)

    def test_missing_marker_asset_and_screenshot_rejected(self):
        for variant in ("marker","asset","missing","png","unsafe"):
            with self.subTest(variant=variant):
                files,meta,steps=fixture()
                if variant=="marker": files["packaged-windows-evidence.json"]["checks"].pop()
                elif variant=="asset": files["download.json"]["releases"][0]["assets"][0]["digest"]="sha256:"+"1"*64
                elif variant=="missing": del files["window-identity-0.15.110.json"]
                elif variant=="png": files["installed-0.15.110.png"]=b"fake"
                else: files["../bad"]=b"bad"
                data,args=test_input(files,meta,steps)
                with self.assertRaises(ValueError): policy.verify_raw_windows_shell(data,**args)

    def test_wrong_untrusted_envelope_and_logs_rejected(self):
        for mutation in ("digest","job","steps","log","run","head"):
            data,args=test_input(*fixture())
            if mutation=="digest": args["meta"]["artifactDigest"]="sha256:"+"f"*64
            elif mutation=="job": args["meta"]["jobConclusion"]="failure"
            elif mutation=="steps": args["job_steps"][1]["conclusion"]="failure"
            elif mutation=="log": args["job_logs"]=""
            elif mutation=="run": args["meta"]["runId"]=11
            else: args["meta"]["headSha"]="c"*40
            with self.subTest(mutation=mutation), self.assertRaises(ValueError):
                policy.verify_raw_windows_shell(data,**args)

    def test_landed_tree_gate_rejects_different_tree(self):
        head=subprocess.check_output(["git","-C",str(ROOT),"rev-parse","HEAD"],text=True).strip()
        with self.assertRaisesRegex(ValueError,"landed tree"):
            policy.verify_landed_tree(ROOT,meta={"testedTree":"c"*40},manifest=MANIFEST,landed_sha=head)


# Independent package dispatch is integrated with the existing live API gate.
audit_spec=importlib.util.spec_from_file_location("audit",HERE/"e2e-audit-admissions.py")
audit=importlib.util.module_from_spec(audit_spec);audit_spec.loader.exec_module(audit)

def admission_fixture():
    data,args=test_input(*fixture())
    meta=args["meta"]
    run=dict(id=meta["runId"],repository=dict(id=PINS["repositoryId"]),head_sha=meta["headSha"],path=".github/workflows/e2e-regression.yml",workflow_id=469074850,
        status="completed",conclusion="success",run_attempt=1,event="pull_request")
    job=dict(id=meta["jobId"],run_id=meta["runId"],name="packaged-windows",status="completed",conclusion="success",
        run_attempt=1,head_sha=meta["headSha"],started_at="2026-12-27T00:00:00Z",completed_at="2026-12-27T00:01:00Z")
    artifact=dict(id=meta["artifactId"],expired=False,name=meta["artifactName"],digest=meta["artifactDigest"],size_in_bytes=len(data),
        workflow_run=dict(id=meta["runId"],head_sha=meta["headSha"],repository_id=PINS["repositoryId"]))
    commit=dict(sha=meta["testedSourceSha"],tree=dict(sha=meta["testedTree"]),parents=[dict(sha=meta["headSha"])])
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        r=z.read("packaged-windows-evidence.json");i=z.read("source-identity.json");u=z.read("uninstall-state.json")
    env=dict(caseId="GE-NAT-001",level="packaged",platform="windows",runId=meta["runId"],attempt=1,jobId=meta["jobId"],
        artifactId=meta["artifactId"],artifactSha256=policy.sha256(data),headSha=meta["headSha"],testedSourceSha=meta["testedSourceSha"],
        testedTree=meta["testedTree"],baselineSha=MANIFEST["merged_sha"],baselineTree=MANIFEST["tree"],reportText=r.decode(),reportSha256=policy.sha256(r),
        packageEvidence=dict(sourceIdentityText=i.decode(),sourceIdentitySha256=policy.sha256(i),uninstallText=u.decode(),uninstallSha256=policy.sha256(u)))
    return env,data,run,job,artifact,commit,dict(job_steps=args["job_steps"],job_logs=args["job_logs"],pins=PINS,manifest=MANIFEST)

class AdmissionIntegration(unittest.TestCase):
    def test_package_cannot_use_unlanded_tree_as_master_ancestor(self):
        head=subprocess.check_output(["git","-C",str(ROOT),"rev-parse","HEAD"],text=True).strip()
        # A newer candidate/source cannot be credited on the older signed base.
        with self.assertRaises(subprocess.CalledProcessError):
            audit.audit_package_landed({"landedSourceSha":head},ROOT,MANIFEST["merged_sha"])

    def test_exact_package_live_dispatch_positive_shape_not_actual_admission(self):
        env,data,run,job,artifact,commit,kwargs=admission_fixture()
        self.assertTrue(audit.package_policy(env))
        self.assertTrue(audit.EVIDENCE.fullmatch("docs/quality/baseline/evidence/GE-NAT-001/packaged-windows-10.json"))
        proof=audit.validate_package_archive(env,data,run,job,artifact,commit,**kwargs)
        self.assertFalse(proof["landedTreeVerified"])
        self.assertFalse(proof["physical"])
        with self.assertRaises(AssertionError): audit.validate_archive(env,data)
        for bad in (dict(env,caseId="GE-NAT-004"),dict(env,platform="macos"),dict(env,platform="linux"),dict(env,level="physical")):
            self.assertFalse(audit.package_policy(bad))
            with self.assertRaises(AssertionError):audit.validate_package_archive(bad,data,run,job,artifact,commit,**kwargs)

    def test_full_green_job_api_and_verbatim_raw_document_binding_required(self):
        for mutation in (
          lambda e,r,j,a,c,k:r.update(conclusion="failure"),
          lambda e,r,j,a,c,k:r.update(event="schedule"),
          lambda e,r,j,a,c,k:r.update(workflow_id=1),
          lambda e,r,j,a,c,k:r.update(run_attempt=2),
          lambda e,r,j,a,c,k:j.update(head_sha="e"*40),
          lambda e,r,j,a,c,k:j.update(name="native-windows"),
          lambda e,r,j,a,c,k:a.update(name="e2e-packaged-macos-10-attempt-1"),
          lambda e,r,j,a,c,k:a.update(expired=True),
          lambda e,r,j,a,c,k:c["tree"].update(sha="e"*40),
          lambda e,r,j,a,c,k:k.update(job_logs=""),
          lambda e,r,j,a,c,k:k.update(job_logs=k["job_logs"]+"\nSHA256 digest of uploaded artifact is "+"a"*64),
          lambda e,r,j,a,c,k:k.update(job_logs=k["job_logs"]+"\nArtifact e2e-packaged-windows-10-attempt-1 successfully finalized. Artifact ID 999"),
          lambda e,r,j,a,c,k:k["job_steps"][0].update(conclusion="failure"),
          lambda e,r,j,a,c,k:e["packageEvidence"].update(sourceIdentityText="{}"),
          lambda e,r,j,a,c,k:e["packageEvidence"].update(uninstallSha256="0"*64),
          lambda e,r,j,a,c,k:e.update(reportText=e["reportText"]+" "),
          lambda e,r,j,a,c,k:e.update(baselineTree="e"*40),
        ):
            env,data,run,job,artifact,commit,kwargs=admission_fixture()
            mutation(env,run,job,artifact,commit,kwargs)
            with self.assertRaises((AssertionError,ValueError)):audit.validate_package_archive(env,data,run,job,artifact,commit,**kwargs)

if __name__ == "__main__":
    unittest.main()
