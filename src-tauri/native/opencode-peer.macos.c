/* Narrow user-mode OpenCode ownership query using the native macOS SDK
 * libproc declarations. No socket creation, process launch, task port,
 * privilege escalation or external process enumeration. */
#include <libproc.h>
#include <sys/proc_info.h>
#include <sys/socket.h>
#include <netinet/in.h>
#include <unistd.h>
#include <stdint.h>
#include <string.h>

#define GE_OC_MAX_FDS 4096u

/* Return only held-child process start and exact owned TCP socket generations.
 * Zero accepted means the kernel has not exposed the owned accepted tuple yet.
 * Never treat a foreign FD, a numeric caller PID alone or a missing snapshot as
 * positive. The Rust caller holds the original unreaped Child handle. */
int ge_oc_macos_process(int pid, uint32_t uid, char *path, uint32_t cap,
                        uint64_t *sec, uint64_t *usec) {
    if (pid <= 1 || uid == 0 || uid != (uint32_t)geteuid() ||
        !path || cap < 2 || !sec || !usec) return 0;
    struct proc_bsdinfo info;
    memset(&info, 0, sizeof(info));
    if (proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, sizeof(info)) != (int)sizeof(info) ||
        info.pbi_pid != (uint32_t)pid || info.pbi_uid != uid ||
        info.pbi_ruid != uid || info.pbi_start_tvsec == 0) return 0;
    memset(path, 0, cap);
    int used = proc_pidpath(pid, path, cap);
    if (used <= 0 || (uint32_t)used >= cap || !memchr(path, 0, cap)) return 0;
    *sec = info.pbi_start_tvsec;
    *usec = info.pbi_start_tvusec;
    return 1;
}

int ge_oc_macos_tcp(int pid, uint16_t port, uint16_t remote,
                    uint64_t *listener, uint64_t *accepted) {
    if (pid <= 1 || port == 0 || !listener || !accepted) return 0;
    struct proc_fdinfo fds[GE_OC_MAX_FDS];
    memset(fds, 0, sizeof(fds));
    int used = proc_pidinfo(pid, PROC_PIDLISTFDS, 0, fds, sizeof(fds));
    if (used <= 0 || (size_t)used >= sizeof(fds) ||
        (size_t)used % sizeof(struct proc_fdinfo) != 0) return 0;
    size_t n = (size_t)used / sizeof(struct proc_fdinfo);
    unsigned listeners = 0, accepted_count = 0;
    uint64_t listening_id = 0, accepted_id = 0;
    for (size_t i = 0; i < n; i++) {
        if (fds[i].proc_fdtype != PROX_FDTYPE_SOCKET) continue;
        struct socket_fdinfo info;
        memset(&info, 0, sizeof(info));
        if (proc_pidfdinfo(pid, fds[i].proc_fd, PROC_PIDFDSOCKETINFO,
                          &info, sizeof(info)) != (int)sizeof(info)) return 0;
        struct socket_info *s = &info.psi;
        if (s->soi_kind != SOCKINFO_TCP || s->soi_protocol != IPPROTO_TCP) continue;
        struct tcp_sockinfo *tcp = &s->soi_proto.pri_tcp;
        struct in_sockinfo *ip = &tcp->tcpsi_ini;
        uint16_t lport = ntohs((uint16_t)ip->insi_lport);
        uint16_t rport = ntohs((uint16_t)ip->insi_fport);
        if (tcp->tcpsi_state == TSI_S_LISTEN) {
            ++listeners;
            if (s->soi_family != AF_INET || lport != port || rport != 0 ||
                ip->insi_laddr.ina_46.i46a_addr4.s_addr != htonl(INADDR_LOOPBACK) ||
                ip->insi_faddr.ina_46.i46a_addr4.s_addr != 0 ||
                (s->soi_options & SO_REUSEPORT) != 0 ||
                ip->insi_gencnt == 0) return 0;
            listening_id = ip->insi_gencnt;
        } else if (remote != 0 && tcp->tcpsi_state == TSI_S_ESTABLISHED &&
                   s->soi_family == AF_INET && lport == port && rport == remote &&
                   ip->insi_laddr.ina_46.i46a_addr4.s_addr == htonl(INADDR_LOOPBACK) &&
                   ip->insi_faddr.ina_46.i46a_addr4.s_addr == htonl(INADDR_LOOPBACK)) {
            ++accepted_count;
            if (ip->insi_gencnt == 0) return 0;
            accepted_id = ip->insi_gencnt;
        }
    }
    if (listeners != 1 || accepted_count > 1 || listening_id == 0 ||
        (accepted_id != 0 && accepted_id == listening_id)) return 0;
    *listener = listening_id;
    *accepted = accepted_id;
    return 1;
}
