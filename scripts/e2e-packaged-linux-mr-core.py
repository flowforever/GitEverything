#!/usr/bin/python3 -I
"""Actual signed Linux MR route through genuine glab and private synthetic HTTPS.
No WebDriver, app rebuild, real account, provider write or broad Case admission."""
import importlib.util,json,os,pathlib,re,subprocess,sys,time
P=pathlib.Path
def load(name,p):
    s=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(s);sys.modules[name]=m;s.loader.exec_module(m);return m
f=load("private_forge","/mr-fixture.py" if __name__=="__main__" else P(__file__).with_name("e2e-packaged-linux-mr-fixture.py"))
def need(v,m):f.need(v,m)
def compact(v):return " ".join(v.split()) if isinstance(v,str) else ""
def mr_aggregate(v):
    # The frozen full-width PullRequestsPanel row emits title, exact IID,
    # optional compact pipeline metadata, author, state, wide pipeline,
    # relative time and target branch in this order. Only these exact synthetic
    # fixture values (including known sr-only labels) may compose a row name.
    name=compact(v)
    lead=re.escape(f.TITLE)+r" ! ?4"
    pipeline=r"(?:Pipeline: ?)?(?:Not available|—)"
    tail=r"(?: "+pipeline+r")?(?: (?:Author: ?)?@fixture-user Open(?: "+pipeline+r")? 1 year ago (?:Target branch: ?)?main)?"
    return re.fullmatch(lead+tail,name) is not None
def mr_row_matches(c,nodes,region):
    results=[];diagnostics={"ownedButtons":0,"aggregateExact":0,"titleLeaf":0,"iidLeaf":0,"bothLeaves":0,"matches":0,"classes":[]}
    for n in nodes:
        if not c.eligible(n,c.BUTTON,region,positive=("ENABLED","SENSITIVE")) or n.attrs.get("tag")!="button" or n.attrs.get("computed-role")!="button" or n.attrs.get("toolkit")!="WebKitGTK" or not c.ancestry_has(n,{"scroll pane"},{"FixtureRepo"}) or not c.ancestry_has(n,{"document web"},{"gitdesktop"}):continue
        diagnostics["ownedButtons"]+=1
        exact_name=mr_aggregate(n.name)
        same=[leaf for leaf in nodes if leaf.role in c.TEXT and leaf.pid==n.pid and leaf.executable==n.executable and c.same_descendant(n,leaf)]
        titles=[leaf for leaf in same if f.TITLE in {compact(v) for v in c.readonly_values(leaf)}]
        iids=[leaf for leaf in same if {compact(v) for v in c.readonly_values(leaf)}&{"!4","! 4"}]
        title=bool(titles);iid=bool(iids);pair=len(titles)==len(iids)==1 and titles[0]!=iids[0]
        diagnostics["aggregateExact"]+=int(exact_name);diagnostics["titleLeaf"]+=int(title);diagnostics["iidLeaf"]+=int(iid);diagnostics["bothLeaves"]+=int(pair)
        if len(diagnostics["classes"])<32:
            diagnostics["classes"].append({"role":n.role,"aggregateExact":exact_name,"titleLeafCount":len(titles),"iidLeafCount":len(iids),"sourceTitleAtStart":compact(n.name).startswith(f.TITLE+" "),"rect":list(n.rect)})
        # Exact combined native row name OR two distinct complete same-button
        # leaves. Ambiguous leaf identity fails, no ancestor click from title
        # alone or alternate coordinate fallback.
        if exact_name or pair:
            from dataclasses import asdict
            witness={"mode":"aggregate" if exact_name else "distinct-leaves","titleLeaf":asdict(titles[0]) if pair else None,"iidLeaf":asdict(iids[0]) if pair else None}
            results.append((n,witness))
    diagnostics["matches"]=len(results)
    return results,diagnostics
def preflight(root,repo):
    exe=P("/fixture-bin/glab")
    need(exe.resolve(strict=True)==exe and exe.is_file() and exe.stat().st_size==51294370 and f.sha(exe.read_bytes())=="ad3139346a5212d2270ccd16f8ef2a6119407291e29008edefd783a1fb4c31d1","exact genuine glab binary")
    env=os.environ
    need(env.get("GITLAB_HOST")==f.HOST and env.get("GITLAB_TOKEN")==f.TOKEN and env.get("SSL_CERT_FILE")==str(root/"forge-tls/ca.pem") and env.get("GLAB_CONFIG_DIR")==str(root/"glab-config") and env["PATH"].split(":")[0]=="/fixture-bin","foreign forge environment")
    def call(*args,include_stderr=False):
        p=subprocess.run([str(exe),*args],cwd=repo,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=20)
        if p.returncode!=0 or len(p.stdout)+len(p.stderr)>2*1024*1024:
            # This disposable CLI has only the literal synthetic credential.
            # Retain bounded categorical error, redact even that test token.
            text=(p.stdout+p.stderr).decode("utf8",errors="replace").replace(f.TOKEN,"<synthetic-redacted>")[:1000]
            f.write(P("/evidence")/"mr-preflight-diagnostic.json",{"command":args[:2],"exitCode":p.returncode,"diagnostic":text})
            raise ValueError("genuine private glab preflight failed")
        return p.stdout+p.stderr if include_stderr else p.stdout
    # The accepted peer socket must belong to this exact preflight process's
    # genuine glab child, never an arbitrary concurrently running CLI.
    identity=f.process_identity(os.getpid());f.write(root/"mr-preflight-owner.json",identity)
    ver=call("--version").decode()
    need(re.search(r"\b1\.105\.0\b",ver),"wrong actual glab CLI version")
    auth=call("auth","status","--hostname",f.HOST,include_stderr=True)
    need(b"fixture-user" in auth and f.HOST.encode() in auth,"genuine glab status did not validate exact synthetic identity")
    user=json.loads(call("api","--hostname",f.HOST,"user"));need(user["username"]=="fixture-user" and user["id"]==1,"wrong synthetic user")
    listing=json.loads(call("api","--hostname",f.HOST,"projects/team%2Fproject/merge_requests?state=opened&per_page=100"))
    need(isinstance(listing,list) and len(listing)==1 and listing[0]["iid"]==f.IID and listing[0]["web_url"]==f"https://{f.HOST}/{f.PROJECT}/-/merge_requests/4","genuine project MR list preflight did not return exact target")
    row=json.loads(call("api","--hostname",f.HOST,"projects/team%2Fproject/merge_requests/4/changes"))
    seed=f.read(root/"mr-seed.json")
    need(row["web_url"]==f"https://{f.HOST}/{f.PROJECT}/-/merge_requests/4" and row["sha"]==seed["head"] and row["diff_refs"]=={"base_sha":seed["base"],"start_sha":seed["base"],"head_sha":seed["head"]} and row["changes"][0]["diff"]==seed["hunk"],"genuine CLI exact source comparison")
    rows=[json.loads(s) for s in (root/"mr-requests.jsonl").read_text().splitlines()]
    need([r["path"] for r in rows][-3:]==["/api/v4/user","/api/v4/projects/team%2Fproject/merge_requests","/api/v4/projects/team%2Fproject/merge_requests/4/changes"] and sum(r["path"]=="/api/v4/user" for r in rows)>=2 and all(r["host"]==f.HOST and r["status"]==200 and r["socketOwner"]["kind"]=="preflight" and r["socketOwner"]["parent"]==identity for r in rows),"preflight exact local request chain")
    (root/"mr-preflight-owner.json").unlink()
    receipt={"binarySha256":f.sha(exe.read_bytes()),"realCli":True,"privateTls":True,"actualAuthStatus":True,"authOutputSha256":f.sha(auth),"projectListIdentity":True,"comparisonSha256":f.sha(json.dumps(row,sort_keys=True).encode()),"requestCount":len(rows)}
    f.write(root/"mr-preflight.json",receipt)
    f.write(P("/evidence")/"mr-preflight-proof.json",receipt)
def main():
    root,repo,profile=f.context()
    if sys.argv[1:]==["--seed"]:f.seed(root,repo,profile);return
    if sys.argv[1:]==["--preflight"]:preflight(root,repo);return
    dmod=load("release_ui","/ui-driver.py");adapter=load("signed_ax","/diff-ax.py");c=load("core_ax","/core-ax.py")
    if sys.argv[1:]==["--ready"]:
        d=dmod.ExternalUIDriver(os.environ["GE_UI_WINDOW_ID"],os.environ["GE_UI_PID"],os.environ["GE_UI_EXE"],"/evidence/startup","startup");ui=c.CoreAX(d,adapter,root=root,profile=profile)
        ui.wait_ready();f.write(d.evidence/"ready.json",{"scope":"actual owned AX startup; no OCR fallback","observation":ui.last});return
    need(not sys.argv[1:],"unexpected signed MR case args")
    ev=P("/evidence");seed=f.read(root/"mr-seed.json");pre=f.read(root/"mr-preflight.json");fixture=load("diff_fixture","/diff-fixture.py")
    f.write(ev/"mr-package.json",fixture.check_package_proof(root,ev))
    d=dmod.ExternalUIDriver.from_env();ui=c.CoreAX(d,adapter,root=root,profile=profile)
    need(d.pid==int(os.environ["GE_UI_PGID"]) and os.getpgid(d.pid)==d.pid and f.sha(P(d.exe).read_bytes())=="47e08607dd50a4f41efc673ecde99a35e0d98081be50166fc5f60efaf0e140b9","actual signed app owner/process")
    start=(P("/proc")/str(d.pid)/"stat").read_text().rsplit(")",1)[1].split()[19]
    def assert_git():
        need(f.snapshot(repo)==seed["git"] and f.git(repo,"show",seed["base"]+":"+f.FILE)==f.OLD and f.git(repo,"show",seed["head"]+":"+f.FILE)==f.NEW,"actual signed MR navigation mutated Git")
        d.verify()
    def request_rows():
        return [json.loads(x) for x in (root/"mr-requests.jsonl").read_text().splitlines()][pre["requestCount"]:]
    def owners(row):
        o=row["socketOwner"];child=o["client"];parent=o["parent"]
        return o["kind"]=="signed-app" and child["ppid"]==parent["pid"]==d.pid and parent["pgid"]==d.pid and parent["start"]==start and parent["exe"]==str(d.exe) and child["exe"]=="/fixture-bin/glab" and child["pid"]!=d.pid and o["server"]==["127.0.0.1",443] and o["peer"][0]=="127.0.0.1" and o["inode"].isdigit() and bool(o["fds"])
    def assert_fixture_identity():
        assert_git()
        detail="/api/v4/projects/team%2Fproject/merge_requests/4/changes"
        status,response=f.respond(seed,f.HOST,"GET",detail,True)
        expected_reply=f.sha(json.dumps(response,separators=(",",":")).encode())
        need(status==200,"exact synthetic MR fixture response invalid")
        # Actual selected tab precedes asynchronous provider detail/user fetch.
        # Poll exact owned request evidence, not arbitrary delays or a retry click.
        deadline=time.monotonic()+45
        while True:
            d.verify()
            try:rows=request_rows()
            except json.JSONDecodeError:rows=[]
            detail_ok=any(r["host"]==f.HOST and r["method"]=="GET" and r["path"] in (detail,"/api/v4/projects/1/merge_requests/4/changes") and r["status"]==200 and r["replySha256"]==expected_reply and owners(r) for r in rows)
            user_ok=any(r["path"]=="/api/v4/user" and r["status"]==200 and owners(r) for r in rows)
            if detail_ok and user_ok:break
            need(time.monotonic()<deadline,"actual app-child genuine glab exact MR/user requests missing")
            time.sleep(.2)
        need(all(r["host"]==f.HOST and r["method"] in ("GET","POST") and (r["method"]!="POST" or r["path"]=="/api/graphql") and "/team%2fother/" not in r["path"].lower() and "/projects/2/" not in r["path"] for r in rows),"foreign or mutating Forge route")
    tab=c.work_document_tab_id([f.HOST,f.PROJECT,f.IID]);section=({"navigation","landmark","panel","section"},{"Review sections"});doc=({"page tab list"},{"Work documents"})
    def mr_tab():
        ui.control_by_id(tab,"tab",ui.navigation_region(),positive=("SELECTED",),ancestor=doc)
        n=ui.events[-1]["node"];need(n["attrs"]["id"]==tab and n["states"]["SELECTED"] is True and n["name"],"MR accessible tab identity")
        return n["name"]
    def exact_readonly(text):
        tab_name=mr_tab()
        def search():
            nodes=ui.ax.scan(None,c.TEXT,text_only=True)
            return [n for n in nodes if text in c.readonly_values(n) and c.ancestry_has(n,{"scroll pane","panel"},{tab_name})]
        return ui._act(search,text)
    try:
        assert_git();ui.open_repositories();ui.expect_repositories_surface();ui.repo_card("FixtureRepo")
        ui.control("Merge Requests",c.TABS,click=True);ui.control("Merge Requests",c.TABS,positive=("SELECTED",));ui._active_repo()
        # WebKit may flatten the two child spans into a button accessible name
        # or expose Text only through the interface. Both paths use the same exact
        # selected native Repo and source-declared remote row button.
        last_witness=[]
        def target():
            nodes=c.merge_observed_nodes(ui.ax.scan(None,c.BUTTON|c.TEXT),ui.ax.scan(None,c.TEXT,text_only=True))
            w,h=d.geometry()
            found,diag=mr_row_matches(c,nodes,(0,0,w,h))
            f.write(ev/"mr-row-locator-diagnostics.json",diag)
            need(len(found)<=1,"ambiguous exact selected repository MR row")
            if not found:return []
            node,witness=found[0]
            if last_witness:need(last_witness[0]==witness,"exact MR row witness changed before native click")
            else:last_witness.append(witness)
            return [node]
        ui._act(target,"exact signed repository MR title/IID",click=True)
        need(len(last_witness)==1,"missing exact MR row identity witness")
        ui.events[-1]["selectorWitness"]=last_witness[0]
        mr_tab();assert_fixture_identity()
        result=c.mr_diff_path(ui,mr_identity=[f.HOST,f.PROJECT,f.IID],filename=f.FILE,old_token=f.OLD,new_token=f.NEW,assert_fixture_identity=assert_fixture_identity)
        need(result["exactPath"]==f.FILE and result["ocrFallback"] is False and len(result["observations"])==2,"actual exact source diff missing")
        for o,token in zip(result["observations"],(f.OLD,f.NEW)):
            n=o["node"];need(token in n["text"] and not n["states"]["EDITABLE"] and any(ancestor[1]=="Diff of "+f.FILE for ancestor in n["ancestry"]),"exact diff source leaf scope missing")
        mr_tab();assert_fixture_identity()
        ui.control("Review",c.BUTTON,ui.navigation_region(),click=True,ancestor=section)
        ui.control("Review",c.BUTTON,ui.navigation_region(),positive=("PRESSED",),ancestor=section)
        mr_tab();ui.control("Quick Run",{"heading"})
        # Source ReviewQuickRun renders the exact MR number, changed-file count,
        # and forge HEAD prefix, not a locally guessed current branch.
        review="Review 4 · 1 Changed files · HEAD "+seed["head"][:8]
        exact_readonly(review);mr_tab();assert_fixture_identity()
        rows=request_rows();need(any(owners(r) and r["path"].endswith("/merge_requests/4/changes") and r["status"]==200 for r in rows),"actual read-only app provider comparison absent")
        f.write(ev/"mr-core-native.json",{"scope":"actual signed local HTTPS synthetic forge MR core only","identity":[f.HOST,f.PROJECT,f.IID],"base":seed["base"],"head":seed["head"],"actualDiff":result,"preflight":pre,"sourceHunk":seed["hunk"],"sourceOldSha256":seed["oldSha256"],"sourceNewSha256":seed["newSha256"],"gitBefore":seed["git"],"gitAfter":f.snapshot(repo),"actualRequests":rows,"reviewHeadProof":review,"noRealAccount":True,"noProviderWrite":True,"caseAdmitted":False})
        ui.record("GE-MR-001","actual signed private Forge MR open exact host/repository/IID",{"partialCase":True,"raw":"mr-core-native.json"})
        ui.record("GE-DIF-001","actual signed MR Changes exact private Forge head and source line content",{"partialCase":True,"raw":"mr-core-native.json"})
        ui.record("GE-MR-008","actual signed Review entry retains exact MR and head scope, no external provider action",{"partialCase":True,"raw":"mr-core-native.json"})
    finally:
        f.write(ev/"mr-ax-observations.json",ui.events)
        f.write(ev/"mr-forge-journal.json",request_rows())
if __name__=="__main__":main()
