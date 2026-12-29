"""Inert Linux ELF layout qualification only. Never build or execute a Worker/app.
Actual unchanged Rust parser accepts the held fixture bytes, not machine code.
"""
import hashlib,json,os,pathlib,re,shutil,stat,struct,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'plugin-host/ci'))
import preview_worker_linux_static as parser
PARENT='00ebce926908002709c1f24b6b38d7e4924ac0d3'
PARENT_TREE='11d5d6f972422519b225cee4a256d69048c9d0f8'
REF='refs/heads/test/plugin-preview-v5-linker-layout-qualification'
WORKFLOW='.github/workflows/e2e-regression.yml'
FILES={WORKFLOW,'scripts/e2e-preview-linker-layout-qualification.py','scripts/e2e-preview-linker-layout-qualification.test.py'}
SENTINEL='  . = DATA_SEGMENT_ALIGN (CONSTANT (MAXPAGESIZE), CONSTANT (COMMONPAGESIZE));'
PAD='  . = ALIGN (CONSTANT (MAXPAGESIZE));'
PAGES=(4096,16384,65536)
LINK_FLAGS=('-Wl,-z,separate-code','-Wl,-z,relro','-Wl,-z,now','-Wl,-z,noexecstack','-Wl,-z,max-page-size=65536','-Wl,-z,common-page-size=65536')
VARIANTS=((0x8aed6,0x28221c,0x34d0),(0xa123,0x14221c,0x1ec0),(0x4f0e1,0x2a311,0x45b0))
def need(v,msg):
 if not v:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def run(args,env=None):
 p=subprocess.run([str(a) for a in args],cwd=ROOT,env=env,capture_output=True,check=True,timeout=120)
 return p.stdout

def script_from_verbose(raw):
 text=raw.decode('utf-8',errors='strict');rows=text.splitlines()
 bounds=[i for i,line in enumerate(rows) if re.fullmatch(r'={10,}',line)]
 need(len(bounds)==2 and bounds[1]>bounds[0]+20,'wrong GNU linker script delimiter roster')
 script='\n'.join(rows[bounds[0]+1:bounds[1]])+'\n'
 need(script.count(SENTINEL)==1 and 'DATA_SEGMENT_RELRO_END' in script and 'SECTIONS' in script and len(script)<65536,'unexpected linker script')
 return script

def pad_script(script):
 need(script.count(SENTINEL)==1 and '\n'+PAD+'\n' not in script,'wrong exact GNU data alignment insertion')
 changed=script.replace(SENTINEL,SENTINEL+'\n'+PAD)
 need(changed.replace(SENTINEL+'\n'+PAD,SENTINEL)==script,'nonminimal linker alignment change')
 return changed

def fixture(arch,variant):
 need(arch in ('x86_64','aarch64') and variant in VARIANTS,'foreign inert fixture')
 text,ro,relro=variant
 first='.byte 0x90' if arch=='x86_64' else '.word 0xd503201f'
 # Only structural bytes, deliberately never run. No syscall or entry behavior.
 return f'.global _start\n.section .text\n_start: {first}\n.space {text}\n.section .rodata\n.space {ro}\n.section .data.rel.ro,"aw"\n.space {relro}\n.section .data,"aw"\n.space 0xc00\n.section .bss,"aw",@nobits\n.space 0x2000\n.section .note.GNU-stack,"",@progbits\n'

def read_structure(raw,arch):
 need(len(raw)>=64 and raw[:7]==b'\x7fELF\x02\x01\x01','wrong inert ELF64')
 et,em,ev,entry,phoff,shoff,eflags,ehsize,phsize,phnum,shsize,shnum,stridx=struct.unpack_from('<HHIQQQIHHHHHH',raw,16)
 need(et==2 and em=={'x86_64':62,'aarch64':183}[arch] and ev==1 and eflags==0 and ehsize==64 and phsize==56 and 0<phnum<=128 and phoff+phnum*56<=len(raw) and shsize==64 and 0<shnum<=128 and stridx<shnum and shoff+shnum*64<=len(raw),'wrong inert ELF metadata')
 seg=[]
 for i in range(phnum):
  t,f,o,v,pa,fs,ms,a=struct.unpack_from('<IIQQQQQQ',raw,phoff+i*56)
  need(o+fs<=len(raw) and f&~7==0 and not (f&3==3),'unsafe segment flags/bounds')
  seg.append(dict(kind=t,flags=f,fileOffset=o,vaddr=v,fileBytes=fs,memBytes=ms,alignment=a))
 sections=[struct.unpack_from('<IIQQQQIIQQ',raw,shoff+i*64) for i in range(shnum)];strsec=sections[stridx];strtab=raw[strsec[4]:strsec[4]+strsec[5]]
 relro=[]
 for row in sections:
  n=row[0];end=strtab.find(b'\0',n);need(end>=n,'bad section name')
  if strtab[n:end]==b'.data.rel.ro':relro.append((row[3],row[5]))
 stack=[x for x in seg if x['kind']==0x6474e551];rr=[x for x in seg if x['kind']==0x6474e552]
 need(len(stack)==len(rr)==len(relro)==1 and stack[0]['flags']==6 and stack[0]['fileBytes']==stack[0]['memBytes']==0 and rr[0]['flags']==4 and rr[0]['vaddr']<=relro[0][0] and relro[0][0]+relro[0][1]<=rr[0]['vaddr']+rr[0]['memBytes'] and not any(x['kind'] in (2,3) for x in seg),'missing RELRO/NX/static fixture proof')
 # Entry belongs to a readable, executable non-writable file-backed LOAD.
 need(any(x['kind']==1 and x['flags']==5 and x['vaddr']<=entry<x['vaddr']+x['fileBytes'] for x in seg),'wrong inert entry layout')
 return {'segments':seg,'relroSectionBytes':relro[0][1],'relroVaddr':rr[0]['vaddr'],'relroEnd':rr[0]['vaddr']+rr[0]['memBytes'],'nxStack':True,'wxSeparated':True,'staticNoInterpreter':True}

def overlap(report,page):
 problems=[];vrows=[];frows=[]
 for i,x in enumerate(report['segments']):
  if x['kind']!=1:continue
  o,v,fs,ms,a=x['fileOffset'],x['vaddr'],x['fileBytes'],x['memBytes'],x['alignment']
  if a<page or v%page!=o%page:problems.append(['alignment',i])
  vlo,vhi=v&~(page-1),(v+ms+page-1)&~(page-1)
  flo,fhi=o&~(page-1),(o+fs+page-1)&~(page-1)
  for k,lo,hi in vrows:
   if vlo<hi and lo<vhi:problems.append(['virtual-page-alias',k,i])
  for k,lo,hi in frows:
   if fs and flo<hi and lo<fhi:problems.append(['file-page-alias',k,i])
  vrows.append((i,vlo,vhi))
  if fs:frows.append((i,flo,fhi))
 return problems

def verify_scope(e):
 need(e.get('GITHUB_ACTIONS')=='true' and e.get('RUNNER_ENVIRONMENT')=='github-hosted' and e.get('GITHUB_REPOSITORY')=='flowforever/GitEverything' and e.get('GITHUB_REPOSITORY_ID')=='1460836179' and e.get('GITHUB_EVENT_NAME')=='workflow_dispatch' and e.get('GITHUB_REF')==REF and e.get('GITHUB_WORKFLOW_REF')=='flowforever/GitEverything/'+WORKFLOW+'@'+REF and e.get('GITHUB_RUN_ATTEMPT')=='1','wrong inert qualification workflow')
 head=run(['git','rev-parse','HEAD']).decode().strip();tree=run(['git','rev-parse','HEAD^{tree}']).decode().strip()
 need(head==e.get('GITHUB_SHA')==e.get('GITHUB_WORKFLOW_SHA') and run(['git','show','-s','--format=%P','HEAD']).decode().strip()==PARENT and run(['git','rev-parse',PARENT+'^{tree}']).decode().strip()==PARENT_TREE and set(run(['git','diff','--name-only','--no-renames',PARENT,head]).decode().splitlines())==FILES and not run(['git','status','--porcelain','--untracked-files=all']).strip(),'wrong exact qualification source/parent')
 event=json.loads(pathlib.Path(e['GITHUB_EVENT_PATH']).read_bytes());need(event.get('repository',{}).get('id')==1460836179 and event.get('repository',{}).get('owner',{}).get('id')==1191872 and event.get('inputs')=={'profile':'refactor-baseline'},'wrong exact qualification request')
 need(parser.sha(ROOT/parser.PARSER)==parser.PARSER_SHA,'unchanged app static parser differs')
 return head,tree

def main():
 e=dict(os.environ);head,tree=verify_scope(e);arch=e.get('GE_LAYOUT_ARCH');host={'x86_64':'X64','aarch64':'ARM64'}.get(arch);need(sys.platform=='linux' and os.uname().machine==arch and e.get('RUNNER_OS')=='Linux' and e.get('RUNNER_ARCH')==host,'wrong actual Linux native host');parser.check_env(e)
 rust=run(['rustc','+1.98.0','-Vv'],e).decode();need('release: 1.98.0' in rust.splitlines() and f'host: {arch}-unknown-linux-gnu' in rust.splitlines(),'wrong exact Rust inspector compiler')
 cc=pathlib.Path('/usr/bin/musl-gcc');ld=pathlib.Path('/usr/bin/ld');assembler=pathlib.Path('/usr/bin/as');need(all(x.resolve(strict=True).is_file() and x.resolve(strict=True).is_relative_to('/usr/bin') for x in (cc,ld,assembler)),'wrong actual native compiler paths')
 ld_name=run([cc,'-print-prog-name=ld'],e).decode().strip();need((pathlib.Path('/usr/bin')/ld_name).resolve(strict=True)==ld.resolve(strict=True),'musl compiler linker differs')
 packages=run(['/usr/bin/dpkg-query','-W','-f=${Package}=${Version} ${Architecture}\\n','musl','musl-dev','musl-tools','gcc','binutils'],e).decode();need('musl-tools=1.2.4-2 ' in packages and len(packages.splitlines())==5,'different observed musl tooling')
 temp=pathlib.Path(e['RUNNER_TEMP']).resolve(strict=True)/'v5-inert-linker-layout';temp.mkdir(mode=0o700);shim=parser.compile_inspector(ROOT,temp,e)
 records=[];seen_exact_failure=False;script_sha=None;padded_sha=None
 for num,var in enumerate(VARIANTS):
  source=temp/f'fixture-{num}.s';source.write_text(fixture(arch,var));obj=temp/f'fixture-{num}.o';run([assembler,'-o',obj,source],e)
  default=temp/f'default-{num}.elf';padded=temp/f'padded-{num}.elf'
  args=[cc,'-static','-nostdlib','-nostartfiles','-no-pie',*LINK_FLAGS]
  verbose=run([*args,'-Wl,--verbose','-o',default,obj],e);raw_script=script_from_verbose(verbose);fixed=pad_script(raw_script)
  if script_sha is None:
   script_sha=sha(raw_script.encode());padded_sha=sha(fixed.encode());(temp/'default.ld').write_text(raw_script);(temp/'padded.ld').write_text(fixed)
  else:need(sha(raw_script.encode())==script_sha and sha(fixed.encode())==padded_sha,'GNU default script differs across fixtures')
  run([*args,'-Wl,-T,'+str(temp/'padded.ld'),'-o',padded,obj],e)
  row={"variant":list(var)}
  for label,path in [('default',default),('padded',padded)]:
   raw=path.read_bytes();need(len(raw)<=8*1024*1024,'unexpected inert fixture size');layout=read_structure(raw,arch)
   cases=[]
   for page in PAGES:
    problems=overlap(layout,page);accepted=False
    try:proof=parser.held(path,shim,arch,page,ROOT,e);accepted=True;need(proof['sha256']==sha(raw) and proof['bytes']==len(raw),'exact held parser fixture differs')
    except subprocess.CalledProcessError as err:need(err.returncode==101,'unexpected inspector failure')
    need(accepted==(not problems),'exact unchanged parser and independent structural model disagree')
    if label=='padded':need(accepted,'padded fixture still rejected by unchanged parser')
    elif problems:
     need(any(x[0]=='file-page-alias' for x in problems),'default failure not file-page alias')
    cases.append({'page':page,'acceptedByUnchangedRustParser':accepted,'problems':problems})
   if label=='default' and [x['acceptedByUnchangedRustParser'] for x in cases]==[True,True,False]:seen_exact_failure=True
   if label=='padded':need(layout['relroVaddr']%65536==layout['relroEnd']%65536==0,'padding lost full-page RELRO')
   row[label]={'sha256':sha(raw),'bytes':len(raw),'layout':layout,'pages':cases}
  records.append(row)
 need(seen_exact_failure,'default fixture did not reproduce actual 4K/16K accept and 64K file alias')
 result={'sourceSha':head,'sourceTree':tree,'parent':PARENT,'parentTree':PARENT_TREE,'arch':arch,'rustc':rust,'parserSha256':parser.PARSER_SHA,'shimSha256':parser.sha(ROOT/parser.SHIM),'inspectorSha256':parser.sha(shim),'compilerSha256':parser.sha(cc.resolve()),'linkerSha256':parser.sha(ld.resolve()),'assemblerSha256':parser.sha(assembler.resolve()),'ldVersion':run([ld,'--version'],e).decode().splitlines()[0],'compilerPackages':packages.splitlines(),'defaultScriptSha256':script_sha,'paddedScriptSha256':padded_sha,'linkFlags':list(LINK_FLAGS),'fixtures':records,'qualificationOnly':True,'workerBuild':False,'appBuild':False,'packageBuild':False,'targetExecuted':False,'productionAuthority':False}
 (temp/'inert-layout-proof.json').write_text(json.dumps(result,sort_keys=True,indent=2)+'\n');print(json.dumps({k:result[k] for k in ('arch','defaultScriptSha256','paddedScriptSha256','qualificationOnly','workerBuild','appBuild','targetExecuted')}))
if __name__=='__main__':main()
