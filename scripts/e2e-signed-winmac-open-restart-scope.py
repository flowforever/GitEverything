"""Exact branch-local signed Windows and macOS actual core restart scope, no product build."""
import hashlib,importlib.util,json,os,pathlib,subprocess
BASE="290ce7b7b422b9bf7b32d0adc91079617db55158"
TREE="04888f295610764652d2533ebf1e3381551479bc"
SELF="scripts/e2e-signed-winmac-open-restart-scope.py"
PREVIOUS="d29edf3b2b3837119780bb05fd7bb5d2259779b7"
PREVIOUS_TREE="477c77a16c8924629cb40f965ad27bdbb6e286d9"
PREVIOUS_PINS={'.github/workflows/e2e-regression.yml': '23bcf4eb93c0bb4b8f3ad9658c75b432c8077db7a0c9e6766c5ccb02fd358c65', 'scripts/e2e-signed-mac-startup-diagnostic.test.py': 'a967c5f04929d537e85464195a62b74fc30aa1ab88d4bf0d9438941fa6a4d0ad', 'scripts/e2e-signed-winmac-open-restart-scope.py': 'b9f1f14e3788ae0dc968de6b4909dc557d813f609c7f63c37d0af85eca0c0063'}
CORRECTION_PATHS=set(PREVIOUS_PINS)
QUOTE_PARENT="1b24552dc5c7e5e314638817e8b119f0125bbf58"
QUOTE_TREE="8cce12ebc3b1e10730d131d40e12e6e308bb7d5d"
QUOTE_PINS={'.github/workflows/e2e-regression.yml': 'f0cd75276ca179c659deee256c83c4a16a1ff3b0e450bf094d681801820e7952', 'scripts/e2e-signed-mac-startup-diagnostic.test.py': 'c0cec53bea3316a434a73b66b7852152c771c43e4264b5c1a6e76a0e6ba194da', 'scripts/e2e-signed-winmac-open-restart-scope.py': '02f4227dc53d915a720b9d8babe8daf1427fdf035284ad1c4760f9634a550eac'}
MAC_PREVIOUS="95edcb7bc5f69e87f2b2d4ac5c6bdf0460b1e875"
MAC_PREVIOUS_TREE="827b484d48aa2bc49f404e97e7f274b44371b7e0"
MAC_PREVIOUS_PINS={'.github/workflows/e2e-regression.yml': 'd4281bd51b8c36d122d3146397fcad3ec300139f5f1d16c50ad43d978839902b', 'scripts/e2e-packaged-external-native-proof.test.py': '07ed6170a8d3c2b63f3ab28acd2460be67faaaf311ee55b46bf785ea14602ec9', 'scripts/e2e-packaged-macos-open-restart.py': '060d043f21b640f10ab804b12bd3ab5221fb55783144a878a7e39462ce4aea1d', 'scripts/e2e-signed-mac-startup-diagnostic.test.py': '605d8650de19d85942c86028c1a1f65954055dc0c75076f5fc0f66fa9929e57b', 'scripts/e2e-signed-macos-core-kernel-proof.py': 'fbb6bb36d24e2680799373cd9dd5d66855d09c0a254ded4ec455baffc20ce675', 'scripts/e2e-signed-macos-core-kernel-proof.test.py': '64048e1be84ff5425f61376687fd455e7dcfab7cc668b1e058191a012800dadd', 'scripts/e2e-signed-winmac-open-restart-proof.test.py': '20e67322a4aaec3dce9520fe47daedf428cf9b73b7412aabf24291f00282cf14', 'test/e2e/packaged/signed-macos-normal-quit.swift': '89cdc9fe63ffb9b5e5efb03c89b96ba83ac94f7fff34a1c59172886572527f85', 'scripts/e2e-signed-winmac-open-restart-scope.py': '8c093873afe528836adf39ce1a49faad9b4c737f3b15ad5ebe9d0c195858fc01'}
MAC_CORRECTION_PATHS=set(MAC_PREVIOUS_PINS)
HOME_PREVIOUS='fa44aeedb026a5c03ebbe79e840fdffebf89505d'
HOME_PREVIOUS_TREE='734df9d8a70ebed8b4d5161210cb344494a0c3af'
HOME_PREVIOUS_PINS={'scripts/e2e-packaged-macos-open-restart.py': '475bab4fdbb31e7a8098980c491fab08f04a973c041ed220cbb62621f5b52e52', 'scripts/e2e-signed-macos-core-kernel-proof.py': '91be24778691ce0ae76c1338bc1cb6beaa2fbae7f8c96a8e0c8f6a784ba27d54', 'scripts/e2e-signed-macos-core-kernel-proof.test.py': 'af6a41e1d7eb95460f0cb1964e9dcbc09e5fd24a4a6c52ddbb3bd4220712f02a', 'scripts/e2e-signed-winmac-open-restart-scope.py': '625521974d539da459e57261cb77f125f8ef7b8118b8e3c899005c927aea1676'}
HOME_CORRECTION_PATHS=set(HOME_PREVIOUS_PINS)
GRID_PREVIOUS='bfb337dda3a9624216e5905765c7281d74a1d399'
GRID_PREVIOUS_TREE='9fa94f7355402abd348d8fb094df2d210a3664e0'
GRID_PREVIOUS_PINS={'scripts/e2e-packaged-macos-open-restart.py': '4d7cd00609b95a0421ae44483bc9552d6a07546b7599f1beeb2505510cdd1dbc', 'scripts/e2e-signed-macos-core-kernel-proof.py': '87892a40139705f80121e79e3a773919d2d63f34b36bea8bf47843dd55e6df7f', 'scripts/e2e-signed-macos-core-kernel-proof.test.py': 'd9da73f1691903130f2f515c2d6c1b1a6aa4efa697cd3c313772d04d3abdcee0', 'test/e2e/packaged/signed-macos-normal-quit.swift': '8668404477197697686b88ba86db8c6e40fdccc8dbef8ceaee771215b4650364', 'scripts/e2e-signed-winmac-open-restart-scope.py': '4a69f39eca0f1cebced5c6304391d2a76f00ec0c6eb44bbe4713ff5eac2c6e93'}
GRID_CORRECTION_PATHS=set(GRID_PREVIOUS_PINS)
STATIC_PREVIOUS='9d169e63e7c1999cc91a3d13881a0471fdb33ef1'
STATIC_PREVIOUS_TREE='6dec321c9974187f6fb23f10d1f03f435e38b503'
STATIC_PREVIOUS_PINS={'scripts/e2e-packaged-macos-open-restart.py': '522f53bb0b657d1a8159d41335906d2f46042300350dd341e2aee2587764d16e', 'scripts/e2e-signed-macos-core-kernel-proof.py': '18e460cf5ead02845bd1d7bff8de3ff3742288b1a274230f6962ae571d69a0d6', 'scripts/e2e-signed-macos-core-kernel-proof.test.py': '05716fd7776f31adaa2a0d22f7b30a17eae93d5f430fc64761ebe5cd275b73d5', 'test/e2e/packaged/signed-macos-normal-quit.swift': 'c9b6b98a876d9f7e9d5b47d82eb5b57adadffc643f4077ae365beb6554d7d57a', 'scripts/e2e-signed-winmac-open-restart-scope.py': '7fdea5ad8442c3f227ba7831a46619c102c8a755bee8363fe1e60528ef2ed4f7'}
STATIC_CORRECTION_PATHS=set(STATIC_PREVIOUS_PINS)
RETEST_PARENT='93f38d5fb0f068e43ec0daf7e4dcd5e936d42cc5'
RETEST_TREE="484f3219f6461b7c4e0d091f10695b519e199bb2"
RETEST_PREVIOUS_PINS={'.github/workflows/e2e-regression.yml': '5a1eac454ee2812e2108d1115c75afb87d209226a9dff088c08249c83823d752', 'scripts/e2e-packaged-external-native-proof.test.py': 'c617312a65f3b288c254ebf1a30672eee2c8c71d1c504860cd48d67ad17e594b', 'scripts/e2e-packaged-macos-open-restart.py': 'a0b987ec4d1cb64f9423f9e5f40e8201c10ed9d9b03a105c5c9093bc7d7f4a5b', 'scripts/e2e-signed-mac-startup-diagnostic.test.py': 'c9341269ebab3d0ab528df95d6ed98eba3fbe742da749b6afa470bedadb577b2', 'scripts/e2e-signed-macos-core-kernel-proof.py': '079876589893fdf16ce54e6ead8f3fd13e766bd353dbea79bdcd83f683e18bee', 'scripts/e2e-signed-macos-core-kernel-proof.test.py': '377c6f97d192d851a8df9c7e875e8c11428217882ff39c760da41140ae0af11d', 'scripts/e2e-signed-winmac-open-restart-proof.py': '94706e3a73647dec222ae0f821bcbc5becee62a512623c18f75c445a2266395e', 'scripts/e2e-signed-winmac-open-restart-proof.test.py': 'a973585e5bb94b3c87ef092f5250bf89ed1db5e498fbdb72298c15ed7787eccd', 'scripts/e2e-signed-winmac-open-restart-scope.py': 'a18241bcdccf88dc525eeacc3af75d826c346e8959912072b6f3688066ee0a82', 'test/e2e/packaged/signed-macos-normal-quit.swift': 'c9640b52b5e786ac8f70726ca8470fc719659c11d7216946ffc47f728fafe594'}
RETEST_PATHS={'scripts/e2e-packaged-external-native-proof.test.py', 'scripts/e2e-signed-winmac-open-restart-proof.test.py', 'scripts/e2e-signed-winmac-open-restart-proof.py', 'scripts/e2e-signed-winmac-open-restart-scope.py', 'scripts/e2e-signed-mac-startup-diagnostic.test.py', 'scripts/e2e-signed-macos-core-kernel-proof.py', 'scripts/e2e-signed-macos-core-kernel-proof.test.py', '.github/workflows/e2e-regression.yml', 'scripts/e2e-packaged-macos-open-restart.py'}
TOOLTIP_PARENT='d44bf08c55a60b3ce7a53f091832be8f8a33b779'
TOOLTIP_TREE="65565a632f8fae6c496ac361d9d4b4a5470b7819"
TOOLTIP_PREVIOUS_PINS={'.github/workflows/e2e-regression.yml': '174efdd829262a4c916166bdc113716d17cd8092c8787ce2e1c5236d7b07b618', 'scripts/e2e-packaged-external-native-proof.test.py': '7fde99ecb003ad6079e4da3667c5e0aad6b9a9e0bbe51a6243d47bf0ecd9cd40', 'scripts/e2e-packaged-macos-open-restart.py': '93cd6644bae5a760dbd2adff92f8fa6a51eb1046e825dc577c95e42925f8ace0', 'scripts/e2e-signed-mac-startup-diagnostic.test.py': 'b371710783277b3e4b14fb63a661bce30a6453eb1a5af93eb76b041cef8aaf15', 'scripts/e2e-signed-macos-core-kernel-proof.py': 'dc7bf3dabb5c8069f5ed23b2718df195bdba16c0a390ba971c6737b9d73fbba5', 'scripts/e2e-signed-macos-core-kernel-proof.test.py': '069d5c71296e5ec22861ae63aaf5ad1558e7e63de35ec9c08507c903820cde12', 'scripts/e2e-signed-winmac-open-restart-proof.py': '6987678518f90bdaa6e79631ece314b81d7c8ceea7f15e552cfc546ec770f646', 'scripts/e2e-signed-winmac-open-restart-proof.test.py': '3408572550fde47a4b7ed2bbaa4569b330aad7b78303bee0fa880d5f7bca83bb', 'scripts/e2e-signed-winmac-open-restart-scope.py': 'e303e6f0b543ec38c7952e2cc58e8ded3dd978d309abf876988fad902de8a3e7', 'test/e2e/packaged/signed-macos-normal-quit.swift': 'c9640b52b5e786ac8f70726ca8470fc719659c11d7216946ffc47f728fafe594'}
TOOLTIP_PATHS={'scripts/e2e-packaged-macos-open-restart.py', 'scripts/e2e-signed-winmac-open-restart-scope.py', 'scripts/e2e-signed-macos-core-kernel-proof.py', 'scripts/e2e-signed-macos-core-kernel-proof.test.py', 'test/e2e/packaged/signed-macos-normal-quit.swift'}
FROZEN_REPOLIST_SHA="d104d8409c88ec1ffd930efa10f41257981063032b0fd83ab82814c961cde131"
VISIBLE_PARENT='469a10564b476c7247c3dc7a2613c86c7b395f45'
VISIBLE_TREE="21ffdf4b41221ed9943460bbf245dcdad45804d9"
VISIBLE_PREVIOUS_PINS={'scripts/e2e-packaged-macos-open-restart.py': '9a9996c7f55db566527bf4bd5b15af2717b5e4cabb550fe4af3d3a17a8081868', 'scripts/e2e-signed-macos-core-kernel-proof.py': 'a9ab54dd2c77f263cd8b747f431a691a74c81fb41dd30c80e03c47eea577e62b', 'scripts/e2e-signed-macos-core-kernel-proof.test.py': '8d8a191cc8b72b83b501c923c9e72732f95d8c72b70c24c5167746c323afe1f8', 'scripts/e2e-signed-winmac-open-restart-scope.py': '1898914c92320478a108cf9d30bc47e64c524b8622e429b0fdc9486e295739d8', 'test/e2e/packaged/signed-macos-normal-quit.swift': 'b9a0f0f035d8a2bbef0f8dfc3f5ba903bae3459dc45026db03510fed81ef6a01'}
VISIBLE_PATHS={'test/e2e/packaged/signed-macos-normal-quit.swift', 'scripts/e2e-packaged-macos-open-restart.py', 'scripts/e2e-signed-winmac-open-restart-scope.py', 'scripts/e2e-signed-macos-core-kernel-proof.test.py', 'scripts/e2e-signed-macos-core-kernel-proof.py'}
FROZEN_GRID_CSS_SHA="a6442f8e68b08d3f7317eb75206e3d5aca809ca7b2644631378034ddb80f8285"
OWNER_DIAGNOSTIC_PARENT="4371c54d4ba4ca40f58bb1e2f6e3dfc5f14edaf3"
OWNER_DIAGNOSTIC_TREE="ffdb1746ab5e06e657b5f76b56c55b469ed7696a"
OWNER_DIAGNOSTIC_PINS={'scripts/e2e-signed-macos-core-kernel-proof.test.py': '4f01271f52ce0b92d22a4ead26b803d16480f6e9543fb81ac3a27afcae654558', 'scripts/e2e-signed-winmac-open-restart-scope.py': '3821fe2783db85d4a1c5554a56c46f2dc41558577b5b602f955eeb0f43f8e87e', 'test/e2e/packaged/signed-macos-diagnostic-identity.h': '5190d9cd0e07d376ffd1671e2b973824bc0404d414988d7d79c71d2240589d33', 'test/e2e/packaged/signed-macos-normal-quit.swift': 'e65ca6d423d3ac4a0d681854e97ac24f423a8056731a67b535f768f22718c2db'}
OWNER_DIAGNOSTIC_PATHS=set(OWNER_DIAGNOSTIC_PINS)
OWNER_DIAGNOSTIC_HEADER="test/e2e/packaged/signed-macos-diagnostic-identity.h"
WORKFLOW_CORRECTION=b"      - name: Pinned offline signature verifier only (scope gate)\n        run: python -m pip install --no-cache-dir --only-binary=:all: cryptography==50.0.0\n"
FILES={'.github/workflows/e2e-regression.yml': '174efdd829262a4c916166bdc113716d17cd8092c8787ce2e1c5236d7b07b618', 'scripts/e2e-packaged-external-native-proof.test.py': '7fde99ecb003ad6079e4da3667c5e0aad6b9a9e0bbe51a6243d47bf0ecd9cd40', 'scripts/e2e-packaged-macos-open-restart.py': '5c307d4437673a95fbc22b1f778aa7a805e23167a3ca104c7baafb1bbc42cf29', 'scripts/e2e-packaged-windows-ui.ps1': '7bbed94692a3b991d42564d8e576bbdd68a8e9e13201d46c35e64d411ca40ba9', 'scripts/e2e-signed-mac-startup-diagnostic.test.py': 'b371710783277b3e4b14fb63a661bce30a6453eb1a5af93eb76b041cef8aaf15', 'scripts/e2e-signed-macos-core-kernel-proof.py': 'a4e108ad00e06cafce521782758dd280334e03c97f4de0c44579bb975b6f4be6', 'scripts/e2e-signed-macos-core-kernel-proof.test.py': '734725f6735e061141d6841ea199be94a1988770e5a2e67507522ea070f1ef4e', 'scripts/e2e-signed-winmac-open-restart-proof.py': '6987678518f90bdaa6e79631ece314b81d7c8ceea7f15e552cfc546ec770f646', 'scripts/e2e-signed-winmac-open-restart-proof.test.py': '3408572550fde47a4b7ed2bbaa4569b330aad7b78303bee0fa880d5f7bca83bb', 'test/e2e/packaged/signed-macos-normal-quit.swift': '59ecf8219abcbb742ac12f35e7121b2cf7aecb6680b49632d9d19520cda21c67', 'test/e2e/packaged/signed-windows-roster-245.raw.json': '0ceb32ddaf025ea3786930ff4becb35a5b29a45d9c5fa7d908c717e22139bd51', 'test/e2e/packaged/signed-macos-diagnostic-identity.h': '9b2f083d9de3955c6068d4a857c0634c4abfb1864a444c72a57be1948e77cb8b'}
def require(ok,msg):
    if not ok:raise ValueError(msg)
def validate_delta(paths,*,historical=False):
    expected=set(FILES)|{SELF}
    if historical:expected.remove(OWNER_DIAGNOSTIC_HEADER)
    require(set(paths)==expected and len(paths)==len(expected),"unexpected exact Windows and Mac core correction scope")
def validate_correction_delta(paths):
    require(set(paths)==CORRECTION_PATHS and len(paths)==len(CORRECTION_PATHS),"foreign exact scope gate dependency correction paths")
def validate_mac_correction_delta(paths):
    require(set(paths)==MAC_CORRECTION_PATHS and len(paths)==len(MAC_CORRECTION_PATHS),"foreign Mac-only exact correction paths")
def validate_home_correction_delta(paths):
    require(set(paths)==HOME_CORRECTION_PATHS and len(paths)==len(HOME_CORRECTION_PATHS),"foreign Mac private HOME correction paths")
def validate_grid_correction_delta(paths):
    require(set(paths)==GRID_CORRECTION_PATHS and len(paths)==len(GRID_CORRECTION_PATHS),"foreign Mac grid diagnostic correction paths")
def validate_static_correction_delta(paths):
    require(set(paths)==STATIC_CORRECTION_PATHS and len(paths)==len(STATIC_CORRECTION_PATHS),"foreign Mac AXStaticText correction paths")
def validate_owner_diagnostic_delta(paths):
    require(set(paths)==OWNER_DIAGNOSTIC_PATHS and len(paths)==len(OWNER_DIAGNOSTIC_PATHS),"foreign exact Mac owner diagnosis paths")
def verify(root,env):
    root=pathlib.Path(root).resolve(strict=True)
    def git(*args):return subprocess.check_output(["git","-C",str(root),*args])
    def g(*args):return git(*args).decode().strip()
    spec=importlib.util.spec_from_file_location("dispatch",root/"scripts/e2e-packaged-pilot-dispatch.py")
    d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
    context=d.exact_dispatch(json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_text(encoding="utf8")),env)
    require(g("rev-parse","HEAD")==context["source"] and g("show","-s","--format=%P","HEAD")==OWNER_DIAGNOSTIC_PARENT and g("rev-parse",OWNER_DIAGNOSTIC_PARENT+"^{tree}")==OWNER_DIAGNOSTIC_TREE and g("show","-s","--format=%P",OWNER_DIAGNOSTIC_PARENT)==VISIBLE_PARENT and g("rev-parse",VISIBLE_PARENT+"^{tree}")==VISIBLE_TREE and g("show","-s","--format=%P",VISIBLE_PARENT)==TOOLTIP_PARENT and g("rev-parse",TOOLTIP_PARENT+"^{tree}")==TOOLTIP_TREE and g("show","-s","--format=%P",TOOLTIP_PARENT)==RETEST_PARENT and g("rev-parse",RETEST_PARENT+"^{tree}")==RETEST_TREE and g("show","-s","--format=%P",RETEST_PARENT)==STATIC_PREVIOUS and g("rev-parse",STATIC_PREVIOUS+"^{tree}")==STATIC_PREVIOUS_TREE and g("show","-s","--format=%P",STATIC_PREVIOUS)==GRID_PREVIOUS and g("rev-parse",GRID_PREVIOUS+"^{tree}")==GRID_PREVIOUS_TREE and g("show","-s","--format=%P",GRID_PREVIOUS)==HOME_PREVIOUS and g("rev-parse",HOME_PREVIOUS+"^{tree}")==HOME_PREVIOUS_TREE and g("show","-s","--format=%P",HOME_PREVIOUS)==MAC_PREVIOUS and g("rev-parse",MAC_PREVIOUS+"^{tree}")==MAC_PREVIOUS_TREE and g("show","-s","--format=%P",MAC_PREVIOUS)==QUOTE_PARENT and g("rev-parse",QUOTE_PARENT+"^{tree}")==QUOTE_TREE and g("show","-s","--format=%P",QUOTE_PARENT)==PREVIOUS and g("rev-parse",PREVIOUS+"^{tree}")==PREVIOUS_TREE and g("show","-s","--format=%P",PREVIOUS)==BASE and g("rev-parse",BASE+"^{tree}")==TREE and not g("status","--porcelain","--untracked-files=no"),"wrong exact source, single parent or checkout")
    validate_delta(g("diff","--name-only","--no-renames",BASE,"HEAD").splitlines())
    validate_delta(g("diff","--name-only","--no-renames",BASE,PREVIOUS).splitlines(),historical=True)
    validate_correction_delta(g("diff","--name-only","--no-renames",PREVIOUS,QUOTE_PARENT).splitlines())
    validate_correction_delta(g("diff","--name-only","--no-renames",QUOTE_PARENT,MAC_PREVIOUS).splitlines())
    validate_mac_correction_delta(g("diff","--name-only","--no-renames",MAC_PREVIOUS,HOME_PREVIOUS).splitlines())
    validate_home_correction_delta(g("diff","--name-only","--no-renames",HOME_PREVIOUS,GRID_PREVIOUS).splitlines())
    validate_grid_correction_delta(g("diff","--name-only","--no-renames",GRID_PREVIOUS,STATIC_PREVIOUS).splitlines())
    validate_static_correction_delta(g("diff","--name-only","--no-renames",STATIC_PREVIOUS,RETEST_PARENT).splitlines())
    retest_paths=g("diff","--name-only","--no-renames",RETEST_PARENT,TOOLTIP_PARENT).splitlines()
    require(set(retest_paths)==RETEST_PATHS and len(retest_paths)==len(RETEST_PATHS),"foreign exact Mac persisted-grid retest paths")
    for name,pin in RETEST_PREVIOUS_PINS.items():require(hashlib.sha256(git("cat-file","blob",RETEST_PARENT+":"+name)).hexdigest()==pin,"prior exact static correction bytes differ "+name)
    tooltip_paths=g("diff","--name-only","--no-renames",TOOLTIP_PARENT,VISIBLE_PARENT).splitlines()
    require(set(tooltip_paths)==TOOLTIP_PATHS and len(tooltip_paths)==len(TOOLTIP_PATHS),"foreign exact Mac tooltip assessment correction paths")
    for name,pin in TOOLTIP_PREVIOUS_PINS.items():require(hashlib.sha256(git("cat-file","blob",TOOLTIP_PARENT+":"+name)).hexdigest()==pin,"prior exact grid-only retest bytes differ "+name)
    frozen=git("cat-file","blob","12e765ef63790bd41900bcd0164e088ae2a8b520:src/features/repository/RepoList.tsx")
    require(hashlib.sha256(frozen).hexdigest()==FROZEN_REPOLIST_SHA and frozen.count(("title={grid ? `${repoDisplayName(repo)} "+chr(0xb7)+" ${repo.path}` : undefined}").encode())==1,"frozen exact grid tooltip source differs")
    visible_paths=g("diff","--name-only","--no-renames",VISIBLE_PARENT,OWNER_DIAGNOSTIC_PARENT).splitlines()
    require(set(visible_paths)==VISIBLE_PATHS and len(visible_paths)==len(VISIBLE_PATHS),"foreign exact visible branch label correction paths")
    owner_paths=g("diff","--name-only","--no-renames",OWNER_DIAGNOSTIC_PARENT,"HEAD").splitlines()
    validate_owner_diagnostic_delta(owner_paths)
    for name,pin in OWNER_DIAGNOSTIC_PINS.items():require(hashlib.sha256(git("cat-file","blob",OWNER_DIAGNOSTIC_PARENT+":"+name)).hexdigest()==pin,"prior exact visible-label bytes differ "+name)
    require(git("cat-file","blob",BASE+":"+OWNER_DIAGNOSTIC_HEADER)==git("cat-file","blob",OWNER_DIAGNOSTIC_PARENT+":"+OWNER_DIAGNOSTIC_HEADER),"prior diagnostic identity header changed")
    for name,pin in VISIBLE_PREVIOUS_PINS.items():require(hashlib.sha256(git("cat-file","blob",VISIBLE_PARENT+":"+name)).hexdigest()==pin,"prior exact tooltip assessment bytes differ "+name)
    css=git("cat-file","blob","12e765ef63790bd41900bcd0164e088ae2a8b520:src/features/welcome/repositories-workbench.css")
    require(hashlib.sha256(css).hexdigest()==FROZEN_GRID_CSS_SHA and all(css.count((".repositories-grid-card "+selector+" {\n  display: "+display+";").encode())==1 for selector,display in ((".repositories-repo-meta","none"),(".repositories-inline-path","none"),(".repositories-path-column","none"),(".repositories-last-opened","none"),(".repositories-branch","flex"))),"frozen exact grid visible branch CSS differs")
    require(frozen.count(b'{visibleBranch || hint?.name || ') ==1,"frozen exact repository branch display source differs")
    for name,pin in STATIC_PREVIOUS_PINS.items():require(hashlib.sha256(git("cat-file","blob",STATIC_PREVIOUS+":"+name)).hexdigest()==pin,"exact prior Mac census bytes differ "+name)
    require(git("cat-file","blob",RETEST_PARENT+":.github/workflows/e2e-regression.yml")==git("cat-file","blob",STATIC_PREVIOUS+":.github/workflows/e2e-regression.yml"),"Mac native-only workflow changed")
    for name,pin in GRID_PREVIOUS_PINS.items():require(hashlib.sha256(git("cat-file","blob",GRID_PREVIOUS+":"+name)).hexdigest()==pin,"exact prior Mac grid bytes differ "+name)
    for name,pin in HOME_PREVIOUS_PINS.items():require(hashlib.sha256(git("cat-file","blob",HOME_PREVIOUS+":"+name)).hexdigest()==pin,"exact prior Mac core bytes differ "+name)
    for name,pin in MAC_PREVIOUS_PINS.items():require(hashlib.sha256(git("cat-file","blob",MAC_PREVIOUS+":"+name)).hexdigest()==pin,"exact prior Mac group bytes differ "+name)
    for name,pin in QUOTE_PINS.items():require(hashlib.sha256(git("cat-file","blob",QUOTE_PARENT+":"+name)).hexdigest()==pin,"previous exact invalid YAML correction bytes differ "+name)
    for name,pin in PREVIOUS_PINS.items():require(hashlib.sha256(git("cat-file","blob",PREVIOUS+":"+name)).hexdigest()==pin,"previous scope gate bytes differ "+name)
    old=git("cat-file","blob",PREVIOUS+":.github/workflows/e2e-regression.yml")
    marker=b"      - name: Local offline receipt validation only\n"
    invalid=git("cat-file","blob",QUOTE_PARENT+":.github/workflows/e2e-regression.yml")
    require(old.count(marker)==1 and invalid==old.replace(marker,WORKFLOW_CORRECTION+marker,1),"unexpected previous workflow change")
    plain=b"        run: python -m pip install --no-cache-dir --only-binary=:all: cryptography==50.0.0\n"
    quoted=b"        run: 'python -m pip install --no-cache-dir --only-binary=:all: cryptography==50.0.0'\n"
    require(invalid.count(plain)==1 and git("cat-file","blob",MAC_PREVIOUS+":.github/workflows/e2e-regression.yml")==invalid.replace(plain,quoted,1),"unexpected workflow change outside exact scalar quoting")
    prior=git("cat-file","blob",MAC_PREVIOUS+":.github/workflows/e2e-regression.yml")
    windows=b"          - {platform: windows, runner: windows-2025, cryptography: '50.0.0', scenario: core-open-restart}\n"
    parallel=b"      max-parallel: 2\n"
    require(prior.count(windows)==1 and prior.count(parallel)==1 and git("cat-file","blob",RETEST_PARENT+":.github/workflows/e2e-regression.yml")==prior.replace(windows,b"",1).replace(parallel,b"      max-parallel: 1\n",1),"unexpected workflow change outside native Mac-only matrix")
    old=git("cat-file","blob",RETEST_PARENT+":.github/workflows/e2e-regression.yml")
    scenario=b"cryptography: '48.0.1', scenario: core-open-restart}"
    cmd=b"run: python -B scripts/e2e-packaged-macos-open-restart.py"
    require(old.count(scenario)==old.count(cmd)==1 and git("cat-file","blob",TOOLTIP_PARENT+":.github/workflows/e2e-regression.yml")==old.replace(scenario,scenario.replace(b"core-open-restart}",b"core-open-restart-grid-only}"),1).replace(cmd,cmd+b" --grid-only",1),"unexpected workflow beyond exact Mac grid-only retest")
    require(git("cat-file","blob","HEAD:.github/workflows/e2e-regression.yml")==git("cat-file","blob",TOOLTIP_PARENT+":.github/workflows/e2e-regression.yml"),"Mac grid-only workflow changed during exact tooltip assessment")
    require(git("cat-file","blob","HEAD:.github/workflows/e2e-regression.yml")==git("cat-file","blob",VISIBLE_PARENT+":.github/workflows/e2e-regression.yml"),"Mac grid-only workflow changed during exact visible-label correction")
    for name,pin in FILES.items():
        path=root/name;require(path.resolve(strict=True)==path and path.is_file() and not path.is_symlink(),"aliased reviewed test source")
        canonical=git("cat-file","blob","HEAD:"+name);raw=path.read_bytes()
        require(hashlib.sha256(canonical).hexdigest()==pin and (raw==canonical or env.get("RUNNER_OS")=="Windows" and b"\r" not in canonical and raw==canonical.replace(b"\n",b"\r\n")),"reviewed test bytes differ "+name)
    return {"sourceSha":context["source"],"sourceTree":g("rev-parse","HEAD^{tree}"),"parent":OWNER_DIAGNOSTIC_PARENT,"parentTree":OWNER_DIAGNOSTIC_TREE,"priorVisibleParent":VISIBLE_PARENT,"priorVisibleParentTree":VISIBLE_TREE,"priorTooltipParent":TOOLTIP_PARENT,"priorTooltipParentTree":TOOLTIP_TREE,"priorRetestParent":RETEST_PARENT,"priorRetestParentTree":RETEST_TREE,"priorStaticParent":STATIC_PREVIOUS,"priorStaticParentTree":STATIC_PREVIOUS_TREE,"priorGridParent":GRID_PREVIOUS,"priorGridParentTree":GRID_PREVIOUS_TREE,"priorHomeParent":HOME_PREVIOUS,"priorHomeParentTree":HOME_PREVIOUS_TREE,"priorMacParent":MAC_PREVIOUS,"priorMacParentTree":MAC_PREVIOUS_TREE,"quoteParent":QUOTE_PARENT,"quoteParentTree":QUOTE_TREE,"dependencyParent":PREVIOUS,"dependencyParentTree":PREVIOUS_TREE,"originalParent":BASE,"originalParentTree":TREE,"scenarios":["macos/core-open-restart-grid-only"],"duplicateAttempted":False,"productBuild":False,"caseAdmitted":False}
if __name__=="__main__":print(json.dumps(verify(pathlib.Path(__file__).resolve().parent.parent,os.environ),indent=2))
