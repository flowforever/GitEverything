"""One-time authenticated #355 package reuse; current native consumer must run.
No stable key, release verification, historical/canonical evidence reuse or general cache.
"""
import hashlib, importlib.util, io, json, os, pathlib, re, stat, subprocess, sys, zipfile
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("transport",HERE/"e2e-historical-proof-primitives.py")
api=importlib.util.module_from_spec(spec);spec.loader.exec_module(api)
require=api.require
PR=355;RUN=52197058340;ATTEMPT=1;HEAD="e67ab2349170c10a9049424233d9ece4e37f7f87";SOURCE="ba9895a524c25c852cc09047cfa30893b2bad903"
TREE="26db3b2a10e62a2629b239527f8abec7d1bab5ae";BASE="910d21fa1992e80c6c3b5dcaa28d9b84814e8175"
BRANCH="fix/app008-command-palette-focus-return"
WORKFLOW=".github/workflows/e2e-regression.yml"
WINDOWS_RUN=52208398567;WINDOWS_HEAD="1dc32350738ca6a5efb70c37d0d753667d3050ff";WINDOWS_SOURCE="3e385ccdef7094418c2518fb5097ca748fd3c6c9";WINDOWS_TREE="21e6b8cb8d83c807bab1b715fe9adca2b543dfeb";WINDOWS_BASE="768dd76349ed400cb1b118c763726d58927fe814"
SLOTS={"windows":(161446206906,"Windows","GitDesktop-Flowforever-windows-x86_64.exe"),"linux":(161409889925,"Linux","GitDesktop-Flowforever-linux-x86_64.AppImage"),"macos":(161409890354,"macOS","GitDesktop-Flowforever-macos-universal.dmg")}
PINS="test/e2e/packaged/pr-candidate-reuse.json"
# Exact known CRLF portability + one-time reuse plumbing. No wildcard, no
# source/lock/config/test feature changes outside the specifically reviewed paths.
DELTA={WORKFLOW,PINS,"scripts/e2e-pr-package-candidate.test.mjs","scripts/e2e-pr-package-candidate.mjs","scripts/e2e-pr-package-candidate-reuse.py","scripts/e2e-pr-package-candidate-reuse.test.py","scripts/e2e-packaged-pair.py","scripts/e2e-packaged-pair.test.py","docs/quality/E2E-PRODUCT-PR-PACKAGE.md"}
# Independently reviewed #357 evidence-only tree, not a product delta.
# The actual approved squash base has this exact SHA, tree and prior sole
# parent. Every changed post-blob is pinned in addition to the tree SHA.
NEXT_REVIEWED_HEAD="75bd61556c1bf2026760e052e3c9d289ca9c8c8d"
NEXT_BASE_TREE="2ada9f32fac2a9ab65c331d0fc76e26e1c72db95"
NEXT_MERGED_BASE="768dd76349ed400cb1b118c763726d58927fe814"
NEXT_EVIDENCE_PINS={'.github/workflows/e2e-catalog.yml': '100644 blob 4f4f34820499fc739960345159e999e8525968b0', '.github/workflows/e2e-regression.yml': '100644 blob f9960260c1089c7117ebd619e74208f54f51d1cf', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': '100644 blob 56207b314f96ea5ba3aff67a46b24d0151656163', 'docs/quality/E2E-HISTORICAL-DIFF-LAYERS.md': '100644 blob 961ba11b9deaca6f3159c9d0a5188ac82c402677', 'scripts/e2e-historical-admissions.mjs': '100644 blob 9f8ece9f1674078097c182d18de48d2b842099b8', 'scripts/e2e-historical-admissions.test.mjs': '100644 blob dc25f972a4dbff671e4ba88d00ccededb4cd45e6', 'scripts/e2e-historical-diff-layers-audit.py': '100644 blob a0f69536bae799622d01764f3510565653635487', 'scripts/e2e-historical-diff-layers-audit.test.py': '100644 blob 4f0db02034116ae75df2a88c793fda8f5050230d', 'scripts/e2e-historical-git-diff-proof-scope.py': '100644 blob 48167b3648610af0dc248b229d0dcd9e2cafc3b5', 'scripts/e2e-historical-git-diff-proof-scope.test.py': '100644 blob 0d9318165a52e5856dcdd67e3cdca0cc2b1b2c87', 'scripts/e2e-historical-ledger-audit.py': '100644 blob d7f90a014f6436704f6e7720955ca014ac05b67e', 'scripts/e2e-historical-ledger-audit.test.py': '100644 blob 6cdbc232435994181167bc2150dda76300939622', 'scripts/e2e-historical-native-git-worktree-proof.py': '100644 blob f74b2920321467d1ca598527d2a90ad36ea71016', 'scripts/e2e-historical-native-git-worktree-proof.test.py': '100644 blob a2f9a416ba6903b66bfd96fe97cd4e26643e1816', 'scripts/e2e-historical-next-proof-scope.test.py': '100644 blob 9c3911145f69b5451a37e38a3ec5f1c120b4aebe', 'scripts/e2e-historical-proof-scope.py': '100644 blob a4b4bc6139776fdc2230403f8920b171e22dfed3', 'test/e2e/catalog/historical-diff-layers-candidates.json': '100644 blob 05edecd9993d50b8447c5fb18ed294c787500b22', 'test/e2e/catalog/historical-diff-layers-proof.json': '100644 blob c6af81f2d0917e474ba36db781fb0c047bf21c58', 'test/e2e/catalog/historical-native-git-worktree-v3-candidates.json': '100644 blob 986375cb2b0b94855c1dda1541626b2ac20545ab', 'test/e2e/catalog/historical-native-git-worktree-v3-proof.json': '100644 blob 89e42f178ac085424591b64527a1c6816f804067', 'test/e2e/catalog/historical-native.json': '100644 blob dc64caef0241d3b24222f2a34930b1f01f381071'}
NEXT_TEST_MERGE_EXCEPTIONS={WORKFLOW,"scripts/e2e-historical-next-proof-scope.test.py","scripts/e2e-historical-git-diff-proof-scope.test.py"}
# Independently reviewed #358 22 evidence-only paths. Actual approval/squash
# SHA is now verified against the approved immutable squash.
NEXT358_REVIEWED_HEAD="dc60d3a28080dd8039584c4854e995abeeabd9ba"
NEXT358_BASE_TREE="b2308e16cb682ff29ade073822a0bea6b691eb63"
NEXT358_MERGED_BASE="3895a259b68868ea022f16444bbf29db9c7981f0"
NEXT358_EVIDENCE_PINS={'.github/workflows/e2e-catalog.yml': '100644 blob 8b25714b18439c89c7c3f2a72d6cb5ed5325ec42', '.github/workflows/e2e-regression.yml': '100644 blob 05f8aba3fcb591e6e8e02783d541c4f6679cb8a0', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': '100644 blob 4f3b1ee834daa2040fdfccf2299f08f02e7d4df7', 'docs/quality/E2E-HISTORICAL-FROZEN-LAYERS.md': '100644 blob a0109a4128fa95f05ac46ec0519afdc36b55bf45', 'docs/quality/E2E-HISTORICAL-SIGNED-MACOS-DELIVERY.md': '100644 blob 66871d137d584ff9a14a040bb432663fa45ab209', 'scripts/e2e-historical-admissions.mjs': '100644 blob 3cbb500c8b2c0223e40b5235ecb10a80bd82df61', 'scripts/e2e-historical-admissions.test.mjs': '100644 blob 1228c352bbffad6196787417ab88f8a18b8ecd47', 'scripts/e2e-historical-frozen-batch-proof-scope.py': '100644 blob 622908e86d343a26538442d64a80cb7344332ec6', 'scripts/e2e-historical-frozen-batch-proof-scope.test.py': '100644 blob 8835b1486b633f1acd7e8ae6e52e41adf9a54d9f', 'scripts/e2e-historical-frozen-layers-audit.py': '100644 blob 69a78bc417c717f287b2028cb81060ea6e278809', 'scripts/e2e-historical-frozen-layers-audit.test.py': '100644 blob 6352ddb39e471c0d5eac3c87eecc8246c11fddde', 'scripts/e2e-historical-frozen-layers-replay.mjs': '100644 blob 8b32bc703bf9af61c64387eaf1ed89f3cef3c787', 'scripts/e2e-historical-git-diff-proof-scope.test.py': '100644 blob 340b84e90237c5a2087f6ed1048d1ca8fc72371a', 'scripts/e2e-historical-ledger-audit.py': '100644 blob bf280ee5af733a850429e75054fcec39dea113d0', 'scripts/e2e-historical-ledger-audit.test.py': '100644 blob e27e0c030e055d3eb081d1394445f2712ee1d5ba', 'scripts/e2e-historical-proof-scope.py': '100644 blob 2248f653222d2a69baa10ffc51f9403684bd78cd', 'scripts/e2e-signed-macos-delivery-historical.py': '100644 blob 028d0dec890b95dd875fb4ce0322391131f2c23c', 'scripts/e2e-signed-macos-delivery-historical.test.py': '100644 blob 175d51d8cf424eda62c0bfb42dda8e5a0773af86', 'test/e2e/catalog/historical-frozen-layers-candidates.json': '100644 blob 4490daf517c1cd23fa1a5ee35c025b23df72ffe3', 'test/e2e/catalog/historical-frozen-layers-proof.json': '100644 blob 36d308d42a62725dfa35a1556fde8790698b4ce2', 'test/e2e/catalog/historical-signed-macos-delivery-proof.json': '100644 blob a7db5271d42a335aaa37a1ae6b1787665d2d53a7', 'test/e2e/catalog/signed-core.json': '100644 blob cd9ba672a9dac7d614539b76bbc304fc6ccbcd25'}
NEXT358_TEST_MERGE_EXCEPTIONS=NEXT_TEST_MERGE_EXCEPTIONS|{"scripts/e2e-historical-frozen-batch-proof-scope.test.py"}
# Exact corrected semantic test-only scope, preliminary until actual squash.
# No generic test/source exception. Actual local full renderer byte equivalence
# verified all 94 exact production output paths/digests against final corrected
# source e7153200/tree4eab7504, with same locked dependencies and Vite process.
NEXT359_REVIEWED_HEAD="8275bf15cba684b06d90c75fe639e61614cedd33"
NEXT359_BASE_TREE="323c828da5bbdb85afc7d4a601d6889964ad2bee"
NEXT359_MERGED_BASE="84d6c16ebbbcd5b8db42c2984d3f0426ce257152"
NEXT359_RENDERER_MANIFEST_SHA="7f3db68c0bee1361d111b6c72c97ddc0eef73816fc7b7b47cc7eeeba21531ea5"
NEXT359_RENDERER_PROOF_SHA="defe225a673514ab396d6cb9ffeafea5b79a7b49e8f19a32549cf86b920da9f7"
NEXT359_EVIDENCE_PINS={'.github/workflows/e2e-regression.yml': '100644 blob 473c441ded389b685e86b152e2e61f7817a32ef5', 'scripts/e2e-historical-frozen-batch-proof-scope.test.py': '100644 blob f4aa91d05abf8c57bb7216e2a6b4434e0d5a1aeb', 'scripts/e2e-historical-proof-scope.py': '100644 blob e0f60bf0b8315fedf5c1320dead7ca3258af4249', 'scripts/e2e-integration-findings-candidate-policy.mjs': '100644 blob b39daf8820f7401b8bd932fa4450a79021784c8b', 'scripts/e2e-integration-findings-candidate-policy.test.mjs': '100644 blob 2332eff26238830d99372410bedc96717e5c18dc', 'scripts/e2e-semantic-batch-scope.py': '100644 blob f6ebe89607f6e243deaac37b1c37fed27dea60d3', 'scripts/e2e-semantic-batch-scope.test.py': '100644 blob fe8eaa02ce9a40845cd66fe58e76cf415ac2ce28', 'scripts/e2e-source-identity.mjs': '100644 blob f6ea65adff04e313ea9df6d116faaa5bcda77287', 'scripts/e2e-source-identity.test.mjs': '100644 blob 49f9e994b0c3d3ca06e499e2fd8c66780f1cc18d', 'scripts/publish-hold-routes.test.mjs': '100644 blob 18b7bad4fb45b4d78e3fb4dcd4b5ded5612321d3', 'scripts/run-e2e-browser.mjs': '100644 blob dcb61bd6d477c8ef354e1ab7ea2aff5f9b76c71f', 'scripts/run-e2e-integration-findings-candidate.mjs': '100644 blob 47679660f7eb74f3cdb4de5f4c6152f20a2d644f', 'src/test/agent-file-progress.test.tsx': '100644 blob ac639022d850c00032321ed977cfd3e1f3e9bc25', 'src/test/agent-session-target-semantic.test.ts': '100644 blob 6b30b449f603e16ad5e179aeb35f1f725db39ffb', 'src/test/agent-tray-semantic.test.tsx': '100644 blob febb7f02b1e570efcc64bf8eeb21ac522254917c', 'src/test/ai-review-finding-semantic.test.tsx': '100644 blob 4fd3fc76c525d19c5e072e231f82f84dc71cbf98', 'src/test/findings-provider-provenance.test.tsx': '100644 blob fb9aba788cbeac28cd2a34c873258b02aea4857c', 'src/test/git-local-transaction-wire.test.ts': '100644 blob bc088e90ec2a11ecc731ac69fbd061c5bc074414', 'src/test/mr-chat.test.tsx': '100644 blob 620f2748c402508541e86985e5115d1e7a40255b', 'src/test/pr-review-panel-post.test.tsx': '100644 blob d4422daf6908832f3463b29674bd3e5702164ccb', 'src/test/stashes-dialog-controls.test.tsx': '100644 blob a3f90b3ada4c06a44497bb7dc05f6d3af01f40a9', 'src/test/tools-source-read-contract.test.tsx': '100644 blob f34efccc54a7e18570f718c5bdfd3a856cec5dd3', 'test/apple-repo-browser/findings-provider-check.mjs': '100644 blob ce0a81f399211f576330d288a459fd034596b203', 'test/apple-repo-browser/findings-provider-fixture.html': '100644 blob f07f7ea89107231f8bc014979e0be7c35bad43db', 'test/apple-repo-browser/findings-provider-fixture.tsx': '100644 blob 70101e7c8ddab7ea2ae9399899ec7d4d299a7a04', 'test/apple-repo-browser/history-detached-semantic-check.mjs': '100644 blob 1083f0447cc8dec7376e2fec60282514e59eb0cd', 'test/apple-repo-browser/history-detached-semantic.html': '100644 blob 18303cdbe8b5b8a08bd970390784bc8a0868ecb5', 'test/apple-repo-browser/history-detached-semantic.tsx': '100644 blob 3f5792bf46ef27d6a9edc04ea3b812e0b8499e7f', 'test/apple-repo-browser/stash-semantic-check.mjs': '100644 blob 99792da19bc5bfef2130967ff7bf663c8bae0719', 'test/apple-repo-browser/stash-semantic.html': '100644 blob 530517a49d4b10013f55f14ca42144d18e898f95', 'test/apple-repo-browser/stash-semantic.tsx': '100644 blob a19d17f1db3b94044faffe9e479d1ccba33e54d2', 'test/apple-repo-browser/sync-conflict-semantic-check.mjs': '100644 blob ac0905c80d0a7a7d521270a927d3cde9835fe05c', 'test/apple-repo-browser/sync-conflict-semantic.html': '100644 blob df8c52228f21a5d2a1a2fdb411e62705d1d5bc43', 'test/apple-repo-browser/sync-conflict-semantic.tsx': '100644 blob 31796c4e52236d6e6b90f7f8d2a131b709edf65a', 'test/apple-repo-browser/tools-integrations-journey-check.mjs': '100644 blob 4f95c402a9127384ef635f6a14089b2c7d04f31a', 'test/apple-repo-browser/tools-integrations-journey-fixture-data.ts': '100644 blob 99325c8d1f9b781745ec182217d41d074da9fc7c', 'test/apple-repo-browser/tools-integrations-journey-fixture.html': '100644 blob 1419110bcdafae4d49a42ea45d67ef59f95e5856', 'test/apple-repo-browser/tools-integrations-journey-fixture.tsx': '100644 blob 41c059be657a9adc7ace6ec89e67fdd08c600323', 'test/apple-repo-browser/worktree-create-identity-check.mjs': '100644 blob 81bdac90ddad0d5bcfcd357a8eac785860bfb2c4', 'test/apple-repo-browser/worktree-create-identity.html': '100644 blob 1ff70b99972111aba586f29ab12d9b1e5285f15f', 'test/apple-repo-browser/worktree-create-identity.tsx': '100644 blob 5456b759b9b541f463fdba3547f73812162dd45e', 'test/apple-repo-browser/worktree-manager-semantic-check.mjs': '100644 blob 4072539ab2d34c8840ee5e2a780dbf37eb2b1444', 'test/apple-repo-browser/worktree-manager-semantic.html': '100644 blob 360b5c26f8f32dc6caa46bc8c4e88de4a01008ab', 'test/apple-repo-browser/worktree-manager-semantic.tsx': '100644 blob 50d1dccfb063796a8cf1655a60bbdcff973adea4', 'test/desktop-layout-browser/build-all.mjs': '100644 blob a7fa2f648be83e40f48428cdd69730be67175889', 'test/e2e/catalog/assertions.json': '100644 blob 22926bf0af37fb53d439704f6aa5a7b14640e43d', 'test/e2e/catalog/cases.json': '100644 blob f665104d3254fb705f1b779a2df34ffca3d97c24', 'test/e2e/catalog/renderer-assertions.json': '100644 blob d06c5a74a414e1f973afe899b6dee2c41ae7bd70'}
NEXT359_TEST_MERGE_EXCEPTIONS=NEXT358_TEST_MERGE_EXCEPTIONS
# The exact APP008 product PR adds only its existing focused candidate path
# to the #359 catalog; preserve every formal result and both candidate sets.
NEXT359_COMBINED_CATALOG_BLOB="100644 blob d0ef923e0c10ed70e2cf5b2193a5af0aa4dc63f6"
# Exact stale synthetic test-caller correction: APP008 requires the real
# production hook/origin. No assertions, product source or general exception.
TOOLS_FIXTURE_PATH="test/apple-repo-browser/tools-integrations-journey-fixture.tsx"
NEXT359_COMBINED_TOOLS_FIXTURE_BLOB="100644 blob a9a84aa45734c37db4ecf8b5dc84da6307615a42"
NEXT359_TOOLS_FIXTURE_PROOF_SHA="c013f672011651aa1225dde6ebdab900c650745c51a25b44e5c433d568666a5f"
CATALOG_PATH="test/e2e/catalog/cases.json"
# Exact evidence-only successor of the actually validated APP008 product.
PR361=361
PR361_BASE="def4cfaa2b3bb49619be2dfc78d7d120d5e56a08"
PR361_BASE_TREE="fc68d5de619eb22fc9c4d6d5bc1860c8e9fd1d0c"
PR361_REVIEWED_HEAD="133ef412febfd9001f216688ce57c2de9a49fbea"
PR361_REVIEWED_TREE="a373ddb67ec988fd110788745c6b33becb8b7b47"
PR361_BRANCH="test/e2e-historical-native-two-ledger"
PR361_PROOF_PINS={'.github/workflows/e2e-catalog.yml': '100644 blob f6cc000015b87c10cbfdbe0ec7d96cb93340ab03', 'docs/quality/E2E-HISTORICAL-ADMISSIONS.md': '100644 blob 1f7ae39b5ede52ae7cb936644fde63d13575cca7', 'docs/quality/E2E-HISTORICAL-NATIVE-DIF013-WINDOWS.md': '100644 blob 371b38ff5c4904a83108fd27770f31f0df748f60', 'scripts/e2e-historical-admissions.mjs': '100644 blob 748f5f1e0829e3d15c4bba9289ad5ca932e5530e', 'scripts/e2e-historical-admissions.test.mjs': '100644 blob 4d3c85f9fe2108c4cefca272b4623f6ad72b40d2', 'scripts/e2e-historical-ledger-audit.py': '100644 blob eb1f083764d3d4d9093b4efbec75d7e6e91873d1', 'scripts/e2e-historical-ledger-audit.test.py': '100644 blob f8fc98a933392f107bb744432bb536b130bb5e3c', 'scripts/e2e-historical-native-app-macos-audit.py': '100644 blob 4f2928b0acf6a08c192caff8c2f9d098867d7983', 'scripts/e2e-historical-native-app-macos-audit.test.py': '100644 blob 5eb62bfec0470224697f2b703e6421c7f5c4c3ae', 'scripts/e2e-historical-native-dif013-windows-audit.py': '100644 blob 523f773d042ce81b5e2cefc5e115248a121347c2', 'scripts/e2e-historical-native-dif013-windows-audit.test.py': '100644 blob 70b9845d8a3bc5c389e6f5be3907de23795504cc', 'test/e2e/catalog/historical-native-app-macos-proof.json': '100644 blob 1f398ae01f2393b7a57b324f2ede781a0f38b9c1', 'test/e2e/catalog/historical-native-dif013-windows-candidates.json': '100644 blob 76ecbc678b1dd339d6dff1c41ad3965a77380dd1', 'test/e2e/catalog/historical-native-dif013-windows-proof.json': '100644 blob 3264d76db50269bf5dbea10c2974162fce415261', 'test/e2e/catalog/historical-native.json': '100644 blob d6a234aba4013e5155c61b410f49f16508ed534f'}
PR361_REUSE_PATHS={WORKFLOW,"scripts/e2e-pr-package-candidate-reuse.py","scripts/e2e-pr-package-candidate-reuse.test.py","scripts/e2e-pr-package-candidate.mjs","scripts/e2e-pr-package-candidate.test.mjs"}
PR361_PRIOR_HEAD="2b19ab9c39c0178d31bec7b39fabbc51fdd5656e"
PR361_PRIOR_SOURCE="f3d10d67807fa7d07dd10f0da013e18a3325f18f"
PR361_PRIOR_RUN=52223607786
PR361_PRIOR_FINGERPRINT="9c769dd6dcadc200e132ddafb6652e78182ede6268fff320419c92bd8c9795ae"
PR361_PRIOR_NATIVE=(161495011676,18021855458,1240,"5cb5a658eddfb4e66425c5957430cd4969b2bd34a6975d218a1b1ad6532e8d60",1)
PR361_PRIOR_PACKAGES={"linux":(161495011927,18020573396,907760,"42bd18469c8dd89410d463dfd1ca07a736c81df4b0b62eeae8947a9f35dd59e6",44,3),"windows":(161495011944,18021142091,133963,"42f375c0c4c4a87d12e0c60c612cb059fb982c2fbba2886d6b01c85b572ec192",21,5),"macos":(161495011938,18021362504,348308,"5e6bc893d7ebd6717590a596d5b043a590e86c438ebf029719d6383a53d93b4b",32,3)}
LIMIT=300*1024*1024
H40=re.compile(r"[0-9a-f]{40}\Z");H64=re.compile(r"[0-9a-f]{64}\Z")
def sha(b):return hashlib.sha256(b).hexdigest()
def git(*args):return subprocess.check_output(["git",*args],timeout=30)
def text(*args):return git(*args).decode().strip()
def producer(slot):
    require(slot in SLOTS,"wrong producer slot")
    if slot=="windows":return dict(run=WINDOWS_RUN,attempt=ATTEMPT,head=WINDOWS_HEAD,source=WINDOWS_SOURCE,tree=WINDOWS_TREE,base=WINDOWS_BASE)
    return dict(run=RUN,attempt=ATTEMPT,head=HEAD,source=SOURCE,tree=TREE,base=BASE)
def pin_for(slot,pins):
    require(set(pins)==({"schemaVersion","run","attempt","head","source","tree","entries"}|({"windowsProducer"} if "windows" in pins["entries"] else set())) and pins["schemaVersion"]==1,"wrong reuse pin schema")
    require((pins["run"],pins["attempt"],pins["head"],pins["source"],pins["tree"])==(RUN,ATTEMPT,HEAD,SOURCE,TREE),"wrong pinned prior source")
    require(set(pins["entries"])<=set(SLOTS) and slot in pins["entries"],"no reviewed artifact pin")
    p=producer(slot)
    if "windows" in pins["entries"]:require(pins["windowsProducer"]=={k:v for k,v in producer("windows").items() if k!="base"},"wrong exact Windows prior producer")
    row=pins["entries"][slot]
    require(set(row)=={"artifactId","name","sha256","metadataSize"} and type(row["artifactId"]) is int and row["artifactId"]>0 and type(row["metadataSize"]) is int and 0<row["metadataSize"]<=LIMIT and H64.fullmatch(row["sha256"]),"invalid prior artifact pin")
    require(row["name"]==f"unpublished-pr-candidate-{slot}-{p['run']}-attempt-{p['attempt']}","wrong artifact name")
    return row
def fingerprint_rows(rows,excluded=DELTA):
    require(rows.endswith(b"\0"),"invalid tree rows")
    result=[]
    for row in rows[:-1].split(b"\0"):
        meta,path=row.split(b"\t",1)
        require(re.fullmatch(br"(?:100644|100755|120000|160000) (?:blob|commit) [0-9a-f]{40}",meta),"invalid tree entry")
        if path.decode() not in excluded:result.append(row)
    require(result and len(result)==len(set(result)),"invalid fingerprint roster")
    return sha(b"\0".join(result)+b"\0")
def exact_evidence_delta(base,parent,tree,pins):
    require(text("rev-parse",base+"^{tree}")==tree and text("show","-s","--format=%P",base)==parent,"wrong reviewed squash tree or parent")
    changed=set(git("diff","--name-only","--no-renames","-z",parent,base).decode().split("\0"))-{""}
    require(changed==set(pins),"wrong exact reviewed evidence path roster")
    for path,pin in pins.items():
        require(text("ls-tree",base,"--",path).split("\t")[0]==pin,"reviewed evidence blob mismatch")
def approved_base(base):
    require(H40.fullmatch(base),"invalid actual base SHA")
    if base==BASE:return set(DELTA)
    require(base==NEXT_MERGED_BASE or (NEXT358_MERGED_BASE is not None and base==NEXT358_MERGED_BASE) or (NEXT359_MERGED_BASE is not None and base==NEXT359_MERGED_BASE),"not exact approved #357/#358/#359 squash base")
    exact_evidence_delta(NEXT_MERGED_BASE, BASE, NEXT_BASE_TREE,NEXT_EVIDENCE_PINS)
    if base==NEXT_MERGED_BASE:return DELTA|set(NEXT_EVIDENCE_PINS)
    exact_evidence_delta(NEXT358_MERGED_BASE,NEXT_MERGED_BASE,NEXT358_BASE_TREE,NEXT358_EVIDENCE_PINS)
    allowed=DELTA|set(NEXT_EVIDENCE_PINS)|set(NEXT358_EVIDENCE_PINS)
    if base==NEXT358_MERGED_BASE:return allowed
    require(NEXT359_RENDERER_PROOF_SHA is not None and H64.fullmatch(NEXT359_RENDERER_PROOF_SHA),"missing corrected renderer byte-equivalence proof pin")
    require(NEXT359_TOOLS_FIXTURE_PROOF_SHA is not None and H64.fullmatch(NEXT359_TOOLS_FIXTURE_PROOF_SHA),"missing exact Tools fixture renderer byte-equivalence proof pin")
    exact_evidence_delta(base,NEXT358_MERGED_BASE,NEXT359_BASE_TREE,NEXT359_EVIDENCE_PINS)
    return allowed|set(NEXT359_EVIDENCE_PINS)
def current_evidence(base):
    if base==BASE:return {},set()
    if base==NEXT_MERGED_BASE:return NEXT_EVIDENCE_PINS,NEXT_TEST_MERGE_EXCEPTIONS
    if NEXT358_MERGED_BASE is not None and base==NEXT358_MERGED_BASE:return {**NEXT_EVIDENCE_PINS,**NEXT358_EVIDENCE_PINS},NEXT358_TEST_MERGE_EXCEPTIONS
    require(NEXT359_MERGED_BASE is not None and base==NEXT359_MERGED_BASE,"not exact approved #359 base")
    return {**NEXT_EVIDENCE_PINS,**NEXT358_EVIDENCE_PINS,**NEXT359_EVIDENCE_PINS,CATALOG_PATH:NEXT359_COMBINED_CATALOG_BLOB,TOOLS_FIXTURE_PATH:NEXT359_COMBINED_TOOLS_FIXTURE_BLOB},NEXT359_TEST_MERGE_EXCEPTIONS
def verify_current_evidence(source,base):
    evidence,exceptions=current_evidence(base)
    for path,pin in evidence.items():
        if path not in exceptions:
            require(text("ls-tree",source,"--",path).split("\t")[0]==pin,"current source modified reviewed #357/#358/#359 evidence")
def verify_reachable_producer(p,head,allowed,now):
    require(text("rev-parse",p["head"]+"^{tree}")==p["tree"] and subprocess.run(["git","merge-base","--is-ancestor",p["head"],head],timeout=15).returncode==0 and subprocess.run(["git","merge-base","--is-ancestor",p["base"],p["head"]],timeout=15).returncode==0,"Windows producer source ancestry changed")
    require(fingerprint_rows(git("ls-tree","-rz",p["head"]),allowed)==now,"Windows producer input mismatch")
def verify_prior_merge(commit,p):
    require(commit["sha"]==p["source"] and commit["tree"]["sha"]==p["tree"] and [parent["sha"] for parent in commit["parents"]]==[p["base"],p["head"]],"wrong prior merge source")
def verify_361_source_roster(source,delta):
    require(delta==set(PR361_PROOF_PINS)|PR361_REUSE_PATHS,"wrong exact #361 proof/guard path roster")
    for path,pin in PR361_PROOF_PINS.items():require(text("ls-tree",source,"--",path).split("\t")[0]==pin,"#361 reviewed historical proof blob changed")
def current_361(slot,env,native_repin):
    _,runner,_=SLOTS[slot]
    if native_repin:require(slot=="windows","wrong re-pin slot");runner="Linux"
    job="proof_scope" if native_repin else "packaged-"+slot
    require(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("RUNNER_OS")==runner and env.get("GITHUB_JOB")==job and env.get("GITHUB_REPOSITORY")==api.REPO and env.get("GITHUB_REPOSITORY_ID")==str(api.REPO_ID),"wrong hosted #361 context")
    require(env.get("GITHUB_EVENT_NAME")=="pull_request" and env.get("GITHUB_REF")=="refs/pull/361/merge" and env.get("GITHUB_WORKFLOW_REF")==api.REPO+"/"+WORKFLOW+"@refs/pull/361/merge","wrong exact #361 workflow")
    e=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_bytes());pr=e["pull_request"]
    require(e["number"]==PR361 and pr["base"]["ref"]=="master" and pr["base"]["sha"]==PR361_BASE and pr["head"]["ref"]==PR361_BRANCH and all(pr[k]["repo"]["id"]==api.REPO_ID and pr[k]["repo"]["full_name"]==api.REPO for k in ("base","head")),"wrong exact #361 base/head")
    source=text("rev-parse","HEAD");head=pr["head"]["sha"];tree=text("rev-parse","HEAD^{tree}")
    require(H40.fullmatch(source) and H40.fullmatch(head) and H40.fullmatch(tree) and source==env["GITHUB_SHA"]==env["GITHUB_WORKFLOW_SHA"],"wrong exact #361 tested source")
    require(text("show","-s","--format=%P","HEAD").split()==[PR361_BASE,head] and text("rev-parse",head+"^{tree}")==tree and not text("status","--porcelain","--untracked-files=no"),"wrong or dirty #361 checkout")
    require(text("rev-parse",PR361_BASE+"^{tree}")==PR361_BASE_TREE and text("show","-s","--format=%P",PR361_BASE)==NEXT359_MERGED_BASE,"wrong actual #355 squash")
    exact_evidence_delta(PR361_REVIEWED_HEAD,PR361_BASE,PR361_REVIEWED_TREE,PR361_PROOF_PINS)
    require(subprocess.run(["git","merge-base","--is-ancestor",PR361_REVIEWED_HEAD,head],timeout=15).returncode==0,"reviewed #361 head is not ancestor")
    delta=set(git("diff","--name-only","--no-renames","-z",PR361_BASE,source).decode().split("\0")) - {""}
    verify_361_source_roster(source,delta)
    prior_allowed=approved_base(NEXT359_MERGED_BASE)
    require(fingerprint_rows(git("ls-tree","-rz",PR361_BASE),prior_allowed)==PR361_PRIOR_FINGERPRINT,"prior #355 fingerprint changed")
    allowed=prior_allowed|set(PR361_PROOF_PINS)|PR361_REUSE_PATHS
    # The old PR branch may be deleted after squash. Its exact tested tree
    # and current fingerprint are authenticated by prior_361_archive, while
    # the reachable actual squash independently supplies all product bytes.
    prior=fingerprint_rows(git("ls-tree","-rz",PR361_BASE),allowed);now=fingerprint_rows(git("ls-tree","-rz",source),allowed)
    require(prior==now,"#361 product/build inputs changed")
    run=env["GITHUB_RUN_ID"];attempt=env["GITHUB_RUN_ATTEMPT"]
    require(re.fullmatch(r"[1-9]\d*",run) and int(run)>PR361_PRIOR_RUN and re.fullmatch(r"[1-9]\d*",attempt),"wrong #361 new run")
    return {"sourceSha":source,"sourceTree":tree,"headSha":head,"baseSha":PR361_BASE,"prNumber":PR361,"job":job,"runId":run,"attempt":attempt,"inputFingerprint":now,"priorInputFingerprint":prior}
def current(slot,env=os.environ,native_repin=False):
    if env.get("GITHUB_REF")=="refs/pull/361/merge":return current_361(slot,env,native_repin)
    job,runner,_=SLOTS[slot]
    if native_repin:require(slot=="windows","native re-pin must bind latest exact producer source");runner="Linux"
    expected_job="proof_scope" if native_repin else "packaged-"+slot
    require(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("RUNNER_OS")==runner and env.get("GITHUB_JOB")==expected_job and env.get("GITHUB_REPOSITORY")==api.REPO and env.get("GITHUB_REPOSITORY_ID")==str(api.REPO_ID),"wrong hosted candidate context")
    require(env.get("GITHUB_EVENT_NAME")=="pull_request" and env.get("GITHUB_REF")=="refs/pull/355/merge" and env.get("GITHUB_WORKFLOW_REF")==api.REPO+"/"+WORKFLOW+"@refs/pull/355/merge","wrong exact candidate workflow")
    e=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_bytes());pr=e["pull_request"]
    require(e["number"]==PR and pr["base"]["ref"]=="master" and H40.fullmatch(pr["base"]["sha"]) and pr["head"]["ref"]==BRANCH and all(pr[k]["repo"]["id"]==api.REPO_ID and pr[k]["repo"]["full_name"]==api.REPO for k in ("base","head")),"wrong PR/base/head")
    source=text("rev-parse","HEAD");head=pr["head"]["sha"];base=pr["base"]["sha"];tree=text("rev-parse","HEAD^{tree}");allowed=approved_base(base)
    require(H40.fullmatch(source) and H40.fullmatch(head) and H40.fullmatch(tree) and source==env["GITHUB_SHA"]==env["GITHUB_WORKFLOW_SHA"],"wrong actual tested source")
    require(text("show","-s","--format=%P","HEAD").split()==[base,head] and text("rev-parse",head+"^{tree}")==tree,"actual merge not exact head plus base")
    require(not text("status","--porcelain","--untracked-files=no"),"dirty current source")
    require(text("rev-parse",HEAD+"^{tree}")==TREE and subprocess.run(["git","merge-base","--is-ancestor",HEAD,head],timeout=15).returncode==0,"previous head not exact ancestor")
    changed=set(git("diff","--name-only","--no-renames","-z",HEAD,source).decode().split("\0"))-{""}
    require(DELTA<=changed<=allowed,"unexpected current reuse source delta")
    if base==BASE:require(changed==DELTA,"wrong exact previous-base delta")
    else:
        # Every new evidence blob is retained exactly, except the original
        # reviewed workflow and two historical tests needing immutable source
        # fixture updates. No edits to ledgers, policies or product source.
        verify_current_evidence(source,base)
    if base==NEXT359_MERGED_BASE:
        original_catalog=json.loads(git("show",base+":"+CATALOG_PATH))
        combined_catalog=json.loads(git("show",source+":"+CATALOG_PATH))
        app=api.exact_one([{"name":r["id"],"row":r} for r in original_catalog["cases"]],"GE-APP-008","existing app focus case")["row"]
        focus="src/test/command-palette-focus.test.tsx"
        require(focus not in app["candidate_evidence"],"unexpected prior focus assertion")
        app["candidate_evidence"].append(focus)
        require(original_catalog==combined_catalog,"merged semantic catalog changes more than exact APP008 candidate path")
    prior=fingerprint_rows(git("ls-tree","-rz",HEAD),allowed);now=fingerprint_rows(git("ls-tree","-rz",source),allowed)
    require(prior==now,"build inputs changed")
    p=producer(slot)
    if slot=="windows":
        # The previous PR merge is an ephemeral GitHub-generated object, not
        # necessarily fetched with the current branch ancestry. The exact old
        # reachable head has the identical pinned tree; verify the historical
        # merge identity through the immutable repository API before reuse.
        verify_reachable_producer(p,head,allowed,now)
    run=env["GITHUB_RUN_ID"];attempt=env["GITHUB_RUN_ATTEMPT"]
    require(re.fullmatch(r"[1-9]\d*",run) and int(run)>p["run"] and re.fullmatch(r"[1-9]\d*",attempt),"wrong new run")
    return {"sourceSha":source,"sourceTree":tree,"headSha":head,"baseSha":base,"prNumber":PR,"job":expected_job,"runId":run,"attempt":attempt,"inputFingerprint":now,"priorInputFingerprint":prior}
def upload(log,name,info):
    s=log.decode("utf-8")
    start=list(re.finditer(r"Uploading artifact: "+re.escape(name)+r"\.zip(?:\r?\n|$)",s))
    end=list(re.finditer(r"Artifact "+re.escape(name)+r" successfully finalized\. Artifact ID ([0-9]+)(?:\r?\n|$)",s))
    require(len(start)==len(end)==1 and start[0].end()<end[0].start() and int(end[0].group(1))==info["artifactId"],"wrong exact producer log")
    span=s[start[0].end():end[0].start()]
    require("Uploading artifact:" not in span and re.findall(r"SHA256 digest of uploaded artifact is ([0-9a-f]{64})(?:\r?\n|$)",span)==[info["sha256"]],"wrong exact producer upload digest")
def verify_metadata(slot,info,get=api.metadata_get,logs=api.read_upload_job_log):
    p=producer(slot);ctx={k:p[k] for k in ("run","attempt","head","source")}
    run=json.loads(get(f"actions/runs/{p['run']}"));commit=json.loads(get("git/commits/"+p["source"]))
    require(run["id"]==p["run"] and run["run_attempt"]==p["attempt"] and run["head_sha"]==p["head"] and run["head_branch"]==BRANCH and run["event"]=="pull_request" and run["path"].split("@")[0]==WORKFLOW and run["repository"]["id"]==api.REPO_ID and run["head_repository"]["id"]==api.REPO_ID and run["status"] in ("in_progress","completed"),"wrong prior workflow")
    verify_prior_merge(commit,p)
    job=api.exact_one(api.listed(get,f"actions/runs/{p['run']}/attempts/{p['attempt']}/jobs","jobs"),"packaged-"+slot,"candidate producer")
    require(job["id"]==SLOTS[slot][0],"wrong exact prior job")
    api.validate_job(job,"packaged-"+slot,ctx,success=True)
    build=api.exact_one(job["steps"],f"Build and verify one disposable candidate installer ({slot})","candidate build")
    require(build["status"]=="completed" and build["conclusion"]=="success","prior candidate build not actually complete")
    consumer=api.exact_one(job["steps"],{"linux":"Launch both actual pinned AppImages offline","macos":"Actual DMG copy, replacement and visible bundle window","windows":"Actual NSIS install, in-place upgrade, launch and uninstall"}[slot],"candidate consumer")
    require(consumer["status"]=="completed" and consumer["conclusion"]=="success","prior candidate job not green")
    item=api.exact_one(api.listed(get,f"actions/runs/{p['run']}/artifacts","artifacts"),info["name"],"exact candidate artifact")
    direct=json.loads(get(f"actions/artifacts/{info['artifactId']}"))
    require(api.validate_artifact(item,info["name"],ctx)==api.validate_artifact(direct,info["name"],ctx)==info and item["workflow_run"]["head_repository_id"]==direct["workflow_run"]["head_repository_id"]==api.REPO_ID,"wrong authoritative artifact")
    upload(logs(f"actions/jobs/{job['id']}/logs"),info["name"],info)
def prior_361_run(get):
    ctx={"run":PR361_PRIOR_RUN,"attempt":1,"head":PR361_PRIOR_HEAD,"source":PR361_PRIOR_SOURCE}
    run=json.loads(get(f"actions/runs/{PR361_PRIOR_RUN}"));commit=json.loads(get("git/commits/"+PR361_PRIOR_SOURCE))
    require(run["id"]==PR361_PRIOR_RUN and run["run_attempt"]==1 and run["head_sha"]==PR361_PRIOR_HEAD and run["head_branch"]==BRANCH and run["event"]=="pull_request" and run["path"].split("@")[0]==WORKFLOW and run["repository"]["id"]==api.REPO_ID and run["head_repository"]["id"]==api.REPO_ID and run["status"]=="completed" and run["conclusion"]=="success","prior exact #355 workflow not green")
    verify_prior_merge(commit,{"source":PR361_PRIOR_SOURCE,"tree":PR361_BASE_TREE,"base":NEXT359_MERGED_BASE,"head":PR361_PRIOR_HEAD})
    return ctx,api.listed(get,f"actions/runs/{PR361_PRIOR_RUN}/attempts/1/jobs","jobs"),api.listed(get,f"actions/runs/{PR361_PRIOR_RUN}/artifacts","artifacts")
def prior_361_archive(slot,get=api.metadata_get,logs=api.read_upload_job_log):
    ctx,jobs,artifacts=prior_361_run(get)
    p=PR361_PRIOR_NATIVE if slot=="native" else PR361_PRIOR_PACKAGES[slot]
    job_id,aid,size,digest,members=p[:5];job_name="proof_scope" if slot=="native" else "packaged-"+slot
    name=f"e2e-pr-native-repin-{PR361_PRIOR_RUN}-attempt-1" if slot=="native" else f"e2e-packaged-{slot}-{PR361_PRIOR_RUN}-attempt-1"
    job=api.exact_one(jobs,job_name,"exact prior #355 job");require(job["id"]==job_id,"wrong #355 job ID");api.validate_job(job,job_name,ctx,success=True)
    step="Authenticate exact already-exercised" if slot=="native" else {"linux":"Launch both actual pinned AppImages offline","windows":"Actual NSIS install, in-place upgrade, launch and uninstall","macos":"Actual DMG copy, replacement and visible bundle window"}[slot]
    done=api.exact_one(job["steps"],step,"actual prior #355 consumer");require(done["status"]=="completed" and done["conclusion"]=="success","prior #355 consumer did not pass")
    item=api.exact_one(artifacts,name,"exact prior #355 raw");direct=json.loads(get(f"actions/artifacts/{aid}"));info={"artifactId":aid,"name":name,"metadataSize":size,"sha256":digest}
    require(api.validate_artifact(item,name,ctx)==api.validate_artifact(direct,name,ctx)==info,"wrong exact prior #355 artifact metadata")
    upload(logs(f"actions/jobs/{job_id}/logs"),name,info)
    raw=get(f"actions/artifacts/{aid}/zip");require(len(raw)==size and sha(raw)==digest,"wrong #355 raw digest")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        rows=z.infolist();require(len(rows)==members and len(set(z.namelist()))==members and all(not r.is_dir() and not stat.S_ISLNK(r.external_attr>>16) and not pathlib.PurePosixPath(r.filename).is_absolute() and ".." not in pathlib.PurePosixPath(r.filename).parts for r in rows) and z.testzip() is None,"wrong #355 sample archive roster/CRC")
        def load(n):return json.loads(z.read(n))
        context={"sourceSha":PR361_PRIOR_SOURCE,"sourceTree":PR361_BASE_TREE,"headSha":PR361_PRIOR_HEAD,"baseSha":NEXT359_MERGED_BASE,"prNumber":PR,"job":job_name,"runId":str(PR361_PRIOR_RUN),"attempt":"1"}
        def current_context(now):
            require(all(now[k]==v for k,v in context.items()) and now["inputFingerprint"]==now["priorInputFingerprint"]==PR361_PRIOR_FINGERPRINT,"wrong exact #355 consumer source/fingerprint")
        if slot=="native":
            require(z.namelist()==["ge-pr-native-repin.json"],"wrong #355 native receipt roster");r=load("ge-pr-native-repin.json");current_context(r["currentSource"])
            require(all(r[k] is False for k in ("freshNativeRun","nativeCredit","caseAdmitted","releaseVerified")) and r["originalRun"]==NATIVE_RUN and r["originalHead"]==NATIVE_HEAD and r["originalSource"]==NATIVE_SOURCE and r["originalTree"]==NATIVE_TREE and set(r["historicalResults"])==set(NATIVE_PINS),"wrong #355 historical native identity")
            for name,pin in NATIVE_PINS.items():
                x=r["historicalResults"][name];require(x["checks"]==19 and x["historicalOnly"] is True and x["jobId"]==pin["jobId"] and x["reportSha256"]==pin["reportSha256"] and x["sourceSha"]==NATIVE_SOURCE and x["sourceTree"]==NATIVE_TREE and all(x["artifact"][k]==pin[k] for k in ("artifactId","sha256","metadataSize")),"wrong #355 historical native result")
            return {"artifact":info,"source":context,"checks":{k:19 for k in NATIVE_PINS},"historicalResults":r["historicalResults"],"historicalOnly":True}
        pair=load("pr-candidate-pair.json");r=load("reuse-provenance.json");prior=load("prior-producer-pair.json");e=load(f"packaged-{slot}-evidence.json");current_context(r["currentSource"])
        require(all(pair[k]==v for k,v in context.items()) and pair["reuse"]==r and pair["candidateAsset"]==prior["candidateAsset"]==r["priorCandidateAsset"] and pair["oldAsset"]==prior["oldAsset"] and pair["signing"]==prior["signing"],"wrong prior #355 pair/provenance")
        producer_pin=producer(slot);pins=json.loads(pathlib.Path(PINS).read_bytes());require(r["artifact"]==pin_for(slot,pins) and r["producerRunId"]==producer_pin["run"] and r["producerAttempt"]==producer_pin["attempt"] and r["producerHeadSha"]==producer_pin["head"] and r["producerSourceSha"]==producer_pin["source"] and r["producerSourceTree"]==producer_pin["tree"] and r["producerJobId"]==SLOTS[slot][0] and r["priorPairSha256"]==sha(z.read("prior-producer-pair.json")),"wrong original sealed #355 producer")
        require(all(pair[k] is False for k in ("releaseVerified","stableUpdaterContinuity","caseAdmitted")) and all(r[k] is False for k in ("caseResultsReused","releaseVerified","stableUpdaterContinuity","caseAdmitted")) and pair["signing"]["oldStableSignatureVerified"] is pair["signing"]["ephemeralCandidateSignatureVerified"] is True,"wrong #355 package signature/no-credit flags")
        require(len(e["checks"])==p[5] and all(x["result"]=="passed" for x in e["checks"]) and e["sourceSha"]==PR361_PRIOR_SOURCE and e["githubRunId"]==str(PR361_PRIOR_RUN) and e["packagePair"]["pair"]==pair,"wrong actual #355 package consumer report")
        profiles=[load("profile-preservation-"+phase+".json") for phase in ("old","upgrade","rollback")]
        require(all(sum(v is True for v in x.values())==7 for x in profiles) and len({x["sessionSha256"] for x in profiles})==1,"wrong #355 profile preservation")
        windows=[load(n) for n in z.namelist() if n.startswith("window-identity-") and n.endswith(".json")]
        require(len(windows)==3 and len({x["initial"]["pid"] for x in windows})==3,"wrong actual prior #355 window identities")
        return {"artifact":info,"source":context,"checks":p[5],"candidateAsset":pair["candidateAsset"],"originalProducer":r["artifact"],"historicalOnly":True}
def strict_zip(slot,raw,info):
    _,_,name=SLOTS[slot];members={name,name+".sig","candidate.key.pub","config.json","source.json","pr-candidate-pair.json"}
    require(len(raw)==info["metadataSize"]<=LIMIT and sha(raw)==info["sha256"],"prior raw zip digest/size mismatch")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        rows=z.infolist();require(len(rows)==len(members) and set(z.namelist())==members and sum(r.file_size for r in rows)<=LIMIT,"unsafe prior archive member roster")
        require(all(not r.is_dir() and not stat.S_ISLNK(r.external_attr>>16) for r in rows) and z.testzip() is None,"prior archive CRC or symlink")
        return {n:z.read(n) for n in members}
def verify_files(slot,files):
    _,_,name=SLOTS[slot];pair=json.loads(files["pr-candidate-pair.json"]);source=json.loads(files["source.json"])
    p=producer(slot)
    context={"schemaVersion":1,"sourceSha":p["source"],"sourceTree":p["tree"],"baseSha":p["base"],"headSha":p["head"],"prNumber":PR,"job":"packaged-"+slot,"runId":str(p["run"]),"attempt":str(p["attempt"]),"oldVersion":"0.15.111","oldSourceSha":"12e765ef63790bd41900bcd0164e088ae2a8b520","oldReleaseTag":"fork-v0.15.111","candidateVersion":"0.15.112","channel":"unpublished-disposable-pr-candidate","releaseVerified":False,"stableUpdaterContinuity":False,"caseAdmitted":False}
    require(source=={**context,"platform":slot,"configDigest":sha(files["config.json"])},"prior exact source/config receipt")
    require(set(pair)==set(context)|{"platform","oldAsset","candidateAsset","signing"} and all(pair[k]==v for k,v in context.items()) and pair["platform"]==slot,"prior candidate pair identity")
    require(pair["candidateAsset"]=={"name":name,"bytes":len(files[name]),"sha256":sha(files[name]),"signatureSha256":sha(files[name+".sig"])},"prior installer/signature digest")
    require(pair["signing"]=={"oldStableSignatureVerified":True,"ephemeralCandidateSignatureVerified":True,"candidatePublicKeySha256":sha(files["candidate.key.pub"]),"candidateConfigSha256":sha(files["config.json"])},"prior ephemeral signature/config receipt")
    return pair

# Prior actual native jobs on the exact latest product candidate (no sealed
# executable was retained). These are historical product-PR regression
# receipts only, never fresh native results or frozen canonical admission.
NATIVE_RUN=WINDOWS_RUN
NATIVE_HEAD=WINDOWS_HEAD
NATIVE_SOURCE=WINDOWS_SOURCE
NATIVE_TREE=WINDOWS_TREE
NATIVE_BASE=WINDOWS_BASE
NATIVE_MARKERS=[('GE-APP-001', 'real fresh-profile WebView starts'), ('GE-REP-001', 'native folder picker opens actual checkout and Changes'), ('GE-GIT-001', 'real GUI Stage changes only index'), ('GE-GIT-001', 'real GUI Unstage preserves working file and HEAD'), ('GE-GIT-001', 'real GUI Commit writes only exact staged tree, parent and message'), ('GE-GIT-004', 'actual stash confirmation cancel keeps tracked content; Stash creates exact object and restores HEAD file'), ('GE-GIT-004', 'actual Apply restores tracked content and keeps exact stash object'), ('GE-GIT-004', 'actual tracked Discard cancel preserves content and confirm restores exact HEAD without touching stash'), ('GE-GIT-004', 'actual Pop restores exact content and removes only intended stash'), ('GE-WT-001', 'real GUI creates worktree on exact branch, opens exact checkout tab'), ('GE-WT-002', 'real dirty linked-worktree preview cancel preserves data; explicit force remove keeps main checkout and branch'), ('GE-WT-002', 'real clean linked-worktree removal preserves primary checkout and branch; primary removal disabled'), ('GE-GIT-003', 'actual clean switch to exact retained branch and back; same-head checkout preserved'), ('GE-GIT-003', 'actual dirty branch switch cancel keeps exact tracked bytes, branch, HEAD and index; no stash'), ('GE-GIT-003', 'actual explicit Bring changes switches same-head branch and back without dropping/stashing tracked bytes'), ('GE-GIT-002', 'actual GUI Fetch changes exact remote-tracking ref only'), ('GE-GIT-002', 'actual GUI fast-forward Pull reaches exact remote SHA and preserves unrelated file'), ('GE-GIT-002', 'actual GUI Push updates only isolated remote branch to exact local commit'), ('GE-GIT-002', 'actual dirty Pull cancellation preserves HEAD index uncommitted file and no stash')]
NATIVE_PINS={
 "linux":{"jobId":161446467137,"artifactId":18015547113,"metadataSize":1412850,"sha256":"3b3ec92f8eab849cadfd9cde69891d4521664734db91ad4c0d2cdf8f92037185","reportSha256":"1ddd18ddeae0b4867bb6673efcffeb3dabcfe09539598338df27d4291091ddff","members":42,"jobHash":"e013b12d51bb243e988b8e410c49da2c1479bacb4d945aaa3b6892c508823021","step":"Actual Tauri GUI + native folder picker and isolated Git index"},
 "windows":{"jobId":161446467150,"artifactId":18015992975,"metadataSize":1228383,"sha256":"7aead002528d2571600db2fe872e7ea07b2fdc0a01eda8c850df92b468a1d617","reportSha256":"7c0130c11e0c412380cb917de7334e50dbcb5383fc7f2b910c8bc2ea3cced64c","members":43,"jobHash":"f3ac38db6d1a4fc4bd6337ae390dcdd2a8cd9b99c7fd538f97aedebc4ffc66d1","step":"Actual WebView2 GUI plus isolated Git index"},
 "macos":{"jobId":161446467085,"artifactId":18016338100,"metadataSize":1831077,"sha256":"25557fa8256a13ac7ffa905980899dd8136a004f8dbe2c04be11d6f0d69f5852","reportSha256":{"fresh":"9de38fa222f96f480c7b7bde0148c9e217cf5b3c0a5ee7b1acb225a3d3349ffd","seeded":"e3868115eeb84a75792248273529da83424c084b6c6e49f85536019789b00334"},"members":45,"jobHash":"86d50d24f831c0455ae43d1faea4a8ab3020a6e209b125557850380f4cda3c2f","step":"Actual WKWebView GUI with isolated fixture and Git index"},
}

NATIVE_MAC_MARKERS={'fresh': [('GE-APP-001', 'real isolated fresh-profile WKWebView starts')], 'seeded': [('GE-REP-001', 'real Repositories card opens seeded local checkout'), ('GE-GIT-001', 'real macOS GUI Stage changes only index'), ('GE-GIT-001', 'real macOS GUI Unstage preserves working file and HEAD'), ('GE-GIT-001', 'real GUI Commit writes only exact staged tree, parent and message'), ('GE-GIT-004', 'actual stash confirmation cancel keeps tracked content; Stash creates exact object and restores HEAD file'), ('GE-GIT-004', 'actual Apply restores tracked content and keeps exact stash object'), ('GE-GIT-004', 'actual tracked Discard cancel preserves content and confirm restores exact HEAD without touching stash'), ('GE-GIT-004', 'actual Pop restores exact content and removes only intended stash'), ('GE-WT-001', 'real GUI creates worktree on exact branch, opens exact checkout tab'), ('GE-WT-002', 'real dirty linked-worktree preview cancel preserves data; explicit force remove keeps main checkout and branch'), ('GE-WT-002', 'real clean linked-worktree removal preserves primary checkout and branch; primary removal disabled'), ('GE-GIT-003', 'actual clean switch to exact retained branch and back; same-head checkout preserved'), ('GE-GIT-003', 'actual dirty branch switch cancel keeps exact tracked bytes, branch, HEAD and index; no stash'), ('GE-GIT-003', 'actual explicit Bring changes switches same-head branch and back without dropping/stashing tracked bytes'), ('GE-GIT-002', 'actual GUI Fetch changes exact remote-tracking ref only'), ('GE-GIT-002', 'actual GUI fast-forward Pull reaches exact remote SHA and preserves unrelated file'), ('GE-GIT-002', 'actual GUI Push updates only isolated remote branch to exact local commit'), ('GE-GIT-002', 'actual dirty Pull cancellation preserves HEAD index uncommitted file and no stash')]}
NATIVE_GATE_ORIGINAL=b"    # An unavailable/failed scope check never suppresses a native build.\n    if: ${{ always() && (needs.proof_scope.result != 'success' || needs.proof_scope.outputs.skip_native_build != 'true') }}"
NATIVE_GATE_REPIN=b"    # Ordinary failed scope still runs native; exact #355 re-pin failure blocks the run without redundant builds.\n    if: ${{ always() && (!(github.event_name == 'pull_request' && github.event.pull_request.number == 355 && github.event.pull_request.head.ref == 'fix/app008-command-palette-focus-return' && github.event.pull_request.base.sha == '84d6c16ebbbcd5b8db42c2984d3f0426ce257152') || needs.proof_scope.result == 'success') && (needs.proof_scope.result != 'success' || needs.proof_scope.outputs.skip_native_build != 'true') }}"
NATIVE_GATE_REPIN_361=NATIVE_GATE_REPIN.replace(b"!(github.event_name == 'pull_request' && github.event.pull_request.number == 355 && github.event.pull_request.head.ref == 'fix/app008-command-palette-focus-return' && github.event.pull_request.base.sha == '84d6c16ebbbcd5b8db42c2984d3f0426ce257152') || needs.proof_scope.result ==",b"!(( github.event_name == 'pull_request' && github.event.pull_request.number == 355 && github.event.pull_request.head.ref == 'fix/app008-command-palette-focus-return' && github.event.pull_request.base.sha == '84d6c16ebbbcd5b8db42c2984d3f0426ce257152') || (github.event_name == 'pull_request' && github.event.pull_request.number == 361 && github.event.pull_request.head.ref == 'test/e2e-historical-native-two-ledger' && github.event.pull_request.base.sha == 'def4cfaa2b3bb49619be2dfc78d7d120d5e56a08')) || needs.proof_scope.result ==")
def native_job_section(workflow,slot):
    parts=workflow.replace("\r\n","\n").split("  native-"+slot+":\n")
    require(len(parts)==2,"missing or duplicate exact native workflow job")
    return re.split(r"^  [a-z-]+:\s*$",parts[1],maxsplit=1,flags=re.M)[0].encode()
def verified_native_recipe(previous,current,expected_hash,pr_num=PR):
    # Only the exact orchestration condition may differ. Native build and
    # runtime recipe must remain byte-identical after that one known change.
    require(sha(previous)==expected_hash and previous.count(NATIVE_GATE_ORIGINAL)==1,"prior native compile/runtime job recipe changed")
    gate=NATIVE_GATE_REPIN_361 if pr_num==PR361 else NATIVE_GATE_REPIN
    require(current.count(gate)==1 and NATIVE_GATE_ORIGINAL not in current,"exact failure-stop native gate missing")
    require(current.replace(gate,NATIVE_GATE_ORIGINAL)==previous,"current native compile/runtime job recipe changed")
def verify_native_archive(slot,raw,pin):
    require(len(raw)==pin["metadataSize"] and sha(raw)==pin["sha256"],"prior native archive digest/size mismatch")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=z.namelist();rows=z.infolist()
        require(len(names)==len(set(names))==pin["members"] and all(not stat.S_ISLNK(r.external_attr>>16) and not r.filename.startswith("/") and ".." not in pathlib.PurePosixPath(r.filename).parts for r in rows),"invalid native archive roster")
        require(sum(r.file_size for r in rows)<=64*1024*1024 and z.testzip() is None,"native raw CRC invalid")
        if slot=="macos":
            require(set(pin["reportSha256"])=={"fresh","seeded"},"missing exact split macOS report digest")
            reports=[]
            for phase in ("fresh","seeded"):
                report=z.read(f"native-{phase}-case-evidence.json")
                require(sha(report)==pin["reportSha256"][phase],"wrong exact split macOS report")
                e=json.loads(report)
                require(e["phase"]==phase and e["runtimeMacDataStoreIdentityApplied"] is True,"missing actual Mac DataStore identity")
                require(e["instrumentation"]==json.loads(z.read("test-instrumentation.json")) and e["instrumentation"]["sourceSha"]==NATIVE_SOURCE and e["instrumentation"]["existingPackageIdentitiesUnchanged"] is True,"macOS test instrumentation mismatch")
                reports.append((e,NATIVE_MAC_MARKERS[phase]))
        else:
            report=z.read("native-case-evidence.json")
            require(sha(report)==pin["reportSha256"],"wrong exact native raw report")
            reports=[(json.loads(report),NATIVE_MARKERS)]
    count=0
    for e,markers in reports:
        require(e["schemaVersion"]==1 and e["platform"]==slot and e["layer"]=="native" and e["githubRunId"]==str(NATIVE_RUN) and e["sourceSha"]==NATIVE_SOURCE and e["sourceTree"]==NATIVE_TREE and e["outcome"]=="subchecks-passed","wrong prior native report identity")
        identity=e["sourceIdentity"]
        require(identity["sourceSha"]==NATIVE_SOURCE and identity["sourceTree"]==NATIVE_TREE and identity["productEquivalent"] is False and identity["releaseVerified"] is False,"wrong product PR native identity")
        require([(r["id"],r["name"]) for r in e["checks"]]==markers and all(r["result"]=="passed" and isinstance(r["details"],dict) for r in e["checks"]),"incomplete prior native markers")
        count+=len(e["checks"])
    require(count==19,"incomplete prior native marker count")
    return {"checks":count,"reportSha256":pin["reportSha256"],"sourceSha":NATIVE_SOURCE,"sourceTree":NATIVE_TREE,"historicalOnly":True}
def verify_native_repin(env=os.environ,get=api.metadata_get,logs=api.read_upload_job_log):
    now=current("windows",env,native_repin=True)
    prior_receipt=prior_361_archive("native",get,logs) if now.get("prNumber")==PR361 else None
    require(set(NATIVE_PINS)=={"linux","windows","macos"},"all three original native proof pins required")
    ctx={"run":NATIVE_RUN,"attempt":1,"head":NATIVE_HEAD,"source":NATIVE_SOURCE}
    run=json.loads(get(f"actions/runs/{NATIVE_RUN}"));commit=json.loads(get("git/commits/"+NATIVE_SOURCE))
    require(run["id"]==NATIVE_RUN and run["run_attempt"]==1 and run["head_sha"]==NATIVE_HEAD and run["head_branch"]==BRANCH and run["event"]=="pull_request" and run["path"].split("@")[0]==WORKFLOW and run["repository"]["id"]==api.REPO_ID and run["head_repository"]["id"]==api.REPO_ID and run["status"]=="completed" and run["conclusion"]=="success","original product regression workflow not actually green")
    verify_prior_merge(commit,producer("windows"))
    # The independently authenticated merge has the exact tree of its
    # reachable head; the historical workflow bytes therefore come from that
    # immutable local head rather than a now-unreachable PR merge object.
    if prior_receipt is not None:
        previous_workflow=git("show",PR361_BASE+":"+WORKFLOW).decode()
    else:
        require(text("rev-parse",NATIVE_HEAD+"^{tree}")==NATIVE_TREE,"wrong reachable native producer tree")
        previous_workflow=git("show",NATIVE_HEAD+":"+WORKFLOW).decode()
    current_workflow=git("show","HEAD:"+WORKFLOW).decode()
    jobs=api.listed(get,f"actions/runs/{NATIVE_RUN}/attempts/1/jobs","jobs")
    artifacts=api.listed(get,f"actions/runs/{NATIVE_RUN}/artifacts","artifacts")
    results={}
    for slot,pin in NATIVE_PINS.items():
        previous_section=native_job_section(previous_workflow,slot)
        if prior_receipt is not None:
            require(previous_section.count(NATIVE_GATE_REPIN)==1,"wrong prior #355 exact native gate")
            previous_section=previous_section.replace(NATIVE_GATE_REPIN,NATIVE_GATE_ORIGINAL)
        verified_native_recipe(previous_section,native_job_section(current_workflow,slot),pin["jobHash"],now.get("prNumber",PR))
        job=api.exact_one(jobs,"native-"+slot,"native producer/consumer")
        require(job["id"]==pin["jobId"],"wrong exact prior native job")
        api.validate_job(job,"native-"+slot,ctx,success=True)
        actual=api.exact_one(job["steps"],pin["step"],"real native consumer")
        require(actual["status"]=="completed" and actual["conclusion"]=="success","prior actual native consumer not green")
        name=f"e2e-native-{slot}-{NATIVE_RUN}-attempt-1"
        info={k:pin[k] for k in ("artifactId","metadataSize","sha256")};info["name"]=name
        a=api.exact_one(artifacts,name,"native report archive")
        direct=json.loads(get(f"actions/artifacts/{info['artifactId']}"))
        require(api.validate_artifact(a,name,ctx)==api.validate_artifact(direct,name,ctx)==info and a["workflow_run"]["head_repository_id"]==direct["workflow_run"]["head_repository_id"]==api.REPO_ID,"wrong exact prior native artifact")
        upload(logs(f"actions/jobs/{job['id']}/logs"),name,info)
        raw=get(f"actions/artifacts/{info['artifactId']}/zip")
        results[slot]={"jobId":job["id"],"artifact":info,**verify_native_archive(slot,raw,pin)}
    if prior_receipt is not None:require(prior_receipt["historicalResults"]==results,"prior #355 native receipt differs from independently verified original raw")
    return {**({"priorConsumer":prior_receipt} if prior_receipt is not None else {}),"schemaVersion":1,"scope":"exact product-PR native re-pin; original actual three-platform native results retained, no fresh native test or build and no canonical/frozen credit","originalRun":NATIVE_RUN,"originalHead":NATIVE_HEAD,"originalSource":NATIVE_SOURCE,"originalTree":NATIVE_TREE,"currentSource":now,"historicalResults":results,"freshNativeRun":False,"nativeCredit":False,"caseAdmitted":False,"releaseVerified":False}
def native_repin():
    proof=verify_native_repin()
    receipt=pathlib.Path(os.environ["RUNNER_TEMP"])/"ge-pr-native-repin.json"
    with receipt.open("x",encoding="utf8") as f:json.dump(proof,f,indent=2);f.write("\n")
    with pathlib.Path(os.environ["GITHUB_OUTPUT"]).open("a",encoding="utf8") as f:f.write("skip_native_build=true\n")
    print("Exact original native regression evidence retained; no new native execution or canonical credit")
def stage(slot):
    now=current(slot);pins=json.loads(pathlib.Path(PINS).read_bytes());info=pin_for(slot,pins)
    prior_consumer=prior_361_archive(slot) if now["prNumber"]==PR361 else None
    verify_metadata(slot,info)
    files=strict_zip(slot,api.metadata_get(f"actions/artifacts/{info['artifactId']}/zip"),info)
    pair=verify_files(slot,files)
    if prior_consumer is not None:require(prior_consumer["candidateAsset"]==pair["candidateAsset"] and prior_consumer["originalProducer"]==info,"original sealed package changed after verified #355 consumer")
    root=pathlib.Path(os.environ["RUNNER_TEMP"]).resolve()/"ge-pr-candidate-reuse"
    require(not root.exists() and not root.is_symlink(),"preexisting candidate reuse download")
    root.mkdir(mode=0o700)
    for n,data in files.items():
        with (root/n).open("xb") as f:f.write(data)
    p=producer(slot)
    proof={"schemaVersion":1,"policy":"app008-one-time-reviewed-test-only-package-reuse","producerRunId":p["run"],"producerAttempt":p["attempt"],"producerJobId":SLOTS[slot][0],"producerHeadSha":p["head"],"producerSourceSha":p["source"],"producerSourceTree":p["tree"],"artifact":info,"priorPairSha256":sha(files["pr-candidate-pair.json"]),"currentSource":now,"priorCandidateAsset":pair["candidateAsset"],"caseResultsReused":False,"releaseVerified":False,"stableUpdaterContinuity":False,"caseAdmitted":False}
    if prior_consumer is not None:proof["priorConsumer"]=prior_consumer
    (root/"reuse-provenance.json").write_text(json.dumps(proof,indent=2)+"\n")
    print("Authenticated prior candidate artifact; actual new isolated consumer and signature verification still required.")
if __name__=="__main__":
    require(len(sys.argv)==2,"invalid candidate reuse operation")
    event=json.loads(pathlib.Path(os.environ["GITHUB_EVENT_PATH"]).read_bytes()) if os.environ.get("GITHUB_EVENT_NAME")=="pull_request" else {}
    if event.get("pull_request",{}).get("head",{}).get("ref")=="test/e2e-current-mr-wt-diff-maintenance":
        spec=importlib.util.spec_from_file_location("post365_reuse",HERE/"e2e-post365-evidence-reuse.py");scoped=importlib.util.module_from_spec(spec);spec.loader.exec_module(scoped)
        if sys.argv[1]=="native-repin":scoped.native_repin()
        else:
            require(sys.argv[1] in SLOTS,"invalid candidate reuse slot");scoped.stage(sys.argv[1])
    elif event.get("pull_request",{}).get("head",{}).get("ref")=="test/e2e-historical-diagnostics-restart-maintenance":
        spec=importlib.util.spec_from_file_location("post363_reuse",HERE/"e2e-post363-evidence-reuse.py");scoped=importlib.util.module_from_spec(spec);spec.loader.exec_module(scoped)
        if sys.argv[1]=="native-repin":scoped.native_repin()
        else:
            require(sys.argv[1] in SLOTS,"invalid candidate reuse slot");scoped.stage(sys.argv[1])
    elif event.get("pull_request",{}).get("head",{}).get("ref")=="test/e2e-historical-ten-additional-layers":
        spec=importlib.util.spec_from_file_location("post362_reuse",HERE/"e2e-post362-evidence-reuse.py");scoped=importlib.util.module_from_spec(spec);spec.loader.exec_module(scoped)
        if sys.argv[1]=="native-repin":scoped.native_repin()
        else:
            require(sys.argv[1] in SLOTS,"invalid candidate reuse slot");scoped.stage(sys.argv[1])
    elif os.environ.get("GITHUB_REF")=="refs/pull/362/merge":
        spec=importlib.util.spec_from_file_location("pr362_reuse",HERE/"e2e-pr362-package-reuse.py");scoped=importlib.util.module_from_spec(spec);spec.loader.exec_module(scoped)
        if sys.argv[1]=="native-repin":scoped.native_repin()
        else:
            require(sys.argv[1] in SLOTS,"invalid candidate reuse slot");scoped.stage(sys.argv[1])
    elif sys.argv[1]=="native-repin":native_repin()
    else:
        require(sys.argv[1] in SLOTS,"invalid candidate reuse slot")
        stage(sys.argv[1])
