/** TypeScript developer smoke: installed declarations, no native authority. */
import { validateManifestText, type DeclarativeManifest } from "@giteverything/plugin-sdk";
import type { DeclarativeManifest as ApiManifest } from "@giteverything/plugin-api";
import { createCapabilityClient, type CapabilityClient, type CapabilityHostTransport } from "@giteverything/plugin-sdk/capability-services";
import { encodeUserModeHostOperation, validateUserModeHostManifest, type UserModeHostOperation, type UserModeHostManifest, validateUserModeActionDeclarations, decodeUserModeActionContext, encodeUserModeActionResult, type UserModeActionDeclaration, type UserModeActionContext, type UserModeActionView } from "@giteverything/plugin-sdk/user-mode-host";
const operation: UserModeHostOperation = { op: "context" };
const bytes: Uint8Array = encodeUserModeHostOperation(operation);
const host: CapabilityHostTransport = {
  async discover() { return { status: "unavailable", reason: "inactive" }; },
  async invoke() { throw new Error("No native authority"); },
  async subscribe() { throw new Error("No native authority"); },
};
const client: CapabilityClient = createCapabilityClient(host, []);
// @ts-expect-error a consumer must not select an arbitrary provider ID
client.discover("example.read", "1.0.0", "foreign");
const parse = (raw: string, data: Uint8Array) => validateUserModeHostManifest(raw, data);
const declared = (manifest: UserModeHostManifest) => manifest.runtime.world;
const declarative = (manifest: DeclarativeManifest): ApiManifest => manifest;
validateManifestText("{}", { appVersion: "0.15.0" });
// @ts-expect-error raw executable launch is not an allowed Host request
const forbidden: UserModeHostOperation = { op: "process-launch", path: "/foreign" };
void bytes; void parse; void declared; void declarative; void forbidden;

// Installed typed action declarations, not an execution grant.
const action: UserModeActionDeclaration = { id: "inspect", title: "Inspect", surfaces: ["form", "palette"], fields: [{id: "count", label: "Count", kind: "integer", minimum: 1, maximum: 4}], shortcut: "alt+1" };
const actionValid: boolean = validateUserModeActionDeclarations([action]);
const context: UserModeActionContext | null = decodeUserModeActionContext(new Uint8Array(), action);
const view: UserModeActionView = { title: "Result", summary: "Synthetic", tone: "info", rows: [{label: "Count", value: "2"}] };
const result: Uint8Array = encodeUserModeActionResult(action, "a".repeat(40), view);
// @ts-expect-error old modifier aliases are not supported local symbolic shortcuts
const oldShortcut: UserModeActionDeclaration = { ...action, shortcut: "alt+shift+1" };
void actionValid; void context; void result; void oldShortcut;
