# Environment-only Windows 2022 exact PowerShell relay qualification.
# No Cargo, no application or compiled Rust launcher implementation proof.
import base64,contextlib,ctypes,hashlib,importlib.util,json,os,pathlib,re,subprocess
P=pathlib.Path
BASE="93f44b5016d33dffed4ef341fe43bcd09ce470f3"
BRANCH="refs/heads/test/pr382-windows-2022-agent-progress-relay-qualifier-v1"
PS_SHA="38f4384643b3fa0de714d2367b712c2e0fa1c89e2cfd131ae6b831ad962b1033"
RUSTC_SHA="e2a1cbf58a95db9fbbcd7d5086fa993626f1abab4d882425b9a4bf023966c996"
PRODUCT_GIT="e106460b625679d33ea1616e8dfc6bb610d56f83"
def need(ok,msg):
    if not ok:raise ValueError(msg)
def scope():
    e=os.environ
    event=json.loads(P(e["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
    need(os.name=="nt" and e["GITHUB_EVENT_NAME"]=="push" and e["GITHUB_RUN_ATTEMPT"]=="1" and e["GITHUB_REF"]==BRANCH and e["GITHUB_REPOSITORY_ID"]=="1460836179" and e["GITHUB_REPOSITORY_OWNER_ID"]=="1191872","wrong scope")
    need(event["before"]==BASE and event["after"]==e["GITHUB_SHA"] and event["ref"]==BRANCH and event["created"] is False and event["deleted"] is False and event["forced"] is False,"wrong exact successor")
def load_loader():
    p=P(__file__).with_name("pr382-windows-ordinary-nextest-loader.py")
    spec=importlib.util.spec_from_file_location("loader",p)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    return m
class NativeFileApi:
    def __init__(self):
        from ctypes import wintypes as w
        self.w=w;self.k=ctypes.WinDLL(r"C:\Windows\System32\kernel32.dll",use_last_error=True)
        class FileId(ctypes.Structure):
            _fields_=[("volume",ctypes.c_ulonglong),("id",ctypes.c_ubyte*16)]
        class Basic(ctypes.Structure):
            _fields_=[("creation",ctypes.c_longlong),("access",ctypes.c_longlong),("write",ctypes.c_longlong),("change",ctypes.c_longlong),("attrs",w.DWORD)]
        class Standard(ctypes.Structure):
            _fields_=[("allocation",ctypes.c_longlong),("end",ctypes.c_longlong),("links",w.DWORD),("delete",ctypes.c_ubyte),("directory",ctypes.c_ubyte)]
        class Tag(ctypes.Structure):
            _fields_=[("attrs",w.DWORD),("tag",w.DWORD)]
        self.FileId=FileId;self.Basic=Basic;self.Standard=Standard;self.Tag=Tag
        self.create=self.k.CreateFileW;self.create.argtypes=[w.LPCWSTR,w.DWORD,w.DWORD,ctypes.c_void_p,w.DWORD,w.DWORD,w.HANDLE];self.create.restype=w.HANDLE
        self.info=self.k.GetFileInformationByHandleEx;self.info.argtypes=[w.HANDLE,ctypes.c_int,ctypes.c_void_p,w.DWORD];self.info.restype=w.BOOL
        self.ft=self.k.GetFileType;self.ft.argtypes=[w.HANDLE];self.ft.restype=w.DWORD
        self.final=self.k.GetFinalPathNameByHandleW;self.final.argtypes=[w.HANDLE,w.LPWSTR,w.DWORD,w.DWORD];self.final.restype=w.DWORD
        self.read=self.k.ReadFile;self.read.argtypes=[w.HANDLE,ctypes.c_void_p,w.DWORD,ctypes.POINTER(w.DWORD),ctypes.c_void_p];self.read.restype=w.BOOL
        self.seek=self.k.SetFilePointerEx;self.seek.argtypes=[w.HANDLE,ctypes.c_longlong,ctypes.POINTER(ctypes.c_longlong),w.DWORD];self.seek.restype=w.BOOL
        self.close=self.k.CloseHandle;self.close.argtypes=[w.HANDLE];self.close.restype=w.BOOL
    def open(self,p):
        # Read-share only means no writer/deleter can modify or replace the
        # private image while any qualifier handle is live; no reparse open.
        h=self.create(str(p),0x80000000,1,None,3,0x00200000|0x80,None)
        need(h not in (None,ctypes.c_void_p(-1).value),"native no-write/no-delete open")
        return h
    def record(self,h):
        need(self.ft(h)==1,"native disk file type")
        fid=self.FileId();basic=self.Basic();standard=self.Standard();tag=self.Tag()
        for cls,obj in ((18,fid),(0,basic),(1,standard),(9,tag)):
            need(self.info(h,cls,ctypes.byref(obj),ctypes.sizeof(obj)),"native file metadata")
        need(fid.volume!=0 and any(fid.id) and not standard.delete and not tag.tag and not tag.attrs&0x400 and basic.attrs==tag.attrs,"native stable non-reparse identity")
        return {"volume":int(fid.volume),"fileId":bytes(fid.id).hex(),"creation":int(basic.creation),"lastWrite":int(basic.write),"change":int(basic.change),"attributes":int(tag.attrs),"size":int(standard.end),"allocation":int(standard.allocation),"links":int(standard.links),"directory":bool(standard.directory)}
    def path(self,h):
        buf=ctypes.create_unicode_buffer(32768)
        n=self.final(h,buf,len(buf),0)
        value=buf.value
        need(0<n<len(buf) and value.startswith("\\\\?\\") and re.fullmatch(r"[A-Za-z]:\\.*",value[4:]) is not None,"native canonical local DOS path")
        return value[4:]
    def chunk(self,h,n):
        b=ctypes.create_string_buffer(n);count=self.w.DWORD()
        need(self.read(h,b,n,ctypes.byref(count),None) and count.value<=n,"native file read")
        return b.raw[:count.value]
    def rewind(self,h):
        result=ctypes.c_longlong()
        need(self.seek(h,0,ctypes.byref(result),0) and result.value==0,"native held rewind")
    def release(self,h):need(self.close(h),"close native held file")
def native_identity(api,h,path,links):
    row=api.record(h)
    need(type(row) is dict and row.get("directory") is False and type(row.get("attributes")) is int and not row["attributes"]&0x410,"wrong generated fixture file identity")
    need(type(row.get("volume")) is int and row["volume"]>0 and re.fullmatch("[a-f0-9]{32}",row.get("fileId","")) is not None and int(row["fileId"],16)!=0,"native volume/file ID")
    need(type(row.get("links")) is int and row["links"] in links and type(row.get("size")) is int and 0<row["size"]<=64*1024*1024,"wrong generated fixture file identity")
    need(api.path(h).casefold()==str(path).casefold(),"native canonical path identity")
    return row
@contextlib.contextmanager
def native_hold(m,api,path,root,links):
    m.checked_path(path,root)
    h=api.open(path)
    try:yield h,native_identity(api,h,path,links)
    finally:api.release(h)
def compare_named(m,api,held,path,root,initial,links):
    need(native_identity(api,held,path,links)==initial,"held native metadata changed")
    with native_hold(m,api,path,root,links) as (_,named):
        need(named==initial,"generated fixture path changed")
def hash_native(api,h,size,dst=None):
    digest=hashlib.sha256();length=0;api.rewind(h)
    while chunk:=api.chunk(h,1024*1024):
        length+=len(chunk);need(length<=size,"native held read overflow")
        digest.update(chunk)
        if dst is not None:dst.write(chunk)
    need(length==size,"native held read length")
    return digest.hexdigest()
def source_host_2022(m):
    import sys,platform
    e=os.environ
    need(sys.platform=="win32" and platform.machine().lower() in ("amd64","x86_64"),"wrong Windows host")
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Windows" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872","wrong exact hosted repository")
    workspace=m.checked_path(e["GITHUB_WORKSPACE"],directory=True)
    git=lambda *a:subprocess.check_output(["git","-C",str(workspace),*a],text=True).strip()
    need(git("rev-parse","HEAD")==e["GITHUB_SHA"] and not git("status","--porcelain","--untracked-files=no"),"wrong checkout")
    v=sys.getwindowsversion();need((v.major,v.minor,v.build)==(10,0,20348) and e.get("ImageOS")=="win22" and bool(e.get("ImageVersion")),"wrong Windows 2022 image")
    return workspace,{"sha":e["GITHUB_SHA"],"tree":git("rev-parse","HEAD^{tree}"),"run":e["GITHUB_RUN_ID"],"attempt":e["GITHUB_RUN_ATTEMPT"],"image":e["ImageVersion"],"imageOS":e["ImageOS"],"windowsBuild":v.build}
def product_extraction(source):
    # Extract literal from the real b722 product function, not a rewritten
    # shell relay. Rust's escaped newline consumes following indentation;
    # doubled format braces and the three original substitutions are exact.
    begin='#[cfg(windows)]\nfn windows_launcher_command'
    need(source.count(begin)==1,"ambiguous product relay function")
    start=source.index(begin);end=source.index("\nfn launcher_command",start)
    function=source[start:end]
    need("let path = exe.replace('\\\'', \"''\");" in function,"product path escaping differs")
    need('base64::engine::general_purpose::STANDARD.encode(utf16)' in function and 'script.encode_utf16().flat_map(u16::to_le_bytes)' in function,"product encoding differs")
    need('"powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand {}"' in function,"product launcher flags differ")
    matched=re.search(r'let script = format!\(\n        "(.*?)",\n        provider.name\(\)\n    \);',function,flags=re.S)
    need(matched is not None,"product script template missing")
    template=re.sub(r"\\\n[ \t]*","",matched.group(1))
    need("\\" not in template and "\n" not in template and template.count("{path}")==1 and template.count("{HOOK_ARG}")==1,"unexpected product script escape")
    hook=re.search(r'^const HOOK_ARG: &str = "([a-z0-9-]+)";$',source,flags=re.M)
    need(hook is not None and 'Self::Codex => "codex",' in source,"product Codex literal missing")
    marker='    fn windows_launcher_relays_exact_hook_input_to_a_child_process()'
    need(source.count(marker)==1,"ambiguous original test")
    start=source.index(marker);end=source.index("\n    #[cfg(unix)]",start)
    test=source[start:end]
    fixture=re.search(r'r#"(.*?)"#,',test,flags=re.S)
    event=re.search(r'let event = ("(?:[^"\\]|\\.)*")\.as_bytes\(\);',test)
    args=re.search(r'format!\(("agent-progress\\ncodex\\n\{HOOK_ARG\}")\),',test)
    need(fixture is not None and event is not None and args is not None,"original child fixture/event/args missing")
    need('sandbox.path().join("Judd\'s & tools")' in test and 'dir.join("Hook receiver.exe")' in test,"original literal path differs")
    need('Duration::from_secs(30)' in test and 'hook_json_bytes(&received), event' in test and '"测试.rs"' in test,"original assertions differ")
    return {"template":template,"hook":hook.group(1),"fixture":fixture.group(1).encode("utf-8"),"event":json.loads(event.group(1)).encode("utf-8"),"args":json.loads(args.group(1)).replace("{HOOK_ARG}",hook.group(1)).encode("utf-8")}
def encoded_command(extraction,executable):
    path=str(executable).replace("'","''")
    script=extraction["template"].format("codex",path=path,HOOK_ARG=extraction["hook"])
    return base64.b64encode(script.encode("utf-16-le")).decode("ascii")
def exact_received(extraction,wire,args):
    payload=wire[3:] if wire.startswith(b"\xef\xbb\xbf") else wire
    need(payload==extraction["event"] and json.loads(payload)["path"]=="测试.rs","real PowerShell binary input differs")
    need(args==extraction["args"],"real PowerShell child args differ")
    return {"binaryInputExact":True,"utf8PathExact":True,"crlfExact":True,"oneBOMRemoved":wire.startswith(b"\xef\xbb\xbf"),"argumentsExact":True}
def main():
    scope();m=load_loader();workspace,source=source_host_2022(m)
    root=m.checked_path(os.environ["RUNNER_TEMP"],directory=True)/("ge-agent-progress-relay-qualifier-"+os.environ["GITHUB_RUN_ID"]+"-"+os.environ["GITHUB_RUN_ATTEMPT"])
    root.mkdir(exist_ok=False);probe=root/"fixture-env-probe";probe.mkdir(exist_ok=False)
    record={"source":source,"actualPowerShellEnvironmentRelay":False,"actualProductRustLauncher":False,"windows2025Coverage":False,"ordinaryRustCompiled":False,"applicationPackage":False,"cargoExecuted":False,"qualifierOnly":True}
    try:
        record["stage"]="private Windows 2022 OS profile and exact tools";system,git=m.system_paths();tools=m.fixed_fixture_tools(system)
        need(tools["powershellSha"]==PS_SHA and tools["rustcSha"]==RUSTC_SHA,"previous qualified Windows 2022 tools changed")
        env=m.child_env(probe,workspace,workspace/"src-tauri/target",system,git,workspace/"src-tauri",{"outDir":None,"nonTest":{}},tools,m.WINDOWS_COMPILER_TEST,probe_only=True)
        record["privateKnownFoldersExact"]=bool(m.verify_private_known_folders(env,probe,system))
        need(record["privateKnownFoldersExact"] is True,"missing exact private known folders")
        powershell=m.check_fixture_tool(tools,"powershell");rustc=m.check_fixture_tool(tools,"rustc")
        record["powershellSha256"]=tools["powershellSha"];record["rustcSha256"]=tools["rustcSha"]
        cmd=m.checked_path(system/"cmd.exe",system);where=m.checked_path(system/"where.exe",system)
        located=subprocess.check_output([str(cmd),"/d","/c",str(where),"powershell.exe"],env=env,cwd=probe,text=True,timeout=15).splitlines()
        need(len(located)==1 and m.checked_path(located[0],system)==powershell,"foreign private PowerShell resolution")
        record["stage"]="extract exact existing product template and child fixture"
        product=subprocess.check_output([str(git),"-C",str(workspace),"show","HEAD:src-tauri/src/agent_progress.rs"])
        need(hashlib.sha1(b"blob "+str(len(product)).encode()+b"\0"+product).hexdigest()==PRODUCT_GIT,"wrong existing product relay source")
        ext=product_extraction(product.decode("utf-8"));record["productGit"]=PRODUCT_GIT
        record["templateSha256"]=hashlib.sha256(ext["template"].encode()).hexdigest()
        record["childSourceSha256"]=hashlib.sha256(ext["fixture"]).hexdigest()
        dir=probe/"Judd's & tools";dir.mkdir(exist_ok=False)
        source_file=dir/"relay.rs";exe=dir/"Hook receiver.exe"
        with source_file.open("xb") as f:f.write(ext["fixture"])
        record["stage"]="fixed direct rustc child fixture only"
        result=subprocess.run([str(rustc),str(source_file),"-o",str(exe)],env=env,cwd=probe,stdin=subprocess.DEVNULL,capture_output=True,timeout=90,check=False)
        record["compileExit"]=result.returncode;record["compileOutputSha256"]=hashlib.sha256(result.stdout+result.stderr).hexdigest()
        need(result.returncode==0,"direct Rust receiver compile failed")
        need(m.file_sha(source_file)==record["childSourceSha256"],"receiver source changed");m.check_fixture_tool(tools,"rustc")
        api=NativeFileApi()
        record["stage"]="held private single-link receiver image"
        with native_hold(m,api,exe,dir,(1,)) as (held,identity):
            digest=hash_native(api,held,identity["size"]);record["receiverExeSha256"]=digest
            compare_named(m,api,held,exe,dir,identity,(1,))
            m.pe_header_imports(exe)
            record["stage"]="actual fixed PowerShell environment relay"
            encoded=encoded_command(ext,exe)
            result=subprocess.run([str(powershell),"-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",encoded],env=env,cwd=probe,input=ext["event"],capture_output=True,timeout=30,check=False)
            record["powershellExit"]=result.returncode;record["powershellOutputSha256"]=hashlib.sha256(result.stdout+result.stderr).hexdigest()
            need(result.returncode==0,"real PowerShell environment execution failed")
            record["stage"]="actual receiver binary input and args"
            received=m.checked_path(dir/"received.bin",dir,regular=True);args=m.checked_path(dir/"received.args",dir,regular=True)
            need(received.stat().st_size<=4096 and args.stat().st_size<=4096,"receiver output too large")
            record["assertions"]=exact_received(ext,received.read_bytes(),args.read_bytes())
            compare_named(m,api,held,exe,dir,identity,(1,))
            need(hash_native(api,held,identity["size"])==digest,"receiver image changed")
        m.check_fixture_tool(tools,"powershell");m.check_fixture_tool(tools,"rustc")
        record["actualPowerShellEnvironmentRelay"]=True
    except Exception as error:
        record["failureType"]=type(error).__name__
        reasons={"previous qualified Windows 2022 tools changed","missing exact private known folders","foreign private PowerShell resolution","wrong existing product relay source","ambiguous product relay function","product path escaping differs","product encoding differs","product launcher flags differ","product script template missing","unexpected product script escape","product Codex literal missing","ambiguous original test","original child fixture/event/args missing","original literal path differs","original assertions differ","direct Rust receiver compile failed","receiver source changed","real PowerShell environment execution failed","receiver output too large","real PowerShell binary input differs","real PowerShell child args differ","receiver image changed","native no-write/no-delete open","native stable non-reparse identity","native canonical path identity"}
        record["failureReason"]=str(error) if str(error) in reasons else "unclassified"
    finally:record["cleanup"]=m.cleanup_ordinary_profile(probe)
    need(source_host_2022(m)[1]==source,"source changed")
    m.write(root/"windows-2022-agent-progress-relay-result.json",record)
    need(record.get("actualPowerShellEnvironmentRelay") is True and record.get("actualProductRustLauncher") is False and record.get("windows2025Coverage") is False and record.get("cargoExecuted") is False and record.get("privateKnownFoldersExact") is True and m.ordinary_cleanup_passed(record["cleanup"]),"environment qualification incomplete")
if __name__=="__main__":main()
