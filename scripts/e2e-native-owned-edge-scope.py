"""Exact reviewed three-lane native wheel candidate; no producer or admission."""
import os,re,runpy,subprocess,sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
desktop=runpy.run_path(str(HERE/'e2e-native-frozen-desktop.py'))
PARENT='794a41df26bed1a8e1751e2a702c7245c4ec8e9b'
TREE='17a9016adfee187b75c2ca9f795a109f6a41d499'
SCOPE_FILES={'scripts/e2e-native-owned-edge-scope.py','scripts/e2e-native-owned-edge-scope.test.py'}
SOURCE_BLOBS={'.github/workflows/e2e-regression.yml': 'e81ed373948bc690e63c95bd723e11280c6c76c3', 'scripts/e2e-native-frozen-desktop.py': 'c652379cec82e612b431ca46a1e6f1c37754c0f7', 'scripts/e2e-native-frozen-reuse.py': '6d84cbbaca4d667abd670b3ffb424d74d5c2b0ab', 'scripts/e2e-native-frozen-reuse.test.py': '3da2b1da7dc4d361b89e774ff26d01194cab0494', 'scripts/e2e-native-linux-frozen.sh': 'e891047a94c7d5d15c5f2a51f38a04f751da3d62', 'scripts/e2e-native-linux.mjs': '8a345d137069dc744803e4e15c2620410e0f02eb', 'scripts/e2e-native-macos-frozen.sh': 'd49ee90975143b307e9b7ed9449cc5777fe9d54a', 'scripts/e2e-native-owned-edge-host.mjs': 'fb2d205288e0dc313752520620c459e47a155aa5', 'scripts/e2e-native-owned-edge-journey.mjs': '47899d48e9d2494b680a9ed7fd4cf4c6aae01042', 'scripts/e2e-native-owned-edge-journey.test.mjs': '59d3310e1206d50d31ca92cfbe9b1382b345d053', 'scripts/e2e-native-owned-edge-linux.py': 'a8214369c9ea588a4d6e3a956e2946557b707cb4', 'scripts/e2e-native-owned-edge-raw.mjs': '6d0a789f215cbe2d3554417ed361d58997274ff2', 'scripts/e2e-native-owned-edge-transport.mjs': 'a98707660ff0bb5c83bc6d5961eafa4dd1e5b862', 'scripts/e2e-native-owned-edge-windows.ps1': '4dae6c23f4bb9d8f60064a1489d6d5acb4e311f9', 'scripts/e2e-native-windows-fresh-repo.mjs': 'e43e6e5eef322bac7a64d21c9197f5952002d3ca', 'scripts/e2e-native-windows-fresh-repo.test.mjs': '48e7b89f077386a155b91654960c2733d3b291ba', 'scripts/e2e-native-windows-frozen.ps1': '85016570ed07745739c110c7c6204e94212124be', 'test/e2e/native/owned-edge-macos.swift': 'e9dcad57e36555c065d1b2c682a81da5be54ea1b'}
UNCHANGED={'test/e2e/native/frozen-desktop-build-pins.json': '93a0a58a0ff26866bed8485e58a69802e5a327e2', 'test/e2e/native/frozen-windows-seeded-build-pin.json': 'b6879342ce69b4768ad6f8ac2e6bb267401304f4', 'scripts/e2e-native-windows-seeded-build.ps1': '0ff1b573cb17dae3e63703c342580c6f3f5641d6', 'scripts/e2e-native-windows-seeded-consumer.ps1': '2af6359a2ad906a73f690c75d8b1b35ad6e960c5', 'scripts/e2e-native-windows-seeded-raw.py': 'f0e7e6b0a68bc0ff79c977c61ba0d54bdae53d38', 'scripts/e2e-native-windows-seeded-scope.py': 'ba35c432422bed879e61bce8e7223d9e996bc535', 'scripts/e2e-native-desktop-app-profile-scope.py': 'a0e85eb5deb01b5e0434def78662d77d420f90ee', 'scripts/e2e-native-app-optional-scope.py': 'dfdb8d66482d8216a3d0bee45a622d2f39ca8262', 'scripts/e2e-native-network-namespace.py': '68deabd72eaf27192fe48fb471d54276655a83a2', 'scripts/e2e-native-build-shadow-launch.py': '06bf305a1a2b7e6a10ebca88e07befe5b38c6a69'}
def req(x,m):
    if not x:raise ValueError(m)
def git(*a):return subprocess.check_output(['git',*a],text=True,cwd=HERE.parent).strip()
def scope(ctx,head,parents,tree,dirty,entries,scenario,platform,plan):
    req(head==ctx['source'] and parents==PARENT and tree==TREE and not dirty,'wrong exact clean source parent/tree')
    want={None:None,'Linux':'repo-edge-native','Windows':'desktop-repo-edge-native','macOS':'desktop-repo-edge-native'}
    req(platform in want and (scenario==want[platform] or platform=='Linux' and scenario is None),'wrong reviewed platform/scenario')
    req(set(entries)==set(SOURCE_BLOBS)|SCOPE_FILES,'wrong exact reviewed path roster')
    for p,b in SOURCE_BLOBS.items():req(entries[p]==f'100644 blob {b}\t{p}','wrong reviewed blob '+p)
    for p in SCOPE_FILES:req(re.fullmatch(r'100644 blob [a-f0-9]{40}\t'+re.escape(p),entries[p]) is not None,'scope guard must be ordinary test file')
    req(plan==desktop['read_plan']() and all(plan[x]['mode']=='reuse' for x in ('windows','macos')),'immutable original desktop producer pins required')
def source():
    ctx=desktop['current']()
    paths=git('diff','--name-only','--no-renames',PARENT,'HEAD').splitlines();req(len(paths)==len(set(paths)),'duplicate source paths');git('diff','--check',PARENT,'HEAD')
    platform=os.environ.get('RUNNER_OS')
    scenario=os.environ.get('GE_NATIVE_SCENARIO') if platform=='Linux' else os.environ.get('GE_FROZEN_DESKTOP_SCENARIO')
    scope(ctx,git('rev-parse','HEAD'),git('show','-s','--format=%P','HEAD'),git('rev-parse',PARENT+'^{tree}'),git('status','--porcelain'),{p:git('ls-tree','HEAD','--',p) for p in paths},scenario,platform,desktop['read_plan']())
    for p,b in UNCHANGED.items():req(git('ls-tree','HEAD','--',p)==f'100644 blob {b}\t{p}','prior exact pin/receipt changed '+p)
    return ctx
if __name__=='__main__':req(sys.argv[1:]==['source'],'only exact source command');source()
