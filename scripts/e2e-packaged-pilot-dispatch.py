"""Strict non-admission dispatcher identity; independent of PR evidence policy.
Never imported by the ordinary canonical admission auditor.
"""
import re

BRANCH="test/e2e-signed-macos-locator-qualification"
HISTORICAL_BRANCH="test/e2e-signed-package-pilot"
HISTORICAL_REF="refs/heads/"+HISTORICAL_BRANCH
REF="refs/heads/"+BRANCH
REPO="flowforever/GitEverything"
REPO_ID=1460836179
WORKFLOW=".github/workflows/e2e-regression.yml"
SCOPE="dedicated-signed-package-nonadmission"
# Immutable old-branch producer: never reinterpret it as this dedicated lane.
PRIOR_CONTEXT={"run":52100149088,"attempt":1,"head":"65e824068998a0c4ade0506ddbd786241e090520","source":"65e824068998a0c4ade0506ddbd786241e090520","dispatchScope":SCOPE,"profile":"daily","ref":HISTORICAL_REF}
PRIOR_TREE="26b35425cf22c51585f0449e1569716400f05898"


def require(ok, message):
    if not ok: raise ValueError(message)


def exact_dispatch(event,env):
    require(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch","not controlled hosted manual dispatch")
    require(env.get("GITHUB_REF")==REF and env.get("GITHUB_REF_NAME")==BRANCH and env.get("GITHUB_REF_TYPE")=="branch","wrong exact pilot branch")
    require(env.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF,"wrong exact workflow ref")
    source=env.get("GITHUB_SHA","")
    require(re.fullmatch("[0-9a-f]{40}",source) and env.get("GITHUB_WORKFLOW_SHA")==source,"workflow checkout SHA mismatch")
    require(event.get("ref") in {REF,BRANCH} and event.get("repository",{}).get("id")==REPO_ID and event.get("repository",{}).get("full_name")==REPO,"wrong event repository/ref")
    require(event.get("inputs",{}).get("profile") =="daily" and set(event["inputs"])=={"profile"},"only daily signed-package nonadmission capability profile permitted")
    run=env.get("GITHUB_RUN_ID",""); attempt=env.get("GITHUB_RUN_ATTEMPT","")
    require(re.fullmatch("[1-9][0-9]*",run) and re.fullmatch("[1-9][0-9]*",attempt),"wrong run/attempt")
    return {"run":int(run),"attempt":int(attempt),"head":source,"source":source,"dispatchScope":SCOPE,"profile":event["inputs"]["profile"],"ref":REF}


def _validate_run(run,commit,ctx,tree,branch,ref):
    require(ctx["dispatchScope"]==SCOPE and ctx["ref"]==ref and ctx["profile"]=="daily","wrong dispatch scope")
    require(run["id"]==ctx["run"] and run["run_attempt"]==ctx["attempt"] and run["repository"]["id"]==REPO_ID and run["event"]=="workflow_dispatch" and run["head_branch"]==branch,"wrong actual dispatch run")
    require(run["path"].split("@")[0]==WORKFLOW and run["head_sha"]==ctx["source"]==ctx["head"],"wrong actual workflow/head")
    require(commit["sha"]==ctx["source"] and commit["tree"]["sha"]==tree,"wrong actual source/tree")
    # Non-admission explicitly remains true even after a successful job.


def validate_dispatch_run(run,commit,ctx,tree):
    require(ctx["run"]!=PRIOR_CONTEXT["run"],"immutable historical run cannot become current")
    _validate_run(run,commit,ctx,tree,BRANCH,REF)

def validate_prior_dispatch_run(run,commit,ctx,tree):
    require(ctx==PRIOR_CONTEXT and tree==PRIOR_TREE,"wrong immutable historical producer identity")
    _validate_run(run,commit,ctx,tree,HISTORICAL_BRANCH,HISTORICAL_REF)
