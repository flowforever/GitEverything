"""Pure same-attempt Mac Worker custody tests. No network/build/signing."""
import copy
import io
import urllib.error
import os
from pathlib import Path, PurePosixPath
import struct
import unittest
from unittest.mock import Mock, patch
import zipfile
import stable_mac_worker_transport as m

def e():
    return {"GITHUB_SHA":"a"*40,"GITHUB_WORKFLOW_SHA":"a"*40,
        "GITHUB_WORKFLOW_REF":"flowforever/GitEverything/"+m.stable.WORKFLOW+"@refs/heads/master",
        "FORK_STABLE_SOURCE_SHA":"b"*40,"FORK_STABLE_SOURCE_TREE":"c"*40,"FORK_STABLE_WORKFLOW_BLOB":"d"*40,
        "FORK_STABLE_VERSION":"1.7.18","GITHUB_RUN_ID":"111","GITHUB_RUN_NUMBER":"145","GITHUB_RUN_ATTEMPT":"2",
        "GE_MAC_X64_ARTIFACT_ID":"2001","GE_MAC_X64_ARTIFACT_DIGEST":"e"*64,
        "GE_MAC_ARM64_ARTIFACT_ID":"2002","GE_MAC_ARM64_ARTIFACT_DIGEST":"f"*64}
def run(b):
    repo={"id":m.REPO_ID,"full_name":m.REPO,"owner":{"id":m.OWNER_ID}}
    return {"id":b["runId"],"run_number":b["runNumber"],"run_attempt":b["attempt"],"head_branch":"master",
        "head_sha":b["dispatchSha"],"event":"workflow_dispatch","path":m.stable.WORKFLOW+"@master",
        "repository":repo,"head_repository":copy.deepcopy(repo),"actor":{"id":m.OWNER_ID},
        "triggering_actor":{"id":m.OWNER_ID},"status":"in_progress"}
def jobs(arch,b):
    j={"id":1234,"name":m.JOBS[arch],"run_id":b["runId"],"run_attempt":b["attempt"],"head_sha":b["dispatchSha"],
        "status":"completed","conclusion":"success","labels":["macos-26-intel"],
        "steps":[{"name":"Upload exact raw Mac Worker","conclusion":"success"}],
        "started_at":"2027-01-02T01:00:00Z","completed_at":"2027-01-02T01:10:00Z"}
    return {"total_count":1,"jobs":[j]}
def artifact(arch,b,expected):
    return {"id":expected[0],"name":m.artifact_name(arch,b),"digest":"sha256:"+expected[1],"expired":False,"size_in_bytes":12345,
        "created_at":"2027-01-02T01:09:00Z","workflow_run":{"id":b["runId"],"repository_id":m.REPO_ID,
        "head_repository_id":m.REPO_ID,"head_branch":"master","head_sha":b["dispatchSha"]}}
def payload(arch,b,root="/Users/runner/work/GitEverything/GitEverything/plugin-host"):
    raw=bytearray(64);struct.pack_into("<I",raw,0,0xFEEDFACF);struct.pack_into("<I",raw,4,0x01000007 if arch=="x86_64" else 0x0100000C)
    struct.pack_into("<I",raw,12,2);raw=bytes(raw)
    graph=f"ge-plugin-host v0.1.0 ({root})\n└── wasmtime v52.0.1\n".encode()
    rust="rustc 1.98.0\nrelease: 1.98.0\ncommit-hash: 88d9e12ae178fab0fb5cc050a94da85685d449ea\nhost: x86_64-apple-darwin"
    proof={"schemaVersion":1,"scope":"stable-user-worker-stage-only","runId":b["runId"],"runAttempt":b["attempt"],
        "sourceSha":b["sourceSha"],"sourceTree":b["sourceTree"],"nativeTarget":m.stage.TARGETS[("macos",arch)],
        "rustc":rust,"graphSha256":m.sha(graph),"manifestSha256":"1"*64,"identitySha256":"2"*64,
        "binarySha256":m.sha(raw),"binaryBytes":len(raw),"workerLockSha256":m.stage.LOCK,"linuxStatic":None,
        "packageInclusionVerified":False,"executionAuthorized":False,"protectedTrust":False}
    proof_raw=m.stage.canonical(proof)
    bin={"bytes":len(raw),"sha256":m.sha(raw),"header":raw}
    record=m.producer_record(arch,bin,graph,proof_raw,proof,b)
    return {"worker.bin":raw,"normal-runtime-tree.txt":graph,"stage-proof.json":proof_raw,"producer.json":m.stage.canonical(record)}
def zip_bytes(files,extra=None):
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,"w",compression=zipfile.ZIP_STORED) as z:
        for name,raw in files.items():z.writestr(name,raw)
        if extra:
            name,raw=extra;z.writestr(name,raw)
    return buf.getvalue()
class TransportTests(unittest.TestCase):
    def setUp(self):self.b=m.binding(e())
    def test_direct_dispatch_and_numeric_inputs(self):
        self.assertEqual(self.b["attempt"],2)
        for key,val in [("GITHUB_SHA","wrong"),("GITHUB_WORKFLOW_SHA","b"*40),("GITHUB_RUN_ATTEMPT","0"),("GITHUB_RUN_ID","+3")]:
            bad=e();bad[key]=val
            with self.assertRaises(ValueError):m.binding(bad)
        for value in ["",None,"sha256:"+"0"*64,"z"*64]:
            with self.assertRaises(ValueError):m.digest(value)
    def test_attempt_exact_run_owner(self):
        m.verify_run(run(self.b),self.b)
        for key,val in [("id",112),("run_attempt",1),("head_branch","feature"),("head_sha","f"*40),("event","pull_request"),
                        ("path",".github/workflows/other.yml"),("actor",{"id":2}),("triggering_actor",{"id":2}),("status","queued")]:
            bad=run(self.b);bad[key]=val
            with self.assertRaises(ValueError):m.verify_run(bad,self.b)
        for field in ["repository","head_repository"]:
            bad=run(self.b);bad[field]["id"]=9
            with self.assertRaises(ValueError):m.verify_run(bad,self.b)
    def test_producer_job_exact_attempt_conclusion(self):
        for arch in m.ARCHES:
            self.assertEqual(m.verify_job(jobs(arch,self.b),arch,self.b)["name"],m.JOBS[arch])
        for key,val in [("run_id",7),("run_attempt",1),("head_sha","f"*40),("status","in_progress"),("conclusion","failure"),
                        ("name","other"),("labels",["macos-latest"]),("steps",[])]:
            bad=jobs("x86_64",self.b);bad["jobs"][0][key]=val
            with self.assertRaises(ValueError):m.verify_job(bad,"x86_64",self.b)
        bad=jobs("x86_64",self.b);bad["total_count"]=2
        with self.assertRaises(ValueError):m.verify_job(bad,"x86_64",self.b)
        bad["jobs"].append(copy.deepcopy(bad["jobs"][0]))
        with self.assertRaises(ValueError):m.verify_job(bad,"x86_64",self.b)
    def test_artifact_binding_exact_output_digest_and_time(self):
        arch="x86_64";expected=m.expected_output(e(),arch);job=m.verify_job(jobs(arch,self.b),arch,self.b)
        self.assertEqual(m.verify_artifact(artifact(arch,self.b,expected),arch,self.b,job,expected)["id"],expected[0])
        for key,val in [("id",123),("name","fork-stable-mac-worker-1-x86_64"),("digest","sha256:"+"1"*64),("expired",True),
                        ("created_at","2027-01-02T00:59:00Z"),("size_in_bytes",m.ZIP_MAX+1),("size_in_bytes",0)]:
            bad=artifact(arch,self.b,expected);bad[key]=val
            with self.assertRaises(ValueError):m.verify_artifact(bad,arch,self.b,job,expected)
        for key,val in [("id",7),("repository_id",8),("head_repository_id",8),("head_branch","other"),("head_sha","f"*40)]:
            bad=artifact(arch,self.b,expected);bad["workflow_run"][key]=val
            with self.assertRaises(ValueError):m.verify_artifact(bad,arch,self.b,job,expected)
    def test_credentialed_redirect_only_to_exact_api_then_no_token(self):
        self.assertTrue(m.allowed_redirect("https://productionresultssa1.blob.core.windows.net/artifacts/test?sig=x"))
        self.assertTrue(m.allowed_redirect("https://results.actions.githubusercontent.com/test"))
        for u in ["http://productionresultssa1.blob.core.windows.net/x","https://evil.com/x",
                  "https://a.blob.core.windows.net.evil.com/x","https://user:pass@a.blob.core.windows.net/x",
                  "https://a.blob.core.windows.net:444/x","https://a.blob.core.windows.net/x#fragment"]:
            self.assertFalse(m.allowed_redirect(u))
    def test_exact_payload_and_thin_arch(self):
        for arch in m.ARCHES:
            files=payload(arch,self.b)
            self.assertEqual(m.verify_payload(files,arch,self.b)["architecture"],arch)
            other=next(a for a in m.ARCHES if a!=arch)
            with self.assertRaises(ValueError):m.verify_payload(files,other,self.b)
            for name in files:
                bad=dict(files);bad[name]+=b"x"
                with self.assertRaises((ValueError,UnicodeError)):m.verify_payload(bad,arch,self.b)
            altered=copy.deepcopy(self.b);altered["attempt"]=1
            with self.assertRaises(ValueError):m.verify_payload(files,arch,altered)
    def test_producer_claims_and_graph_do_not_enable_execution(self):
        files=payload("x86_64",self.b)
        proof=m.canonical_json(files["stage-proof.json"]);proof["executionAuthorized"]=True
        files["stage-proof.json"]=m.stage.canonical(proof)
        raw=files["worker.bin"];binary={"bytes":len(raw),"sha256":m.sha(raw),"header":raw}
        files["producer.json"]=m.stage.canonical(m.producer_record("x86_64",binary,files["normal-runtime-tree.txt"],files["stage-proof.json"],proof,self.b))
        with self.assertRaises(ValueError):m.verify_payload(files,"x86_64",self.b)
        a=payload("x86_64",self.b)["normal-runtime-tree.txt"]
        b=payload("x86_64",self.b,"/other/runner/plugin-host")["normal-runtime-tree.txt"]
        self.assertNotEqual(m.sha(a),m.sha(b));self.assertEqual(m.graph_digest(a),m.graph_digest(b))
        with self.assertRaises(ValueError):m.graph_digest(a+b"wasmtime-wasi v52.0.1\n")
    def test_pinned_graph_ignores_color_environment_but_rejects_changed_bytes(self):
        arch="x86_64";target=m.stage.TARGETS[("macos",arch)]
        # This is a macOS graph fixture even when the unit suite runs on Windows.
        consumer_root=PurePosixPath("/fixture/consumer")
        files=payload(arch,self.b,str(consumer_root/"plugin-host"))
        rec=m.verify_payload(files,arch,self.b)
        plain=files["normal-runtime-tree.txt"].rstrip(b"\n")+b" (*)\n"
        colored=plain.replace(b" (*)",b" \x1b[2m\x1b[33m(*)\x1b[0m")
        def run(*args):
            if args[0]=="rustc":return rec["rustc"]
            if args[0]=="rustup":return target
            expected=("cargo","+1.98.0","tree","--color","never","--locked",
                "--manifest-path","plugin-host/Cargo.toml","--target",target,"--edges","normal")
            self.assertEqual(args,expected)
            return plain.decode().rstrip("\n")
        with patch.dict(os.environ,{"CARGO_TERM_COLOR":"always"}),patch.object(m.stage,"run",side_effect=run),\
             patch.object(m.stable,"ROOT",consumer_root):
            self.assertEqual(m.local_toolchain(arch),(rec["rustc"],m.graph_digest(plain)))
        with self.assertRaisesRegex(ValueError,"invalid Worker graph bytes"):
            m.graph_digest(colored)
        with patch.object(m,"local_toolchain",return_value=(rec["rustc"],m.graph_digest(plain))),patch.object(Path,"mkdir") as mkdir:
            with self.assertRaisesRegex(ValueError,"consumer exact locked graph differs"):
                m.import_worker(Path("/fixture/consumer"),{},arch,{},files,rec,"")
            mkdir.assert_not_called()
        with patch.object(m,"local_toolchain",return_value=(rec["rustc"]+"\nextra",rec["normalizedGraphSha256"])),patch.object(Path,"mkdir") as mkdir:
            with self.assertRaisesRegex(ValueError,"consumer exact compiler differs"):
                m.import_worker(Path("/fixture/consumer"),{},arch,{},files,rec,"")
            mkdir.assert_not_called()

    def test_zip_exact_held_bytes_member_bounds_and_traversal(self):
        files=payload("x86_64",self.b);archive=zip_bytes(files)
        meta={"bytes":len(archive),"sha256":m.sha(archive)}
        with patch.object(m.custody,"held",return_value={**meta,"raw":archive}):
            self.assertEqual(m.load_zip(Path("/fixture/unused.zip"),meta),files)
            with self.assertRaises(ValueError):m.load_zip(Path("/fixture/unused.zip"),{**meta,"sha256":"9"*64})
        for name in ["../worker.bin","nested/worker.bin","Worker.bin","extra","worker.bin"]:
            with self.subTest(name=name):
                archive=zip_bytes(files,(name,b"bad"));meta={"bytes":len(archive),"sha256":m.sha(archive)}
                with patch.object(m.custody,"held",return_value={**meta,"raw":archive}):
                    with self.assertRaises(ValueError):m.load_zip(Path("/fixture/unused.zip"),meta)
        buf=io.BytesIO()
        with zipfile.ZipFile(buf,"w") as z:
            for name,raw in files.items():
                info=zipfile.ZipInfo(name)
                if name=="worker.bin":info.external_attr=(0o120777<<16)
                z.writestr(info,raw)
        archive=buf.getvalue();meta={"bytes":len(archive),"sha256":m.sha(archive)}
        with patch.object(m.custody,"held",return_value={**meta,"raw":archive}):
            with self.assertRaises(ValueError):m.load_zip(Path("/fixture/unused.zip"),meta)
    def test_fetch_entrypoint_removes_token_and_requires_both_exact_jobs(self):
        # No network or local archive writes: exercise the actual orchestration
        # through the mocked authenticated REST and exact payload boundaries.
        env=e();env["GH_TOKEN"]="fixture-token"
        all_jobs=jobs("x86_64",self.b)
        second=jobs("aarch64",self.b)["jobs"][0];second["id"]=5678
        all_jobs["jobs"].append(second);all_jobs["total_count"]=2
        responses={f"/actions/runs/{self.b['runId']}/attempts/{self.b['attempt']}":run(self.b),
            f"/actions/runs/{self.b['runId']}/attempts/{self.b['attempt']}/jobs?per_page=100":all_jobs}
        for arch in m.ARCHES:
            expected=m.expected_output(env,arch)
            responses[f"/actions/artifacts/{expected[0]}"]=artifact(arch,self.b,expected)
        def scope(mode):
            self.assertNotIn("GH_TOKEN",os.environ)
            return self.b["sourceSha"],self.b["sourceTree"],Path("/fixture/temp")
        def rest(path,token):
            self.assertEqual(token,"fixture-token")
            self.assertIn(path,responses)
            return responses[path]
        def raw(path,meta):
            arch=path.stem
            self.assertEqual(meta["id"],m.expected_output(env,arch)[0])
            return payload(arch,self.b)
        with patch.dict(os.environ,env,clear=True),patch.object(m,"host_scope",side_effect=scope),\
             patch.object(m,"api_json",side_effect=rest),patch.object(Path,"mkdir"),\
             patch.object(m,"download_zip") as download,patch.object(m,"load_zip",side_effect=raw),\
             patch.object(m.stage,"write_new") as write:
            m.fetch()
            self.assertEqual(download.call_count,2)
            receipt=m.canonical_json(write.call_args.args[1])
            self.assertEqual(receipt["binding"],self.b)
            self.assertEqual(set(receipt["artifacts"]),set(m.ARCHES))
        responses[f"/actions/runs/{self.b['runId']}/attempts/{self.b['attempt']}"]["run_attempt"]=1
        with patch.dict(os.environ,env,clear=True),patch.object(m,"host_scope",side_effect=scope),\
             patch.object(m,"api_json",side_effect=rest),patch.object(m,"download_zip") as download:
            with self.assertRaises(ValueError):m.fetch()
            download.assert_not_called()
    def test_download_auth_header_not_forwarded_and_archive_digest_strict(self):
        class Response(io.BytesIO):
            status=200
        raw=b"synthetic zip bytes"
        meta={"id":3,"bytes":len(raw),"sha256":m.sha(raw)}
        location="https://proof.blob.core.windows.net/a?sig=read-only"
        def response(url,token=None):
            if token:
                self.assertEqual(url,m.API+"/actions/artifacts/3/zip")
                self.assertEqual(token,"secret-test")
                raise urllib.error.HTTPError(url,302,"redirect",{"Location":location},None)
            self.assertEqual(url,location)
            return Response(raw)
        with patch.object(m,"request",side_effect=response) as req,patch.object(Path,"open",return_value=io.BytesIO()):
            m.download_zip(meta,Path("/fixture/zip"),"secret-test")
            self.assertEqual(req.call_count,2)
            self.assertEqual(req.call_args_list[0].args[1],"secret-test")
            self.assertEqual(req.call_args_list[1].args,(location,))
        with patch.object(m,"request",side_effect=response),patch.object(Path,"open",return_value=io.BytesIO()):
            with self.assertRaises(ValueError):m.download_zip({**meta,"sha256":"9"*64},Path("/fixture/zip"),"secret-test")
    def test_consumer_rebinds_local_config_and_never_uses_producer_manifest(self):
        arch="x86_64";files=payload(arch,self.b);rec=m.verify_payload(files,arch,self.b)
        common={"schemaVersion":1,"channel":"fork-stable","appIdentifier":m.stable.ID,
            "bundleVersion":self.b["version"],"sourceVersion":"1.7.18","runNumber":145,"runAttempt":2,
            "sourceSha":self.b["sourceSha"],"sourceTree":self.b["sourceTree"],"appConfigSha256":"3"*64,
            "appCargoManifestSha256":"4"*64,"appCargoLockSha256":"5"*64,"frontendPackageSha256":"6"*64,"frontendLockSha256":"7"*64}
        binary={"sha256":rec["binarySha256"],"bytes":rec["binaryBytes"],"header":files["worker.bin"],"mode":0o755}
        meta={"id":2001,"sha256":"e"*64,"job":{"id":1234}}
        with patch.dict(os.environ,e(),clear=True),patch.object(Path,"mkdir"),patch.object(Path,"chmod"),patch.object(m.stage,"write_new") as write,\
             patch.object(m.custody,"held",return_value=binary),patch.object(m,"local_toolchain",return_value=(rec["rustc"],rec["normalizedGraphSha256"])),\
             patch.object(m.stage,"run",return_value="x86_64"),patch.object(m.stable,"verify_stage",return_value=({"manifestSha256":"9"*64},None)),\
             patch.object(m.stable,"stage_one") as build:
            m.import_worker(Path("/fixture/consumer"),common,arch,meta,files,rec,"8"*64)
            build.assert_not_called()
            wrote={p.name:data for p,data in (call.args for call in write.call_args_list)}
            identity=m.canonical_json(wrote["app-identity.json"])
            manifest=m.canonical_json(wrote["worker-manifest.json"])
            self.assertEqual(identity["appConfigSha256"],common["appConfigSha256"])
            self.assertEqual(manifest["appManifestSha256"],m.sha(wrote["app-identity.json"]))
            self.assertNotEqual(manifest["appManifestSha256"],m.canonical_json(files["stage-proof.json"])["identitySha256"])
            self.assertEqual(manifest["binarySha256"],rec["binarySha256"])
            self.assertEqual(m.canonical_json(wrote["transport.json"])["artifactId"],meta["id"])
    def test_recheck_rejects_local_stage_graph_or_transport_mutation(self):
        checked={}
        for ix,arch in enumerate(m.ARCHES):
            files=payload(arch,self.b);rec=m.verify_payload(files,arch,self.b)
            checked[arch]=({"id":2000+ix,"sha256":"e"*64,"job":{"id":1234+ix}},files,rec)
        auth="8"*64;root=Path("/fixture/consumer")
        def arch_for(path):return "x86_64" if "x86_64" in str(path) else "aarch64"
        def verify(_,common,platform,arch):
            rec=checked[arch][2]
            return {"binarySha256":rec["binarySha256"],"binaryBytes":rec["binaryBytes"]},m.stable.output(root,"macos",arch)/"candidate-resources"
        def metadata(path):
            meta,files,rec=checked[arch_for(path)]
            if path.name=="transport.json":return m.transport_sha(meta,auth),{}
            return m.canonical_json(files["stage-proof.json"]),{}
        def held(path,maximum):
            rec=checked[arch_for(path)][2]
            return {"sha256":rec["graphSha256"] if path.name=="normal-runtime-tree.txt" else rec["binarySha256"]}
        with patch.object(m,"authenticated",return_value=(checked,auth)),patch.object(m.stable,"verify_stage",side_effect=verify),\
             patch.object(m.custody,"raw_json",side_effect=metadata),patch.object(m.custody,"held",side_effect=held):
            m.verify_imported(root,{},self.b)
            def bad_graph(path,maximum):
                return {"sha256":"9"*64} if path.name=="normal-runtime-tree.txt" else held(path,maximum)
            with patch.object(m.custody,"held",side_effect=bad_graph):
                with self.assertRaises(ValueError):m.verify_imported(root,{},self.b)
            def bad_transport(path):
                obj,extra=metadata(path)
                if path.name=="transport.json":obj["artifactId"]=99
                return obj,extra
            with patch.object(m.custody,"raw_json",side_effect=bad_transport):
                with self.assertRaises(ValueError):m.verify_imported(root,{},self.b)
    def test_consumer_job_and_qualification_route_are_exact(self):
        with patch.object(m.stable,"scope",return_value=("a","b",Path("/fixture"))):
            for name,route in [("bundle-macos","import"),("mac-worker-qualification","qualification")]:
                with patch.dict(os.environ,{"GITHUB_JOB":name,"GE_MAC_WORKER_ROUTE":route},clear=True):m.host_scope("stage")
            for name,route in [("bundle","import"),("mac-worker-qualification","import"),("bundle-macos","qualification"),("other","qualification")]:
                with patch.dict(os.environ,{"GITHUB_JOB":name,"GE_MAC_WORKER_ROUTE":route},clear=True):
                    with self.assertRaises(ValueError):m.host_scope("stage")
    def test_workflow_preserves_protected_signing_and_exact_required_gates(self):
        w=(m.stable.ROOT/m.stable.WORKFLOW).read_text()
        for job,next_job in [("mac-worker-x64","mac-worker-arm64"),("mac-worker-arm64","bundle")]:
            block=w.split(f"  {job}:\n",1)[1].split(f"  {next_job}:\n",1)[0]
            self.assertIn("needs: plan",block);self.assertNotIn("environment:",block)
            self.assertNotIn("${{ secrets.",block);self.assertIn("contents: read",block)
            self.assertIn("artifact_id: ${{ steps.raw.outputs.artifact-id }}",block)
            self.assertIn("artifact_digest: ${{ steps.raw.outputs.artifact-digest }}",block)
        bundle=w.split("  bundle:\n",1)[1].split("  bundle-macos:\n",1)[0]
        mac=w.split("  bundle-macos:\n",1)[1].split("  mac-worker-qualification:\n",1)[0]
        self.assertIn("needs: [plan, verify-source]",bundle)
        self.assertNotIn("needs.mac-worker",bundle)
        self.assertIn("needs: [plan, verify-source, mac-worker-x64, mac-worker-arm64]",mac)
        self.assertIn("needs.verify-source.result == 'success'",mac)
        self.assertIn("needs.mac-worker-x64.result == 'success'",mac)
        self.assertIn("needs.mac-worker-arm64.result == 'success'",mac)
        self.assertIn("steps: &stable_bundle_steps",bundle)
        self.assertIn("steps: *stable_bundle_steps",mac)
        self.assertIn("needs: [plan, bundle, bundle-macos]",w)
        qualify=w.split("  mac-worker-qualification:\n",1)[1].split("  validate:\n",1)[0]
        self.assertIn("inputs.qualify_mac_workers && !inputs.automatic && !inputs.publish",qualify)
        self.assertIn("!inputs.accept_os_signing_status",qualify)
        self.assertNotIn("environment:",qualify)
        self.assertNotIn("${{ secrets.",qualify)
        self.assertNotIn("pnpm tauri build",qualify)
        self.assertIn("stable_mac_worker_transport.py qualify",qualify)
        self.assertIn("CARGO_TERM_COLOR: always\n        run: python -B plugin-host/ci/stable_mac_worker_transport.py consume",qualify)
        worker_ci=(m.stable.ROOT/".github/workflows/plugin-worker-tests.yml").read_text()
        self.assertIn("python -B plugin-host/ci/stable_mac_worker_transport.test.py",worker_ci)
        self.assertIn("!inputs.qualify_mac_workers",bundle)
        self.assertIn("!inputs.qualify_mac_workers",mac)
        self.assertIn("environment: fork-stable-signing",bundle)
        self.assertIn("if: matrix.slot != 'macos'",bundle)
        self.assertLess(bundle.index("transport.py fetch"),bundle.index("transport.py consume"))
        self.assertLess(bundle.index("transport.py consume"),bundle.index("Build pinned fork stable installer"))
        self.assertLess(bundle.index("Build pinned fork stable installer"),bundle.index("Inspect exact native stable package"))
        self.assertIn("environment: fork-stable-publish",w)
if __name__=="__main__":unittest.main()
