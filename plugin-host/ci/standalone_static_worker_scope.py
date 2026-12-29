#!/usr/bin/env python3
"""Exact private activation guard for unsigned static Worker recipe only."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
FROZEN = "91a91212eda85298bbeefa65e2b8047c587264b1"
FROZEN_TREE = "a75d74bd3d71157ea4ce982f3e12ddc671759b51"
REVIEWED = "351beae91a1f3374ade10f3986c229d64a3930f7"
REVIEWED_TREE = "8d5d4be093a5f068c85d80978085c324bece8118"
PREVIOUS = "8b738861a01793686d2c11ecf26be64c42491f9b"
PREVIOUS_TREE = "dc6d1dbbbf95d821c1e45ccdb0944a2165693f49"
APT_PREVIOUS = "f150160e2ea093bd41184d25d30dc6dc669863f3"
APT_PREVIOUS_TREE = "bf914c056b249b655a044ece48d92186dfc57e44"
PLAN_PREVIOUS = "fa396c20a5ce35b68d5f830a5049771bd9c3ae1b"
PLAN_PREVIOUS_TREE = "2b8c5af2a98d502d248f3b19785e18e42f878218"
COHORT_PREVIOUS = "bc53fdcef8faf58228a707335fc63e82226fea37"
COHORT_PREVIOUS_TREE = "a4906e520bc6485c4415abe2f97ff7f2e8f1b159"
METADATA_PREVIOUS = "a78aa949d6f7d6d04c71fce59a622392b413ddff"
METADATA_PREVIOUS_TREE = "000dcfb23b85917c165f3efc2912eab34facb738"
SNAPSHOT_PREVIOUS = "bab6937f867a3ee0f2f2f1f47cd54a63bd1ead6d"
SNAPSHOT_PREVIOUS_TREE = "d7a71a137b8769ce365e074c3dc0a9bdde0f0aec"
BRANCH = "refs/heads/test/plugin-worker-static-closure"
PROFILE = "unsigned-static-worker"
WORKFLOW = ".github/workflows/e2e-regression.yml"
DISPATCH_PROFILE = "refactor-baseline"
PROPOSAL = "plugin-host/ci/standalone-static-worker.yml"
GUARD = "plugin-host/ci/standalone_static_worker_scope.py"
OLD = {
    "plugin-host/ci/standalone-static-elf-shim.rs": "100644 blob 15f7ba75360edbeddca9f8e0c47759bf2b3787b7",
    "plugin-host/ci/standalone-static-worker.md": "100644 blob 61513d561a699fd69fcbdeb8431a0b11eed92756",
    "plugin-host/ci/standalone-static-worker.yml": "100644 blob d842e738febb550ce27c9db82df060f90cf19ac1",
    "plugin-host/ci/standalone_static_worker.py": "100644 blob 19ce7bd3172d89f2701a5affe93017090839674c",
    "plugin-host/ci/standalone_static_worker.test.py": "100644 blob 8bbeb9666dd42200e455fd21c1710a0d7a866e2b",
}
# New exact payload pins generated only once from this reviewed activation.
NEW = {
    "plugin-host/ci/standalone-static-elf-shim.rs": "100644 blob 15f7ba75360edbeddca9f8e0c47759bf2b3787b7",
    "plugin-host/ci/standalone-static-worker.md": "100644 blob 61513d561a699fd69fcbdeb8431a0b11eed92756",
    "plugin-host/ci/standalone-static-worker.yml": "100644 blob d842e738febb550ce27c9db82df060f90cf19ac1",
    "plugin-host/ci/standalone_static_worker.py": "100644 blob 286bfeaea105e477b26514d7747a84fbee11dc03",
    "plugin-host/ci/standalone_static_worker.test.py": "100644 blob d8c96b3497f9c15bedfbb556c06938e03d37e7f5",
    ".github/workflows/e2e-regression.yml": "100644 blob f8759ba8387194dc334c2128c5450f691fbb13d5"
}
CHANGED = {WORKFLOW, GUARD,
           "plugin-host/ci/standalone_static_worker.py", "plugin-host/ci/standalone_static_worker.test.py"}
CORRECTION = {'plugin-host/ci/standalone_static_worker.py': '100644 blob 2f1efb23f22700ed934f9b73f8ddd43191735192', 'plugin-host/ci/standalone_static_worker.test.py': '100644 blob a6011bb63e930307828836428f5ff81f48d6ca53', '.github/workflows/e2e-regression.yml': '100644 blob 18b58aebc8ce7754fe8ab90b55dbc0f557a81f00'}
CORRECTION_PATHS = set(CORRECTION)|{GUARD}
APT_CORRECTION = {'plugin-host/ci/standalone_static_worker.py': '100644 blob 354cbf08b4de124daddeadc4ac23fa11f1a6136c', 'plugin-host/ci/standalone_static_worker.test.py': '100644 blob 57b5c19076307fb22232a3d1f64fae6afb8e784a', '.github/workflows/e2e-regression.yml': '100644 blob 3a670fc0ef48fa15f665dab48ffe572572ab1496'}
APT_CORRECTION_PATHS = set(APT_CORRECTION)|{GUARD}
PLAN_CORRECTION = {'plugin-host/ci/standalone_static_worker.py': '100644 blob f2ff20e85f8a8390fce328b49180992567d4ef1f', 'plugin-host/ci/standalone_static_worker.test.py': '100644 blob 47b19cc934b75c1df6ef4291f69c81ccd2542416', '.github/workflows/e2e-regression.yml': '100644 blob ac1f8fd2b22212abd4f01acea635bc87e1cc9d29'}
PLAN_CORRECTION_PATHS = set(PLAN_CORRECTION)|{GUARD}
COHORT_CORRECTION = {'plugin-host/ci/standalone_static_worker.py': '100644 blob d77851377d0429b8d7bf9fb912b0d91431ba993d', 'plugin-host/ci/standalone_static_worker.test.py': '100644 blob e82ad3f5131e4c7b2b136f21e004b74ca3500867', '.github/workflows/e2e-regression.yml': '100644 blob 77224c24a22a94a49567e0caf49ca496f24de390'}
COHORT_CORRECTION_PATHS = set(COHORT_CORRECTION)|{GUARD}
METADATA_CORRECTION = {'plugin-host/ci/standalone_static_worker.py': '100644 blob 3cd758e49b5c7dcd338eeaea26af3b58c3a3803e', 'plugin-host/ci/standalone_static_worker.test.py': '100644 blob d66b779249dc7d09e533af7db6a031cd00931112', '.github/workflows/e2e-regression.yml': '100644 blob 5b34210b9615c477d709f41d2858af2cdaada654'}
METADATA_CORRECTION_PATHS = set(METADATA_CORRECTION)|{GUARD}
SNAPSHOT_CORRECTION = {'plugin-host/ci/standalone_static_worker.py': '100644 blob 68edc4f8e99410d5c9710f2f1c1eccb65437f63b', 'plugin-host/ci/standalone_static_worker.test.py': '100644 blob e7fc08c3dff0e95cceb940dd139b88e3fa90793b', '.github/workflows/e2e-regression.yml': '100644 blob bd4639137d012ca47c2e58c38cb2453dd0b6a74c'}
SNAPSHOT_CORRECTION_PATHS = set(SNAPSHOT_CORRECTION)|{GUARD}
GIT_ENV = {"PATH": "/usr/bin:/bin", "LC_ALL": "C", "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null"}

def require(condition, reason):
    if not condition:
        raise ValueError(reason)

def git(*args):
    return subprocess.check_output(["/usr/bin/git", *args], cwd=ROOT, env=GIT_ENV, timeout=60, stderr=subprocess.STDOUT).decode().strip()

def entries(ref, paths):
    return {p: git("ls-tree", ref, "--", p).split("\t")[0] for p in paths}

def changed(a,b):
    return set(git("diff", "--no-renames", "--name-only", a,b).splitlines())

def expected_workflow(old,proposal,depth=9):
    """Precisely keep all jobs except branch exclusion on nine ordinary lanes."""
    original="    if: github.ref != 'refs/heads/test/plugin-platform-v1.1-compile'"
    old_baseline="    if: always() && github.event_name != 'pull_request' && github.ref != 'refs/heads/test/plugin-platform-v1.1-compile'"
    exclusion=" && github.ref != '"+BRANCH+"' && github.head_ref != '"+BRANCH.removeprefix("refs/heads/")+"'"
    require(old.count(original+"\n")==8 and old.count(old_baseline+"\n")==1,"unexpected existing workflow route roster")
    require("  linux-static-worker:" not in old,"unexpected prior worker job")
    expected=old.replace(original+"\n",original+exclusion+"\n").replace(old_baseline+"\n",old_baseline+exclusion+"\n")
    job=proposal.split("\njobs:\n",1)[1].rstrip()
    require(job.startswith("  linux-static-worker:\n") and job.count("    runs-on:")==1,"unexpected reviewed proposal lanes")
    old_if=" && github.event_name == 'workflow_dispatch'"
    require(job.count(old_if)==1,"unexpected proposal branch condition")
    job=job.replace(old_if,old_if+" && inputs.profile == '"+DISPATCH_PROFILE+"'")
    job=job.replace("    timeout-minutes: 180\n","    timeout-minutes: 180\n    env:\n      GE_STATIC_WORKER_PROFILE: unsigned-static-worker\n")
    require(depth in (3,4,5,6,7,8,9),"wrong exact ancestry depth")
    job=job.replace("          fetch-depth: 2\n",f"          fetch-depth: {depth}\n")
    job=job.replace("        run: python -B plugin-host/ci/standalone_static_worker.test.py","        run: |\n          python -B plugin-host/ci/standalone_static_worker_scope.py --hosted\n          python -B plugin-host/ci/standalone_static_worker.test.py")
    return expected.rstrip()+"\n\n"+job+"\n"

def validate(o):
    require(re.fullmatch("[a-f0-9]{40}",o["head"]) and re.fullmatch("[a-f0-9]{40}",o["tree"]), "malformed source identity")
    require(re.fullmatch("[a-f0-9]{40}",o["parent"]) and o["parent"] not in (FROZEN,o["head"]) and o["parentTree"]==REVIEWED_TREE, "wrong reviewed recipe parent/tree")
    require(o["reviewedParent"]==FROZEN and o["frozenTree"]==FROZEN_TREE, "wrong frozen source")
    require(o["reviewedPaths"]==set(OLD) and o["reviewedEntries"]==OLD, "wrong independent reviewed recipe")
    require(o["delta"]==CHANGED and o["totalDelta"]==set(OLD)|CHANGED, "foreign activation path")
    require(o["currentEntries"]==NEW and re.fullmatch("100644 blob [a-f0-9]{40}",o["guard"]), "wrong activation pins")
    require(not o["dirty"] and o["workflowExact"], "dirty source or mismatched workflow")
    return {"sourceSha":o["head"],"sourceTree":o["tree"],"reviewedRecipeSha":o["parent"],"independentlyReviewedRecipeSha":REVIEWED,"reviewedRecipeTree":REVIEWED_TREE,
            "frozenSourceSha":FROZEN,"frozenSourceTree":FROZEN_TREE,"scope":PROFILE,"dedicatedWorkflow":WORKFLOW,
            "appBuild":False,"workerFreshBuilds":2,"workerLaunch":False,"deploymentReceipt":False,
            "signature":False,"provider":False,"installed":False,"productionAuthority":False,"formalE2EAdmission":False}

def validate_correction(o):
    require(o["parent"]==PREVIOUS and o["parentTree"]==PREVIOUS_TREE,"wrong direct reviewed correction parent")
    require(o["delta"]==CORRECTION_PATHS and o["totalDelta"]==set(OLD)|CHANGED,"foreign correction paths")
    require(o["currentEntries"]==CORRECTION and re.fullmatch("100644 blob [a-f0-9]{40}",o["guard"]),"wrong correction payload pins")
    require(not o["dirty"] and o["workflowExact"],"dirty or mismatched corrected workflow")
    require(re.fullmatch("[a-f0-9]{40}",o["head"]) and re.fullmatch("[a-f0-9]{40}",o["tree"]),"wrong corrected source identity")
    return o

def validate_apt_correction(o):
    require(o["parent"]==APT_PREVIOUS and o["parentTree"]==APT_PREVIOUS_TREE,"wrong direct exact APT correction parent")
    require(o["delta"]==APT_CORRECTION_PATHS and o["totalDelta"]==set(OLD)|CHANGED,"foreign APT correction paths")
    require(o["currentEntries"]==APT_CORRECTION and re.fullmatch("100644 blob [a-f0-9]{40}",o["guard"]),"wrong APT correction pins")
    require(not o["dirty"] and o["workflowExact"],"dirty or mismatched APT correction workflow")
    require(re.fullmatch("[a-f0-9]{40}",o["head"]) and re.fullmatch("[a-f0-9]{40}",o["tree"]),"wrong APT source identity")
    return o

def validate_plan_correction(o):
    require(o["parent"]==PLAN_PREVIOUS and o["parentTree"]==PLAN_PREVIOUS_TREE,"wrong exact APT simulation parent")
    require(o["delta"]==PLAN_CORRECTION_PATHS and o["totalDelta"]==set(OLD)|CHANGED,"foreign simulation correction paths")
    require(o["currentEntries"]==PLAN_CORRECTION and re.fullmatch("100644 blob [a-f0-9]{40}",o["guard"]),"wrong APT simulation correction pins")
    require(not o["dirty"] and o["workflowExact"],"dirty or mismatched simulation workflow")
    require(re.fullmatch("[a-f0-9]{40}",o["head"]) and re.fullmatch("[a-f0-9]{40}",o["tree"]),"wrong simulation source identity")
    return o

def validate_cohort_correction(o):
    require(o["parent"]==COHORT_PREVIOUS and o["parentTree"]==COHORT_PREVIOUS_TREE,"wrong exact actual compiler cohort parent")
    require(o["delta"]==COHORT_CORRECTION_PATHS and o["totalDelta"]==set(OLD)|CHANGED,"foreign cohort correction paths")
    require(o["currentEntries"]==COHORT_CORRECTION and re.fullmatch("100644 blob [a-f0-9]{40}",o["guard"]),"wrong exact cohort correction pins")
    require(not o["dirty"] and o["workflowExact"],"dirty or mismatched cohort workflow")
    require(re.fullmatch("[a-f0-9]{40}",o["head"]) and re.fullmatch("[a-f0-9]{40}",o["tree"]),"wrong cohort source identity")
    return o

def validate_metadata_correction(o):
    require(o["parent"]==METADATA_PREVIOUS and o["parentTree"]==METADATA_PREVIOUS_TREE,"wrong exact Deb822 correction parent")
    require(o["delta"]==METADATA_CORRECTION_PATHS and o["totalDelta"]==set(OLD)|CHANGED,"foreign metadata correction paths")
    require(o["currentEntries"]==METADATA_CORRECTION and re.fullmatch("100644 blob [a-f0-9]{40}",o["guard"]),"wrong exact metadata correction pins")
    require(not o["dirty"] and o["workflowExact"],"dirty or mismatched metadata workflow")
    require(re.fullmatch("[a-f0-9]{40}",o["head"]) and re.fullmatch("[a-f0-9]{40}",o["tree"]),"wrong metadata source identity")
    return o

def validate_snapshot_correction(o):
    require(o["parent"]==SNAPSHOT_PREVIOUS and o["parentTree"]==SNAPSHOT_PREVIOUS_TREE,"wrong exact Cargo snapshot correction parent")
    require(o["delta"]==SNAPSHOT_CORRECTION_PATHS and o["totalDelta"]==set(OLD)|CHANGED,"foreign snapshot correction paths")
    require(o["currentEntries"]==SNAPSHOT_CORRECTION and re.fullmatch("100644 blob [a-f0-9]{40}",o["guard"]),"wrong exact snapshot correction pins")
    require(not o["dirty"] and o["workflowExact"],"dirty or mismatched snapshot workflow")
    require(re.fullmatch("[a-f0-9]{40}",o["head"]) and re.fullmatch("[a-f0-9]{40}",o["tree"]),"wrong snapshot source identity")
    return o

def guard_activation():
    git("diff", "--check", FROZEN, "HEAD")
    snapshot_previous=git("show","-s","--format=%P","HEAD")
    require(snapshot_previous==SNAPSHOT_PREVIOUS,"not sole exact Cargo snapshot correction parent")
    metadata_previous=git("show","-s","--format=%P",snapshot_previous)
    require(metadata_previous==METADATA_PREVIOUS,"not sole exact Deb822 correction parent")
    cohort_previous=git("show","-s","--format=%P",metadata_previous)
    require(cohort_previous==COHORT_PREVIOUS,"not sole exact cohort correction parent")
    plan_previous=git("show","-s","--format=%P",cohort_previous)
    require(plan_previous==PLAN_PREVIOUS,"not sole exact plan correction parent")
    apt_previous=git("show","-s","--format=%P",plan_previous)
    require(apt_previous==APT_PREVIOUS,"not sole exact APT correction parent")
    previous=git("show","-s","--format=%P",apt_previous)
    require(previous==PREVIOUS,"not the sole exact active recipe parent")
    actual_reviewed=git("show","-s","--format=%P",previous)
    require(re.fullmatch("[a-f0-9]{40}",actual_reviewed),"not a sole direct recipe parent")
    proposal=git("show",previous+":"+PROPOSAL)+"\n"
    old_workflow=git("show",FROZEN+":"+WORKFLOW)+"\n"
    prior=validate({"head":previous,"tree":git("rev-parse",previous+"^{tree}"),
                     "parent":actual_reviewed,"parentTree":git("rev-parse",actual_reviewed+"^{tree}"),
                     "reviewedParent":git("show","-s","--format=%P",actual_reviewed),"frozenTree":git("rev-parse",FROZEN+"^{tree}"),
                     "reviewedPaths":changed(FROZEN,actual_reviewed),"reviewedEntries":entries(actual_reviewed,OLD),
                     "delta":changed(actual_reviewed,previous),"totalDelta":changed(FROZEN,previous),"currentEntries":entries(previous,NEW),
                     "guard":entries(previous,[GUARD])[GUARD],"dirty":"",
                     "workflowExact":git("show",previous+":"+WORKFLOW)+"\n"==expected_workflow(old_workflow,proposal,depth=3)})
    corrected=validate_correction({"head":apt_previous,"tree":git("rev-parse",apt_previous+"^{tree}"),
                     "parent":previous,"parentTree":git("rev-parse",previous+"^{tree}"),
                     "delta":changed(previous,apt_previous),"totalDelta":changed(FROZEN,apt_previous),
                     "currentEntries":entries(apt_previous,CORRECTION),"guard":entries(apt_previous,[GUARD])[GUARD],
                     "dirty":"","workflowExact":git("show",apt_previous+":"+WORKFLOW)+"\n"==expected_workflow(old_workflow,proposal,depth=4)})
    apt_fixed=validate_apt_correction({"head":plan_previous,"tree":git("rev-parse",plan_previous+"^{tree}"),
                     "parent":apt_previous,"parentTree":git("rev-parse",apt_previous+"^{tree}"),
                     "delta":changed(apt_previous,plan_previous),"totalDelta":changed(FROZEN,plan_previous),
                     "currentEntries":entries(plan_previous,APT_CORRECTION),"guard":entries(plan_previous,[GUARD])[GUARD],
                     "dirty":"","workflowExact":git("show",plan_previous+":"+WORKFLOW)+"\n"==expected_workflow(old_workflow,proposal,depth=5)})
    plan_fixed=validate_plan_correction({"head":cohort_previous,"tree":git("rev-parse",cohort_previous+"^{tree}"),
                     "parent":plan_previous,"parentTree":git("rev-parse",plan_previous+"^{tree}"),
                     "delta":changed(plan_previous,cohort_previous),"totalDelta":changed(FROZEN,cohort_previous),
                     "currentEntries":entries(cohort_previous,PLAN_CORRECTION),"guard":entries(cohort_previous,[GUARD])[GUARD],
                     "dirty":"","workflowExact":git("show",cohort_previous+":"+WORKFLOW)+"\n"==expected_workflow(old_workflow,proposal,depth=6)})
    cohort_fixed=validate_cohort_correction({"head":metadata_previous,"tree":git("rev-parse",metadata_previous+"^{tree}"),
                     "parent":cohort_previous,"parentTree":git("rev-parse",cohort_previous+"^{tree}"),
                     "delta":changed(cohort_previous,metadata_previous),"totalDelta":changed(FROZEN,metadata_previous),
                     "currentEntries":entries(metadata_previous,COHORT_CORRECTION),"guard":entries(metadata_previous,[GUARD])[GUARD],
                     "dirty":"","workflowExact":git("show",metadata_previous+":"+WORKFLOW)+"\n"==expected_workflow(old_workflow,proposal,depth=7)})
    metadata_fixed=validate_metadata_correction({"head":snapshot_previous,"tree":git("rev-parse",snapshot_previous+"^{tree}"),
                     "parent":metadata_previous,"parentTree":git("rev-parse",metadata_previous+"^{tree}"),
                     "delta":changed(metadata_previous,snapshot_previous),"totalDelta":changed(FROZEN,snapshot_previous),
                     "currentEntries":entries(snapshot_previous,METADATA_CORRECTION),"guard":entries(snapshot_previous,[GUARD])[GUARD],
                     "dirty":"",
                     "workflowExact":git("show",snapshot_previous+":"+WORKFLOW)+"\n"==expected_workflow(old_workflow,proposal,depth=8)})
    snapshot_fixed=validate_snapshot_correction({"head":git("rev-parse","HEAD"),"tree":git("rev-parse","HEAD^{tree}"),
                     "parent":snapshot_previous,"parentTree":git("rev-parse",snapshot_previous+"^{tree}"),
                     "delta":changed(snapshot_previous,"HEAD"),"totalDelta":changed(FROZEN,"HEAD"),
                     "currentEntries":entries("HEAD",SNAPSHOT_CORRECTION),"guard":entries("HEAD",[GUARD])[GUARD],
                     "dirty":git("status","--porcelain","--untracked-files=all"),
                     "workflowExact":(ROOT/WORKFLOW).read_bytes()==expected_workflow(old_workflow,proposal).encode()})
    return {**prior,"sourceSha":snapshot_fixed["head"],"sourceTree":snapshot_fixed["tree"],
            "correctionParentSha":previous,"correctionParentTree":PREVIOUS_TREE,
            "aptCorrectionParentSha":apt_previous,"aptCorrectionParentTree":APT_PREVIOUS_TREE,
            "planCorrectionParentSha":plan_previous,"planCorrectionParentTree":PLAN_PREVIOUS_TREE,
            "cohortCorrectionParentSha":cohort_previous,"cohortCorrectionParentTree":COHORT_PREVIOUS_TREE,
            "metadataCorrectionParentSha":metadata_previous,"metadataCorrectionParentTree":METADATA_PREVIOUS_TREE,
            "snapshotCorrectionParentSha":snapshot_previous,"snapshotCorrectionParentTree":SNAPSHOT_PREVIOUS_TREE}

def validate_hosted_environment(env,sha,event):
    expected={"GITHUB_REPOSITORY":"flowforever/GitEverything","GITHUB_REPOSITORY_ID":"1460836179",
              "GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","RUNNER_ARCH":"X64",
              "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":BRANCH,
              "GE_STATIC_WORKER_PROFILE":PROFILE,"GITHUB_WORKFLOW_REF":"flowforever/GitEverything/"+WORKFLOW+"@"+BRANCH,
              "GITHUB_SHA":sha,"GITHUB_WORKFLOW_SHA":sha}
    for key,value in expected.items():
        require(env.get(key)==value,"wrong hosted dispatch "+key)
    require(env.get("GITHUB_RUN_ID","").isdigit() and env.get("GITHUB_RUN_ATTEMPT","").isdigit(),"missing run identity")
    require(event.get("repository",{}).get("id")==1460836179 and event.get("repository",{}).get("full_name")=="flowforever/GitEverything",
            "wrong event repository")
    require(event.get("ref") in (BRANCH,BRANCH.removeprefix("refs/heads/")) and event.get("inputs")=={"profile":DISPATCH_PROFILE},"wrong event branch or profile")

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--hosted",action="store_true")
    args=p.parse_args()
    evidence=guard_activation()
    if args.hosted:
        validate_hosted_environment(os.environ,evidence["sourceSha"],json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text()))
    else:
        evidence["offlineSourceGuardOnly"]=True
    print(json.dumps(evidence,sort_keys=True))
