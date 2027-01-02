import { invoke } from "@/lib/tauri/invoke";
import type { PolyglotActivation, ProviderScope } from "./native-polyglot-api";
import { projectId } from "./native-project-contract";

export type LspPosition = Readonly<{ line: number; character: number }>;
export type LiveGoNavigation = LspPosition &
  Readonly<{
    path: string;
    requestId: string;
    head: string;
    sourceDigest: string;
    kind: "definition" | "references";
  }>;
export type LspLocation = Readonly<{
  path: string;
  sourceDigest: string;
  range: Readonly<{ start: LspPosition; end: LspPosition }>;
}>;
export type LspNavigationResult = Readonly<{
  locations: readonly LspLocation[];
  partial: boolean;
}>;
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const digest = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const commit = (v: unknown): v is string =>
  typeof v === "string" &&
  /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(v) &&
  !/^0+$/.test(v);
const path = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length <= 2048 &&
  v.endsWith(".go") &&
  v.split("/").length <= 128 &&
  v.split("/").every(
    (s) =>
      s.length > 0 &&
      s.length <= 255 &&
      s !== "." &&
      s !== ".." &&
      s.toLowerCase() !== ".git" &&
      !/[\\:%?#]/.test(s) &&
      !Array.from(s).some((c) => {
        const code = c.charCodeAt(0);
        return code < 32 || (code >= 127 && code <= 159);
      }),
  );
const coordinate = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 262144;
const pos = (v: unknown): v is LspPosition =>
  object(v) && coordinate(v.line) && coordinate(v.character);
export function decodeLspNavigation(
  raw: unknown,
  activation: PolyglotActivation,
  scope: ProviderScope,
  request: LiveGoNavigation,
): LspNavigationResult | null {
  if (
    !object(raw) ||
    raw.requestId !== request.requestId ||
    raw.leaseId !== activation.leaseId ||
    raw.scopeId !== scope.scopeId ||
    raw.providerId !== "ge.project.go" ||
    raw.head !== request.head ||
    raw.path !== request.path ||
    raw.sourceDigest !== request.sourceDigest ||
    typeof raw.partial !== "boolean" ||
    !Array.isArray(raw.locations) ||
    raw.locations.length > 100
  )
    return null;
  const locations: LspLocation[] = [];
  for (const v of raw.locations) {
    if (
      !object(v) ||
      !path(v.path) ||
      !digest(v.sourceDigest) ||
      !object(v.range) ||
      !pos(v.range.start) ||
      !pos(v.range.end) ||
      v.range.start.line > v.range.end.line ||
      (v.range.start.line === v.range.end.line &&
        v.range.start.character > v.range.end.character)
    )
      return null;
    locations.push({
      path: v.path,
      sourceDigest: v.sourceDigest,
      range: { start: v.range.start, end: v.range.end },
    });
  }
  return {
    locations,
    partial:
      raw.partial || request.kind === "references" || locations.length === 0,
  };
}
/** Explicit click only. Caller must prove this is the selected live checkout,
 * not a historical/external revision, and retire results on view change. Before
 * opening a destination, re-read and match its exact sourceDigest. */
export async function navigateLiveGo(
  activation: PolyglotActivation,
  scope: ProviderScope,
  request: LiveGoNavigation,
): Promise<LspNavigationResult> {
  if (
    !activation.scopes.includes(scope) ||
    scope.providerId !== "ge.project.go" ||
    activation.goNavigation?.scopeId !== scope.scopeId ||
    activation.goNavigation.head !== request.head ||
    !projectId(request.requestId) ||
    !path(request.path) ||
    !commit(request.head) ||
    !digest(request.sourceDigest) ||
    !pos(request) ||
    (request.kind !== "definition" && request.kind !== "references")
  )
    throw Error("Live Go source unavailable");
  const raw = await invoke<unknown>("polyglot_tools_navigate", {
    leaseId: activation.leaseId,
    scopeId: scope.scopeId,
    request,
  });
  const value = decodeLspNavigation(raw, activation, scope, request);
  if (!value) throw Error("Language source observation changed");
  return value;
}

export async function cancelLiveGo(
  activation: PolyglotActivation,
  scope: ProviderScope,
  requestId: string,
) {
  if (
    !activation.scopes.includes(scope) ||
    scope.providerId !== "ge.project.go" ||
    !projectId(requestId)
  )
    return;
  await invoke<void>("polyglot_tools_cancel_navigation", {
    leaseId: activation.leaseId,
    scopeId: scope.scopeId,
    requestId,
  });
}

export async function readLiveGoTarget(
  activation: PolyglotActivation,
  scope: ProviderScope,
  request: LiveGoNavigation,
  target: LspLocation,
  targetIndex: number,
): Promise<string> {
  if (
    !activation.scopes.includes(scope) ||
    scope.providerId !== "ge.project.go" ||
    activation.goNavigation?.scopeId !== scope.scopeId ||
    activation.goNavigation.head !== request.head ||
    !projectId(request.requestId) ||
    !Number.isInteger(targetIndex) ||
    targetIndex < 0 ||
    targetIndex >= 100
  )
    throw Error("Language destination unavailable");
  const raw = await invoke<unknown>("polyglot_tools_read_navigation_target", {
    leaseId: activation.leaseId,
    scopeId: scope.scopeId,
    requestId: request.requestId,
    targetIndex,
  });
  if (
    !object(raw) ||
    raw.leaseId !== activation.leaseId ||
    raw.scopeId !== scope.scopeId ||
    raw.requestId !== request.requestId ||
    raw.targetIndex !== targetIndex ||
    raw.head !== request.head ||
    !object(raw.target) ||
    raw.target.path !== target.path ||
    raw.target.sourceDigest !== target.sourceDigest ||
    !object(raw.target.range) ||
    !pos(raw.target.range.start) ||
    !pos(raw.target.range.end) ||
    raw.target.range.start.line !== target.range.start.line ||
    raw.target.range.start.character !== target.range.start.character ||
    raw.target.range.end.line !== target.range.end.line ||
    raw.target.range.end.character !== target.range.end.character ||
    typeof raw.text !== "string" ||
    raw.text.length > 256 * 1024 ||
    !globalThis.crypto?.subtle
  )
    throw Error("Language destination changed");
  const bytes = new TextEncoder().encode(raw.text);
  if (bytes.length > 256 * 1024) throw Error("Language destination too large");
  const actual = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
  if (actual !== target.sourceDigest)
    throw Error("Language destination changed");
  return raw.text;
}
