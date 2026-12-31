import type {
  CapabilityConsumerDeclaration,
  CapabilityServiceDeclaration,
} from "../plugin-api/capability-manifest.mjs";
export const USER_MODE_WORLD: "giteverything:extension/user-mode-host@1.0.0";
export const USER_MODE_IMPORT: "giteverything:extension/host-operations@1.0.0";
export const USER_MODE_ABI: "user-mode-host-v1";
export function listUserModeCoreContracts(): Promise<
  CapabilityServiceDeclaration[]
>;
export const USER_MODE_PERMISSIONS: Readonly<{
  "snapshot.read": "selected-immutable-files";
  "diff.read": "selected-immutable-comparison";
  "storage.own": "own-install-provenance";
  "platform.capability": "approved-platform-contracts";
}>;
export type UserModePermission = {
  [K in keyof typeof USER_MODE_PERMISSIONS]: {
    capability: K;
    scope: (typeof USER_MODE_PERMISSIONS)[K];
  };
}[keyof typeof USER_MODE_PERMISSIONS];
export type UserModeActionSurface =
  | "form"
  | "palette"
  | "repo"
  | "mr"
  | "myWork"
  | "settings"
  | "contextMenu";
export type UserModeActionField =
  | { id: string; label: string; kind: "text" | "textarea"; maxBytes: number }
  | { id: string; label: string; kind: "boolean" }
  | {
      id: string;
      label: string;
      kind: "integer";
      minimum: number;
      maximum: number;
    }
  | { id: string; label: string; kind: "choice"; options: string[] };
export interface UserModeActionDeclaration {
  id: string;
  title: string;
  surfaces: UserModeActionSurface[];
  fields: UserModeActionField[];
  shortcut?:
    | "alt+1"
    | "alt+2"
    | "alt+3"
    | "alt+4"
    | "alt+5"
    | "alt+6"
    | "alt+7"
    | "alt+8"
    | "alt+9";
}
export interface UserModeActionContext {
  actionId: string;
  revision: string;
  input: Record<string, string | boolean | number>;
}
export interface UserModeActionView {
  title: string;
  summary: string;
  tone: "info" | "success" | "warning";
  rows: { label: string; value: string }[];
  table?: {
    columns: { id: string; title: string }[];
    rows: { id: string; cells: string[] }[];
  };
}
export function validateUserModeActionDeclarations(actions: unknown): boolean;
export function decodeUserModeActionContext(
  raw: unknown,
  action: UserModeActionDeclaration,
): UserModeActionContext | null;
export function encodeUserModeActionResult(
  action: UserModeActionDeclaration,
  revision: string,
  view: UserModeActionView,
): Uint8Array;
export interface UserModeHostManifest {
  schemaVersion: 5;
  id: string;
  publisher: string;
  displayName: string;
  version: string;
  pluginApiVersion: "1.0.0";
  runtime: {
    kind: "user-mode-wasm";
    abi: typeof USER_MODE_ABI;
    world: typeof USER_MODE_WORLD;
    entry: "component.wasm";
    componentBytes: number;
    componentSha256: string;
    imports: [typeof USER_MODE_IMPORT];
    exports: ["abi-version", "run"];
  };
  permissions: UserModePermission[];
  activationEvents: [];
  provides?: CapabilityServiceDeclaration[];
  consumes?: CapabilityConsumerDeclaration[];
  actions?: UserModeActionDeclaration[];
}
export function validateUserModeHostManifest(
  source: unknown,
  component: unknown,
): Promise<
  | {
      ok: true;
      manifest: UserModeHostManifest;
      manifestSha256: string;
      componentSha256: string;
      packageSha256: string;
      executionAuthorized: false;
    }
  | { ok: false; issues: { path: string; code: string }[] }
>;
export type HostJsonValue =
  | null
  | boolean
  | number
  | string
  | HostJsonValue[]
  | { [key: string]: HostJsonValue };
export type UserModeHostOperation =
  | { op: "context" }
  | { op: "snapshot"; selection: string; side: "base" | "head" }
  | { op: "diff"; selection: string }
  | { op: "storage-get" | "storage-delete"; schema: number; key: string }
  | { op: "storage-set"; schema: number; key: string; value: HostJsonValue }
  | {
      op: "capability-invoke";
      capabilityId: string;
      version: string;
      operation: string;
      payload: HostJsonValue;
    }
  | {
      op: "capability-subscribe";
      capabilityId: "giteverything.worktree-status";
      version: "1.0.0";
      operation: "status-changed";
      filter: null;
    }
  | { op: "capability-next" | "capability-unsubscribe"; subscription: string };
export function encodeUserModeHostOperation(
  request: UserModeHostOperation,
): Uint8Array;
