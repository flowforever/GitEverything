import { invoke } from "@/lib/tauri/invoke";
import {
  nativeProjectActivation,
  nativeSelectionRequest,
  type ProjectActivation,
  projectId,
} from "./native-project-contract";
import {
  decodePolyglotSnapshot,
  type PolyglotProvider,
  projectProviderIds,
} from "./polyglot-project-model";
export type ProviderScope = Readonly<{
  providerId: PolyglotProvider;
  scopeId: string;
}>;
export type PolyglotActivation = ProjectActivation &
  Readonly<{
    scopes: readonly ProviderScope[];
    goNavigation?: Readonly<{ scopeId: string; head: string }>;
  }>;
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (id: string) => {
  if (!projectId(id)) throw Error("Language project selection unavailable");
  return id;
};
export function decodePolyglotActivation(
  raw: unknown,
  expectedRepoPath: string,
  enabled: readonly PolyglotProvider[],
): PolyglotActivation | null {
  const activation = nativeProjectActivation(raw, expectedRepoPath);
  if (
    !activation ||
    !object(raw) ||
    !Array.isArray(raw.scopes) ||
    raw.scopes.length !== enabled.length ||
    enabled.length === 0
  )
    return null;
  const seen = new Set<string>();
  const ids = new Set([
    activation.registrationId,
    activation.leaseId,
    activation.worktreeId,
  ]);
  const scopes: ProviderScope[] = [];
  for (const row of raw.scopes) {
    if (
      !object(row) ||
      typeof row.providerId !== "string" ||
      !projectProviderIds.includes(row.providerId as PolyglotProvider) ||
      !enabled.includes(row.providerId as PolyglotProvider) ||
      seen.has(row.providerId) ||
      !projectId(row.scopeId) ||
      ids.has(row.scopeId)
    )
      return null;
    seen.add(row.providerId);
    ids.add(row.scopeId);
    scopes.push({
      providerId: row.providerId as PolyglotProvider,
      scopeId: row.scopeId,
    });
  }
  if (raw.goNavigation == null) return { ...activation, scopes };
  const go = raw.goNavigation;
  if (
    !object(go) ||
    !projectId(go.scopeId) ||
    typeof go.head !== "string" ||
    !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(go.head) ||
    /^0+$/.test(go.head) ||
    !scopes.some(
      (s) => s.providerId === "ge.project.go" && s.scopeId === go.scopeId,
    )
  )
    return null;
  return {
    ...activation,
    scopes,
    goNavigation: { scopeId: go.scopeId, head: go.head },
  };
}
export async function beginPolyglot(repoPath: string) {
  const value = nativeSelectionRequest(
    await invoke<unknown>("polyglot_tools_begin", {
      expectedRepoPath: repoPath,
    }),
  );
  if (!value) throw Error("Language project selection unavailable");
  return value.requestId;
}
export async function activatePolyglot(
  requestId: string,
  repoPath: string,
  enabled: readonly PolyglotProvider[],
  registrationId?: string,
) {
  const raw = await invoke<unknown>(
    registrationId ? "polyglot_tools_select" : "polyglot_tools_activate",
    {
      requestId: exact(requestId),
      ...(registrationId ? { registrationId: exact(registrationId) } : {}),
    },
  );
  const value = decodePolyglotActivation(raw, repoPath, enabled);
  if (!value) {
    const activation = nativeProjectActivation(raw, repoPath);
    if (activation)
      void retirePolyglot(activation.leaseId).catch(() => undefined);
    throw Error("Language provider scope changed");
  }
  return value;
}
export async function scanPolyglot(
  activation: PolyglotActivation,
  scope: ProviderScope,
) {
  if (!activation.scopes.includes(scope))
    throw Error("Language provider scope changed");
  const raw = await invoke<unknown>("polyglot_tools_scan", {
    leaseId: exact(activation.leaseId),
    providerId: scope.providerId,
    scopeId: exact(scope.scopeId),
  });
  if (
    !object(raw) ||
    !object(raw.identity) ||
    !projectId(raw.identity.revision)
  )
    throw Error("Language provider observation changed");
  const value = decodePolyglotSnapshot(raw, scope.providerId, {
    checkoutId: activation.registrationId,
    worktreeId: activation.worktreeId,
    generation: scope.scopeId,
    revision: raw.identity.revision,
  });
  if (!value) throw Error("Language provider observation changed");
  return value;
}
export const cancelPolyglot = (requestId: string) =>
  invoke<void>("polyglot_tools_cancel", { requestId: exact(requestId) });
export const retirePolyglot = (leaseId: string) =>
  invoke<void>("polyglot_tools_retire", { leaseId: exact(leaseId) });
