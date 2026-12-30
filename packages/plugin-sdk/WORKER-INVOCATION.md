# Isolated Worker invocation contract, version 1

`@giteverything/plugin-sdk/worker-invocation` exposes a typed read-only
availability decoder and fixed bounded ABI metadata. The Preview has the
native local main-window command `preview_worker_invocation_availability`
with no input. It returns **unavailable** and precise missing production
authorities. No plugin/renderer can pass a path, executable, arbitrary
transform payload, target, credentials, owner signature, or consent flag.
There is no successful invocation API in this build; an availability object
is not authority. The private package is not published to npm.

The host-side native broker owns its immutable executable registry and one
physical confirmation slot. An invocation uses the independently prepared
native checkout's immutable HEAD only. The input is fixed UTF-8
`ge-worker-head-v1\n<full-head>\n`, at most 64 KiB. The native target is
rechecked before and after the dialog, at signature acceptance and
preflight. The signed installed deployment and independent owner lease
must be verified before the dialog is even shown. The exact role-bound
release and owner generations, package/component identity, input hash,
registry epoch/incarnation and deadline are retained. The actual native
callback alone is insufficient: signature verification, OS confinement,
resource control and independently verified result publication remain
separate gates. Cancelling, expiring, closing or replacing the native
window cannot approve a successor or reopen another physical dialog
before the old callback closes. A successful approval cannot launch the
current Worker, because production signer/resource/owner provisioning
is not present.

The fixed Worker ABI is 1.0.0. Maximum input/output is 65,536 bytes;
execution deadline is at most 10,000 milliseconds. A future complete
native transport must retain cancellation/reaping ownership, not expose
raw Worker bytes as UI, and continue denying all imports/network or host
filesystem access. A signed deployment, platform compartment and durable
high-water/owner issuer are real deployment prerequisites; standalone
fixture tests, SDK code and technical kernel probes do not replace them.
