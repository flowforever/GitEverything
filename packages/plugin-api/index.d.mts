import type { ThemeResource } from "./theme-resource.mjs";
export type { ThemeResource } from "./theme-resource.mjs";
export const PLUGIN_API_VERSION: "1.0.0";
export const MANIFEST_LIMIT_BYTES: number;
export const SCHEMA_VERSION: 1;
export const HARNESS_DESCRIPTOR_SCHEMA_VERSION: 2;
export type Capability = "ui.contribute" | "command.register" | "snapshot.read" | "diff.read" | "worktree.read" | "repo.crossRead" | "forge.read" | "checks.read" | "draft.create" | "findings.createDraft" | "forge.comment" | "forge.approve" | "forge.merge" | "git.stage" | "git.commit" | "git.destructive" | "ai.run" | "ai.sendContext" | "http.request" | "process.launch" | "native.adapter" | "background.events" | "notification" | "storage.own";
export const CAPABILITIES: readonly Capability[];
export interface Permission { capability: Capability; scope: string }
export interface ReviewProfile { id: string; title: string; prompt: string; description?: string }
export interface DashboardItem { label: string; value: string }
export interface DashboardSection { title: string; items: DashboardItem[] }
export type PassiveViewLocation = "repo.changes" | "repo.history" | "repo.worktrees" | "mr.conversation" | "mr.diff" | "mr.review" | "myWork.issues";
export type ViewLocation = "repo.tab" | "myWork.queue" | PassiveViewLocation;
export interface DashboardView { id: string; title: string; location: ViewLocation; kind: "dashboard"; description?: string; sections: DashboardSection[] }
export type ViewRoute = "repo.changes" | "repo.history" | "repo.worktrees" | "myWork.mine" | "myWork.mentioned" | "myWork.watched" | "myWork.issues" | "myWork.todos";
export type ReadOnlyViewNode =
  | { type:"table"; id:string; label:string; columns:{id:string;label:string}[]; rows:{id:string;cells:string[]}[] }
  | { type:"progress"; id:string; label:string; value:number }
  | { type:"markdown"; id:string; label:string; content:string };
/** One read-only grouping level, no nested groups or host actions. */
export type StackViewNode = { type:"stack"; id:string; label:string; children:ReadOnlyViewNode[] };
export type PassiveViewNode = ReadOnlyViewNode | StackViewNode;
export type ChecklistViewNode = { type:"checklist"; id:string; label:string; items:{id:string;label:string;checked:boolean}[] };
export type ViewNode = PassiveViewNode | ChecklistViewNode | { type:"button"; id:string; label:string; commandId:ViewRoute; enabled:boolean };
type StructuredViewBase = { id:string; title:string; kind:"structured"; description?:string };
export type StructuredView = StructuredViewBase & (
  | {location:"repo.tab"|"myWork.queue"; nodes:ViewNode[]}
  | {location:PassiveViewLocation; nodes:PassiveViewNode[]}
);
export type ExtensionView = DashboardView | StructuredView;
export interface Contributions { reviewProfiles?: ReviewProfile[]; views?: ExtensionView[]; agentAdapters?: never; themes?: ThemeResource[] }
export type DeclaredHarnessCapability = "discoverExternalSessions" | "startSession" | "openExistingSession" | "readExistingSession" | "reconnectSession" | "subscribeEvents" | "editActivity" | "sendMessage" | "steerActiveRun" | "queueFollowUp" | "cancelRun" | "review" | "skills" | "usage" | "subAgentUsage";
/** A declaration only, never an available capability, pairing or grant. */
export interface AgentAdapterDescriptor {
  id: string; provider: "opencode" | "pi"; providerVersion: string;
  protocolVersion: 1; transport: "local-companion"; declaredProfileSha256: string;
  capabilities: DeclaredHarnessCapability[];
}
export interface HarnessDescriptorManifest {
  schemaVersion: 2; id: string; displayName: string; publisher: string; version: string;
  engines: { gitEverything: string; pluginApi: string };
  runtime: { kind: "declarative" }; activationEvents: []; permissions: [];
  contributes: { agentAdapters: [AgentAdapterDescriptor]; reviewProfiles?: []; views?: []; themes?: never };
}
export type PluginManifest = DeclarativeManifest | HarnessDescriptorManifest;
export interface DeclarativeManifest {
  schemaVersion: 1; id: string; displayName: string; publisher: string; version: string;
  engines: { gitEverything: string; pluginApi: string };
  runtime: { kind: "declarative" }; activationEvents: []; permissions: Permission[];
  contributes: Contributions;
}
export interface ExtensionSummary {
  id: string; displayName: string; version: string; publisher: string;
  runtimeKind: "declarative"; enabled: boolean; builtIn: false; source: "local-directory";
  digest: string; permissions: Permission[]; contributes: { reviewProfiles: ReviewProfile[]; views: ExtensionView[]; themes?: ThemeResource[] }; manifestSchemaVersion?: 1;
}
export interface HarnessDescriptorSummary {
  id: string; displayName: string; version: string; publisher: string;
  runtimeKind: "declarative"; enabled: false; builtIn: false; source: string;
  digest: string; manifestSchemaVersion: 2; descriptorConflict?: boolean; permissions: [];
  contributes: { reviewProfiles: []; views: []; agentAdapters: [AgentAdapterDescriptor] };
}
export interface ExtensionList { developerMode: boolean; plugins: ExtensionSummary[]; harnessDescriptors?: HarnessDescriptorSummary[]; harnessDescriptorRegistryAvailable?: boolean }
export function parseVersion(value: unknown): [number,number,number] | null;
export function versionSatisfies(version: unknown, range: unknown): boolean;
