import type { PluginManifest } from "../plugin-api/index.mjs";
export type SourceSpec =
  | { kind:"github-directory"; owner:string; repo:string; ref:string|null; directory:string }
  | { kind:"github-asset"; owner:string; repo:string; tag:string; asset:string }
  | { kind:"npm"; name:string; selector:string };
export interface SourceTransportRequest {
  url:string; accept:string; maxBytes:number; redirectHosts:string[];
}
export type SourceTransport = (request:SourceTransportRequest)=>Promise<Uint8Array>;
interface CommonSourceLock {
  schemaVersion:1; canonicalURL:string; signatureState:"unverified";
  pluginId:string; publisher:string; pluginVersion:string;
  pluginApiVersion:string; packageDigest:string; integrity:string;
}
export type SourceLock =
  | CommonSourceLock & {kind:"github-directory"; resolvedCommit:string; integrityAlgorithm:"sha256-package"}
  | CommonSourceLock & {kind:"github-asset"; observedTagCommit:string; releaseId:number; assetId:number; archiveSha256:string; integrityAlgorithm:"sha256-asset"}
  | CommonSourceLock & {kind:"npm"; packageName:string; resolvedVersion:string; archiveSha256:string; integrityAlgorithm:"sha512-tarball"};
export interface PackagePreview {
  sourceLock:SourceLock; lockDigest:string; manifest:PluginManifest;
  enableEligible:boolean; files:Record<string,Uint8Array>;
}
export function parsePluginSource(input:string):SourceSpec;
export function createCredentialFreeTransport(fetchFn?:typeof fetch):SourceTransport;
export function acquirePluginPreview(input:string,options:{appVersion:string; transport?:SourceTransport}):Promise<PackagePreview>;
export function verifyPreviewConsent(preview:PackagePreview,options:{approved:boolean; expectedLockDigest:string; expectedPackageDigest:string}):{sourceLock:SourceLock;files:Record<string,Uint8Array>};
export interface ArchiveEntry {name:string;isDir:boolean;data:Uint8Array}
export function readTgz(input:Uint8Array):ArchiveEntry[];
export function readGepluginZip(input:Uint8Array):ArchiveEntry[];

/** Exact descriptor byte digest for offline publisher tooling only, never host authority. */
export function inspectLocalHarnessPackage(files: Record<string, import("node:buffer").Buffer>, options: {appVersion:string}): {manifest: import("../plugin-api/index.mjs").HarnessDescriptorManifest; packageDigest:string; enableEligible:false; authority:false};
