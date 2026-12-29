"""One isolated grouped Contract source retest; no application packaging/launch."""
import hashlib, json, os, pathlib, re, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
MANIFEST = "test/e2e/catalog/contract-closure-group.json"
RUNNER = "scripts/e2e-contract-closure-run.py"
GUARD_TEST = "scripts/e2e-contract-closure-run.test.py"
WORKFLOW = ".github/workflows/e2e-regression.yml"
MANIFEST_SHA = "ba8515a75abaf3e8cb150885b31dea26c20e5fdaab556b7b7f92d05703225324"
WORKFLOW_NORMALIZED_SHA = "ad20337e4328218e283beb8df5a2f03ddcfe27f024d4818a41094b199e9f95ce"
EXPECTED_TEST_TREE = "d4b297ec6c61288a28dfe938cfbfd1960cefa5f4"
GUARD_TEST_SHA = "aa62eac98333056298cada3bca01b23dbcebdb6382dc1a5add9d6403948969b5"
PLAN = json.loads((ROOT/MANIFEST).read_text())
REPO = "flowforever/GitEverything"
BRANCH = "refs/heads/test/e2e-contract-closure-group"
CURRENT = "4f96949d91202bbd7b57c26a2caee21fad082305"
CURRENT_TREE = "4282a65ae5e4cf75a166e3fc62720219f68278ba"
FROZEN = "12e765ef63790bd41900bcd0164e088ae2a8b520"
FROZEN_TREE = "bdaa0a50a89c8b4f76e02c0655bef056438c1043"
PATCHED = {
 "scripts/e2e-contract-shell-policy.test.py","scripts/e2e-contract-updater-policy.test.py",
 "src/test/contract-agent-shared-activity.test.tsx","src/test/contract-native-confirm-accessibility.test.tsx",
 "src/test/pr-continuous-files.test.tsx","src/test/pr-diff-context-warmup.test.tsx",
 "src/test/repo-list-reopen-rows.test.tsx","src/test/shell-open-folder.test.tsx",
}
METHODS = {"scripts/e2e-performance-metrics.test.mjs","scripts/e2e-compare-renderer-performance.test.mjs",
           "scripts/e2e-performance-metrics.mjs","scripts/e2e-compare-renderer-performance.mjs"}
EXPECTED_CELLS = {"GE-NAT-001/contract/linux","GE-NAT-002/contract/linux","GE-NAT-004/contract/linux",
                  "GE-NAT-008/contract/linux","GE-PERF-001/contract/linux","GE-PERF-002/contract/linux"}


def need(condition, message):
    if not condition:
        raise ValueError(message)


def git(repo, *args):
    return subprocess.check_output(["git","-C",str(repo),*args], timeout=60)


def rev(repo,*args):
    return git(repo,*args).decode().strip()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def pinned_plan(raw):
    need(sha(raw)==MANIFEST_SHA,"reviewed manifest bytes changed")
    return json.loads(raw)


def check_plan():
    p=pinned_plan((ROOT/MANIFEST).read_bytes())
    need(p["schemaVersion"]==1 and p["branch"]==BRANCH.removeprefix("refs/heads/") and p["profile"]=="refactor-baseline" and
         p["current"]==CURRENT and p["currentTree"]==CURRENT_TREE and p["frozen"]==FROZEN and p["frozenTree"]==FROZEN_TREE and
         p["currentTestTree"]=="d4b297ec6c61288a28dfe938cfbfd1960cefa5f4" and
         p["testPatchSha256"]=="c5720dae2005ae60536cd2800a55e1620850b1cdda2cfe033e3a4ee1335a6940",
         "wrong reviewed Contract source")
    need(set(p["patchedFiles"])==PATCHED and set(p["methodFiles"])==METHODS and
         all(re.fullmatch("[0-9a-f]{64}",s) for s in [*p["patchedFiles"].values(),*p["methodFiles"].values()]),
         "unexpected test-only file roster")
    need(len(p["vitestExpected"])==6 and len({(r["path"],r["fullName"]) for r in p["vitestExpected"]})==6 and
         {r["path"] for r in p["vitestExpected"]}=={x for x in PATCHED if x.startswith("src/test/")} and
         all("GE-CONTRACT-" in r["fullName"] for r in p["vitestExpected"]), "wrong six new assertions")
    need(set(p["proposedContractCells"])==EXPECTED_CELLS and p["candidateOnly"] is True and
         all(p[k] is False for k in ("caseAdmitted","appBuild","nativeCredit","signedCredit","performanceCredit")),
         "scope cannot grant admission or build")
    need([(r["id"],r["sha256"],r["actualPassed"]) for r in p["priorRawReuse"]]==[
      (17968343465,"06217d28fc6b5516f46c93adace869b15691a12f01952aa4b166e135f9fb3644",5815),
      (17968745350,"8aa1637d54f1d5f510738dfbf3b8776bdf62a24cf5b25a1409f475d7b7d73b50",4761)],"wrong prior reusable evidence")


def tree_entry(repo, tree, name):
    entry=git(repo,"ls-tree","-z",tree,"--",name)
    match=re.fullmatch(rb"100644 blob ([0-9a-f]{40})\t([^\0]+)\0",entry)
    need(match is not None and match[2].decode()==name,"non-regular or wrong source tree path")
    return match[1].decode()


def reconstruct_tests(repo, candidate):
    # Independent temporary index: combine the exact original reviewed
    # product tree and exactly the eight candidate test blobs/modes. Never
    # trust an asserted currentTestTree field or rewrite the real index.
    with tempfile.TemporaryDirectory(prefix="ge-contract-tree-") as td:
        env=dict(os.environ,GIT_INDEX_FILE=str(pathlib.Path(td)/"index"))
        def idx(*args):
            return subprocess.check_output(["git","-C",str(repo),*args],env=env,timeout=60).decode().strip()
        idx("read-tree",CURRENT_TREE)
        for name in sorted(PATCHED):
            blob=tree_entry(repo,candidate,name)
            idx("update-index","--add","--cacheinfo","100644",blob,name)
        return idx("write-tree")


def verify_immutable_source(repo, candidate):
    expected=pinned_plan(git(repo,"show",candidate+":"+MANIFEST))
    need(reconstruct_tests(repo,candidate)==EXPECTED_TEST_TREE,"actual eight-test-only tree differs")
    for name,digest in {**expected["patchedFiles"],**expected["methodFiles"]}.items():
        blob=tree_entry(repo,candidate,name)
        raw=git(repo,"cat-file","blob",blob)
        need(sha(raw)==digest,"wrong exact reviewed file bytes")
        if name in METHODS:
            need(tree_entry(repo,CURRENT_TREE,name)==blob,"method source differs from original product")
    return expected


def verify_controls(head):
    workflow=git(ROOT,"show",head+":"+WORKFLOW)
    runner=git(ROOT,"show",head+":"+RUNNER)
    test=git(ROOT,"show",head+":"+GUARD_TEST)
    manifest=git(ROOT,"show",head+":"+MANIFEST)
    for path,raw in ((WORKFLOW,workflow),(RUNNER,runner),(GUARD_TEST,test),(MANIFEST,manifest)):
        blob=tree_entry(ROOT,head,path)
        need((ROOT/path).read_bytes()==raw==git(ROOT,"cat-file","blob",blob),"control source changed")
    normalized,n=re.subn(rb'(?m)^  GE_CONTRACT_RUNNER_SHA: "[0-9a-f]{64}"$',b'  GE_CONTRACT_RUNNER_SHA: "'+b'0'*64+b'"',workflow)
    need(n==1 and sha(normalized)==WORKFLOW_NORMALIZED_SHA,"reviewed workflow source changed")
    need(sha(runner)==os.environ.get("GE_CONTRACT_RUNNER_SHA") and
         ('  GE_CONTRACT_RUNNER_SHA: "'+sha(runner)+'"').encode() in workflow,
         "reviewed runner source changed")
    need(sha(test)==GUARD_TEST_SHA,"reviewed guard test source changed")
    pinned_plan(manifest)


def gate():
    check_plan()
    env=os.environ
    need(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and
         env.get("RUNNER_OS")=="Linux" and env.get("GITHUB_REPOSITORY")==REPO and
         env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and
         env.get("GITHUB_REF")==BRANCH and env.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+BRANCH and
         env.get("GITHUB_RUN_ATTEMPT")=="1", "wrong exact hosted workflow")
    event=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_text())
    need(event.get("repository",{}).get("id")==1460836179 and event.get("inputs")=={"profile":"refactor-baseline"},
         "wrong exact manual profile")
    head=rev(ROOT,"rev-parse","HEAD");tree=rev(ROOT,"rev-parse","HEAD^{tree}")
    need(head==env.get("GITHUB_SHA")==env.get("GITHUB_WORKFLOW_SHA") and
         rev(ROOT,"show","-s","--format=%P","HEAD")==CURRENT and
         rev(ROOT,"rev-parse",CURRENT+"^{tree}")==CURRENT_TREE and rev(ROOT,"rev-parse",FROZEN+"^{tree}")==FROZEN_TREE and
         not rev(ROOT,"status","--porcelain","--untracked-files=all"), "wrong exact source or dirty")
    changed=set(rev(ROOT,"diff","--name-only","--no-renames",CURRENT,head).splitlines())
    need(changed==PATCHED|{WORKFLOW,RUNNER,GUARD_TEST,MANIFEST}, "non-test or unrelated source difference")
    verify_controls(head)
    expected=verify_immutable_source(ROOT,head)
    for name,digest in {**expected["patchedFiles"],**expected["methodFiles"]}.items():
        raw=git(ROOT,"show",head+":"+name)
        need((ROOT/name).read_bytes()==raw and sha(raw)==digest, "wrong exact reviewed checkout bytes")
    return head,tree


def result_rows(path):
    report=json.loads(path.read_text())
    need(report.get("success") is True and report.get("numPassedTests")==6 and report.get("numFailedTests")==0,
         "new actual Vitest result not complete")
    chosen=[]
    for suite in report["testResults"]:
        name=suite["name"].split("/src/test/",1)
        need(len(name)==2,"unexpected test path")
        for row in suite["assertionResults"]:
            if row["status"]=="passed":
                chosen.append(("src/test/"+name[1],row["fullName"]))
            else:
                need(row["status"] in ("skipped","pending") and "GE-CONTRACT-" not in row["fullName"],"mandatory new assertion skipped")
    expected=[(r["path"],r["fullName"]) for r in PLAN["vitestExpected"]]
    need(len(chosen)==len(set(chosen))==6 and set(chosen)==set(expected),"new exact test roster mismatch")
    return chosen


def run(command,cwd,env,log,timeout):
    with log.open("xb") as handle:
        result=subprocess.run(command,cwd=cwd,env=env,stdout=handle,stderr=subprocess.STDOUT,
                              check=False,timeout=timeout)
    need(result.returncode==0,"actual test or locked dependency step failed: "+log.name)


def execute(mode):
    head,tree=gate()
    need(head==os.environ.get("EXPECTED_SHA") and tree==os.environ.get("EXPECTED_TREE"),"consumer source drift")
    temp=pathlib.Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    proof=temp/("contract-closure-proof-"+mode);proof.mkdir()
    target=ROOT if mode=="current" else temp/"ge-contract-frozen-source"
    expected_files=PATCHED|METHODS
    if mode=="frozen":
        git(ROOT,"worktree","add","--detach",str(target),FROZEN)
        for name in sorted(expected_files):
            dest=target/name;dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_bytes(git(ROOT,"show",head+":"+name))
        git(target,"add","--",*sorted(expected_files))
        need(rev(target,"rev-parse","HEAD")==FROZEN and
             set(rev(target,"diff","--cached","--name-only").splitlines())==expected_files and
             not rev(target,"diff","--name-only") and not rev(target,"ls-files","--others","--exclude-standard"),
             "frozen source differs beyond exact tests/methods")
    source=FROZEN if mode=="frozen" else CURRENT
    stage_paths={name:sha((target/name).read_bytes()) for name in expected_files}
    need(stage_paths=={**PLAN["patchedFiles"],**PLAN["methodFiles"]},"wrong target test bytes")
    private=temp/("contract-closure-private-"+mode);private.mkdir()
    env={k:v for k,v in os.environ.items() if k not in {
       "GH_TOKEN","GITHUB_TOKEN","GITLAB_TOKEN","GLAB_TOKEN","OPENAI_API_KEY","ANTHROPIC_API_KEY",
       "CODEX_API_KEY","OPENAI_BASE_URL","SSH_AUTH_SOCK","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD"}}
    for k,sub in (("HOME","home"),("XDG_CONFIG_HOME","config"),("XDG_DATA_HOME","data"),("XDG_CACHE_HOME","cache"),("TMPDIR","tmp")):
        path=private/sub;path.mkdir();env[k]=str(path)
    env.update(GIT_CONFIG_NOSYSTEM="1",GIT_CONFIG_GLOBAL=str(private/"gitconfig"),
               GIT_ALLOW_PROTOCOL="file",GIT_TERMINAL_PROMPT="0",NO_COLOR="1",FORCE_COLOR="0")
    pathlib.Path(env["GIT_CONFIG_GLOBAL"]).touch()
    # One locked dependency install on each source lane; no app or Worker build.
    run(["pnpm","install","--frozen-lockfile"],target,env,proof/"dependencies.log",900)
    tests=sorted({r["path"] for r in PLAN["vitestExpected"]})
    report=proof/"vitest-new-contract.json"
    run(["pnpm","exec","vitest","run",*tests,"-t","GE-CONTRACT-","--maxWorkers=2",
         "--reporter=default","--reporter=json","--outputFile="+str(report)],target,env,proof/"vitest.log",600)
    selected=result_rows(report)
    run(["python3","-B","scripts/e2e-contract-shell-policy.test.py"],target,env,proof/"shell-policy.log",60)
    shell=(proof/"shell-policy.log").read_text()
    need("Ran 2 tests" in shell and shell.count(" ... ok")==2 and shell.rstrip().endswith("OK"),"shell policy result missing")
    run(["python3","-B","scripts/e2e-contract-updater-policy.test.py"],target,env,proof/"updater-policy.log",60)
    updater=(proof/"updater-policy.log").read_text()
    need("Ran 1 test" in updater and updater.count(" ... ok")==1 and updater.rstrip().endswith("OK"),"updater policy result missing")
    run(["node","--test","--test-reporter=tap","scripts/e2e-performance-metrics.test.mjs","scripts/e2e-compare-renderer-performance.test.mjs"],
        target,env,proof/"performance-method.log",60)
    method=(proof/"performance-method.log").read_text()
    for entry in ("# tests 3","# pass 3","# fail 0","# skipped 0"):
        need(re.search(r"(?m)^"+re.escape(entry)+r"$",method), "missing actual method result")
    need(stage_paths=={name:sha((target/name).read_bytes()) for name in expected_files},"test bytes changed")
    gate()
    if mode=="frozen":
        need(rev(target,"rev-parse","HEAD")==FROZEN and not rev(target,"diff","--name-only") and
             not rev(target,"ls-files","--others","--exclude-standard") and
             set(rev(target,"diff","--cached","--name-only").splitlines())==expected_files, "frozen source altered")
    receipt={"source":source,"candidate":head,"candidateTree":tree,"mode":mode,"testFiles":stage_paths,
             "actualVitest":selected,"shellPolicyPassed":2,"updaterPolicyPassed":1,"methodPassed":3,
             "reviewedTestTree":EXPECTED_TEST_TREE,"manifestSha256":MANIFEST_SHA,"priorResultsRerun":False,"caseAdmitted":False,"appBuild":False,"nativeCredit":False}
    (proof/"result.json").write_text(json.dumps(receipt,sort_keys=True,indent=2)+"\n")


if __name__=="__main__":
    need(sys.argv[1:] in (["scope"],["frozen"],["current"]),"wrong exact phase")
    if sys.argv[1]=="scope":
        head,tree=gate()
        with pathlib.Path(os.environ["GITHUB_OUTPUT"]).open("a") as out:
            out.write("source_sha="+head+"\nsource_tree="+tree+"\n")
        print(json.dumps({"source":head,"tree":tree,"caseAdmitted":False},sort_keys=True))
    else:
        execute(sys.argv[1])
