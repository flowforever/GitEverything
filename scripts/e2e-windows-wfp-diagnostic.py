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
    need(set(row)=={"stage","fixtureSha256","appIdSha256","ipv4FilterId","ipv6FilterId","dynamic","exactAppId","blockOnly","loopbackException"} and row["stage"]=="active" and row["fixtureSha256"]==expectedHash and re.fullmatch("[0-9a-f]{64}",row["appIdSha256"]) and all(row[k] is True for k in ("dynamic","exactAppId","blockOnly","loopbackException")) and all(type(row[k]) is int and 0<row[k]<2**64 for k in ("ipv4FilterId","ipv6FilterId")) and row["ipv4FilterId"]!=row["ipv6FilterId"],"wrong active exact dynamic filter receipt")
    return row
def verified(row,first):
    need(type(row.get("ipv4FilterId")) is type(row.get("ipv6FilterId")) is int and row=={"stage":"verified","ipv4FilterId":first["ipv4FilterId"],"ipv6FilterId":first["ipv6FilterId"]},"held filter IDs changed")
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
def filter_observation(row,family):
    bools={"present","idExact","keyExact","sublayerExact","layerExact","blockActionExact","flagsExact","conditionCountExact","conditionPointerPresent","allConditionsExact","originalPredicateExact"}
    numbers={"actionType","flags","conditionCount"}
    need(type(row) is dict and set(row)==bools|numbers|{"stage","family","conditions"} and row["stage"]=="filter-readback-diagnostic" and type(row["family"]) is int and row["family"]==family,"wrong fixed filter observation")
    need(all(type(row[k]) is bool for k in bools) and all(type(row[k]) is int and 0<=row[k]<2**32 for k in numbers),"invalid fixed filter field")
    conditions=row["conditions"];need(type(conditions) is list and len(conditions)<=8,"invalid fixed condition roster")
    for c in conditions:
        need(type(c) is dict and set(c)=={"field","matchType","valueType","appExact","addressExact"} and c["field"] in ("app","address","other") and all(type(c[k]) is int and 0<=c[k]<2**32 for k in ("matchType","valueType")) and all(type(c[k]) is bool for k in ("appExact","addressExact")),"invalid fixed condition shape")
    need(row["flagsExact"]==(row["flags"]==0) and row["conditionCountExact"]==(row["conditionCount"]==(2 if family==4 else 1)) and len(conditions)==(row["conditionCount"] if row["conditionPointerPresent"] and row["conditionCount"]<=8 else 0),"inconsistent native field categories")
    need(row["allConditionsExact"]==(len(conditions)==(2 if family==4 else 1) and sum(c["appExact"] is True for c in conditions)==1 and sum(c["addressExact"] is True for c in conditions)==(1 if family==4 else 0) and all(c["appExact"]!=c["addressExact"] and (c["field"]=="app" if c["appExact"] else c["field"]=="address") for c in conditions)),"inconsistent exact condition categories")
    required=bools-{"originalPredicateExact"}
    need(row["originalPredicateExact"]==all(row[k] for k in required),"inconsistent original exact predicate")
    return row
def diagnostic_closed(row):
    need(type(row) is dict and row=={"stage":"diagnostic-closed","dynamicSessionClosed":True,"exactFiltersAbsent":True,"exactSublayerAbsent":True,"globalPolicyChanged":False} and all(type(row[k]) is bool for k in ("dynamicSessionClosed","exactFiltersAbsent","exactSublayerAbsent","globalPolicyChanged")),"exact diagnostic dynamic cleanup not proved")
    return row
def main():
    root=root_scope(os.environ);env=dict(os.environ)
    report={"scope":"synthetic local WFP readback-only diagnostic; no app/glab/provider","sourceSha":env["GITHUB_SHA"],"baselineAdmission":False,"caseAdmitted":False,"productBuild":False,"actualEffectiveIsolationProved":False,"networkProbes":0,"priorSixPositiveControlsRetainedOnly":{"run":52458697124,"artifact":18119091582,"sha256":"388e84af37b77c4080e428d25924aab0810bbc62fbce2c12abf3b59d42ef001f","newImageNotNetworkQualified":True},"gateOutcome":{"started":False,"retired":False,"forcedKill":False,"exitCode":None,"stderrEmpty":None,"exactCleanupObserved":False},"filterObservations":[]}
    process=None;complete=False
    try:
        report["sourceScope"]=source_scope()
        gate,client,control=(root/x for x in ("gate.exe","client.exe","control.exe"))
        hashes={x.name:file(x) for x in (gate,client,control)};need(len(set(hashes.values()))==1,"closed exact synthetic images differ")
        build=strict_json((root/"build.json").read_bytes());expected=build.get("fixtureSha256")
        need(isinstance(expected,str) and re.fullmatch("[0-9a-f]{64}",expected) and all(x==expected for x in hashes.values()) and build.get("syntheticOnly") is True and build.get("productBuild") is False and build.get("sourceSha256")==hashlib.sha256((P(__file__).resolve().parent.parent/"test/e2e/native/fixtures/signed-windows-wfp-diagnostic.cpp").read_bytes()).hexdigest(),"wrong independently compiled exact closed fixture")
        env["GE_WFP_FIXTURE_SHA256"]=expected;report["imageSha256"]=hashes
        process=subprocess.Popen([str(gate),"gate"],env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        report["gateOutcome"]["started"]=True
        try:output,errors=process.communicate(timeout=18)
        except subprocess.TimeoutExpired:
            report["gateOutcome"]["forcedKill"]=True;process.kill();output,errors=process.communicate(timeout=8)
        report["gateOutcome"]["exitCode"]=process.poll();report["gateOutcome"]["retired"]=process.poll() is not None;report["gateOutcome"]["stderrEmpty"]=not errors
        need(len(output)<=16384 and len(errors)<=4096,"oversized native readback output")
        lines=output.splitlines();need(len(lines)<=6,"extra native diagnostic receipts")
        invalidReceipt=False
        for line in lines:
            try:
                row=strict_json(line)
                if type(row) is dict and row.get("stage")=="filter-readback-diagnostic":
                    observed=report["filterObservations"];need(len(observed)<2 and not report["gateOutcome"]["exactCleanupObserved"],"extra or late native readback observation")
                    observed.append(filter_observation(row,4 if not observed else 6))
                elif type(row) is dict and row.get("stage")=="diagnostic-closed":
                    need(not report["gateOutcome"]["exactCleanupObserved"],"duplicate cleanup receipt")
                    report["cleanup"]=diagnostic_closed(row);report["gateOutcome"]["exactCleanupObserved"]=True
                else:
                    gate_row(row,"active",report.setdefault("gateReceiptObservations",[]))
                    need(False,"unexpected native diagnostic receipt")
            except (ValueError,TypeError,KeyError,UnicodeError):
                invalidReceipt=True
        report["invalidReceipt"]=invalidReceipt
        need(not invalidReceipt and process.returncode==0 and not errors and not report["gateOutcome"]["forcedKill"] and len(report["filterObservations"])==2 and report["gateOutcome"]["exactCleanupObserved"],"incomplete native readback or dynamic cleanup")
        need({x.name:file(x) for x in (gate,client,control)}==hashes,"exact synthetic candidate image changed")
        complete=True
    finally:
        try:
            if process is not None and process.poll() is None:
                report["gateOutcome"]["forcedKill"]=True;process.kill();process.wait(timeout=8)
                report["gateOutcome"]["exitCode"]=process.poll();report["gateOutcome"]["retired"]=process.poll() is not None
        finally:
            report["diagnosticComplete"]=complete
            evidence=P(env["GE_WFP_EVIDENCE"]);need(evidence.parent==root and evidence.name=="wfp-diagnostic.json" and not evidence.exists(),"wrong fixed diagnostic evidence")
            with evidence.open("x",encoding="utf8") as f:json.dump(report,f,sort_keys=True)
    need(complete,"actual exact WFP readback diagnosis incomplete")
if __name__=="__main__":main()
