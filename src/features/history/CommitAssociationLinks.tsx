import {
  type QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { applyRepoLens } from "@/lib/repo-lens/queries";
import { useUiStore } from "@/lib/stores/ui";
import { invoke } from "@/lib/tauri/invoke";
import { toastError } from "@/lib/toast";
import { historyOid } from "./diff-history-request";

type Lens = "origin" | "upstream";
type Association = {
  provider: "github" | "gitlab";
  number: number;
  url: string;
  title: string;
  state: string;
  sha: string;
  repoPath: string;
  host: string;
  project: string;
  headSha: string | null;
};
type Associations = {
  repoPath: string;
  sha: string;
  lens: Lens;
  status: "verified" | "partial" | "unavailable";
  items: Association[];
};
function exactItem(
  value: unknown,
  repoPath: string,
  sha: string,
): value is Association {
  if (!value || typeof value !== "object") return false;
  const x = value as Partial<Association>;
  if (
    x.repoPath !== repoPath ||
    x.sha !== sha ||
    (x.provider !== "github" && x.provider !== "gitlab") ||
    typeof x.number !== "number" ||
    !Number.isSafeInteger(x.number) ||
    x.number <= 0 ||
    typeof x.url !== "string" ||
    typeof x.host !== "string" ||
    typeof x.project !== "string" ||
    typeof x.title !== "string" ||
    typeof x.state !== "string" ||
    (x.headSha !== null && !historyOid(x.headSha))
  )
    return false;
  try {
    const u = new URL(x.url);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      u.host !== x.host
    )
      return false;
    const parts = x.project.split("/");
    if (
      parts.length < 2 ||
      parts.some(
        (p) =>
          !p || p === "." || p === ".." || p.includes("\\") || p.includes("%"),
      )
    )
      return false;
    const base = "/" + parts.map(encodeURIComponent).join("/");
    const suffix = x.provider === "github" ? "/pull/" : "/-/merge_requests/";
    return u.pathname === base + suffix + x.number;
  } catch {
    return false;
  }
}
export function decodeAssociations(
  value: unknown,
  repoPath: string,
  sha: string,
  lens: Lens,
): Associations {
  if (!value || typeof value !== "object")
    throw Error("Commit associations unavailable.");
  const x = value as Partial<Associations>;
  if (
    x.repoPath !== repoPath ||
    x.sha !== sha ||
    x.lens !== lens ||
    !["verified", "partial", "unavailable"].includes(x.status ?? "") ||
    !Array.isArray(x.items) ||
    x.items.length > 20 ||
    !x.items.every((item) => exactItem(item, repoPath, sha)) ||
    new Set(x.items.map((item) => item.url)).size !== x.items.length ||
    (x.status === "unavailable" && x.items.length > 0)
  )
    throw Error("Commit association identity changed.");
  return x as Associations;
}
const MAIN_ASSOCIATION_EVENT = "ge:commit-association-open";
type AssociationSelector = {
  repoPath: string;
  sha: string;
  lens: Lens;
  provider: "github" | "gitlab";
  project: string;
  number: number;
  url: string;
};
export function decodeAssociationSelector(
  value: unknown,
): AssociationSelector | null {
  if (!value || typeof value !== "object") return null;
  const x = value as Partial<AssociationSelector>;
  if (
    typeof x.repoPath !== "string" ||
    !x.repoPath ||
    x.repoPath.length > 4096 ||
    [...x.repoPath].some(
      (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127,
    ) ||
    !historyOid(x.sha) ||
    (x.lens !== "origin" && x.lens !== "upstream") ||
    (x.provider !== "github" && x.provider !== "gitlab") ||
    typeof x.project !== "string" ||
    x.project.length > 1024 ||
    typeof x.number !== "number" ||
    !Number.isSafeInteger(x.number) ||
    x.number <= 0 ||
    typeof x.url !== "string" ||
    x.url.length > 4096
  )
    return null;
  return {
    repoPath: x.repoPath,
    sha: x.sha,
    lens: x.lens,
    provider: x.provider,
    project: x.project,
    number: x.number,
    url: x.url,
  };
}
function readAssociations(repoPath: string, sha: string, lens: Lens) {
  return invoke<unknown>("forge_commit_associations", {
    repoPath,
    sha,
    lens,
  }).then((value) => decodeAssociations(value, repoPath, sha, lens));
}
function activateAssociation(
  item: Association,
  repoPath: string,
  client: QueryClient,
) {
  // Existing MR navigator re-proves actual target origin/root, or presents its
  // explicit connection dialog. Apply origin lens only on its proven checkout.
  return useUiStore.getState().activateWorkDocument(
    {
      provider: item.provider,
      host: item.host,
      repoFullName: item.project,
      number: item.number,
      title: item.title,
      url: item.url,
      repoPath,
      repoName: item.project.split("/").at(-1) ?? item.project,
    },
    undefined,
    undefined,
    {
      candidates: [],
      beforeSelect: (document) =>
        applyRepoLens(client, document.repoPath, "origin", {
          clearSelections: true,
          persist: false,
        }),
    },
  );
}
/** The detached repo's legacy path+number route loses provider/lens identity.
 * Its History link instead forwards only an exact selector, and the main
 * host obtains fresh authenticated proof before opening the existing MR Page.
 * A superseding main-window interaction cancels the pending handoff. */
export function useCommitAssociationMainHandoff() {
  const client = useQueryClient();
  useEffect(() => {
    if (!isTauri() || getCurrentWindow().label !== "main") return;
    let live = true,
      generation = 0;
    let unlisten: (() => void) | undefined;
    void listen<unknown>(MAIN_ASSOCIATION_EVENT, ({ payload }) => {
      const selector = decodeAssociationSelector(payload);
      if (!selector) return;
      const current = ++generation,
        epoch = useUiStore.getState().interactionEpoch;
      const valid = () =>
        live &&
        current === generation &&
        useUiStore.getState().interactionEpoch === epoch;
      void readAssociations(selector.repoPath, selector.sha, selector.lens)
        .then(async (response) => {
          if (!valid()) return;
          const item = response.items.find(
            (row) =>
              row.url === selector.url &&
              row.provider === selector.provider &&
              row.project === selector.project &&
              row.number === selector.number,
          );
          if (!item) throw Error("Associated review is no longer verified.");
          await activateAssociation(item, selector.repoPath, client);
          if (live && current === generation)
            void getCurrentWindow()
              .setFocus()
              .catch(() => undefined);
        })
        .catch((error) => {
          if (valid()) toastError(error);
        });
    })
      .then((off) => {
        if (live) unlisten = off;
        else off();
      })
      .catch(toastError);
    return () => {
      live = false;
      unlisten?.();
    };
  }, [client]);
}
/** Read-only association evidence from the exact authenticated provider scope.
 * No inference from commit subjects, URL guesses, or numeric MR IDs alone. */
export function CommitAssociationLinks({
  repoPath,
  commit,
  lens = "origin",
  active = true,
  onOpen,
}: {
  repoPath: string;
  commit: string;
  lens?: Lens;
  active?: boolean;
  onOpen?: () => void;
}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["repo", repoPath, "commit-associations", commit, lens],
    queryFn: () => readAssociations(repoPath, commit, lens),
    enabled: active && historyOid(commit),
    retry: false,
    networkMode: "always",
  });
  if (!active || !historyOid(commit)) return null;
  if (query.isPending || query.isFetching)
    return (
      <p role="status" className="text-xs text-muted-foreground">
        Checking associated merge requests…
      </p>
    );
  if (
    query.isError ||
    query.isPlaceholderData ||
    !query.data ||
    query.data.status === "unavailable"
  )
    return (
      <p role="status" className="text-xs text-muted-foreground">
        Associated merge requests unavailable.
      </p>
    );
  return (
    <div className="min-w-0 space-y-1" data-commit-associations="">
      {query.data.items.length === 0 && query.data.status === "verified" ? (
        <p className="text-xs text-muted-foreground">
          No verified associated review found.
        </p>
      ) : null}
      {query.data.status === "partial" ? (
        <p role="status" className="text-xs text-muted-foreground">
          Association results are incomplete.
        </p>
      ) : null}
      {query.data.items.map((item) => (
        <Button
          key={item.url}
          variant="ghost"
          size="xs"
          className="h-auto max-w-full justify-start whitespace-normal text-left"
          onClick={() => {
            onOpen?.();
            if (isTauri() && getCurrentWindow().label !== "main") {
              const selector: AssociationSelector = {
                repoPath,
                sha: commit,
                lens,
                provider: item.provider,
                project: item.project,
                number: item.number,
                url: item.url,
              };
              void emitTo(
                { kind: "WebviewWindow", label: "main" },
                MAIN_ASSOCIATION_EVENT,
                selector,
              ).catch(toastError);
              return;
            }
            void activateAssociation(item, repoPath, queryClient);
          }}
        >
          {item.provider === "gitlab" ? "!" : "#"}
          {item.number} · {item.title} · {item.state}
        </Button>
      ))}
    </div>
  );
}
