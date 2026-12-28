"""Exact no-product-build, Linux-only scope guard for signed restart pilot."""
import json,os,pathlib,subprocess
BASE="d9b952e8270c7127e8c041afe6182f97db378545"
TREE="d606f5d0fe5790021a6dc774e0a34939886505d0"
FILES={".github/workflows/e2e-regression.yml","scripts/e2e-packaged-linux-ui.sh","scripts/e2e-packaged-linux-open-restart.py","scripts/e2e-packaged-linux-open-restart.test.py","scripts/e2e-packaged-linux-open-restart-scope.py"}
def require(ok,msg):
    if not ok:raise ValueError(msg)
def validate_delta(paths):
    require(set(paths)==FILES and len(paths)==len(FILES),"unexpected signed test-only delta")
def verify(root,env):
    def git(*args):return subprocess.check_output(["git","-C",str(root),*args],text=True).strip()
    require(git("rev-parse","HEAD")==env["GITHUB_SHA"] and git("rev-parse",BASE+"^{tree}")==TREE and git("merge-base",BASE,"HEAD")==BASE and not git("status","--porcelain","--untracked-files=no"),"wrong exact signed test source")
    validate_delta(git("diff","--name-only","--no-renames",BASE,"HEAD").splitlines())
    return {"sourceSha":env["GITHUB_SHA"],"sourceTree":git("rev-parse","HEAD^{tree}"),"parent":BASE,"parentTree":TREE,"scenario":"linux/core-open-restart","productBuild":False,"caseAdmitted":False}
if __name__=="__main__":print(json.dumps(verify(pathlib.Path(__file__).resolve().parent.parent,os.environ),indent=2))
