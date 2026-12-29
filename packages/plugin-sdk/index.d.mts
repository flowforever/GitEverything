import type { PluginManifest } from "../plugin-api/index.mjs";
export interface ManifestIssue { path: string; code: string }
export type ValidationResult =
  | { ok:true; manifest:PluginManifest; enableEligible:boolean }
  | { ok:false; issues:ManifestIssue[] };
export function validateManifestText(source: unknown, options: { appVersion: string }): ValidationResult;
export type { PluginManifest, HarnessDescriptorManifest, AgentAdapterDescriptor, HarnessDescriptorSummary, DeclarativeManifest, Permission, ReviewProfile, ThemeResource, DashboardView, StructuredView, ExtensionView, ViewNode, ViewRoute, PassiveViewLocation, ViewLocation, PassiveViewNode, Contributions, ExtensionSummary, ExtensionList } from "../plugin-api/index.mjs";

/** Strict JSON source duplicate/nesting check for bounded metadata. */
export function assertUniqueKeys(source: string): void;
