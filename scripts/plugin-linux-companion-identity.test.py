"""Real fixed two-process Linux identity probe; no product runtime authority."""
import array
import hashlib
import json
import os
from pathlib import Path
import select
import shutil
import socket
import stat
import struct
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

SO_PASSPIDFD, SO_PEERPIDFD, SCM_PIDFD = 76, 77, 4  # Linux generic x86_64/aarch64 ABI.
DOMAIN = b"GitEverything External Harness Provider Profile V2\0"
MAX_PACKET = 8192
CRED = struct.Struct("iII")


def pidfd_pid(fd):
    with open(f"/proc/self/fdinfo/{fd}", "r", encoding="ascii") as f:
        lines = [line for line in f if line.startswith("Pid:")]
    if len(lines) != 1:
        raise ValueError("no kernel pidfd identity")
    return int(lines[0].split()[1])


def alive(fd):
    p = select.poll()
    p.register(fd, select.POLLIN | select.POLLHUP | select.POLLERR)
    return not p.poll(0)


def stamp(fd):
    st = os.fstat(fd)
    if not stat.S_ISREG(st.st_mode) or st.st_nlink != 1 or not st.st_mode & 0o111:
        raise ValueError("not exact regular single-link executable")
    return st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns


def image_hash(fd):
    before = stamp(fd)
    if before[2] <= 0 or before[2] > 256 * 1024 * 1024:
        raise ValueError("image size")
    h = hashlib.sha256()
    for offset in range(0, before[2], 65536):
        h.update(os.pread(fd, min(65536, before[2] - offset), offset))
    if stamp(fd) != before:
        raise ValueError("image changed")
    return h.hexdigest()


class ExpectedImage:
    def __init__(self, path):
        self.path = path
        self.parent = os.open(path.parent, os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
        self.fd = os.open(path.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=self.parent)
        self.identity = stamp(self.fd)
        self.digest = image_hash(self.fd)
        # Sign precisely the locally built, fixed synthetic companion artifact.
        # Synthetic ephemeral role is never a native catalog root or grant.
        profile = {"schemaVersion": 2, "signer": "synthetic-linux-kernel-fixture-only",
                   "catalogEpoch": 1, "profileId": "fixture.linux-peer", "provider": "opencode",
                   "providerVersion": "1.0.0", "appRelease": "fixture", "os": "linux",
                   "arch": "x86_64", "protocol": 1, "transport": "local-companion",
                   "capabilities": ["subscribe_events"], "executableSha256": self.digest,
                   "notBeforeUnix": 1800000000, "notAfterUnix": 1800003000}
        raw = json.dumps(profile, separators=(",", ":")).encode()
        key = Ed25519PrivateKey.generate()
        msg = DOMAIN + struct.pack(">I", len(raw)) + raw
        signature = key.sign(msg)
        key.public_key().verify(signature, msg)
        self.profile_sha = hashlib.sha256(raw).hexdigest()
        del key

    def recheck(self):
        with os.fdopen(os.open(self.path.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC,
                               dir_fd=self.parent), "rb") as current:
            if stamp(current.fileno()) != self.identity or image_hash(current.fileno()) != self.digest:
                raise ValueError("selected path changed")
        if stamp(self.fd) != self.identity or image_hash(self.fd) != self.digest:
            raise ValueError("retained selection changed")

    def close(self):
        os.close(self.fd)
        os.close(self.parent)


class Peer:
    def __init__(self, conn, expected):
        self.conn, self.expected = conn, expected
        self.pfd = self.proc = self.exe = None
        try:
            self.cred = CRED.unpack(conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, CRED.size))
            self.pid, uid, gid = self.cred
            if self.pid <= 0 or uid != os.getuid() or gid != os.getgid() or uid == 0:
                raise ValueError("foreign user")
            self.pfd = struct.unpack("i", conn.getsockopt(socket.SOL_SOCKET, SO_PEERPIDFD, 4))[0]
            if not alive(self.pfd) or pidfd_pid(self.pfd) != self.pid:
                raise ValueError("peer exited or pidfd mismatch")
            self.proc = os.open(f"/proc/{self.pid}", os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
            self.exe = os.open("exe", os.O_RDONLY | os.O_CLOEXEC, dir_fd=self.proc)
            self.recheck()
        except BaseException:
            self.close()
            raise

    def recheck(self):
        if not alive(self.pfd) or pidfd_pid(self.pfd) != self.pid:
            raise ValueError("peer exited or changed")
        self.expected.recheck()
        try:
            with os.fdopen(os.open("exe", os.O_RDONLY | os.O_CLOEXEC, dir_fd=self.proc), "rb") as current:
                if stamp(current.fileno()) != self.expected.identity or image_hash(current.fileno()) != self.expected.digest:
                    raise ValueError("peer executable mismatch")
        except FileNotFoundError as exc:
            # The original process may exit between the live PIDFD check
            # and opening its retained proc directory's exe entry. Only
            # a fresh kernel-issued PIDFD death observation is an exit.
            # A missing exe for a still-live process is never accepted.
            if not alive(self.pfd):
                raise ValueError("peer exited") from exc
            raise ValueError("peer image unavailable while process live") from exc
        if stamp(self.exe) != self.expected.identity or image_hash(self.exe) != self.expected.digest:
            raise ValueError("retained peer executable mismatch")
        if not alive(self.pfd):
            raise ValueError("peer exited")

    def recv(self):
        self.recheck()
        data, ancillary, flags, _ = self.conn.recvmsg(MAX_PACKET, 4096, socket.MSG_CMSG_CLOEXEC)
        cred = []
        pidfds = []
        unexpected = False
        try:
            for level, kind, payload in ancillary:
                if level != socket.SOL_SOCKET:
                    unexpected = True
                elif kind == socket.SCM_CREDENTIALS and len(payload) == CRED.size:
                    cred.append(CRED.unpack(payload))
                elif kind in (socket.SCM_RIGHTS, SCM_PIDFD):
                    fds = array.array("i")
                    fds.frombytes(payload[:len(payload) // fds.itemsize * fds.itemsize])
                    if kind == SCM_PIDFD and len(fds) == 1:
                        pidfds.append(fds[0])
                    else:
                        for fd in fds:
                            os.close(fd)
                        unexpected = True
                else:
                    unexpected = True
            if not data or flags & (socket.MSG_TRUNC | socket.MSG_CTRUNC) or unexpected:
                raise ValueError("invalid packet or ancillary")
            if cred != [self.cred] or len(pidfds) != 1:
                raise ValueError("foreign packet credential")
            received = pidfds[0]
            if not alive(received) or pidfd_pid(received) != self.pid or (
                os.fstat(received).st_dev, os.fstat(received).st_ino
            ) != (os.fstat(self.pfd).st_dev, os.fstat(self.pfd).st_ino):
                raise ValueError("foreign packet pidfd")
            self.recheck()
            return data
        finally:
            for fd in pidfds:
                os.close(fd)

    def send(self, data):
        self.recheck()
        if len(data) > MAX_PACKET or self.conn.send(data) != len(data):
            raise ValueError("invalid send")
        self.recheck()

    def close(self):
        for fd in (self.exe, self.proc, self.pfd):
            if fd is not None:
                os.close(fd)
        self.conn.close()


class LinuxCompanionKernel(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix="ge-linux-peer-", dir="/tmp")
        cls.root = Path(cls.temp.name)
        if stat.S_IMODE(cls.root.stat().st_mode) != 0o700:
            raise RuntimeError("private directory unavailable")
        cls.bin = cls.root / "fixture"
        source = Path(__file__).resolve().parents[1] / "test/e2e/companion/linux-peer-fixture.c"
        subprocess.run(["cc", "-std=c11", "-Wall", "-Wextra", "-Werror", "-O2", str(source), "-o", str(cls.bin)],
                       check=True, timeout=20, env={"PATH": "/usr/bin:/bin"})
        cls.bin.chmod(0o700)

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def setUp(self):
        self.slot = tempfile.TemporaryDirectory(prefix="slot-", dir=self.root)
        self.path = Path(self.slot.name) / "peer.sock"
        self.server = socket.socket(socket.AF_UNIX, socket.SOCK_SEQPACKET)
        self.server.settimeout(3)
        self.server.bind(str(self.path))
        os.chmod(self.path, 0o600)
        self.server.setsockopt(socket.SOL_SOCKET, socket.SO_PASSCRED, 1)
        self.server.setsockopt(socket.SOL_SOCKET, SO_PASSPIDFD, 1)
        self.server.listen(1)
        self.expected = ExpectedImage(self.bin)
        self.child = None
        self.peer = None

    def tearDown(self):
        if self.peer:
            self.peer.close()
        self.server.close()
        if self.child:
            try:
                self.child.wait(timeout=2)
            except subprocess.TimeoutExpired:
                self.child.kill()
                self.child.wait(timeout=2)
        self.expected.close()
        self.slot.cleanup()

    def start(self, mode, binary=None):
        chosen = binary or self.bin
        self.child = subprocess.Popen([str(chosen), str(self.path), str(os.getpid()), mode],
                                      stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                      stderr=subprocess.DEVNULL, env={})
        conn, _ = self.server.accept()
        conn.settimeout(3)
        # The kernel options are required on the connected socket, including
        # for a packet written immediately after connect.
        assert conn.getsockopt(socket.SOL_SOCKET, socket.SO_PASSCRED) == 1
        assert conn.getsockopt(socket.SOL_SOCKET, SO_PASSPIDFD) == 1
        self.peer = Peer(conn, self.expected)
        self.assertEqual(self.peer.pid, self.child.pid)
        self.assertEqual(self.peer.recv(), b"ready")

    def test_real_signed_elf_selected_identity_and_per_packet_pidfd(self):
        self.start("normal")
        self.peer.send(b"next")
        self.assertEqual(self.peer.recv(), b"second")
        self.peer.close()
        self.peer = None
        self.assertEqual(self.child.wait(timeout=2), 0)
        print("GE_LINUX_COMPANION_KERNEL_PEER signed_synthetic_elf=true peerpidfd=true per_packet_pidfd=true exact_selected_node=true credential_binding=true")

    def test_same_byte_different_executable_inode_denied(self):
        clone = self.root / "clone"
        shutil.copy2(self.bin, clone)
        self.assertEqual(hashlib.sha256(clone.read_bytes()).hexdigest(), self.expected.digest)
        try:
            with self.assertRaisesRegex(ValueError, "peer executable mismatch"):
                self.start("normal", clone)
        finally:
            clone.unlink()

    def test_inherited_socket_foreign_process_packet_denied(self):
        self.start("fork")
        self.peer.send(b"next")
        with self.assertRaisesRegex(ValueError, "foreign packet credential|foreign packet pidfd"):
            self.peer.recv()

    def test_received_fd_rights_denied_and_closed(self):
        self.start("rights")
        self.peer.send(b"next")
        before = len(os.listdir("/proc/self/fd"))
        with self.assertRaisesRegex(ValueError, "invalid packet"):
            self.peer.recv()
        self.assertEqual(len(os.listdir("/proc/self/fd")), before)

    def test_truncated_packet_denied(self):
        self.start("oversize")
        self.peer.send(b"next")
        with self.assertRaisesRegex(ValueError, "invalid packet"):
            self.peer.recv()

    def test_process_exit_revokes_held_pidfd(self):
        self.start("exit")
        # The fixture exits only after receiving this exact request. Its exe
        # proc entry may disappear during send's post-check before the kernel
        # signals the retained PIDFD. Both transitional denials are safe;
        # missing exe alone is not evidence of terminal process death.
        try:
            self.peer.send(b"next")
        except ValueError as exc:
            self.assertIn(str(exc), (
                "peer exited", "peer exited or changed",
                "peer image unavailable while process live",
            ))
        self.assertEqual(self.child.wait(timeout=2), 0)
        self.assertFalse(alive(self.peer.pfd), "held kernel PIDFD must prove exit")
        with self.assertRaisesRegex(ValueError, "peer exited"):
            self.peer.recheck()
        with self.assertRaisesRegex(ValueError, "peer exited"):
            self.peer.send(b"next")  # no request permitted on a dead peer

    def test_live_pidfd_missing_exe_is_identity_denial_not_exit(self):
        self.start("normal")
        self.assertTrue(alive(self.peer.pfd))
        original = os.open
        def absent(name, flags, *args, **kwargs):
            if name == "exe" and kwargs.get("dir_fd") == self.peer.proc:
                raise FileNotFoundError(2, "synthetic missing live exe", name)
            return original(name, flags, *args, **kwargs)
        with patch("os.open", side_effect=absent):
            with self.assertRaisesRegex(ValueError, "peer image unavailable while process live"):
                self.peer.recheck()
        self.assertTrue(alive(self.peer.pfd))
        self.peer.recheck()  # real image still intact; no grant from mock
        self.peer.send(b"next")
        self.assertEqual(self.peer.recv(), b"second")

    def test_same_bytes_selected_path_replacement_denied(self):
        self.start("normal")
        replaced = self.root / "old"
        self.bin.rename(replaced)
        shutil.copy2(replaced, self.bin)
        try:
            with self.assertRaisesRegex(ValueError, "selected path changed|retained selection changed"):
                self.peer.recheck()
        finally:
            self.bin.unlink()
            replaced.rename(self.bin)


if __name__ == "__main__":
    unittest.main(verbosity=2)
