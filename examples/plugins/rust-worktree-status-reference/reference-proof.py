"""Independent synthetic Worktree status parity and artifact-format validation.
No process launch; hosted producer/consumer must independently attest actual
CI source, artifact upload/run identity and SHA before supplying raw bytes.
"""
import hashlib,json,re,struct
from pathlib import Path
REQUEST_SIZE=81
RESPONSE_SIZE=82
MAX_FRAME=109+65536
TARGETS={'x86_64-unknown-linux-gnu':('elf',62),'aarch64-unknown-linux-gnu':('elf',183),'x86_64-pc-windows-msvc':('pe',0x8664),'aarch64-pc-windows-msvc':('pe',0xaa64),'x86_64-apple-darwin':('macho',0x01000007),'aarch64-apple-darwin':('macho',0x0100000c)}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def native_format(raw,target):
    need(target in TARGETS,'unsupported exact native target')
    kind,machine=TARGETS[target]
    if kind=='elf':
        need(len(raw)>=64 and raw[:6]==b'\x7fELF\x02\x01' and struct.unpack_from('<H',raw,18)[0]==machine,'wrong exact ELF64 target')
    elif kind=='pe':
        need(len(raw)>=64 and raw[:2]==b'MZ','wrong PE header');off=struct.unpack_from('<I',raw,60)[0]
        need(64<=off<=len(raw)-26 and raw[off:off+4]==b'PE\0\0' and struct.unpack_from('<H',raw,off+4)[0]==machine and struct.unpack_from('<H',raw,off+24)[0]==0x20b,'wrong exact PE32+ target')
    else:
        need(len(raw)>=32 and raw[:4]==b'\xcf\xfa\xed\xfe' and struct.unpack_from('<I',raw,4)[0]==machine,'wrong exact thin Mach-O64 target')
    return kind
def exact_status_fixture():
    # Independent encoding, not dependent on Rust code or its own claims.
    snapshot=b'\x17'*16+b'\x14'+b'\x42'*20+b'\0'*12+struct.pack('>QIIII',1,2,1,3,0)
    q=b'GEWTST1Q'+snapshot;r=b'GEWTST1R'+snapshot+b'\x01'
    assert len(q)==REQUEST_SIZE and len(r)==RESPONSE_SIZE
    return q,r
def verify_fixture_export(raw):
    lines=raw.decode('ascii').splitlines();need(len(lines)==2,'wrong exact fixture exporter rows')
    q,r=exact_status_fixture();need(lines==['request '+q.hex(),'result '+r.hex()],'different Rust typed bytes')
    return q,r
def worker_request(component,request):
    need(component.startswith(b'\0asm\x0d\0\x01\0') and len(component)<=1024*1024 and request==exact_status_fixture()[0],'wrong fixed Component/input')
    return b'GEWASM1Q'+b'\x31'*16+b'\x32'*16+hashlib.sha256(component).digest()+hashlib.sha256(request).digest()+struct.pack('>II',len(component),len(request))+component+request
def verify_parity(component,export,worker_raw,sidecar_raw):
    q,r=verify_fixture_export(export);frame=worker_request(component,q)
    need(109<=len(worker_raw)<=MAX_FRAME and worker_raw[:8]==b'GEWASM1R' and worker_raw[8:104]==frame[8:104] and worker_raw[104]==0,'wrong exact actual worker identity/status')
    need(struct.unpack_from('>I',worker_raw,105)[0]==len(worker_raw)-109==RESPONSE_SIZE and worker_raw[109:]==sidecar_raw==r,'Worktree status parity failed')
    return {'componentSha256':sha(component),'requestSha256':sha(q),'typedResultSha256':sha(r),'workerResponseSha256':sha(worker_raw),'sidecarResponseSha256':sha(sidecar_raw),'sharedTypedStatus':'dirty','syntheticOnly':True,'productionAuthority':False}
def artifact_pins(source,tree,guest,sidecar,target,lock):
    need(re.fullmatch(r'[a-f0-9]{40}',source) and re.fullmatch(r'[a-f0-9]{40}',tree) and re.fullmatch(r'[a-f0-9]{64}',lock),'missing exact source/tree/lock pins')
    need(0<len(sidecar)<=128*1024*1024,'sidecar size bound')
    kind=native_format(sidecar,target)
    need(8<=len(guest)<=1024*1024 and guest.startswith(b'\0asm\x0d\0\x01\0'),'wrong shared Component header')
    return {'schemaVersion':1,'sourceSha':source,'sourceTree':tree,'exampleLockSha256':lock,'sharedComponent':{'sha256':sha(guest),'bytes':len(guest)},'sidecar':{'target':target,'format':kind,'sha256':sha(sidecar),'bytes':len(sidecar)},'artifactIdentityNotAuthority':True}
