"""Synthetic policy tests, not native evidence or admissions."""
import copy,hashlib,importlib.util,io,json,pathlib,unittest,zipfile
base=pathlib.Path(__file__)
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,base.with_name(path));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
p=load("global_policy","e2e-native-global-worktrees-policy.py")
old=load("create_tests","e2e-native-worktree-create-policy.test.py")

def synthetic():
    source=old.synthetic()
    r=source["native-case-evidence.json"]; n=r["networkIsolation"];n["scenario"]=r["scenario"]=p.SCENARIO
    f=source["network-isolation.json"];f["scenario"]=p.SCENARIO
    home=n["fixtureRoot"]+"/home";older=home+"/FixtureGlobalLinkedOriginal";newer=home+"/FixtureGlobalLinkedClone"
    a={"repo":home+"/FixtureCheckout","linked":older,"head":"d"*40,"time":1577880000,"activityMs":1672574400000}
    b={"repo":home+"/FixtureCloneParent/FixtureCloneSource","linked":newer,"head":"e"*40,"time":1609502400,"activityMs":1641038400000}
    d=[{"sameBranch":p.BRANCH,"olderHead":a["head"],"newerHead":b["head"],**dict.fromkeys(["distinctGitDir","distinctRepoIdentity","exactBothTabs","mainStatesUnchanged"],True)},
       {"newestFirst":[newer,older],"oldestFirst":[older,newer],**dict.fromkeys(["linkedOnly","exactTwoRows","sameBranchAcrossBoth","exactSearchAndClear","noPhantomSearchMatch","exactBothOpen","mainStatesUnchanged"],True)}]
    for dirty in (True,False):
      d.append({"dirty":dirty,"remainingPaths":[older] if dirty else [],**dict.fromkeys(["cancelPreserved","exactPreview","linkedPathRemoved","exactGitDirRemoved","bothMainStatesUnchanged","bothBranchRefsPreserved"],True)})
    r["checks"]=r["checks"][:5]+[{"id":i,"name":name,"result":"passed","details":details} for (i,name),details in zip(p.CHECKS[5:],d)]
    files={"native-case-evidence.json":r,"network-isolation.json":f}
    def order(rows,sort,dates):
      return {"paths":[i["linked"] for i in rows],"heads":[[p.BRANCH,i["head"]] for i in rows],"dates":dates,"sort":sort,"value":"","visiblePages":1,"visibleFields":1,"emptyMessage":False,"text":"Showing 2 of 2 linked worktrees","labels":["\n".join([i["repo"].split("/")[-1],p.BRANCH,i["linked"],"Linked","Clean",i["head"][:7],"Open worktree","Remove"]) for i in rows]}
    files["native-global-worktrees-orders.json"]={"fixture":[a,b],"initial":order([b,a],"newest",["2022-01-01T12:00:00.000Z","2023-01-01T12:00:00.000Z"]),"sorted":order([a,b],"oldest",["2023-01-01T12:00:00.000Z","2022-01-01T12:00:00.000Z"])}
    png=source["native-cross-repo-created-global.png"]
    for kind,item in (("dirty",b),("clean",a)):
      proof={"title":"Delete this worktree?","target":item["linked"],"count":1,"confirmEnabled":True,"files":["global-fixture-dirty.txt\nUntracked\n"] if kind=="dirty" else [],"text":p.BRANCH+" Cancel "+("Force remove Force-removing permanently discards these uncommitted changes. (1)" if kind=="dirty" else "Remove worktree")}
      files[f"native-global-remove-{kind}-preview.json"]={"first":proof,"second":copy.deepcopy(proof),"path":item["linked"],"head":item["head"],"gitDir":item["repo"]+"/.git/worktrees/"+item["linked"].split("/")[-1]}
      for phase in ("cancel-preview","confirm-preview","complete"):files[f"native-global-remove-{kind}-{phase}.png"]=png
      for action in ("search","open"):files[f"native-global-worktree-{action}-{item['linked'].split('/')[-1]}.png"]=png
    for direction in ("newest","oldest"):files[f"native-global-worktrees-{direction}.png"]=png
    return files

def archive(files):
    env,raw=old.archive(files);env["caseId"]=p.CASE;return env,raw

class Policy(unittest.TestCase):
    def test_exact_archive_and_source(self):
      env,raw=archive(synthetic());p.verify_archive(env,raw)
      p.verify_producer_bytes(base.with_name("e2e-native-global-worktrees.mjs").read_bytes())
      with self.assertRaises(AssertionError):p.verify_producer_bytes(b"changed")
    def test_rejects_wrong_or_missing_proof(self):
      mutations=[
      lambda f:f["native-case-evidence.json"].update(outcome="failed"),
      lambda f:f["native-case-evidence.json"]["checks"].pop(),
      lambda f:f["native-case-evidence.json"]["checks"].append(copy.deepcopy(f["native-case-evidence.json"]["checks"][-1])),
      lambda f:f["native-case-evidence.json"]["checks"][-1]["details"].update(bothMainStatesUnchanged=False),
      lambda f:f["native-global-worktrees-orders.json"]["initial"]["paths"].reverse(),
      lambda f:f["native-global-worktrees-orders.json"]["initial"]["dates"].reverse(),
      lambda f:f["native-global-worktrees-orders.json"]["fixture"][0].update(head="a"*40),
      lambda f:f["native-global-remove-dirty-preview.json"]["first"].update(files=[]),
      lambda f:f["native-global-remove-clean-preview.json"].update(gitDir="/wrong"),
      lambda f:f["native-global-remove-clean-preview.json"]["second"].update(confirmEnabled=False),
      lambda f:f.pop("native-global-remove-dirty-complete.png"),
      lambda f:f["network-isolation.json"].update(result="failed"),
      lambda f:f["network-isolation.json"]["networkAfter"].update(interfaces=["eth0"]),
      ]
      for mutate in mutations:
        f=synthetic();mutate(f);env,raw=archive(f)
        with self.assertRaises((AssertionError,KeyError,ValueError)):p.verify_archive(env,raw)
    def test_api_overall_and_exact_success(self):
      env,raw=archive(synthetic())
      run={"id":123,"repository":{"id":p.REPO_ID},"head_sha":env["headSha"],"path":".github/workflows/e2e-regression.yml","status":"completed","conclusion":"success","run_attempt":1,"event":"pull_request"}
      job={"id":456,"run_id":123,"run_attempt":1,"name":"native-linux-expanded (global-worktrees)","status":"completed","conclusion":"success","started_at":"start","completed_at":"end"}
      artifact={"id":789,"expired":False,"name":"e2e-native-linux-expanded-global-worktrees-123-attempt-1","digest":"sha256:"+env["artifactSha256"],"size_in_bytes":len(raw),"workflow_run":{"id":123,"head_sha":env["headSha"],"repository_id":p.REPO_ID}}
      commit={"sha":env["testedSourceSha"],"tree":{"sha":env["testedTree"]},"parents":[]}
      p.verify_api(env,run,job,artifact,commit)
      for i,key,v in [(0,"status","in_progress"),(0,"conclusion","failure"),(1,"name","native-linux-expanded (stash-refusal)"),(1,"run_id",999),(2,"digest","sha256:wrong"),(3,"sha","f"*40)]:
        packet=copy.deepcopy([run,job,artifact,commit]);packet[i][key]=v
        with self.assertRaises(AssertionError):p.verify_api(env,*packet)
if __name__=="__main__":unittest.main()
