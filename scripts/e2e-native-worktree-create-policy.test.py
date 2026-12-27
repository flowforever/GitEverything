"""Synthetic policy tests; these are not native evidence/admissions."""
import base64
import copy
import hashlib
import importlib.util
import io
import json
import pathlib
import struct
import unittest
import zipfile
import zlib

spec=importlib.util.spec_from_file_location("policy",pathlib.Path(__file__).with_name("e2e-native-worktree-create-policy.py"))
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)


def synthetic():
    source="1"*40; tree="2"*40; base="3"*40; base_tree="4"*40
    root="/home/runner/work/_temp/ge-native-e2e.synthetic1"
    n={"schemaVersion":1,"scope":"disposable hosted Linux loopback-only network namespace","sourceSha":source,"githubRunId":"123","scenario":p.SCENARIO,"fixtureRoot":root,"parentNetns":"net:[1]","privateNetns":"net:[2]","parentMountns":"mnt:[3]","privateMountns":"mnt:[4]","sysfsRemountedPrivate":True,"uid":1001,"gid":1001,"supplementaryGroups":[],"capabilitiesDropped":True,"noNewPrivileges":True,"credentialEnvironmentAllowlistOnly":True,"freshGhConfig":True,"freshGlabConfig":True,"loopbackOnly":True,"noNonLoopbackRoutes":True,"defaultRoute":False,"result":"running","networkBefore":{"interfaces":["lo"],"sysfsInterfaces":["lo"],"nonLoopbackRoutes":0,"defaultRoute":False,"loopbackAddresses":["127.0.0.1","::1"],"allRoutes":["127.0.0.1/32","::1/128"]}}
    clone_content=b"Synthetic independent clone proof\n"
    clone_blob=p.git_object("blob",clone_content);clone_tree=p.git_object("tree",b"100644 native-clone-proof.txt\0"+bytes.fromhex(clone_blob))
    details=[
        {"tauri":True},{"branch":"main","headUnchanged":True},
        dict.fromkeys(["exactIndex","headUnchanged","workingFileUnchanged","branchUnchanged"],True),
        dict.fromkeys(["indexRestored","headUnchanged","workingFileUnchanged","branchUnchanged"],True),
        {"branch":"main","head":"a"*40,"tree":clone_tree,"originalHead":"c"*40,"sourceHead":"a"*40,**dict.fromkeys(["cancelledNoPath","refusedPathUnchanged","noInvalidTabOrRecent","exactCloneIndex","sameBranchDistinctIdentity","originalCheckoutUnchanged","repeatReusesTab","originalTabRestored"],True)},
        {"sameBranch":p.BRANCH,**dict.fromkeys(["separateGitDirs","distinctRepoHeads","exactBothCreated","exactBothTabs","globalLinkedOnly","mainStatesUnchanged"],True)}
    ]
    report={"schemaVersion":1,"platform":"linux","layer":"native","scenario":p.SCENARIO,"scope":p.SCOPE,"outcome":"subchecks-passed","sourceSha":source,"sourceTree":tree,"githubRunId":"123","sourceIdentity":{"sourceSha":source,"sourceTree":tree,"baselineSha":base,"baselineTree":base_tree,"checkedBase":base,"sourceRelation":"exact-product-test-only-delta","productEquivalent":True,"nonTestChanges":[],"releaseVerified":False},"checks":[{"id":id,"name":name,"result":"passed","details":d} for (id,name),d in zip(p.CHECKS,details)],"networkIsolation":n}
    final={**n,"result":"passed","childExitCode":0,"networkAfter":copy.deepcopy(n["networkBefore"])}
    files={"native-case-evidence.json":report,"network-isolation.json":final}
    home=root+"/home"
    proofs=[];rows=[]
    # Real PNG structure for validator unit tests, not a native screenshot.
    def chunk(name, data):
        return struct.pack(">I",len(data))+name+data+struct.pack(">I",zlib.crc32(name+data))
    width,height=640,480
    pixels=b"".join(b"\0"+bytes((i+y)%256 for i in range(width*3)) for y in range(height))
    png=b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",width,height,8,2,0,0,0))+chunk(b"IDAT",zlib.compress(pixels))+chunk(b"IEND",b"")
    for owner,repo,linked,file,content,head in [
      ("FixtureCheckout",home+"/FixtureCheckout",home+"/FixtureCrossRepoOriginal","e2e-file.txt",b"base\n","c"*40),
      ("FixtureCloneSource",home+"/FixtureCloneParent/FixtureCloneSource",home+"/FixtureCrossRepoClone","native-clone-proof.txt",clone_content,"a"*40),
    ]:
      blob=p.git_object("blob",content);proof_tree=p.git_object("tree",b"100644 "+file.encode()+b"\0"+bytes.fromhex(blob))
      proof={"head":head,"tree":proof_tree,"gitDir":repo+"/.git/worktrees/"+linked.split("/")[-1],"indexEntries":f"100644 {blob} 0\t{file}","bytes":base64.b64encode(content).decode()}
      form={"title":"New worktree","base":"main","folder":linked,"branch":p.BRANCH,"full":linked,"button":True}
      files[f"native-cross-repo-create-{owner}.json"]={"checked":form,"proof":proof}
      proofs.append({"repo":repo,"path":linked,**proof})
      rows.append({"path":linked,"titles":[owner,p.BRANCH,head],"text":"\n".join([owner,p.BRANCH,"Linked",linked,"Clean",head[:7],"Open worktree"])})
      for image in (f"native-cross-repo-create-{owner}-confirm.png",f"native-cross-repo-create-{owner}-linked.png",f"native-cross-repo-created-{owner}-open.png"):
          files[image]=png
    files["native-cross-repo-created-global.json"]={"proofs":proofs,"global":rows}
    files["native-cross-repo-created-global.png"]=png
    return files


def archive(files):
    out=io.BytesIO()
    with zipfile.ZipFile(out,"w",zipfile.ZIP_DEFLATED) as z:
      for name,data in files.items():
        z.writestr(name,data if isinstance(data,bytes) else json.dumps(data).encode())
    raw=out.getvalue()
    with zipfile.ZipFile(io.BytesIO(raw)) as z: report=z.read("native-case-evidence.json")
    r=json.loads(report)
    env={"caseId":p.CASE,"level":"native","platform":"linux","artifactSha256":hashlib.sha256(raw).hexdigest(),"reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode(),"testedSourceSha":r["sourceSha"],"testedTree":r["sourceTree"],"baselineSha":r["sourceIdentity"]["baselineSha"],"baselineTree":r["sourceIdentity"]["baselineTree"],"runId":123,"attempt":1,"jobId":456,"artifactId":789,"headSha":r["sourceSha"]}
    return env,raw


class Policy(unittest.TestCase):
    def test_archive_exact_and_producer(self):
        env,raw=archive(synthetic())
        p.verify_archive(env,raw)
        p.verify_producer_bytes(pathlib.Path(__file__).with_name("e2e-native-cross-repo-create.mjs").read_bytes())
        with self.assertRaises(AssertionError):p.verify_producer_bytes(b"changed")

    def test_archive_rejects_wrong_case_markers_proofs_and_isolation(self):
        mutations=[
            lambda f:f["native-case-evidence.json"].update(outcome="failed"),
            lambda f:f["native-case-evidence.json"]["checks"].pop(),
            lambda f:f["native-case-evidence.json"]["checks"].append(copy.copy(f["native-case-evidence.json"]["checks"][-1])),
            lambda f:f["native-cross-repo-create-FixtureCheckout.json"]["checked"].update(base="wrong"),
            lambda f:f["native-cross-repo-create-FixtureCheckout.json"]["proof"].update(indexEntries="wrong"),
            lambda f:f["native-cross-repo-create-FixtureCloneSource.json"]["proof"].update(tree="f"*40),
            lambda f:f["native-cross-repo-created-global.json"]["global"][0].update(titles=["WrongRepo",p.BRANCH,"c"*40]),
            lambda f:f["native-cross-repo-created-global.json"]["proofs"][0].update(gitDir="wrong"),
            lambda f:f["network-isolation.json"].update(result="failed"),
            lambda f:f["network-isolation.json"]["networkAfter"].update(interfaces=["eth0"]),
            lambda f:f.pop("native-cross-repo-created-FixtureCheckout-open.png"),
        ]
        for mutate in mutations:
            files=synthetic();mutate(files);env,raw=archive(files)
            with self.assertRaises((AssertionError,KeyError,ValueError)):p.verify_archive(env,raw)

    def test_api_requires_single_successful_exact_supplemental_run(self):
        env,raw=archive(synthetic())
        run={"id":123,"repository":{"id":p.REPO_ID},"head_sha":env["headSha"],"path":".github/workflows/e2e-regression.yml","status":"completed","conclusion":"success","run_attempt":1,"event":"pull_request"}
        job={"id":456,"run_id":123,"run_attempt":1,"name":"native-linux-expanded (cross-repo-create)","status":"completed","conclusion":"success","started_at":"start","completed_at":"end"}
        artifact={"id":789,"expired":False,"name":"e2e-native-linux-expanded-cross-repo-create-123-attempt-1","digest":"sha256:"+env["artifactSha256"],"size_in_bytes":len(raw),"workflow_run":{"id":123,"head_sha":env["headSha"],"repository_id":p.REPO_ID}}
        commit={"sha":env["testedSourceSha"],"tree":{"sha":env["testedTree"]},"parents":[]}
        p.verify_api(env,run,job,artifact,commit)
        for i,key,value in [(0,"conclusion","failure"),(1,"name","native-linux"),(1,"run_id",999),(2,"name","e2e-native-linux-expanded-global-worktrees-123-attempt-1"),(2,"digest","sha256:wrong"),(3,"sha","f"*40)]:
            packet=copy.deepcopy([run,job,artifact,commit]);packet[i][key]=value
            with self.assertRaises(AssertionError):p.verify_api(env,*packet)

if __name__=="__main__": unittest.main()
