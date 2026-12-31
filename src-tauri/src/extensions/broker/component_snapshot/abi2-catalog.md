# Signed ABI2 package compatibility (native-only)

The existing schema 2 / ABI 1.0.0 zero-import package, disabled quarantine,
signed deployment, owner consent, and GEWASM1Q/R protocol remain unchanged.
ABI2 uses schema 3, exact plugin API 1.0.0, explicit ABI 2.0.0 and
`giteverything:extension/authorized-transform@1.0.0`. The only declared import
is `giteverything:extension/authorized-snapshot@1.0.0`; exports are exactly
`abi-version` then `run`, and permissions and activation events remain empty.
The actual Worker independently validates component types and the single
authorized snapshot operation. Header validation is not executable validation.

A native protected policy requires an independently provisioned ABI2
catalog signer distinct from the legacy catalog signer, owner signer and
Worker signer. No package, developer mode, renderer or environment may
supply policy. The ABI2 signature domain and package digest domain are
distinct. The detached Ed25519 signature covers the exact bounded raw
catalog record framing, manifest/package/component/source-lock digests,
source kind, source locator/material digests, plugin/publisher/version/API,
App source/bundle, and explicit Worker ABI2 GEWASM2Q/R compatibility plus
its exact independently verified held release receipt, signer and binary.
A legacy deployment receipt alone is insufficient: the separate ABI2
compatibility attestation must authorize the exact held binary and protocol.
Strict unknown fields and exact source lock/manifest schemas reject fallback.

Successful authentication returns a separate immutable inactive native
type. It cannot convert to legacy VerifiedExecutable or issue execution;
it rechecks the same held Worker (including native nonce), protected policy
and immutable byte digests. Actual protected policy provisioning remains
unavailable and production fails closed. Raw component, catalog payload,
snapshot and worker output are never sent to the renderer.

Before a real plugin may execute, the separately provisioned release signer
must publish an actual tested ABI2-compatible Worker and exact compatibility
catalog, the native owner must explicitly approve the bounded snapshot
purpose and exact current registry/context/lease, and protected platform
installation/launcher isolation, resource cleanup and owner output
publication must be authenticated. Existing private ABI2 transport and
runtime fixtures implement the data/guest boundaries but do not establish
that authority. Public extension acquisition and Developer Mode inspection
remain ABI1-only; do not silently enable an ABI2 package via an old path.
