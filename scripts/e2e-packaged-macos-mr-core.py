"""Actual released 0.15.111 Mac read-only exact private Forge MR, isolated synthetic Git.
No app build, injection, external repo/provider, real profile, or formal admission.
"""
import errno,ipaddress,re,socket,threading,hashlib,importlib.util,json,os,pathlib,plistlib,shutil,subprocess,sys,tempfile,time
P=pathlib.Path
def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,P(__file__).with_name(filename));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
common=load("common","e2e-packaged-macos-open-restart.py")
b=common.b;mac=common.macproof
verify=load("mrfixture","e2e-packaged-macos-mr-fixture.py")
require=b.require
# Exact fixed network policy. Never add fallback to an ambient unsandboxed run.
SANDBOX='(version 1)(allow default)(deny network*)(allow network-outbound (remote ip "localhost:18443"))'
def sandbox(args):
    need=verify.need
    need(P("/usr/bin/sandbox-exec").is_file(),"native process sandbox unavailable")
    return ["/usr/bin/sandbox-exec","-p",SANDBOX,*map(str,args)]
def isolation_preflight(root,out,env):
    # The actual sandbox parser accepts only localhost or wildcard, not the
    # numeric loopback literal. Prove exact localhost+port confinement using
    # three *local* listeners; no external network/address probe.
    route=b.subprocess_run(["/sbin/route","-n","get","default"],env=env,timeout=5)
    interfaces=re.findall(r"(?m)^\s*interface:\s*([A-Za-z0-9]{1,16})\s*$",route.stdout.decode("ascii"))
    require(len(interfaces)==1,"unique native local decoy interface unavailable")
    ipraw=b.subprocess_run(["/usr/sbin/ipconfig","getifaddr",interfaces[0]],env=env,timeout=5).stdout.decode("ascii").strip()
    ip=ipaddress.IPv4Address(ipraw)
    require(str(ip)==ipraw and ip.is_private and not (ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_unspecified or ip.is_reserved),"exact private nonloopback local decoy unavailable")
    listeners=[]
    try:
        for host,port in (("127.0.0.1",18443),("127.0.0.1",18444),(ipraw,18443)):
            sock=socket.socket(socket.AF_INET,socket.SOCK_STREAM);sock.bind((host,port));sock.listen(1);sock.settimeout(2);listeners.append(sock)
        code="""import errno,socket,json,sys
s=socket.create_connection(('127.0.0.1',18443),timeout=3);s.sendall(b'fixture');s.close()
for host,port in (('127.0.0.1',18444),(sys.argv[1],18443)):
 try:
  s=socket.create_connection((host,port),timeout=3);s.close()
  raise RuntimeError('local decoy unexpectedly reachable')
 except OSError as e:
  if e.errno not in (errno.EPERM,errno.EACCES):raise
print(json.dumps({'allowed':True,'decoyDenied':True,'nonLoopbackDenied':True,'denialErrno':'permission'}))
"""
        p=b.subprocess_run(sandbox([sys.executable,"-I","-c",code,ipraw]),env=env,timeout=15)
        record=json.loads(p.stdout);require(record=={"allowed":True,"decoyDenied":True,"nonLoopbackDenied":True,"denialErrno":"permission"},"wrong sandbox preflight")
        connection,_=listeners[0].accept()
        with connection:require(connection.recv(16)==b"fixture","wrong live allowed sandbox peer")
        for listener in listeners[1:]:
            try:
                unexpected,_=listener.accept();unexpected.close();raise ValueError("sandbox forbidden local decoy received connection")
            except socket.timeout:pass
        b.emit(out,"mr-confinement.json",{**record,"exactProfileSha256":verify.sha(SANDBOX.encode()),"realProvider":False,"noHostFileChanges":True,"baselineAdmission":False})
    finally:
        for sock in listeners:sock.close()
def run():
    require(sys.argv[1:]==[] and os.environ.get("GE_MAC_MR_ONLY")=="1" and os.environ.get("GITHUB_REF")=="refs/heads/test/e2e-signed-macos-core-matrix" and os.environ.get("GE_MAC_INDEX_ONLY") is None and os.environ.get("GE_MAC_INDEX_ACTION_ONLY") is None,"dedicated signed Mac MR only")
    temp,source,out=b.environment(os.environ,"core-open-restart")
    b.subprocess_run([sys.executable,"-B","scripts/e2e-packaged-external-native-proof.py","macos"],timeout=90)
    proof=json.loads((out/"native-ui-package-proof.json").read_bytes());asset=b.exact_payload(source,proof)
    home=P.home().resolve(strict=True);protected=b.no_existing_app(home)
    real_profile=home/"Library/Application Support"/b.BUNDLE_ID
    require(b.exact_absent(real_profile) and real_profile.parent.resolve(strict=True)==real_profile.parent,"existing or aliased real profile refused")
    root=P(tempfile.mkdtemp(prefix="ge-signed-mac-delivery.",dir=temp)).resolve(strict=True)
    synthetic_home,profile,real_profile=common.profile_paths(root,home);protected=[*protected,real_profile]
    bundle=root/"install/GitEverything.app";binary=bundle/"Contents/MacOS/gitdesktop-flowforever"
    mount=root/"mount";repo=root/"FixtureRepo";helper=root/"observe";app=None;identity=None;profile_owned=False;success=False;forced=False;server=None;service=None
    try:
        for p in (bundle.parent,mount,root/"gh-config",root/"glab-config",synthetic_home):p.mkdir()
        allowed=("PATH","TMPDIR","RUNNER_TEMP","RUNNER_OS","RUNNER_ENVIRONMENT","GITHUB_ACTIONS","GITHUB_REF","GITHUB_SHA","GITHUB_RUN_ID","GITHUB_EVENT_NAME","GITHUB_REPOSITORY","GE_MAC_MATRIX_SCENARIO","LANG","LC_ALL")
        env=b.app_environment({k:os.environ[k] for k in allowed if k in os.environ},root,profile)
        env.update(GE_MAC_DELIVERY_ROOT=str(root),GE_MAC_MR_ONLY="1",GE_SIGNED_NATIVE_UI="core-open-restart",GIT_CONFIG_GLOBAL=str(root/"gitconfig"),HOME=str(synthetic_home),GIT_NO_REPLACE_OBJECTS="1",PATH=str(root/"fixture-bin")+":/usr/bin:/bin:/usr/sbin:/sbin",GITLAB_HOST=verify.HOST,GITLAB_TOKEN=verify.TOKEN,GLAB_CHECK_UPDATE="false",GLAB_SEND_TELEMETRY="false",GLAB_CA_CERT=str(root/"forge-tls/ca.pem"),SSL_CERT_FILE=str(root/"forge-tls/ca.pem"))
        # Keep explicit inherited proxy-deny for nonlocal URLs as defense in depth.
        require(env["NO_PROXY"]=="127.0.0.1,localhost","foreign proxy exception")
        common.profile_guard(root,home,env,prepared=False);profile.mkdir(parents=True,exist_ok=False);profile_owned=True
        common.profile_guard(root,home,env,prepared=True)
        gitexe="/usr/bin/git";require(P(gitexe).is_file(),"exact Git executable unavailable")
        def setup_git(*args):return b.subprocess_run([gitexe,*args],env=env)
        for k,v in (("user.name","GitEverything Synthetic"),("user.email","test@example.invalid"),("commit.gpgsign","false"),("init.defaultBranch","main"),("core.autocrlf","false"),("core.hooksPath",str(root/"empty-hooks"))):
            setup_git("config","--file",env["GIT_CONFIG_GLOBAL"],k,v)
        (root/"empty-hooks").mkdir();repo.mkdir()
        setup_git("-C",repo,"init","--initial-branch=main")
        verify.context(root,env);verify.seed(root,repo,profile);seed=verify.read(root/"mr-seed.json")
        env["GE_MAC_MR_HEAD"]=seed["head"]
        (profile/"settings.json").write_text(json.dumps({"settings":{"recentRepos":[{"name":"FixtureRepo","path":str(repo),"lastOpenedAt":"2000-01-01T00:00:00.000Z"}],"analyticsEnabled":False,"recordReplay":False,"seenAnalyticsNotice":True,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"theme":"light","uiLanguage":"en"}}),encoding="utf8")
        require(common.registration(profile,repo,required=True)==str(repo),"wrong exact synthetic registration")
        (root/"fixture-bin").mkdir()
        archive=P(os.environ["GE_MAC_GLAB_ARCHIVE"]).resolve(strict=True);require(archive==temp/"ge-glab-darwin-amd64.tar.gz","wrong pinned archive location")
        glab=root/"fixture-bin/glab";verify.extract_glab(archive,glab)
        b.subprocess_run(["/usr/bin/clang","-dynamiclib","-Wall","-Wextra","-Werror","test/e2e/packaged/signed-macos-mr-peer-identity.c","-o",root/"mr-identity.dylib"],timeout=60,output=out/"mr-peer-compile.log")
        isolation_preflight(root,out,env)
        server=verify.serve(root,repo,profile);service=threading.Thread(target=server.serve_forever,daemon=True);service.start()
        parent=verify.process_identity(os.getpid(),root/"mr-identity.dylib");verify.write(root/"mr-preflight-owner.json",parent)
        def glab_call(*args):
            p=subprocess.run(sandbox([glab,*args]),cwd=repo,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=30)
            require(p.returncode==0,"exact genuine sandboxed CLI failed")
            require(len(p.stdout)+len(p.stderr)<2*1024*1024,"bounded genuine CLI output exceeded")
            return p.stdout,p.stderr
        version,_=glab_call("--version");require(b"1.105.0" in version,"wrong actual glab version")
        auth,err=glab_call("auth","status","--hostname",verify.HOST);require(b"fixture-user" in auth+err and verify.HOST.encode() in auth+err,"wrong exact genuine private auth")
        user,_=glab_call("api","--hostname",verify.HOST,"user");require(json.loads(user)["username"]=="fixture-user","wrong synthetic actual user")
        listing,_=glab_call("api","--hostname",verify.HOST,"projects/team%2Fproject/merge_requests?state=opened&per_page=100")
        require(len(json.loads(listing))==1 and json.loads(listing)[0]["iid"]==verify.IID,"wrong genuine CLI exact MR list")
        data,_=glab_call("api","--hostname",verify.HOST,"projects/team%2Fproject/merge_requests/4/changes");detail=json.loads(data)
        require(detail["sha"]==seed["head"] and detail["changes"][0]["diff"]==seed["hunk"],"wrong genuine CLI exact MR hunk")
        before_rows=[json.loads(x) for x in (root/"mr-requests.jsonl").read_text().splitlines()]
        require(all(x["socketOwner"]["kind"]=="preflight" and x["socketOwner"]["parent"]==parent and x["status"]==200 for x in before_rows),"wrong native socket preflight ownership")
        (root/"mr-preflight-owner.json").unlink()
        b.emit(out,"mr-preflight-requests.json",before_rows)
        b.emit(out,"mr-preflight.json",{"realCli":True,"binarySha256":verify.GLAB_SHA,"privateTls":True,"actualAuthStatus":True,"requestCount":len(before_rows),"actualSourceComparison":True,"baselineAdmission":False})
        b.emit(out,"mr-seed.json",seed)
        mounted=b.attach_mount(asset,mount);b.ensure_owned_directory(mount/"GitEverything.app")
        b.subprocess_run(["ditto",mount/"GitEverything.app",bundle],timeout=90);b.subprocess_run(["hdiutil","detach",mount],timeout=60)
        require(str(mount) not in b.actual_mounts() and binary.resolve(strict=True)==binary and os.access(binary,os.X_OK),"wrong copied signed app")
        info=plistlib.loads((bundle/"Contents/Info.plist").read_bytes())
        require(info["CFBundleShortVersionString"]==b.VERSION and info["CFBundleExecutable"]==binary.name and info["CFBundleIdentifier"]==b.BUNDLE_ID,"wrong signed bundle metadata")
        b.subprocess_run(["codesign","--verify","--deep","--strict","--verbose=2",bundle],timeout=90,output=out/"mr-codesign.log")
        exe_sha=b.digest(binary);b.emit(out,"mr-copied-package.json",{**mounted,"nativeCodeSignVerified":True,"exactExecutableSha256":exe_sha,"version":b.VERSION,"bundle":str(bundle)})
        b.subprocess_run(["swiftc","-D","GE_KERNEL_IDENTITY","-import-objc-header","test/e2e/packaged/signed-macos-diagnostic-identity.h","test/e2e/packaged/signed-macos-normal-quit.swift","-o",helper],timeout=120,output=out/"mr-helper-build.log")
        env["GE_MAC_DIAGNOSTIC_PARENT_PID"]=str(os.getpid())
        with (out/"mr-app.log").open("xb") as log:
            app=subprocess.Popen(sandbox([binary]),env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT)
        env["GE_MAC_DELIVERY_PID"]=str(app.pid)
        verify.write(root/"mr-app-digest.json",{"sha256":exe_sha})
        def app_owner():
            row=verify.process_identity(app.pid,root/"mr-identity.dylib")
            require(row["exe"]==str(binary) and row["ppid"]==os.getpid(),"sandbox wrapper did not become exact signed app");return row
        app_native=common.wait(app_owner,"exact sandboxed app process identity",timeout=5)
        verify.write(root/"mr-app-owner.json",app_native)
        def k(row):return common.diagnostic.kernel_identity(row,app.pid,os.getpid(),os.getuid(),os.geteuid(),binary)
        def capture():
            require(app.poll() is None,"direct fixture child retired")
            return k(b.observe(helper,env,"restart-process",timeout=5))
        identity=common.wait(capture,"exact native child start missing",timeout=5)
        env["GE_MAC_DIAGNOSTIC_START_SEC"]=identity["startSeconds"];env["GE_MAC_DIAGNOSTIC_START_USEC"]=identity["startMicroseconds"]
        def live():
            require(app is not None and app.poll() is None and capture()==identity,"exact direct fixture child changed");return identity
        def checked(row,window):
            require(app.poll() is None and row["pid"]==app.pid and row["window"]==window["window"] and k(row)==identity,"native exact observation owner changed");return row
        init=b.wait_observe(helper,env,["window"],time.monotonic()+45,app)
        b.validate_window_identity(init,app.pid,bundle,binary);checked(init,init)
        window=common.strict_business_ready(helper,env,init,app,identity,live,checked,out,"mr")
        b.validate_window(window,app.pid,bundle,binary);live()
        control=window["ready"];require(control["domId"]=="work-tab-repositories" and control["group"]=="Work documents","wrong native readiness control")
        b.emit(out,"mr-kernel-readiness.json",{"window":window,"kernelIdentity":identity})
        runtime={"platform":"macos","pid":app.pid,"window":window["window"],"start":identity["startSeconds"]+":"+identity["startMicroseconds"],"kernelIdentity":identity,"exe":str(binary),"exeSha256":exe_sha,"sourceAssetSha256":common.asset_unchanged(source,proof,binary,exe_sha),"version":b.VERSION,"profile":str(profile),"packageUnchanged":True}
        def observe(op,ee=env,timeout=12):live();return checked(b.observe(helper,ee,op,str(window["window"]),timeout=timeout),window)
        def locate(op,timeout=30):
            le=dict(env);le["GE_MAC_RESTART_LOCATE_ONLY"]="1"
            return common.wait(lambda:observe(op,le),f"exact native locator unavailable {op}",timeout=timeout)
        def action(op,phase,loc=None):
            require(op in ("restart-repositories","restart-grid","mr-repo-pulls","mr-open-row","mr-changes","mr-file","mr-review"),"exact signed read-only MR UI only")
            loc=loc if loc is not None else locate(op)
            require(loc["locatorOnly"] is True and loc["operation"]==op,"wrong exact locator receipt")
            b.emit(out,"mr-"+phase+"-locator.json",loc)
            if op.startswith("restart-"):
                expected={"role":loc["role"],"bounds":loc["bounds"]}
                if op=="restart-repositories":expected["repositoryNavigation"]=loc["repositoryNavigation"]
                if op=="restart-grid" and loc["role"]=="AXStaticText":
                    expected["staticGrid"]=mac.static_grid_locator(loc,str(repo),window["window"],identity,window["ready"]["axTraversal"]["windowRect"])
            else:expected=loc["control"]
            ae=dict(env);ae["GE_MAC_RESTART_EXPECTED_CONTROL"]=json.dumps(expected,separators=(",",":"))
            # Mutation exactly once; no action retry, focus fallback or global input.
            result=observe(op,ae);b.emit(out,"mr-"+phase+"-action.json",result)
            if op=="restart-grid":mac.grid_action_pair(loc,result,str(repo),window["window"],identity,window["ready"]["axTraversal"]["windowRect"])
            return result
        def journal():return [json.loads(x) for x in (root/"mr-requests.jsonl").read_text().splitlines()][len(before_rows):]
        def assert_git():require(verify.snapshot(repo)==seed["git"] and verify.git(repo,"show",seed["base"]+":"+verify.FILE)==verify.OLD and verify.git(repo,"show",seed["head"]+":"+verify.FILE)==verify.NEW,"actual MR navigation changed synthetic Git")
        def request_proof():
            assert_git();rows=journal()
            status,response=verify.respond(seed,verify.HOST,"GET","/api/v4/projects/team%2Fproject/merge_requests/4/changes",True)
            expected=verify.sha(json.dumps(response,separators=(",",":")).encode())
            require(status==200 and all(x["socketOwner"]["kind"]=="signed-app" and x["socketOwner"]["parent"]==app_native and x["host"]==verify.HOST and x["method"] in ("GET","POST") and (x["method"]!="POST" or x["path"]=="/api/graphql") and "/team%2fother/" not in x["path"].lower() and "/projects/2/" not in x["path"] for x in rows),"wrong actual app-child read-only local forge route")
            require(any(x["path"].endswith("/merge_requests/4/changes") and x["status"]==200 and x["replySha256"]==expected for x in rows) and any(x["path"]=="/api/v4/user" and x["status"]==200 for x in rows),"actual exact provider comparison/user requests absent")
            return rows
        def read_only(op):
            le=dict(env);le["GE_MAC_RESTART_LOCATE_ONLY"]="1"
            return common.wait(lambda:observe(op,le),"exact native MR read-only observation unavailable",timeout=35)
        action("restart-repositories","repositories");action("restart-grid","grid");assert_git()
        action("mr-repo-pulls","pulls");action("mr-open-row","open");read_only("mr-selected")
        common.wait(request_proof,"actual genuine app-child provider comparison unavailable",timeout=45)
        action("mr-changes","changes");action("mr-file","file")
        diff=read_only("mr-read-diff");b.emit(out,"mr-diff.json",diff);assert_git()
        action("mr-review","review");review=read_only("mr-read-review");b.emit(out,"mr-review.json",review)
        rows=common.wait(request_proof,"actual provider comparison lost",timeout=45);assert_git()
        b.emit(out,"mr-actual-requests.json",rows)
        b.emit(out,"mr-runtime.json",{**runtime,"socketParentIdentity":app_native})
        after=verify.snapshot(repo)
        live();request=b.observe(helper,env,"quit",str(window["window"]))
        require(k(request)==identity and request["pid"]==app.pid and request["window"]==window["window"],"exact Quit identity changed")
        status=app.wait(timeout=30)
        retired=b.wait_observe(helper,env,["retired",str(window["window"])],time.monotonic()+10)
        b.validate_exit(window,request,retired,status,cleanup_signal_used=False)
        require(verify.snapshot(repo)==after and common.registration(profile,repo,required=True)==str(repo),"normal Quit changed committed Git/registration")
        b.emit(out,"mr-exit.json",{"kernelIdentity":identity,"request":request,"retired":retired,"exitCode":status,"postExitGit":after})
        app=None;server.shutdown();server.server_close();service.join(timeout=5);server=None;common.profile_guard(root,home,env,prepared=True);common.asset_unchanged(source,proof,binary,exe_sha)
        b.ensure_owned_directory(bundle);b.ensure_owned_directory(profile);shutil.rmtree(bundle);shutil.rmtree(profile);profile_owned=False
        b.verify_removed(bundle,profile,mount,asset,proof,protected);b.ensure_owned_directory(root);shutil.rmtree(root)
        require(b.exact_absent(root) and b.exact_absent(real_profile),"owned fixture not removed or real profile touched")
        b.no_existing_app(home);b.exact_payload(source,proof)
        b.emit(out,"mr-cleanup.json",{"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"noFixtureAppRunning":True,"forcedCleanup":False,"realProfileAbsent":True,"signedAssetUnchanged":True,"baselineAdmission":False})
        b.emit(out,"signed-macos-mr-subcheck.json",verify.verify_receipts(out))
        b.emit(out,"external-ui-report.json",{"platform":"macos","version":b.VERSION,"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"subchecks-passed","checks":[{"caseId":"GE-MR-001","check":"actual signed Mac exact private MR and read-only diff/review HEAD","result":"observed-passed-subcheck","caseAdmitted":False}],"baselineAdmission":False})
        success=True
    finally:
        if server is not None:server.shutdown();server.server_close();service.join(timeout=5)
        blocked=False
        if app is not None and app.poll() is None:
            try:live()
            except (ValueError,KeyError,OSError,subprocess.SubprocessError,UnboundLocalError):blocked=True
            if not blocked:
                forced=True;app.terminate()
                try:app.wait(timeout=10)
                except subprocess.TimeoutExpired:blocked=True
        if not success:
            b.emit(out,"mr-failure.json",{"forcedCleanup":forced,"identityBlocked":blocked,"baselineAdmission":False})
            if b.exact_absent(out/"external-ui-report.json"):b.emit(out,"external-ui-report.json",{"platform":"macos","version":b.VERSION,"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"failed","checks":[],"baselineAdmission":False})
        if str(mount) in b.actual_mounts():b.subprocess_run(["hdiutil","detach",mount],timeout=30)
        if app is None or app.poll() is not None:
            if profile_owned:b.ensure_owned_directory(profile);shutil.rmtree(profile)
            if not b.exact_absent(root):b.ensure_owned_directory(root);shutil.rmtree(root)
if __name__=="__main__":run()
