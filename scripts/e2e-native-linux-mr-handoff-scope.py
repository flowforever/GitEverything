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
MASTER="4f96949d91202bbd7b57c26a2caee21fad082305"
MASTER_TREE="4282a65ae5e4cf75a166e3fc62720219f68278ba"
SELF="scripts/e2e-native-linux-mr-handoff-scope.py"
PINS={'scripts/e2e-native-build-shadow.test.py': '22c0f20b115d5d791d977d5a0567f96d59d4ea79fc9ab3ba0ff48507e471a950', '.github/workflows/e2e-regression.yml': '8f0b32f545fc29fc74e83f1e993d5a20e9d370bdb1f6dc93b31e2d613d2d5838', 'scripts/e2e-native-forge-gui.mjs': '3ec5058f038f32e7a51c0d192c86e6699d50751a9c5bf7dadc478cb857081dd6', 'scripts/e2e-native-forge-mr-detach.mjs': 'f523340fed4366d8c0afeaf0df5e098c1a0fa54480f8caec74ca1cc03e8ee249', 'scripts/e2e-native-forge-mr-detach.test.mjs': '1e41a59a5221b1b3e5d195c2d0075f61151aff4e749aaa711e552ad56beb3fb0', 'scripts/e2e-native-mr-chat-journey.mjs': '7852e988d2c55aa10ad3a17cbbf036083a1b54f7b09f49156d2bd2dd8e9c8fe0', 'scripts/e2e-native-mr-chat-journey.test.mjs': 'b952dcea7c2a434391c35fff07477b95e8cb934ba0b5bd42789844a7ef19a977', 'scripts/e2e-native-forge-snapshot-security.mjs': '8e6db2d93a5b9f55f481551af35587d9d95af5bd2b11c04054fd56fddc914a7c', 'scripts/e2e-native-forge-snapshot-security.test.mjs': 'b21b8889d30280ae51ca5588ac48dc6409a357155a087beec84e29dcd5ccc305', 'scripts/e2e-native-network-namespace.py': 'ae22994a30dce4f4ab03dac0e35696a8ee5b6ed4051f8994b68c913d7bf9feec'}

def need(v,msg):
    if not v:raise ValueError(msg)
def git(*args):return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=30)
def text(*args):return git(*args).decode().strip()
def scope(phase):
    from importlib.util import spec_from_file_location,module_from_spec
    s=spec_from_file_location("reuse",ROOT/"scripts/e2e-native-frozen-reuse.py")
    r=module_from_spec(s);s.loader.exec_module(r)
    ctx=r.current_context()
    need(phase in ("scope","row") and (ctx["scenario"] is None if phase=="scope" else ctx["scenario"] in ("forge-gui-mr-detach","forge-gui-security-clipboard")),"wrong exact candidate row")
    need(text("show","-s","--format=%P","HEAD")==FINAL_PARENT and text("rev-parse",FINAL_PARENT+"^{tree}")==FINAL_TREE and text("show","-s","--format=%P",FINAL_PARENT)==CORRECTION_PARENT and text("rev-parse",CORRECTION_PARENT+"^{tree}")==CORRECTION_TREE and text("show","-s","--format=%P",CORRECTION_PARENT)==PARENT and text("rev-parse",PARENT+"^{tree}")==PARENT_TREE,"wrong exact frozen parent")
    delta=text("diff","--name-only","--no-renames",CORRECTION_PARENT,FINAL_PARENT).splitlines()
    need(len(delta)==2 and set(delta)=={SELF,CORRECTION_TEST},"wrong exact preflight correction scope")
    final_delta=text("diff","--name-only","--no-renames",FINAL_PARENT,"HEAD").splitlines()
    need(len(final_delta)==len(FINAL_CORRECTIONS)+1 and set(final_delta)==FINAL_CORRECTIONS|{SELF},"wrong exact native oracle correction scope")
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
    for case in ("GE-APP-006","GE-SEC-001"):
        row=[x for x in catalog["cases"] if x["id"]==case]
        need(len(row)==1 and {"level":"native","platform":"linux"} in row[0]["required_matrix"] and not any(x["level"]=="native" and x["platform"]=="linux" and x["conclusion"]=="passed" for x in row[0]["verified_results"]) and not any(x["id"]==case and x["platform"]=="linux" and x["conclusion"]=="passed" for x in ledger["verifiedResults"]),"case already covered or not required")
    need(r.ARTIFACT==17968088513 and r.BINARY=="70541d7ff8c40bed9642b51774f4081c245ade5788bb10bb95daddcec2853779","immutable scope changed")
    return {"cases":["GE-APP-006","GE-SEC-001"],"scope":"two distinct native Linux complementary evidence subchecks only","caseAdmitted":False,"appBuild":False,"source":ctx["source"],"sourceTree":ctx["tree"],"historicalBuild":r.ARTIFACT}
if __name__=="__main__":
    need(sys.argv[1:] in (["scope"],["row"]),"wrong exact phase")
    print(json.dumps(scope(sys.argv[1]),sort_keys=True))
