# Linux user-started companion kernel peer boundary (closed runtime)

This narrow backend creates a one-shot filesystem AF_UNIX SOCK_SEQPACKET
listener under an already host-owned verified private directory. It requires
kernel SO_PEERCRED and SO_PEERPIDFD, and each received packet requires
SO_PASSCRED/SCM_CREDENTIALS plus SO_PASSPIDFD/SCM_PIDFD. Missing features deny;
no numeric-PID pidfd_open fallback, TCP, abstract socket, guessed process,
interpreter hash substitution or external launcher.

The admitted image must match the retained selected ELF file's exact device,
inode, size, mtime, ctime and signed SHA-256. It checks actual /proc/PID/exe
under the retained process directory with live kernel PIDFD, before/after
file hash, and on every operation. Received PIDFD must refer to exactly the
same still-live process (kernel fdinfo Pid, retained pidfd identity, both
credentials and liveness). Foreign/forked senders, unexpected ancillary
messages, truncation, descriptor transfer, selected-file replacement and
process exit close the connection. Peer credentials are matched to the
non-root host's own real/effective UID/GID. Bounded packets and absolute poll
deadlines; no borrowed caller buffer, following supplied path or inherited
credential/token.

This proves Linux kernel endpoint/process sender and file identity, not
sandbox enforcement, process memory integrity, signer trust, host peer
authentication, exact installed package authority, actual provider protocol
or complete native consent. An already authorized executable could
intentionally share handles or data; process-memory compromise, privileged
attackers, injected/dynamic code, and receive-side descriptor sharing are not
prevented by SCM_CREDENTIALS. Do not publish sensitive requests until the
reviewed two-sided live identity and exact signed trust/native grant/
authenticated session composition is complete. The private EndpointPermit
has no production constructor, no registered IPC and no secret access;
no endpoint is opened by the ordinary application.

Tests compile and run a fixed C ELF only in a new mode0700 disposable
directory, with a test-only ephemeral Ed25519 signature over the actual
compiled binary SHA. The C child checks kernel listener PID/UID/GID and
listener PIDFD before its synthetic packet exchange. The parent verifies
actual child peer credentials, kernel pidfd and exact mapped executable file
matching the selected file, and per-message credentials plus pidfd. The
positive exchange and negative inherited/forked writer, passed SCM_RIGHTS,
oversize packet, copied same-byte different inode, same-byte pathname
replacement and exited process use real kernel calls. No real provider is
started, signed production catalog or package authority used, or ordinary
application launched.

A local cloud preflight obtained kernel SO_PEERPIDFD and SO_PASSPIDFD/
SCM_PIDFD with an already permitted socketpair on Linux 6.18, but filesystem
AF_UNIX SOCK_SEQPACKET socket creation is denied EPERM by the execution
sandbox. The actual external-listener test has therefore not passed locally.
Do not substitute socketpair or TCP results for real endpoint proof. Hosted
Linux must run the exact tests and report explicit missing API/EPERM failure
rather than skip or downgrade.

References: Linux kernel networking API SO_PASSPIDFD/SCM_PIDFD
(https://www.kernel.org/doc/html/latest/networking/kapi.html), proc filesystem
process directory handle lifetime semantics
(https://kernel.org/doc/html/v6.9/filesystems/proc.html), actual /proc/PID/exe
image handle (https://www.man7.org/linux/man-pages/man5/proc_pid_exe.5.html),
and Unix socket ancillary credentials/rights (https://man7.org/linux/man-pages/man7/unix.7.html).
