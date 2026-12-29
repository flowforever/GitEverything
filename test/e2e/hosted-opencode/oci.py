#!/usr/bin/python3 -I
"""Dedicated hosted-only OCI probe; no host executable launch, binds or credentials."""
import contextlib,hashlib,json,os,pathlib,platform,re,secrets,select,shutil,socket,stat,subprocess,sys,tempfile,time
P=pathlib.Path;HERE=P(__file__).resolve().parent
BASE_REF='docker.io/library/python@sha256:389e902ef17f72e4f0675962b09a07e584f26fab3d15f927926cade9dfcfa6c4'
BASE_ID='sha256:19cb58cb84890aba5904110d918126bfed5be047d20a0ac3e2d4f1daf96bd6d2'
BASE_LAYERS=['sha256:'+x for x in ('bef60947315b401350e36cb1ee916c0cb8c611b9a897f1dd6fe5a89837400c52','7524630667d0cf70ebf13875766dd059b43c1b02e2f9c5623c6698559f5bd645','8dffe722b35667f9b142ec64814db650befc3d93650e7dbbc62edef1884f1177','e39f07b694e8653d496fafd753e6868badef6ff1bc3c87935bb0280fd08302cf','54b4c120cba4df8995e4a0af55b1c6372ba511655168e889d1a5b1f50b8824c2','61c4a8d76b9cce4bd0da391355d063cebf1d022ee38e552774a8f16591339d25','0afe5e369777eab47fd392bbb67f10efffe40330c9d4c1d5746d92f49f738489')]
BASE_ENV=['PATH=/usr/local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin','LANG=C.UTF-8','GPG_KEY=7169605F62C751356D054A26A821E680E5FA6305','PYTHON_VERSION=3.12.16','PYTHON_SHA256=b5796915dc45ff745cfb4e990a7e7c93d6f546328a102ce31448d69ebc37575c']
NS=('cgroup','ipc','mnt','net','pid','uts');UID=65532;MAX=8*1024*1024
TMPFS={'/fixture':'rw,nosuid,nodev,noexec,size=268435456,mode=0700,uid=65532,gid=65532','/tmp':'rw,nosuid,nodev,noexec,size=268435456,mode=0700,uid=65532,gid=65532'}
# Exact engine-generated mount roster observed in independently verified #266,
# plus two explicit private tmpfs mounts for synthetic Git/agent state.
MOUNTS={'/':'overlay','/dev':'tmpfs','/dev/mqueue':'mqueue','/dev/pts':'devpts','/etc/hostname':'ext4','/etc/hosts':'ext4','/etc/resolv.conf':'ext4','/proc':'proc','/proc/acpi':'tmpfs','/proc/bus':'proc','/proc/fs':'proc','/proc/interrupts':'tmpfs','/proc/irq':'proc','/proc/kcore':'tmpfs','/proc/keys':'tmpfs','/proc/latency_stats':'tmpfs','/proc/scsi':'tmpfs','/proc/sys':'proc','/proc/sysrq-trigger':'proc','/proc/timer_list':'tmpfs','/sys':'sysfs','/sys/firmware':'tmpfs','/sys/fs/cgroup':'cgroup2','/fixture':'tmpfs','/tmp':'tmpfs'}
WRITABLE={'/dev','/dev/mqueue','/dev/pts','/proc','/proc/interrupts','/proc/kcore','/proc/keys','/proc/latency_stats','/proc/timer_list','/fixture','/tmp'}
def need(ok,msg):
    if not ok:raise RuntimeError(msg)
def digest(p):
    with P(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def read_json(raw):
    def unique(pairs):
        r={}
        for k,v in pairs:need(k not in r,'duplicate JSON field');r[k]=v
        return r
    need(len(raw)<MAX,'oversize JSON');return json.loads(raw,object_pairs_hook=unique)
def emit(v):print(json.dumps(v,separators=(',',':'),sort_keys=True),flush=True)
def namespaces(root='/proc/self'):return {k:os.readlink(root+'/ns/'+k) for k in NS}
def status(raw):return dict(x.split(':',1) for x in raw.splitlines() if ':' in x)
def mount_rows(raw):
    rows={}
    for line in raw.splitlines():
        a,sep,b=line.partition(' - ');a=a.split();b=b.split();need(sep and len(a)>=6 and len(b)>=3,'invalid mountinfo')
        path=a[4];opts=a[5].split(',');need(path not in rows and '\\' not in path and ('ro' in opts)^('rw' in opts),'duplicate/invalid mount row')
        need(re.fullmatch(r'[0-9]+:[0-9]+',a[2]) and a[3].startswith('/') and '\\' not in a[3] and '\\' not in b[1],'invalid mount root/source/device')
        rows[path]={'id':int(a[0]),'parent':int(a[1]),'device':a[2],'root':a[3],'source':b[1],'type':b[0],'ro':'ro' in opts,'options':sorted(opts)}
    return rows
def mount_cid(rows):
    ids=set()
    for p in ('/etc/hostname','/etc/hosts','/etc/resolv.conf'):
        m=re.fullmatch(r'(?:/var/lib/docker)?/containers/([a-f0-9]{64})/'+p.rsplit('/',1)[1],rows[p]['root']);need(m is not None,'foreign engine file mount root');ids.add(m.group(1))
    need(len(ids)==1,'ambiguous engine container identity');return ids.pop()
def validate_mounts(rows,cid):
    need(re.fullmatch(r'[a-f0-9]{64}',cid) and set(rows)==set(MOUNTS),'foreign/missing OCI mount roster: '+str(sorted(set(rows)^set(MOUNTS))))
    need(mount_cid(rows)==cid,'engine mount CID differs')
    readonly_proc={'/proc/bus','/proc/fs','/proc/irq','/proc/sys','/proc/sysrq-trigger'}
    masked_dirs={'/proc/acpi','/proc/scsi','/sys/firmware'}
    masked_files={'/proc/interrupts','/proc/kcore','/proc/keys','/proc/latency_stats','/proc/timer_list'}
    engine_files={'/etc/hostname','/etc/hosts','/etc/resolv.conf'}
    for p,r in rows.items():
        need(r['type']==MOUNTS[p] and r['ro']==(p not in WRITABLE),'wrong OCI mount: '+p)
        if p in engine_files:
            need(r['root'] in ('/var/lib/docker/containers/'+cid+'/'+p.rsplit('/',1)[1],'/containers/'+cid+'/'+p.rsplit('/',1)[1]) and r['source'].startswith('/dev/'),'foreign engine file mount')
        elif p in readonly_proc:need(r['root']==p.removeprefix('/proc') and r['device']==rows['/proc']['device'] and r['source']=='proc','foreign readonly proc mount')
        elif p in masked_files:need(r['root']=='/null' and r['device']==rows['/dev']['device'] and r['source']=='tmpfs','foreign masked proc file')
        elif p in masked_dirs:need(r['root']=='/' and r['source']=='tmpfs','foreign masked directory')
        elif p=='/sys/fs/cgroup':need(r['root'] in ('/','/docker/'+cid,'/system.slice/docker-'+cid+'.scope') and r['source'] in ('cgroup','cgroup2'),'foreign cgroup root')
        else:need(r['root']=='/' and r['source']==r['type'],'foreign OCI root/source: '+p)
    need(len({(rows[p]['device'],rows[p]['source']) for p in engine_files})==1,'engine file mount device/source disagreement')
    need(len({rows[p]['device'] for p in ('/','/dev','/proc','/sys','/fixture','/tmp')})==6,'private mount device identity aliased')
    for p in TMPFS:need({'nosuid','nodev','noexec'}.issubset(rows[p]['options']),'unsafe private fixture mount')
def validate_status(s,inner=False):
    # Actual #282 inner/host diagnostic: all UID/GID slots 65532 and
    # Groups [65532] only. Docker 28.0.4 sets AdditionalGids=[GID];
    # Linux compares fsgid/egid before supplemental groups. Repeating the
    # same fixed primary GID adds no membership. Reject all extras,
    # duplicates, foreign IDs or noncanonical tokens; no set-based waiver.
    uid=s['Uid'].split();gid=s['Gid'].split();groups=s['Groups'].split()
    need(uid==[str(UID)]*4 and gid==[str(UID)]*4 and groups in ([],[str(UID)]),'nonprivate uid/gid')
    need(all(int(s[k].strip(),16)==0 for k in ('CapInh','CapPrm','CapEff','CapBnd','CapAmb')) and s['NoNewPrivs'].strip()=='1' and s['Seccomp'].strip()=='2','privilege or seccomp boundary absent')
    pid=s['NSpid'].split();need(pid==['1'] if inner else len(pid)==2 and pid[-1]=='1','wrong namespace PID')
    return {'uidSlots':[int(x) for x in uid],'gidSlots':[int(x) for x in gid],'groups':[int(x) for x in groups]}
def validate_namespaces(actual,host):
    need(set(actual)==set(host)==set(NS) and all(re.fullmatch(k+r':\[\d+\]',actual[k]) and re.fullmatch(k+r':\[\d+\]',host[k]) and actual[k]!=host[k] for k in NS),'shared/invalid OCI namespace')
def verify_image(v,base):
    need(v['Os']=='linux' and v['Architecture']=='amd64' and v['Config'].get('Volumes') in (None,{}) and not v['Config'].get('OnBuild') and not v['Config'].get('Healthcheck'),'unexpected image behavior')
    layers=v['RootFS']['Layers'];need(layers==BASE_LAYERS if base else layers[:len(BASE_LAYERS)]==BASE_LAYERS and len(layers)==len(BASE_LAYERS)+2,'unexpected rootfs closure')
    need(v['Config']['Env']==BASE_ENV,'foreign base image environment')
    if base:need(v['Id']==BASE_ID and any(x.endswith('@'+BASE_REF.split('@')[1]) and x.split('@')[0] in ('python','docker.io/library/python','library/python') for x in v['RepoDigests']),'wrong official OCI digest')
def validate_inspect(v,image,wsha,labels=None):
    h=v['HostConfig'];c=v['Config'];need(v['Args']==['-i','PATH=/usr/bin:/bin','LANG=C.UTF-8','PWD=/fixture','/usr/local/bin/python3','-I','-S','-B','/ge-probe/oci.py','--inside',wsha] and v['Image']==image and c['User']=='65532:65532' and c['Entrypoint']==['/usr/bin/env'] and c['OpenStdin'] and c['StdinOnce'] and not c['Tty'],'foreign container image/user/entrypoint')
    need(h['NetworkMode']=='none' and h['ReadonlyRootfs'] is True and h['Privileged'] is False and h['CapDrop']==['ALL'] and not h.get('CapAdd') and h['SecurityOpt']==['no-new-privileges'] and h['IpcMode']=='none' and h['PidMode']=='' and h['CgroupnsMode']=='private','wrong OCI isolation configuration')
    need(not any(h.get(k) for k in ('Binds','Mounts','Devices','DeviceRequests','PortBindings','VolumesFrom','ExtraHosts','GroupAdd','Links','Dns','DnsOptions','DnsSearch','Sysctls')) and all(m.get('Type')=='tmpfs' and m.get('Destination') in TMPFS and not m.get('Source') and m.get('RW') is True for m in (v.get('Mounts') or [])),'unexpected host mount/device/privilege')
    need(h['Tmpfs']==TMPFS and h['Memory']==2147483648 and h['MemorySwap']==2147483648 and h['PidsLimit']==256 and h['NanoCpus']==2000000000,'unexpected private tmpfs/resources')
    need(c['Env']==BASE_ENV and c['Hostname']=='ge-opencode-fixture' and not c.get('Healthcheck') and not c.get('Volumes'),'foreign container environment')
    if labels is not None:need(c.get('Labels')==labels,'foreign container ownership labels')
def host_env(work):return {'PATH':'/usr/bin:/bin','HOME':str(work/'empty-home'),'LANG':'C','LC_ALL':'C','DOCKER_CONFIG':str(work/'docker-config'),'DOCKER_BUILDKIT':'0'}
def docker_cmd(work,*args):return ['/usr/bin/docker','--host','unix:///var/run/docker.sock','--config',str(work/'docker-config'),*args]
def command(args,work,timeout=90):
    return subprocess.check_output(args,env=host_env(work),cwd=work,stdin=subprocess.DEVNULL,stderr=subprocess.PIPE,timeout=timeout)
def dock(work,*args,timeout=90):return command(docker_cmd(work,*args),work,timeout)
def inspect(work,kind,i):
    v=read_json(dock(work,kind,'inspect',i));need(isinstance(v,list) and len(v)==1,'wrong inspect roster');return v[0]
def daemon_version(work):
    v=dock(work,'version','--format','{{.Server.Version}}').decode().strip();need(re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+(?:[-+.A-Za-z0-9]*)?',v),'Docker daemon not responsive');return v
def absent_resource(work,kind,identity):
    version=daemon_version(work)
    result=subprocess.run(docker_cmd(work,kind,'inspect',identity),env=host_env(work),cwd=work,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=20,check=False)
    stderr=result.stderr.decode().strip();noun='container' if kind=='container' else 'image'
    need(result.returncode==1 and result.stdout.strip() in (b'',b'[]') and stderr in ('Error response from daemon: No such '+noun+': '+identity,'Error: No such '+noun+': '+identity),'resource absence not authenticated: '+kind)
    need(daemon_version(work)==version,'Docker daemon identity changed during absence proof')
    return {'kind':kind,'identity':identity,'absent':True,'daemonVersion':version,'inspectExit':1,'inspectStderr':stderr}
def query_resource(work,kind,identity):
    version=daemon_version(work)
    r=subprocess.run(docker_cmd(work,kind,'inspect',identity),env=host_env(work),cwd=work,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=20,check=False)
    if r.returncode!=0:return None,absent_resource(work,kind,identity)
    rows=read_json(r.stdout);need(isinstance(rows,list) and len(rows)==1 and daemon_version(work)==version,'unexpected owned resource query')
    return rows[0],None
def cleanup_created_name(work,name,returned_cid,image,labels,observed):
    # Name is a fresh, absent-before nonce. Recover exact owned resource even
    # if the create command timed out or returned malformed/missing stdout.
    obj,absence=query_resource(work,'container',name)
    if obj is None:
        need(not isinstance(returned_cid,str) or not re.fullmatch('[0-9a-f]{64}',returned_cid),'created owned container missing without retirement receipt')
        return [absence]
    cid=obj.get('Id')
    need(isinstance(cid,str) and re.fullmatch('[0-9a-f]{64}',cid) and obj.get('Name')=='/'+name and obj.get('Config',{}).get('Labels')==labels and isinstance(image,str) and re.fullmatch('sha256:[0-9a-f]{64}',image) and obj.get('Image')==image,'foreign container cleanup target')
    if isinstance(returned_cid,str) and re.fullmatch('[0-9a-f]{64}',returned_cid):need(cid==returned_cid,'returned container identity differs from owned name')
    snapshot_error=None
    if observed is None and obj['State']['Running'] is True:
        try:observed=observe_cleanup_snapshot(work,obj['State']['Pid'],cid)
        except (RuntimeError,subprocess.SubprocessError) as e:snapshot_error=type(e).__name__
    dock(work,'rm','-f',cid,timeout=30)
    proof=[absent_resource(work,'container',cid),absent_resource(work,'container',name)]
    if observed:
        retired=observed_absent(work,observed,cid);need(retired['exactPidAbsent'] is True and retired['namespaceDescendantCount']==0,'owned container namespace/process remains');proof.append(retired)
    cidproof=observed_cid_absent(work,cid);need(cidproof['cgroupDescendantCount']==0,'owned container cgroup descendant remains');proof.append(cidproof)
    if snapshot_error:proof.append({'snapshotFailure':snapshot_error,'admission':False})
    return proof
def cleanup_image(work,tag,image,labels):
    # Build may time out after tagging; do not rely on the local built flag.
    obj,absence=query_resource(work,'image',tag)
    if obj is None:
        need(image is None,'known owned image missing without retirement receipt');return [absence]
    actual=obj.get('Id');need(isinstance(actual,str) and re.fullmatch('sha256:[0-9a-f]{64}',actual) and obj.get('Config',{}).get('Labels')==labels and (image is None or actual==image),'foreign fixture image cleanup target')
    verify_image(obj,False)
    dock(work,'image','rm',tag,timeout=30)
    return [absent_resource(work,'image',tag),absent_resource(work,'image',actual)]
def cleanup_all(work,name,cid,image,labels,observed,proc,evidence):
    proof=[];errors=[]
    # Each owned resource gets an independent cleanup attempt even when a
    # preceding verification/removal fails. Never publish successful probe
    # evidence with any cleanup error.
    try:
        try:proof.extend(cleanup_created_name(work,name,cid,image,labels,observed))
        except Exception as e:errors.append({'stage':'container','errorType':type(e).__name__})
    finally:
        try:
            try:
                if proc is not None:
                    if proc.poll() is None:proc.kill()
                    proc.wait(10);proof.append({'controllerCliReaped':True})
            except Exception as e:errors.append({'stage':'controller-cli','errorType':type(e).__name__})
        finally:
            try:proof.extend(cleanup_image(work,tag_from_name(name),image,labels))
            except Exception as e:errors.append({'stage':'fixture-image','errorType':type(e).__name__})
    (evidence/'cleanup.json').write_text(json.dumps({'proof':proof,'errors':errors},sort_keys=True))
    if (work/'controller.stderr').is_file():
        logs=(work/'controller.stderr').read_bytes();need(len(logs)<MAX,'oversize controller logs');(evidence/'controller.stderr').write_bytes(logs)
    need(not errors,'owned OCI cleanup incomplete: '+','.join(e['stage'] for e in errors))
def tag_from_name(name):
    m=re.fullmatch('ge-opencode-([0-9a-f]{32})',name);need(m is not None,'wrong exact fixture nonce name')
    return 'ge-opencode-fixture:'+m.group(1)
def owned_label(receipt,nonce):
    return {'ge.opencode.synthetic':'true','ge.opencode.nonce':nonce,'ge.opencode.source':receipt['source'],'ge.opencode.run':receipt['runId']+'-'+receipt['attempt']}
def live_identity(receipt,run,jobs):
    need(run.get('id')==int(receipt['runId']) and run.get('run_attempt')==int(receipt['attempt']) and run.get('head_sha')==receipt['source'] and run.get('head_branch')=='test/plugin-opencode-real-probe' and run.get('event')=='workflow_dispatch' and run.get('status')=='in_progress' and run.get('repository',{}).get('id')==1460836179 and run.get('repository',{}).get('full_name')=='flowforever/GitEverything' and run.get('head_repository',{}).get('id')==1460836179 and run.get('head_repository',{}).get('full_name')=='flowforever/GitEverything' and run.get('path')=='.github/workflows/e2e-regression.yml','wrong live public run identity')
    listed=jobs.get('jobs');need(isinstance(listed,list) and jobs.get('total_count')==len(listed)==62,'wrong live workflow job roster')
    matching=[v for v in listed if v.get('name')=='plugin-opencode-real-probe']
    need(len(matching)==1 and matching[0].get('run_id')==int(receipt['runId']) and matching[0].get('head_sha')==receipt['source'] and matching[0].get('run_attempt')==int(receipt['attempt']) and matching[0].get('status')=='in_progress' and 'conclusion' in matching[0] and matching[0]['conclusion'] is None and matching[0].get('runner_group_id')==0 and matching[0].get('runner_group_name')=='GitHub Actions' and matching[0].get('labels')==['ubuntu-24.04'] and matching[0].get('runner_name')==receipt['host']['runnerName'] and type(matching[0].get('id'))==int and matching[0]['id']>0,'wrong actual live selected job and runner')
    need(all(v.get('status')=='completed' and v.get('conclusion')=='skipped' for v in listed if v is not matching[0]),'foreign runnable job present in dedicated OCI route')
    return {'runId':receipt['runId'],'attempt':receipt['attempt'],'jobId':matching[0]['id'],'runnerName':receipt['host']['runnerName'],'source':receipt['source'],'otherJobsSkipped':61,'authenticatedPublicApiTls':True}
def live_http_headers(raw,code):
    # Only bounded numeric public rate-limit metadata; body, arbitrary
    # response headers, URL and error text never enter failure evidence.
    out={'headersValid':False,'retryAfterPresent':False,'retryAfterSeconds':None,'rateLimitRemaining':None,'rateLimitResetEpoch':None}
    if not isinstance(raw,bytes) or not 0<len(raw)<=65536 or type(code)!=int:return out
    blocks=[b for b in re.split(rb'\r?\n\r?\n',raw) if b.strip()]
    if not blocks:return out
    lines=blocks[-1].splitlines()
    status_line=re.fullmatch(rb'HTTP/(?:1\.[01]|2|3) ([1-5][0-9]{2})(?: [^\r\n]*)?',lines[0])
    if status_line is None or int(status_line.group(1))!=code:return out
    names={b'retry-after':'retryAfterSeconds',b'x-ratelimit-remaining':'rateLimitRemaining',b'x-ratelimit-reset':'rateLimitResetEpoch'}
    seen=set();valid=True
    for line in lines[1:]:
        key,sep,value=line.partition(b':');key=key.lower()
        if key not in names:continue
        if key==b'retry-after':out['retryAfterPresent']=True
        value=value.strip()
        if key in seen or not sep or not re.fullmatch(rb'[0-9]{1,10}',value):valid=False;continue
        seen.add(key);out[names[key]]=int(value)
    out['headersValid']=valid
    return out
def live_retry_delay(code,exit_code,headers,attempt):
    # No access-denial retry, alternate endpoint/token, or rate-limit evasion.
    if attempt>=3 or exit_code!=22 or code not in (429,500,502,503,504) or not headers['headersValid'] or headers['rateLimitRemaining']==0:return None
    after=headers['retryAfterSeconds']
    # GitHub rate-limit documentation requires at least a minute when
    # 429 has no Retry-After; this short bounded route must stop instead.
    if code==429 and not headers['retryAfterPresent']:return None
    if headers['retryAfterPresent']:
        if type(after)!=int or not 0<=after<=10:return None
        return max((2,4)[attempt-1],after)
    return (2,4)[attempt-1]
def write_live_api_evidence(evidence,receipt,rows):
    (evidence/'live-api-attempts.json').write_text(json.dumps({'schemaVersion':1,'source':receipt['source'],'runId':receipt['runId'],'attempt':receipt['attempt'],'scope':'fixed public exact live API GET; no credentials, response body or raw headers in diagnostics','attempts':rows,'productionAuthority':False},sort_keys=True))
def live_api_request(work,receipt,evidence,rows,kind):
    need(kind in ('run','jobs') and all(isinstance(receipt[k],str) and re.fullmatch(r'[1-9][0-9]{0,19}',receipt[k]) for k in ('runId','attempt')),'wrong exact public live API request')
    prefix='https://api.github.com/repos/flowforever/GitEverything/actions/runs/'+receipt['runId']+'/attempts/'+receipt['attempt']
    url=prefix+('/jobs?per_page=100' if kind=='jobs' else '')
    base=work/('live-'+kind+'.json');need(not base.exists(),'live API output already exists')
    for n in (1,2,3):
        headers=work/('live-'+kind+'-'+str(n)+'.headers');body=work/('live-'+kind+'-'+str(n)+'.body')
        need(not headers.exists() and not body.exists(),'live API scratch already exists')
        exit_code=None;code=None;metadata=live_http_headers(b'',None);transport='returned'
        try:
            cmd=['/usr/bin/curl','-q','--fail','--silent','--show-error','--proto','=https','--max-redirs','0','--connect-timeout','15','--max-time','30','--max-filesize','2097152','--write-out','%{http_code}','--dump-header',str(headers),url,'-o',str(body)]
            try:
                run=subprocess.run(cmd,env=host_env(work),cwd=work,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=35,check=False)
                exit_code=run.returncode
                if re.fullmatch(rb'[1-5][0-9]{2}',run.stdout):code=int(run.stdout)
                if headers.is_file() and not headers.is_symlink() and headers.stat().st_size<=65536:metadata=live_http_headers(headers.read_bytes(),code)
            except subprocess.TimeoutExpired:
                transport='timeout'
            except OSError:
                transport='launch-error'
            delay=live_retry_delay(code,exit_code,metadata,n)
            row={'endpoint':kind,'requestNumber':n,'curlExit':exit_code,'httpStatus':code,'transport':transport,**metadata,'retryDelaySeconds':delay,'bodyVerified':False}
            rows.append(row);write_live_api_evidence(evidence,receipt,rows)
            if exit_code==0 and code==200 and metadata['headersValid']:
                need(body.is_file() and not body.is_symlink() and 0<body.stat().st_size<=2097152,'wrong bounded live API body')
                data=body.read_bytes();need(len(data)<=2097152,'live API body changed size')
                parsed=read_json(data);base.write_bytes(data)
                row['bodyVerified']=True;write_live_api_evidence(evidence,receipt,rows)
                return parsed
            if delay is None:raise RuntimeError('exact public live API request failed; see numeric diagnostic')
        finally:
            # Failed public API bodies/headers stay private and are removed,
            # never copied into evidence or exception text.
            for f in (headers,body):
                if f.exists():f.unlink()
        time.sleep(delay)
    raise RuntimeError('exact public live API attempts exhausted')
def authenticate_live(work,receipt,evidence):
    # Canonical host + exact source gate already passed. Public repository GET
    # only: exact API hostname, no redirects/token/proxy/ambient curl config.
    rows=[];write_live_api_evidence(evidence,receipt,rows)
    run=live_api_request(work,receipt,evidence,rows,'run')
    need(rows[-1]['rateLimitRemaining']!=0,'public live API rate limit exhausted before jobs; see numeric diagnostic')
    jobs=live_api_request(work,receipt,evidence,rows,'jobs')
    return live_identity(receipt,run,jobs)
def get(work,url,max_size,file):
    command(['/usr/bin/curl','-q','--fail','--silent','--show-error','--location','--proto','=https','--proto-redir','=https','--connect-timeout','20','--max-time','180','--max-filesize',str(max_size),url,'-o',str(file)],work,200)
# Read-only actual kernel observation, fixed source, exact decimal PID only.
OBSERVER=r'''import hashlib,json,os,pathlib,re,stat,sys
P=pathlib.Path("/proc")
mode,p=sys.argv[1:3]
if mode!="cid-absent":assert re.fullmatch("[1-9][0-9]{0,9}",p) and int(p)>1
base=P/p
def start(b):
 s=(b/"stat").read_text();return s[s.rfind(")")+2:].split()[19]
def ident(q):
 st=q.stat(follow_symlinks=False);assert stat.S_ISREG(st.st_mode) and st.st_nlink==1
 with q.open("rb") as f:sha=hashlib.file_digest(f,"sha256").hexdigest()
 return {"sha256":sha,"size":st.st_size,"uid":st.st_uid,"gid":st.st_gid,"mode":stat.S_IMODE(st.st_mode),"device":st.st_dev,"inode":st.st_ino}
if mode=="cid-absent":
 cid=p;assert len(sys.argv)==3 and re.fullmatch("[a-f0-9]{64}",cid)
 count=0
 for q in P.iterdir():
  if not q.name.isdigit():continue
  count+=1;assert count<=65536
  try:assert cid not in (q/"cgroup").read_text()
  except (FileNotFoundError,ProcessLookupError):pass
 v={"containerId":cid,"cgroupDescendantCount":0}
elif mode=="snapshot":
 cid=sys.argv[3];assert re.fullmatch("[a-f0-9]{64}",cid)
 first=start(base);cg=(base/"cgroup").read_text().strip();assert cg in ("0::/docker/"+cid,"0::/system.slice/docker-"+cid+".scope")
 v={"pid":int(p),"startTicks":first,"namespaces":{k:os.readlink(base/"ns"/k) for k in ("pid","cgroup")}}
 assert start(base)==first
elif mode=="observe":
 cid=sys.argv[3];assert re.fullmatch("[a-f0-9]{64}",cid);first=start(base)
 root=base/"root";exe=(base/"exe").stat();py=(root/"usr/local/bin/python3.12").stat();assert (exe.st_dev,exe.st_ino)==(py.st_dev,py.st_ino)
 env=(base/"environ").read_bytes().split(b"\0");assert set(env)=={b"",b"PATH=/usr/bin:/bin",b"LANG=C.UTF-8",b"PWD=/fixture"} and len(env)==4
 v={"pid":int(p),"startTicks":first,"exe":os.readlink(base/"exe"),"status":(base/"status").read_text(),"mountinfo":(base/"mountinfo").read_text(),"interfaces":(base/"net/dev").read_text(),"routes":(base/"net/route").read_text(),"ipv6":(base/"net/ipv6_route").read_text(),"cgroup":(base/"cgroup").read_text(),"environmentExact":True,"namespaces":{k:os.readlink(base/"ns"/k) for k in ("cgroup","ipc","mnt","net","pid","uts")},"hostNamespaces":{k:os.readlink(P/"1"/"ns"/k) for k in ("cgroup","ipc","mnt","net","pid","uts")},"fds":{x.name:os.readlink(x) for x in (base/"fd").iterdir()},"files":{n:ident(root/n) for n in ("fixture-bin/opencode","ge-probe/oci.py","ge-probe/probe.py","ge-probe/witness.json")}}
 assert start(base)==first
else:
 assert mode=="absent" and len(sys.argv)==7
 ticks,pidns,cgroupns,cid=sys.argv[3:];assert re.fullmatch("[0-9]+",ticks) and re.fullmatch(r"pid:\[\d+\]",pidns) and re.fullmatch(r"cgroup:\[\d+\]",cgroupns) and re.fullmatch("[a-f0-9]{64}",cid)
 if base.exists():
  try:assert start(base)!=ticks
  except FileNotFoundError:pass
 count=0
 for q in P.iterdir():
  if not q.name.isdigit():continue
  count+=1;assert count<=65536
  try:
   assert os.readlink(q/"ns/pid")!=pidns and os.readlink(q/"ns/cgroup")!=cgroupns
   assert cid not in (q/"cgroup").read_text()
  except (FileNotFoundError,ProcessLookupError):pass
 v={"pid":int(p),"startTicks":ticks,"pidNamespace":pidns,"cgroupNamespace":cgroupns,"containerId":cid,"exactPidAbsent":True,"namespaceDescendantCount":0}
print(json.dumps(v))
'''
def observed_kernel(work,pid,host,cid,witness,wsha):
    need(type(pid)==int and pid>1,'invalid running container PID')
    v=read_json(command(['/usr/bin/sudo','-n','/usr/bin/env','-i','PATH=/usr/bin:/bin','/usr/bin/python3','-I','-S','-B','-c',OBSERVER,'observe',str(pid),cid],work,60))
    need(v['hostNamespaces']==host,'actual host namespace witness changed');validate_namespaces(v['namespaces'],host);identity_status=validate_status(status(v['status']));validate_mounts(mount_rows(v['mountinfo']),cid)
    need(v['cgroup'].strip() in ('0::/docker/'+cid,'0::/system.slice/docker-'+cid+'.scope'),'wrong actual CID-bound cgroup')
    need(v['environmentExact'] is True,'actual controller environment not exact')
    files=v['files'];need(all(files['fixture-bin/opencode'][k]==val for k,val in witness['executable'].items()) and files['fixture-bin/opencode']['gid']==UID,'actual rootfs executable differs')
    for n,expected in (('ge-probe/oci.py',witness['controllerSha256']),('ge-probe/probe.py',witness['probeSha256']),('ge-probe/witness.json',wsha)):
        f=files[n];need(f['sha256']==expected and f['uid']==f['gid']==0 and f['mode']==0o644,'actual rootfs fixture file differs')
    need(v['exe']=='/usr/local/bin/python3.12' and v['pid']==pid,'unexpected controller kernel executable')
    need([line.split(':',1)[0].strip() for line in v['interfaces'].splitlines()[2:] if ':' in line]==['lo'] and not v['routes'].splitlines()[1:] and all(x.split()[-1]=='lo' for x in v['ipv6'].splitlines()),'foreign OCI network interface/route')
    need(set(v['fds'])=={'0','1','2'} and all(re.fullmatch(r'pipe:\[\d+\]',x) for x in v['fds'].values()),'unexpected controller inherited FD')
    return {'pid':pid,'startTicks':v['startTicks'],'namespaces':v['namespaces'],'mounts':mount_rows(v['mountinfo']),'uid':UID,'identityStatus':identity_status,'onlyPrivatePipes':True,'onlyLoopback':True,'noNewPrivs':True,'seccomp':True,'exe':v['exe'],'files':files,'cgroup':v['cgroup'].strip()}
def observe_cleanup_snapshot(work,pid,cid):
    need(type(pid)==int and pid>1,'invalid retiring OCI PID')
    return read_json(command(['/usr/bin/sudo','-n','/usr/bin/env','-i','PATH=/usr/bin:/bin','/usr/bin/python3','-I','-S','-B','-c',OBSERVER,'snapshot',str(pid),cid],work,20))
def observed_cid_absent(work,cid):
    return read_json(command(['/usr/bin/sudo','-n','/usr/bin/env','-i','PATH=/usr/bin:/bin','/usr/bin/python3','-I','-S','-B','-c',OBSERVER,'cid-absent',cid],work,30))
def observed_absent(work,observed,cid):
    return read_json(command(['/usr/bin/sudo','-n','/usr/bin/env','-i','PATH=/usr/bin:/bin','/usr/bin/python3','-I','-S','-B','-c',OBSERVER,'absent',str(observed['pid']),observed['startTicks'],observed['namespaces']['pid'],observed['namespaces']['cgroup'],cid],work,30))
def read_message(proc,seconds):
    fd=proc.stdout.fileno();t=time.monotonic()+seconds;buf=bytearray()
    while time.monotonic()<t:
        if not select.select([fd],[],[],max(0,t-time.monotonic()))[0]:break
        chunk=os.read(fd,65536);need(chunk,'controller EOF before proof');buf.extend(chunk);need(len(buf)<MAX,'oversize controller proof')
        if b'\n' in buf:
            line,rest=bytes(buf).split(b'\n',1);need(not rest,'multiple controller messages before host grant');return read_json(line)
    raise RuntimeError('controller handshake timeout')
def send(proc,line):proc.stdin.write((line+'\n').encode());proc.stdin.flush()
def run_hosted():
    # Import only the verified scope first. The scope is a pinned current blob.
    sys.path.insert(0,str(HERE));import scope
    receipt=scope.authorize();print(json.dumps(receipt,sort_keys=True),flush=True)
    import probe
    root=P(os.environ['RUNNER_TEMP']);host=namespaces();evidence=root/'ge-opencode-probe-evidence';evidence.mkdir(mode=0o700)
    with tempfile.TemporaryDirectory(prefix='ge-opencode-oci-',dir=root) as name:
        work=P(name);(work/'empty-home').mkdir(mode=0o700);(work/'docker-config').mkdir(mode=0o700);(work/'context').mkdir(mode=0o700);ctx=work/'context'
        live=authenticate_live(work,receipt,evidence);(evidence/'live-identity.json').write_text(json.dumps(live,sort_keys=True));shutil.copyfile(work/'live-run.json',evidence/'live-run.json');shutil.copyfile(work/'live-jobs.json',evidence/'live-jobs.json')
        docker_socket=P('/var/run/docker.sock');st=docker_socket.stat();need(stat.S_ISSOCK(st.st_mode) and st.st_uid==0 and not st.st_mode&0o002 and docker_socket.resolve(strict=True)==P('/run/docker.sock'),'foreign Docker daemon socket')
        get(work,'https://api.github.com/repos/anomalyco/opencode/releases/tags/v2.3.2',1048576,work/'release.json')
        get(work,'https://api.github.com/repos/anomalyco/opencode/git/ref/tags/v2.3.2',65536,work/'tag.json')
        url=probe.validate_metadata(probe.decode((work/'release.json').read_bytes()),probe.decode((work/'tag.json').read_bytes()))
        get(work,url,probe.ASSET_SIZE,work/'archive.tgz')
        original=probe.extract_bin(work/'archive.tgz',ctx/'opencode')
        for f in ('oci.py','probe.py'):shutil.copyfile(HERE/f,ctx/f);(ctx/f).chmod(0o644)
        witness={'hostNamespaces':host,'executable':{'sha256':original['sha256'],'size':original['size'],'uid':UID,'mode':0o500},'controllerSha256':digest(ctx/'oci.py'),'probeSha256':digest(ctx/'probe.py'),'source':receipt['source'],'tree':receipt['tree'],'baseManifest':BASE_REF,'baseConfig':BASE_ID}
        (ctx/'witness.json').write_text(json.dumps(witness,sort_keys=True));(ctx/'witness.json').chmod(0o644);wsha=digest(ctx/'witness.json')
        # Docker verifies exact official manifest/config/all layer digests.
        dock(work,'pull','--platform','linux/amd64',BASE_REF,timeout=360);base=inspect(work,'image',BASE_REF);verify_image(base,True)
        # COPY only, no RUN, no package manager, no untrusted binary execution.
        # One layer with deterministic exact rootfs mount source file identities.
        nonce=secrets.token_hex(16);labels=owned_label(receipt,nonce);container_name='ge-opencode-'+nonce;tag='ge-opencode-fixture:'+nonce
        (ctx/'Dockerfile').write_text('FROM '+BASE_REF+'\nCOPY --chown=65532:65532 opencode /fixture-bin/opencode\nCOPY --chown=0:0 oci.py probe.py witness.json /ge-probe/\nLABEL '+' '.join(k+'='+v for k,v in labels.items())+'\n')
        image=None;cid=None;proc=None;observed=None
        absence_before=[absent_resource(work,'container',container_name),absent_resource(work,'image',tag)]
        (evidence/'absence-before.json').write_text(json.dumps(absence_before,sort_keys=True))
        try:
            dock(work,'build','--network','none','--pull=false','--no-cache','--tag',tag,str(ctx),timeout=180)
            img=inspect(work,'image',tag);verify_image(img,False);need(img['Config'].get('Labels')==labels,'foreign fixture image ownership labels');image=img['Id'];need(re.fullmatch(r'sha256:[0-9a-f]{64}',image),'invalid fixture image identity')
            args=['create','--name',container_name,'--interactive','--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--ipc','none','--cgroupns','private','--user','65532:65532','--hostname','ge-opencode-fixture','--memory','2g','--memory-swap','2g','--pids-limit','256','--cpus','2','--workdir','/fixture','--entrypoint','/usr/bin/env']
            for p,opt in TMPFS.items():args+=['--tmpfs',p+':'+opt]
            args += [image,'-i','PATH=/usr/bin:/bin','LANG=C.UTF-8','PWD=/fixture','/usr/local/bin/python3','-I','-S','-B','/ge-probe/oci.py','--inside',wsha]
            cid=dock(work,*args).decode().strip();need(re.fullmatch('[0-9a-f]{64}',cid),'invalid container ID')
            before=inspect(work,'container',cid);validate_inspect(before,image,wsha,labels);need(before['State']['Status']=='created','container unexpectedly started')
            with (work/'controller.stderr').open('xb') as err:
                proc=subprocess.Popen(docker_cmd(work,'start','-ai',cid),env=host_env(work),cwd=work,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=err)
                ready=read_message(proc,45);need(ready.get('phase')=='isolated-ready' and ready.get('witnessSha')==wsha,'wrong controller prelaunch proof')
                running=inspect(work,'container',cid);validate_inspect(running,image,wsha,labels);need(running['State']['Running'] is True,'controller not running')
                observed=observed_kernel(work,running['State']['Pid'],host,cid,witness,wsha);need(ready['namespaces']==observed['namespaces'] and ready['proof']['containerId']==cid and ready['proof']['identityStatus']==observed['identityStatus'],'inner/outer namespace mismatch')
                (evidence/'prelaunch.json').write_text(json.dumps({'inner':ready,'outer':observed,'baseManifest':BASE_REF,'baseConfig':BASE_ID,'fixtureImage':image,'witness':witness},sort_keys=True))
                send(proc,'ACTIVATE '+wsha)
                result=read_message(proc,420);need(result.get('phase')=='result' and result['probe']['success'] is True and result['probe']['providerInteropVerified'] is False and result['probe']['productionAuthority'] is False,'incomplete actual OpenCode result')
                # Controller stays alive waiting for EOF/ack, inspect again. Inner
                # proof independently checks every prelaunch/recheck/postrun.
                running2=inspect(work,'container',cid);validate_inspect(running2,image,wsha,labels);need(running2['State']['Running'] is True and running2['State']['Pid']==observed['pid'],'controller identity changed')
                # Final controller keeps only private control pipe; repeat actual host kernel proof.
                after=observed_kernel(work,running2['State']['Pid'],host,cid,witness,wsha);need(after==observed and result['namespaces']==observed['namespaces'],'postrun isolation or process identity changed')
                (evidence/'postrun.json').write_text(json.dumps(after,sort_keys=True))
                send(proc,'FINISH '+wsha);need(proc.wait(20)==0,'controller failure')
                final=inspect(work,'container',cid);need(final['State']['ExitCode']==0 and final['State']['Running'] is False and final['State']['Pid']==0,'container not retired')
                terminal={'containerId':cid,'exitCode':0,'noProductionAuthority':True}
            need(digest(work/'archive.tgz')==probe.ASSET_SHA and digest(ctx/'opencode')==original['sha256'],'outer release executable changed')
            for f in ('release.json','tag.json'):shutil.copyfile(work/f,evidence/f)
        finally:
            cleanup_all(work,container_name,cid,image,labels,observed,proc,evidence)
        (evidence/'terminal.json').write_text(json.dumps({**terminal,'containerRemoved':True,'fixtureImageRemoved':True},sort_keys=True))
        (evidence/'probe-result.json').write_text(json.dumps(result['probe'],sort_keys=True))
def elf_closure(binary):
    # Static readelf only inside proven container. Never use ldd or execute
    # the downloaded ELF until the external kernel activation has arrived.
    tool=P('/usr/bin/readelf').resolve(strict=True);st=tool.stat()
    need(tool.is_relative_to('/usr/bin') and st.st_uid==0 and stat.S_ISREG(st.st_mode) and not st.st_mode&0o022,'untrusted image ELF parser')
    env={'PATH':'/usr/bin:/bin','LANG':'C','LC_ALL':'C'}
    def read(*args):return subprocess.check_output([str(tool),*args],env=env,stdin=subprocess.DEVNULL,stderr=subprocess.PIPE,timeout=15).decode()
    interp=re.findall(r'Requesting program interpreter: ([^\]]+)\]',read('-lW',str(binary)))
    need(interp==[] or interp==['/lib64/ld-linux-x86-64.so.2'],'foreign OpenCode ELF interpreter')
    need(len(interp)<=1,'ambiguous OpenCode interpreter')
    dirs=[P('/usr/lib/x86_64-linux-gnu'),P('/lib/x86_64-linux-gnu'),P('/lib64')]
    def trusted(p):
        q=p.resolve(strict=True);st=q.stat()
        need(q.is_relative_to('/usr/lib') and st.st_uid==0 and stat.S_ISREG(st.st_mode) and not st.st_mode&0o022,'foreign OCI dependency path')
        return q
    pending=[P(binary),*[trusted(P(x)) for x in interp]];seen={}
    while pending:
        p=pending.pop();k=str(p)
        if k in seen:continue
        need(len(seen)<64,'oversized ELF dependency closure')
        text=read('-dW',k)
        # No executable-relative or mutable library search path.
        need('(RPATH)' not in text and '(RUNPATH)' not in text,'unexpected ELF custom loader path')
        deps=re.findall(r'\(NEEDED\).*?\[([^\]]+)\]',text)
        for dep in deps:
            need(re.fullmatch(r'[A-Za-z0-9_.+-]+',dep) and '/' not in dep,'invalid dependency name')
            choices={trusted(d/dep) for d in dirs if (d/dep).is_file()}
            need(len(choices)==1,'missing or ambiguous pinned OCI dependency: '+dep);pending.append(choices.pop())
        seen[k]={'sha256':digest(p),'size':p.stat().st_size,'needed':deps}
    return {'interpreter':interp,'files':seen,'parserSha256':digest(tool)}

def inside(wsha):
    # Exact image-embedded immutable files. No host mounts or credentials.
    sys.path.insert(0,str(HERE));import probe
    origin=HERE/'witness.json';need(HERE==P('/ge-probe') and digest(origin)==wsha,'wrong OCI witness')
    w=read_json(origin.read_bytes());need(digest(HERE/'oci.py')==w['controllerSha256'] and digest(HERE/'probe.py')==w['probeSha256'],'fixture controller drift')
    actual=probe.identity(probe.BINARY);need(all(actual[k]==v for k,v in w['executable'].items()),'exact release executable changed')
    outer={'namespaces':w['hostNamespaces'],'executable':actual}
    witness=P('/tmp/probe-witness.json');witness.write_text(json.dumps(outer,sort_keys=True));witness.chmod(0o400);probe.WITNESS=witness
    inner_sha=digest(witness);host=w['hostNamespaces'];initial=namespaces()
    def guard(expected,owned=None):
        need(expected==inner_sha and digest(witness)==inner_sha and digest(origin)==wsha and digest(HERE/'oci.py')==w['controllerSha256'] and digest(HERE/'probe.py')==w['probeSha256'],'immutable controller or witness changed')
        need(probe.identity(probe.BINARY)==actual and os.getpid()==1 and os.getuid()==UID and os.getgid()==UID and namespaces()==initial,'wrong actual OCI identity')
        validate_namespaces(initial,host);identity_status=validate_status(status(P('/proc/self/status').read_text()),True)
        need({int(x.name) for x in P('/proc').iterdir() if x.name.isdigit()}=={1},'foreign PID visible')
        rows=mount_rows(P('/proc/self/mountinfo').read_text());cid=mount_cid(rows);validate_mounts(rows,cid)
        need(set(os.environ)=={'PATH','LANG','PWD'} and os.environ['PATH']=='/usr/bin:/bin' and os.environ['LANG']=='C.UTF-8' and os.environ['PWD']=='/fixture' and os.getcwd()=='/fixture','foreign environment/cwd')
        need(not os.path.lexists('/home/runner') and not os.path.lexists('/run/docker.sock') and not os.path.lexists('/var/run/docker.sock') and not os.access('/root',os.R_OK) and not os.listdir('/home'),'host credential path exposed')
        fds={}
        for f in P('/proc/self/fd').iterdir():
            try:fds[f.name]=os.readlink(f)
            except FileNotFoundError:pass
        need(set(fds)=={'0','1','2'}|set(owned or {}) and all(re.fullmatch(r'pipe:\[\d+\]',fds[k]) for k in ('0','1','2')) and all(fds[k]==v for k,v in (owned or {}).items()),'foreign inherited descriptor')
        net=probe.network_guard(host['net'])
        return {'namespaces':initial,'outerNamespaces':host,'containerId':cid,'mounts':rows,'network':net,'uid':UID,'identityStatus':identity_status,'exe':actual}
    probe.mount_guard=guard
    proof=guard(inner_sha);closure=elf_closure(probe.BINARY);need(guard(inner_sha)==proof and not list(probe.ROOT.iterdir()),'fixture not empty or isolation changed')
    emit({'phase':'isolated-ready','witnessSha':wsha,'namespaces':initial,'proof':proof,'elfClosure':closure})
    need(sys.stdin.readline(256).strip()=='ACTIVATE '+wsha,'missing external kernel activation')
    probe.run(inner_sha)
    result=read_json((probe.ROOT/'probe-result.json').read_bytes());need(result['success'] is True and guard(inner_sha)==proof,'postrun isolation changed')
    emit({'phase':'result','probe':result,'namespaces':initial})
    need(sys.stdin.readline(256).strip()=='FINISH '+wsha,'missing external cleanup acknowledgment')
if __name__=='__main__':
    if len(sys.argv)==3 and sys.argv[1]=='--inside':inside(sys.argv[2])
    else:need(sys.argv[1:]==['--hosted'],'exact OCI route only');run_hosted()
