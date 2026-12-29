"""Closed local synthetic app-specific WFP diagnostic; no GitEverything launch."""
import importlib.util,hashlib,ipaddress,json,os,pathlib,queue,re,socket,stat,subprocess,sys,threading,time
P=pathlib.Path
BRANCH="refs/heads/test/e2e-windows-wfp-synthetic-diagnostic"
MESSAGE=b"GE-WFP-SYNTHETIC"
def need(ok,msg):
    if not ok:raise ValueError(msg)
def root_scope(env):
    need(os.name=="nt" and env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("RUNNER_OS")=="Windows" and env.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("GITHUB_REF")==BRANCH and env.get("GE_WFP_SYNTHETIC_ONLY")=="1","wrong exact synthetic hosted scope")
    root=P(env["GE_WFP_ROOT"]);temp=P(env["RUNNER_TEMP"])
    need(root.parent==temp and re.fullmatch(r"ge-wfp-synthetic-[a-f0-9]{32}",root.name) and root.resolve(strict=True)==root and root.is_dir() and not getattr(root.lstat(),"st_file_attributes",0)&0x400,"wrong private fixture root")
    return root
def file(path):
    need(path.resolve(strict=True)==path and path.is_file() and not path.is_symlink(),"wrong candidate image")
    s=path.lstat();need(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and 0<s.st_size<5*1024*1024 and not getattr(s,"st_file_attributes",0)&0x400,"wrong candidate image metadata")
    raw=path.read_bytes();need(len(raw)==s.st_size and raw[:2]==b"MZ" and (lambda x:(x.st_dev,x.st_ino,x.st_size,x.st_nlink,x.st_mtime_ns,x.st_ctime_ns)==(s.st_dev,s.st_ino,s.st_size,s.st_nlink,s.st_mtime_ns,s.st_ctime_ns))(path.lstat()),"candidate image changed")
    return hashlib.sha256(raw).hexdigest()
def strict_json(raw):
    need(len(raw)<=4096,"oversized native receipt")
    def unique(rows):
        d={}
        for k,v in rows:need(k not in d,"duplicate native receipt key");d[k]=v
        return d
    return json.loads(raw,object_pairs_hook=unique)
# Fixed stage names from the exact reviewed native gate. Unknown output
# cannot become a diagnostic or authority. Assertion last-error values may be
# stale; only api() stages carry the direct Win32/WFP returned status.
GATE_API_STAGES=frozenset(("app-id","engine-open","engine-close","filter-get","filter-add","txn-begin","sublayer-add","txn-commit","sublayer-readback","filter-delete-v4","filter-delete-v6","sublayer-delete"))
GATE_ASSERT_STAGES=frozenset(("exact-hosted-scope","canonical-path","fixture-root","fixture-root-shape","fixture-guid","fixture-root-plain","image-path","held-image-open","held-image-identity","held-image-changed","held-image-final-path","app-id-sha-open","app-id-sha-size","app-id-sha","held-image-size","held-image-rewind","held-image-read","held-image-complete","fixture-hash-length","fixture-hash-shape","app-id-shape","guid","filter-absence","sublayer-absence","filter-readback","filter-id","gate-image","exact-closed-fixture-digest","sublayer-readback-fields","exact-held-fixture-digest","app-id-changed","verify-command","close-command"))
def gate_row(row,phase,observed):
    need(phase in ("active","verified","closed"),"wrong expected gate phase")
    sample={"expectedPhase":phase,"category":"receipt-schema-unrecognized"}
    observed.append(sample)
    if type(row) is dict and set(row)=={"errorStage","code"}:
        stage=row["errorStage"];code=row["code"]
        if type(stage) is str and stage in GATE_API_STAGES|GATE_ASSERT_STAGES and type(code) is int and 0<=code<2**32:
            sample.update({"category":"native-fixed-failure","nativeStage":stage,"nativeCodeUint32":code,"nativeCodeHex":f"0x{code:08x}","codeAuthority":"direct-native-api-status" if stage in GATE_API_STAGES else "assertion-GetLastError-may-be-stale"})
        need(False,"native dynamic gate rejected exact phase")
    if type(row) is dict and row.get("stage")==phase:sample["category"]="expected-stage-received"
    return row
def active(row,expectedHash):
    need(set(row)=={"stage","fixtureSha256","appIdSha256","ipv4FilterId","ipv6FilterId","ipv4ReturnedFlags","ipv6ReturnedFlags","dynamic","exactAppId","blockOnly","loopbackException"} and row["stage"]=="active" and row["fixtureSha256"]==expectedHash and re.fullmatch("[0-9a-f]{64}",row["appIdSha256"]) and all(row[k] is True for k in ("dynamic","exactAppId","blockOnly","loopbackException")) and all(type(row[k]) is int and 0<row[k]<2**64 for k in ("ipv4FilterId","ipv6FilterId")) and row["ipv4FilterId"]!=row["ipv6FilterId"] and all(type(row[k]) is int and row[k] in (0,64) for k in ("ipv4ReturnedFlags","ipv6ReturnedFlags")),"wrong active exact dynamic filter receipt")
    return row
def verified(row,first):
    need(all(type(row.get(k)) is int for k in ("ipv4FilterId","ipv6FilterId","ipv4ReturnedFlags","ipv6ReturnedFlags")) and row=={"stage":"verified","ipv4FilterId":first["ipv4FilterId"],"ipv6FilterId":first["ipv6FilterId"],"ipv4ReturnedFlags":first["ipv4ReturnedFlags"],"ipv6ReturnedFlags":first["ipv6ReturnedFlags"]},"held filter IDs changed")
def closed(row):
    need(all(type(row.get(k)) is bool for k in ("exactFiltersAbsent","exactSublayerAbsent","globalPolicyChanged")) and row=={"stage":"closed","exactFiltersAbsent":True,"exactSublayerAbsent":True,"globalPolicyChanged":False},"exact dynamic cleanup not proved")
def client_result(code,row,accepted,expected):
    need(type(code) is int and type(accepted) is int and type(expected) is bool,"wrong native probe shape")
    need(type(row) is dict and set(row)=={"connected","wsaError"} and type(row["connected"]) is bool and type(row["wsaError"]) is int and (code,row,accepted)==((0,{"connected":True,"wsaError":0},1) if expected else (13,{"connected":False,"wsaError":10013},0)),"actual local probe did not prove expected result")
    return {"code":code,"connected":row["connected"],"wsaError":row["wsaError"],"accepted":accepted}
def probe(image,addr,expected,env,observed):
    ip=ipaddress.ip_address(addr);family=socket.AF_INET6 if ip.version==6 else socket.AF_INET
    need(addr in ("127.0.0.1","::1",env["GE_WFP_LOCAL_IPV4"]),"foreign endpoint")
    observed.update({"expected":expected,"code":None,"connected":None,"wsaError":None,"accepted":0,"stderrEmpty":None,"peerError":False,"timeout":False,"receiptParse":False,"listenerRetired":False})
    with socket.socket(family,socket.SOCK_STREAM) as server:
        # The only local listener has exact private host address and an
        # ephemeral port; no wildcard/public service and no provider data.
        server.bind((addr,0));port=server.getsockname()[1]
        need(49152<=port<=65535,"unexpected ephemeral port")
        server.listen(1);server.settimeout(.2);events=[];stop=threading.Event();errors=[]
        def accept():
            until=time.monotonic()+12
            while not stop.is_set() and time.monotonic()<until:
                try:conn,peer=server.accept()
                except TimeoutError:continue
                except OSError:break
                with conn:
                    events.append(1);conn.settimeout(2)
                    try:
                        need(ipaddress.ip_address(peer[0])==ip,"foreign local peer")
                        raw=b""
                        while len(raw)<len(MESSAGE):
                            block=conn.recv(len(MESSAGE)-len(raw));need(bool(block),"fixture message truncated");raw+=block
                        need(raw==MESSAGE,"foreign fixture message")
                        conn.sendall(b"OK")
                    except (OSError,ValueError):errors.append("unexpected bounded local peer")
        t=threading.Thread(target=accept,daemon=True);t.start()
        try:
            try:
                p=subprocess.run([str(image),"client",addr,str(port)],env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=12)
            except subprocess.TimeoutExpired:
                observed["timeout"]=True;raise
            observed["code"]=p.returncode;observed["stderrEmpty"]=not p.stderr
            time.sleep(.5)
            row=strict_json(p.stdout)
            if type(row) is dict and set(row)=={"connected","wsaError"} and type(row["connected"]) is bool and type(row["wsaError"]) is int and 0<=row["wsaError"]<=65535:
                observed.update(row);observed["receiptParse"]=True
        finally:
            stop.set();t.join(timeout=3)
            observed.update({"accepted":len(events),"peerError":bool(errors),"listenerRetired":not t.is_alive()})
            need(observed["listenerRetired"],"private fixture listener did not retire")
        need(not observed["peerError"] and observed["stderrEmpty"] is True and observed["receiptParse"],"native fixture local probe stderr, parse or peer error")
        return client_result(observed["code"],{"connected":observed["connected"],"wsaError":observed["wsaError"]},observed["accepted"],expected)
def source_scope():
    path=P(__file__).with_name("e2e-windows-wfp-diagnostic-scope.py")
    spec=importlib.util.spec_from_file_location("wfp_scope",path)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    return module.scope()
def main():
    root=root_scope(os.environ);env=dict(os.environ)
    report={"scope":"synthetic local WFP diagnostic only; no app/glab/provider","sourceSha":env["GITHUB_SHA"],"baselineAdmission":False,"caseAdmitted":False,"productBuild":False,"priorExactReadbackOnly":{"run":52461161916,"artifact":18118579241,"sha256":"796b62e307ec51d48a1369146c8fbebe3a4e1001f29e4f53112e55a518b98336","flags":64,"networkProbes":0},"samples":{},"gateOutcome":{"started":False,"retired":False,"forcedKill":False,"exitCode":None,"stderrEmpty":None,"exactCleanupObserved":False}}
    process=None;thread=None;complete=False
    def sample(phase,image,name,addr,kind,expected):
        observed={};report["samples"][phase+"-"+name+"-"+kind]=observed
        probe(image,addr,expected,env,observed)
    try:
        report["sourceScope"]=source_scope()
        ip=ipaddress.ip_address(env["GE_WFP_LOCAL_IPV4"]);need(ip.version==4 and ip.is_private and not ip.is_loopback and not ip.is_unspecified and not ip.is_link_local and not ip.is_multicast,"wrong native local IPv4 fixture interface")
        gate,client,control=(root/x for x in ("gate.exe","client.exe","control.exe"))
        hashes={x.name:file(x) for x in (gate,client,control)};need(len(set(hashes.values()))==1,"closed exact synthetic images differ")
        build=strict_json((root/"build.json").read_bytes());expected=build.get("fixtureSha256")
        need(isinstance(expected,str) and re.fullmatch("[0-9a-f]{64}",expected) and all(x==expected for x in hashes.values()) and build.get("syntheticOnly") is True and build.get("productBuild") is False and build.get("sourceSha256")==hashlib.sha256((P(__file__).resolve().parent.parent/"test/e2e/native/fixtures/signed-windows-wfp-diagnostic.cpp").read_bytes()).hexdigest(),"wrong independently compiled exact closed fixture")
        env["GE_WFP_FIXTURE_SHA256"]=expected;report["imageSha256"]=hashes
        endpoints=((str(ip),"local-v4"),("127.0.0.1","loopback-v4"),("::1","loopback-v6"))
        for image,name in ((client,"client"),(control,"control")):
            for addr,kind in endpoints:sample("before",image,name,addr,kind,True)
        process=subprocess.Popen([str(gate),"gate"],env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        report["gateOutcome"]["started"]=True
        q=queue.Queue()
        def reader():
            for line in iter(process.stdout.readline,b""):q.put(line)
        thread=threading.Thread(target=reader,daemon=True);thread.start()
        def read(phase):
            observed=report.setdefault("gateReceiptObservations",[])
            try:row=strict_json(q.get(timeout=12))
            except queue.Empty:
                observed.append({"expectedPhase":phase,"category":"receipt-timeout"});raise
            except (ValueError,UnicodeError):
                observed.append({"expectedPhase":phase,"category":"receipt-parse-rejected"});raise
            return gate_row(row,phase,observed)
        first=active(read("active"),expected);report["active"]=first
        for image,name in ((client,"client"),(control,"control")):
            for addr,kind in endpoints:sample("active",image,name,addr,kind,name=="control" or kind=="loopback-v4")
        process.stdin.write(b"verify\n");process.stdin.flush();second=read("verified");verified(second,first);report["verify"]=second
        process.stdin.write(b"close\n");process.stdin.flush();third=read("closed");closed(third);report["cleanup"]=third;report["gateOutcome"]["exactCleanupObserved"]=True
        process.stdin.close();need(process.wait(timeout=10)==0,"exact dynamic gate did not retire")
        report["gateOutcome"]["stderrEmpty"]=not process.stderr.read(1024);need(report["gateOutcome"]["stderrEmpty"],"exact dynamic gate stderr")
        for addr,kind in endpoints:sample("after",client,"client",addr,kind,True)
        need({x.name:file(x) for x in (gate,client,control)}==hashes,"exact synthetic candidate image changed")
        complete=True
    finally:
        try:
            if process is not None:
                if process.poll() is None:
                    try:process.stdin.close()
                    except OSError:pass
                    try:process.wait(timeout=8)
                    except subprocess.TimeoutExpired:
                        report["gateOutcome"]["forcedKill"]=True;process.kill();process.wait(timeout=8)
                report["gateOutcome"]["exitCode"]=process.poll();report["gateOutcome"]["retired"]=process.poll() is not None
                if report["gateOutcome"]["retired"] and report["gateOutcome"]["stderrEmpty"] is None:report["gateOutcome"]["stderrEmpty"]=not process.stderr.read(1024)
                if thread is not None:
                    thread.join(timeout=3)
                    # A failed gate may have emitted a separate exact dynamic
                    # absence receipt after its error. Validate only that
                    # fixed schema; do not turn cleanup into enforcement.
                    if not report["gateOutcome"]["exactCleanupObserved"]:
                        tail=[]
                        while not q.empty() and len(tail)<4:
                            try:tail.append(strict_json(q.get_nowait()))
                            except (ValueError,UnicodeError):continue
                        cleanup=[r for r in tail if type(r) is dict and r.get("stage")=="diagnostic-closed"]
                        if len(cleanup)==1 and cleanup[0]=={"stage":"diagnostic-closed","dynamicSessionClosed":True,"exactFiltersAbsent":True,"exactSublayerAbsent":True,"globalPolicyChanged":False} and all(type(cleanup[0][k]) is bool for k in ("dynamicSessionClosed","exactFiltersAbsent","exactSublayerAbsent","globalPolicyChanged")):
                            report["failureCleanup"]=cleanup[0];report["gateOutcome"]["exactCleanupObserved"]=True
        finally:
            report["actualEffectiveIsolationProved"]=complete and report["gateOutcome"]["retired"] and report["gateOutcome"]["exactCleanupObserved"]
            evidence=P(env["GE_WFP_EVIDENCE"]);need(evidence.parent==root and evidence.name=="wfp-diagnostic.json" and not evidence.exists(),"wrong fixed diagnostic evidence")
            with evidence.open("x",encoding="utf8") as f:json.dump(report,f,sort_keys=True)
    need(complete,"actual exact WFP diagnostic incomplete")
if __name__=="__main__":main()
