# Host-owned agent provider selection

`ge.agent-providers` is the fixed built-in host contribution for choosing
the existing Core CLI kinds: Claude, Codex, GitHub Copilot and opencode.
The settings heal's dependency-free ID tuple determines the exact allowed
kind and display order. The host resolver owns immutable profile labels,
provider/kind mapping, default/Auto policy, and selected model/effort defaults.

The ordinary AgentPicker is shared by Session, MR Chat, Plan, Research and
ensemble runs. It now consumes this contribution's exact choice rows.
Settings' default harness and compact Research/Session/Chat labels use the
same map. The existing `lib/ai/agent` public helper imports remain compatible:
the Core maps/resolves existing review and chat CLI selection through the
fixed contribution. Existing conversations retain their recorded agent,
model and effort; a new conversation selects the explicit valid default,
else follows an existing CLI provider, else Claude. Auto remains an absent
setting, not a persisted extra provider. Invalid selection data cannot add
an adapter; Settings rejects unknown choice values.

No manifest, external installed extension, plugin registration callback,
provider URL, executable argument, credential or tool permission can add a
provider entry or invoke a process through this selection surface. The
existing native probe/model list, review/session start, permission,
cancellation, resume and optional observation routes are unchanged.
Existing opencode CLI integration is not the proposed external plugin
transport. This contribution does not activate the still-closed external
Harness or imply provider/version/account verification.

No new commands, native APIs, reviewed permissions, model discovery,
or background tasks are introduced. Choosing a provider is UI state only;
the existing Core user action and authentication boundary remain responsible
for any actual run. External OpenCode/Pi/Python adapters still require their
separately verified transport, identity, capability approval, and applicable
OS confinement.
