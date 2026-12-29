#!/usr/bin/env python3
"""Proposed Windows loopback-only signed MR fixture adapter.
Uses the exact existing Linux MR response model, but no Linux process or network
assumptions. Never runs unless caller establishes and records Windows host gate.
"""
import datetime,hashlib,http.server,ipaddress,json,os,pathlib,ssl,stat,subprocess,sys,threading
from urllib.parse import urlsplit
import importlib.util
P=pathlib.Path
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    mod=importlib.util.module_from_spec(spec);sys.modules[name]=mod;spec.loader.exec_module(mod);return mod
f=load("mr_protocol",P(__file__).with_name("e2e-packaged-linux-mr-fixture.py"))
o=load("mr_owner",P(__file__).with_name("e2e-signed-windows-mr-kernel-owner.py"))
HOST="127.0.0.1";PORT=18443;f.HOST=HOST
need=f.need
def context():
    e=os.environ
    need(os.name=="nt" and e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Windows" and e.get("GE_WIN_MATRIX_SCENARIO")=="core-mr-review-diff" and e.get("GE_SIGNED_NATIVE_UI")=="core-mr-review-diff" and e.get("GITHUB_REF")=="refs/heads/test/e2e-signed-windows-core-matrix","not exact disposable Windows MR lane")
    root=P(e["GE_WIN_MR_ROOT"]);temp=P(e["RUNNER_TEMP"])
    need(root.parent==temp and root.name.startswith("ge-signed-win-ui-") and len(root.name)==49 and str(root.resolve(strict=True)).casefold()==str(root).casefold(),"not exact private fixture root")
    need(not getattr(root.lstat(),"st_file_attributes",0)&0x400,"reparse root")
    need(e["GIT_ALLOW_PROTOCOL"]=="file" and e["GIT_CONFIG_NOSYSTEM"]=="1" and e["GIT_CONFIG_GLOBAL"]==str(root/"gitconfig") and e["GLAB_CONFIG_DIR"]==str(root/"glab-config"),"wrong isolated Git/CLI environment")
    need(e.get("GLAB_CHECK_UPDATE")==e.get("GLAB_SEND_TELEMETRY")=="false","genuine CLI update/telemetry not disabled")
    need(e.get("GITLAB_TOKEN") in (None,f.TOKEN) and not any(e.get(x) for x in ("GH_TOKEN","GITHUB_TOKEN","GH_ENTERPRISE_TOKEN","OAUTH_TOKEN","OPENAI_API_KEY","ANTHROPIC_API_KEY")),"foreign credential")
    return root,root/"FixtureRepo"
def snapshot(repo):
    path=repo/f.FILE
    data=(f.OLD+"\n").encode()
    o.file_identity(path,len(data),f.sha(data))
    result={k:f.git(repo,*a) for k,a in {"head":("rev-parse","HEAD"),"tree":("rev-parse","HEAD^{tree}"),"index":("ls-files","--stage"),"indexFlags":("ls-files","-v"),"status":("status","--porcelain=v1","--untracked-files=all"),"refs":("for-each-ref","--format=%(refname) %(objectname)"),"remotes":("remote","-v"),"common":("rev-parse","--path-format=absolute","--git-common-dir")}.items()}
    need(result["indexFlags"]=="H "+f.FILE and not result["status"],"Git index/working fixture changed")
    result["workingFileSha256"]=f.sha(data)
    return result
def seed(root,repo):
    need(f.git(repo,"remote")=="" and f.git(repo,"status","--porcelain=v1","--untracked-files=all")=="" and f.git(repo,"ls-files")=="","not empty synthetic Git seed")
    for n,v in (("user.name","GitEverything Test"),("user.email","test@example.invalid"),("commit.gpgsign","false"),("core.autocrlf","false")):f.git(repo,"config","--local",n,v,write=True)
    (repo/f.FILE).write_bytes((f.OLD+"\n").encode())
    f.git(repo,"add","--",f.FILE,write=True);f.git(repo,"commit","-m","fixture MR base",write=True);base=f.git(repo,"rev-parse","HEAD")
    f.git(repo,"switch","-c","fixture/change-4",write=True);(repo/f.FILE).write_bytes((f.NEW+"\n").encode())
    f.git(repo,"add","--",f.FILE,write=True);f.git(repo,"commit","-m","fixture exact MR head",write=True);head=f.git(repo,"rev-parse","HEAD")
    f.git(repo,"switch","main",write=True)
    f.git(repo,"remote","add","origin","https://"+HOST+"/"+f.PROJECT+".git",write=True)
    for name,oid in (("refs/remotes/origin/main",base),("refs/remotes/origin/fixture/change-4",head)):f.git(repo,"update-ref",name,oid,write=True)
    diff=f.git(repo,"diff",base,head,"--",f.FILE);hunk=diff[diff.index("@@ "):]+"\n"
    need(hunk=="@@ -1 +1 @@\n-"+f.OLD+"\n+"+f.NEW+"\n","unexpected exact Git hunk")
    f.write(root/"mr-seed.json",{"base":base,"head":head,"hunk":hunk,"git":snapshot(repo),"oldSha256":f.sha((f.OLD+"\n").encode()),"newSha256":f.sha((f.NEW+"\n").encode())})
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes,serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.x509.oid import NameOID,ExtendedKeyUsageOID
    d=root/"forge-tls";d.mkdir()
    now=datetime.datetime.now(datetime.timezone.utc)
    ca=rsa.generate_private_key(public_exponent=65537,key_size=2048);leaf=rsa.generate_private_key(public_exponent=65537,key_size=2048)
    ca_name=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,"Disposable MR fixture CA")]);leaf_name=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,HOST)])
    def builder(subject,issuer,key):
        return x509.CertificateBuilder().subject_name(subject).issuer_name(issuer).public_key(key.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-datetime.timedelta(minutes=2)).not_valid_after(now+datetime.timedelta(hours=3))
    cac=builder(ca_name,ca_name,ca).add_extension(x509.BasicConstraints(ca=True,path_length=0),critical=True).add_extension(x509.KeyUsage(False,False,False,False,False,True,True, None,None),critical=True).sign(ca,hashes.SHA256())
    lc=builder(leaf_name,ca_name,leaf).add_extension(x509.BasicConstraints(ca=False,path_length=None),critical=True).add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address(HOST)),x509.IPAddress(ipaddress.ip_address(os.environ["GE_WIN_MR_DECOY_IP"]))]),critical=False).add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),critical=False).sign(ca,hashes.SHA256())
    for name,data in (("ca.pem",cac.public_bytes(serialization.Encoding.PEM)),("leaf.pem",lc.public_bytes(serialization.Encoding.PEM)),("leaf.key",leaf.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))):
        with (d/name).open("xb") as h:h.write(data)
    config=root/"glab-config/config.yml"
    with config.open("x",encoding="utf8") as h:
        h.write("check_update: false\ntelemetry: false\nhost: "+HOST+"\nhosts:\n  "+HOST+":\n    token: "+f.TOKEN+"\n    user: fixture-user\n    api_host: "+HOST+":"+str(PORT)+"\n    api_protocol: https\n    git_protocol: https\n    use_keyring: false\n    ca_cert: "+json.dumps(str(d/"ca.pem"))+"\n")
def serve(root,repo):
    need(snapshot(repo)==f.read(root/"mr-seed.json")["git"],"initial Git changed")
    seed=f.read(root/"mr-seed.json");journal=root/"mr-requests.jsonl";lock=threading.Lock()
    glab=root/"fixture-bin/glab.exe"
    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self,*a):pass
        def do_GET(self):self.route()
        def do_POST(self):self.route()
        def do_PUT(self):self.route()
        def do_PATCH(self):self.route()
        def do_DELETE(self):self.route()
        def route(self):
            peer=self.client_address;local=self.connection.getsockname()
            # Exact marker contains fixture-authorized prior live app or
            # direct preflight process; never infer authority from a request.
            marker=f.read(root/"mr-owner.json")
            need(marker["kind"] in ("signed-app","preflight"),"wrong owner mode")
            parent=marker["parent"];exe=P(parent["exe"])
            if marker["kind"]=="signed-app":
                need(o.same_path(exe,root/"installed/gitdesktop-flowforever.exe"),"foreign signed app path")
            else:need(o.same_path(exe,P(sys.executable)),"foreign preflight image")
            with o.owned_request(peer,local,glab,exe,marker["exeSha256"],parent) as ownership:
                body=None
                if self.command=="POST":
                    try:
                        n=int(self.headers.get("Content-Length","0"));need(0<n<=32768,"invalid query length");body=json.loads(self.rfile.read(n))
                    except (ValueError,TypeError):body={}
                host=self.headers.get("Host")
                need(host==HOST+":"+str(PORT),"foreign actual TLS Host")
                auth=self.headers.get("Private-Token")==f.TOKEN or self.headers.get("Authorization")=="Bearer "+f.TOKEN
                status,data=f.respond(seed,HOST,self.command,self.path,auth,body)
                payload=json.dumps(data,separators=(",",":")).encode()
            # Exited verified context before releasing response; no owner race
            # inferred from response success. Exact route and hash only.
            entry={"host":HOST,"method":self.command,"path":urlsplit(self.path).path,"status":status,"replySha256":f.sha(payload),"socketOwner":{"kind":marker["kind"],**ownership}}
            with lock:
                with journal.open("a",encoding="utf8") as h:h.write(json.dumps(entry)+"\n")
            self.send_response(status);self.send_header("Content-Type","application/json");self.send_header("Content-Length",str(len(payload)));self.send_header("X-Next-Page","");self.end_headers();self.wfile.write(payload)
    server=http.server.ThreadingHTTPServer((HOST,PORT),Handler);server.daemon_threads=True
    tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.minimum_version=ssl.TLSVersion.TLSv1_2;tls.load_cert_chain(root/"forge-tls/leaf.pem",root/"forge-tls/leaf.key")
    server.socket=tls.wrap_socket(server.socket,server_side=True)
    f.write(root/"forge-ready.json",{"host":HOST,"port":PORT,"scope":"private Windows loopback TLS synthetic Forge"})
    server.serve_forever()
def preflight(root,repo):
    glab=root/"fixture-bin/glab.exe";o.file_identity(glab,o.GLAB_SIZE,o.GLAB_SHA)
    need(os.environ.get("GITLAB_HOST")==HOST and os.environ.get("GITLAB_TOKEN")==f.TOKEN and os.environ["PATH"].split(os.pathsep)[0].casefold()==str(glab.parent).casefold(),"wrong genuine private glab environment")
    exe=P(sys.executable);digest=f.sha(exe.read_bytes());k=o.api()
    with o.held(k,os.getpid()) as h:parent=o.identity(k,h,os.getpid())
    marker=root/"mr-owner.json";f.write(marker,{"kind":"preflight","parent":parent,"exeSha256":digest})
    def call(*args,combined=False):
        p=subprocess.run([str(glab),*args],cwd=repo,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=20)
        need(p.returncode==0 and len(p.stdout)+len(p.stderr)<=2097152,"genuine private glab preflight failed")
        return p.stdout+p.stderr if combined else p.stdout
    try:
        need(b"1.105.0" in call("--version"),"wrong genuine CLI version")
        auth=call("auth","status","--hostname",HOST,combined=True)
        need(HOST.encode() in auth and b"fixture-user" in auth,"wrong genuine private auth")
        user=json.loads(call("api","--hostname",HOST,"user"));need(user["username"]=="fixture-user" and user["id"]==1,"wrong fixture user")
        rows=json.loads(call("api","--hostname",HOST,"projects/team%2Fproject/merge_requests?state=opened&per_page=100"))
        need(len(rows)==1 and rows[0]["iid"]==4 and rows[0]["web_url"]=="https://"+HOST+"/team/project/-/merge_requests/4","wrong genuine MR list")
        detail=json.loads(call("api","--hostname",HOST,"projects/team%2Fproject/merge_requests/4/changes"));seed=f.read(root/"mr-seed.json")
        need(detail["sha"]==seed["head"] and detail["diff_refs"]=={"base_sha":seed["base"],"start_sha":seed["base"],"head_sha":seed["head"]} and detail["changes"][0]["diff"]==seed["hunk"],"wrong genuine source comparison")
        journal=[json.loads(x) for x in (root/"mr-requests.jsonl").read_text().splitlines()]
        need(journal and all(x["status"]==200 and x["socketOwner"]["kind"]=="preflight" and x["socketOwner"]["parent"]==parent for x in journal),"wrong actual CLI socket evidence")
        need([x["path"] for x in journal][-3:]==["/api/v4/user","/api/v4/projects/team%2Fproject/merge_requests","/api/v4/projects/team%2Fproject/merge_requests/4/changes"],"wrong actual CLI route roster")
        f.write(root/"mr-preflight.json",{"realCli":True,"privateTls":True,"glabSha256":o.GLAB_SHA,"requestCount":len(journal),"actualAuthStatus":True,"authOutputSha256":f.sha(auth),"comparisonSha256":f.sha(json.dumps(detail,sort_keys=True).encode()),"noRealAccount":True})
    finally:marker.unlink()
def register_app(root,pid,digest):
    need(len(digest)==64 and all(c in "0123456789abcdef" for c in digest),"wrong expected signed app hash")
    app=root/"installed/gitdesktop-flowforever.exe";o.file_identity(app,None,digest)
    k=o.api()
    with o.held(k,pid) as h:parent=o.identity(k,h,pid)
    need(o.same_path(parent["exe"],app),"wrong direct live application image")
    f.write(root/"mr-owner.json",{"kind":"signed-app","parent":parent,"exeSha256":digest})
def verify_app(root,repo):
    import time
    seed=f.read(root/"mr-seed.json");pre=f.read(root/"mr-preflight.json");marker=f.read(root/"mr-owner.json")
    need(marker["kind"]=="signed-app" and snapshot(repo)==seed["git"],"Git/owner changed")
    parent=marker["parent"];k=o.api()
    deadline=time.monotonic()+45
    route="/api/v4/projects/team%2Fproject/merge_requests/4/changes"
    status,expected=f.respond(seed,HOST,"GET",route,True)
    need(status==200,"wrong fixture oracle")
    digest=f.sha(json.dumps(expected,separators=(",",":")).encode())
    while True:
        with o.held(k,parent["pid"]) as h:need(o.identity(k,h,parent["pid"])==parent,"signed app no longer exact")
        try:rows=[json.loads(x) for x in (root/"mr-requests.jsonl").read_text().splitlines()][pre["requestCount"]:]
        except json.JSONDecodeError:rows=[]
        for r in rows:
            ow=r["socketOwner"];need(ow["kind"]=="signed-app" and ow["parent"]==parent and ow["client"]["ppid"]==parent["pid"] and o.same_path(ow["client"]["exe"],root/"fixture-bin/glab.exe") and ow["server"]==[HOST,PORT] and ow["peer"][0]==HOST,"foreign actual app socket evidence")
            need(r["host"]==HOST and r["method"] in ("GET","POST") and (r["method"]!="POST" or r["path"]=="/api/graphql") and "/team%2fother/" not in r["path"].lower() and "/projects/2/" not in r["path"],"foreign or mutating provider route")
        if any(r["path"] in (route,"/api/v4/projects/1/merge_requests/4/changes") and r["status"]==200 and r["replySha256"]==digest for r in rows) and any(r["path"]=="/api/v4/user" and r["status"]==200 for r in rows):break
        need(time.monotonic()<deadline,"actual exact app-child comparison unavailable")
        time.sleep(.25)
    need(snapshot(repo)==seed["git"],"actual Git changed")
    return {"exactGit":seed["git"],"head":seed["head"],"base":seed["base"],"hunk":seed["hunk"],"actualRequests":rows,"noRealAccount":True,"noProviderWrite":True,"baselineAdmission":False}

def decoy_predicate(path,host,private_token,authorization,address):
    # A trailing empty query delimiter has no query semantics. Retain exact
    # origin form, native local host:port and the one synthetic token.
    return {"pathExact":path=="/api/v4/user","pathEmptyQuery":path=="/api/v4/user?","hostExactLocalPort":host==str(address)+":18444","hostLogical":host in (HOST,HOST+":18444"),"syntheticAuth":private_token==f.TOKEN or authorization=="Bearer "+f.TOKEN}
def decoy_allowed(diag):
    return (diag["pathExact"] or diag["pathEmptyQuery"]) and diag["hostExactLocalPort"] and diag["syntheticAuth"]
def decoy(root,repo,expect):
    # Native local-interface only genuine CLI control before/after scoped firewall.
    address=ipaddress.ip_address(os.environ["GE_WIN_MR_DECOY_IP"])
    need(address.version==4 and not address.is_loopback and not address.is_unspecified and not address.is_multicast and not address.is_link_local,"wrong local negative interface")
    need(expect in ("allow","deny"),"wrong network probe expectation")
    glab=root/"fixture-bin/glab.exe";o.file_identity(glab,o.GLAB_SIZE,o.GLAB_SHA)
    cfg=root/("decoy-"+expect);cfg.mkdir()
    with (cfg/"config.yml").open("x",encoding="utf8") as h:
        h.write("check_update: false\ntelemetry: false\nhost: "+HOST+"\nhosts:\n  "+HOST+":\n    token: "+f.TOKEN+"\n    user: fixture-user\n    api_host: "+str(address)+":18444\n    api_protocol: https\n    git_protocol: https\n    use_keyring: false\n    ca_cert: "+json.dumps(str(root/"forge-tls/ca.pem"))+"\n")
    events=[];diagnostic_lock=threading.Lock()
    class Probe(http.server.BaseHTTPRequestHandler):
        def log_message(self,*a):pass
        def do_GET(self):
            diag=decoy_predicate(self.path,self.headers.get("Host"),self.headers.get("Private-Token"),self.headers.get("Authorization"),address)
            if not decoy_allowed(diag):
                with diagnostic_lock:
                    path=root/("mr-decoy-predicate-"+expect+".json")
                    if not path.exists():f.write(path,diag)
                raise ValueError("wrong decoy local request")
            data=json.dumps(f.person(),separators=(",",":")).encode()
            self.send_response(200);self.send_header("Content-Length",str(len(data)));self.send_header("Content-Type","application/json");self.end_headers();self.wfile.write(data)
            events.append("exact-user")
    class Server(http.server.ThreadingHTTPServer):
        def get_request(self):
            sock,peer=self.socket.accept();events.append("accepted")
            try:return tls.wrap_socket(sock,server_side=True),peer
            except BaseException:sock.close();raise
    tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.minimum_version=ssl.TLSVersion.TLSv1_2;tls.load_cert_chain(root/"forge-tls/leaf.pem",root/"forge-tls/leaf.key")
    server=Server((str(address),18444),Probe);server.daemon_threads=True
    worker=threading.Thread(target=server.serve_forever,daemon=True);worker.start()
    try:
        env=os.environ.copy()
        for name in tuple(env):
            if name.casefold() in ("http_proxy","https_proxy","all_proxy","no_proxy"):env.pop(name)
        env["GLAB_CONFIG_DIR"]=str(cfg);env["GITLAB_HOST"]=HOST;env["GITLAB_TOKEN"]=f.TOKEN
        proc=subprocess.Popen([str(glab),"api","--hostname",HOST,"user"],cwd=repo,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        try:out,err=proc.communicate(timeout=35)
        except subprocess.TimeoutExpired:
            proc.kill();proc.communicate();raise ValueError("decoy CLI timeout; isolation not proved")
        if expect=="allow":
            need(proc.returncode==0 and json.loads(out)["username"]=="fixture-user" and events==["accepted","exact-user"],"exact pre-rule local control unavailable")
        else:need(proc.returncode!=0 and not events and not out,"scoped firewall did not prove no local-interface connection")
        result={"mode":expect,"localInterfaceOnly":True,"port":18444,"actualCliExit":proc.returncode,"accepted":events.count("accepted"),"exactUser":events.count("exact-user"),"glabSha256":o.GLAB_SHA,"noExternalEndpoint":True}
        f.write(root/("mr-decoy-"+expect+".json"),result)
    finally:server.shutdown();server.server_close();worker.join(timeout=3);need(not worker.is_alive(),"decoy server did not stop")
def extract(root,zip_path):
    import zipfile,io,struct
    raw=zip_path.read_bytes()
    need(len(raw)==o.ZIP_SIZE and f.sha(raw)==o.ZIP_SHA,"wrong official Windows glab archive")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        need(sorted(z.namelist())==["CHANGELOG.md","LICENSE","README.md","bin/glab.exe"] and z.testzip() is None,"wrong official archive roster/CRC")
        binary=z.read("bin/glab.exe")
    need(len(binary)==o.GLAB_SIZE and f.sha(binary)==o.GLAB_SHA and binary[:2]==b"MZ","wrong pinned executable")
    at=struct.unpack_from("<I",binary,60)[0]
    need(binary[at:at+4]==bytes((80,69,0,0)) and struct.unpack_from("<H",binary,at+4)[0]==0x8664,"wrong Windows PE architecture")
    folder=root/"fixture-bin";folder.mkdir();path=folder/"glab.exe"
    with path.open("xb") as h:h.write(binary)
    o.file_identity(path,o.GLAB_SIZE,o.GLAB_SHA)

def main():
    root,repo=context();need(len(sys.argv)>=2 and sys.argv[1] in ("seed","serve","snapshot","preflight","register-app","verify-app","decoy-allow","decoy-deny","extract"),"invalid fixture mode")
    need(len(sys.argv)==(4 if sys.argv[1]=="register-app" else 3 if sys.argv[1]=="extract" else 2),"wrong exact argument roster")
    if sys.argv[1]=="extract":extract(root,P(sys.argv[2]))
    elif sys.argv[1]=="seed":seed(root,repo)
    elif sys.argv[1]=="serve":serve(root,repo)
    elif sys.argv[1] in ("decoy-allow","decoy-deny"):decoy(root,repo,sys.argv[1].split("-")[1])
    elif sys.argv[1]=="preflight":preflight(root,repo)
    elif sys.argv[1]=="register-app":register_app(root,int(sys.argv[2]),sys.argv[3])
    elif sys.argv[1]=="verify-app":print(json.dumps(verify_app(root,repo),sort_keys=True))
    else:print(json.dumps(snapshot(repo),sort_keys=True))
if __name__=="__main__":main()
