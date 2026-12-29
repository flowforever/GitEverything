"""Synthetic policy tests only; no Tauri native pass, no real GitHub calls."""
import copy
import hashlib
import importlib.util
import io
import json
import os
import pathlib
import shutil
import stat
import subprocess
import tempfile
import time
import unittest
import urllib.error
import zipfile

HERE=pathlib.Path(__file__).resolve().parent
def load(name):
    spec=importlib.util.spec_from_file_location(name,HERE/("e2e-native-build-shadow-"+name+".py"))
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
a=load("artifacts");c=load("compare");l=load("launch")
CTX={"run":123,"attempt":1,"source":"a"*40,"head":"b"*40}
TREE="c"*40
IDENT={"sourceSha":CTX["source"],"sourceTree":TREE,"productEquivalent":True}
LOCKS={n:"d"*64 for n in a.LOCK_PATHS}
ABI={"arch":"x86_64","packages":{p:"fixture-version" for p in a.PACKAGES},"node":"v1","pnpm":"1","image":{"ImageOS":"ubuntu24","ImageVersion":"fixture"}}
JOB={"jobId":8,"name":a.BUILD_JOB,"start":"2026-12-27T01:00:00Z","end":"2026-12-27T01:01:00Z"}
ELF=b"\x7fELF\x02\x01"+bytes(12)+b"\x3e\x00"+bytes(44)
ROOT="/home/runner/work/_temp/ge-native-e2e.Xyz123"
ROOT2="/home/runner/work/_temp/ge-native-e2e.Abc987"
def build_files():
    files={"gitdesktop":ELF+b"app","tauri-driver":ELF+b"driver","test-config.json":a.CONFIG,"build.log":b"synthetic build log"}
    m={"schemaVersion":1,"scope":"native Linux shadow only; not baseline admission","context":CTX,"tree":TREE,"builderJobId":JOB["jobId"],"sourceIdentity":IDENT,"locks":LOCKS,"abi":ABI,"toolchain":{"driver":"tauri-driver 2.1.0","forkStable":"1","analyticsDisabled":True},"configSha256":a.digest(a.CONFIG),"files":{n:{"sha256":a.digest(b),"size":len(b)} for n,b in files.items()}}
    files["manifest.json"]=json.dumps(m).encode();return files
def zip_bytes(rows):
    out=io.BytesIO()
    with zipfile.ZipFile(out,"w") as z:
        for name,data in rows:z.writestr(name,data)
    return out.getvalue()
def encoded(x):return json.dumps(x).encode()
def reports(s,root=ROOT):
    n={"schemaVersion":1,"sourceSha":CTX["source"],"githubRunId":str(CTX["run"]),"scenario":s,"fixtureRoot":root,"result":"passed","childExitCode":0,"uid":1001,"capabilitiesDropped":True,"noNewPrivileges":True,"credentialEnvironmentAllowlistOnly":True,"freshGhConfig":True,"freshGlabConfig":True,"loopbackOnly":True,"noNonLoopbackRoutes":True,"defaultRoute":False,"supplementaryGroups":[],"parentNetns":"net:[1]","privateNetns":"net:[2]","parentMountns":"mnt:[3]","privateMountns":"mnt:[4]","networkBefore":{"interfaces":["lo"],"nonLoopbackRoutes":0,"defaultRoute":False},"networkAfter":{"interfaces":["lo"],"nonLoopbackRoutes":0,"defaultRoute":False}}
    checks=[{"id":i,"name":name,"result":"passed","details":{"syntheticPolicyTestOnly":True}} for i,name in c.BASE+c.EXTRAS[s]]
    if s=="profile-restart":checks[4]["details"].update(oldProcess={"pid":"11","start":"100","state":"S"},newProcess={"pid":"12","start":"101","state":"R"})
    r={"schemaVersion":1,"platform":"linux","layer":"native","scenario":s,"outcome":"subchecks-passed","sourceSha":CTX["source"],"sourceTree":TREE,"githubRunId":str(CTX["run"]),"sourceIdentity":IDENT,"checks":checks,"networkIsolation":{**{k:v for k,v in n.items() if k not in ("childExitCode","networkAfter")},"result":"running"}}
    return {"native-case-evidence.json":encoded(r),"network-isolation.json":encoded(n),"native-picker.log":b"fixture","driver.log":b"fixture","native-changes.png":b"\x89PNG\r\n\x1a\nfixture","window-manager.log":b""}
def shadow_files(s,files,root=ROOT):
    builder={"artifactId":9,"binarySha256":a.digest(files["gitdesktop"]),"driverSha256":a.digest(files["tauri-driver"])}
    result=reports(s,root)
    result.update({"shadow-build-provenance.json":encoded({"context":CTX,"tree":TREE,"builder":builder,"scenario":s,"consumerAbi":ABI}),"shadow-build-manifest.json":files["manifest.json"],"shadow-build-test-config.json":files["test-config.json"],"shadow-cleanup.json":encoded({"removedExactFixture":True,"childExitCode":0}),"shadow-driver-summary.json":encoded({"driverSha256":builder["driverSha256"]})})
    rows=[{"pid":11,"start":"100"}]+([{"pid":12,"start":"101"}] if s=="profile-restart" else [])
    for row in rows:
        suffix=f"{row['pid']}-{row['start']}.json"
        proof={**row,"binary":root+"/gitdesktop","sha256":builder["binarySha256"],"fixtureRoot":root}
        result["shadow-launch-"+suffix]=encoded(proof)
        result["shadow-exec-"+suffix]=encoded({**proof,"actualProcExe":True,"exactProfile":True,"uid":1001})
    result["shadow-process-summary.json"]=encoded({"fixtureRoot":root,"sha256":builder["binarySha256"],"allExited":True,"binaryUnchanged":True,"launches":rows})
    return builder,result

class Policy(unittest.TestCase):
    def test_shadow_and_original_exact_scope(self):
        repo=HERE.parent
        old=(HERE/"e2e-native-linux.sh").read_text()
        new=(HERE/"e2e-native-linux-shadow.sh").read_text()
        # Byte-identical original Git fixture and actual wrapper namespace
        # command; original source and display scenario files untouched.
        block=old[old.index("export GE_NATIVE_REPO="):old.index('exec "$GE_NATIVE_BIN"')]
        self.assertIn(block,new)
        self.assertIn("python3 -B scripts/e2e-native-network-namespace.py",new)
        self.assertIn('-- /bin/bash "$command"',new)
        self.assertNotIn("tauri build",new)
        self.assertIn("ge-native-e2e.XXXXXX",new)
        workflow=(repo/".github/workflows/e2e-regression.yml").read_text()
        if os.environ.get("GE_NATIVE_FROZEN_POLICY")=="1":
            historical_title="name: NON-ADMISSION frozen native WebDriver functional E2E pilot"
            candidate_title="name: NON-ADMISSION frozen Linux MR session handoff and snapshot-security candidates"
            close_title="name: NON-ADMISSION frozen Linux affirmative close and hostile metadata-account candidates"
            reopen_title="name: NON-ADMISSION frozen Linux close reopen and isolated metadata-account gap candidates"
            repo_title="name: NON-ADMISSION frozen Linux Repo affirmative native close candidate"
            title=[line for line in workflow.splitlines() if line.startswith("name: ")]
            self.assertEqual(len(title),1)
            self.assertIn(title[0],(historical_title,candidate_title,close_title,reopen_title,repo_title))
            if title[0]==candidate_title:
                # Exact independently scoped two-row workflow, never a generic
                # alternate title or altered product build/runtime route.
                self.assertEqual(hashlib.sha256(workflow.encode()).hexdigest(),
                    "8f0b32f545fc29fc74e83f1e993d5a20e9d370bdb1f6dc93b31e2d613d2d5838")
            if title[0]==close_title:
                self.assertEqual(hashlib.sha256(workflow.encode()).hexdigest(),"207af53845120bed82adb873ecb0def6d3b766e2ce919b7155d1b0fccb9c476f")
            if title[0]==reopen_title:
                self.assertEqual(hashlib.sha256(workflow.encode()).hexdigest(),"5c4c2c51395505bc0e6a753b9aba86eb671da1224f6f52f9aeabd9710b113117")
            if title[0]==repo_title:
                self.assertEqual(hashlib.sha256(workflow.encode()).hexdigest(),"60d41ccd9dbe41ccd46a9935334b41c262ef25fc75dff19c54508381a12e7eae")
            raw=subprocess.check_output(["git","show","b2a6be1cf1b495a7c156af8b8f8893f53fba989b:.github/workflows/e2e-regression.yml"],cwd=repo)
            self.assertEqual(hashlib.sha256(raw).hexdigest(),"eebde9ef60cefa689d2d2aa65dbcf1576f20a50dfac8e950a933b09cf471dc9a")
            workflow=raw.decode("utf-8")
        for marker in ("  native-linux-expanded:","  native-linux-build-shadow:","  native-linux-build-shadow-aggregate:"):
            self.assertIn(marker,workflow)
        self.assertNotIn("  native-linux-scenario-shadow:",workflow)
        self.assertEqual(workflow.count("scenario: ["+", ".join(a.SCENARIOS)+"]"),1)
        self.assertIn("needs: [renderer, contract, backend-contract, native-linux, native-linux-expanded, native-linux-gap, native-windows, native-macos, native-windows-git, native-macos-git, packaged-linux, packaged-windows, packaged-macos]",workflow)
        self.assertIn("needs: [native-linux-build-shadow, native-linux-expanded]",workflow)
        self.assertEqual(workflow.count("name: Actual isolated Tauri supplemental scenario"),1)
        exp=workflow.split("  native-linux-expanded:\n",1)[1].split("  native-linux-gap:\n",1)[0]
        needle="github.event_name == 'pull_request' && github.event.pull_request.number == 351 && github.head_ref == 'test/e2e-parallel-full-product-coverage' && github.repository == 'flowforever/GitEverything' && github.event.pull_request.head.repo.full_name == github.repository"
        self.assertIn("always() && !cancelled() && ((("+needle+") && needs.native-linux-build-shadow.result == 'success') || (!("+needle+") && needs.native-linux-build-shadow.result == 'skipped'))",exp)
        self.assertIn("needs: [native-linux-build-shadow]",exp)
        self.assertIn("name: e2e-native-linux-expanded-${{ matrix.scenario }}-${{ github.run_id }}-attempt-${{ github.run_attempt }}",exp)
        self.assertIn("name: Actual isolated Tauri supplemental scenario\n        if: ${{ needs.native-linux-build-shadow.result == 'skipped' }}\n        run: bash scripts/e2e-native-linux.sh",exp)
        self.assertIn("name: Actual unchanged native scenario in fresh isolated profile\n        if: ${{ needs.native-linux-build-shadow.result == 'success' }}\n        run: bash scripts/e2e-native-linux-shadow.sh",exp)
        self.assertIn("name: Authenticate exact builder raw ZIP, manifest, binary and ABI\n        if: ${{ needs.native-linux-build-shadow.result == 'success' }}",exp)
        agg=workflow.split("  native-linux-build-shadow-aggregate:\n",1)[1].split("  forge-protocol-preflight:",1)[0]
        self.assertIn("always() && "+needle,agg)
        self.assertIn("name: Native Linux build-once canonical aggregate",agg)
        self.assertIn("CANONICAL_MATRIX_RESULT: ${{ needs.native-linux-expanded.result }}",agg)
        self.assertIn("artifacts.py aggregate-canonical",agg)
        self.assertIn("canonical-verification.json",agg)
        self.assertNotIn("continue-on-error",agg)
        self.assertNotIn("native-linux-scenario-shadow",agg)
    def test_canonical_build_once_exact_matrix_and_no_original_only_substitution(self):
        files=build_files(); builder,_=shadow_files('preferences',files); builder['jobId']=8
        jobs=[]; arts=[]; routes={}; raw_by_id={}
        def replace(i, raw):
            job=jobs[i]; info=arts[i]; data=zip_bytes(raw.items()); sha=a.digest(data)
            info.update(digest='sha256:'+sha,size_in_bytes=len(data))
            routes[f"actions/artifacts/{info['id']}"]=encoded(info)
            routes[f"actions/artifacts/{info['id']}/zip"]=data
            routes[f"actions/jobs/{job['id']}/logs"]=(f"SHA256 digest of uploaded artifact is {sha}\nArtifact {info['name']} successfully finalized. Artifact ID {info['id']}\n").encode()
        for i,s in enumerate(a.SCENARIOS):
            jobs.append({'id':100+i,'name':a.serial_job(s),'run_id':CTX['run'],'run_attempt':CTX['attempt'],'head_sha':CTX['head'],'status':'completed','conclusion':'success','started_at':'2026-12-27T01:10:00Z','completed_at':'2026-12-27T01:12:00Z'})
            arts.append({'id':1000+i,'name':f"e2e-native-linux-expanded-{s}-{CTX['run']}-attempt-{CTX['attempt']}",'expired':False,'workflow_run':{'id':CTX['run'],'head_sha':CTX['head'],'repository_id':a.api.REPO_ID}})
            _,raw=shadow_files(s,files);p=json.loads(raw['shadow-build-provenance.json']);p['builder']=builder;raw['shadow-build-provenance.json']=encoded(p);raw_by_id[i]=raw;replace(i,raw)
        check=lambda j=jobs,ar=arts,r=routes:c.verify_canonical_build_once(j,ar,CTX,TREE,IDENT,builder,files,r.__getitem__,a)
        actual=check();self.assertEqual(len(actual),10);self.assertEqual(sum(len(x['checks']) for x in actual.values()),68)
        for bad in (jobs[:-1],jobs+[jobs[0]],jobs+[{**jobs[0],'name':a.shadow_job('preferences')}],[{**jobs[0],'conclusion':'failure'},*jobs[1:]],[{**jobs[0],'run_attempt':2},*jobs[1:]]):
            with self.assertRaises(ValueError):check(j=bad)
        for bad in (arts[:-1],arts+[arts[0]],arts+[{**arts[0],'name':a.artifact_name(a.SCENARIO_PREFIX,CTX,'preferences')}]):
            with self.assertRaises(ValueError):check(ar=bad)
        for key in ('actions/artifacts/1000/zip','actions/jobs/100/logs'):
            with self.assertRaises(ValueError):check(r={**routes,key:b'wrong'})
        replace(0,reports('preferences'))
        with self.assertRaises((ValueError,KeyError)):check()
        replace(0,raw_by_id[0]); self.assertEqual(len(check()),10)
        broken=dict(raw_by_id[0]);broken.pop('shadow-process-summary.json');replace(0,broken)
        with self.assertRaises((ValueError,KeyError)):check()
        # Rebuild synthetic builder metadata and bind all ten raw consumers
        # to the independently authenticated exact builder object.
        bj={"id":8,"name":a.BUILD_JOB,"run_id":CTX["run"],"run_attempt":CTX["attempt"],"head_sha":CTX["head"],"status":"completed","conclusion":"success","started_at":"2026-12-27T01:00:00Z","completed_at":"2026-12-27T01:01:00Z"}
        jobs.append(bj);arts.append({"id":9,"name":a.artifact_name(a.BUILD_PREFIX,CTX),"expired":False,"workflow_run":{"id":CTX["run"],"head_sha":CTX["head"],"repository_id":a.api.REPO_ID}})
        replace(10,files)
        bjv=a.api.validate_job(bj,a.BUILD_JOB,CTX);bma=a.api.validate_artifact(arts[10],arts[10]["name"],CTX)
        builder={**bjv,**bma,"binarySha256":a.digest(files["gitdesktop"]),"driverSha256":a.digest(files["tauri-driver"]),"configSha256":a.digest(files["test-config.json"]),"manifestSha256":a.digest(files["manifest.json"])}
        for i,scenario in enumerate(a.SCENARIOS):
            _,raw=shadow_files(scenario,files);p=json.loads(raw["shadow-build-provenance.json"]);p["builder"]=builder;raw["shadow-build-provenance.json"]=encoded(p);replace(i,raw)
        full=check();expected=c.canonical_verification(CTX,TREE,builder,full,a)
        agj={"id":10,"name":c.CANONICAL_AGG_JOB,"run_id":CTX["run"],"run_attempt":CTX["attempt"],"head_sha":CTX["head"],"status":"completed","conclusion":"success","started_at":"2026-12-27T01:12:00Z","completed_at":"2026-12-27T01:13:00Z"}
        jobs.append(agj);arts.append({"id":11,"name":a.artifact_name(c.CANONICAL_AGG_PREFIX,CTX),"expired":False,"workflow_run":{"id":CTX["run"],"head_sha":CTX["head"],"repository_id":a.api.REPO_ID}})
        replace(11,{"canonical-verification.json":encoded(expected)})
        result=c.verify_canonical_aggregate(jobs,arts,CTX,TREE,IDENT,LOCKS,routes.__getitem__,a)
        self.assertEqual(result[-1],expected)
        binding=c.canonical_proof_binding(CTX,TREE,"clone",*result[:5])
        self.assertEqual(binding["verifiedCheckCount"],68);self.assertEqual(binding["aggregateJobId"],10)
        self.assertEqual(binding["scenarioArtifactId"],1002)
        for bad in ({**expected,"allTenVerified":False},{**expected,"verifiedCheckCount":67},{**expected,"scenarios":{}},{**expected,"buildAndMatrixWallSeconds":1}):
            replace(11,{"canonical-verification.json":encoded(bad)})
            with self.assertRaises(ValueError):c.verify_canonical_aggregate(jobs,arts,CTX,TREE,IDENT,LOCKS,routes.__getitem__,a)

    def test_canonical_aggregate_fails_before_api_on_failed_builder_or_consumer(self):
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as td:
            root=pathlib.Path(td)/"uncreated"
            for build,matrix in (("failure","skipped"),("skipped","success"),("success","failure"),("success","skipped"),("","success")):
                with patch.dict(os.environ,{"SHADOW_BUILD_RESULT":build,"CANONICAL_MATRIX_RESULT":matrix}):
                    with self.assertRaises(ValueError):c.aggregate_canonical(root,a)
                self.assertFalse(root.exists())
    def test_strict_build_zip_negatives(self):
        files=build_files();data=zip_bytes(files.items())
        self.assertEqual(a.strict_zip(data,a.digest(data),a.MAX_BUILD,a.BUILD_FILES),files)
        for rows in (list(files.items())+[("../escape",b"bad")],list(files.items())+[("injected",b"bad")],[(k,v) for k,v in files.items() if k!="gitdesktop"],list(files.items())+[("gitdesktop",b"other")]):
            raw=zip_bytes(rows)
            with self.assertRaises(ValueError):a.strict_zip(raw,a.digest(raw),a.MAX_BUILD,a.BUILD_FILES)
        with self.assertRaises(ValueError):a.strict_zip(data,"0"*64,a.MAX_BUILD,a.BUILD_FILES)
        with self.assertRaises(ValueError):a.strict_zip(data,a.digest(data),20,a.BUILD_FILES)
        out=io.BytesIO()
        with zipfile.ZipFile(out,"w") as z:
            f=zipfile.ZipInfo("gitdesktop");f.create_system=3;f.external_attr=(stat.S_IFLNK|0o777)<<16;z.writestr(f,"/tmp/other")
        with self.assertRaises(ValueError):a.strict_zip(out.getvalue(),a.digest(out.getvalue()),a.MAX_BUILD,a.BUILD_FILES)
    def test_exact_manifest_and_digest(self):
        files=build_files();a.verify_build(files,CTX,TREE,JOB,IDENT,LOCKS,ABI)
        for k,v in (("context",{**CTX,"attempt":2}),("tree","d"*40),("builderJobId",999),("locks",{}),("sourceIdentity",{}),("configSha256","f"*64),("abi",{**ABI,"arch":"aarch64"})):
            changed=copy.deepcopy(files);m=json.loads(changed["manifest.json"]);m[k]=v;changed["manifest.json"]=encoded(m)
            with self.assertRaises(ValueError):a.verify_build(changed,CTX,TREE,JOB,IDENT,LOCKS,ABI)
        for k in ("gitdesktop","tauri-driver","test-config.json","build.log"):
            changed={**files,k:files[k]+b"altered"}
            with self.assertRaises(ValueError):a.verify_build(changed,CTX,TREE,JOB,IDENT,LOCKS,ABI)
    def test_all_ten_reports_and_exact_process_evidence(self):
        self.assertEqual(tuple(c.EXTRAS),a.SCENARIOS)
        for scenario in a.SCENARIOS:
            files=build_files();builder,shadow=shadow_files(scenario,files,ROOT2)
            _,_,canonical=c.verify_original(reports(scenario),CTX,TREE,IDENT,scenario)
            self.assertEqual(c.verify_shadow(shadow,CTX,TREE,IDENT,scenario,builder,files),canonical)
            for key in ("shadow-cleanup.json","shadow-build-manifest.json","shadow-launch-11-100.json","shadow-exec-11-100.json","shadow-driver-summary.json","shadow-process-summary.json","network-isolation.json"):
                broken={**shadow};broken.pop(key)
                with self.assertRaises((ValueError,KeyError)):c.verify_shadow(broken,CTX,TREE,IDENT,scenario,builder,files)
            row=json.loads(shadow["native-case-evidence.json"]);row["checks"].pop()
            with self.assertRaises(ValueError):c.verify_shadow({**shadow,"native-case-evidence.json":encoded(row)},CTX,TREE,IDENT,scenario,builder,files)
            row=json.loads(shadow["shadow-exec-11-100.json"]);row["sha256"]="0"*64
            with self.assertRaises(ValueError):c.verify_shadow({**shadow,"shadow-exec-11-100.json":encoded(row)},CTX,TREE,IDENT,scenario,builder,files)
    def test_namespace_failure_and_normalization(self):
        files=reports("clone")
        for key,val in (("childExitCode",1),("privateNetns","net:[1]"),("freshGhConfig",False),("networkAfter",{"interfaces":["eth0"],"nonLoopbackRoutes":1,"defaultRoute":True})):
            n=json.loads(files["network-isolation.json"]);n[key]=val
            with self.assertRaises(ValueError):c.verify_original({**files,"network-isolation.json":encoded(n)},CTX,TREE,IDENT,"clone")
        def detail(root,sha,second):return c.canonical_details([{"id":"x","name":"x","result":"passed","details":{"priorCheckout":root+"/home/FixtureCheckout","head":sha,"sourceHead":second,"specific":True}}],root)
        self.assertEqual(detail(ROOT,"a"*40,"a"*40),detail(ROOT2,"b"*40,"b"*40))
        self.assertNotEqual(detail(ROOT,"a"*40,"a"*40),detail(ROOT2,"b"*40,"c"*40))
        with self.assertRaises(ValueError):detail("/not-fixture","x","x")
    def test_job_artifact_upload_and_full_matrix_negative_paths(self):
        files=build_files()
        jobs=[];arts=[];routes={}
        builder,_=shadow_files("preferences",files)
        for i,scenario in enumerate(a.SCENARIOS):
            for pilot in (True,False):
                job_id=100+2*i+int(pilot);artifact_id=1000+2*i+int(pilot)
                name=a.shadow_job(scenario) if pilot else a.serial_job(scenario)
                art_name=a.artifact_name(a.SCENARIO_PREFIX,CTX,scenario) if pilot else f"e2e-native-linux-expanded-{scenario}-{CTX['run']}-attempt-{CTX['attempt']}"
                j={"id":job_id,"name":name,"run_id":CTX["run"],"run_attempt":CTX["attempt"],"head_sha":CTX["head"],"status":"completed","conclusion":"success","started_at":"2026-12-27T01:10:00Z","completed_at":"2026-12-27T01:12:00Z"}
                jobs.append(j)
                data=zip_bytes((shadow_files(scenario,files)[1] if pilot else reports(scenario)).items())
                info={"id":artifact_id,"name":art_name,"expired":False,"size_in_bytes":len(data),"workflow_run":{"id":CTX["run"],"head_sha":CTX["head"],"repository_id":a.api.REPO_ID},"digest":"sha256:"+a.digest(data)}
                arts.append(info)
                routes[f"actions/artifacts/{artifact_id}"]=encoded(info)
                routes[f"actions/artifacts/{artifact_id}/zip"]=data
                routes[f"actions/jobs/{job_id}/logs"]=(f"2026Z SHA256 digest of uploaded artifact is {a.digest(data)}\n2026Z Artifact {art_name} successfully finalized. Artifact ID {artifact_id}\n").encode()
        comparison=lambda j=jobs,art=arts,r=routes: c.compare_all(j,art,CTX,TREE,IDENT,builder,files,r.__getitem__,a)
        result,ss,cs=comparison()
        self.assertEqual((len(result),len(ss),len(cs)),(10,10,10))
        for bad in (jobs[:-1],jobs+[jobs[0]], [{**jobs[0],"conclusion":"failure"},*jobs[1:]],[{**jobs[0],"run_attempt":2},*jobs[1:]]):
            with self.assertRaises(ValueError):comparison(j=bad)
        for bad in (arts[:-1],arts+[arts[0]]):
            with self.assertRaises(ValueError):comparison(art=bad)
        for key in ("actions/artifacts/1000/zip","actions/jobs/100/logs"):
            changed={**routes,key:b"wrong"}
            with self.assertRaises(ValueError):comparison(r=changed)
        changed={**routes};info=json.loads(changed["actions/artifacts/1000"]);info["digest"]="sha256:"+"0"*64;changed["actions/artifacts/1000"]=encoded(info)
        with self.assertRaises(ValueError):comparison(r=changed)
        # Valid new raw digest/job provenance but changed actual named details
        # must still fail policy comparison, not merely archive validation.
        changed={**routes}
        wrong=reports("preferences");rep=json.loads(wrong["native-case-evidence.json"]);rep["checks"][0]["details"]["syntheticPolicyTestOnly"]=False;wrong["native-case-evidence.json"]=encoded(rep)
        data=zip_bytes(wrong.items());info={**arts[1],"digest":"sha256:"+a.digest(data),"size_in_bytes":len(data)}
        changed["actions/artifacts/1000/zip"]=data
        # 1000 is canonical preferences (pilot uses 1001).
        info={**arts[1],"id":1000,"name":a.artifact_name("e2e-native-linux-expanded-preferences",CTX),"digest":"sha256:"+a.digest(data),"size_in_bytes":len(data)}
        changed["actions/artifacts/1000"]=encoded(info)
        changed["actions/jobs/100/logs"]=(f"SHA256 digest of uploaded artifact is {a.digest(data)}\nArtifact {info['name']} successfully finalized. Artifact ID 1000\n").encode()
        changed_arts=[info if x["id"]==1000 else x for x in arts]
        with self.assertRaisesRegex(ValueError,"semantic detail parity"):comparison(art=changed_arts,r=changed)

    def test_explicit_log_redirect_retry_no_token_forwarding(self):
        endpoint="actions/jobs/8/logs"
        signed="https://storage.example.invalid/log?opaque=private-fixture-token"
        raw=b"exact job upload log"
        def http(code,headers=None,body=b""):
            return urllib.error.HTTPError("https://opaque.example.invalid/",code,"opaque",headers or {},io.BytesIO(body))
        class Opener:
            def __init__(self,events):self.events=list(events);self.requests=[]
            def open(self,request,timeout):
                self.requests.append((request.full_url,dict(request.header_items())))
                result=self.events.pop(0)
                if isinstance(result,Exception):raise result
                return result
        class Response(io.BytesIO):
            code=200
        opener=Opener([http(404),http(302,{"Location":signed}),http(403),http(302,{"Location":signed}),Response(raw)])
        waits=[]
        self.assertEqual(a.read_upload_job_log(endpoint,opener=opener,sleep=waits.append,token="test-bearer"),raw)
        self.assertEqual(waits,[2,4])
        for url,headers in opener.requests:
            if url==signed:self.assertNotIn("Authorization",headers)
            else:
                self.assertEqual(url,"https://api.github.com/repos/flowforever/GitEverything/"+endpoint)
                self.assertEqual(headers["Authorization"],"Bearer test-bearer")
        for unsafe in ("http://storage.example.invalid/log","https://user:pw@storage.example.invalid/log","/relative","https://storage.example.invalid/log#frag"):
            opener=Opener([http(302,{"Location":unsafe})])
            with self.assertRaisesRegex(ValueError,"invalid signed job log redirect"):a.read_upload_job_log(endpoint,opener=opener,sleep=lambda _:None,token="test-bearer")
            self.assertEqual(len(opener.requests),1)
        opener=Opener([http(302,{"Location":signed}),http(302,{"Location":"https://untrusted.example.invalid/"})])
        with self.assertRaisesRegex(ValueError,"signed log download HTTP 302"):a.read_upload_job_log(endpoint,opener=opener,sleep=lambda _:None,token="test-bearer")
        self.assertEqual(len(opener.requests),2)
        opener=Opener([http(401)])
        with self.assertRaisesRegex(ValueError,"GitHub API HTTP 401"):a.read_upload_job_log(endpoint,opener=opener,sleep=lambda _:None,token="test-bearer")
        opener=Opener([http(404)]*(len(a.LOG_RETRY_DELAYS)+1))
        waits=[]
        with self.assertRaisesRegex(ValueError,"after bounded retries: GitHub API HTTP 404"):a.read_upload_job_log(endpoint,opener=opener,sleep=waits.append,token="test-bearer")
        self.assertEqual(waits,list(a.LOG_RETRY_DELAYS))
        with self.assertRaisesRegex(ValueError,"unexpected job log endpoint"):a.read_upload_job_log("actions/jobs/8/logs?unsafe",opener=Opener([]),token="test-bearer")
        with self.assertRaisesRegex(ValueError,"missing read-only"):a.read_upload_job_log(endpoint,opener=Opener([]),token="")
        opener=Opener([http(302,{"Location":signed}),Response(b"x"*(a.LOG_LIMIT+1))])
        with self.assertRaisesRegex(ValueError,"exceeds size limit"):a.read_upload_job_log(endpoint,opener=opener,token="test-bearer")

    def test_actual_owned_proc_exe_observer(self):
        # Actual harmless subprocess, not Tauri or physical proof. No host
        # credential access; only read this spawned exact fixture process.
        with tempfile.TemporaryDirectory() as tmp:
            root=pathlib.Path(tmp);binary=root/"gitdesktop";out=root/"output";out.mkdir()
            # Use a private harmless compiled ELF, not a renamed system
            # applet. Hosted coreutils still selected "gitdesktop" through
            # its executable name even when argv[0] was set to "sleep".
            # Require a genuine compiler and preserve the actual /proc/exe
            # and exact private profile assertions on one owned PID.
            source=root/"fixture.c"
            source.write_text("#include <unistd.h>\nint main(void) { sleep(30); return 0; }\n")
            cc=shutil.which("cc")
            self.assertIsNotNone(cc,"The native observer guard requires the hosted C compiler")
            subprocess.run([cc,"-O0",str(source),"-o",str(binary)],check=True,timeout=30)
            binary.chmod(0o500)
            env={"HOME":str(root/"home"),"XDG_CONFIG_HOME":str(root/"config"),"XDG_DATA_HOME":str(root/"data"),"XDG_CACHE_HOME":str(root/"cache"),"XDG_RUNTIME_DIR":str(root/"runtime")}
            proc=subprocess.Popen([str(binary)],env=env)
            try:
                self.assertIsNone(proc.poll())
                # A transient empty cmdline may be observed immediately after
                # spawn on a busy runner. Wait for this same live PID only;
                # a dead/replaced process or wrong nonempty argv still fails.
                cmdline=pathlib.Path("/proc")/str(proc.pid)/"cmdline"
                argv0=b""
                for _ in range(50):
                    self.assertIsNone(proc.poll())
                    argv0=cmdline.read_bytes().split(b"\0",1)[0]
                    if argv0: break
                    time.sleep(.02)
                self.assertEqual(argv0,os.fsencode(binary))
                st=l.start(proc.pid)[0]
                l.actual(proc.pid,st,root,binary,l.hash_file(binary),out)
                self.assertEqual(len(list(out.glob("shadow-exec-*.json"))),1)
                self.assertIn(proc.pid,l.live_executables(binary))
                with self.assertRaises(ValueError):l.actual(proc.pid,st,root,binary,"0"*64,out)
                with self.assertRaises(ValueError):l.actual(proc.pid,"0",root,binary,l.hash_file(binary),out)
            finally:proc.terminate();proc.wait()
            self.assertNotIn(proc.pid,l.live_executables(binary))

if __name__=="__main__":unittest.main()
