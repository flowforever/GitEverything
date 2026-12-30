"""Exact current no-build Mac global Worktrees JXA source admission."""
import hashlib,json,os,re,subprocess
from pathlib import Path

ORIGIN="7ff462cc701fc47e4cdfb67f7ec6decb508f8165"
PARENT="f961cca56d96ca1e1ed703a248998c5a0661a355"
PARENT_TREE="bc50aa8bd3260d560ee0138eb259427f49ee0654"
FIXTURE_TEST="scripts/e2e-native-frozen-desktop.test.py"
BRANCH="refs/heads/test/e2e-native-functional-frozen"
REPO="flowforever/GitEverything"
WORKFLOW=".github/workflows/e2e-regression.yml"
SELF="scripts/e2e-native-macos-jxa-sort-scope.py"
NORMAL_WORKFLOW="c3b66903e1a8119794a047c273b4f66782758544a5afed6108aa4d77cd78225b"
PINS={
  "scripts/e2e-native-macos-jxa-sort.mjs": "926bedd10ba03891b8e3fa117e6791e4908ec6e47c3f8c65e9273b7dceeb346e",
  "scripts/e2e-native-macos-jxa-sort.test.mjs": "83cf9496bc57b352f22c77a77eab1ae9e33b92707d0ea0329827779c1e02d500",
  "test/e2e/native/macos-jxa-sort.js": "d6498da10576823bd12d3691e4086f75d57558d3183a7db316cb98a0b37c6941",
  "scripts/e2e-native-desktop-global-worktrees.mjs": "88dd84616854ea54d5b80f384fbc455942d525d194941e60cddeccda98730052",
  "scripts/e2e-native-frozen-desktop.test.py": "55d35e8c33bd06eb2fa2a7006a2e7f710c5f43421460b2281d465b2ed14ad9bb"
}
UNCHANGED={
    "test/e2e/native/frozen-desktop-build-pins.json":"93a0a58a0ff26866bed8485e58a69802e5a327e2",
    "scripts/e2e-source-identity.mjs":"3efa185ff9904adfc9c22cb534fa4d45a5b26db8",
    "scripts/e2e-native-macos-sort-keyboard.mjs":"fc9e3220dd9ba9a25805760ae962954e38353c09",
    "scripts/e2e-native-desktop-fixed-input.mjs":"da0784bb6bd866c25c8c32016c8bd8ec7960a119",
    "scripts/e2e-native-frozen-desktop.py":"ec2f84f98938fe0869e927103fd4c3b10dc3df66",
    "scripts/e2e-native-macos-frozen.sh":"e9a7c4abd1fb31da4828616200c64ae95fae8526",
    "scripts/e2e-native-desktop-git.mjs":"524e35605cd4567a194d39a1f1ffaea6c831b373",
    "scripts/e2e-native-macos.mjs":"6749e98f9f0d5465f04ad51e726c3e877379e565",
}
def need(ok,label):
    if not ok: raise ValueError(label)
def git(*args):
    return subprocess.check_output(["git",*args],text=False)
def sha(data): return hashlib.sha256(data).hexdigest()
def raw(p):
    file=Path(p)
    need(file.is_file() and not file.is_symlink() and file.resolve()==Path.cwd()/p,"noncanonical source file")
    return file.read_bytes()
def main():
    e=os.environ
    required={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"macOS",
        "GITHUB_REPOSITORY":REPO,"GITHUB_REPOSITORY_ID":"1460836179",
        "GITHUB_REF":BRANCH,"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1",
        "GITHUB_WORKFLOW_REF":REPO+"/"+WORKFLOW+"@"+BRANCH,
        "GE_FROZEN_DESKTOP_SCENARIO":"desktop-global-worktrees",
        "GE_NATIVE_DESKTOP_GIT_SCENARIO":"desktop-global-worktrees","GE_NATIVE_MAC_SORT_JXA":"1",
        "GE_NATIVE_MAC_SORT_KEYBOARD_ONLY":"1"}
    need(all(e.get(k)==v for k,v in required.items()),"wrong exact hosted workflow")
    need(e.get("GE_NATIVE_MAC_SORT_PASSIVE_ONLY")!="1" and not e.get("GE_APP_PROFILE_MODE"),"alternate mode refused")
    event=json.loads(Path(e["GITHUB_EVENT_PATH"]).read_bytes())
    need(event.get("repository",{}).get("id")==1460836179 and
        event["repository"].get("full_name")==REPO and
        event.get("ref") in (BRANCH,BRANCH.removeprefix("refs/heads/")) and event.get("inputs")=={"profile":"daily"},"wrong actual dispatch")
    head=e.get("GITHUB_SHA","")
    need(re.fullmatch("[0-9a-f]{40}",head) and head==e.get("GITHUB_WORKFLOW_SHA") and
        git("rev-parse","HEAD").decode().strip()==head,"wrong held current commit")
    need(git("rev-list","--parents","-n","1",head).decode().split()==[head,PARENT],"not exact direct child")
    need(git("diff","--name-only","HEAD")==b"" and git("diff","--cached","--name-only")==b"","dirty tracked source")
    need(git("rev-list","--parents","-n","1",PARENT).decode().split()==[PARENT,ORIGIN] and git("rev-parse",PARENT+"^{tree}").decode().strip()==PARENT_TREE,"wrong exact prior source")
    changed=git("diff","--name-only","--no-renames","-z",PARENT,head).decode().split("\x00")
    need(set(filter(None,changed))=={WORKFLOW,SELF,FIXTURE_TEST} and len(changed)==4,"unexpected exact direct paths")
    cumulative=git("diff","--name-only","--no-renames","-z",ORIGIN,head).decode().split("\x00")
    need(set(filter(None,cumulative))==set(PINS)|{WORKFLOW,SELF} and len(cumulative)==len(PINS)+3,"unexpected exact cumulative paths")
    for p,h in PINS.items():
        data=raw(p)
        need(sha(data)==h and git("show",head+":"+p)==data,"wrong exact source bytes")
    for p,oid in UNCHANGED.items():
        need(git("rev-parse",head+":"+p).decode().strip()==oid,"unchanged driver differed")
    for p in set(PINS)|{WORKFLOW,SELF}:
        row=git("ls-tree",head,"--",p).decode()
        need(row.startswith("100644 blob ") and row.endswith("\t"+p+"\n"),"unexpected source mode")
    own=raw(SELF)
    w=raw(WORKFLOW)
    pin=sha(own).encode()
    need(w.count(pin)==1 and sha(w.replace(pin,b"0"*64))==NORMAL_WORKFLOW,"wrong reciprocal workflow")
    need(git("show",head+":"+WORKFLOW)==w and git("show",head+":"+SELF)==own,"wrong tracked controls")
    print("Exact Mac JXA source gate PASS; prior frozen driver unchanged; no App build or native proof")
if __name__=="__main__": main()
