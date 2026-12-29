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
def merge_exact_native_scans(primary,text):
    # Preserve duplicates from one native scan; enrich only a single stable
    # identity across two read-only projections, never collapse ambiguity.
    from collections import defaultdict
    def key(n):return (n.name,n.role,n.pid,n.executable,n.rect,n.ancestry)
    first=defaultdict(list);second=defaultdict(list)
    for n in primary:first[key(n)].append(n)
    for n in text:second[key(n)].append(n)
    out=[]
    for k in dict.fromkeys([*first,*second]):
        a,b=first[k],second[k]
        if len(a)==len(b)==1 and a[0].attrs==b[0].attrs and a[0].states==b[0].states:
            out.append(b[0])
        elif not a or not b:
            out.extend(a or b)
        elif len(a)>1 or len(b)>1:
            # Keep the maximum native multiplicity and retain any distinct
            # observation not represented by the longer original scan.
            majority,minority=(a,b) if len(a)>=len(b) else (b,a)
            out.extend(majority)
            for n in minority:
                if n not in majority:out.append(n)
        else:out.extend(a+b)
    return out
def mr_file_nodes(c,nodes,owner,filename,positive,region):
    need(filename==f.FILE,"exact immutable fixture filename")
    def scope(n):return c.ancestry_has(n,{"document web"},{"gitdesktop"}) and c.ancestry_has(n,{"scroll pane"},{owner}) and c.ancestry_has(n,{"landmark"},{"File list"})
    trees=[n for n in nodes if n.name=="Changed files" and c.eligible(n,{n.role}) and scope(n) and n.attrs.get("tag")=="div" and n.attrs.get("xml-roles")=="tree" and n.attrs.get("computed-role") in {"tree","generic"} and n.attrs.get("toolkit")=="WebKitGTK"]
    need(len(trees)<=1,"ambiguous exact MR file tree")
    if not trees:return []
    tree=trees[0];result=[]
    for n in nodes:
        if not (c.eligible(n,{n.role},region=region,positive=positive) and n.pid==tree.pid and n.executable==tree.executable and c.same_descendant(tree,n) and scope(n) and not any(x[1] in {"Local Changes","Local changed files","Local Changes (1)"} for x in n.ancestry)):continue
        a=n.attrs
        if a.get("tag")!="button" or a.get("xml-roles")!="treeitem" or a.get("toolkit")!="WebKitGTK":continue
        if (n.role,a.get("computed-role"))==("button","button") and (tree.role,tree.attrs.get("computed-role"))==("section","generic") and n.ancestry==tree.ancestry+((tree.role,tree.name),("section","")) and n.name==filename+"\n\n1 line added, 1 line deleted":
            result.append(n);continue
        if a.get("computed-role") not in {"treeitem","generic"} or n.role not in c.TREEITEM|c.BUTTON:continue
        leaves=[k for k in nodes if k.pid==n.pid and k.executable==n.executable and k.role in c.TEXT and c.same_descendant(n,k) and filename in c.readonly_values(k)]
        if filename in c.readonly_values(n) or len(leaves)==1:result.append(n)
    return result
def mr_token_nodes(c,nodes,owner,filename,tokens,region):
    # Exact DiffSurface source group named "Diff of <path>" within the
    # already selected MR document. No group rectangle assumption (long
    # virtualized groups may extend below viewport); every leaf is visible
    # in the verified native window and has exact structural group lineage.
    need(filename==f.FILE and tuple(tokens)==(f.OLD,f.NEW) and len(set(tokens))==2,"wrong immutable token pair")
    groups=[n for n in nodes if n.name=="Diff of "+filename and c.eligible(n,c.GROUP) and n.attrs.get("tag")=="div" and n.attrs.get("toolkit")=="WebKitGTK" and n.attrs.get("computed-role")==n.attrs.get("xml-roles")=="group" and c.ancestry_has(n,{"document web"},{"gitdesktop"}) and c.ancestry_has(n,{"scroll pane"},{owner})]
    need(len(groups)<=1,"ambiguous exact native Diff group")
    diag={"groupCount":len(groups),"oldCount":0,"newCount":0,"candidateClasses":[]}
    if not groups:return None,[],diag
    group=groups[0];prefix=group.ancestry+((group.role,group.name),)
    candidate=[n for n in nodes if n.pid==group.pid and n.executable==group.executable and n.ancestry[:len(prefix)]==prefix and c.eligible(n,c.TEXT,region,negative=("EDITABLE",))]
    pairs=[]
    for token,i in zip(tokens,("oldCount","newCount")):
        found=[n for n in candidate if token in c.readonly_values(n)]
        diag[i]=len(found);pairs.append(found)
    for n in candidate[:32]:
        vals=c.readonly_values(n)
        diag["candidateClasses"].append({"role":n.role if n.role in c.TEXT else "other","oldExact":tokens[0] in vals,"newExact":tokens[1] in vals,"nameOldExact":n.name==tokens[0],"nameNewExact":n.name==tokens[1],"textOldExact":n.text==tokens[0],"textNewExact":n.text==tokens[1],"rect":list(n.rect)})
    need(all(len(x)<=1 for x in pairs),"ambiguous exact native Diff token")
    if any(not x for x in pairs):return group,[],diag
    old,new=pairs[0][0],pairs[1][0]
    need(old!=new and old.rect!=new.rect and not (tokens[1] in c.readonly_values(old) or tokens[0] in c.readonly_values(new)) and not (old.ancestry[:len(new.ancestry)+1]==new.ancestry+((new.role,new.name),) or new.ancestry[:len(old.ancestry)+1]==old.ancestry+((old.role,old.name),)),"old/new token not distinct native leaves")
    return group,[old,new],diag
def visual_source_rows(c,nodes,group,region):
    """Only two distinct, adjacent read-only row projections under the exact owned group.
    This is an observational fallback for WebKit's missing Text interface, never a click target.
    """
    prefix=group.ancestry+((group.role,group.name),)
    candidates=[n for n in nodes if n.pid==group.pid and n.executable==group.executable and n.ancestry[:len(prefix)]==prefix and c.eligible(n,{"section"},region,negative=("EDITABLE",)) and n.attrs.get("toolkit")=="WebKitGTK" and n.rect[2]>=200 and 12<=n.rect[3]<=64]
    candidates.sort(key=lambda n:(n.rect[1],n.rect[0]))
    pairs=[]
    for i,a in enumerate(candidates):
        x,y,w,h=a.rect
        for b in candidates[i+1:]:
            bx,by,bw,bh=b.rect
            if (x,w,h)==(bx,bw,bh) and by==y+h and a!=b and a.ancestry==b.ancestry:pairs.append([a,b])
    need(len(pairs)<=1,"ambiguous native visual Diff row pair")
    return pairs[0] if pairs else []
def exact_visual_row_token(raw):
    # Do not normalize OCR confusions, infer omitted characters or accept a substring.
    need(isinstance(raw,str) and len(raw)<=256,"bounded visual row text")
    value=raw.strip()
    need("\n" not in value and "\r" not in value,"multiple visible text rows")
    return value
def observe_visual_rows(d,group,leaves,tag):
    from dataclasses import asdict
    import hashlib
    need(len(leaves)==2 and tag in ("first","second"),"wrong exact visual row witness")
    d.verify();window=d.geometry();shot=d.screenshot("mr-diff-visual-"+tag)
    need(shot.is_file(),"actual unchanged screenshot missing")
    original=hashlib.sha256(shot.read_bytes()).hexdigest();result=[]
    for row,phrase,side in zip(leaves,("- "+f.OLD,"+ "+f.NEW),("old","new")):
        x,y,w,h=row.rect
        need(all(type(i) is int for i in row.rect) and 0<=x<x+w<=window[0] and 0<=y<y+h<=window[1],"visual row outside exact verified window")
        crop=shot.with_name(shot.stem+"-"+side+"-crop.png")
        need(not crop.exists(),"visual crop would overwrite evidence")
        subprocess.run(["convert",str(shot),"-crop",f"{w}x{h}+{x}+{y}","+repage","-resize","300%",str(crop)],check=True,timeout=20)
        need(crop.is_file() and 0<crop.stat().st_size<=8*1024*1024,"wrong bounded row crop")
        raw=subprocess.check_output(["tesseract",str(crop),"stdout","--psm","7","-l","eng"],text=True,stderr=subprocess.DEVNULL,timeout=20)
        text=exact_visual_row_token(raw)
        need(text==phrase,"exact immutable visible Diff row does not match source")
        result.append({"node":asdict(row),"selectorWitness":{"group":asdict(group)},"side":side,"expected":phrase,"observed":text,"screenshot":shot.name,"screenshotSha256":original,"crop":crop.name,"cropSha256":hashlib.sha256(crop.read_bytes()).hexdigest(),"ocrFallback":True,"readOnlyObservation":True})
    d.verify();need(d.geometry()==window and hashlib.sha256(shot.read_bytes()).hexdigest()==original,"visual screenshot or owned window changed")
    return result
class MRDiffLocator:
    def __init__(self,c,ui,d,owner):
        self.c=c;self.ui=ui;self.d=d;self.owner=owner;self.diagnostic=None
    def scan(self):
        c=self.c;ui=self.ui
        nodes=merge_exact_native_scans(ui.ax.scan(None,None),ui.ax.scan(set(),text_needles=(f.OLD,f.NEW),text_only=True))
        w,h=self.d.geometry();region=(0,0,w,h);group,leaves,self.diagnostic=mr_token_nodes(c,nodes,self.owner,f.FILE,(f.OLD,f.NEW),region)
        if leaves:return group,leaves,"native-text"
        # Both exact AX token interfaces must be unavailable, not wrong or ambiguous.
        if group is not None and self.diagnostic["oldCount"]==self.diagnostic["newCount"]==0:
            rows=visual_source_rows(c,nodes,group,region)
            if rows:return group,rows,"structural-visual"
        return group,[],"unavailable"
    def observe(self):
        def ready():
            group,leaves,mode=self.scan();return [(group,leaves,mode)] if leaves else []
        first=self.ui._wait(ready,"exact immutable owned MR Diff tokens")
        self.d.verify();need(ready()==[first],"exact native Diff token identity changed before observation")
        group,leaves,mode=first;obs=[]
        if mode=="structural-visual":
            # Two independent unchanged owned-window screenshots, exact row
            # geometry and literals. No mouse/key action uses OCR output.
            obs=observe_visual_rows(self.d,group,leaves,"first")
            need(ready()==[first],"native visual-row identity changed across first observation")
            repeat=observe_visual_rows(self.d,group,leaves,"second")
            need(ready()==[first],"native visual-row identity changed across second observation")
            return {"scope":"actual signed MR exact owned read-only rendered source rows (native structural + visual); not whole Case","exactPath":f.FILE,"observations":obs,"repeatObservations":repeat,"ocrFallback":True,"mode":mode}
        need(mode=="native-text","unexpected Diff observation mode")
        from dataclasses import asdict
        for node,token in zip(leaves,(f.OLD,f.NEW)):
            proof=self.ui._record(node,"exact signed MR Diff source: "+token)
            proof["selectorWitness"]={"group":asdict(group)}
            obs.append(proof)
        self.d.verify();need(ready()==[first],"exact native Diff token identity changed across observation")
        return {"scope":"actual signed MR exact immutable source leaf pair only, not whole Case","exactPath":f.FILE,"observations":obs,"ocrFallback":False,"mode":mode}
    def flush(self,ev):
        if self.diagnostic is not None:f.write(ev/"mr-diff-locator-diagnostics.json",self.diagnostic)
class MRRowLocator:
    # CoreAX._act intentionally scans twice before input; never create a
    # diagnostic file inside its retry callback. Keep the last bounded census
    # and write the exclusive receipt exactly once in the enclosing finally.
    def __init__(self,c,ui,d):
        self.c=c;self.ui=ui;self.d=d;self.diagnostic=None;self.witness=None
    def __call__(self):
        c=self.c;ui=self.ui
        nodes=merge_exact_native_scans(ui.ax.scan(None,c.BUTTON|c.TEXT),ui.ax.scan(None,c.TEXT,text_only=True))
        w,h=self.d.geometry()
        found,self.diagnostic=mr_row_matches(c,nodes,(0,0,w,h))
        need(len(found)<=1,"ambiguous exact selected repository MR row")
        if not found:return []
        node,witness=found[0]
        if self.witness is not None:need(self.witness==witness,"exact MR row witness changed before native click")
        else:self.witness=witness
        return [node]
    def flush(self,ev):
        if self.diagnostic is not None:f.write(ev/"mr-row-locator-diagnostics.json",self.diagnostic)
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
            nodes=merge_exact_native_scans(ui.ax.scan(None,c.TEXT),ui.ax.scan(None,c.TEXT,text_only=True))
            w,h=d.geometry()
            return [n for n in nodes if c.eligible(n,c.TEXT,(0,0,w,h),negative=("EDITABLE",)) and text in c.readonly_values(n) and c.ancestry_has(n,{"scroll pane","panel"},{tab_name})]
        return ui._act(search,text)
    locator=MRRowLocator(c,ui,d);diff_locator=None
    try:
        assert_git();ui.open_repositories();ui.expect_repositories_surface();ui.repo_card("FixtureRepo")
        ui.control("Merge Requests",c.TABS,click=True);ui.control("Merge Requests",c.TABS,positive=("SELECTED",));ui._active_repo()
        # WebKit may flatten the two child spans into a button accessible name
        # or expose Text only through the interface. Both paths use the same exact
        # selected native Repo and source-declared remote row button.
        ui._act(locator,"exact signed repository MR title/IID",click=True)
        need(locator.witness is not None,"missing exact MR row identity witness")
        ui.events[-1]["selectorWitness"]=locator.witness
        owner=mr_tab();need(compact(owner)=="!4 "+f.TITLE,"wrong exact selected synthetic MR tab title");assert_fixture_identity()
        ui.control("Changes (1)",c.BUTTON,ui.navigation_region(),click=True,ancestor=section)
        ui.control("Changes (1)",c.BUTTON,ui.navigation_region(),positive=("PRESSED",),ancestor=section)
        need(mr_tab()==owner,"MR document changed before exact file selection")
        def changed(positive):
            nodes=merge_exact_native_scans(ui.ax.scan(None,None),ui.ax.scan(set(),text_needles=(f.FILE,),text_only=True))
            w,h=d.geometry()
            return mr_file_nodes(c,nodes,owner,f.FILE,positive,(0,0,w,h))
        ui._act(lambda:changed(("ENABLED","SENSITIVE")),"MR Changed files: "+f.FILE,click=True)
        ui._act(lambda:changed(("SELECTED",)),"MR Changed files: "+f.FILE)
        need(mr_tab()==owner,"MR document changed before token observation");assert_fixture_identity()
        diff_locator=MRDiffLocator(c,ui,d,owner);result=diff_locator.observe()
        need(result["exactPath"]==f.FILE and len(result["observations"])==2,"actual exact source diff missing")
        for i,(o,token) in enumerate(zip(result["observations"],(f.OLD,f.NEW))):
            n=o["node"];need(n["states"]["EDITABLE"] is False and any(ancestor[1]=="Diff of "+f.FILE for ancestor in n["ancestry"]),"exact diff source leaf scope missing")
            if result["mode"]=="native-text":need(result["ocrFallback"] is False and token in (n["name"],n["text"]),"native source leaf literal missing")
            else:
                expected=("- " if i==0 else "+ ")+token
                need(result["mode"]=="structural-visual" and result["ocrFallback"] is True and o["expected"]==o["observed"]==expected and o["readOnlyObservation"] is True and len(result["repeatObservations"])==2 and result["repeatObservations"][i]["observed"]==expected,"independent exact visual row literal missing")
        need(mr_tab()==owner,"MR document changed after token observation");assert_fixture_identity()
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
        locator.flush(ev)
        if diff_locator is not None:diff_locator.flush(ev)
if __name__=="__main__":main()
