// Diagnostic-only external helper; no product or signing source.
// PROC_PIDTBSDINFO native ABI and proc_pidpath, not LaunchServices launchDate.
#include <libproc.h>
#include <sys/proc_info.h>
#include <stdint.h>
#include <unistd.h>
#include <string.h>
#include <stdlib.h>
#include <limits.h>
#include <CommonCrypto/CommonDigest.h>

enum { GE_DIAGNOSTIC_PATH_CAP = PROC_PIDPATHINFO_MAXSIZE };

static inline int ge_bsd_identity(pid_t pid, pid_t parent, struct proc_bsdinfo *out) {
    memset(out, 0, sizeof(*out));
    return proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, out, sizeof(*out)) == sizeof(*out)
        && out->pbi_pid == (uint32_t)pid && out->pbi_ppid == (uint32_t)parent
        && out->pbi_uid == geteuid() && out->pbi_ruid == getuid()
        && out->pbi_start_tvsec > 0 && out->pbi_start_tvusec < 1000000;
}
static inline int ge_diagnostic_identity(pid_t pid, pid_t parent,
    uint64_t *sec, uint64_t *usec, uint32_t *uid, uint32_t *euid,
    char *path, uint32_t cap) {
    if (pid <= 1 || parent <= 1 || pid == parent || parent != getppid()
        || cap != PROC_PIDPATHINFO_MAXSIZE) return 0;
    struct proc_bsdinfo a, b;
    if (!ge_bsd_identity(pid,parent,&a)) return 0;
    memset(path,0xff,cap);
    int n=proc_pidpath(pid,path,cap);
    // libproc returns the byte length (not including NUL).
    if (n <= 0 || (uint32_t)n >= cap || path[n] != '\0'
        || memchr(path,'\0',n) != NULL) return 0;
    if (!ge_bsd_identity(pid,parent,&b)
        || a.pbi_pid != b.pbi_pid || a.pbi_ppid != b.pbi_ppid
        || a.pbi_uid != b.pbi_uid || a.pbi_ruid != b.pbi_ruid
        || a.pbi_start_tvsec != b.pbi_start_tvsec
        || a.pbi_start_tvusec != b.pbi_start_tvusec) return 0;
    *sec=a.pbi_start_tvsec; *usec=a.pbi_start_tvusec;
    *uid=a.pbi_ruid; *euid=a.pbi_uid;
    return 1;
}

// Failure-only metadata for one rejected AX owner. Never returns a foreign
// executable path, process arguments, environment, user name, or AX content.
// Returns immutable process tuple and a fixed system-path category only.
static inline int ge_foreign_observation(pid_t target, pid_t app,
    uint64_t *sec, uint64_t *usec, uint32_t *parentKind,
    uint32_t *pathKind, uint8_t *pathDigest, uint32_t digestCap) {
    if (target <= 1 || app <= 1 || target == app || !pathDigest || digestCap != CC_SHA256_DIGEST_LENGTH) return 0;
    struct proc_bsdinfo a, b;
    memset(&a,0,sizeof(a));memset(&b,0,sizeof(b));
    if (proc_pidinfo(target,PROC_PIDTBSDINFO,0,&a,sizeof(a)) != sizeof(a)
        || a.pbi_pid != (uint32_t)target || a.pbi_uid != geteuid()
        || a.pbi_ruid != getuid() || !a.pbi_start_tvsec
        || a.pbi_start_tvusec >= 1000000) return 0;
    char path[PROC_PIDPATHINFO_MAXSIZE];memset(path,0xff,sizeof(path));
    int n=proc_pidpath(target,path,sizeof(path));
    if (n<=0 || (size_t)n>=sizeof(path) || path[n]!='\0'
        || memchr(path,'\0',(size_t)n)!=NULL) return 0;
    // Two raw kernel path observations inside the same exact start/UID/PPID
    // bracket. No raw path crosses into the Swift/logging boundary.
    char again[PROC_PIDPATHINFO_MAXSIZE];memset(again,0xff,sizeof(again));
    int n2=proc_pidpath(target,again,sizeof(again));
    if (n2!=n || again[n2]!='\0' || memcmp(path,again,(size_t)n+1)!=0) return 0;
    if (proc_pidinfo(target,PROC_PIDTBSDINFO,0,&b,sizeof(b)) != sizeof(b)
        || a.pbi_pid!=b.pbi_pid || a.pbi_ppid!=b.pbi_ppid
        || a.pbi_uid!=b.pbi_uid || a.pbi_ruid!=b.pbi_ruid
        || a.pbi_start_tvsec!=b.pbi_start_tvsec
        || a.pbi_start_tvusec!=b.pbi_start_tvusec) return 0;
    *sec=a.pbi_start_tvsec;*usec=a.pbi_start_tvusec;
    *parentKind=a.pbi_ppid==(uint32_t)app?1:a.pbi_ppid==1?2:0;
    *pathKind=0;
    if (strcmp(path,"/System/Library/Frameworks/WebKit.framework/Versions/A/XPCServices/com.apple.WebKit.WebContent.xpc/Contents/MacOS/com.apple.WebKit.WebContent")==0) *pathKind=1;
    else {
        // Apple's system WebKit may be delivered via an OS Cryptex. Resolve
        // ONLY this fixed system alias, never a path chosen by the AX owner.
        // Exact byte equality classifies the observed raw path; it is not
        // a process attachment, signature or traversal permission.
        char resolved[PATH_MAX];
        if (realpath("/System/Library/Frameworks/WebKit.framework/Versions/A/XPCServices/com.apple.WebKit.WebContent.xpc/Contents/MacOS/com.apple.WebKit.WebContent",resolved)
            && strcmp(path,resolved)==0) *pathKind=2;
    }
    // Private digest only, solely to compare both observations around the
    // diagnostic signing check. Never included in public/logged categories.
    if (CC_SHA256(path,(CC_LONG)n,pathDigest)==NULL) return 0;
    return 1;
}
