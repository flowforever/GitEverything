// Diagnostic-only external helper; no product or signing source.
// PROC_PIDTBSDINFO native ABI and proc_pidpath, not LaunchServices launchDate.
#include <libproc.h>
#include <sys/proc_info.h>
#include <stdint.h>
#include <unistd.h>
#include <string.h>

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
