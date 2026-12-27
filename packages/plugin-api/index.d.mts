export const PLUGIN_API_VERSION: "1.0.0";
export const MANIFEST_LIMIT_BYTES: number;
export const SCHEMA_VERSION: 1;
export type Capability = "ui.contribute" | "command.register" | "snapshot.read" | "diff.read" | "worktree.read" | "repo.crossRead" | "forge.read" | "checks.read" | "draft.create" | "findings.createDraft" | "forge.comment" | "forge.approve" | "forge.merge" | "git.stage" | "git.commit" | "git.destructive" | "ai.run" | "ai.sendContext" | "http.request" | "process.launch" | "native.adapter" | "background.events" | "notification" | "storage.own";
export const CAPABILITIES: readonly Capability[];
export interface Permission { capability: Capability; scope: string }
export interface ReviewProfile { id: string; title: string; prompt: string; description?: string }
export interface DashboardItem { label: string; value: string }
export interface DashboardSection { title: string; items: DashboardItem[] }
export interface DashboardView { id: string; title: string; location: "repo.tab"; kind: "dashboard"; description?: string; sections: DashboardSection[] }
export interface Contributions { reviewProfiles?: ReviewProfile[]; views?: DashboardView[] }
export interface DeclarativeManifest {
  schemaVersion: 1; id: string; displayName: string; publisher: string; version: string;
  engines: { gitEverything: string; pluginApi: string };
  runtime: { kind: "declarative" }; activationEvents: []; permissions: Permission[];
  contributes: Contributions;
}
export interface ExtensionSummary {
  id: string; displayName: string; version: string; publisher: string;
  runtimeKind: "declarative"; enabled: boolean; builtIn: false; source: "local-directory";
  digest: string; permissions: Permission[]; contributes: Required<Contributions>;
}
export interface ExtensionList { developerMode: boolean; plugins: ExtensionSummary[] }
export function parseVersion(value: unknown): [number,number,number] | null;
export function versionSatisfies(version: unknown, range: unknown): boolean;
