"""Exact grouped signed Windows source gate, independent of frozen admission."""
import hashlib,importlib.util,json,os,pathlib,subprocess,types
P=pathlib.Path;ROOT=P(__file__).resolve().parent.parent
BASE="ad64c9ea06b4367b54e7a03f44b5321f786b0c23";TREE="37c7e83475abf9e9e1324a6e89a16d7c5fceddec"
FROZEN="12e765ef63790bd41900bcd0164e088ae2a8b520";FROZEN_TREE="bdaa0a50a89c8b4f76e02c0655bef056438c1043"
ORIGINAL_GROUP="78e514b537af82cb138367b7b47f9eb316ecb926";ORIGINAL_GROUP_TREE="f623091a78388cb103bce9fb864d7b84d1b541cd"
V2_GROUP="ac1b8959baabb79b056101d26025bb1e910249f2";V2_GROUP_TREE="8ea9bbf110434dec6cf2f4789b4fef3960fccf6f"
PREVIOUS_GROUP="9bd33809e4627bb8c410c8f06a96d9363429800f";PREVIOUS_GROUP_TREE="f6db9370f2b055c0676cd7a7cc0e06f2cecabb85"
V4_GROUP="2559cdeffdd794dfb0de5bacf937e28f67a40d48";V4_GROUP_TREE="1818726708afb9fa5c8730e8c2e38cdd5a66f1db"
DIAGNOSTIC_PARENT="07a16fdffd7d19274e45f70b1c09312da576660b";DIAGNOSTIC_TREE="22055b8b54fa4510d56e4b690da349a240e75913"
FINAL_DIAGNOSTIC_PARENT="e63557524b97920dc447b32584f7d5f2588486e5";FINAL_DIAGNOSTIC_TREE="71173483380e2fda24148e2f1a0f8f7530e61108"
AGENT_PARENT="c29a682e6cd109860337415773490ee91fe93309";AGENT_PARENT_TREE="43366eeb0e3254da25649e3db5e0ffd7a013c1e2"
COMPOSER_PARENT="c8514ac53998cda8ab67c85e80751cdafa9f968f";COMPOSER_PARENT_TREE="61af084838b80b5397b11f96a0e486c531249dbb"
SELF="scripts/e2e-signed-windows-core-matrix-scope.py"
PREVIOUS_RECOVERY=['scripts/e2e-packaged-windows-ui.ps1', 'scripts/e2e-signed-windows-agent.ps1', 'scripts/e2e-signed-windows-agent.test.py', 'scripts/e2e-signed-windows-core-matrix-scope.py', 'scripts/e2e-signed-windows-core-matrix-scope.test.py', 'scripts/e2e-signed-windows-mr-fixture.py', 'scripts/e2e-signed-windows-mr-orchestration.ps1', 'scripts/e2e-signed-windows-mr.test.py', 'scripts/e2e-signed-windows-worktree.ps1', 'scripts/e2e-signed-windows-worktree.py', 'scripts/e2e-signed-windows-worktree.test.py', 'test/e2e/native/fixtures/signed-windows-agent-fixture.cs']
V3_RECOVERY=['scripts/e2e-packaged-windows-ui.ps1', 'scripts/e2e-signed-windows-agent.ps1', 'scripts/e2e-signed-windows-agent.test.py', 'scripts/e2e-signed-windows-core-matrix-scope.py', 'scripts/e2e-signed-windows-core-matrix-scope.test.py', 'scripts/e2e-signed-windows-mr-orchestration.ps1', 'scripts/e2e-signed-windows-mr-receipt.py', 'scripts/e2e-signed-windows-mr.test.py', 'scripts/e2e-signed-windows-worktree.ps1', 'scripts/e2e-signed-windows-worktree.test.py']
RECOVERY=['.github/workflows/e2e-regression.yml', 'scripts/e2e-packaged-external-native-proof.test.py', 'scripts/e2e-packaged-pilot-artifacts.test.py', 'scripts/e2e-packaged-windows-ui.ps1', 'scripts/e2e-signed-windows-agent.ps1', 'scripts/e2e-signed-windows-agent.py', 'scripts/e2e-signed-windows-agent.test.py', 'scripts/e2e-signed-windows-core-matrix-scope.py', 'scripts/e2e-signed-windows-core-matrix-scope.test.py', 'scripts/e2e-signed-windows-worktree.ps1', 'scripts/e2e-signed-windows-worktree.py', 'scripts/e2e-signed-windows-worktree.test.py', 'test/e2e/native/fixtures/signed-windows-agent-fixture.cs']
DIAGNOSTIC_RECOVERY=["scripts/"+name for name in ("e2e-packaged-windows-ui.ps1","e2e-signed-windows-agent.ps1","e2e-signed-windows-agent.test.py","e2e-signed-windows-worktree.ps1","e2e-signed-windows-worktree.test.py","e2e-signed-windows-core-matrix-scope.py","e2e-signed-windows-core-matrix-scope.test.py")]
SCENARIOS=("core-agent-session",)
AGENT_RECOVERY={".github/workflows/e2e-regression.yml",SELF,"scripts/e2e-packaged-windows-ui.ps1","scripts/e2e-signed-windows-agent.ps1","scripts/e2e-signed-windows-agent.py","scripts/e2e-signed-windows-agent.test.py","scripts/e2e-signed-windows-worktree.test.py","scripts/e2e-packaged-external-native-proof.test.py","scripts/e2e-packaged-pilot-artifacts.test.py","scripts/e2e-signed-windows-core-matrix-scope.test.py"}
COMPOSER_RECOVERY={SELF,"scripts/e2e-signed-windows-agent.ps1","scripts/e2e-signed-windows-agent.py","scripts/e2e-signed-windows-agent.test.py","scripts/e2e-signed-windows-core-matrix-scope.test.py"}
CREATION_RECOVERY={SELF,"scripts/e2e-signed-windows-agent.ps1","scripts/e2e-signed-windows-agent.py","scripts/e2e-signed-windows-agent.test.py","scripts/e2e-signed-windows-core-matrix-scope.test.py"}
PINS={
    '.github/workflows/e2e-regression.yml': '85c620317cb7f47482c6479ec648b48bc7de61ed8f6cc5faf6373da38e1cdc46',
    'scripts/e2e-packaged-external-native-proof.test.py': '80e6c2d829824dcef38a30d4ab298c19396e74a2bf9bb76d86d72347c58c8f78',
    'scripts/e2e-packaged-linux-mr-fixture.py': 'deffa8519a4f3198889bc5733e2d45caff45c5c74203f6e8fb819e99b74f2d69',
    'scripts/e2e-packaged-pilot-artifacts.test.py': 'c409a56e2c8eeb5dfa5c23dd4dbfa679606a08fb8168c7e456aa8d823e4e4ab9',
    'scripts/e2e-packaged-pilot-dispatch.py': 'be3c2f0faf94df112a18fe199693d9db2cf816a07abbe4356b3c8dc45ee66e5b',
    'scripts/e2e-packaged-windows-ui.ps1': 'aa8add36584d355bdc47e13142bb0283506830bf5e033ea3fd99f17866e421e3',
    'scripts/e2e-signed-windows-agent.ps1': '6ac6109ede1e9d3be5044d05729d6be87b3651de4e7b289e8e2692f110038fb7',
    'scripts/e2e-signed-windows-agent.py': '0390f12a18e8f3f26ae1bf2b42542a1a9a09fde1464a6efa862ab06fe98c175a',
    'scripts/e2e-signed-windows-agent.test.py': 'f2b31e21eeb1af8346496d7f9bd0340cb9fc1c10c79a7fcb90baa1b9679a00ee',
    'scripts/e2e-signed-windows-core-matrix-scope.test.py': 'e1df7bfd6c7e1eb054de00b2ce1678a46aff7df833c1e9841d57b1a6588dd790',
    'scripts/e2e-signed-windows-mr-fixture.py': 'fd1018382b18aa15b1dbb4c67ebbe4f769666d8a42e48b4103c7a29ecc8a2fc3',
    'scripts/e2e-signed-windows-mr-kernel-owner.py': '273d5697defeb13379039b7d8972c3d1676cf411475d8a5865b33aaab974622d',
    'scripts/e2e-signed-windows-mr-native-actions.ps1': '1dc2b10ca20c6beb7011df98bfc3aaa51b89b215cf82f4b64a4f77eaef5e100f',
    'scripts/e2e-signed-windows-mr-orchestration.ps1': '8a452140565a53bc277db9fab2becac48a62e6acd0efe832911a23d97f38852d',
    'scripts/e2e-signed-windows-mr-receipt.py': '58b99ce6651844e42d0a1f9dd10536eebeff6c999834d35824dee6a59ee5f9e2',
    'scripts/e2e-signed-windows-mr.test.py': '5f7e5df06d4deec048857429c0dcc69912d714481bd116a1e5f71210c5c45c33',
    'scripts/e2e-signed-windows-worktree.ps1': '634c9068486506c2b596eaf78da1293e9ea9c3fa02516d7a29afc84fe5b57ae3',
    'scripts/e2e-signed-windows-worktree.py': '61e68b27a6eada387e38fed2cfb655ddb1d2dc947ecb547eca7c54c7bc6deaf9',
    'scripts/e2e-signed-windows-worktree.test.py': '6a6c774bd70e5640c6cb217787000220f318b17c521920d6ec29b756964d23e9',
    'test/e2e/native/fixtures/signed-windows-agent-fixture.cs': 'b02f4897f14aa7473eb7a6c81429d7b9c7e6cab8abdd80f284da407840543fa8',
}
RETAINED={
    '.node-version': '68ca3fba3b7e864770cb61aeb306d4bd4354b68ab4dd38450860c5d823e42a53',
    'docs/quality/baseline/manifest.json': '3e3d30519c616a68e8af5a5a6d49159faa900432b629ca7c4e1b823188471a8f',
    'scripts/e2e-native-build-shadow-artifacts.py': '8f0a8253861003c1692c211029bbaa675d84e72c5f7a72f71d5d972a8d314080',
    'scripts/e2e-offline-updater-signatures.py': '4a5f7279df2b41da2015712b9262c5c431e3d2e3055721e6b9c7c7bb08dc9d88',
    'scripts/e2e-packaged-external-native-proof.py': '17ed4ef065ffb6cdb44dcd64918ce17eade0033576a402ccc6a57ba101a5189c',
    'scripts/e2e-packaged-pilot-artifacts.py': 'f89eac6a07c1ba61eaecfda8313d75066a95203b0959a51bea7f67da7d6b8b7c',
    'scripts/e2e-packaged-signature-proof.py': '874a0574762f10c7851ed3ebdb32748b30f793148dfb066ab2b94ea4497ab5a2',
    'scripts/e2e-packaged-ui-driver.py': '913f9378f0f215eeb3a3d8abb8f0db4e13e038401c55aba4ca6d4de589b95e59',
    'scripts/e2e-renderer-shadow-artifacts.py': '09483e84ddd0994c3505c5903e0776b44225f8bd693127c61eb143b5bca3fa76',
    'scripts/e2e-signed-windows-index-commit-scope.py': 'e921db42fce0c9ee4217081dd3442d28b841ad0d8f7c3ca7f2e04632e47fe3bb',
    'scripts/e2e-signed-winmac-open-restart-proof.py': '94706e3a73647dec222ae0f821bcbc5becee62a512623c18f75c445a2266395e',
    'scripts/e2e-source-identity.mjs': '7fb42754152790ad916e76c0214eb48657beb5a6a01b285c4582ba525664a8a4',
    'test/e2e/catalog/assertions.json': '7076158e3f933988de3f73a53833220db581d9cf0d1a02437d2f9dccc18a4e87',
    'test/e2e/catalog/cases.json': '0d4197c56256f4ff57ab670add1c2a8eb63e88be93eca5e9fe87901c7c24351a',
    'test/e2e/catalog/renderer-assertions.json': '506ecd49a5835c3ce6f3f9c9003304716cbc6341bbe79bfff3ee037f8f4c3dfe',
    'test/e2e/packaged/fork-updater-public-key.b64': '804874b40a7e36035f442a28f355f5a8bd7e5fc1c14083b5c40bfc40232a4d91',
    'test/e2e/packaged/releases.json': '7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7',
}
PRODUCT={
    'src-tauri/src/agent.rs': '7913dba9d2425abd1052d3344a5d0a566c45a05cdf26b8cd6eb79cced7ca525d',
    'src-tauri/src/codex_live.rs': '0da7bd58f0bdc287575bf8ad2d289657349c62941a5299ee5c3ed34bc791bac4',
    'src/components/relative-time.tsx': 'df397cb014f92861b613d7204c7b4be0c15c93ef2d35a27efe579d6979343366',
    'src/features/conversations/ConversationListPanel.tsx': '24bf8bcc6fe4f4d0ca6b819cc847b09107c7d122e152b11f2fb28c77f657fa1a',
    'src/features/diff/DiffSurface.tsx': 'bd3a844c2775b810ed991e451c857e4af0e54f32d85090c4077715042e84362e',
    'src/features/mywork/WorkDocumentBar.tsx': 'f4527b7b0b78557b3778f19083df9cc140f86a90d2df2fff1c9c90ebf8bbe640',
    'src/features/mywork/WorkItemMetadata.tsx': '5c2e57b2d006ee882bbf2b364d833628624d1bb3023a3dfa8ffb339a987cd248',
    'src/features/mywork/WorkMrStatuses.tsx': 'b98477f58716dab477be49ae7521925f9661704e4d7e9df1683af7cb45f93e8e',
    'src/features/pulls/PullRequestsPanel.tsx': '49f1fb3ca5a822aa343d3a8e0452631a04d6751c5a14632b5a5edbe5fd038500',
    'src/features/pulls/RemotePrView.tsx': '3265d7391e1db85f912b1540d85787dc5d8ecbf6522a6dc932f8d46ee7752950',
    'src/features/pulls/ReviewQuickRun.tsx': 'ae922a3d125ecc4172c56651e7a05b202704f368750beb1686eb912b5f283285',
    'src/features/repository/AllWorktreesPage.tsx': 'e24afd24d44f350d9f068f88f000b3c28757d319fc72f6ff9b04840a7d4e7ba4',
    'src/features/repository/RepoList.tsx': 'd104d8409c88ec1ffd930efa10f41257981063032b0fd83ab82814c961cde131',
    'src/features/repository/RepoWorkbenchTabs.tsx': '77b331ccf287821724a8a9f9935d6787622dfa01f4bd5ae22119abe201cc4e03',
    'src/features/repository/RepoWorktreesPage.tsx': 'b38eda10df5a2f2cd8314e333b270f0dd325e48f30eeabb4fb5a3d62b77f12b7',
    'src/features/repository/repo-workbench.css': '24bf5ef97991e950b4782558783e269a0c397ca6209d5ea32cdd0150791d39e2',
    'src/features/review-windows/ReviewDocumentPanels.tsx': '95b2f579440013b6c408c08126f82114059e8d5748c1b4137e3d6ac28da05d48',
    'src/features/sessions/SessionActivation.tsx': '439ec6eb5b69b3d793063df151e47e03ddecf338c951972bbbb4a503f10086c4',
    'src/features/sessions/SessionComposer.tsx': 'db647dd2ebc77b79bce43b0f1375693b0b53446538389910662b5ee547eb5f25',
    'src/features/welcome/RecentWorktreesPanel.tsx': '831ea0959e272ea140967770715f6e7f12d0d687ad78f1fafda032a7d6e206f0',
    'src/lib/stores/work-documents.ts': '5efc62d891d4b244d71401a4d73d92bc73210aa2f34e8043300d62d6d1fd64cf',
}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def validate_paths(paths):need(len(paths)==len(set(paths)) and set(paths)==set(PINS)|{SELF},"wrong exact grouped test-only change cohort")
def validate_recovery(paths):need(len(paths)==len(set(paths)) and set(paths)==set(RECOVERY),"wrong exact failure-only correction cohort")
def verify_env(env,dispatch,event):
    ctx=dispatch.exact_dispatch(event,env)
    need(env.get("GITHUB_REPOSITORY_ID")=="1460836179","foreign repository identity")
    lane=env.get("GE_WIN_MATRIX_SCENARIO")
    need((env.get("RUNNER_OS")=="Linux" and lane is None) or (env.get("RUNNER_OS")=="Windows" and lane in SCENARIOS),"wrong exact grouped scope or scenario")
    need(env.get("GE_SIGNED_NATIVE_UI") is None,"unexpected action mode during exact source scope")
    return ctx
def verify(root,env):
    root=P(root).resolve(strict=True)
    def raw(*a):return subprocess.check_output(["git","-C",str(root),*a],timeout=30)
    def g(*a):return raw(*a).decode().strip()
    head=g("rev-parse","HEAD");tree=g("rev-parse","HEAD^{tree}")
    need(head==env.get("GITHUB_SHA") and g("show","-s","--format=%P","HEAD")==COMPOSER_PARENT and g("rev-parse",COMPOSER_PARENT+"^{tree}")==COMPOSER_PARENT_TREE and g("show","-s","--format=%P",COMPOSER_PARENT)==AGENT_PARENT and g("rev-parse",AGENT_PARENT+"^{tree}")==AGENT_PARENT_TREE and g("show","-s","--format=%P",AGENT_PARENT)==FINAL_DIAGNOSTIC_PARENT and g("rev-parse",FINAL_DIAGNOSTIC_PARENT+"^{tree}")==FINAL_DIAGNOSTIC_TREE and g("show","-s","--format=%P",FINAL_DIAGNOSTIC_PARENT)==DIAGNOSTIC_PARENT and g("rev-parse",DIAGNOSTIC_PARENT+"^{tree}")==DIAGNOSTIC_TREE and g("show","-s","--format=%P",DIAGNOSTIC_PARENT)==V4_GROUP and g("rev-parse",V4_GROUP+"^{tree}")==V4_GROUP_TREE and g("show","-s","--format=%P",V4_GROUP)==PREVIOUS_GROUP and g("rev-parse",PREVIOUS_GROUP+"^{tree}")==PREVIOUS_GROUP_TREE and g("show","-s","--format=%P",PREVIOUS_GROUP)==V2_GROUP and g("rev-parse",V2_GROUP+"^{tree}")==V2_GROUP_TREE and g("show","-s","--format=%P",V2_GROUP)==ORIGINAL_GROUP and g("rev-parse",ORIGINAL_GROUP+"^{tree}")==ORIGINAL_GROUP_TREE and g("show","-s","--format=%P",ORIGINAL_GROUP)==BASE and g("rev-parse",BASE+"^{tree}")==TREE and g("rev-parse",FROZEN+"^{tree}")==FROZEN_TREE,"wrong exact parent/released source identity")
    need(not g("status","--porcelain","--untracked-files=all"),"dirty grouped checkout")
    validate_paths(g("diff","--no-renames","--name-only",BASE,"HEAD").splitlines());validate_paths(g("diff","--no-renames","--name-only",BASE,PREVIOUS_GROUP).splitlines());validate_paths(g("diff","--no-renames","--name-only",BASE,ORIGINAL_GROUP).splitlines());need(set(g("diff","--no-renames","--name-only",ORIGINAL_GROUP,V2_GROUP).splitlines())==set(PREVIOUS_RECOVERY),"wrong prior recovery cohort");validate_paths(g("diff","--no-renames","--name-only",BASE,V2_GROUP).splitlines());need(set(g("diff","--no-renames","--name-only",V2_GROUP,PREVIOUS_GROUP).splitlines())==set(V3_RECOVERY),"wrong V3 recovery cohort");validate_recovery(g("diff","--no-renames","--name-only",PREVIOUS_GROUP,V4_GROUP).splitlines());validate_paths(g("diff","--no-renames","--name-only",BASE,V4_GROUP).splitlines());need(set(g("diff","--no-renames","--name-only",V4_GROUP,DIAGNOSTIC_PARENT).splitlines())==set(DIAGNOSTIC_RECOVERY) and set(g("diff","--no-renames","--name-only",DIAGNOSTIC_PARENT,FINAL_DIAGNOSTIC_PARENT).splitlines())=={SELF,"scripts/e2e-packaged-windows-ui.ps1","scripts/e2e-signed-windows-agent.test.py"} and set(g("diff","--no-renames","--name-only",FINAL_DIAGNOSTIC_PARENT,AGENT_PARENT).splitlines())==AGENT_RECOVERY and set(g("diff","--no-renames","--name-only",AGENT_PARENT,COMPOSER_PARENT).splitlines())==COMPOSER_RECOVERY and set(g("diff","--no-renames","--name-only",COMPOSER_PARENT,"HEAD").splitlines())==CREATION_RECOVERY,"wrong diagnostic recovery cohort");g("diff","--check",BASE,"HEAD")
    def match(actual,canonical):return actual==canonical or env.get("RUNNER_OS")=="Windows" and b"\r" not in canonical and actual==canonical.replace(b"\n",b"\r\n")
    # Before executing either imported gate, pin exact reviewed canonical source
    # and reject redirected paths. Then its native held-handle reader validates
    # all working bytes, including both imports, on the actual Windows runner.
    def module(label,name):
        p=root/name;canonical=raw("cat-file","blob",head+":"+name);digest=(PINS|RETAINED)[name]
        need(p.resolve(strict=True)==p and not p.is_symlink() and not getattr(p,"is_junction",lambda:False)() and match(p.read_bytes(),canonical) and hashlib.sha256(canonical).hexdigest()==digest,"wrong initial exact module "+name)
        m=types.ModuleType(label);m.__file__=str(p);exec(compile(canonical,str(p),"exec"),m.__dict__);return m
    old=module("exact_prior_handle_guard","scripts/e2e-signed-windows-index-commit-scope.py")
    dispatch=module("dispatch","scripts/e2e-packaged-pilot-dispatch.py")
    ctx=verify_env(env,dispatch,json.loads(P(env["GITHUB_EVENT_PATH"]).read_text()))
    need(ctx["source"]==head,"wrong actual dispatch source")
    for name in sorted(set(PINS)|set(RETAINED)|{SELF}):
        canonical=raw("cat-file","blob",head+":"+name);actual=old.regular(root,name)
        need(match(actual,canonical) and g("ls-tree",head,"--",name)=="100644 blob "+hashlib.sha1(b"blob "+str(len(canonical)).encode()+b"\0"+canonical).hexdigest()+"\t"+name,"wrong actual reviewed checked-out object "+name)
        if name in PINS:need(hashlib.sha256(canonical).hexdigest()==PINS[name],"reviewed changed file drift "+name)
        if name in RETAINED:need(hashlib.sha256(canonical).hexdigest()==RETAINED[name] and canonical==raw("cat-file","blob",BASE+":"+name),"reviewed retained file drift "+name)
    for name,digest in PRODUCT.items():
        need(hashlib.sha256(raw("show",head+":"+name)).hexdigest()==digest and hashlib.sha256(raw("show",FROZEN+":"+name)).hexdigest()==digest,"released product source changed "+name)
    need(g("rev-parse","HEAD:src")==g("rev-parse",BASE+":src") and all(p.startswith("src/test/") for p in g("diff","--no-renames","--name-only",FROZEN,BASE,"--","src").splitlines()) and g("rev-parse","HEAD:src-tauri")==g("rev-parse",BASE+":src-tauri")==g("rev-parse",FROZEN+":src-tauri"),"actual product source changed")
    return {"sourceSha":head,"sourceTree":tree,"parent":COMPOSER_PARENT,"parentTree":COMPOSER_PARENT_TREE,"originalBase":BASE,"originalBaseTree":TREE,"scenarios":list(SCENARIOS),"productBuild":False,"caseAdmitted":False,"baselineAdmission":False}
if __name__=="__main__":print(json.dumps(verify(ROOT,os.environ),indent=2))
