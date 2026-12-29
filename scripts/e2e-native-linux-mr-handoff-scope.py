"""Exact two remaining Linux native session-handoff and security subchecks; no admission."""
import hashlib,json,os,pathlib,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
PARENT="8293521f41191dad54faecc152bf8aa1d4967093"
PARENT_TREE="61ed97825fc8ce1e0a90ad80a434b1101210e5f9"
CORRECTION_PARENT="8778996276e23b9e6d8832e568e9cb0d760d1116"
CORRECTION_TREE="a27537d54f76039a04c51d494154504714905be9"
CORRECTION_TEST="scripts/e2e-native-build-shadow.test.py"
FINAL_PARENT="2caed1c3de9aa5880db22620a6f49d71e25a4baa"
FINAL_TREE="06bce0f24610ec2bbf1f2586725336e8f9a0378e"
FINAL_CORRECTIONS={"scripts/e2e-native-forge-gui.mjs","scripts/e2e-native-forge-mr-detach.mjs","scripts/e2e-native-forge-mr-detach.test.mjs","scripts/e2e-native-forge-snapshot-security.mjs","scripts/e2e-native-forge-snapshot-security.test.mjs"}
SUCCESS_PARENT="00a3bd801ed58c95c38cb5b9dd83d64d073a4006"
SUCCESS_TREE="b1d145ce379e07be5705b83dee83af36857dfd08"
RECOVERY_PARENT="869272e1fee9947c1148ac41d59f1e16fb6782fd"
RECOVERY_TREE="06b18818fc2a0df7ffe79224bd7edd45a1709828"
REPO_PARENT="daa9a81ae704f0580e3c2aa00e1b02854b38ad75"
REPO_TREE="40219a3a884104c1cc84415fd47c71d4b2922151"
V8_PARENT="c8ea049f1736691312ec28b77ae577695fbf7c34"
V8_TREE="aaafc82d40c50d9c9e42be119795b5538ac456f7"
MASTER="a1a6927d75348ce0a128859a5e9cdd9c2df13cbc"
MASTER_TREE="9a670c2f1fd7ccd627e0ed9ae204574074628e45"
SELF="scripts/e2e-native-linux-mr-handoff-scope.py"
CLOSE_CONTENT_DELTA={'scripts/e2e-native-forge-preflight.mjs', 'scripts/e2e-native-app-global.mjs', 'scripts/e2e-native-forge-security-content.mjs', 'scripts/e2e-signed-forge-fixture.mjs', '.github/workflows/e2e-regression.yml', 'scripts/e2e-native-build-shadow.test.py', 'scripts/e2e-native-forge-snapshot-security.mjs', 'scripts/e2e-native-forge-mr-detach.mjs', 'scripts/e2e-native-forge-mr-journey.mjs', 'scripts/e2e-native-forge-security-content.test.mjs', 'scripts/e2e-native-forge-mr-detach.test.mjs', 'scripts/e2e-native-forge-gui.mjs'}
RECOVERY_DELTA={'scripts/e2e-native-forge-security-content.mjs', 'scripts/e2e-native-linux-frozen.sh', 'scripts/e2e-native-build-shadow.test.py', '.github/workflows/e2e-regression.yml', 'scripts/e2e-native-forge-mr-detach.mjs', 'scripts/e2e-native-network-namespace.py', 'scripts/e2e-native-network-namespace.test.py', 'scripts/e2e-native-forge-gui.mjs', 'scripts/e2e-native-forge-security-content.test.mjs', 'scripts/e2e-native-forge-gui-display.sh', 'scripts/e2e-native-forge-mr-detach.test.mjs'}
REPO_DELTA={'.github/workflows/e2e-regression.yml', 'scripts/e2e-native-app-global.test.mjs', 'scripts/e2e-native-linux.mjs', 'scripts/e2e-native-app-global.mjs', 'scripts/e2e-native-build-shadow.test.py'}
PINS={'scripts/e2e-native-build-shadow.test.py': '9adb66f4bb7d745fb975c11a3d2b2d6696893351ace0d7c1e70b6bd02b61e0f4', '.github/workflows/e2e-regression.yml': '60d41ccd9dbe41ccd46a9935334b41c262ef25fc75dff19c54508381a12e7eae', 'scripts/e2e-native-forge-gui.mjs': '5a71f664fabc28e2381abcd6d2dc634d36431ab77547432d570d0b9163b5c63f', 'scripts/e2e-native-forge-mr-detach.mjs': '81b7d6137c6aa8d03252be471c7f1dc4554a10d4396512a915d382e211528db8', 'scripts/e2e-native-forge-mr-detach.test.mjs': 'f95c2cbdfe2ffdf2634c89c68b2e804d1eb9a639c3b8a99bcf2379d1bc79b527', 'scripts/e2e-native-mr-chat-journey.mjs': '7852e988d2c55aa10ad3a17cbbf036083a1b54f7b09f49156d2bd2dd8e9c8fe0', 'scripts/e2e-native-mr-chat-journey.test.mjs': 'b952dcea7c2a434391c35fff07477b95e8cb934ba0b5bd42789844a7ef19a977', 'scripts/e2e-native-forge-snapshot-security.mjs': 'b168f37cf5a49a3744f63ea0790766055329bddda4819ad310e5bb77e7e86bc1', 'scripts/e2e-native-forge-snapshot-security.test.mjs': 'b21b8889d30280ae51ca5588ac48dc6409a357155a087beec84e29dcd5ccc305', 'scripts/e2e-native-network-namespace.py': '5b29b29296624d6ee8c9fc49b2c9412c7e1494872e0f0026e1d3f423237b4ba4', 'scripts/e2e-native-app-global.mjs': 'd13883fc85d2d707082f84bbccf0d691994d71c0a2351098fd5f5830e0646d9d', 'scripts/e2e-native-forge-security-content.mjs': 'bc8b218fe7206e8e94bfef6da528689131f1b6faae43e5f5686e3078e6ec61a6', 'scripts/e2e-native-forge-security-content.test.mjs': '149532f8730cef7248ea5456f25c479f088dd6de8e0b78f27cc0a8ee0b8d6ac1', 'scripts/e2e-native-forge-mr-journey.mjs': 'b92616d28a1923ecc55abce84cb1fee08c12d4aff38ed44591497ac08d4b1b81', 'scripts/e2e-native-forge-preflight.mjs': '9f5e81027bbf23c867bf670fcb7d22d5a23865b3aa2dda1a53a4a51b215f39e2', 'scripts/e2e-signed-forge-fixture.mjs': 'c8170c3c8c8ff64168b401ed5f0a6571852fd75945b011e37b8fb52b2e815cac', 'scripts/e2e-native-forge-gui-display.sh': 'feab6cdd295660487c0a0077a4cba79bfd66021d94e6168f30c6aa39be7a3a2f', 'scripts/e2e-native-linux-frozen.sh': '8443a5e0fa4e846d121f4d3b39e9255f102a2b68fddfb11f9877d7795d8b1482', 'scripts/e2e-native-network-namespace.test.py': 'ae4dd311daf937b78a2b5830a53c4a432c3a58d59984fe01d72c4fcb87b78814', 'scripts/e2e-native-linux.mjs': '27b0ce28c09d6438a299919724b1ab252051f27b32debf71b354411a5b284cfd', 'scripts/e2e-native-app-global.test.mjs': 'd97f08e3622984ff0ff579d8bdbf979cb8cc06a0bd4e639f23304a05275cf283'}

def need(v,msg):
    if not v:raise ValueError(msg)
def git(*args):return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=30)
def text(*args):return git(*args).decode().strip()
def scope(phase):
    from importlib.util import spec_from_file_location,module_from_spec
    s=spec_from_file_location("reuse",ROOT/"scripts/e2e-native-frozen-reuse.py")
    r=module_from_spec(s);s.loader.exec_module(r)
    ctx=r.current_context()
    row=os.environ.get("GE_NATIVE_CASE_ROW");security=os.environ.get("GE_NATIVE_SECURITY_PHASE")
    allowed={("repo-native-close","app-window-handoff",None)}
    need((phase=="scope" and ctx["scenario"] is None and row is None and security is None) or (phase=="row" and (row,ctx["scenario"],security) in allowed),"wrong exact candidate row")
    need(text("show","-s","--format=%P","HEAD")==V8_PARENT and text("rev-parse",V8_PARENT+"^{tree}")==V8_TREE and text("show","-s","--format=%P",V8_PARENT)==REPO_PARENT and text("rev-parse",REPO_PARENT+"^{tree}")==REPO_TREE and text("show","-s","--format=%P",REPO_PARENT)==RECOVERY_PARENT and text("rev-parse",RECOVERY_PARENT+"^{tree}")==RECOVERY_TREE and text("show","-s","--format=%P",RECOVERY_PARENT)==SUCCESS_PARENT and text("rev-parse",SUCCESS_PARENT+"^{tree}")==SUCCESS_TREE and text("show","-s","--format=%P",SUCCESS_PARENT)==FINAL_PARENT and text("rev-parse",FINAL_PARENT+"^{tree}")==FINAL_TREE and text("show","-s","--format=%P",FINAL_PARENT)==CORRECTION_PARENT and text("rev-parse",CORRECTION_PARENT+"^{tree}")==CORRECTION_TREE and text("show","-s","--format=%P",CORRECTION_PARENT)==PARENT and text("rev-parse",PARENT+"^{tree}")==PARENT_TREE,"wrong exact frozen parent")
    delta=text("diff","--name-only","--no-renames",CORRECTION_PARENT,FINAL_PARENT).splitlines()
    need(len(delta)==2 and set(delta)=={SELF,CORRECTION_TEST},"wrong exact preflight correction scope")
    final_delta=text("diff","--name-only","--no-renames",FINAL_PARENT,SUCCESS_PARENT).splitlines()
    need(len(final_delta)==len(FINAL_CORRECTIONS)+1 and set(final_delta)==FINAL_CORRECTIONS|{SELF},"wrong exact native oracle correction scope")
    close_delta=text("diff","--name-only","--no-renames",SUCCESS_PARENT,RECOVERY_PARENT).splitlines()
    need(len(close_delta)==len(CLOSE_CONTENT_DELTA)+1 and set(close_delta)==CLOSE_CONTENT_DELTA|{SELF},"wrong exact affirmative Close and hostile metadata/account scope")
    recovery_delta=text("diff","--name-only","--no-renames",RECOVERY_PARENT,REPO_PARENT).splitlines()
    need(len(recovery_delta)==len(RECOVERY_DELTA)+1 and set(recovery_delta)==RECOVERY_DELTA|{SELF},"wrong exact isolated failed-only correction scope")
    repo_delta=text("diff","--name-only","--no-renames",REPO_PARENT,V8_PARENT).splitlines()
    need(len(repo_delta)==len(REPO_DELTA)+1 and set(repo_delta)==REPO_DELTA|{SELF},"wrong exact isolated Repo-only correction scope")
    v9_delta=text("diff","--name-only","--no-renames",V8_PARENT,"HEAD").splitlines()
    need(len(v9_delta)==3 and set(v9_delta)=={SELF,"scripts/e2e-native-app-global.mjs","scripts/e2e-native-app-global.test.mjs"},"wrong exact active Diff oracle correction scope")
    need(text("rev-parse",MASTER+"^{tree}")==MASTER_TREE,"wrong audited current ledger")
    files=text("diff","--name-only","--no-renames",PARENT,"HEAD").splitlines()
    need(len(files)==len(set(files)) and set(files)==set(PINS)|{SELF} and not text("status","--porcelain","--untracked-files=all"),"wrong exact candidate source scope")
    text("diff","--check",PARENT,"HEAD")
    for file in files:
        p=ROOT/file;raw=git("show","HEAD:"+file)
        need(p.resolve(strict=True)==p and p.is_file() and not p.is_symlink() and p.read_bytes()==raw,"wrong exact source file")
        if file!=SELF:need(hashlib.sha256(raw).hexdigest()==PINS[file],"wrong reviewed source blob")
    for path in ("src","src-tauri"):
        need(text("rev-parse","HEAD:"+path)==text("rev-parse",PARENT+":"+path),"product source changed")
    catalog=json.loads(git("show",MASTER+":test/e2e/catalog/cases.json"))
    ledger=json.loads(git("show",MASTER+":test/e2e/catalog/historical-native.json"))
    for case in ("GE-APP-006",):
        row=[x for x in catalog["cases"] if x["id"]==case]
        need(len(row)==1 and {"level":"native","platform":"linux"} in row[0]["required_matrix"] and not any(x["level"]=="native" and x["platform"]=="linux" and x["conclusion"]=="passed" for x in row[0]["verified_results"]) and not any(x["id"]==case and x["platform"]=="linux" and x["conclusion"]=="passed" for x in ledger["verifiedResults"]),"case already covered or not required")
    need(r.ARTIFACT==17968088513 and r.BINARY=="70541d7ff8c40bed9642b51774f4081c245ade5788bb10bb95daddcec2853779","immutable scope changed")
    return {"cases":["GE-APP-006"],"scope":"failed-only Linux Repo affirmative native Close; no Stage/Unstage repeat","caseAdmitted":False,"appBuild":False,"source":ctx["source"],"sourceTree":ctx["tree"],"historicalBuild":r.ARTIFACT}
if __name__=="__main__":
    need(sys.argv[1:] in (["scope"],["row"]),"wrong exact phase")
    print(json.dumps(scope(sys.argv[1]),sort_keys=True))
