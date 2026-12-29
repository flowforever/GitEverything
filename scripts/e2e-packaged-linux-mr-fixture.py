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
    (root/"glab-config").mkdir(mode=0o700)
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
def respond(seed,host,method,raw_path,authorized,body=None):
    # The sole supported POST is exact read-only status GraphQL; no side
    # effects possible even if an unexpected product request is received.
    if host!=HOST:return 421,{"message":"wrong synthetic host"}
    if not authorized:return 401,{"message":"synthetic credential required"}
    if not raw_path.startswith("/") or raw_path.startswith("//"):return 400,{"message":"origin-form path required"}
    u=urlsplit(raw_path);path=u.path;q=parse_qs(u.query,keep_blank_values=True)
    row=mr(seed)
    if method=="POST" and path=="/api/graphql":
        query=(body or {}).get("query","")
        slots=re.findall(r'slot(\d+): project\(fullPath: "([^"]+)"\) \{ fullPath mergeRequest\(iid: "(\d+)"\)',query)
        if "mutation" in query.lower() or not slots or len(slots)>2 or any(int(n)!=i or repo!=PROJECT or int(iid)!=IID for i,(n,repo,iid) in enumerate(slots)):return 400,{"message":"unsupported read-only status query"}
        return 200,{"data":{"currentUser":{"id":"gid://gitlab/User/1"},**{f"slot{n}":{"fullPath":PROJECT,"mergeRequest":{"iid":str(IID),"approved":False,"headPipeline":None,"approvedBy":{"nodes":[]},"notes":{"nodes":[]}}} for n,*_ in slots}}}
    if method!="GET":return 405,{"message":"all mutating routes disabled"}
    if path=="/api/v4/user":return 200,person()
    if path=="/api/v4/version":return 200,{"version":"18.0.0","revision":"synthetic"}
    if path=="/api/v4/merge_requests":return 200,[row,mr(seed,DECOY)]
    match=re.fullmatch(r"/api/v4/projects/([^/]+)(?:/(.*))?",path)
    if not match:return 404,{"message":"unknown fixture route"}
    project=unquote(match[1]);project={"1":PROJECT,"2":DECOY}.get(project,project)
    if project not in (PROJECT,DECOY):return 404,{"message":"foreign project"}
    route=match[2] or "";row=mr(seed,project)
    if route=="":return 200,{"id":1 if project==PROJECT else 2,"path_with_namespace":project,"web_url":f"https://{HOST}/{project}","default_branch":"main"}
    if route=="merge_requests":return 200,[row]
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
def peer_owner(root,peer,server):
    inode=socket_inode(P("/proc/net/tcp").read_text(),peer,server)
    pid,fds=one_owner(exact_fd_owners(inode));child=process_identity(pid)
    need(child["exe"]=="/fixture-bin/glab" and child["ppid"]>0 and child["pid"]!=child["ppid"],"accepted socket is not exact genuine glab")
    exe=P(child["exe"]);need(exe.is_file() and exe.stat().st_size==51294370 and sha(exe.read_bytes())=="ad3139346a5212d2270ccd16f8ef2a6119407291e29008edefd783a1fb4c31d1","actual accepted glab executable changed")
    parent=process_identity(child["ppid"]);app=root/"release/squashfs-root/usr/bin/gitdesktop-flowforever"
    if parent["exe"]==str(app):
        need(parent["pid"]==parent["pgid"] and sha(app.read_bytes())=="47e08607dd50a4f41efc673ecde99a35e0d98081be50166fc5f60efaf0e140b9","actual signed app owner identity")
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
