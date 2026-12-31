# Closed private external Harness peer profile

A provider mapping or a selected executable does not establish an external
provider session or identity. This native transport experiment is deliberately
closed in release. Only synthetic host-created IPv4 loopback endpoints and
test-only key pins are used; no provider discovery, existing server probing,
credentials, third-party connection, arbitrary process or command.

The peer contract reuses the native Harness request/response frames and host
session state. It pins provider family, exact adapter version/profile ID,
protocol 1, exact ordered fixture capabilities, and adapter/account/connection/
repo/Worktree/generation/session identity. The offer and a fresh host and peer
nonce enter a domain-separated transcript SHA-256. Challenge and confirmation
use distinct HMAC-SHA256 purposes. The authenticated data frame binds transcript,
direction, exact per-direction sequence, length and complete original framed
body. It refuses nonce reflection, wrong keys, version/capability/scope
substitution, replay, skipped sequence, trailing body bytes, overflow,
EOF and stalled transport. Native fixture sockets use an absolute wall deadline,
not a per-read-only timeout.

Frame format (all integers big-endian):

- inner frame: u32 JSON byte-length + bounded UTF8 JSON
- outer frame: u32 complete-inner-frame length, u64 sequence, 32-byte tag,
  complete inner frame
- HMAC input: ASCII `GitEverything Harness Peer Frame V1` + NUL,
  transcript SHA256 bytes, direction byte (1 host to peer, 2 peer to host),
  u64 sequence, u32 inner frame length, complete inner frame

Fixture vector: key 32 bytes 0x11, transcript 32 bytes 0x22, direction 1,
sequence 1, inner JSON `{"fixture":true}`. HMAC:
`ef3ed9acea5f882e421ef7a3059f2e1e2c90359db70b99877c73781166937638`.

A cancel receipt never establishes terminal cancellation; validated terminal
evidence is separate. An unknown provider, unsupported capability, unverified
session, disconnected peer, or bad authentication is not silently upgraded.
This fixture only supports subscribe/send/cancel and explicit shutdown.

**No production authority:** the pin has an uninhabited release field, no
native socket/endpoint constructor outside tests, no real provider version or
account verification, no launch permission, no credential transfer and no
runtime activation. HMAC authenticates fixture messages; it does not encrypt
them, prove the remote process, or protect a real user prompt from local
traffic disclosure. A production transport must independently prove the
authenticated selected peer/process/account and session identity, secure
confidential channel and key lifecycle, explicit installed capability/consent,
generation binding, bounded shutdown, revocation and OS confinement where
appropriate. Do not expose this fixture over TCP as a real service.
