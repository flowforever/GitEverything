"""Non-admitting relay diagnosis: no App build, no ordinary test substitution."""
import base64, importlib.util, hashlib, json, os, pathlib, subprocess, sys, time
P=pathlib.Path
loader_path=P(__file__).with_name('pr382-windows-ordinary-nextest-loader.py')
spec=importlib.util.spec_from_file_location('ordinary_relay',loader_path)
l=importlib.util.module_from_spec(spec);sys.modules[spec.name]=l;spec.loader.exec_module(l)
MODES=('exact','receiver','launcher')
MARKERS=('receiver-entry','receiver-eof','receiver-exit','ps-entry','ps-started','ps-before-copy','ps-after-copy','ps-after-close','ps-after-wait','ps-caught')
def replace_once(s,a,b):
    l.need(s.count(a)==1,'ambiguous fixed diagnostic marker');return s.replace(a,b,1)
def fixture(ext,mode):
    s=ext['fixture'].decode('utf-8')
    if mode!='exact':
        s=replace_once(s,'    let mut received = Vec::new();','    std::fs::write(parent.with_file_name("receiver-entry"), b"1")?;\n    let mut received = Vec::new();')
        s=replace_once(s,'    std::io::stdin().read_to_end(&mut received)?;','    std::io::stdin().read_to_end(&mut received)?;\n    std::fs::write(parent.with_file_name("receiver-eof"), b"1")?;')
        s=replace_once(s,'    std::fs::write(parent.with_extension("args"), args.join("\\n"))','    std::fs::write(parent.with_extension("args"), args.join("\\n"))?;\n    std::fs::write(parent.with_file_name("receiver-exit"), b"1")')
    return s.encode('utf-8')
def command(ext,exe,mode):
    exact=l.encoded_command(ext,exe)
    if mode!='launcher':return exact
    script=base64.b64decode(exact).decode('utf-16-le')
    def marker(n):return '[IO.File]::WriteAllText(\''+str(exe.with_name(n)).replace("'","''")+"','1');"
    for old,new in [
      ("try{$info=", "try{"+marker('ps-entry')+'$info='),
      ('$child=[System.Diagnostics.Process]::Start($info);','$child=[System.Diagnostics.Process]::Start($info);'+marker('ps-started')),
      ('try{[Console]::OpenStandardInput().CopyTo($child.StandardInput.BaseStream)}','try{'+marker('ps-before-copy')+'[Console]::OpenStandardInput().CopyTo($child.StandardInput.BaseStream);'+marker('ps-after-copy')+'}'),
      ('finally{$child.StandardInput.Close()}', 'finally{$child.StandardInput.Close();'+marker('ps-after-close')+'}'),
      ('$child.WaitForExit()}catch{}','$child.WaitForExit();'+marker('ps-after-wait')+'}catch{'+marker('ps-caught')+'}')]:
        script=replace_once(script,old,new)
    return base64.b64encode(script.encode('utf-16-le')).decode('ascii')
def markers(directory):
    result={}
    for name in (*MARKERS,'received.bin','received.args'):
        p=directory/name
        if p.exists():
            l.checked_path(p,directory,regular=True)
            st=p.stat();l.need(st.st_size<=4096,'diagnostic receipt bound');result[name]={'size':st.st_size,'mtimeNs':st.st_mtime_ns}
    return result
def run_case(workspace,system,git,tools,ext,root,mode,index):
    root.mkdir(exist_ok=False);env=l.child_env(root,workspace,workspace/'src-tauri/target',system,git,workspace/'src-tauri',{'outDir':None,'nonTest':{}},tools,l.WINDOWS_COMPILER_TEST,probe_only=True)
    d=root/"Judd's & tools";d.mkdir(exist_ok=False);src=d/'relay.rs';exe=d/'Hook receiver.exe';src.write_bytes(fixture(ext,mode));row={'mode':mode,'trial':index,'fixtureSha256':l.file_sha(src),'exactLauncher':mode!='launcher','exactReceiver':mode=='exact','ordinaryAdmission':False}
    t=time.monotonic()
    try:
        compiler=l.check_fixture_tool(tools,'rustc');ps=l.check_fixture_tool(tools,'powershell')
        build=subprocess.run([str(compiler),str(src),'-o',str(exe)],env=env,cwd=root,stdin=subprocess.DEVNULL,capture_output=True,timeout=90,check=False)
        row.update(compileExit=build.returncode,compileSeconds=round(time.monotonic()-t,3));l.need(build.returncode==0,'receiver compile failed')
        native=l.shell_link_module();api=native.NativeFileApi()
        with native.native_hold(l,api,exe,d,(1,)) as (held,identity):
            row['receiverExeSha256']=native.hash_native(api,held,identity['size']);l.pe_header_imports(exe)
            encoded=command(ext,exe,mode);row['launcherSha256']=hashlib.sha256(base64.b64decode(encoded)).hexdigest()
            out=d/'relay.stdout';err=d/'relay.stderr'
            with l.relay_log_writer(api,out,d) as (stdout,oi),l.relay_log_writer(api,err,d) as (stderr,ei):
                args=[str(ps),'-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',encoded];start=time.monotonic()
                with subprocess.Popen(args,env=env,cwd=root,stdin=subprocess.PIPE,stdout=stdout,stderr=stderr) as child:
                    try:child.communicate(input=ext['event'],timeout=30);row['withinOriginal30s']=True
                    except subprocess.TimeoutExpired:
                        row['withinOriginal30s']=False;row['markersAt30s']=markers(d)
                        # Diagnostics only: see if an otherwise identical relay finishes after 30s.
                        try:child.wait(timeout=60)
                        except subprocess.TimeoutExpired:child.kill();child.wait(timeout=5);row['killedOwnedLauncher']=True
                    row.update(launcherExit=child.returncode,seconds=round(time.monotonic()-start,3),markersAtExit=markers(d))
                oi=l.relay_log_after_write(api,stdout,out,oi);ei=l.relay_log_after_write(api,stderr,err,ei)
            try:row['diagnosticBytes']=[len(l.relay_log_read(api,out,d,oi)),len(l.relay_log_read(api,err,d,ei))]
            except Exception as ex:row['diagnosticReadError']=type(ex).__name__
            if (d/'received.bin').is_file() and (d/'received.args').is_file():
                try:row['exactResult']=l.exact_received(ext,(d/'received.bin').read_bytes(),(d/'received.args').read_bytes())
                except Exception as ex:row['exactResultError']=type(ex).__name__
            native.compare_named(l,api,held,exe,d,identity,(1,))
    except Exception as ex:row['failureType']=type(ex).__name__;row['failureStage']=str(ex)[:200] if type(ex) is ValueError else type(ex).__name__
    finally:row['cleanup']=l.cleanup_ordinary_profile(root)
    print(json.dumps(row,sort_keys=True),flush=True);return row

def main():
    l.need(len(sys.argv)==2 and sys.argv[1] in MODES,'invalid diagnostic mode');mode=sys.argv[1]
    workspace,source=l.source_host();system,git=l.system_paths();tools=l.fixed_fixture_tools(system)
    raw=subprocess.check_output([str(git),'-C',str(workspace),'show','HEAD:src-tauri/src/agent_progress.rs']);l.need(hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()==l.PRODUCT_RELAY_GIT,'product relay source mismatch')
    ext=l.product_extraction(raw.decode('utf-8'));l.need(hashlib.sha256(ext['template'].encode()).hexdigest()==l.PRODUCT_RELAY_TEMPLATE_SHA and hashlib.sha256(ext['fixture']).hexdigest()==l.PRODUCT_RELAY_CHILD_SHA,'fixture source mismatch')
    result={'source':source,'mode':mode,'productGit':l.PRODUCT_RELAY_GIT,'ordinaryAdmission':False,'appBuild':False,'runs':[]}
    temp=l.checked_path(os.environ['RUNNER_TEMP'],directory=True);root=temp/('ge-relay-diagnosis-'+os.environ['GITHUB_RUN_ID']+'-'+os.environ['GITHUB_RUN_ATTEMPT']);root.mkdir(exist_ok=False)
    for trial in range(2):result['runs'].append(run_case(workspace,system,git,tools,ext,root/str(trial),mode,trial))
    l.write(root/'diagnosis.json',result)
if __name__=='__main__':main()
