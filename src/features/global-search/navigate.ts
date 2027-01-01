import type { QueryClient } from "@tanstack/react-query";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "sonner";
import { type ExtensionState, extensionKey } from "@/features/extensions/api";
import { proveWorkRepoCheckout } from "@/features/mywork/work-repo-checkout";
import {
  repoSearchKey,
  validateRepoSearchMatch,
} from "@/features/repository/repo-keyword-search";
import { claimRepoOpen } from "@/features/repository/useOpenRepoByPath";
import { selectSession } from "@/features/sessions/agentSelect";
import { useSessionsStore } from "@/features/sessions/store";
import { recordDiagnostic } from "@/lib/diagnostics";
import {
  forgeIssueView,
  forgePrView,
  forgeStatus,
  gitStatus,
  validateRepo,
} from "@/lib/git/api";
import { gitCodeSourceCommit } from "@/lib/git/api/pr-snapshot";
import { listUserWorktrees } from "@/lib/git/worktree";
import { applyRepoLens } from "@/lib/repo-lens/queries";
import type { AppSettings, RecentRepo } from "@/lib/settings/api";
import { settingsKeys } from "@/lib/settings/queries";
import { type RepoTab, useUiStore } from "@/lib/stores/ui";
import { documentId, repositoryDocumentId } from "@/lib/stores/work-documents";
import {
  openSearchHelp,
  openSearchSetting,
  requestSearchSessionTurn,
  searchTurnMatches,
} from "./deep-links";
import { requestGlobalDiffLanding } from "./diff-landing";
import type { SearchDestination } from "./results";

export async function navigateSearch(
  client: QueryClient,
  target: SearchDestination,
) {
  recordDiagnostic("global_search_navigation_started");
  let requested = false;
  const ui = useUiStore.getState();
  const settings = client.getQueryData<AppSettings>(settingsKeys.settings);
  const scoped: RecentRepo[] = [
    ...(settings?.recentRepos ?? []),
    ...(ui.workDocuments.repositories ?? [])
      .filter((doc) => !doc.sourceSnapshot)
      .map((doc) => ({
        path: doc.repoPath,
        name: doc.repoName,
        lastOpenedAt: "",
      })),
  ];
  const samePath = (a: string, b: string) =>
    repositoryDocumentId({ repoPath: a }) ===
    repositoryDocumentId({ repoPath: b });
  const inScope = (path: string) =>
    scoped.some((repo) => samePath(repo.path, path));
  ui.noteUserInteraction();
  const epoch = useUiStore.getState().interactionEpoch;
  const claimed = claimRepoOpen();
  const current = () =>
    claimed() && useUiStore.getState().interactionEpoch === epoch;
  const stillValid = (next: number) =>
    useUiStore.getState().interactionEpoch === next;
  const onApplied = () =>
    recordDiagnostic("global_search_navigation_requested");
  try {
    if (target.kind === "settings") {
      openSearchSetting(target.panel, target.anchor);
      requested = true;
      return;
    }
    if (target.kind === "help") {
      openSearchHelp(target.section);
      requested = true;
      return;
    }
    if (target.kind === "doc") {
      void ui.activateWorkDocument(target.id);
      requested = true;
      return;
    }
    if (target.kind === "extension") {
      const state = client.getQueryState<ExtensionState>(extensionKey);
      if (
        !state ||
        state.status !== "success" ||
        state.fetchStatus !== "idle" ||
        state.isInvalidated ||
        !state.data?.plugins.some(
          (plugin) =>
            plugin.id === target.id && plugin.digest === target.digest,
        )
      )
        return;
      openSearchSetting(
        "extensions",
        `extension:${target.id}:${target.digest}`,
      );
      requested = true;
      return;
    }
    if (target.kind === "work") {
      const { item } = target;
      // My Works inclusion is a queue preference, not provider authorization.
      // Added-repository search results still use the exact checkout and current auth proof below.
      const existing = ui.workDocuments.documents.find(
        (doc) => documentId(doc) === documentId(item),
      );
      if (existing && item.isPullRequest) {
        void ui.activateWorkDocument(documentId(existing));
        requested = true;
        return;
      }
      // No directory guessing or clone. Reprove the precise origin and current
      // provider permission before any local MR/issue number is dispatched.
      const ordered = [...scoped].sort(
        (a, b) =>
          Number(b.reviewOrigin?.endsWith(item.repoFullName) === true) -
          Number(a.reviewOrigin?.endsWith(item.repoFullName) === true),
      );
      for (const candidate of ordered) {
        if (!current()) return;
        const info = await proveWorkRepoCheckout(item, candidate.path, current);
        if (!info) continue;
        if (!current()) return;
        const forge = await forgeStatus(info.root);
        if (
          !current() ||
          !forge.authenticated ||
          forge.provider !== item.provider
        )
          continue;
        const details = item.isPullRequest
          ? await forgePrView(info.root, item.number, "origin")
          : await forgeIssueView(info.root, item.number, "origin");
        if (!current() || details.url !== item.url) return;
        const beforeSelect = () =>
          applyRepoLens(client, info.root, "origin", {
            clearSelections: true,
            persist: false,
          });
        if (item.isPullRequest) {
          ui.openPr({
            kind: "remote",
            ref: String(item.number),
            repoPath: info.root,
            repoName: info.name,
            document: {
              provider: item.provider,
              host: new URL(item.url).host,
              repoFullName: item.repoFullName,
              number: item.number,
              title: item.title,
              url: item.url,
              repoPath: info.root,
              repoName: info.name,
            },
            section: null,
            beforeSelect,
            stillValid,
            onApplied,
          });
        } else
          ui.openIssue({
            repoPath: info.root,
            repoName: info.name,
            number: item.number,
            reveal: true,
            beforeSelect,
            stillValid,
            onApplied,
          });
        requested = true;
        return;
      }
      if (!current()) return;
      // Real existing work items without a checkout: direct safe browser
      // navigation, as on My Works. The user selected this item explicitly.
      const url = new URL(item.url);
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password
      )
        return;
      if (
        url.hostname.toLowerCase() !== item.host.toLowerCase() &&
        url.host.toLowerCase() !== item.host.toLowerCase()
      )
        return;
      await openUrl(url.toString());
      requested = true;
      return;
    }
    const path =
      target.kind === "repo"
        ? target.path
        : target.kind === "diff"
          ? target.snapshot.repoPath
          : target.kind === "worktree"
            ? target.path
            : target.repo;
    if (!inScope(target.kind === "worktree" ? target.repo : path)) return;
    if (target.kind === "worktree") {
      const listed = await listUserWorktrees(target.repo, { prune: false });
      if (
        !current() ||
        !listed.some((tree) => !tree.isMain && samePath(tree.path, target.path))
      )
        return;
    }
    const info = await validateRepo(path);
    if (!current() || !samePath(path, info.root)) return;
    const open = (tab?: RepoTab, after?: () => void) => {
      ui.openRepo(info, {
        tab,
        stillValid,
        onApplied: () => {
          if (
            useUiStore.getState().repoPath === info.root &&
            useUiStore.getState().view === "repo"
          )
            after?.();
          onApplied();
        },
      });
    };
    if (target.kind === "repo" || target.kind === "worktree") {
      open();
      requested = true;
      return;
    }
    if (target.kind === "source") {
      ui.openRepositorySource({
        repoPath: info.root,
        repoName: info.name,
        sourceSnapshot: {
          commit: target.commit,
          path: target.path,
          line: target.line,
          column: target.column,
          label: "Global search",
        },
      });
      requested = true;
      return;
    }
    if (target.kind === "commit" || target.kind === "branch") {
      const hash =
        target.kind === "commit"
          ? target.hash
          : await gitCodeSourceCommit(info.root, "branch", target.ref);
      if (!current() || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(hash)) return;
      open("history", () => ui.openCommit(hash));
      requested = true;
      return;
    }
    if (target.kind === "session") {
      if (
        settings?.hideAi !== false ||
        !useSessionsStore
          .getState()
          .sessions.some(
            (session) =>
              session.id === target.id &&
              samePath(session.repoPath, path) &&
              !session.historyDetached,
          )
      )
        return;
      if (
        target.turn !== undefined &&
        !searchTurnMatches(
          useSessionsStore.getState().sessions.find((s) => s.id === target.id)
            ?.turns[target.turn],
          target.query ?? "",
        )
      )
        return;
      open("agent", () => {
        selectSession(target.id);
        if (target.turn !== undefined && target.query)
          requestSearchSessionTurn(target.id, target.turn, target.query);
      });
      requested = true;
      return;
    }
    if (target.kind === "diff") {
      if (target.snapshot.kind !== "worktree") return;
      const valid = target.match.query
        ? await validateRepoSearchMatch(target.snapshot, target.match)
        : repoSearchKey({
            ...target.snapshot,
            status: await gitStatus(path),
          }) === repoSearchKey(target.snapshot);
      if (!current() || !valid) return;
      const entry = target.snapshot.status.entries.find(
        (entry) => entry.path === target.match.path,
      );
      if (!entry) return;
      const match = target.match;
      open("changes", () => {
        if (match.query) {
          requestGlobalDiffLanding(target.snapshot, match);
          return;
        }
        ui.selectFile({
          path: match.path,
          staged: match.staged === true,
          untracked: entry.unstaged === "untracked",
        });
      });
      requested = true;
      return;
    }
  } catch {
    if (current())
      toast.error("Could not open this search result. Refresh and try again.");
  } finally {
    recordDiagnostic(
      requested
        ? "global_search_navigation_requested"
        : "global_search_navigation_blocked",
    );
  }
}
