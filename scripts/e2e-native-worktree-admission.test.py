"""Synthetic dispatch/negative tests; no actual admission or CI claim."""
import base64,copy,hashlib,importlib.util,json,pathlib,subprocess,tempfile,unittest
here=pathlib.Path(__file__).resolve()
def load(name):
    s=importlib.util.spec_from_file_location(name,here.with_name(name+".py"));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
p=load("e2e-native-worktree-admission")
audit=load("e2e-audit-admissions")
create=load("e2e-native-worktree-create-policy.test")
manager=load("e2e-native-global-worktrees-policy.test")

def git(root,*args):return subprocess.check_output(["git",*args],cwd=root)
def packet(case,root):
    factory=create if case=="GE-WT-001" else manager
    files=factory.synthetic()
    env,raw=factory.archive(files)
    module,path=p.native_worktree_policy(env)
    source=here.with_name(path.split("/")[-1]).read_bytes()
    (root/"scripts").mkdir();(root/"scripts"/path.split("/")[-1]).write_bytes(source)
    git(root,"add","scripts");git(root,"commit","-m","test-only landed producer")
    landed=git(root,"rev-parse","HEAD").decode().strip()
    real_tree=git(root,"rev-parse","HEAD^{tree}").decode().strip()
    base=git(root,"rev-parse","HEAD^").decode().strip()
    base_tree=git(root,"rev-parse","HEAD^^{tree}").decode().strip()
    r=files["native-case-evidence.json"];r["sourceSha"]=landed;r["sourceTree"]=real_tree
    r["sourceIdentity"].update(sourceSha=landed,sourceTree=real_tree,baselineSha=base,baselineTree=base_tree,checkedBase=base)
    r["networkIsolation"]["sourceSha"]=landed;files["network-isolation.json"]["sourceSha"]=landed
    env,raw=factory.archive(files)
    env.update(landedSourceSha=landed,jobConclusion="success",nativeProof={"scenario":module.SCENARIO,"producerPath":path,"producerSha256":module.PRODUCER_SHA256,"artifactName":f"e2e-native-linux-expanded-{module.SCENARIO}-123-attempt-1","runConclusion":"success","runAttempt":1})
    run={"id":123,"repository":{"id":module.REPO_ID},"head_sha":env["headSha"],"path":".github/workflows/e2e-regression.yml","status":"completed","conclusion":"success","run_attempt":1,"event":"pull_request"}
    job={"id":456,"run_id":123,"run_attempt":1,"name":f"native-linux-expanded ({module.SCENARIO})","status":"completed","conclusion":"success","started_at":"start","completed_at":"end"}
    artifact={"id":789,"expired":False,"name":env["nativeProof"]["artifactName"],"digest":"sha256:"+env["artifactSha256"],"size_in_bytes":len(raw),"workflow_run":{"id":123,"head_sha":env["headSha"],"repository_id":module.REPO_ID}}
    commit={"sha":env["testedSourceSha"],"tree":{"sha":env["testedTree"]},"parents":[]}
    blob={"path":path,"type":"file","encoding":"base64","size":len(source),"sha":hashlib.sha1(b"blob "+str(len(source)).encode()+b"\0"+source).hexdigest(),"content":base64.b64encode(source).decode()}
    return env,raw,run,job,artifact,commit,blob

class Dispatch(unittest.TestCase):
    def test_complete_exact_dispatch_and_rejects_partial(self):
        for case in ("GE-WT-001","GE-WT-002"):
            with tempfile.TemporaryDirectory(prefix="wt-policy-unit-") as temp:
                root=pathlib.Path(temp)
                git(root,"init","-b","main");git(root,"config","user.name","Fixture");git(root,"config","user.email","fixture@example.invalid");git(root,"config","commit.gpgsign","false")
                (root/"app.txt").write_text("immutable baseline product")
                git(root,"add","app.txt");git(root,"commit","-m","fixture baseline")
                env,raw,run,job,artifact,commit,blob=packet(case,root)
                self.assertTrue(audit.EVIDENCE.fullmatch(f"docs/quality/baseline/evidence/{case}/native-linux-123.json"))
                audit.validate_api(env,run,job,artifact,commit);audit.validate_archive(env,raw);p.verify_landed_source(env,blob,root)
                for i,key,value in [(0,"run_attempt",2),(0,"status","in_progress"),(0,"conclusion","failure"),(1,"name","native-linux"),(1,"run_attempt",2),(2,"name","e2e-native-linux-expanded-wrong-123-attempt-1"),(3,"sha","f"*40)]:
                    args=copy.deepcopy([run,job,artifact,commit]);args[i][key]=value
                    with self.assertRaises(AssertionError):audit.validate_api(env,*args)
                for key,value in [("runConclusion","failure"),("runAttempt",2),("producerSha256","f"*64),("scenario","wrong")]:
                    altered=copy.deepcopy(env);altered["nativeProof"][key]=value
                    with self.assertRaises(AssertionError):audit.validate_archive(altered,raw)
                for key,value in [("sha","f"*40),("size",1),("content",base64.b64encode(b"fake").decode()),("path","scripts/not-reviewed.mjs")]:
                    with self.assertRaises(AssertionError):p.verify_landed_source(env,{**blob,key:value},root)
                with self.assertRaises(AssertionError):audit.validate_archive(env,raw+b"corrupt")
                for alteration in ({"caseId":"GE-GIT-001"},{"level":"renderer-e2e"},{"platform":"windows"}):
                    self.assertIsNone(p.native_worktree_policy({**env,**alteration}))
                with self.assertRaises((AssertionError,subprocess.CalledProcessError)):p.verify_landed_source({**env,"testedTree":"f"*40},blob,root)
                # A side commit containing the same actual producer cannot be admitted.
                git(root,"checkout","--detach",env["baselineSha"])
                with self.assertRaises(subprocess.CalledProcessError):p.verify_landed_source(env,blob,root)

if __name__=="__main__":unittest.main()
