import type { ForgeProvider } from "@/lib/git/types/forge";
import type { MyWorkItem } from "@/lib/git/types/forge-repos";
import type { PrSection } from "@/lib/pulls/pr-section";
import type { UiState } from "@/lib/stores/ui";

export interface MrDocument {
  /** Origin provider from the exact authenticated work item. Legacy tabs derive it from their canonical URL. */
  provider?: ForgeProvider;
  host: string;
  repoFullName: string;
  number: number;
  title: string;
  repoPath: string;
  repoName: string;
  url?: string;
  section?: PrSection;
  selectedPath?: string | null;
  /** Exact immutable comparison of the selected file (session handoff only). */
  selectedRevisionStamp?: string | null;
  selectedCommitOid?: string | null;
}

export interface WorkDocuments {
  documents: MrDocument[];
  repositories?: RepositoryDocument[];
  order?: string[];
  activeId: string | null;
}

const REPOSITORY_VIEW_FIELDS = [
  "repoTab",
  "compareBranch",
  "selectedPr",
  "selectedIssue",
  "selectedDiscussion",
  "selectedRunId",
  "selectedFinding",
  "findingsLimits",
  "selectedTag",
  "selectedTodo",
  "selectedFile",
  "selectedCommitHash",
  "compareCommitHash",
  "navHistory",
] as const;

export type RepositoryDocumentView = Pick<
  UiState,
  (typeof REPOSITORY_VIEW_FIELDS)[number]
>;

export interface RepositorySourceSnapshot {
  commit: string;
  path: string;
  line: number;
  column: number;
  label: string;
}

export interface RepositoryDocument {
  repoPath: string;
  repoName: string;
  viewState?: RepositoryDocumentView;
  sourceSnapshot?: RepositorySourceSnapshot;
  /** Verified remote identity; null means no origin, undefined means not read yet. */
  originKey?: string | null;
}

export type WorkDocumentTab =
  | { kind: "mr"; id: string; document: MrDocument }
  | { kind: "repository"; id: string; document: RepositoryDocument };

export const documentId = (
  doc: Pick<MrDocument, "host" | "repoFullName" | "number">,
) => JSON.stringify([doc.host.toLowerCase(), doc.repoFullName, doc.number]);

export const repositoryDocumentId = (
  document: Pick<RepositoryDocument, "repoPath" | "sourceSnapshot">,
) => {
  // POSIX checkout paths keep their case. Windows drive and UNC roots accept
  // both separators and compare case-insensitively.
  const windows = /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(document.repoPath);
  const path = windows
    ? document.repoPath.replace(/\\/g, "/").toLowerCase()
    : document.repoPath;
  const normalized = path.replace(/\/+$/, "");
  return document.sourceSnapshot
    ? JSON.stringify([
        "repository-source",
        normalized,
        document.sourceSnapshot.commit,
        document.sourceSnapshot.path,
      ])
    : JSON.stringify(["repository", normalized]);
};

/** Full remote authority and project path, never the checkout or display name. */
export function remoteGroupKey(authority: string, path: string): string | null {
  return authority && path
    ? JSON.stringify(["remote", authority.toLowerCase(), path])
    : null;
}

export function workDocumentTabs(state: WorkDocuments): WorkDocumentTab[] {
  const byId = new Map<string, WorkDocumentTab>();
  for (const document of state.documents) {
    const id = documentId(document);
    byId.set(id, { kind: "mr", id, document });
  }
  for (const document of state.repositories ?? []) {
    const id = repositoryDocumentId(document);
    byId.set(id, { kind: "repository", id, document });
  }
  const ordered: WorkDocumentTab[] = [];
  for (const id of state.order ?? []) {
    const tab = byId.get(id);
    if (tab) {
      ordered.push(tab);
      byId.delete(id);
    }
  }
  const groups = new Map<string, WorkDocumentTab[]>();
  const mrKey = (doc: MrDocument) => remoteGroupKey(doc.host, doc.repoFullName);
  for (const tab of [...ordered, ...byId.values()]) {
    let key: string | null | undefined;
    if (tab.kind === "mr") {
      key = mrKey(tab.document);
    } else {
      key = tab.document.originKey;
      if (key === undefined) {
        // Until the origin query returns, an unambiguous exact checkout
        // can already associate the local tab with its MR.
        const checkoutId = repositoryDocumentId({
          repoPath: tab.document.repoPath,
        });
        const candidates = new Set(
          state.documents
            .filter(
              (doc) =>
                repositoryDocumentId({ repoPath: doc.repoPath }) === checkoutId,
            )
            .map(mrKey),
        );
        if (candidates.size === 1) key = candidates.values().next().value;
      }
    }
    const group = key ?? tab.id;
    const entries = groups.get(group) ?? [];
    entries.push(tab);
    groups.set(group, entries);
  }
  // First appearance determines group order. Keep the existing order within
  // each kind, while putting repository tabs before their reviews.
  return [...groups.values()].flatMap((entries) => [
    ...entries.filter((tab) => tab.kind === "repository"),
    ...entries.filter((tab) => tab.kind === "mr"),
  ]);
}

export function focusedRepositorySource(
  state: Pick<
    UiState,
    "workDocuments" | "repositorySourceFocus" | "interactionEpoch"
  >,
) {
  const focus = state.repositorySourceFocus;
  if (!focus || focus.epoch !== state.interactionEpoch) return null;
  return (
    state.workDocuments.repositories?.find(
      (doc) => doc.sourceSnapshot && repositoryDocumentId(doc) === focus.id,
    ) ?? null
  );
}

export function focusedRepositoryDocument(
  state: Pick<UiState, "view" | "repoPath" | "workDocuments">,
): string | null {
  if (state.view !== "repo" || state.repoPath === null) return null;
  const document = state.workDocuments.repositories?.find(
    (entry) => repositoryDocumentId(entry) === state.workDocuments.activeId,
  );
  return document &&
    repositoryDocumentId(document) ===
      repositoryDocumentId({ repoPath: state.repoPath })
    ? state.workDocuments.activeId
    : null;
}

export function rememberRepositoryDocument(state: UiState): WorkDocuments {
  const id = focusedRepositoryDocument(state);
  if (id === null) return state.workDocuments;
  const repository = state.workDocuments.repositories?.find(
    (document) => repositoryDocumentId(document) === id,
  );
  if (
    !repository ||
    (repository.viewState &&
      REPOSITORY_VIEW_FIELDS.every(
        (field) => repository.viewState?.[field] === state[field],
      ))
  )
    return state.workDocuments;
  const viewState = Object.fromEntries(
    REPOSITORY_VIEW_FIELDS.map((field) => [field, state[field]]),
  ) as RepositoryDocumentView;
  return {
    ...state.workDocuments,
    repositories: state.workDocuments.repositories?.map((document) =>
      repositoryDocumentId(document) === id
        ? { ...document, viewState }
        : document,
    ),
  };
}

export function openRepositoryDocument(
  state: WorkDocuments,
  document: RepositoryDocument,
): WorkDocuments {
  const id = repositoryDocumentId(document);
  const repositories = state.repositories ?? [];
  const found = repositories.some(
    (entry) => repositoryDocumentId(entry) === id,
  );
  const order = workDocumentTabs(state).map((tab) => tab.id);
  return {
    ...state,
    repositories: found
      ? repositories.map((entry) =>
          repositoryDocumentId(entry) === id
            ? { ...entry, ...document }
            : entry,
        )
      : [...repositories, document],
    order: found ? order : [...order, id],
    activeId: id,
  };
}

/** A connection request can be opened by a link that has no tab yet. Only
 * an existing document with the exact remote identity is a closeable tab. */
export function pendingWorkDocumentConnectionId(
  state: Pick<UiState, "workDocumentConnection" | "workDocuments">,
): string | null {
  const connection = state.workDocumentConnection;
  if (!connection) return null;
  const id = documentId(connection.document);
  return state.workDocuments.documents.some((doc) => documentId(doc) === id)
    ? id
    : null;
}

export function focusedWorkDocument(
  state: Pick<
    UiState,
    "view" | "repoTab" | "selectedPr" | "repoPath" | "workDocuments"
  >,
): string | null {
  if (
    state.view !== "repo" ||
    state.repoTab !== "pulls" ||
    state.selectedPr?.kind !== "remote"
  )
    return null;
  const document = state.workDocuments.documents.find(
    (entry) => documentId(entry) === state.workDocuments.activeId,
  );
  return document &&
    document.repoPath === state.repoPath &&
    String(document.number) === state.selectedPr.id
    ? state.workDocuments.activeId
    : null;
}

/** Legacy no-URL documents were only produced by the GitLab review opener.
 * A document with a URL must prove its identity and its known provider route;
 * never classify an unknown route using the checkout's own provider. */
export function workItemFromDocument(doc: MrDocument): MyWorkItem | null {
  try {
    const parts = doc.repoFullName.split("/");
    if (
      !Number.isSafeInteger(doc.number) ||
      doc.number <= 0 ||
      parts.length < 2 ||
      parts.some(
        (part) => !part || part === "." || part === ".." || /[\\\0]/.test(part),
      )
    )
      return null;
    if (!doc.url && doc.provider && doc.provider !== "gitlab") return null;
    const url = new URL(
      doc.url ??
        `https://${doc.host}/${parts.map(encodeURIComponent).join("/")}/-/merge_requests/${doc.number}`,
    );
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      ![url.host, url.hostname].some(
        (host) => host.toLowerCase() === doc.host.toLowerCase(),
      )
    )
      return null;
    const route = url.pathname.match(
      /^\/(.+?)\/(-\/merge_requests|pull|pull-requests)\/([1-9]\d*)\/?$/,
    );
    if (!route || Number(route[3]) !== doc.number) return null;
    const provider: ForgeProvider =
      route[2] === "pull"
        ? "github"
        : route[2] === "pull-requests"
          ? "bitbucket"
          : "gitlab";
    if (
      (doc.provider && doc.provider !== provider) ||
      (!doc.url && provider !== "gitlab")
    )
      return null;
    const routeParts = route[1].split("/").map(decodeURIComponent);
    if (
      routeParts.length !== parts.length ||
      (provider !== "gitlab" && routeParts.length !== 2) ||
      routeParts.some(
        (part, index) => part.toLowerCase() !== parts[index].toLowerCase(),
      )
    )
      return null;
    return {
      provider,
      host: url.hostname,
      number: doc.number,
      title: doc.title,
      repoFullName: doc.repoFullName,
      repoName: parts.at(-1) ?? doc.repoName,
      repoOwner: parts.at(-2) ?? "",
      isPullRequest: true,
      isDraft: false,
      updatedAt: "",
      url: url.href,
    };
  } catch {
    return null;
  }
}

/** The tab ID is not sufficient authentication of a newly clicked provider row:
 * legacy IDs sometimes omitted the web port. Prove the same route and provider
 * before delegating to an existing tab's local identity. */
export function workDocumentMatchesItem(
  doc: MrDocument,
  item: MyWorkItem,
): boolean {
  const known = workItemFromDocument(doc);
  if (!known) return false;
  try {
    return (
      known.provider === item.provider &&
      known.number === item.number &&
      known.host.toLowerCase() === item.host.toLowerCase() &&
      new URL(known.url).host.toLowerCase() ===
        new URL(item.url).host.toLowerCase() &&
      known.repoFullName.toLowerCase() === item.repoFullName.toLowerCase()
    );
  } catch {
    return false;
  }
}

export function openDocument(
  state: WorkDocuments,
  doc: MrDocument,
): WorkDocuments {
  const id = documentId(doc);
  const found = state.documents.some((d) => documentId(d) === id);
  return {
    ...state,
    activeId: id,
    documents: found
      ? state.documents.map((d) =>
          documentId(d) === id ? { ...d, ...doc } : d,
        )
      : [...state.documents, doc],
    ...(state.order
      ? {
          order: found
            ? state.order
            : [...workDocumentTabs(state).map((tab) => tab.id), id],
        }
      : {}),
  };
}

export function closeDocument(state: WorkDocuments, id: string): WorkDocuments {
  const tabs = workDocumentTabs(state);
  const index = tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return state;
  const remaining = tabs.filter((tab) => tab.id !== id);
  const documents = state.documents.filter((d) => documentId(d) !== id);
  return {
    ...state,
    documents,
    ...(state.repositories
      ? {
          repositories: state.repositories.filter(
            (document) => repositoryDocumentId(document) !== id,
          ),
        }
      : {}),
    ...(state.order ? { order: remaining.map((tab) => tab.id) } : {}),
    activeId:
      state.activeId !== id
        ? state.activeId
        : remaining.length
          ? remaining[Math.min(index, remaining.length - 1)].id
          : null,
  };
}
