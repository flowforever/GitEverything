"""Exact qualified GNU linker layout; no target execution and no parser weakening."""
import hashlib,json,pathlib,re,struct,subprocess
from pathlib import Path
import preview_worker_linux_static as parser
QUALIFIED = {'aarch64': {'compilerPackages': ['binutils=2.42-4ubuntu2.11 arm64', 'gcc=4:13.2.0-7ubuntu1 arm64', 'musl=1.2.4-2 arm64', 'musl-dev=1.2.4-2 arm64', 'musl-tools=1.2.4-2 arm64'], 'compilerSha256': '6d8c13d92446da1387c65b5a8dac598dbb15dc4b10bf6892b9b9ac0e55856356', 'linkerSha256': 'aac012933892966dfa15721410d78f79a8f90a67df939b1a0dd9fbe4c9f7c142', 'assemblerSha256': '0a4b64d35e4e7a5498ce20c98b2eb8d9ff03e0734e2b822d19698e3e64f7a2df', 'ldVersion': 'GNU ld (GNU Binutils for Ubuntu) 2.42', 'defaultScriptSha256': '3f63010affab882d2b49d4ad4ed2374205726397e7a5fb458e58c88d4662c2b2', 'paddedScriptSha256': 'ed142ae1b4f26ee143f86619e7fe44af7a1c70a4c09c7f0c5ee819b82c211ffc', 'rustc': 'rustc 1.98.0 (88d9e12ae 2026-08-18)\nbinary: rustc\ncommit-hash: 88d9e12ae178fab0fb5cc050a94da85685d449ea\ncommit-date: 2026-08-18\nhost: aarch64-unknown-linux-gnu\nrelease: 1.98.0\nLLVM version: 22.1.8\n'}, 'x86_64': {'compilerPackages': ['binutils=2.42-4ubuntu2.11 amd64', 'gcc=4:13.2.0-7ubuntu1 amd64', 'musl=1.2.4-2 amd64', 'musl-dev=1.2.4-2 amd64', 'musl-tools=1.2.4-2 amd64'], 'compilerSha256': '044964d21307de947dcb03203c96e52d00aa2a94f57bb1141daabf07a724477f', 'linkerSha256': '53573e462af34c7f18048f8f497cc1c8ce586ce398148f40e222d33b58459abb', 'assemblerSha256': 'bdf8b7e09a08c8923151a2faacb93c489f712bad4d523978b357342f2bfb193c', 'ldVersion': 'GNU ld (GNU Binutils for Ubuntu) 2.42', 'defaultScriptSha256': 'c635922f51e85755112496c7b4e4d9db26048323463d968158fe419505f0d8ee', 'paddedScriptSha256': '3decad445bc5b0dfe84db7fa10b69e0eb7ec47ba77db9ab2850f71ab86889633', 'rustc': 'rustc 1.98.0 (88d9e12ae 2026-08-18)\nbinary: rustc\ncommit-hash: 88d9e12ae178fab0fb5cc050a94da85685d449ea\ncommit-date: 2026-08-18\nhost: x86_64-unknown-linux-gnu\nrelease: 1.98.0\nLLVM version: 22.1.8\n'}}
SENTINEL='  . = DATA_SEGMENT_ALIGN (CONSTANT (MAXPAGESIZE), CONSTANT (COMMONPAGESIZE));'
PAD='  . = ALIGN (CONSTANT (MAXPAGESIZE));'
PAGES=(4096,16384,65536)
LINK_FLAGS=('-Wl,-z,separate-code','-Wl,-z,relro','-Wl,-z,now','-Wl,-z,noexecstack','-Wl,-z,max-page-size=65536','-Wl,-z,common-page-size=65536')
VARIANTS=((0x8aed6,0x28221c,0x34d0),(0xa123,0x14221c,0x1ec0),(0x4f0e1,0x2a311,0x45b0))
def need(v,msg):
 if not v:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def run(args,env=None):
 p=subprocess.run([str(a) for a in args],env=env,capture_output=True,check=True,timeout=120)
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


def preflight(root,output,arch,env,shim,rust,packages):
    p=QUALIFIED[arch]
    need(rust.strip()==p["rustc"].strip() and packages.splitlines()==p["compilerPackages"],"native linker tooling no longer exactly qualified")
    cc=Path("/usr/bin/musl-gcc");ld=Path("/usr/bin/ld");assembler=Path("/usr/bin/as")
    need(all(x.resolve(strict=True).is_file() and x.resolve(strict=True).is_relative_to("/usr/bin") for x in (cc,ld,assembler)),"wrong exact native tools")
    need(parser.sha(cc.resolve())==p["compilerSha256"] and parser.sha(ld.resolve())==p["linkerSha256"] and parser.sha(assembler.resolve())==p["assemblerSha256"] and run([ld,"--version"],env).decode().splitlines()[0]==p["ldVersion"],"native linker tool bytes changed")
    name=run([cc,"-print-prog-name=ld"],env).decode().strip()
    need((Path("/usr/bin")/name).resolve(strict=True)==ld.resolve(strict=True),"musl compiler linker differs")
    source=output/"layout-fixture.s";source.write_text(fixture(arch,VARIANTS[0]));obj=output/"layout-fixture.o";run([assembler,"-o",obj,source],env)
    default=output/"layout-default.elf";padded=output/"layout-padded.elf"
    args=[cc,"-static","-nostdlib","-nostartfiles","-no-pie",*LINK_FLAGS]
    script=script_from_verbose(run([*args,"-Wl,--verbose","-o",default,obj],env));fixed=pad_script(script)
    need(sha(script.encode())==p["defaultScriptSha256"] and sha(fixed.encode())==p["paddedScriptSha256"],"actual GNU script differs from qualified bytes")
    path=output/"worker-layout.ld";path.write_text(fixed)
    run([*args,"-Wl,-T,"+str(path),"-o",padded,obj],env)
    raw=padded.read_bytes();structure=read_structure(raw,arch)
    need(structure["relroVaddr"]%65536==structure["relroEnd"]%65536==0,"qualified RELRO lost")
    for page in PAGES:
        need(not overlap(structure,page),"qualified inert fixture page alias")
        receipt=parser.held(padded,shim,arch,page,root,env)
        need(receipt["sha256"]==sha(raw) and receipt["bytes"]==len(raw),"inert held proof differs")
    return path,{"defaultScriptSha256":p["defaultScriptSha256"],"paddedScriptSha256":p["paddedScriptSha256"],"fixtureSha256":sha(raw),"qualifiedNativeToolchain":True,"inertPreflightOnly":True}
