"""Offline exact Git-state, AX witness and ordered receipt guard tests."""
import copy,hashlib,importlib.util,json,pathlib,struct,unittest,zlib
from urllib.parse import quote
P=pathlib.Path
def load():
    p=P(__file__).with_name("e2e-packaged-linux-branch-complete.py");s=importlib.util.spec_from_file_location("branch",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
m=load();ROOT="/tmp/ge-packaged-ui.Abc123";DATE="7 years ago"
def fixture():
    base=b"base\n".hex();dirty=b"base\nchanged\n".hex();idx,tree=m.index_for(base);idx2,tree2=m.index_for(dirty)
    a={"head":"1"*40,"tree":tree,"branch":"main","index":idx,"refs":"refs/heads/"+m.SAME+" "+"1"*40+"\nrefs/heads/"+m.OVERLAP+" "+"2"*40+"\nrefs/heads/main "+"1"*40,"status":"M "+m.FILE,"file":dirty,"stashes":[],"remote":"","root":ROOT+"/"+m.OWNER,"common":ROOT+"/"+m.OWNER+"/.git"}
    b={**a,"head":"3"*40,"tree":tree2,"index":idx2,"refs":"refs/heads/main "+"3"*40,"status":"","root":ROOT+"/"+m.CLEAN,"common":ROOT+"/"+m.CLEAN+"/.git"}
    proof={"overlapHead":"2"*40,"overlapParent":"1"*40,"overlapBytes":b"other branch overlap\n".hex(),"betaParent":"4"*40,"betaParentTree":tree,"betaParentIndex":"100644 blob "+idx.split()[1]+"\t"+m.FILE,"betaParentBytes":base}
    original={m.OWNER:a,m.CLEAN:b}
    same={m.OWNER:{**a,"branch":m.SAME},m.CLEAN:b};detached={m.OWNER:a,m.CLEAN:{**b,"head":"4"*40,"tree":tree,"index":idx,"branch":"","file":base}}
    rows=[{"step":x,"git":copy.deepcopy(same if x in ("bring","return-prompt","stash-reapply","stash-return-prompt") else detached if x=="detached" else original)} for x in m.STEPS]
    return proof,rows
def png():
    def chunk(k,v):return struct.pack(">I",len(v))+k+v+struct.pack(">I",zlib.crc32(k+v))
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",300,300,8,2,0,0,0))+chunk(b"IDAT",zlib.compress((b"\0"+b"\0"*900)*300))+chunk(b"IEND",b"")
def native():
    proof,rows=fixture();raw=png();win={"pid":123,"window":456,"exe":ROOT+"/release/squashfs-root/usr/bin/gitdesktop-flowforever","exeSha256":m.BINARY_SHA,"profile":ROOT+"/data/io.github.flowforever.gitdesktop","scope":"actual release AppRun window"};events=[];index=0
    state={"VISIBLE":True,"SHOWING":True,"DEFUNCT":False,"EDITABLE":False,"FOCUSED":False,"ENABLED":True,"SENSITIVE":True}
    def node(name="",role="static",anc=(),attrs=None,text=None,rect=None,states=None):
        return {"name":name,"role":role,"ancestry":list(anc),"attrs":attrs or {},"text":text,"states":{**state,**(states or {})},"rect":rect or [20,30,50,60],"pid":123,"executable":win["exe"]}
    button={"tag":"button","computed-role":"button","toolkit":"WebKitGTK"}
    textbox={"tag":"input","computed-role":"textbox","toolkit":"WebKitGTK","placeholder-text":"Filter branches"}
    dialog=node(role="dialog",rect=[1,1,290,290])
    def add(label,n,kind=None,witness=None):
        nonlocal index
        index+=1;e={"semanticTarget":label,"node":n,"ocrFallback":False,"screenshot":f"{index:04d}-core-ax-observation.png","screenshotSha256":m.digest(raw)}
        if kind:
            x,y,w,h=n["rect"];e[kind]=[x+w//2,y+h//2]
        if witness:e["selectorWitness"]=witness
        events.append(e)
    def doc(owner):return "work-tab-"+quote(json.dumps(["repository",ROOT+"/"+owner],separators=(",",":")),safe="~!*'()")
    def grid(owner):return "repo-grid-"+quote(ROOT+"/"+owner,safe="~!*'()")
    def selected(owner):add(doc(owner),node(owner,"page tab",[["page tab list","Work documents"]],{"id":doc(owner),"tag":"button","toolkit":"WebKitGTK","computed-role":"tab","xml-roles":"tab"},states={"SELECTED":True}))
    def open_repo(owner):
        attrs={"id":"work-tab-repositories","tag":"button","toolkit":"WebKitGTK","computed-role":"tab","xml-roles":"tab"}
        n=node("Repositories","page tab",[["page tab list","Work documents"]],attrs)
        add("work-tab-repositories",n);add("work-tab-repositories",n,"nativeClick")
        add("Open repository",node("Open repository","button",[["panel","Repository actions"]],button))
        for label in ("All worktrees","Local repositories"):add(label,node(label,"heading",attrs={"computed-role":"heading","tag":"h2","toolkit":"WebKitGTK"}))
        n=node("Repositories","list box",[["landmark","Local repositories"]],{"id":"repo-list-listbox","tag":"div","toolkit":"WebKitGTK","computed-role":"listbox","xml-roles":"listbox"})
        add("repo-list-listbox",n);add("repo-list-listbox",n)
        add(grid(owner),node(owner+" main","list item",[["list box","Repositories"]],{"id":grid(owner),"tag":"button","toolkit":"WebKitGTK","computed-role":"option","xml-roles":"option"}),"nativeClick")
        selected(owner);selected(owner);add("Changes",node("Changes","page tab",[["scroll pane",owner],["page tab list",""]],{"tag":"button","toolkit":"WebKitGTK","computed-role":"tab","xml-roles":"tab"},states={"SELECTED":True}))
    def header(owner,label,click=False):
        selected(owner)
        group=[["document web","gitdesktop"],["section",""],["group",""]]
        n=node(label,"button",group,button,rect=[100,30,50,60])
        peer=node("Worktrees for "+owner,"combo box",group,button,rect=[20,30,70,60])
        add("branch-header:"+owner+":"+label,n,"nativeClick" if click else None,{"headerOwner":peer})
    def choose(owner,old,target,dirty=True):
        header(owner,old,True)
        field=node("","entry",[["dialog",""]],textbox,text=target,states={"EDITABLE":True,"FOCUSED":True})
        add("branch-filter:"+target,field,"nativeClick");add("branch-filter-focused:"+target,field);add("branch-filter-value:"+target,field)
        n=node(target+" "+DATE,"button",[["dialog",""]],button)
        add("branch-select:"+owner+":"+target,n,"nativeClick",{"field":field,"dialog":dialog,"leaves":[]})
        if dirty:
            add(m.DIALOG,node(m.DIALOG,"dialog",attrs={"computed-role":"dialog"}))
            prompt="Bring your uncommitted changes along to "+target+", or stash them so "+old+' stays as you left it. "Pop latest stash" restores stashed changes later.'
            add("dirty-prompt:"+old+":"+target,node(prompt,anc=[["dialog",m.DIALOG]]))
    def btn(title,label,disabled=False):
        add("dialog:"+title+":"+label+(":disabled" if disabled else ""),node(label,"button",[["dialog",title]],button,states={"ENABLED":not disabled,"SENSITIVE":not disabled}),None if disabled else "nativeClick")
    short=proof["betaParent"][:7];title="Check out commit "+short+"?"
    def history():
        selected(m.CLEAN)
        n=node("fixture tracked baseline "+short+" GitEverything Test "+DATE,"button",[["scroll pane",m.CLEAN]],button)
        add("history-row:"+short,n,"nativeClick",{"leaves":[]});add("history-context:"+short,n,"nativeRightClick",{"leaves":[]})
        add("Checkout commit",node("Checkout commit","menu item",[["menu",""]]),"nativeClick")
        add(title,node(title,"dialog",attrs={"computed-role":"dialog"}))
        body="Your files move to that commit and HEAD detaches, so you won't be on a branch. Switching back to a branch returns everything to normal, and commits you make while detached need a new branch to keep them."
        add("detached-prompt:"+short,node(body,anc=[["dialog",title]]))
    def mark(step):
        nonlocal index
        r=next(x for x in rows if x["step"]==step);index+=1;r.update(eventCount=len(events),screenshot=f"{index:04d}-git-branch-{step}.png",screenshotSha256=m.digest(raw))
    open_repo(m.OWNER);header(m.OWNER,"main");mark("initial")
    choose(m.OWNER,"main",m.SAME);mark("dirty-cancel-prompt");btn(m.DIALOG,"Cancel");header(m.OWNER,"main");mark("dirty-cancel")
    choose(m.OWNER,"main",m.SAME);mark("bring-prompt");btn(m.DIALOG,"Bring changes");header(m.OWNER,m.SAME);mark("bring")
    choose(m.OWNER,m.SAME,"main");mark("return-prompt");btn(m.DIALOG,"Bring changes");header(m.OWNER,"main");mark("return")
    choose(m.OWNER,"main",m.OVERLAP);mark("overlap-prompt");btn(m.DIALOG,"Bring changes");add("overlap-refusal-status",node(m.REFUSAL+m.REAPPLY,anc=[["dialog",m.DIALOG]]));btn(m.DIALOG,"Bring changes",True);mark("overlap-refusal");btn(m.DIALOG,"Cancel");header(m.OWNER,"main");mark("overlap-cancel")
    choose(m.OWNER,"main",m.SAME);mark("stash-prompt")
    checkbox={"tag":"span","computed-role":"checkbox","xml-roles":"checkbox","toolkit":"WebKitGTK"}
    for label,checked,click in (("stash-reapply-unchecked",False,None),("stash-reapply-toggle",False,"nativeClick"),("stash-reapply-checked",True,None)):
        add(label,node("Reapply after switching","check box",[["dialog",m.DIALOG]],checkbox,states={"CHECKED":checked}),click)
    mark("stash-reapply-selected");btn(m.DIALOG,"Stash and switch");header(m.OWNER,m.SAME);mark("stash-reapply")
    choose(m.OWNER,m.SAME,"main");mark("stash-return-prompt");btn(m.DIALOG,"Bring changes");header(m.OWNER,"main");mark("stash-return")
    open_repo(m.CLEAN);selected(m.CLEAN)
    group=[["document web","gitdesktop"],["scroll pane",m.CLEAN],["page tab list",""]]
    attrs={"tag":"button","toolkit":"WebKitGTK","computed-role":"tab","xml-roles":"tab"}
    for selected_history in (False,True):
        hist=node("View history","page tab",group,attrs,rect=[100,30,70,60],states={"SELECTED":selected_history})
        changes=node("Changes","page tab",group,attrs,rect=[20,30,70,60],states={"SELECTED":not selected_history})
        add(("history-tab-selected:" if selected_history else "history-tab:")+m.CLEAN,hist,None if selected_history else "nativeClick",{"historyPeer":changes})
    history();mark("detached-cancel-prompt");btn(title,"Cancel");header(m.CLEAN,"main");mark("detached-cancel")
    history();mark("detached-confirm-prompt");btn(title,"Check out commit");header(m.CLEAN,"detached @ "+short);mark("detached")
    choose(m.CLEAN,"detached @ "+short,"main",False);header(m.CLEAN,"main");mark("return-main")
    processes=[{"pid":123,"ppid":2,"pgid":123,"start":"100","exe":win["exe"]}]
    return proof,rows,events,win,processes,raw
class Test(unittest.TestCase):
    def test_exact_popup_and_history_selectors(self):
        # Actual read-only signed AX helper source is used, not a generic mock.
        def load_aux(name,path):
            s=importlib.util.spec_from_file_location(name,path);x=importlib.util.module_from_spec(s)
            import sys
            sys.modules[name]=x;s.loader.exec_module(x);return x
        here=P(__file__).parent
        c=load_aux("test_branch_core",here/"e2e-packaged-ax-core.py")
        a=load_aux("test_branch_ax",here/"e2e-packaged-diff-ax.py")
        def n(name,role,ancestor=(),attrs=None,text=None,rect=(20,30,50,60),**states):
            return a.Node(name,role,123,"/fixture",rect,{"VISIBLE":True,"SHOWING":True,"DEFUNCT":False,"ENABLED":True,"SENSITIVE":True,"EDITABLE":False,"FOCUSED":False,**states},tuple(ancestor),"",attrs or {},text,None,None,None)
        button={"tag":"button","computed-role":"button","toolkit":"WebKitGTK"}
        field=n("","entry",(("dialog",""),),{"tag":"input","computed-role":"textbox","toolkit":"WebKitGTK","placeholder-text":"Filter branches"},m.SAME,EDITABLE=True,FOCUSED=True)
        dialog=n("","dialog",rect=(0,0,300,300))
        row=n(m.SAME+" "+DATE,"button",(("dialog",""),),button)
        self.assertEqual(m.branch_match(c,[dialog,field,row],m.SAME,DATE),[row])
        from dataclasses import replace
        for bad in (replace(row,name=m.SAME+"-extra "+DATE),replace(row,ancestry=(("dialog","other"),)),replace(row,attrs={**button,"toolkit":"Other"}),replace(row,rect=(290,290,22,22))):
            self.assertEqual(m.branch_match(c,[dialog,field,bad],m.SAME,DATE),[])
        self.assertEqual(m.branch_match(c,[dialog,replace(field,text=m.OVERLAP),row],m.SAME,DATE),[])
        self.assertEqual(m.branch_match(c,[dialog,field,row,row],m.SAME,DATE),[row,row]) # caller's unique wait refuses
        h=n("fixture tracked baseline "+"4"*7+" GitEverything Test "+DATE,"button",(("scroll pane",m.CLEAN),),button)
        self.assertEqual(m.history_match(c,[h],m.CLEAN,"fixture tracked baseline","4"*40,DATE),[h])
        self.assertEqual(m.history_match(c,[h],m.OWNER,"fixture tracked baseline","4"*40,DATE),[])
        self.assertEqual(m.history_match(c,[h],m.CLEAN,"fixture tracked baseline","9"*40,DATE),[])
    def test_complete_git_state_and_tamper(self):
        p,r=fixture();m.validate_states(ROOT,p,r)
        for step,owner,key,val in (("dirty-cancel",m.OWNER,"file",""),("bring",m.OWNER,"branch","main"),("return",m.OWNER,"head","9"*40),("overlap-refusal",m.OWNER,"index",""),("overlap-cancel",m.OWNER,"refs",""),("stash-reapply-selected",m.OWNER,"stashes",["9"*40]),("stash-reapply",m.OWNER,"file",""),("stash-return",m.OWNER,"index",""),("detached-cancel",m.CLEAN,"head","9"*40),("detached",m.CLEAN,"branch","main"),("detached",m.CLEAN,"file",b"other".hex()),("return-main",m.CLEAN,"status","M e2e-file.txt")):
            q=copy.deepcopy(r);next(x for x in q if x["step"]==step)["git"][owner][key]=val
            with self.assertRaises(ValueError):m.validate_states(ROOT,p,q)
        for key,val in (("overlapParent","9"*40),("overlapBytes",""),("betaParentTree","9"*40),("betaParentIndex","wrong")):
            with self.assertRaises(ValueError):m.validate_states(ROOT,{**p,key:val},r)
        with self.assertRaises(ValueError):m.validate_states(ROOT,p,r[:-1])
    def test_history_structural_leaf_roles(self):
        p,r,ev,win,ps,raw=native();row=copy.deepcopy(next(e for e in ev if e["semanticTarget"].startswith("history-row:")));row["node"]["name"]="aggregate"
        n=row["node"];prefix=n["ancestry"]+[[n["role"],n["name"]]]
        def leaf(name):return {"role":"static","name":name,"text":name,"ancestry":prefix,"rect":[22,32,20,10],"states":{"VISIBLE":True,"SHOWING":True,"DEFUNCT":False,"EDITABLE":False}}
        row["selectorWitness"]={"leaves":[leaf("fixture tracked baseline"),leaf(p["betaParent"][:7])]}
        m.validate_history_witness(row,m.CLEAN,"fixture tracked baseline",p["betaParent"],DATE)
        for k,v in (("role","button"),("text","foreign"),("ancestry",[["scroll pane",m.OWNER]])):
            q=copy.deepcopy(row);q["selectorWitness"]["leaves"][0][k]=v
            if k=="text":q["selectorWitness"]["leaves"][0]["name"]="foreign"
            with self.assertRaises(ValueError):m.validate_history_witness(q,m.CLEAN,"fixture tracked baseline",p["betaParent"],DATE)
    def test_exact_signed_launch_identity(self):
        _,_,_,win,ps,_=native()
        a={"pid":123,"pgid":123,"ppid":2,"start":"100","window":456,"exe":win["exe"],"exeSha256":m.BINARY_SHA,"profile":win["profile"],"packageSha256":m.SHA,"networkInterfaces":["lo"]}
        proof={"before":a,"after":copy.deepcopy(a)};m.validate_launch(ROOT,win,proof,ps)
        for k,v in (("pgid",124),("exeSha256","0"*64),("profile",ROOT+"/foreign"),("networkInterfaces",["lo","eth0"]),("packageSha256","0"*64),("start","199")):
            b={**a,k:v}
            with self.assertRaises(ValueError):m.validate_launch(ROOT,win,{"before":a,"after":b},ps)
        with self.assertRaises(ValueError):m.validate_launch(ROOT,{**win,"exeSha256":"0"*64},proof,ps)
        with self.assertRaises(ValueError):m.validate_launch(ROOT,win,proof,[{**ps[0],"pgid":124}])
    def test_readonly_header_census_is_classified_only(self):
        _,_,ev,_,_,_=native()
        event=next(x for x in ev if x["semanticTarget"].startswith("branch-header:"))
        raw=copy.deepcopy(event["node"]);peer=copy.deepcopy(event["selectorWitness"]["headerOwner"])
        raw["role"]="combo box";raw["name"]="main";raw["text"]="PRIVATE-unknown-text"
        q=m.header_census([peer,raw],m.OWNER,"main",(0,0,300,120))
        self.assertTrue(q["diagnosticOnly"]);self.assertFalse(q["caseAdmitted"]);self.assertFalse(q["branchInputIssued"])
        self.assertEqual(q["candidateCount"],1);self.assertEqual(q["candidates"][0]["role"],"combo box")
        self.assertEqual(q["candidates"][0]["nameClass"],"expected-branch-exact")
        self.assertEqual(q["candidates"][0]["textClass"],"other")
        self.assertNotIn("PRIVATE-unknown-text",json.dumps(q));self.assertNotIn(raw["executable"],json.dumps(q))
        with self.assertRaises(ValueError):m.header_census([raw],m.OWNER,"main",(0,0,300,120))
        with self.assertRaises(ValueError):m.header_census([peer,peer,raw],m.OWNER,"main",(0,0,300,120))
    def test_complete_native_receipts_and_tamper(self):
        p,r,ev,win,ps,raw=native();m.validate_events(ROOT,p,ev,r,win,ps,DATE,lambda _:raw)
        def at(prefix):return next(i for i,e in enumerate(ev) if e["semanticTarget"].startswith(prefix))
        ordinary=copy.deepcopy(ev);ordinary[at("branch-header:")]["selectorWitness"]["headerOwner"]["role"]="button"
        m.validate_events(ROOT,p,ordinary,r,win,ps,DATE,lambda _:raw)
        mutations=[]
        for prefix,key,val in (("branch-header:FixtureRepo:main","name","other"),("branch-filter-value:","text","foreign"),("branch-select:","name","FixtureBranch-other "+DATE),("dirty-prompt:","name","wrong target"),("overlap-refusal-status","name","refusal-like"),("history-row:","name","fixture tracked baseline 9999999 GitEverything Test "+DATE),("detached-prompt:","name","wrong confirmation")):
            a=copy.deepcopy(ev);a[at(prefix)]["node"][key]=val;mutations.append(a)
        a=copy.deepcopy(ev);a[at("branch-select:")]["selectorWitness"]["field"]["text"]="foreign";mutations.append(a)
        a=copy.deepcopy(ev);a[at("branch-select:")]["selectorWitness"]["dialog"]["rect"]=[1,1,3,3];mutations.append(a)
        a=copy.deepcopy(ev);a[at("history-context:")]["nativeRightClick"]=[999,999];mutations.append(a)
        a=copy.deepcopy(ev);a[at("history-context:")].pop("nativeRightClick");mutations.append(a)
        a=copy.deepcopy(ev);a[at("dialog:"+m.DIALOG+":Bring changes:disabled")]["node"]["states"].update(ENABLED=True,SENSITIVE=True);mutations.append(a)
        a=copy.deepcopy(ev);a[at("history-tab:")]["node"]["ancestry"]=[["menu","Other"]];mutations.append(a)
        for key,value in (("name","Worktrees for Other"),("role","entry"),("pid",124),("rect",[10,200,70,60]),("ancestry",[["document web","foreign"]]),("attrs",{"tag":"button","toolkit":"Other","computed-role":"button"})):
            a=copy.deepcopy(ev);a[at("branch-header:")]["selectorWitness"]["headerOwner"][key]=value;mutations.append(a)
        a=copy.deepcopy(ev);a[at("branch-header:")]["node"]["role"]="combo box";mutations.append(a)
        a=copy.deepcopy(ev);a[at("branch-header:")]["selectorWitness"]["headerOwner"]["attrs"]["computed-role"]="combobox";mutations.append(a)
        for key,value in (("name","Other"),("pid",124),("rect",[10,200,70,60]),("ancestry",[["document web","foreign"]]),("states",{"SELECTED":False})):
            a=copy.deepcopy(ev);a[at("history-tab:")]["selectorWitness"]["historyPeer"][key]=value;mutations.append(a)
        a=copy.deepcopy(ev);a[at("stash-reapply-checked")]["node"]["states"]["CHECKED"]=False;mutations.append(a)
        a=copy.deepcopy(ev);a[at("stash-reapply-toggle")]["node"]["ancestry"]=[["dialog","Other"]];mutations.append(a)
        a=copy.deepcopy(ev);a[at("stash-reapply-toggle")].pop("nativeClick");mutations.append(a)
        a=copy.deepcopy(ev);a[at("work-tab-")]["semanticTarget"]="arbitrary extra click";mutations.append(a)
        a=copy.deepcopy(ev);a[at("repo-grid-")]["node"]["attrs"]["id"]="wrong";mutations.append(a)
        a=copy.deepcopy(ev);a[at("Changes")]["node"]["states"]["SELECTED"]=False;mutations.append(a)
        a=copy.deepcopy(ev);a[at("branch-select:")]["selectorWitness"]["dialog"]["states"]["ENABLED"]=False;mutations.append(a)
        a=copy.deepcopy(ev);a[at("branch-select:")]["selectorWitness"]["field"]["states"]["FOCUSED"]=False;mutations.append(a)
        for a in mutations:
            with self.assertRaises(ValueError):m.validate_events(ROOT,p,a,r,win,ps,DATE,lambda _:raw)
        # A valid extra app-owned click with adjusted timestamps must still
        # fail solely because it is not in the exact phase roster.
        a=copy.deepcopy(ev);j=copy.deepcopy(r)
        for x in a:x["screenshot"]=f"{int(x['screenshot'][:4])+2:04d}"+x["screenshot"][4:]
        for x in j:x["screenshot"]=f"{int(x['screenshot'][:4])+2:04d}"+x["screenshot"][4:];x["eventCount"]+=1
        injected=copy.deepcopy(ev[0]);injected["semanticTarget"]="unrequested-owned-click";injected["screenshot"]="0001-core-ax-observation.png";injected["nativeClick"]=[40,50]
        with self.assertRaisesRegex(ValueError,"incorrect complete native event roster"):m.validate_events(ROOT,p,[injected,*a],j,win,ps,DATE,lambda _:raw)
        for k,v in (("pgid",0),("pgid",124),("exe","/foreign"),("start","0")):
            with self.assertRaises(ValueError):m.validate_events(ROOT,p,ev,r,win,[{**ps[0],k:v}],DATE,lambda _:raw)
        a=copy.deepcopy(r);a[4]["eventCount"]-=1
        with self.assertRaises(ValueError):m.validate_events(ROOT,p,ev,a,win,ps,DATE,lambda _:raw)
        with self.assertRaises(ValueError):m.validate_events(ROOT,p,ev,r,win,ps,DATE,lambda _:raw[:-1])
if __name__=="__main__":unittest.main()
