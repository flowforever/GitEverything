#!/usr/bin/python3 -I
"""Read-only private GitLab protocol fixture for signed MR core. No real account,
no credential discovery, no network beyond the hosted container loopback."""
import argparse,hashlib,http.server,json,os,pathlib,re,socket,ssl,stat,subprocess,threading
from urllib.parse import urlsplit,parse_qs,unquote
P=pathlib.Path
HOST="gitlab.e2e.test";PROJECT="team/project";DECOY="team/other";IID=4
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
    return subprocess.check_output(["git","--no-optional-locks","-C",str(repo),*a],text=True,timeout=12).strip()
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
def context():
    e=os.environ;root=P(e["GE_UI_ROOT"]);repo=root/"FixtureRepo";profile=root/"data/io.github.flowforever.gitdesktop"
    need(e.get("GE_PACKAGED_CONTAINER")=="offline-fixture" and e.get("GE_UI_CASE")==e.get("GE_UI_AX_SCENARIO")=="core-mr-review-diff","foreign signed lane")
    need(root.parent==P("/tmp") and re.fullmatch(r"ge-packaged-ui\.[A-Za-z0-9]{6}",root.name) and root.resolve(strict=True)==root and root.stat().st_uid==os.geteuid() and root.stat().st_mode&0o777==0o700,"invalid private root")
    need({p.name for p in P("/sys/class/net").iterdir()}=={"lo"} and all(x.split()[0]=="lo" and x.split()[1]!="00000000" for x in P("/proc/net/route").read_text().splitlines()[1:]) and all(x.split()[-1]=="lo" for x in P("/proc/net/ipv6_route").read_text().splitlines()),"nonloopback route")
    need(not any(e.get(x) for x in ("GH_TOKEN","GITHUB_TOKEN","GH_ENTERPRISE_TOKEN","GITLAB_ACCESS_TOKEN","OAUTH_TOKEN","HTTP_PROXY","HTTPS_PROXY","ALL_PROXY","http_proxy","https_proxy","all_proxy")),"ambient credentials/proxy")
    need(e["GE_UI_REPO"]==str(repo) and e["GE_UI_PROFILE"]==str(profile) and e["GE_UI_EVIDENCE"]=="/evidence" and repo.resolve(strict=True)==repo and (repo/".git").is_dir() and not (repo/".git").is_symlink(),"foreign checkout/profile")
    need(e.get("GITLAB_TOKEN") in (None,TOKEN) and e.get("GITLAB_HOST") in (None,HOST),"foreign GitLab credential or authority")
    need(e["HOME"]==str(root/"home") and e["GIT_CONFIG_GLOBAL"]==str(root/"gitconfig") and e["GIT_ALLOW_PROTOCOL"]=="file" and e["GIT_CONFIG_NOSYSTEM"]=="1","foreign Git scope")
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
    config=root/"glab-config";config.mkdir(mode=0o700)
    # Seed only the documented private per-host CLI configuration. The real
    # pinned glab must validate auth status through HTTPS before app launch;
    # no real login, keyring, public account, or TLS verification bypass.
    config_path=config/"config.yml"
    with config_path.open("x",encoding="utf8") as handle:
        handle.write("host: "+HOST+"\nhosts:\n  "+HOST+":\n    token: "+TOKEN+"\n    user: fixture-user\n    api_host: "+HOST+"\n    api_protocol: https\n    git_protocol: https\n    use_keyring: false\n")
    config_path.chmod(0o600)
    d=root/"forge-tls";d.mkdir(mode=0o700)
    def openssl(*args):
        subprocess.run(["/usr/bin/openssl",*args],cwd=d,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True,timeout=25)
    openssl("req","-x509","-newkey","rsa:2048","-nodes","-keyout","ca.key","-out","ca.pem","-days","1","-subj","/CN=Disposable MR fixture CA","-addext","basicConstraints=critical,CA:TRUE","-addext","keyUsage=critical,keyCertSign,cRLSign")
    openssl("req","-newkey","rsa:2048","-nodes","-keyout","leaf.key","-out","leaf.csr","-subj","/CN="+HOST)
    (d/"leaf.ext").write_text("basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:"+HOST+"\n")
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
def tcp_endpoint(address):
    # /proc/net/tcp uses host-order hex IPv4 and network-order port value.
    return socket.inet_aton(address[0])[::-1].hex().upper()+":"+f"{address[1]:04X}"
def socket_inode(rows,peer,server):
    require_peer=peer[0]==server[0]=="127.0.0.1" and 0<peer[1]<65536 and server[1]==443
    need(require_peer,"nonloopback/foreign accepted socket")
    a,b=tcp_endpoint(peer),tcp_endpoint(server)
    found=[]
    for line in rows.splitlines()[1:]:
        q=line.split()
        if len(q)>=10 and q[1]==a and q[2]==b and q[3]=="01":
            need(q[9].isdigit() and int(q[9])>0,"unowned TCP socket")
            found.append(q[9])
    need(len(found)==1,"accepted TCP peer does not have one exact client socket inode")
    return found[0]
def process_identity(pid):
    path=P("/proc")/str(pid)
    tail=path.joinpath("stat").read_text().rsplit(")",1)[1].split()
    status=path.joinpath("status").read_text()
    parent=re.findall(r"^PPid:\s*([0-9]+)$",status,re.M)
    need(len(tail)>=20 and len(parent)==1 and int(parent[0])==int(tail[1]),"unstable kernel process parent")
    return {"pid":int(pid),"ppid":int(tail[1]),"pgid":int(tail[2]),"start":tail[19],"exe":str(path.joinpath("exe").resolve(strict=True))}
def exact_fd_owners(inode):
    # Scope is private Docker pid namespace; inspect ONLY socket-inode links,
    # not arbitrary process args, environment or user content.
    clients={}
    wanted="socket:["+inode+"]"
    for path in P("/proc").iterdir():
        if not path.name.isdigit():continue
        try:
            fds=[]
            for fd in (path/"fd").iterdir():
                try:
                    if os.readlink(fd)==wanted:fds.append(int(fd.name))
                except FileNotFoundError:continue
            if fds:clients[int(path.name)]=sorted(fds)
        except FileNotFoundError:continue
    return clients
def one_owner(clients):
    need(len(clients)==1,"accepted socket inode belongs to zero or multiple processes")
    pid,fds=next(iter(clients.items()))
    need(type(pid) is int and pid>0 and fds and all(type(x) is int and x>=0 for x in fds),"invalid exact client FD roster")
    return pid,fds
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
    inode=socket_inode(P("/proc/net/tcp").read_text(),peer,server)
    pid,fds=one_owner(exact_fd_owners(inode));child=process_identity(pid)
    need(child["exe"]=="/fixture-bin/glab" and child["ppid"]>0 and child["pid"]!=child["ppid"],"accepted socket is not exact genuine glab")
    exe=P(child["exe"]);checked_executable(exe,51294370,"ad3139346a5212d2270ccd16f8ef2a6119407291e29008edefd783a1fb4c31d1")
    need(os.stat(P("/proc")/str(pid)/"exe").st_ino==exe.stat().st_ino and os.stat(P("/proc")/str(pid)/"exe").st_dev==exe.stat().st_dev,"accepted glab process executable inode mismatch")
    parent=process_identity(child["ppid"]);app=root/"release/squashfs-root/usr/bin/gitdesktop-flowforever"
    if parent["exe"]==str(app):
        need(parent["pid"]==parent["pgid"],"actual signed app owner process group")
        checked_executable(app,None,"47e08607dd50a4f41efc673ecde99a35e0d98081be50166fc5f60efaf0e140b9")
        need(os.stat(P("/proc")/str(parent["pid"])/"exe").st_ino==app.stat().st_ino and os.stat(P("/proc")/str(parent["pid"])/"exe").st_dev==app.stat().st_dev,"actual app process executable inode mismatch")
        kind="signed-app"
    else:
        pre=read(root/"mr-preflight-owner.json")
        need(parent==pre and parent["exe"]==str(P("/usr/bin/python3").resolve(strict=True)),"foreign preflight process owner")
        kind="preflight"
    need(process_identity(pid)==child and process_identity(parent["pid"])==parent and socket_inode(P("/proc/net/tcp").read_text(),peer,server)==inode and one_owner(exact_fd_owners(inode))==(pid,fds),"accepted socket/owner changed during attribution")
    return {"kind":kind,"inode":inode,"fds":fds,"peer":[peer[0],peer[1]],"server":[server[0],server[1]],"client":child,"parent":parent}
def serve(root,repo,profile):
    seed=read(root/"mr-seed.json");need(snapshot(repo)==seed["git"],"initial fixture Git changed")
    need({x[4][0] for x in socket.getaddrinfo(HOST,443,type=socket.SOCK_STREAM)}=={"127.0.0.1"},"private host resolution differs")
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
            status,data=respond(seed,self.headers.get("Host"),self.command,self.path,auth,body)
            payload=json.dumps(data,separators=(",",":")).encode()
            need(peer_owner(root,peer,local)==ownership,"accepted request socket/owner changed before response")
            entry={"host":self.headers.get("Host"),"method":self.command,"path":urlsplit(self.path).path,"status":status,"replySha256":sha(payload),"socketOwner":ownership}
            # No credentials, raw headers, request bodies or TLS private material.
            with lock:
                with journal.open("a",encoding="utf8") as f:f.write(json.dumps(entry)+"\n")
            self.send_response(status);self.send_header("Content-Type","application/json");self.send_header("Content-Length",str(len(payload)));self.send_header("X-Next-Page","");self.end_headers();self.wfile.write(payload)
    server=http.server.ThreadingHTTPServer(("127.0.0.1",443),Handler);server.daemon_threads=True
    tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.minimum_version=ssl.TLSVersion.TLSv1_2;tls.load_cert_chain(root/"forge-tls/leaf.pem",root/"forge-tls/leaf.key")
    server.socket=tls.wrap_socket(server.socket,server_side=True)
    write(root/"forge-ready.json",{"host":HOST,"port":443,"scope":"private loopback read-only synthetic forge"})
    server.serve_forever()
if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument("mode",choices=("seed","serve"));a=parser.parse_args()
    (seed if a.mode=="seed" else serve)(*context())
