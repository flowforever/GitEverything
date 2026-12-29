"""Whole frozen GE-GIT-003 candidate using actual signed Linux native AX.

All fixture writes occur before AppRun. Later writes can only come from the
actual verified AppImage UI. No external remote, OCR, DOM, WebDriver, package
build, or admission; raw native + Git receipts are replayed independently.
"""
from dataclasses import asdict
from urllib.parse import quote
import datetime,hashlib,importlib.util,json,os,pathlib,re,struct,sys,time,zlib
P=pathlib.Path
CASE="GE-GIT-003"
LANE="core-branch"
FROZEN="12e765ef63790bd41900bcd0164e088ae2a8b520"
TREE="bdaa0a50a89c8b4f76e02c0655bef056438c1043"
SHA="cd753db0ce7559fb946c6303879393cff7d07d8753cb72d8143d688f8ecc3ef2"
BINARY_SHA="47e08607dd50a4f41efc673ecde99a35e0d98081be50166fc5f60efaf0e140b9"
ASSET="GitDesktop-Flowforever-linux-x86_64.AppImage"
SIZE=106289656
CURRENT_REF="refs/heads/test/e2e-signed-linux-agent-session"
DATE="2020-01-01T12:00:00Z"
OWNER="FixtureRepo"
CLEAN="FixtureBeta"
SAME="FixtureBranch"
OVERLAP="FixtureOverlap"
DIALOG="You have changes in progress"
REFUSAL="Bringing changes didn't work — git would overwrite them. Stash and switch instead."
REAPPLY=" Reapply is set, so your changes still come along."
FILE="e2e-file.txt"
STEPS=("initial","dirty-cancel-prompt","dirty-cancel","bring-prompt","bring","return-prompt","return",
       "overlap-prompt","overlap-refusal","overlap-cancel","stash-prompt","stash-reapply-selected","stash-reapply","stash-return-prompt","stash-return","detached-cancel-prompt","detached-cancel",
       "detached-confirm-prompt","detached","return-main")
STATE_KEYS={"head","tree","branch","index","refs","status","file","stashes","remote","root","common"}
def need(v,msg):
    if not v:raise ValueError(msg)
def load(n,p):
    spec=importlib.util.spec_from_file_location(n,p);m=importlib.util.module_from_spec(spec);sys.modules[n]=m;spec.loader.exec_module(m);return m
def read(p):
    need(p.is_file() and not p.is_symlink(),"missing exact regular raw evidence");return json.loads(p.read_text())
def emit(p,v):
    with p.open("x",encoding="utf8") as out:json.dump(v,out,sort_keys=True,indent=2)
def digest(b):return hashlib.sha256(b).hexdigest()
def file_digest(p):
    need(p.is_file() and not p.is_symlink() and p.resolve(strict=True)==p,"aliased exact signed fixture input")
    with p.open("rb") as out:return hashlib.file_digest(out,"sha256").hexdigest()
def oid(x):return isinstance(x,str) and re.fullmatch(r"[0-9a-f]{40}",x) is not None
def normalize(s):return " ".join(s.split()) if isinstance(s,str) else ""
def years(now=None):
    dt=datetime.datetime.fromisoformat(DATE.replace("Z","+00:00"))
    count=int(((time.time() if now is None else now)-dt.timestamp())/(365*24*3600)+.5)
    need(5<=count<=20,"fixture relative-date outside exact expected range")
    return str(count)+" years ago"
def git(g,repo,*a):return g.git(repo,*a).decode().strip()
def snapshot(g,p):
    need(p.resolve(strict=True)==p and (p/".git").is_dir() and not (p/".git").is_symlink(),"wrong exact fixture repository")
    return {"head":git(g,p,"rev-parse","HEAD"),"tree":git(g,p,"rev-parse","HEAD^{tree}"),"branch":git(g,p,"branch","--show-current"),
      "index":git(g,p,"ls-files","--stage"),"refs":git(g,p,"for-each-ref","--format=%(refname) %(objectname)"),
      "status":git(g,p,"status","--porcelain=v1","--untracked-files=all"),"file":(p/FILE).read_bytes().hex(),
      "stashes":git(g,p,"stash","list","--format=%H").splitlines(),"remote":git(g,p,"remote"),
      "root":git(g,p,"rev-parse","--show-toplevel"),"common":git(g,p,"rev-parse","--path-format=absolute","--git-common-dir")}
def pair(g,root):return {n:snapshot(g,root/n) for n in (OWNER,CLEAN)}
def fixed_commit(g,p,msg):
    previous={k:os.environ.get(k) for k in ("GIT_AUTHOR_DATE","GIT_COMMITTER_DATE")}
    try:
        os.environ.update({k:DATE for k in previous});g.write_fixture(p,"commit","-m",msg)
    finally:
        for k,v in previous.items():
            if v is None:os.environ.pop(k,None)
            else:os.environ[k]=v
def seed(g,root,repo,profile):
    g.seed_tracked(repo,DATE)
    g.write_fixture(repo,"branch",SAME)
    g.write_fixture(repo,"checkout","-b",OVERLAP)
    (repo/FILE).write_bytes(b"other branch overlap\n")
    g.write_fixture(repo,"add","--",FILE);fixed_commit(g,repo,"fixture conflicting branch")
    g.write_fixture(repo,"checkout","main");(repo/FILE).write_bytes(g.CHANGED)
    beta=root/CLEAN;g.init_repo(beta);g.seed_tracked(beta,DATE)
    (beta/FILE).write_bytes(g.CHANGED);g.write_fixture(beta,"add","--",FILE);fixed_commit(g,beta,"fixture newer head")
    g.register_fixture(profile,beta,CLEAN)
def preflight(g,root,initial):
    a,b=initial[OWNER],initial[CLEAN];repo=root/OWNER;beta=root/CLEAN
    overlap=git(g,repo,"rev-parse","refs/heads/"+OVERLAP)
    parent=git(g,beta,"rev-parse","HEAD^")
    return {"overlapHead":overlap,"overlapParent":git(g,repo,"rev-parse",overlap+"^"),
      "overlapBytes":g.git(repo,"show",overlap+":"+FILE).hex(),
      "betaParent":parent,"betaParentTree":git(g,beta,"rev-parse",parent+"^{tree}"),
      "betaParentIndex":git(g,beta,"ls-tree",parent,FILE),
      "betaParentBytes":g.git(beta,"show",parent+":"+FILE).hex()}
def index_for(data):
    raw=bytes.fromhex(data);blob=hashlib.sha1(b"blob "+str(len(raw)).encode()+b"\0"+raw).hexdigest()
    index="100644 "+blob+" 0\t"+FILE
    tree=b"100644 "+FILE.encode()+b"\0"+bytes.fromhex(blob)
    return index,hashlib.sha1(b"tree "+str(len(tree)).encode()+b"\0"+tree).hexdigest()
def validate_states(root,proof,rows):
    need(re.fullmatch(r"/tmp/ge-packaged-ui\.[A-Za-z0-9]{6}",root) is not None,"wrong exact synthetic root")
    need(isinstance(rows,list) and [x["step"] for x in rows]==list(STEPS),"wrong complete ordered Git state roster")
    base=rows[0]["git"];a,b=base[OWNER],base[CLEAN]
    for x,n in ((a,OWNER),(b,CLEAN)):
        need(set(x)==STATE_KEYS and x["root"]==root+"/"+n and x["common"]==x["root"]+"/.git" and oid(x["head"]) and oid(x["tree"]) and x["remote"]=="" and x["stashes"]==[] and x["branch"]=="main","wrong exact independent initial Git identity")
    basebytes=b"base\n".hex();dirtybytes=b"base\nchanged\n".hex();idx,tree=index_for(basebytes);idx2,tree2=index_for(dirtybytes)
    need(a["index"]==idx and a["tree"]==tree and a["file"]==dirtybytes and a["status"]=="M "+FILE,"wrong tracked dirty fixture")
    need(b["index"]==idx2 and b["tree"]==tree2 and b["file"]==dirtybytes and b["status"]=="","wrong clean historical fixture")
    need(set(proof)=={"overlapHead","overlapParent","overlapBytes","betaParent","betaParentTree","betaParentIndex","betaParentBytes"} and oid(proof["overlapHead"]) and proof["overlapHead"]!=a["head"] and proof["overlapParent"]==a["head"] and proof["overlapBytes"]==b"other branch overlap\n".hex(),"wrong exact overlapping commit")
    need(a["refs"]=="\n".join(("refs/heads/"+SAME+" "+a["head"],"refs/heads/"+OVERLAP+" "+proof["overlapHead"],"refs/heads/main "+a["head"])),"wrong exact three fixture branch refs")
    need(b["refs"]=="refs/heads/main "+b["head"] and oid(proof["betaParent"]) and proof["betaParent"]!=b["head"] and proof["betaParentTree"]==tree and proof["betaParentBytes"]==basebytes and proof["betaParentIndex"]=="100644 blob "+idx.split()[1]+"\t"+FILE,"wrong exact historical parent")
    same={**a,"branch":SAME};detached={**b,"branch":"","head":proof["betaParent"],"tree":tree,"index":idx,"file":basebytes}
    expected={k:base for k in STEPS}
    expected["bring"]={OWNER:same,CLEAN:b};expected["return-prompt"]={OWNER:same,CLEAN:b};expected["stash-reapply"]={OWNER:same,CLEAN:b};expected["stash-return-prompt"]={OWNER:same,CLEAN:b};expected["detached"]={OWNER:a,CLEAN:detached}
    for row in rows:
        need(row["git"]==expected[row["step"]],"unexpected Git mutation at "+row["step"])
    need(len({a["head"],b["head"],proof["overlapHead"],proof["betaParent"]})>=3,"fixture repo identities conflated")
def png_size(raw):
    need(isinstance(raw,bytes) and raw.startswith(b"\x89PNG\r\n\x1a\n") and 33<=len(raw)<=20*1024*1024,"wrong screenshot PNG")
    pos=8;size=None;idat=False;end=False
    while pos<len(raw):
        need(pos+12<=len(raw),"truncated PNG");n,=struct.unpack(">I",raw[pos:pos+4]);typ=raw[pos+4:pos+8];finish=pos+8+n
        need(finish+4<=len(raw) and zlib.crc32(raw[pos+4:finish])==struct.unpack(">I",raw[finish:finish+4])[0],"PNG CRC")
        if size is None:
            need(typ==b"IHDR" and n==13,"wrong PNG header");size=struct.unpack(">II",raw[pos+8:pos+16]);need(all(200<x<=4096 for x in size),"wrong PNG dimensions")
        if typ==b"IDAT":idat=True
        if typ==b"IEND":need(n==0 and finish+4==len(raw),"wrong PNG end");end=True
        pos=finish+4
    need(idat and end,"incomplete screenshot");return size
def branch_names(name,date):
    diverging=" 1 commit ahead of main" if name==OVERLAP else ""
    suffixes={""}
    if name=="main":suffixes.add(" default")
    if diverging:suffixes.add(diverging)
    return {name+s+t for s in suffixes for t in (""," "+date)}
def history_names(subject,sha,date):
    return {subject+" "+sha[:7]+" "+author+suffix for author in ("GitEverything Test","GitEverything Test GitEverything Test") for suffix in (""," "+date)}
def ancestry(n,role,name):return (role,name) in n.ancestry
def popup_for(core,rows,field,role="dialog"):
    dialogs=[d for d in rows if d.role==role and core.eligible(d,{role},positive=("ENABLED","SENSITIVE")) and core.same_descendant(d,field)]
    need(len(dialogs)<=1,"ambiguous branch popup owner")
    return dialogs[0] if dialogs else None
def filter_match(core,rows,value=None,focused=False):
    out=[]
    for n in rows:
        if n.attrs.get("placeholder-text")!="Filter branches" or n.attrs.get("tag")!="input" or n.attrs.get("toolkit")!="WebKitGTK" or n.attrs.get("computed-role")!="textbox":continue
        if not core.eligible(n,core.ENTRY,positive=("EDITABLE","ENABLED","SENSITIVE",*(("FOCUSED",) if focused else ()))):continue
        if value is not None and n.text!=value:continue
        if popup_for(core,rows,n) is not None:out.append(n)
    return out
def branch_match(core,rows,target,date):
    fields=filter_match(core,rows,target,True)
    if len(fields)!=1:return []
    dialog=popup_for(core,rows,fields[0]);result=[]
    if dialog is None:return []
    for n in rows:
        if not core.eligible(n,core.BUTTON,positive=("ENABLED","SENSITIVE")) or n.attrs.get("computed-role")!="button" or n.attrs.get("tag")!="button" or n.attrs.get("toolkit")!="WebKitGTK" or not core.same_descendant(dialog,n):continue
        # Only exact source-derived full name alternatives. A child branch
        # reference in the divergence line is NOT a branch name fallback.
        if normalize(n.name) in branch_names(target,date):
            result.append(n)
    return result
def history_match(core,rows,owner,subject,sha,date):
    out=[]
    for n in rows:
        if not core.eligible(n,core.BUTTON,positive=("ENABLED","SENSITIVE")) or n.attrs.get("computed-role")!="button" or n.attrs.get("tag")!="button" or n.attrs.get("toolkit")!="WebKitGTK" or not ancestry(n,"scroll pane",owner):continue
        leaves={v for c in rows if core.eligible(c,core.TEXT,negative=("EDITABLE",)) and core.same_descendant(n,c) for v in core.readonly_values(c)}
        if normalize(n.name) in history_names(subject,sha,date) or {subject,sha[:7]}<=leaves:out.append(n)
    return out
def common_toolbar(a,b):
    aa=[tuple(v) for v in a["ancestry"]];bb=[tuple(v) for v in b["ancestry"]]
    i=0
    while i<min(len(aa),len(bb)) and aa[i]==bb[i]:i+=1
    return ("document web","gitdesktop") in aa[:i] and len(aa)-i<=2 and len(bb)-i<=2 and all(not name and role in ("section","panel","group","grouping","landmark","filler") for role,name in aa[i:]+bb[i:])
def same_row(a,b,gap=32):
    x,y,w,h=a["rect"];xx,yy,ww,hh=b["rect"]
    return all(type(v) is int for v in (x,y,w,h,xx,yy,ww,hh)) and min(w,h,ww,hh)>0 and 0<=xx-(x+w)<=gap and abs((2*y+h)-(2*yy+hh))<=16 and min(y+h,yy+hh)-max(y,yy)>=.7*min(h,hh)
def same_process(a,b):
    return a["pid"]==b["pid"] and a["executable"]==b["executable"]
def raw_worktree_peer(n):
    return raw_button(n) or (n["role"]=="combo box" and n["attrs"].get("tag")=="button" and n["attrs"].get("computed-role")=="button" and n["attrs"].get("toolkit")=="WebKitGTK" and raw_visible(n) and n["states"].get("ENABLED") is True and n["states"].get("SENSITIVE") is True)
def header_pair(branch,peer,expected,owner):
    names={expected}
    if expected.startswith("detached @ "):names.add(expected+" detached")
    return raw_button(branch) and raw_worktree_peer(peer) and normalize(branch["name"]) in names and peer["name"]=="Worktrees for "+owner and same_process(branch,peer) and common_toolbar(branch,peer) and same_row(peer,branch)
def tab_pair(history,changes,owner,selected):
    def tab(n):
        return raw_visible(n) and n["role"]=="page tab" and n["attrs"].get("tag")=="button" and n["attrs"].get("toolkit")=="WebKitGTK" and n["attrs"].get("computed-role")==n["attrs"].get("xml-roles")=="tab" and all(n["states"].get(k) is True for k in ("ENABLED","SENSITIVE"))
    return tab(history) and tab(changes) and history["name"]=="View history" and changes["name"]=="Changes" and history["states"].get("SELECTED") is selected and changes["states"].get("SELECTED") is not selected and changes["states"].get("SELECTED") is (not selected) and history["ancestry"]==changes["ancestry"] and raw_ancestry(history,"document web","gitdesktop") and raw_ancestry(history,"scroll pane",owner) and raw_ancestry(history,"page tab list","") and same_process(history,changes) and same_row(changes,history,200)
def raw_node(n):return json.loads(json.dumps(asdict(n)))
def header_census(nodes,owner,label,region):
    # Diagnostic only: never returns a target to any input API. Known synthetic
    # label classes only; no arbitrary AX names, text, paths or process IDs.
    def classify(v):
        value=normalize(v) if isinstance(v,str) else ""
        if not value:return "empty"
        if value==label:return "expected-branch-exact"
        if value=="Worktrees for "+owner:return "expected-owner-exact"
        if label in value.split():return "contains-expected-branch-token"
        if value==owner:return "expected-repo-exact"
        return "other"
    def known(v,allowed):return v if v in allowed else "other" if v else "absent"
    roles={"application","frame","filler","scroll pane","document web","section","panel","group","grouping","landmark","header","button","push button","toggle button","combo box","label","static","text","paragraph","page tab","page tab list","entry","link","unknown","menu","menu item"}
    tags={"button","span","div","header","main","section","svg","input","a","p","label"}
    computed={"button","combobox","text","generic","group","none","presentation","tab","link","textbox","main","region"}
    visible=[n for n in nodes if raw_visible(n)]
    peers=[n for n in visible if raw_worktree_peer(n) and n["name"]=="Worktrees for "+owner and raw_ancestry(n,"document web","gitdesktop")]
    need(len(peers)==1,"diagnostic exact owner peer unavailable or ambiguous")
    peer=peers[0];px,py,pw,ph=peer["rect"]
    def vicinity(n):
        x,y,w,h=n["rect"]
        return x<x+w and y<y+h and (region[0]<=x and region[1]<=y and x+w<=region[2] and y+h<=region[3] or abs(2*y+h-(2*py+ph))<=48 and -24<=x-(px+pw)<=240 and w<=360 and h<=120)
    def row(n):
        attrs=n["attrs"]
        return {"role":known(n["role"],roles),"nameClass":classify(n["name"]),"textClass":classify(n["text"]),"rect":n["rect"],"tag":known(attrs.get("tag"),tags),"computedRole":known(attrs.get("computed-role"),computed),"xmlRoles":known(attrs.get("xml-roles"),computed),"toolkit":known(attrs.get("toolkit"),{"WebKitGTK"}),"states":{k:n["states"].get(k) for k in ("VISIBLE","SHOWING","DEFUNCT","ENABLED","SENSITIVE","EDITABLE","FOCUSABLE")},"sameProcessAsOwner":same_process(n,peer),"ownerToolbar":common_toolbar(n,peer),"rightAdjacent":same_row(peer,n),"ancestors":[[known(role,roles),classify(name)] for role,name in n["ancestry"]]}
    candidates=[n for n in visible if vicinity(n) and (n["role"] in roles or classify(n["name"])!="other") and n is not peer]
    need(len(candidates)<=192,"bounded header diagnostic census exceeded")
    return {"diagnosticOnly":True,"caseAdmitted":False,"branchInputIssued":False,"owner":row(peer),"candidateCount":len(candidates),"candidates":[row(n) for n in candidates]}
class BranchUI:
    def __init__(self,c,g,ui,root,e):self.c=c;self.g=g;self.ui=ui;self.root=root;self.e=e;self.diag={};self.date=years()
    def scans(self,needles=(),roles=None):
        u=self.ui;a=self.c
        return a.merge_observed_nodes(u.ax.scan(None,None),
            u.ax.scan(None,roles,text_only=True) if roles else [],
            u._copy_nodes(needles) if needles else [])
    def act(self,label,search,click=False,right=False):
        u=self.ui
        if not right:return u._act(search,label,click=click)
        first=u._wait(search,label);u.d.verify();proof=u._record(first,label)
        second=u._wait(search,label);need(first==second,"history row changed before exact right click")
        u.d.verify();x,y,w,h=second.rect;px,py=x+w//2,y+h//2;ww,hh=u.d.geometry();need(0<=px<ww and 0<=py<hh,"right click outside owned window")
        u.adapter.command("xdotool","mousemove","--window",str(u.d.window_id),str(px),str(py),"click","3",timeout=15)
        u.d.verify();proof["nativeRightClick"]=[px,py]
    def paired(self,label,search,valid,witness,click=False):
        u=self.ui;c=self.c
        def exact():
            left,right=search()
            need(len(left)<=1 and len(right)<=1,"ambiguous owned paired control: "+label)
            if len(left)!=1 or len(right)!=1:return []
            return [left[0]] if valid(raw_node(left[0]),raw_node(right[0])) else []
        first=u._wait(exact,label);u.d.verify()
        left,right=search();need(len(left)==len(right)==1 and left[0]==first and valid(raw_node(first),raw_node(right[0])),"wrong exact initial paired control")
        peer=right[0];record=u._record(first,label)
        second=u._wait(exact,label);u.d.verify()
        left,right=search();need(len(left)==len(right)==1 and first==second==left[0] and peer==right[0] and valid(raw_node(second),raw_node(peer)),"paired AX control changed before action")
        record["selectorWitness"]={witness:raw_node(peer)}
        if click:
            x,y,w,h=second.rect;px,py=x+w//2,y+h//2;ww,hh=u.d.geometry()
            need(0<=px<ww and 0<=py<hh,"paired click outside owned window")
            u.adapter.command("xdotool","mousemove","--window",str(u.d.window_id),str(px),str(py),"click","1",timeout=15)
            u.d.verify();record["nativeClick"]=[px,py]
    def header(self,owner,label,click=False):
        u=self.ui;c=self.c;need(u.current_repo==owner,"wrong selected branch owner");u._active_repo()
        names={label}
        if label.startswith("detached @ "):names|={label+" detached",label+"\ndetached"}
        owner_name="Worktrees for "+owner
        def search():
            peer_roles=c.BUTTON|{"combo box"}
            nodes=u.ax.scan(names|{owner_name},peer_roles)
            def matches(vals,roles):
                return [n for n in c.exact_matches(nodes,vals,roles,u.navigation_region(),("ENABLED","SENSITIVE")) if n.attrs.get("tag")=="button" and n.attrs.get("toolkit")=="WebKitGTK" and n.attrs.get("computed-role")=="button"]
            branch,peer=matches(names,c.BUTTON),matches({owner_name},peer_roles)
            self.diag["branch-header:"+owner+":"+label]={"branchCount":len(branch),"ownerCount":len(peer),"pairValid":len(branch)==len(peer)==1 and header_pair(raw_node(branch[0]),raw_node(peer[0]),label,owner)}
            return branch,peer
        return self.paired("branch-header:"+owner+":"+label,search,lambda n,p:header_pair(n,p,label,owner),"headerOwner",click)
    def choose(self,owner,from_branch,to_branch):
        u=self.ui;c=self.c;self.header(owner,from_branch,True)
        def filt(value=None,focus=False):return filter_match(c,self.scans(roles=c.ENTRY),value,focus)
        self.act("branch-filter:"+to_branch,lambda:filt(),click=True)
        self.act("branch-filter-focused:"+to_branch,lambda:filt(focus=True))
        u.d.keys("ctrl+a");u.d.type_text(to_branch)
        self.act("branch-filter-value:"+to_branch,lambda:filt(to_branch,True))
        witness=[]
        def rows():
            nodes=self.scans((to_branch,),c.ENTRY)
            self.diag["branch:"+owner+":"+to_branch]=[{"name":n.name,"role":n.role,"attrs":n.attrs,"ancestry":n.ancestry,"states":n.states} for n in nodes if n.role in c.BUTTON and any(x[0]=="dialog" for x in n.ancestry)][:32]
            result=branch_match(c,nodes,to_branch,self.date);witness.clear()
            if len(result)==1:
                row=result[0];field=filter_match(c,nodes,to_branch,True)[0];dialog=popup_for(c,nodes,field)
                leaves=[asdict(n) for n in nodes if c.eligible(n,c.TEXT,negative=("EDITABLE",)) and c.same_descendant(row,n) and to_branch in c.readonly_values(n)]
                witness.append({"field":asdict(field),"dialog":asdict(dialog),"leaves":leaves})
            return result
        self.act("branch-select:"+owner+":"+to_branch,rows,click=True)
        need(len(witness)==1,"missing exact branch selector witness");u.events[-1]["selectorWitness"]=witness[0]
    def exact_text(self,label,dialog,semantic,alternate=()):
        c=self.c;u=self.ui;names={normalize(label),*(normalize(v) for v in alternate)}
        def search():
            needles=tuple(dict.fromkeys((label,*alternate," ".join(label.split()[:5]))));nodes=u._copy_nodes(needles)
            return [n for n in nodes if c.eligible(n,{n.role},negative=("EDITABLE",)) and ancestry(n,"dialog",dialog) and any(normalize(v) in names for v in c.readonly_values(n))]
        return self.act(semantic,search)
    def prompt(self,from_branch,to_branch):
        u=self.ui;c=self.c
        u.control(DIALOG,c.DIALOG,positive=("ENABLED","SENSITIVE"))
        start="Bring your uncommitted changes along to "+to_branch+", or stash them so "+from_branch+" stays as you left it. "
        self.exact_text(start+'"Pop latest stash" restores stashed changes later.',DIALOG,"dirty-prompt:"+from_branch+":"+to_branch,(start+"Stashed changes are put back on "+to_branch+" once the switch lands.",))
    def dialog_button(self,dialog,label,click=True,disabled=False):
        c=self.c;u=self.ui
        def search():
            nodes=u.ax.scan({label},c.BUTTON)
            return [n for n in c.exact_matches(nodes,{label},c.BUTTON,positive=() if disabled else ("ENABLED","SENSITIVE"),ancestor=(c.DIALOG,{dialog})) if n.attrs.get("tag")=="button" and n.attrs.get("toolkit")=="WebKitGTK" and (not disabled or n.states.get("ENABLED") is False or n.states.get("SENSITIVE") is False)]
        return self.act("dialog:"+dialog+":"+label+(":disabled" if disabled else ""),search,click=click and not disabled)
    def reapply(self):
        c=self.c;u=self.ui;label="Reapply after switching"
        def search(checked):
            nodes=u.ax.scan({label},{"check box","checkbox"})
            return [n for n in c.exact_matches(nodes,{label},{"check box","checkbox"},positive=("ENABLED","SENSITIVE"),ancestor=(c.DIALOG,{DIALOG})) if n.attrs.get("computed-role")=="checkbox" and n.attrs.get("xml-roles")=="checkbox" and n.attrs.get("toolkit")=="WebKitGTK" and n.states.get("CHECKED") is checked]
        self.act("stash-reapply-unchecked",lambda:search(False))
        self.act("stash-reapply-toggle",lambda:search(False),click=True)
        self.act("stash-reapply-checked",lambda:search(True))
    def refusal(self):
        self.exact_text(REFUSAL,DIALOG,"overlap-refusal-status",(REFUSAL+REAPPLY,))
        self.dialog_button(DIALOG,"Bring changes",click=False,disabled=True)
    def history(self,owner):
        u=self.ui;c=self.c;need(u.current_repo==owner,"wrong history owner");u._active_repo()
        def search():
            nodes=u.ax.scan({"View history","Changes"},{"page tab"})
            def matches(name):
                return c.exact_matches(nodes,{name},{"page tab"},u.navigation_region(),("ENABLED","SENSITIVE"),ancestor=({"scroll pane"},{owner}))
            history,changes=matches("View history"),matches("Changes")
            self.diag["history-tabs:"+owner]={"historyCount":len(history),"changesCount":len(changes)}
            return history,changes
        self.paired("history-tab:"+owner,search,lambda n,p:tab_pair(n,p,owner,False),"historyPeer",True)
        self.paired("history-tab-selected:"+owner,search,lambda n,p:tab_pair(n,p,owner,True),"historyPeer")
    def detach_prompt(self,owner,parent):
        u=self.ui;c=self.c;u._active_repo();short=parent[:7];subject="fixture tracked baseline"
        witness=[]
        def search():
            nodes=self.scans((subject,short))
            self.diag["history:"+short]=[{"name":n.name,"role":n.role,"attrs":n.attrs,"ancestry":n.ancestry,"states":n.states} for n in nodes if n.role in c.BUTTON and ancestry(n,"scroll pane",owner)][:64]
            result=history_match(c,nodes,owner,subject,parent,self.date);witness.clear()
            if len(result)==1:
                row=result[0];leaves=[asdict(n) for n in nodes if c.eligible(n,c.TEXT,negative=("EDITABLE",)) and c.same_descendant(row,n) and c.readonly_values(n)&{subject,short}]
                witness.append({"leaves":leaves})
            return result
        self.act("history-row:"+short,search,click=True);need(len(witness)==1,"missing exact history witness");u.events[-1]["selectorWitness"]=witness[0]
        self.act("history-context:"+short,search,right=True);need(len(witness)==1,"missing exact history context witness");u.events[-1]["selectorWitness"]=witness[0]
        u.control("Checkout commit",{"menu item"},click=True,ancestor=({"menu"},{""}))
        title="Check out commit "+short+"?"
        u.control(title,c.DIALOG,positive=("ENABLED","SENSITIVE"))
        body="Your files move to that commit and HEAD detaches, so you won't be on a branch. Switching back to a branch returns everything to normal, and commits you make while detached need a new branch to keep them."
        self.exact_text(body,title,"detached-prompt:"+short)
        return title
def window_proof(root,win):
    need(set(win)=={"pid","window","exe","exeSha256","profile","scope"} and type(win["pid"]) is int and win["pid"]>1 and type(win["window"]) is int and win["window"]>0,"wrong exact launcher identity")
    need(win["exe"]==root+"/release/squashfs-root/usr/bin/gitdesktop-flowforever" and win["exeSha256"]==BINARY_SHA and win["profile"]==root+"/data/io.github.flowforever.gitdesktop" and win["scope"]=="actual release AppRun window","wrong exact signed app binary/profile")
def live_launch(root,d,win):
    window_proof(str(root),win);d.verify();pid=win["pid"];p=P(win["exe"])
    need(int(os.environ["GE_UI_PID"])==int(os.environ["GE_UI_PGID"])==pid==os.getpgid(pid)==d.pid and d.window_id==win["window"] and str(d.exe)==str(p),"exact app is not own kernel process-group leader")
    stat=P(f"/proc/{pid}/stat").read_text().rsplit(")",1)[1].split()
    need(int(stat[2])==pid and P(f"/proc/{pid}/exe").resolve(strict=True)==p and file_digest(p)==BINARY_SHA,"exact signed extracted executable changed")
    profile=P(win["profile"]);need(os.environ["GE_UI_PROFILE"]==os.environ["GD_SETTINGS_DIR"]==str(profile) and profile.resolve(strict=True)==profile,"wrong isolated actual app profile")
    settings=read(profile/"settings.json")["settings"];need(all(settings.get(k) is False for k in ("analyticsEnabled","recordReplay","autoFetch","autoCheckUpdates","closeToTray")),"fixture privacy/normal-close profile changed")
    need({x.name for x in P("/sys/class/net").iterdir()}=={"lo"},"non-loopback runtime network")
    for q in (root/"release/app.AppImage",P("/packages/0.15.111")/ASSET):need(q.stat().st_size==SIZE and file_digest(q)==SHA,"wrong exact signed runtime archive")
    return {"pid":pid,"pgid":pid,"ppid":int(stat[1]),"start":stat[19],"window":win["window"],"exe":str(p),"exeSha256":BINARY_SHA,"profile":str(profile),"packageSha256":SHA,"networkInterfaces":["lo"]}
def validate_launch(root,win,launch,processes):
    window_proof(root,win);need(set(launch)=={"before","after"} and launch["before"]==launch["after"],"signed app identity changed across case")
    p=launch["before"];need(set(p)=={"pid","pgid","ppid","start","window","exe","exeSha256","profile","packageSha256","networkInterfaces"} and p["pid"]==p["pgid"]==win["pid"] and p["window"]==win["window"] and p["exe"]==win["exe"] and p["exeSha256"]==BINARY_SHA and p["profile"]==win["profile"] and p["packageSha256"]==SHA and p["networkInterfaces"]==["lo"],"wrong exact live signed app witness")
    rows=[x for x in processes if x["pid"]==p["pid"]]
    need(len(rows)==1 and rows[0]=={k:p[k] for k in ("pid","pgid","ppid","start","exe")},"kernel process owner differs from signed launch")
def validate_provenance(raw,env):
    get=lambda n:json.loads(raw(n))
    source=get("source-identity.json")
    need(source["sourceSha"]==env["GITHUB_SHA"] and oid(source["sourceSha"]) and oid(source["sourceTree"]) and source["baselineSha"]==FROZEN and source["baselineTree"]==TREE and source["checkedBase"]==FROZEN and source["productEquivalent"] is True and source["nonTestChanges"]==[] and source["sourceRelation"]=="exact-product-test-only-delta","wrong exact frozen test-only source")
    ctx={"run":int(env["GITHUB_RUN_ID"]),"attempt":int(env["GITHUB_RUN_ATTEMPT"]),"head":source["sourceSha"],"source":source["sourceSha"],"dispatchScope":"dedicated-signed-package-nonadmission","profile":"daily","ref":CURRENT_REF}
    old={"run":52100149088,"attempt":1,"head":"65e824068998a0c4ade0506ddbd786241e090520","source":"65e824068998a0c4ade0506ddbd786241e090520","dispatchScope":"dedicated-signed-package-nonadmission","profile":"daily","ref":"refs/heads/test/e2e-signed-package-pilot"}
    prov=get("producer-artifact-provenance.json");man=get("transfer-manifest.json");sig=get("updater-signature-verification.json")
    need(ctx["run"]!=old["run"] and prov["context"]==ctx and prov["tree"]==source["sourceTree"] and prov["platform"]=="linux" and prov["scope"]=="exact published release payload transfer; non-admission" and prov["reusePolicy"]=="immutable-published-release-prior-producer-v1" and prov["caseResultsReused"] is False and prov["consumerSignatureReverified"] is True,"wrong immutable signed producer reuse")
    need(prov["producerContext"]==old and prov["producerTree"]=="26b35425cf22c51585f0449e1569716400f05898" and man["context"]==old and man["tree"]==prov["producerTree"] and man["producerJobId"]==161099105427 and man["platform"]=="linux","wrong exact historical producer identity")
    p=prov["producer"];need(p["artifactId"]==17972805481 and p["jobId"]==161099105427 and p["conclusion"]=="success" and p["jobName"]=="NON-ADMISSION signed package producer (linux)" and p["artifactName"]==p["name"]=="nonadmission-signed-package-input-52100149088-attempt-1-linux" and p["metadataSize"]==212510138 and p["sha256"]=="5f4ba909246a5016228f1709475a6ae87268d5e2069914f487e914eef467471f","wrong immutable producer archive")
    need(digest(raw("transfer-manifest.json"))==prov["manifestSha256"]=="3c8d3e97787a33aa7d809311e8c3fff9f618caa8c6f60e7ea996d10cd45e7933" and digest(raw("producer-source-identity.json"))==prov["producerSourceIdentitySha256"]==man["files"]["source-identity.json"]["sha256"] and digest(raw("producer-signature-verification.json"))==prov["producerSignatureProofSha256"]==man["files"]["updater-signature-verification.json"]["sha256"],"wrong preserved producer evidence bytes")
    need(digest(raw("updater-signature-verification.json"))==prov["consumerSignatureProofSha256"] and sig["sourceIdentity"]==source and sig["sourceSha"]==source["sourceSha"] and sig["sourceTree"]==source["sourceTree"] and sig["githubRunId"]==str(ctx["run"]) and sig["githubRunAttempt"]==ctx["attempt"] and sig["inputSourceIdentitySha256"]==digest(raw("source-identity.json")) and sig["inputDownloadReportSha256"]==digest(raw("download.json"))==man["files"]["download.json"]["sha256"],"wrong fresh consumer signature evidence linkage")
    need(sig["platformsVerified"]==["linux"] and sig["platform"]=="linux" and sig["outcome"]=="subchecks-passed" and sig["releasePinsSha256"]=="7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7" and sig["publicKeyFileSha256"]=="804874b40a7e36035f442a28f355f5a8bd7e5fc1c14083b5c40bfc40232a4d91" and all(sig[k] is False for k in ("installExecuted","networkDownloaded","caseAdmitted","physicalVerified","updaterInstallVerified","osCodeSigningVerified")),"wrong exact offline signature scope")
    need([x["version"] for x in sig["releases"]]==["0.15.110","0.15.111"],"wrong exact released signature roster")
    for x,commit,sha,size,sidecar in zip(sig["releases"],("0bb96913c5fab7bff92aeb100b486742067f3d68",FROZEN),("12398605649866dd8615175a862f1e152cb31c2656e3d1110315ade56616cc5c",SHA),(106195448,SIZE),("5a6cc61f06d67688ab008c5497ff2c746cfc4e542453d268a83f78097b2afe12","cf6850fb560314c9fff2af8b94bf66f33938469fb6746c2b171c5f8a7c4b0f0f")):
        need(x["releaseTag"]=="fork-v"+x["version"] and x["releaseCommit"]==commit and x["buildIdentityVerified"] is True and len(x["assets"])==1,"wrong exact release identity")
        a=x["assets"][0];need(a["asset"]==ASSET and a["platform"]=="linux" and a["sha256"]==sha and a["bytes"]==size and a["signatureSha256"]==sidecar and a["signedVersion"]==x["version"] and all(a[k] is True for k in ("payloadSignatureVerified","trustedCommentSignatureVerified","manifestSignatureMatchesSidecar")),"wrong exact signed package payload")
        need(man["files"][x["version"]+"/"+ASSET]=={"sha256":sha,"size":size},"signed manifest payload differs")
    executed=get("executed-package.json");need(executed=={"version":"0.15.111","asset":{"name":ASSET,"bytes":SIZE,"digest":"sha256:"+SHA},"scope":"actual extracted signed release, no FUSE or install claim"},"wrong exact executed AppImage")
    return source
def observe():
    need(os.environ.get("GE_UI_CASE")==CASE and os.environ.get("GE_UI_AX_SCENARIO")==LANE,"wrong exact dedicated checkout lane")
    c=load("branch_core","/core-ax.py");g=load("branch_git","/git-case.py");root,repo,profile=g.paths();e=P(os.environ["GE_UI_EVIDENCE"])
    need(repo==root/OWNER and e==P("/evidence") and e.resolve(strict=True)==e,"wrong exact fixture scope")
    if sys.argv[1:]==["--seed"]:seed(g,root,repo,profile);return
    dmod=load("branch_driver","/ui-driver.py");adapter=load("branch_ax","/diff-ax.py")
    if sys.argv[1:]==["--ready"]:
        d=dmod.ExternalUIDriver(os.environ["GE_UI_WINDOW_ID"],os.environ["GE_UI_PID"],os.environ["GE_UI_EXE"],"/evidence/startup","startup")
        ui=c.CoreAX(d,adapter,root=root,profile=profile);ui.wait_ready()
        emit(d.evidence/"ready.json",{"scope":"actual owned AX startup","observation":d.last});return
    need(not sys.argv[1:],"wrong fixture phase")
    fixture=load("branch_package","/diff-fixture.py");package=fixture.check_package_proof(root,e)
    d=dmod.ExternalUIDriver.from_env();ui=c.CoreAX(d,adapter,root=root,profile=profile);bui=BranchUI(c,g,ui,root,e)
    win=read(e/"actual-window-identity.json");before_launch=live_launch(root,d,win)
    original=pair(g,root);preflight(g,root,original)
    try:
        g.open_repo(ui,OWNER);ui._active_repo()
        d.verify()
        observed=c.merge_observed_nodes(ui.ax.scan(None,None),ui.ax.scan(set(),text_needles=("main",),text_only=True))
        census=header_census([raw_node(n) for n in observed],OWNER,"main",ui.navigation_region())
        d.verify();need(pair(g,root)==original,"diagnostic changed independent Git state")
        after_launch=live_launch(root,d,win);need(after_launch==before_launch,"diagnostic signed launch identity changed")
        shot=d.screenshot("branch-readonly-census")
        census.update({"gitUnchanged":True,"gitStateSha256":digest(json.dumps(original,sort_keys=True,separators=(",",":")).encode()),"launchUnchanged":True,"signedLaunchSha256":digest(json.dumps(before_launch,sort_keys=True,separators=(",",":")).encode()),"screenshot":shot.name,"screenshotSha256":digest(shot.read_bytes()),"setupObservationCount":len(ui.events)})
        emit(e/"branch-header-readonly-census.json",census)
    finally:
        emit(e/"branch-native-raw.json",ui.events);emit(e/"branch-native-diagnostics.json",bui.diag)
    # An intentionally non-admitting diagnostic: no branch action, no
    # external-check report, no full case replay or synthetic passing result.
    raise ValueError("diagnostic-only signed branch header census complete; no branch input issued")

def witness_nodes(e):
    witness=e.get("selectorWitness",{});return [witness[k] for k in ("field","dialog","headerOwner","historyPeer") if k in witness]+witness.get("leaves",[])
def process_roster(events,win):
    app=win["pid"];group=int(os.environ["GE_UI_PGID"]);need(os.getpgid(app)==group==app,"app is not exact kernel process-group leader")
    pids={n["pid"] for e in events for n in [e["node"],*witness_nodes(e)]}|{app};result=[]
    for pid in sorted(pids):
        need(type(pid) is int and pid>1 and os.getpgid(pid)==group,"foreign or retired AX process")
        stat=P(f"/proc/{pid}/stat").read_text().rsplit(")",1)[1].split();need(int(stat[2])==group,"AX group changed")
        result.append({"pid":pid,"ppid":int(stat[1]),"pgid":group,"start":stat[19],"exe":str(P(f"/proc/{pid}/exe").resolve(strict=True))})
    return result
def raw_ancestry(n,role,name):return [role,name] in n["ancestry"] or (role,name) in n["ancestry"]
def raw_within(outer,inner):
    # Both exact native geometry and ancestry prefix, not a nearby row.
    a,b,w,h=outer["rect"];x,y,ww,hh=inner["rect"]
    prefix=outer["ancestry"]+[[outer["role"],outer["name"]]]
    return inner["ancestry"][:len(prefix)]==prefix and a<=x<x+ww<=a+w and b<=y<y+hh<=b+h
def raw_visible(n):
    return all(n["states"].get(k) is True for k in ("VISIBLE","SHOWING")) and n["states"].get("DEFUNCT") is False and isinstance(n["rect"],list) and len(n["rect"])==4
def raw_button(n):
    return n["role"] in ("button","push button","toggle button") and n["attrs"].get("tag")=="button" and n["attrs"].get("computed-role")=="button" and n["attrs"].get("toolkit")=="WebKitGTK" and raw_visible(n) and n["states"].get("ENABLED") is True and n["states"].get("SENSITIVE") is True
def raw_readonly(n):
    if not raw_visible(n) or n["role"] not in ("heading","label","static","text","paragraph","section","status","status bar","group","grouping","panel") or n["states"].get("EDITABLE") is not False:return set()
    return {v for v in (n["name"],n["text"]) if isinstance(v,str)}
def raw_leaf(n):
    if not raw_visible(n) or n["role"] not in ("heading","label","static","text","paragraph","section") or n["states"].get("EDITABLE") is not False:return set()
    return {v for v in (n["name"],n["text"]) if isinstance(v,str)}
def validate_branch_witness(event,target,date):
    n=event["node"];w=event["selectorWitness"];need(set(w)=={"field","dialog","leaves"} and raw_button(n),"wrong branch selector witness")
    f,d=w["field"],w["dialog"];a=f["attrs"]
    need(d["role"]=="dialog" and raw_visible(d) and d["states"].get("ENABLED") is True and d["states"].get("SENSITIVE") is True and raw_within(d,f) and raw_within(d,n),"branch row not owned by the exact filter popup")
    need(raw_visible(f) and f["role"] in ("entry","text") and a.get("placeholder-text")=="Filter branches" and a.get("tag")=="input" and a.get("computed-role")=="textbox" and a.get("toolkit")=="WebKitGTK" and f["text"]==target and all(f["states"].get(k) is True for k in ("EDITABLE","FOCUSED","ENABLED","SENSITIVE")),"wrong exact live branch filter")
    leaves=w["leaves"];need(isinstance(leaves,list) and len(leaves)<=8 and all(raw_within(n,x) and target in raw_leaf(x) for x in leaves),"foreign branch leaf")
    need(normalize(n["name"]) in branch_names(target,date),"branch row not exact source target")
def validate_history_witness(event,owner,subject,sha,date):
    n=event["node"];w=event["selectorWitness"];need(set(w)=={"leaves"} and raw_button(n) and raw_ancestry(n,"scroll pane",owner),"wrong history row owner")
    leaves=w["leaves"];need(isinstance(leaves,list) and len(leaves)<=8 and all(raw_within(n,x) and raw_leaf(x)&{subject,sha[:7]} for x in leaves),"foreign history leaf")
    values={v for x in leaves for v in raw_leaf(x)}
    need(normalize(n["name"]) in history_names(subject,sha,date) or {subject,sha[:7]}<=values,"history row lacks exact subject and commit prefix")
def validate_events(root,proof,events,rows,win,processes,date,shot):
    need(isinstance(events,list) and 0<len(events)<=384 and isinstance(date,str) and re.fullmatch(r"(?:[5-9]|1[0-9]|20) years ago",date),"wrong native event/date roster")
    actual_pids={win["pid"]:win["exe"]};prior=0;right=0
    for e in events:
        n=e["node"];need(e["ocrFallback"] is False and re.fullmatch(r"[0-9]{4}-core-ax-observation\.png",e["screenshot"]) and raw_visible(n),"wrong exact native AX observation")
        idx=int(e["screenshot"][:4]);need(idx>prior,"nonmonotonic screenshot evidence");prior=idx
        raw=shot(e["screenshot"]);need(digest(raw)==e["screenshotSha256"],"native screenshot digest mismatch")
        w,h=png_size(raw);x,y,ww,hh=n["rect"];need(all(type(v) is int for v in n["rect"]) and 0<=x<x+ww<=w and 0<=y<y+hh<=h,"native AX target outside exact window")
        for observed in [n,*witness_nodes(e)]:
            ox,oy,ow,oh=observed["rect"];need(raw_visible(observed) and all(type(v) is int for v in observed["rect"]) and 0<=ox<ox+ow<=w and 0<=oy<oy+oh<=h,"selector witness outside actual screenshot")
            pid=observed["pid"];need(type(pid) is int and pid>1 and (pid==win["pid"] and observed["executable"]==win["exe"] or pid!=win["pid"] and P(observed["executable"]).name=="WebKitWebProcess" and set(P(observed["executable"]).parts)&{"webkit2gtk-4.0","webkit2gtk-4.1"}),"foreign AX process")
            need(pid not in actual_pids or actual_pids[pid]==observed["executable"],"AX PID executable changed");actual_pids[pid]=observed["executable"]
        clicks=[k for k in ("nativeClick","nativeRightClick") if k in e];need(len(clicks)<=1,"multiple native clicks")
        for k in clicks:
            px,py=e[k];need(type(px) is int and type(py) is int and x<=px<x+ww and y<=py<y+hh and n["states"].get("ENABLED") is True and n["states"].get("SENSITIVE") is True,"native click outside owned enabled target")
            if k=="nativeRightClick":right+=1;need(e["semanticTarget"].startswith("history-context:"),"unexpected right click")
        label=e["semanticTarget"];attrs=n["attrs"]
        def doc(owner):return "work-tab-"+quote(json.dumps(["repository",root+"/"+owner],separators=(",",":")),safe="~!*'()")
        def grd(owner):return "repo-grid-"+quote(root+"/"+owner,safe="~!*'()")
        if label=="work-tab-repositories" or label in {doc(OWNER),doc(CLEAN)}:
            name="Repositories" if label=="work-tab-repositories" else (OWNER if label==doc(OWNER) else CLEAN)
            need(n["name"]==name and n["role"]=="page tab" and attrs.get("id")==label and attrs.get("tag")=="button" and attrs.get("toolkit")=="WebKitGTK" and attrs.get("computed-role")==attrs.get("xml-roles")=="tab" and raw_ancestry(n,"page tab list","Work documents"),"wrong exact work document tab")
            if label!="work-tab-repositories":need(n["states"].get("SELECTED") is True and not clicks,"wrong selected exact repository document")
        elif label=="repo-list-listbox":
            need(n["name"]=="Repositories" and n["role"]=="list box" and attrs.get("id")==label and attrs.get("tag")=="div" and attrs.get("toolkit")=="WebKitGTK" and attrs.get("computed-role")==attrs.get("xml-roles")=="listbox" and raw_ancestry(n,"landmark","Local repositories") and not clicks,"wrong exact repository listbox")
        elif label in {grd(OWNER),grd(CLEAN)}:
            name=OWNER if label==grd(OWNER) else CLEAN
            need(normalize(n["name"])==name+" main" and n["role"]=="list item" and attrs.get("id")==label and attrs.get("tag")=="button" and attrs.get("toolkit")=="WebKitGTK" and attrs.get("computed-role")==attrs.get("xml-roles")=="option" and raw_ancestry(n,"list box","Repositories") and clicks==["nativeClick"],"wrong exact registered fixture path card")
        elif label=="Open repository":
            need(raw_button(n) and n["name"]==label and raw_ancestry(n,"panel","Repository actions") and not clicks,"wrong exact Repositories nav anchor")
        elif label in ("All worktrees","Local repositories"):
            need(n["role"]=="heading" and n["name"]==label and attrs.get("computed-role")=="heading" and attrs.get("tag")=="h2" and attrs.get("toolkit")=="WebKitGTK" and not clicks,"wrong exact Repositories heading")
        elif label=="Changes":
            need(n["name"]==label and n["role"]=="page tab" and attrs.get("tag")=="button" and attrs.get("toolkit")=="WebKitGTK" and attrs.get("computed-role")==attrs.get("xml-roles")=="tab" and n["states"].get("SELECTED") is True and not clicks,"wrong exact selected Changes tab")
        elif label in (DIALOG,"Check out commit "+proof["betaParent"][:7]+"?"):
            need(n["name"]==label and n["role"]=="dialog" and attrs.get("computed-role")=="dialog" and n["states"].get("ENABLED") is True and n["states"].get("SENSITIVE") is True and not clicks,"wrong exact source confirmation dialog")
        elif label.startswith("branch-header:"):
            _,owner,expected=label.split(":",2);names={expected}
            if expected.startswith("detached @ "):names.add(expected+" detached")
            need(owner in (OWNER,CLEAN) and set(e.get("selectorWitness",{}))=={"headerOwner"} and header_pair(n,e["selectorWitness"]["headerOwner"],expected,owner),"wrong exact owner branch header")
        elif label.startswith("branch-filter"):
            tag,target=label.split(":",1);a=n["attrs"]
            need(target in ("main",SAME,OVERLAP) and n["role"] in ("entry","text") and a.get("placeholder-text")=="Filter branches" and a.get("tag")=="input" and a.get("computed-role")=="textbox" and a.get("toolkit")=="WebKitGTK" and all(n["states"].get(k) is True for k in ("EDITABLE","ENABLED","SENSITIVE")) and any(x[0]=="dialog" for x in n["ancestry"]),"wrong exact branch filter identity")
            if tag in ("branch-filter-focused","branch-filter-value"):need(n["states"].get("FOCUSED") is True,"branch filter not focused")
            if tag=="branch-filter-value":need(n["text"]==target,"wrong exact branch filter value")
        elif label.startswith("branch-select:"):
            _,owner,target=label.split(":");need(owner in (OWNER,CLEAN) and target in ("main",SAME,OVERLAP) and clicks==["nativeClick"],"wrong source branch selection")
            validate_branch_witness(e,target,date)
        elif label.startswith("dirty-prompt:"):
            _,old,target=label.split(":");start="Bring your uncommitted changes along to "+target+", or stash them so "+old+" stays as you left it. "
            names={normalize(start+'"Pop latest stash" restores stashed changes later.'),normalize(start+"Stashed changes are put back on "+target+" once the switch lands.")}
            need(raw_ancestry(n,"dialog",DIALOG) and bool({normalize(v) for v in raw_readonly(n)}&names),"wrong exact dirty confirmation target/body")
        elif label=="overlap-refusal-status":
            need(raw_ancestry(n,"dialog",DIALOG) and bool({normalize(v) for v in raw_readonly(n)}&{REFUSAL,REFUSAL+REAPPLY}),"wrong exact refusal status")
        elif label.startswith("stash-reapply-"):
            need(n["name"]=="Reapply after switching" and n["role"] in ("check box","checkbox") and n["attrs"].get("computed-role")=="checkbox" and n["attrs"].get("xml-roles")=="checkbox" and n["attrs"].get("toolkit")=="WebKitGTK" and raw_ancestry(n,"dialog",DIALOG) and n["states"].get("CHECKED") is (label=="stash-reapply-checked"),"wrong exact reapply checkbox")
            need(clicks==(["nativeClick"] if label=="stash-reapply-toggle" else []),"wrong reapply checkbox action")
        elif label.startswith("dialog:"):
            _,dialog,button=label.split(":",2);disabled=button.endswith(":disabled");button=button.removesuffix(":disabled")
            need(n["name"]==button and n["role"] in ("button","push button","toggle button") and n["attrs"].get("tag")=="button" and n["attrs"].get("toolkit")=="WebKitGTK" and raw_ancestry(n,"dialog",dialog),"wrong exact confirm control")
            if disabled:need(not clicks and (n["states"].get("ENABLED") is False or n["states"].get("SENSITIVE") is False),"refused Bring not disabled")
            else:need(raw_button(n) and clicks==["nativeClick"],"wrong exact confirm action")
        elif label in ("history-row:"+proof["betaParent"][:7],"history-context:"+proof["betaParent"][:7]):
            validate_history_witness(e,CLEAN,"fixture tracked baseline",proof["betaParent"],date)
        elif label in ("history-tab:"+CLEAN,"history-tab-selected:"+CLEAN):
            selected=label.startswith("history-tab-selected:")
            need(set(e.get("selectorWitness",{}))=={"historyPeer"} and tab_pair(n,e["selectorWitness"]["historyPeer"],CLEAN,selected) and clicks==([] if selected else ["nativeClick"]),"wrong exact owned history tab transition")
        elif label=="Checkout commit":
            need(n["name"]==label and n["role"] in ("menu item","menu item checkbox","check menu item") and raw_ancestry(n,"menu",""),"wrong source-bound menu action")
        elif label=="detached-prompt:"+proof["betaParent"][:7]:
            title="Check out commit "+proof["betaParent"][:7]+"?"
            body="Your files move to that commit and HEAD detaches, so you won't be on a branch. Switching back to a branch returns everything to normal, and commits you make while detached need a new branch to keep them."
            need(raw_ancestry(n,"dialog",title) and body in {normalize(v) for v in raw_readonly(n)},"wrong exact detached confirmation target/body")
    need(right==2,"wrong detached history right-click count")
    need(isinstance(processes,list) and len(processes)==len(actual_pids) and {p["pid"] for p in processes}==set(actual_pids),"wrong actual AX process census")
    groups=set()
    for p in processes:
        need(set(p)=={"pid","ppid","pgid","start","exe"} and type(p["ppid"]) is int and p["ppid"]>0 and type(p["pgid"]) is int and p["pgid"]>1 and re.fullmatch(r"[1-9][0-9]*",p["start"]) and p["exe"]==actual_pids[p["pid"]],"wrong actual kernel PID identity");groups.add(p["pgid"])
    need(groups=={win["pid"]},"AX processes not exact app-owned kernel group")
    short=proof["betaParent"][:7];title="Check out commit "+short+"?"
    def document(owner):return "work-tab-"+quote(json.dumps(["repository",root+"/"+owner],separators=(",",":")),safe="~!*'()")
    def grid(owner):return "repo-grid-"+quote(root+"/"+owner,safe="~!*'()")
    def selected(owner):return (document(owner),"read")
    def open_repo(owner):
        return [("work-tab-repositories","read"),("work-tab-repositories","nativeClick"),("Open repository","read"),("All worktrees","read"),("Local repositories","read"),("repo-list-listbox","read"),("repo-list-listbox","read"),(grid(owner),"nativeClick"),selected(owner),selected(owner),("Changes","read")]
    def branch(owner,old,new,prompt=True):
        result=[selected(owner),("branch-header:"+owner+":"+old,"nativeClick"),("branch-filter:"+new,"nativeClick"),("branch-filter-focused:"+new,"read"),("branch-filter-value:"+new,"read"),("branch-select:"+owner+":"+new,"nativeClick")]
        if prompt:result.extend(((DIALOG,"read"),("dirty-prompt:"+old+":"+new,"read")))
        return result
    def header(owner,name):return [selected(owner),("branch-header:"+owner+":"+name,"read")]
    def btn(dialog,label):return ("dialog:"+dialog+":"+label,"nativeClick")
    def hist():return [selected(CLEAN),("history-row:"+short,"nativeClick"),("history-context:"+short,"nativeRightClick"),("Checkout commit","nativeClick"),(title,"read"),("detached-prompt:"+short,"read")]
    expected={"initial":[*open_repo(OWNER),*header(OWNER,"main")],"dirty-cancel-prompt":branch(OWNER,"main",SAME),"dirty-cancel":[btn(DIALOG,"Cancel"),*header(OWNER,"main")],
      "bring-prompt":branch(OWNER,"main",SAME),"bring":[btn(DIALOG,"Bring changes"),*header(OWNER,SAME)],
      "return-prompt":branch(OWNER,SAME,"main"),"return":[btn(DIALOG,"Bring changes"),*header(OWNER,"main")],
      "overlap-prompt":branch(OWNER,"main",OVERLAP),"overlap-refusal":[btn(DIALOG,"Bring changes"),("overlap-refusal-status","read"),("dialog:"+DIALOG+":Bring changes:disabled","read")],
      "overlap-cancel":[btn(DIALOG,"Cancel"),*header(OWNER,"main")],
      "stash-prompt":branch(OWNER,"main",SAME),"stash-reapply-selected":[("stash-reapply-unchecked","read"),("stash-reapply-toggle","nativeClick"),("stash-reapply-checked","read")],
      "stash-reapply":[btn(DIALOG,"Stash and switch"),*header(OWNER,SAME)],
      "stash-return-prompt":branch(OWNER,SAME,"main"),"stash-return":[btn(DIALOG,"Bring changes"),*header(OWNER,"main")],
      "detached-cancel-prompt":[*open_repo(CLEAN),selected(CLEAN),("history-tab:"+CLEAN,"nativeClick"),("history-tab-selected:"+CLEAN,"read"),*hist()],
      "detached-cancel":[btn(title,"Cancel"),*header(CLEAN,"main")],
      "detached-confirm-prompt":hist(),"detached":[btn(title,"Check out commit"),*header(CLEAN,"detached @ "+short)],
      "return-main":[*branch(CLEAN,"detached @ "+short,"main",False),*header(CLEAN,"main")]}
    def kind(e):
        if "nativeClick" in e:return "nativeClick"
        if "nativeRightClick" in e:return "nativeRightClick"
        return "read"
    end=0;shot_idx=0;expected_branch_counts=[]
    for row in rows:
        step=row["step"];start=end;end=row["eventCount"];need(type(end) is int and start<end<=len(events),"wrong exact journal/native event boundary")
        segment=events[start:end];want=expected[step]
        need([(e["semanticTarget"],kind(e)) for e in segment]==want,"incorrect complete native event roster at "+step)
        expected_branch_counts.extend(semantic for semantic,k in want if semantic.startswith("branch-select:"))
        for e in segment:
            if e["semanticTarget"]=="Changes":
                owner=OWNER if step=="initial" else CLEAN
                n=e["node"];need(n["name"]=="Changes" and raw_ancestry(n,"scroll pane",owner) and raw_ancestry(n,"page tab list","") and n["role"]=="page tab" and n["states"].get("SELECTED") is True,"wrong exact owner selected Changes")
        name=row["screenshot"];need(re.fullmatch(r"[0-9]{4}-git-branch-"+step+r"\.png",name),"wrong journal screenshot name");idx=int(name[:4]);need(shot_idx<idx and int(segment[-1]["screenshot"][:4])<idx and (end==len(events) or idx<int(events[end]["screenshot"][:4])),"journal screenshot not between exact phase observations")
        raw=shot(name);need(digest(raw)==row["screenshotSha256"],"journal screenshot digest");png_size(raw);shot_idx=idx
    need(end==len(events),"unlinked native observations")
    need([e["semanticTarget"] for e in events if e["semanticTarget"].startswith("branch-select:")]==expected_branch_counts,"unexpected branch row selection")
    need(sum(e["semanticTarget"]=="Checkout commit" and kind(e)=="nativeClick" for e in events)==2,"unexpected historical checkout action count")
    need(sum(e["semanticTarget"]=="dialog:"+DIALOG+":Bring changes" and kind(e)=="nativeClick" for e in events)==4,"unexpected Bring changes action count")
    need(sum(e["semanticTarget"]=="dialog:"+DIALOG+":Stash and switch" and kind(e)=="nativeClick" for e in events)==1,"unexpected explicit stash switch count")
    need(sum(e["semanticTarget"]=="stash-reapply-toggle" and kind(e)=="nativeClick" for e in events)==1,"unexpected reapply action count")
    need(sum(e["semanticTarget"]=="dialog:"+DIALOG+":Cancel" and kind(e)=="nativeClick" for e in events)==2,"unexpected dirty cancel count")
    need(sum(e["semanticTarget"]=="dialog:"+title+":Check out commit" and kind(e)=="nativeClick" for e in events)==1,"unexpected detached confirm count")
    need(sum(e["semanticTarget"]=="dialog:"+title+":Cancel" and kind(e)=="nativeClick" for e in events)==1,"unexpected detached cancel count")
def validate_evidence(evidence,require_report=False):
    get=lambda n:read(evidence/n)
    r=get("signed-branch-complete-candidate.json")
    need(set(r)=={"case","platform","root","proof","package","caseAdmitted","wholeAcceptanceCandidate","relativeDate"} and r["case"]==CASE and r["platform"]=="linux" and r["caseAdmitted"] is False and r["wholeAcceptanceCandidate"] is True,"wrong exact candidate scope")
    need(r["package"]=={"version":"0.15.111","sha256":SHA,"signatureVerified":True,"source":FROZEN,"tree":TREE} and get("executed-package.json")["asset"]["digest"]=="sha256:"+SHA,"wrong actual signed package proof")
    rows=[json.loads(x) for x in (evidence/"branch-journal.jsonl").read_text().splitlines()]
    validate_states(r["root"],r["proof"],rows)
    events=get("branch-native-raw.json");win=get("actual-window-identity.json");processes=get("branch-native-process-roster.json")
    validate_launch(r["root"],win,get("branch-native-launch.json"),processes)
    source=validate_provenance(lambda n:(evidence/n).read_bytes(),os.environ)
    def shot(n):
        p=evidence/n;need(p.is_file() and not p.is_symlink(),"missing exact screenshot");return p.read_bytes()
    validate_events(r["root"],r["proof"],events,rows,win,processes,r["relativeDate"],shot)
    checked=[json.loads(x) for x in (evidence/"external-checks.jsonl").read_text().splitlines()]
    need(len(checked)==1,"unexpected actual UI receipts");row=checked[0]
    need(row["caseId"]==CASE and row["result"]=="observed-passed-subcheck" and row["pid"]==win["pid"] and row["window"]==win["window"] and row["binaryPath"]==win["exe"] and row["details"]["partialCase"] is True and row["details"]["wholeAcceptanceCandidate"] is True and row["details"]["AXObservations"]==events and row["details"]["exactSteps"]==list(STEPS),"wrong native final receipt linkage")
    if require_report:
        report=get("external-ui-report.json")
        need(report["baselineAdmission"] is False and report["outcome"]=="subchecks-passed" and report["caseLane"]==CASE and report["checks"]==checked and report["sourceSha"]==source["sourceSha"] and source["productEquivalent"] is True and source["baselineSha"]==FROZEN and source["baselineTree"]==TREE,"wrong exact launcher outcome/source")
    return {"case":CASE,"platform":"linux","source":FROZEN,"wholeAcceptanceCandidate":True,"caseAdmitted":False,"nativeObservationCount":len(events),"exactGitStateChecks":len(rows),"packageSha256":SHA}
if __name__=="__main__":
    if len(sys.argv)==3 and sys.argv[1]=="--validate-evidence":print(json.dumps(validate_evidence(P(sys.argv[2]),True),sort_keys=True))
    else:observe()
