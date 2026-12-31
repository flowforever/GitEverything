//! OS capability diagnostics only. No untrusted bytes, path, subprocess,
//! credentials, policy application or execution authority enter this module.
//! A kernel accepting a ruleset is not evidence that a worker is confined.
//! Keep admission fail-closed even on a fully capable host.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Platform {
    Linux,
    Windows,
    Macos,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
// Keep the exact diagnostic name for the missing syscall instead of erasing its meaning.
#[allow(clippy::enum_variant_names)]
pub(crate) enum Unavailable {
    NotImplemented,
    SyscallUnavailable,
    KernelDisabled,
    PermissionDenied,
    Unsupported,
    Unexpected,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Probe<T> {
    Observed(T),
    Unavailable(Unavailable),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum LinuxRuleset {
    NotAttempted,
    AbiTooOld,
    EmptyCandidateAcceptedAndClosed,
    Unavailable(Unavailable),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SeccompMode {
    Disabled,
    Strict,
    Filter,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
// Every listed condition is explicitly unverified, never production confinement authority.
#[allow(clippy::enum_variant_names)]
pub(crate) enum Blocker {
    PlatformEnforcementUnverified,
    AuthenticatedImmutableLaunchUnverified,
    SelectedFilesystemScopeUnverified,
    AllNetworkAndIpcDenialUnverified,
    NoInheritedEnvironmentOrHandlesUnverified,
    HardCpuMemoryProcessLimitsUnverified,
    CancelProcessTreeAndReapUnverified,
    PostDeathOutputIsolationUnverified,
    LifecycleAndConsentUnverified,
}

const MISSING: [Blocker; 9] = [
    Blocker::PlatformEnforcementUnverified,
    Blocker::AuthenticatedImmutableLaunchUnverified,
    Blocker::SelectedFilesystemScopeUnverified,
    Blocker::AllNetworkAndIpcDenialUnverified,
    Blocker::NoInheritedEnvironmentOrHandlesUnverified,
    Blocker::HardCpuMemoryProcessLimitsUnverified,
    Blocker::CancelProcessTreeAndReapUnverified,
    Blocker::PostDeathOutputIsolationUnverified,
    Blocker::LifecycleAndConsentUnverified,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct HostProbe {
    platform: Platform,
    landlock_abi: Probe<u32>,
    empty_ruleset: LinuxRuleset,
    current_no_new_privs: Probe<bool>,
    current_seccomp: Probe<SeccompMode>,
}

impl HostProbe {
    fn unavailable(platform: Platform) -> Self {
        Self {
            platform,
            landlock_abi: Probe::Unavailable(Unavailable::NotImplemented),
            empty_ruleset: LinuxRuleset::NotAttempted,
            current_no_new_privs: Probe::Unavailable(Unavailable::NotImplemented),
            current_seccomp: Probe::Unavailable(Unavailable::NotImplemented),
        }
    }

    pub(crate) fn platform(&self) -> Platform { self.platform }
    pub(crate) fn landlock_abi(&self) -> Probe<u32> { self.landlock_abi }
    pub(crate) fn empty_ruleset(&self) -> LinuxRuleset { self.empty_ruleset }
    // These are observations of this thread, not of a child worker.
    pub(crate) fn current_no_new_privs(&self) -> Probe<bool> { self.current_no_new_privs }
    pub(crate) fn current_seccomp(&self) -> Probe<SeccompMode> { self.current_seccomp }
    pub(crate) fn blockers(&self) -> &'static [Blocker] { &MISSING }

    /// Intentionally returns only a denial type. There is no success/permit
    /// constructor, and no caller input can alter the mandatory blocker set.
    pub(crate) fn deny_launch(&self) -> LaunchDenied { LaunchDenied { _closed: () } }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct LaunchDenied { _closed: () }

/// Native read-only observations. On Linux, if ABI >= 6, an *empty* ruleset
/// allocation is attempted and immediately closed; never install a rule or
/// restrict a thread. No external executable discovery or launch, no network,
/// no file-system traversal, no environment-based override.
pub(crate) fn probe_host() -> HostProbe {
    #[cfg(all(target_os="linux", any(target_arch="x86_64", target_arch="aarch64")))]
    { linux::probe() }
    #[cfg(all(target_os="linux", not(any(target_arch="x86_64", target_arch="aarch64"))))]
    { HostProbe::unavailable(Platform::Linux) }
    #[cfg(target_os="windows")]
    { HostProbe::unavailable(Platform::Windows) }
    #[cfg(target_os="macos")]
    { HostProbe::unavailable(Platform::Macos) }
    #[cfg(not(any(target_os="linux", target_os="windows", target_os="macos")))]
    { HostProbe::unavailable(Platform::Other) }
}

#[cfg(all(target_os="linux", any(target_arch="x86_64", target_arch="aarch64")))]
mod linux {
    use super::*;
    use std::{io, mem, os::fd::{AsRawFd, FromRawFd, OwnedFd}};

    // Stable Linux UAPI ABI 6 prefix. This candidate covers 16 filesystem
    // rights (including truncate and device ioctl), TCP bind/connect, abstract
    // UNIX socket and signal scopes. It does NOT confine arbitrary UDP/raw
    // sockets, inherited descriptors, namespace creation, procfs/IPC or the
    // dynamic loader. No rules are applied; later enforcement and actual
    // worker-specific escape, kill and resource tests are mandatory.
    const LANDLOCK_CREATE_RULESET_VERSION: libc::c_ulong = 1;
    const MIN_CANDIDATE_ABI: u32 = 6;
    const HANDLED_FS: u64 = (1 << 16) - 1;
    const HANDLED_NET: u64 = 3;
    const SCOPED: u64 = 3;

    #[repr(C)]
    struct RulesetAttr { handled_access_fs: u64, handled_access_net: u64, scoped: u64 }

    fn error() -> Unavailable {
        match io::Error::last_os_error().raw_os_error() {
            Some(libc::ENOSYS) => Unavailable::SyscallUnavailable,
            Some(libc::EOPNOTSUPP) => Unavailable::KernelDisabled,
            Some(libc::EPERM) | Some(libc::EACCES) => Unavailable::PermissionDenied,
            Some(libc::EINVAL) | Some(libc::E2BIG) => Unavailable::Unsupported,
            _ => Unavailable::Unexpected,
        }
    }

    fn abi() -> Probe<u32> {
        // UAPI VERSION query: no attribute pointer or descriptor returned.
        let v = unsafe { libc::syscall(libc::SYS_landlock_create_ruleset,
            std::ptr::null::<RulesetAttr>(), 0usize, LANDLOCK_CREATE_RULESET_VERSION) };
        if v == -1 { return Probe::Unavailable(error()); }
        match u32::try_from(v) {
            Ok(n) if n>0 => Probe::Observed(n),
            _ => Probe::Unavailable(Unavailable::Unexpected),
        }
    }

    fn empty_candidate(version: Probe<u32>) -> LinuxRuleset {
        match version {
            Probe::Unavailable(_) => return LinuxRuleset::NotAttempted,
            Probe::Observed(n) if n<MIN_CANDIDATE_ABI => return LinuxRuleset::AbiTooOld,
            Probe::Observed(_) => {}
        }
        let attr=RulesetAttr{handled_access_fs:HANDLED_FS,handled_access_net:HANDLED_NET,scoped:SCOPED};
        // Kernel allocation only. No add_rule/restrict_self/prctl setter.
        let result=unsafe { libc::syscall(libc::SYS_landlock_create_ruleset,
            &attr as *const RulesetAttr, mem::size_of::<RulesetAttr>(), 0 as libc::c_ulong) };
        if result == -1 { return LinuxRuleset::Unavailable(error()); }
        let Ok(raw)=libc::c_int::try_from(result) else {
            return LinuxRuleset::Unavailable(Unavailable::Unexpected);
        };
        if raw<0 { return LinuxRuleset::Unavailable(Unavailable::Unexpected); }
        // SAFETY: on success this syscall returns a fresh owned descriptor.
        // It is local to this function and dropped on every return path.
        let fd=unsafe { OwnedFd::from_raw_fd(raw) };
        let flags=unsafe { libc::fcntl(fd.as_raw_fd(),libc::F_GETFD) };
        if flags<0 { return LinuxRuleset::Unavailable(error()); }
        if flags & libc::FD_CLOEXEC == 0 {
            return LinuxRuleset::Unavailable(Unavailable::Unexpected);
        }
        drop(fd);
        LinuxRuleset::EmptyCandidateAcceptedAndClosed
    }

    fn no_new_privs() -> Probe<bool> {
        let rc=unsafe { libc::prctl(libc::PR_GET_NO_NEW_PRIVS,0 as libc::c_ulong,
            0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong) };
        match rc {
            0 => Probe::Observed(false), 1 => Probe::Observed(true),
            -1 => Probe::Unavailable(error()),
            _ => Probe::Unavailable(Unavailable::Unexpected),
        }
    }

    fn seccomp() -> Probe<SeccompMode> {
        let rc=unsafe { libc::prctl(libc::PR_GET_SECCOMP,0 as libc::c_ulong,
            0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong) };
        match rc {
            0 => Probe::Observed(SeccompMode::Disabled),
            1 => Probe::Observed(SeccompMode::Strict),
            2 => Probe::Observed(SeccompMode::Filter),
            -1 => Probe::Unavailable(error()),
            _ => Probe::Unavailable(Unavailable::Unexpected),
        }
    }

    pub(super) fn probe() -> HostProbe {
        let v=abi();
        HostProbe { platform:Platform::Linux,landlock_abi:v,empty_ruleset:empty_candidate(v),
            current_no_new_privs:no_new_privs(),current_seccomp:seccomp() }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn candidate_abi_threshold_never_attempts_unsupported_allocation() {
            assert_eq!(mem::size_of::<RulesetAttr>(),24);
            assert_eq!(empty_candidate(Probe::Unavailable(Unavailable::SyscallUnavailable)),LinuxRuleset::NotAttempted);
            for n in 1..MIN_CANDIDATE_ABI {
                assert_eq!(empty_candidate(Probe::Observed(n)),LinuxRuleset::AbiTooOld);
            }
        }
        #[test]
        fn actual_query_preserves_current_thread_security_observation() {
            use std::{process::{Command,Stdio}, os::unix::process::ExitStatusExt,
                time::{Duration,Instant}};
            const CHILD:&str="GE_INTERNAL_CONFINEMENT_PROBE_CHILD";
            const TEST:&str="extensions::confinement_probe::linux::tests::actual_query_preserves_current_thread_security_observation";
            if std::env::var_os(CHILD).as_deref()==Some(std::ffi::OsStr::new("fixed-test-probe")) {
                // Only our exact compiled libtest executable, never a
                // provider/worker. A seccomp policy can terminate an unknown
                // syscall with SIGSYS; do not probe in the product or parent.
                let n=no_new_privs(); let s=seccomp();
                let report=probe();
                assert_eq!(report.current_no_new_privs(),n);
                assert_eq!(report.current_seccomp(),s);
                assert_eq!(no_new_privs(),n);
                assert_eq!(seccomp(),s);
                assert_eq!(report.blockers(),&MISSING);
                assert_eq!(report.deny_launch(),LaunchDenied{_closed:()});
                println!("CONFINEMENT_PROBE_DENIED observation={:?}; no_new_privs={:?}; seccomp={:?}; ruleset={:?}; enforcement=false",
                    report.landlock_abi(),n,s,report.empty_ruleset());
                return;
            }
            assert!(std::env::var_os(CHILD).is_none());
            let mut child=Command::new(std::env::current_exe().expect("exact libtest executable"))
                .args(["--exact",TEST,"--nocapture"]).env_clear().env(CHILD,"fixed-test-probe")
                .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped())
                .spawn().expect("trusted isolated capability query subprocess");
            let start=Instant::now();
            loop {
                match child.try_wait() {
                    Ok(Some(_)) => break,
                    Ok(None) if start.elapsed()<Duration::from_secs(10) => std::thread::sleep(Duration::from_millis(20)),
                    _ => { let _=child.kill(); let _=child.wait(); panic!("capability query child could not be verified/reaped in time"); }
                }
            }
            let out=child.wait_with_output().expect("reap capability query subprocess");
            assert!(out.stdout.len()<16_384 && out.stderr.len()<16_384);
            if out.status.signal()==Some(libc::SIGSYS) {
                // Explicit denial when the CI sandbox kills the probe.
                // A passing test here means safe refusal, not capability.
                println!("CONFINEMENT_PROBE_DENIED observation=SyscallDeniedSignal; enforcement=false");
                assert_eq!(HostProbe::unavailable(Platform::Linux).blockers(),&MISSING);
            } else {
                assert!(out.status.success(),"capability query child failed: {:?}",out.status);
                let text=String::from_utf8(out.stdout).expect("bounded probe receipt");
                let receipts=text.lines().filter_map(|line|line.split_once("CONFINEMENT_PROBE_DENIED ").map(|(_,r)|r)).filter(|r|r.ends_with("; enforcement=false")).collect::<Vec<_>>();
                assert_eq!(receipts.len(),1,"missing exact closed probe receipt");
                println!("CONFINEMENT_PROBE_DENIED {}",receipts[0]);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn even_best_case_kernel_capability_never_removes_launch_blockers() {
        let diagnostic=HostProbe{platform:Platform::Linux,landlock_abi:Probe::Observed(99),
            empty_ruleset:LinuxRuleset::EmptyCandidateAcceptedAndClosed,
            current_no_new_privs:Probe::Observed(true),current_seccomp:Probe::Observed(SeccompMode::Filter)};
        assert_eq!(diagnostic.blockers(),&MISSING);
        assert_eq!(diagnostic.deny_launch(),LaunchDenied{_closed:()});
    }

    #[test]
    fn unsupported_platform_reports_no_capability_success_and_denies() {
        for p in [Platform::Linux,Platform::Windows,Platform::Macos,Platform::Other] {
            let r=HostProbe::unavailable(p);
            assert_eq!(r.platform(),p);
            assert_eq!(r.landlock_abi(),Probe::Unavailable(Unavailable::NotImplemented));
            assert_eq!(r.empty_ruleset(),LinuxRuleset::NotAttempted);
            assert_eq!(r.current_no_new_privs(),Probe::Unavailable(Unavailable::NotImplemented));
            assert_eq!(r.current_seccomp(),Probe::Unavailable(Unavailable::NotImplemented));
            assert_eq!(r.blockers(),&MISSING);
            assert_eq!(r.deny_launch(),LaunchDenied{_closed:()});
        }
    }
}
