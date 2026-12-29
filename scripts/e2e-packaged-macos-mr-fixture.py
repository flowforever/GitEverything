#!/usr/bin/python3 -I
"""Read-only private GitLab protocol fixture for signed MR core. No real account,
no credential discovery, no network beyond the dedicated sandboxed loopback."""
import argparse,ctypes,tarfile,hashlib,http.server,json,os,pathlib,re,socket,ssl,stat,subprocess,threading
from urllib.parse import urlsplit,parse_qs,unquote
P=pathlib.Path
HOST="127.0.0.1";PORT=18443;PROJECT="team/project";DECOY="team/other";IID=4
TOKEN="synthetic-e2e-token";TITLE="Fixture signed MR scope";OTHER_TITLE="Fixture foreign repository same IID"
OLD="FIXTURE_MR_OLD_LINE";NEW="FIXTURE_MR_NEW_HEAD_LINE";FILE="fixture-mr.txt"
def need(x,m):
    if not x:raise ValueError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def write(p,data):
    with p.open("x",encoding="utf8") as f:json.dump(data,f,sort_keys=True)
def read(p):
    need(p.is_file() and not p.is_symlink(),"fixture input invalid")
    return json.loads(p.read_text())
def git(repo,*a,write=False):
    need(write or a[0] in {"rev-parse","ls-files","status","for-each-ref","remote","show","diff","worktree","config"},"unexpected Git write")
    env={"PATH":"/usr/bin:/bin","HOME":str(repo.parent/"home"),"GIT_CONFIG_GLOBAL":str(repo.parent/"gitconfig"),"GIT_CONFIG_NOSYSTEM":"1","GIT_ALLOW_PROTOCOL":"file","GIT_TERMINAL_PROMPT":"0","LC_ALL":"C"}
    return subprocess.check_output(["/usr/bin/git","--no-optional-locks","-C",str(repo),*a],env=env,text=True,timeout=12).strip()
def snapshot(repo):
    path=repo/FILE
    need(path.resolve(strict=True)==path and not path.is_symlink(),"wrong actual working file")
    before=path.lstat()
    need(stat.S_ISREG(before.st_mode) and before.st_uid==os.geteuid() and before.st_nlink==1 and before.st_size==len((OLD+"\n").encode()),"invalid actual working file")
    with path.open("rb") as h:data=h.read()
    after=path.lstat()
    need((before.st_dev,before.st_ino,before.st_size,before.st_mtime_ns,before.st_ctime_ns)==(after.st_dev,after.st_ino,after.st_size,after.st_mtime_ns,after.st_ctime_ns) and data==(OLD+"\n").encode(),"actual working file changed")
    result={k:git(repo,*a) for k,a in {
      "head":("rev-parse","HEAD"),"tree":("rev-parse","HEAD^{tree}"),"index":("ls-files","--stage"),"indexFlags":("ls-files","-v"),
      "status":("status","--porcelain=v1","--untracked-files=all"),"refs":("for-each-ref","--format=%(refname) %(objectname)"),
      "remotes":("remote","-v"),"common":("rev-parse","--path-format=absolute","--git-common-dir")}.items()}
    need(result["indexFlags"]=="H "+FILE,"unexpected skip-worktree or assume-unchanged index flags")
    result["workingFileSha256"]=sha(data)
    return result
def context(root,env):
    need(env.get("GLAB_CHECK_UPDATE")==env.get("GLAB_SEND_TELEMETRY")=="false","genuine CLI update/telemetry not disabled")
    root=P(root).resolve(strict=True);repo=root/"FixtureRepo";profile=root/"home/Library/Application Support/io.github.flowforever.gitdesktop"
    need(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("RUNNER_OS")=="macOS" and env.get("GITHUB_REF")=="refs/heads/test/e2e-signed-macos-core-matrix" and env.get("GE_MAC_MR_ONLY")=="1","wrong dedicated Mac MR lane")
    need(root.parent==P(env["RUNNER_TEMP"]).resolve(strict=True) and re.fullmatch(r"ge-signed-mac-delivery\.[a-z0-9_]{8}",root.name) and root.stat().st_uid==os.geteuid() and root.stat().st_mode&0o777==0o700,"wrong exact synthetic root")
    return root,repo,profile
def seed(root,repo,profile):
    need(git(repo,"remote")=="" and git(repo,"status","--porcelain=v1","--untracked-files=all")=="" and not (repo/FILE).exists(),"not fresh Git repo")
    (repo/FILE).write_text(OLD+"\n")
    git(repo,"add","--",FILE,write=True);git(repo,"commit","-m","fixture MR base",write=True)
    base=git(repo,"rev-parse","HEAD")
    git(repo,"switch","-c","fixture/change-4",write=True)
    (repo/FILE).write_text(NEW+"\n")
    git(repo,"add","--",FILE,write=True);git(repo,"commit","-m","fixture exact MR head",write=True)
    head=git(repo,"rev-parse","HEAD")
    git(repo,"switch","main",write=True)
    git(repo,"remote","add","origin","https://"+HOST+"/"+PROJECT+".git",write=True)
    # Exact local objects only. No remote fetch/SSH. App can independently read
    # both real Git commits if the diff provider uses local source resolution.
    for name,oid in (("refs/remotes/origin/main",base),("refs/remotes/origin/fixture/change-4",head)):
        git(repo,"update-ref",name,oid,write=True)
    diff=git(repo,"diff",base,head,"--",FILE)
    hunk=diff[diff.index("@@ "):]+"\n"
    need(hunk=="@@ -1 +1 @@\n-"+OLD+"\n+"+NEW+"\n","unexpected actual Git hunk")
    need(git(repo,"show",base+":"+FILE)==OLD and git(repo,"show",head+":"+FILE)==NEW,"exact head/source line")
    data={"base":base,"head":head,"hunk":hunk,"git":snapshot(repo),"oldSha256":sha((OLD+"\n").encode()),"newSha256":sha((NEW+"\n").encode())}
    need(data["git"]["status"]=="","seed should be clean")
    write(root/"mr-seed.json",data)
    config=root/"glab-config";need(config.is_dir() and not list(config.iterdir()),"nonfresh private glab config")
    # Seed only the documented private per-host CLI configuration. The real
    # pinned glab must validate auth status through HTTPS before app launch;
    # no real login, keyring, public account, or TLS verification bypass.
    config_path=config/"config.yml"
    with config_path.open("x",encoding="utf8") as handle:
        handle.write("check_update: false\ntelemetry: false\nhost: "+HOST+"\nhosts:\n  "+HOST+":\n    token: "+TOKEN+"\n    user: fixture-user\n    api_host: "+HOST+":"+str(PORT)+"\n    api_protocol: https\n    git_protocol: https\n    use_keyring: false\n    ca_cert: "+str(root/"forge-tls/ca.pem")+"\n")
    config_path.chmod(0o600)
    d=root/"forge-tls";d.mkdir(mode=0o700)
    def openssl(*args):
        subprocess.run(["/usr/bin/openssl",*args],cwd=d,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True,timeout=25)
    (d/"ca.cnf").write_text("[req]\ndistinguished_name=dn\nx509_extensions=ca_ext\nprompt=no\n[dn]\nCN=Disposable MR fixture CA\n[ca_ext]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n")
    openssl("req","-x509","-newkey","rsa:2048","-nodes","-keyout","ca.key","-out","ca.pem","-days","1","-config","ca.cnf")
    openssl("req","-newkey","rsa:2048","-nodes","-keyout","leaf.key","-out","leaf.csr","-subj","/CN="+HOST)
    (d/"leaf.ext").write_text("basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:"+HOST+"\n")
    openssl("x509","-req","-in","leaf.csr","-CA","ca.pem","-CAkey","ca.key","-CAcreateserial","-days","1","-out","leaf.pem","-extfile","leaf.ext")
    for f in d.iterdir():f.chmod(0o600)
def person(user="fixture-user"):
    return {"id":1 if user=="fixture-user" else 2,"username":user,"name":user,"state":"active"}
def mr(seed,project=PROJECT):
    oid=seed["head"] if project==PROJECT else "a"*40
    base=seed["base"] if project==PROJECT else "b"*40
    pid=1 if project==PROJECT else 2
    return {"id":100+pid,"iid":IID,"title":TITLE if project==PROJECT else OTHER_TITLE,"description":"Synthetic private fixture description","web_url":f"https://{HOST}/{project}/-/merge_requests/{IID}","state":"opened","source_branch":"fixture/change-4","target_branch":"main","updated_at":"2026-01-01T00:00:00Z","created_at":"2026-01-01T00:00:00Z","author":person(),"assignees":[],"reviewers":[person("fixture-reviewer")],"labels":[],"draft":False,"work_in_progress":False,"sha":oid,"diff_refs":{"base_sha":base,"start_sha":base,"head_sha":oid},"source_project_id":pid,"target_project_id":pid,"head_pipeline":None,"has_conflicts":False,"detailed_merge_status":"mergeable","discussion_locked":False}
def read_status_graphql(query,variables):
    """Exact frozen gitlab_work::mr_status_query and gitlab::pr_list_ci.
    Only two synthetic same-IID project identities and read-only status fields."""
    if not isinstance(query,str) or len(query)>4096:return None
    slots=re.findall(r'slot(\d+): project\(fullPath: "([^"]+)"\) \{ fullPath mergeRequest\(iid: "(\d+)"\)',query)
    if slots and len(slots)<=2 and not variables and len({repo for _,repo,_ in slots})==len(slots) and all(int(n)==i and repo in (PROJECT,DECOY) and int(iid)==IID for i,(n,repo,iid) in enumerate(slots)):
        for personal in (True,False):
            fields="currentUser { id } " if personal else ""
            person_fields="approvedBy(first: 30) { nodes { id } } notes(last: 30, filter: ONLY_COMMENTS) { nodes { author { id } system body } }" if personal else ""
            for n,repo,iid in slots:fields+=f'slot{n}: project(fullPath: {json.dumps(repo)}) {{ fullPath mergeRequest(iid: "{iid}") {{ iid approved headPipeline {{ status }} {person_fields} }} }} '
            if query=="query { "+fields+" }":
                data={f"slot{n}":{"fullPath":repo,"mergeRequest":{"iid":str(IID),"approved":False,"headPipeline":None,**({"approvedBy":{"nodes":[]},"notes":{"nodes":[]}} if personal else {})}} for n,repo,_ in slots}
                if personal:data={"currentUser":{"id":"gid://gitlab/User/1"},**data}
                return {"data":data}
    ci='query($path:ID!){ project(fullPath: $path){ mergeRequests(iids: ["4"]){ nodes{ iid headPipeline{ status } } } } }'
    if query==ci and variables in ({"path":PROJECT},{"path":DECOY}):
        return {"data":{"project":{"mergeRequests":{"nodes":[{"iid":str(IID),"headPipeline":None}]}}}}
    return None
def query_value(q,key,default):
    values=q.get(key,[default]);need(len(values)==1,"duplicate query value")
    return values[0]
def list_for_scope(seed,q,project=None):
    # The actual frozen provider requests use these exact read filters. No
    # unknown query expands authority or returns an unrelated owner as assigned.
    scope=query_value(q,"scope","all");state=query_value(q,"state","opened")
    if scope not in ("all","created_by_me","assigned_to_me") or state not in ("opened","merged","closed","all"):return None
    reviewer=query_value(q,"reviewer_username","");labels=query_value(q,"labels","")
    if reviewer and (scope!="all" or reviewer not in ("fixture-user","fixture-reviewer")):return None
    projects=(project,) if project else (PROJECT,DECOY)
    rows=[mr(seed,p) for p in projects] if state in ("opened","all") and scope!="assigned_to_me" and reviewer!="fixture-user" and not labels else []
    if query_value(q,"source_branch","") not in ("","fixture/change-4"):rows=[]
    return rows
def empty_account_rows(path,q):
    # Exact read-only background endpoints observed on #293 from frozen
    # scope_endpoints/gitlab_work_todos; deliberately empty fixture dataset.
    if path=="/api/v4/issues":
        return [] if query_value(q,"state","opened")=="opened" and query_value(q,"scope","all") in ("created_by_me","assigned_to_me","all") else None
    if path=="/api/v4/todos":
        action=query_value(q,"action","");state=query_value(q,"state","pending");kind=query_value(q,"type","")
        return [] if state in ("pending","done") and action in ("","mentioned","directly_addressed") and kind in ("","MergeRequest") else None
    return None
def respond(seed,host,method,raw_path,authorized,body=None):
    # The sole supported POST is exact read-only status GraphQL; no side
    # effects possible even if an unexpected product request is received.
    if host!=HOST:return 421,{"message":"wrong synthetic host"}
    if not authorized:return 401,{"message":"synthetic credential required"}
    if not raw_path.startswith("/") or raw_path.startswith("//"):return 400,{"message":"origin-form path required"}
    u=urlsplit(raw_path);path=u.path;q=parse_qs(u.query,keep_blank_values=True)
    row=mr(seed)
    if method=="POST" and path=="/api/graphql":
        body=body if isinstance(body,dict) else {}
        if set(body)-{"query","variables","path"}:return 400,{"message":"unsupported read-only status query"}
        variables=body.get("variables",{})
        if "path" in body:
            if variables:return 400,{"message":"ambiguous GraphQL variables"}
            variables={"path":body["path"]}
        data=read_status_graphql(body.get("query",""),variables)
        return (200,data) if data is not None else (400,{"message":"unsupported read-only status query"})
    if method!="GET":return 405,{"message":"all mutating routes disabled"}
    if path=="/api/v4/user":return 200,person()
    if path=="/api/v4/version":return 200,{"version":"18.0.0","revision":"synthetic"}
    if path=="/api/v4/merge_requests":
        rows=list_for_scope(seed,q)
        return (200,rows) if rows is not None else (400,{"message":"unsupported account list scope"})
    if path in ("/api/v4/issues","/api/v4/todos"):
        rows=empty_account_rows(path,q)
        return (200,rows) if rows is not None else (400,{"message":"unsupported account background scope"})
    match=re.fullmatch(r"/api/v4/projects/([^/]+)(?:/(.*))?",path)
    if not match:return 404,{"message":"unknown fixture route"}
    project=unquote(match[1]);project={"1":PROJECT,"2":DECOY}.get(project,project)
    if project not in (PROJECT,DECOY):return 404,{"message":"foreign project"}
    route=match[2] or "";row=mr(seed,project)
    if route=="":return 200,{"id":1 if project==PROJECT else 2,"path_with_namespace":project,"web_url":f"https://{HOST}/{project}","default_branch":"main"}
    if route=="merge_requests":
        rows=list_for_scope(seed,q,project)
        return (200,rows) if rows is not None else (400,{"message":"unsupported project list scope"})
    if route=="labels":return 200,[]
    # A same-IID decoy cannot supply target head/diff data.
    if project!=PROJECT:return 404,{"message":"foreign same-IID detail refused"}
    match=re.fullmatch(r"merge_requests/4(?:/(.*))?",route)
    if not match:return 404,{"message":"unreviewed detail route"}
    tail=match[1] or ""
    if tail=="":return 200,row
    if tail=="changes":return 200,{**row,"changes":[{"old_path":FILE,"new_path":FILE,"new_file":False,"renamed_file":False,"deleted_file":False,"a_mode":"100644","b_mode":"100644","collapsed":False,"too_large":False,"diff":seed["hunk"]}],"overflow":False}
    if tail=="commits":return 200,[{"id":seed["head"],"short_id":seed["head"][:8],"title":"fixture exact MR head","message":"fixture exact MR head\n","author_name":"GitEverything Test","created_at":"2026-01-01T00:00:00Z"}]
    if tail in ("notes","discussions","resource_label_events","resource_state_events","draft_notes"):return 200,[]
    if tail=="reviewers":return 200,[{"user":person("fixture-reviewer"),"state":"unreviewed"}]
    if tail=="approvals":return 200,{"user_has_approved":False,"approved_by":[],"approvals_required":1,"approvals_left":1}
    return 404,{"message":"unreviewed MR route"}
ARCHIVE_SHA="130a413eb68d9f268e4a3e7c878c585f39663620e9f70124aa8fde9383ded6a0";ARCHIVE_BYTES=18585473
GLAB_SHA="490310ca401d85a0d402fc70bc788074d17896c1a9cea5934e55e9f991a044d4";GLAB_BYTES=52452192
def extract_glab(archive,dest):
    need(archive.resolve(strict=True)==archive and not archive.is_symlink() and archive.stat().st_size==ARCHIVE_BYTES,"wrong official glab archive size")
    with archive.open("rb") as f:need(hashlib.file_digest(f,"sha256").hexdigest()==ARCHIVE_SHA,"wrong official glab archive digest")
    with tarfile.open(archive,"r:gz") as t:
        members=t.getmembers();need(len(members)<1000 and len({m.name for m in members})==len(members),"unsafe official archive roster")
        for m in members:need(not P(m.name).is_absolute() and ".." not in P(m.name).parts and (m.isfile() or m.isdir()),"unsafe archive member")
        name=[m for m in members if m.name=="bin/glab"]
        need(len(name)==1 and name[0].isfile() and name[0].size==GLAB_BYTES,"wrong exact official glab member")
        with t.extractfile(name[0]) as src,dest.open("xb") as dst:
            total=0;h=hashlib.sha256()
            while b:=src.read(1024*1024):
                total+=len(b);need(total<=GLAB_BYTES,"oversized glab binary");h.update(b);dst.write(b)
        need(total==GLAB_BYTES and h.hexdigest()==GLAB_SHA and dest.open("rb").read(8)==bytes.fromhex("cffaedfe07000001"),"wrong Darwin amd64 Mach-O")
        dest.chmod(0o500)
def parse_lsof(raw,peer,server):
    need(peer[0]==server[0]==HOST and 0<peer[1]<65536 and server[1]==PORT,"foreign accepted fixture peer")
    target=f"{HOST}:{peer[1]}->{HOST}:{PORT}";matches=[];pid=None;fd=None
    for line in raw.splitlines():
        if line.startswith("p"):pid=int(line[1:]) if line[1:].isdigit() else None;fd=None
        elif line.startswith("f"):fd=int(line[1:]) if line[1:].isdigit() else None
        elif line.startswith("n") and line[1:]==target:
            need(pid is not None and pid>1 and fd is not None,"incomplete exact TCP socket owner");matches.append((pid,fd))
    need(len(matches)==1,"accepted socket has zero or multiple exact client file descriptors")
    return matches[0]
def socket_owner(peer,server):
    proc=subprocess.run(["/usr/sbin/lsof","-nP","-iTCP:"+str(PORT),"-sTCP:ESTABLISHED","-Fpfn"],capture_output=True,timeout=5)
    need(proc.returncode==0 and len(proc.stdout)<65536,"exact local TCP socket census unavailable")
    return parse_lsof(proc.stdout.decode("utf8"),peer,server)
def process_identity(pid,bridge):
    lib=ctypes.CDLL(str(bridge));f=lib.ge_mr_identity
    f.argtypes=[ctypes.c_int32,ctypes.POINTER(ctypes.c_uint64),ctypes.POINTER(ctypes.c_uint64),ctypes.POINTER(ctypes.c_uint32),ctypes.POINTER(ctypes.c_uint32),ctypes.POINTER(ctypes.c_uint32),ctypes.c_char_p,ctypes.c_uint32]
    f.restype=ctypes.c_int
    sec=ctypes.c_uint64();usec=ctypes.c_uint64();ppid=ctypes.c_uint32();uid=ctypes.c_uint32();euid=ctypes.c_uint32();path=ctypes.create_string_buffer(4096)
    need(f(pid,ctypes.byref(sec),ctypes.byref(usec),ctypes.byref(ppid),ctypes.byref(uid),ctypes.byref(euid),path,len(path))==1,"exact native process identity unavailable")
    return {"pid":pid,"ppid":ppid.value,"uid":uid.value,"euid":euid.value,"startSeconds":str(sec.value),"startMicroseconds":str(usec.value),"exe":path.value.decode("utf8")}
_verified_executables={}
_executable_lock=threading.Lock()
def checked_executable(path,expected_size,digest):
    # Cache only an already hashed immutable exact file identity, not process
    # ownership. Each request still independently verifies PID/FD/parent and
    # the live executable's dev/inode/size/mtime/ctime via fstat.
    need(path.resolve(strict=True)==path and not path.is_symlink(),"redirected executable identity")
    def ident(st):return (st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns,st.st_ctime_ns)
    with _executable_lock:
        fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC)
        try:
            before=os.fstat(fd);key=ident(before)
            need(stat.S_ISREG(before.st_mode) and (expected_size is None or before.st_size==expected_size),"wrong exact executable metadata")
            if _verified_executables.get((str(path),key))!=digest:
                with os.fdopen(fd,"rb",closefd=False) as handle:actual=hashlib.file_digest(handle,"sha256").hexdigest()
                need(actual==digest,"exact executable byte digest changed")
                _verified_executables[(str(path),key)]=actual
            need(ident(os.fstat(fd))==ident(path.lstat())==key,"executable identity changed")
        finally:os.close(fd)
    return key
def peer_owner(root,peer,server):
    pid,fd=socket_owner(peer,server);bridge=root/"mr-identity.dylib";child=process_identity(pid,bridge)
    glab=root/"fixture-bin/glab";need(child["exe"]==str(glab) and child["ppid"]>1,"accepted socket is not exact genuine Darwin glab")
    checked_executable(glab,GLAB_BYTES,GLAB_SHA)
    parent=process_identity(child["ppid"],bridge);app=root/"install/GitEverything.app/Contents/MacOS/gitdesktop-flowforever"
    if parent["exe"]==str(app):
        expected=read(root/"mr-app-owner.json")
        need(parent==expected and parent["pid"]!=pid,"actual signed app owner mismatch")
        checked_executable(app,None,read(root/"mr-app-digest.json")["sha256"]);kind="signed-app"
    else:
        expected=read(root/"mr-preflight-owner.json");need(parent==expected,"foreign preflight owner");kind="preflight"
    need(process_identity(pid,bridge)==child and process_identity(parent["pid"],bridge)==parent and socket_owner(peer,server)==(pid,fd),"actual accepted socket/owner changed")
    return {"kind":kind,"fd":fd,"peer":[peer[0],peer[1]],"server":[server[0],server[1]],"client":child,"parent":parent}
def serve(root,repo,profile):
    seed=read(root/"mr-seed.json");need(snapshot(repo)==seed["git"],"initial fixture Git changed")
    need({x[4][0] for x in socket.getaddrinfo(HOST,PORT,type=socket.SOCK_STREAM)}=={"127.0.0.1"},"private host resolution differs")
    journal=root/"mr-requests.jsonl";lock=threading.Lock()
    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def do_GET(self):self.handle_request()
        def do_POST(self):self.handle_request()
        def do_PUT(self):self.handle_request()
        def do_PATCH(self):self.handle_request()
        def do_DELETE(self):self.handle_request()
        def handle_request(self):
            # Verify the exact accepted TLS peer socket before and after
            # reading the request and constructing the response. Both samples
            # precede releasing the response so the genuine client must still
            # hold the same established socket.
            peer=self.client_address;local=self.connection.getsockname()
            ownership=peer_owner(root,peer,local)
            body=None
            if self.command=="POST":
                try:
                    n=int(self.headers.get("Content-Length","0"));need(0<n<=32768,"invalid read-only query length");body=json.loads(self.rfile.read(n))
                except (ValueError,TypeError):body={}
            auth=self.headers.get("Private-Token")==TOKEN or self.headers.get("Authorization")=="Bearer "+TOKEN
            need(self.headers.get("Host")==f"{HOST}:{PORT}","foreign actual TLS Host")
            status,data=respond(seed,HOST,self.command,self.path,auth,body)
            payload=json.dumps(data,separators=(",",":")).encode()
            need(peer_owner(root,peer,local)==ownership,"accepted request socket/owner changed before response")
            entry={"host":HOST,"method":self.command,"path":urlsplit(self.path).path,"status":status,"replySha256":sha(payload),"socketOwner":ownership}
            # No credentials, raw headers, request bodies or TLS private material.
            with lock:
                with journal.open("a",encoding="utf8") as f:f.write(json.dumps(entry)+"\n")
            self.send_response(status);self.send_header("Content-Type","application/json");self.send_header("Content-Length",str(len(payload)));self.send_header("X-Next-Page","");self.end_headers();self.wfile.write(payload)
    server=http.server.ThreadingHTTPServer(("127.0.0.1",PORT),Handler);server.daemon_threads=True
    tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.minimum_version=ssl.TLSVersion.TLSv1_2;tls.load_cert_chain(root/"forge-tls/leaf.pem",root/"forge-tls/leaf.key")
    server.socket=tls.wrap_socket(server.socket,server_side=True)
    write(root/"forge-ready.json",{"host":HOST,"port":PORT,"scope":"private loopback read-only synthetic forge"})
    return server

def verify_receipts(out):
    import importlib.util
    def load(name):
        spec=importlib.util.spec_from_file_location(name,P(__file__).with_name(name+".py"));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
    rp=load("e2e-signed-winmac-open-restart-proof");mac=load("e2e-signed-macos-core-kernel-proof");delivery=load("e2e-packaged-macos-portable-delivery")
    out=P(out).resolve(strict=True)
    def rd(n):return rp.read(out/n)
    seed=rd("mr-seed.json");base=seed["base"];head=seed["head"]
    need(base!=head and all(re.fullmatch("[a-f0-9]{40}",x) for x in (base,head)) and seed["hunk"]=="@@ -1 +1 @@\n-"+OLD+"\n+"+NEW+"\n" and seed["oldSha256"]==sha((OLD+"\n").encode()) and seed["newSha256"]==sha((NEW+"\n").encode()),"wrong exact synthetic comparison")
    confinement=rd("mr-confinement.json");policy='(version 1)(allow default)(deny network*)(allow network-outbound (remote ip "localhost:18443"))'
    need(confinement=={"allowed":True,"decoyDenied":True,"nonLoopbackDenied":True,"denialErrno":"permission","exactProfileSha256":sha(policy.encode()),"realProvider":False,"noHostFileChanges":True,"baselineAdmission":False},"exact native confinement preflight missing")
    pre=rd("mr-preflight.json");prior=rd("mr-preflight-requests.json")
    need(pre=={"realCli":True,"binarySha256":GLAB_SHA,"privateTls":True,"actualAuthStatus":True,"requestCount":len(prior),"actualSourceComparison":True,"baselineAdmission":False} and len(prior)>=3 and all(x["status"]==200 and x["socketOwner"]["kind"]=="preflight" for x in prior),"actual genuine CLI preflight absent")
    runtime=rd("mr-runtime.json");exe=runtime["exe"];root=P(exe).parents[4]
    need(root.parent==P("/Users/runner/work/_temp") and re.fullmatch(r"ge-signed-mac-delivery\.[a-z0-9_]{8}",root.name) and exe==str(root/"install/GitEverything.app/Contents/MacOS/gitdesktop-flowforever") and runtime["profile"]==str(root/"home/Library/Application Support/io.github.flowforever.gitdesktop"),"wrong exact private signed root")
    k=mac.kernel(runtime["kernelIdentity"],runtime["pid"],exe)
    ready=rd("mr-kernel-readiness.json");win=ready["window"];frame=mac.traversal(win["ready"]["axTraversal"])["windowRect"]
    need(ready["kernelIdentity"]==win["kernelIdentity"]==k and win["pid"]==runtime["pid"] and win["window"]==runtime["window"] and win["foregroundVerified"] is True,"wrong owned runtime lifetime")
    def owned(x):return x["pid"]==runtime["pid"] and x["window"]==runtime["window"] and x["kernelIdentity"]==k
    pkg=rd("native-ui-package-proof.json");copied=rd("mr-copied-package.json");name,size,digest=rp.SLOTS["macos"]
    need(pkg["asset"]=={"name":name,"bytes":size,"digest":digest} and tuple(pkg["producer"][x] for x in ("jobId","artifactId","metadataSize","sha256"))==rp.PRODUCERS["macos"] and copied["exactExecutableSha256"]==runtime["exeSha256"] and copied["nativeCodeSignVerified"] is copied["actualMountReadOnly"] is copied["readOnlyAttach"] is True and runtime["sourceAssetSha256"]==digest[7:],"wrong exact signed package")
    parent=runtime["socketParentIdentity"]
    need(parent["pid"]==runtime["pid"] and parent["exe"]==exe and parent["startSeconds"]==k["startSeconds"] and parent["startMicroseconds"]==k["startMicroseconds"] and str(parent["ppid"])==k["parentPid"],"actual socket owner differs from native kernel")
    rows=rd("mr-actual-requests.json")
    status,response=respond(seed,HOST,"GET","/api/v4/projects/team%2Fproject/merge_requests/4/changes",True)
    expected=sha(json.dumps(response,separators=(",",":")).encode());need(status==200,"wrong expected actual provider response")
    for row in [*prior,*rows]:
        o=row["socketOwner"];child=o["client"]
        need(row["host"]==HOST and row["method"] in ("GET","POST") and (row["method"]!="POST" or row["path"]=="/api/graphql") and o["peer"][0]==HOST and o["server"]==[HOST,PORT] and type(o["fd"]) is int and o["fd"]>=0 and child["exe"]==str(root/"fixture-bin/glab") and child["ppid"]==o["parent"]["pid"] and child["pid"]!=o["parent"]["pid"],"wrong exact owned genuine CLI socket")
    need(all(x["socketOwner"]["kind"]=="signed-app" and x["socketOwner"]["parent"]==parent and "/team%2fother/" not in x["path"].lower() and "/projects/2/" not in x["path"] for x in rows) and any(x["path"].endswith("/merge_requests/4/changes") and x["replySha256"]==expected and x["status"]==200 for x in rows) and any(x["path"]=="/api/v4/user" and x["status"]==200 for x in rows),"actual app child did not prove exact read-only provider head")
    mrid="work-tab-"+__import__("urllib.parse",fromlist=["quote"]).quote(json.dumps([HOST,PROJECT,IID],separators=(",",":")),safe="~!*'()")
    repoid=rp.ids(str(root/"FixtureRepo"),"macos")["tab"]
    for phase,op,label,ancestor in (("pulls","mr-repo-pulls","Merge Requests","FixtureRepo"),("open","mr-open-row",TITLE,"FixtureRepo"),("changes","mr-changes","Changes (1)","Review sections"),("file","mr-file",FILE,"Changed files"),("review","mr-review","Review","Review sections")):
        loc=rd("mr-"+phase+"-locator.json");act=rd("mr-"+phase+"-action.json");c=loc["control"]
        need(owned(loc) and owned(act) and loc["operation"]==act["operation"]==op and loc["locatorOnly"] is True and act["once"] is True and act["globalInputPosted"] is False and act["control"]==c and c["label"]==label and c["ancestorLabel"]==ancestor and c["selected"]["id"]==(repoid if phase in ("pulls","open") else mrid) and c["selected"]["selected"] is True and c["unique"] is c["pressAvailable"] is True and mac.contained(frame,c["bounds"]) and mac.contained(frame,c["selected"]["bounds"]),"wrong exact source native MR control")
        if phase=="open":need(c["mode"] in ("exact-aggregate","two-distinct-leaves"),"wrong MR exact row witness")
    diff=rd("mr-diff.json");review=rd("mr-review.json")
    for item,op in ((diff,"mr-read-diff"),(review,"mr-read-review")):
        need(owned(item) and item["operation"]==op and item["selected"]["id"]==mrid and item["selected"]["selected"] is True and item["locatorOnly"] is item["noAction"] is True and item["globalInputPosted"] is False,"wrong exact retained MR selection")
    need(diff["group"]=="Diff of "+FILE and mac.contained(frame,diff["groupBounds"]) and [x["token"] for x in diff["tokens"]]==[OLD,NEW] and all(x["readOnly"] is True and mac.contained(diff["groupBounds"],x["bounds"]) for x in diff["tokens"]),"wrong exact read-only diff tokens")
    need(review["reviewContext"]=="Review 4 · 1 Changed files · HEAD "+head[:8] and mac.contained(frame,review["bounds"]),"wrong exact review HEAD context")
    exit=rd("mr-exit.json");need(exit["kernelIdentity"]==exit["request"]["kernelIdentity"]==k and exit["postExitGit"]==seed["git"],"wrong protected Git or normal retirement")
    delivery.validate_exit(win,exit["request"],exit["retired"],exit["exitCode"],cleanup_signal_used=False)
    need(rd("mr-cleanup.json")=={"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"noFixtureAppRunning":True,"forcedCleanup":False,"realProfileAbsent":True,"signedAssetUnchanged":True,"baselineAdmission":False},"exact private cleanup missing")
    return {"scope":"actual signed Mac private Forge MR candidate; receipt review required","baselineAdmission":False,"caseAdmitted":False,"criteria":["actual-private-forge-host-repo-iid","changes-diff-exact-head-line-content","review-entry-retains-mr-scope"]}
