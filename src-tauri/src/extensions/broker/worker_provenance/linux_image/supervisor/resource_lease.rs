//! Read-only prelaunch qualification of an exact, already provisioned cgroup v2.
//!
//! Linux kernel cgroup-v2 interfaces: https://docs.kernel.org/admin-guide/cgroup-v2.html
//! openat2 confined resolution: https://man7.org/linux/man-pages/man2/openat2.2.html
//! There is no production delegation issuer, no cgroup creation, writes, task
//! migration or launch API here. A held observation is not delegation proof.
//! Future trusted provisioning must exclusively own the resource controls,
//! prohibit guest/foreign writes and escapes, bind atomic child placement and
//! supervisor lifetime, and recheck effective enforcement before guest input.
//! memory.max is the kernel-accounted memory ceiling, not an exact RSS or all
//! host-memory bound; pids.max counts tasks (including threads), and cpu.max
//! is fair-scheduler bandwidth, not an aggregate cumulative CPU timer.
//! A future launcher must also bind scheduler policy and the independent
//! monotonic supervisor deadline. Never treat this observation as an issuer.

use super::*;
use std::{
    ffi::CString,
    fs::File,
    io::{Read,Seek,SeekFrom},
    os::fd::{AsRawFd,FromRawFd},
};

// Exact fixed *qualification fixture* policy; production sizing is not
// established by these numbers. No unbounded, user-provided or max fallback.
const MEMORY_BYTES:u64=512*1024*1024;
const TASKS:u64=64;
const CPU_QUOTA_US:u64=100_000;
const CPU_PERIOD_US:u64=100_000;
const READ_BOUND:usize=512;
const CGROUP2_SUPER_MAGIC:u64=0x6367_7270;
const RESOLVE_NO_XDEV:u64=0x01;
const RESOLVE_NO_MAGICLINKS:u64=0x02;
const RESOLVE_NO_SYMLINKS:u64=0x04;
const RESOLVE_BENEATH:u64=0x08;

#[repr(C)]
struct OpenHow{flags:u64,mode:u64,resolve:u64}

/// An externally authenticated installed provisioner must own the exact
/// already-delegated root anchor and its control-plane policy. No issuer
/// exists, and an arbitrary directory/FD/UUID cannot construct this value.
enum MissingDelegatedResourceAuthority{}
enum ResourceAuthority{
    Production(MissingDelegatedResourceAuthority),
    #[cfg(test)] FixedSyntheticFiles,
}
#[derive(Clone,Copy,PartialEq,Eq)]
enum FsKind{KernelCgroup2,#[cfg(test)] SyntheticRegularFiles}
impl ResourceAuthority{
    fn filesystem(self)->FsKind{
        match self{
            Self::Production(sealed)=>match sealed{},
            #[cfg(test)] Self::FixedSyntheticFiles=>FsKind::SyntheticRegularFiles,
        }
    }
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
struct Identity{device:u64,inode:u64,uid:u32,gid:u32,mode:u32,links:u64}
fn inspect(fd:&File,kind:FsKind,directory:bool,uid:u32)->Result<Identity>{
    let raw=fd.as_raw_fd();
    let fd_flags=unsafe{libc::fcntl(raw,libc::F_GETFD)};
    let status=unsafe{libc::fcntl(raw,libc::F_GETFL)};
    if fd_flags<0||fd_flags&libc::FD_CLOEXEC==0||status<0||status&libc::O_ACCMODE!=libc::O_RDONLY{return Err(Error::IdentityUnavailable);}
    let mut st:libc::stat=unsafe{std::mem::zeroed()};
    let mut fs:libc::statfs=unsafe{std::mem::zeroed()};
    if unsafe{libc::fstat(raw,&mut st)}!=0||unsafe{libc::fstatfs(raw,&mut fs)}!=0{return Err(kernel_error());}
    let magic=fs.f_type as u64;
    match kind{
        FsKind::KernelCgroup2=>if magic!=CGROUP2_SUPER_MAGIC{return Err(Error::IdentityUnavailable);},
        #[cfg(test)] FsKind::SyntheticRegularFiles=>if magic==CGROUP2_SUPER_MAGIC{return Err(Error::IdentityUnavailable);},
    }
    let mode=st.st_mode as u32;
    let expected=if directory{libc::S_IFDIR}else{libc::S_IFREG};
    if st.st_uid!=uid||st.st_ino==0||st.st_nlink==0||mode&libc::S_IFMT!=expected||
        (!directory&&st.st_nlink!=1)||mode&0o022!=0{return Err(Error::IdentityUnavailable);}
    Ok(Identity{device:st.st_dev as u64,inode:st.st_ino as u64,uid:st.st_uid,gid:st.st_gid,mode,links:st.st_nlink as u64})
}
fn name_ok(name:&str)->bool{
    !name.is_empty()&&name.len()<=96&&name!="."&&name!=".."&&
        name.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-'||b==b'_'||b==b'.')
}
fn open_relative(parent:&File,name:&str,directory:bool)->Result<File>{
    if !name_ok(name){return Err(Error::IdentityUnavailable);}
    let name=CString::new(name).map_err(|_|Error::IdentityUnavailable)?;
    let flags=libc::O_RDONLY|libc::O_CLOEXEC|libc::O_NOFOLLOW|libc::O_NONBLOCK|
        if directory{libc::O_DIRECTORY}else{0};
    let how=OpenHow{flags:flags as u64,mode:0,resolve:RESOLVE_BENEATH|RESOLVE_NO_MAGICLINKS|RESOLVE_NO_SYMLINKS|RESOLVE_NO_XDEV};
    let fd=unsafe{libc::syscall(libc::SYS_openat2,parent.as_raw_fd(),name.as_ptr(),&how,std::mem::size_of::<OpenHow>())};
    if fd<0{return Err(kernel_error());} // no openat fallback on unsupported kernels
    Ok(unsafe{File::from_raw_fd(fd as libc::c_int)})
}
struct Held{file:File,id:Identity}
impl Held{
    fn open(parent:&File,name:&str,kind:FsKind,directory:bool,uid:u32)->Result<Self>{
        let file=open_relative(parent,name,directory)?;
        let id=inspect(&file,kind,directory,uid)?;
        Ok(Self{file,id})
    }
    fn check(&self,parent:&File,name:&str,kind:FsKind,directory:bool,uid:u32)->Result<()>{
        if inspect(&self.file,kind,directory,uid)?!=self.id{return Err(Error::OwnershipLost);}
        let reopened=Self::open(parent,name,kind,directory,uid)?;
        if reopened.id!=self.id{return Err(Error::OwnershipLost);}
        Ok(())
    }
    fn read(&mut self)->Result<Vec<u8>>{
        self.file.seek(SeekFrom::Start(0)).map_err(|_|Error::IdentityUnavailable)?;
        let mut bytes=Vec::new();
        (&mut self.file).take((READ_BOUND+1) as u64).read_to_end(&mut bytes).map_err(|_|Error::IdentityUnavailable)?;
        if bytes.len()>READ_BOUND{return Err(Error::InvalidBound);}
        Ok(bytes)
    }
}

// Strict canonical kernel scalar/tuple syntax. Reject max, signs, leading
// zeros, overflow, CRLF, trailing spaces, duplicate or additional records.
fn decimal(raw:&[u8])->Result<u64>{
    if raw.is_empty()||raw.len()>20||(!raw.iter().all(u8::is_ascii_digit))||
        (raw.len()>1&&raw[0]==b'0'){return Err(Error::InvalidBound);}
    raw.iter().try_fold(0u64,|n,b|n.checked_mul(10).and_then(|x|x.checked_add(u64::from(*b-b'0'))).ok_or(Error::InvalidBound))
}
fn scalar(raw:&[u8])->Result<u64>{
    decimal(raw.strip_suffix(b"\n").ok_or(Error::InvalidBound)?)
}
fn cpu(raw:&[u8])->Result<(u64,u64)>{
    let line=raw.strip_suffix(b"\n").ok_or(Error::InvalidBound)?;
    let mut fields=line.split(|b|*b==b' ');
    let quota=decimal(fields.next().ok_or(Error::InvalidBound)?)?;
    let period=decimal(fields.next().ok_or(Error::InvalidBound)?)?;
    if fields.next().is_some()||quota==0||period==0{return Err(Error::InvalidBound);}
    Ok((quota,period))
}
#[derive(Clone,Copy)]
enum Rule{Scalar(u64),Cpu,Exact(&'static [u8])}
impl Rule{
    fn validate(self,raw:&[u8])->Result<()>{
        let valid=match self{
            Self::Scalar(n)=>scalar(raw)?==n,
            Self::Cpu=>cpu(raw)?==(CPU_QUOTA_US,CPU_PERIOD_US),
            Self::Exact(bytes)=>raw==bytes,
        };
        if valid{Ok(())}else{Err(Error::InvalidBound)}
    }
}
const ROOT_CONTROLS:&[(&str,Rule)]=&[
    ("cgroup.type",Rule::Exact(b"domain\n")),
    ("cgroup.subtree_control",Rule::Exact(b"cpu memory pids\n")),
];
const LEAF_CONTROLS:&[(&str,Rule)]=&[
    ("cgroup.type",Rule::Exact(b"domain\n")),
    ("cgroup.subtree_control",Rule::Exact(b"\n")),
    ("cgroup.max.depth",Rule::Scalar(0)),
    ("cgroup.max.descendants",Rule::Scalar(0)),
    ("cgroup.stat",Rule::Exact(b"nr_descendants 0\nnr_dying_descendants 0\n")),
    ("cgroup.events",Rule::Exact(b"populated 0\nfrozen 0\n")),
    ("cgroup.procs",Rule::Exact(b"")),
    ("cgroup.threads",Rule::Exact(b"")),
    ("memory.max",Rule::Scalar(MEMORY_BYTES)),
    ("memory.current",Rule::Scalar(0)),
    ("memory.swap.max",Rule::Scalar(0)),
    ("memory.oom.group",Rule::Scalar(1)),
    ("pids.max",Rule::Scalar(TASKS)),
    ("pids.current",Rule::Scalar(0)),
    ("cpu.max",Rule::Cpu),
    ("cpu.max.burst",Rule::Scalar(0)),
];
struct Control{ name:&'static str,rule:Rule,held:Held }
fn open_controls(parent:&File,defs:&[(&'static str,Rule)],kind:FsKind,uid:u32)->Result<Vec<Control>>{
    let mut out=Vec::with_capacity(defs.len());
    for &(name,rule) in defs{
        let mut held=Held::open(parent,name,kind,false,uid)?;
        let raw=held.read()?;
        rule.validate(&raw)?;
        held.check(parent,name,kind,false,uid)?;
        // Reject aliasing within the exact fixed control roster.
        if out.iter().any(|c:&Control|c.held.id.device==held.id.device&&c.held.id.inode==held.id.inode){return Err(Error::IdentityUnavailable);}
        out.push(Control{name,rule,held});
    }
    Ok(out)
}
fn check_controls(parent:&File,rows:&mut [Control],kind:FsKind,uid:u32)->Result<()>{
    for row in rows{
        row.held.check(parent,row.name,kind,false,uid)?;
        row.rule.validate(&row.held.read()?)?;
        row.held.check(parent,row.name,kind,false,uid)?;
    }
    Ok(())
}

/// Affine read-only observation rooted at a retained parent capability.
/// The exact root and operation-specific empty leaf are reopened and
/// compared to held inode identities before and after bounded control reads.
/// This cannot prove absence of a malicious same-user writer between reads;
/// a real protected issuer/atomic placement/guest confinement is still
/// required. No admission, process, cgroup write, or output authority.
#[must_use="a prelaunch observation only, never a launch or resource-enforcement grant"]
struct ResourceLease{
    anchor:File,anchor_id:Identity,root_name:String,root:Held,leaf_name:String,leaf:Held,
    root_controls:Vec<Control>,leaf_controls:Vec<Control>,kind:FsKind,uid:u32,
    operation:uuid::Uuid,deadline:Instant,retired:bool,
}
impl ResourceLease{
    fn qualify(authority:ResourceAuthority,anchor:File,root_name:&str,operation:uuid::Uuid,deadline:Instant)->Result<Self>{
        if operation.get_version_num()!=4||operation.get_variant()!=uuid::Variant::RFC4122||!name_ok(root_name){return Err(Error::IdentityUnavailable);}
        let now=Instant::now();
        if deadline<=now||deadline.duration_since(now)>MAX_OPERATION{return Err(Error::InvalidBound);}
        let kind=authority.filesystem();
        let uid=unsafe{libc::geteuid()};
        let anchor_id=inspect(&anchor,kind,true,uid)?;
        let root=Held::open(&anchor,root_name,kind,true,uid)?;
        let leaf_name=format!("ge-worker-{operation}");
        let leaf=Held::open(&root.file,&leaf_name,kind,true,uid)?;
        if root.id.device!=anchor_id.device||leaf.id.device!=root.id.device||
            root.id.inode==anchor_id.inode||leaf.id.inode==root.id.inode||leaf.id.inode==anchor_id.inode{return Err(Error::OwnershipLost);}
        let root_controls=open_controls(&root.file,ROOT_CONTROLS,kind,uid)?;
        let leaf_controls=open_controls(&leaf.file,LEAF_CONTROLS,kind,uid)?;
        let mut lease=Self{anchor,anchor_id,root_name:root_name.to_owned(),root,leaf_name,leaf,root_controls,leaf_controls,kind,uid,operation,deadline,retired:false};
        lease.recheck(operation,deadline)?;
        Ok(lease)
    }
    fn check_identity(&self)->Result<()>{
        if inspect(&self.anchor,self.kind,true,self.uid)?!=self.anchor_id{return Err(Error::OwnershipLost);}
        self.root.check(&self.anchor,&self.root_name,self.kind,true,self.uid)?;
        self.leaf.check(&self.root.file,&self.leaf_name,self.kind,true,self.uid)
    }
    fn verify(&mut self,operation:uuid::Uuid,deadline:Instant)->Result<()>{
        if self.retired||operation!=self.operation||deadline!=self.deadline||Instant::now()>=self.deadline{return Err(Error::OwnershipLost);}
        self.check_identity()?;
        check_controls(&self.root.file,&mut self.root_controls,self.kind,self.uid)?;
        check_controls(&self.leaf.file,&mut self.leaf_controls,self.kind,self.uid)?;
        self.check_identity()?;
        // Double sample all values and path bindings. Not an atomic kernel
        // snapshot or a defense against an uncontrolled writer changing back.
        check_controls(&self.root.file,&mut self.root_controls,self.kind,self.uid)?;
        check_controls(&self.leaf.file,&mut self.leaf_controls,self.kind,self.uid)?;
        self.check_identity()?;
        if Instant::now()>=self.deadline{return Err(Error::OwnershipLost);}
        Ok(())
    }
    fn recheck(&mut self,operation:uuid::Uuid,deadline:Instant)->Result<()>{
        let result=self.verify(operation,deadline);
        if result.is_err(){self.retired=true;}
        result
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use std::{fs,os::unix::fs::{PermissionsExt,symlink}};
    const ROOT:&str="delegated-fixture";
    struct Fixture{
        dir:tempfile::TempDir,root:std::path::PathBuf,leaf:std::path::PathBuf,operation:uuid::Uuid,
    }
    fn bytes(rule:Rule)->Vec<u8>{
        match rule{
            Rule::Scalar(n)=>format!("{n}\n").into_bytes(),
            Rule::Cpu=>format!("{CPU_QUOTA_US} {CPU_PERIOD_US}\n").into_bytes(),
            Rule::Exact(value)=>value.to_vec(),
        }
    }
    impl Fixture{
        fn new()->Self{
            // No actual cgroup or child process. Only private ordinary files.
            let dir=tempfile::tempdir().unwrap();
            let root=dir.path().join(ROOT);
            let operation=uuid::Uuid::new_v4();
            let leaf=root.join(format!("ge-worker-{operation}"));
            for path in [dir.path(),&root,&leaf]{
                if path!=dir.path(){fs::create_dir(path).unwrap();}
                fs::set_permissions(path,fs::Permissions::from_mode(0o700)).unwrap();
            }
            for (path,defs) in [(&root,ROOT_CONTROLS),(&leaf,LEAF_CONTROLS)]{
                for &(name,rule) in defs{
                    let file=path.join(name);fs::write(&file,bytes(rule)).unwrap();
                    fs::set_permissions(&file,fs::Permissions::from_mode(0o600)).unwrap();
                }
            }
            Self{dir,root,leaf,operation}
        }
        fn deadline()->Instant{Instant::now()+Duration::from_secs(5)}
        fn lease(&self,deadline:Instant)->Result<ResourceLease>{
            ResourceLease::qualify(ResourceAuthority::FixedSyntheticFiles,File::open(self.dir.path()).unwrap(),ROOT,self.operation,deadline)
        }
        fn set(&self,name:&str,value:&[u8]){fs::write(self.leaf.join(name),value).unwrap();}
    }
    #[test]
    fn resource_lease_exact_read_only_fixture_and_bound_operation_deadline(){
        let f=Fixture::new();let deadline=Fixture::deadline();
        let mut lease=f.lease(deadline).unwrap();
        assert_eq!(lease.operation,f.operation);
        assert_eq!(lease.deadline,deadline);
        assert_eq!(lease.root_controls.len(),2);assert_eq!(lease.leaf_controls.len(),16);
        assert!(lease.recheck(f.operation,deadline).is_ok());
        let fd=lease.leaf_controls.iter().find(|c|c.name=="memory.max").unwrap().held.file.as_raw_fd();
        assert_eq!(unsafe{libc::fcntl(fd,libc::F_GETFL)}&libc::O_ACCMODE,libc::O_RDONLY);
        assert_ne!(unsafe{libc::fcntl(fd,libc::F_GETFD)}&libc::FD_CLOEXEC,0);
        assert!(inspect(&lease.leaf.file,FsKind::KernelCgroup2,true,lease.uid).is_err());
        assert!(lease.recheck(uuid::Uuid::new_v4(),deadline).is_err());
        assert!(lease.recheck(f.operation,deadline).is_err());
    }
    #[test]
    fn resource_lease_strict_canonical_scalar_cpu_and_deadline_rejects_unbounded(){
        for value in [b"max\n".as_slice(),b"01\n",b"+2\n",b"-2\n",b"2\r\n",b"2",b"2 \n",b"2\n3\n",b"18446744073709551616\n",b"\n"]{
            assert!(scalar(value).is_err(),"{value:?}");
        }
        assert_eq!(scalar(b"0\n").unwrap(),0);
        assert_eq!(scalar(b"18446744073709551615\n").unwrap(),u64::MAX);
        for value in [b"max 100000\n".as_slice(),b"100000 0\n",b"0 100000\n",b"100000 100000 0\n",b"100000  100000\n",b"100000\t100000\n",b"100000 100000\r\n",b"100000 100000"]{
            assert!(cpu(value).is_err(),"{value:?}");
        }
        let f=Fixture::new();
        assert!(f.lease(Instant::now()).is_err());
        assert!(f.lease(Instant::now()+MAX_OPERATION+Duration::from_secs(1)).is_err());
        let deadline=Fixture::deadline();let mut lease=f.lease(deadline).unwrap();
        assert!(lease.recheck(f.operation,deadline+Duration::from_secs(1)).is_err());
        let mut lease=f.lease(deadline).unwrap();lease.deadline=Instant::now();
        let expired=lease.deadline;assert!(lease.recheck(f.operation,expired).is_err());
    }
    #[test]
    fn resource_lease_rejects_wrong_limits_population_threaded_or_descendants(){
        for (name,value) in [
            ("memory.max",b"max\n".as_slice()),("memory.max",b"536870913\n"),
            ("memory.current",b"1\n"),("memory.swap.max",b"max\n"),("memory.oom.group",b"0\n"),
            ("pids.max",b"65\n"),("pids.current",b"1\n"),("cpu.max",b"100001 100000\n"),
            ("cpu.max",b"100000 200000\n"),("cpu.max.burst",b"1\n"),
            ("cgroup.type",b"threaded\n"),("cgroup.subtree_control",b"cpu\n"),
            ("cgroup.max.depth",b"max\n"),("cgroup.max.descendants",b"1\n"),
            ("cgroup.stat",b"nr_descendants 0\nnr_dying_descendants 1\n"),
            ("cgroup.events",b"populated 1\nfrozen 0\n"),("cgroup.events",b"populated 0\nfrozen 1\n"),
            ("cgroup.events",b"populated 0\nfrozen 0\npopulated 1\n"),
            ("cgroup.procs",b"11\n"),("cgroup.threads",b"11\n"),
        ]{
            let f=Fixture::new();f.set(name,value);
            assert!(f.lease(Fixture::deadline()).is_err(),"{name}");
        }
        let f=Fixture::new();
        fs::write(f.root.join("cgroup.subtree_control"),b"cpu memory\n").unwrap();
        assert!(f.lease(Fixture::deadline()).is_err());
    }
    #[test]
    fn resource_lease_mutation_retires_even_if_exact_bytes_restored(){
        let f=Fixture::new();let deadline=Fixture::deadline();let mut lease=f.lease(deadline).unwrap();
        f.set("memory.max",b"max\n");
        assert!(lease.recheck(f.operation,deadline).is_err());
        f.set("memory.max",&bytes(Rule::Scalar(MEMORY_BYTES)));
        assert!(lease.recheck(f.operation,deadline).is_err());
        let mut fresh=f.lease(deadline).unwrap();
        fs::write(f.root.join("cgroup.subtree_control"),b"cpu pids\n").unwrap();
        assert!(fresh.recheck(f.operation,deadline).is_err());
    }
    #[test]
    fn resource_lease_rejects_same_bytes_replacement_and_foreign_root_leaf(){
        let f=Fixture::new();let deadline=Fixture::deadline();let mut lease=f.lease(deadline).unwrap();
        let file=f.leaf.join("memory.max");let moved=f.leaf.join("old-limit");
        fs::rename(&file,&moved).unwrap();fs::write(&file,bytes(Rule::Scalar(MEMORY_BYTES))).unwrap();
        fs::set_permissions(&file,fs::Permissions::from_mode(0o600)).unwrap();
        assert!(lease.recheck(f.operation,deadline).is_err());
        let f=Fixture::new();let deadline=Fixture::deadline();let mut lease=f.lease(deadline).unwrap();
        let foreign=f.root.join("old-leaf");fs::rename(&f.leaf,&foreign).unwrap();
        fs::create_dir(&f.leaf).unwrap();fs::set_permissions(&f.leaf,fs::Permissions::from_mode(0o700)).unwrap();
        for &(name,rule) in LEAF_CONTROLS{
            let p=f.leaf.join(name);fs::write(&p,bytes(rule)).unwrap();fs::set_permissions(&p,fs::Permissions::from_mode(0o600)).unwrap();
        }
        assert!(lease.recheck(f.operation,deadline).is_err());
        let f=Fixture::new();let deadline=Fixture::deadline();let mut lease=f.lease(deadline).unwrap();
        fs::rename(&f.root,f.dir.path().join("old-root")).unwrap();
        assert!(lease.recheck(f.operation,deadline).is_err());
    }
    #[test]
    fn resource_lease_denies_symlink_hardlink_nonregular_foreign_names_and_permissions(){
        let f=Fixture::new();let path=f.leaf.join("memory.max");
        let foreign=f.dir.path().join("foreign-limit");fs::write(&foreign,bytes(Rule::Scalar(MEMORY_BYTES))).unwrap();
        fs::remove_file(&path).unwrap();symlink(&foreign,&path).unwrap();
        assert!(f.lease(Fixture::deadline()).is_err());
        fs::remove_file(&path).unwrap();fs::hard_link(&foreign,&path).unwrap();
        assert!(f.lease(Fixture::deadline()).is_err());
        fs::remove_file(&path).unwrap();fs::create_dir(&path).unwrap();
        assert!(f.lease(Fixture::deadline()).is_err());
        fs::remove_dir(&path).unwrap();fs::write(&path,bytes(Rule::Scalar(MEMORY_BYTES))).unwrap();
        fs::set_permissions(&path,fs::Permissions::from_mode(0o666)).unwrap();
        assert!(f.lease(Fixture::deadline()).is_err());
        let parent=File::open(f.dir.path()).unwrap();
        for name in ["","..",".","/absolute","nested/foreign","root\\foreign","bad\0name"]{
            assert!(open_relative(&parent,name,true).is_err());
        }
        let f=Fixture::new();let deadline=Fixture::deadline();
        fs::rename(&f.root,f.dir.path().join("foreign-root")).unwrap();
        symlink(f.dir.path().join("foreign-root"),&f.root).unwrap();
        assert!(f.lease(deadline).is_err());
    }
    #[test]
    fn resource_lease_missing_or_oversized_control_fails_closed_and_no_write(){
        let f=Fixture::new();let deadline=Fixture::deadline();
        fs::remove_file(f.leaf.join("cpu.max.burst")).unwrap();
        assert!(f.lease(deadline).is_err());
        let f=Fixture::new();let deadline=Fixture::deadline();
        f.set("memory.max",&vec![b'1';READ_BOUND+1]);
        assert!(f.lease(deadline).is_err());
        let f=Fixture::new();let deadline=Fixture::deadline();let mut lease=f.lease(deadline).unwrap();
        assert!(lease.recheck(f.operation,deadline).is_ok());
        for (path,defs) in [(&f.root,ROOT_CONTROLS),(&f.leaf,LEAF_CONTROLS)]{
            for &(name,rule) in defs{assert_eq!(fs::read(path.join(name)).unwrap(),bytes(rule));}
        }
    }
}
