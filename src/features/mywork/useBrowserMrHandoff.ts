import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";
import { recordDiagnostic } from "@/lib/diagnostics";
import {
  BROWSER_INTEGRATION_ID,
  type BrowserMr,
  hostBrowserIntegration,
} from "@/lib/extensions/browser-integration-adapter";
import { gitlabResolveMergeRequest } from "@/lib/git/api/gitlab-work";
import type { RecentRepo } from "@/lib/settings/api";
import { useUiStore } from "@/lib/stores/ui";
import { documentId } from "@/lib/stores/work-documents";
import { useLatestRef } from "@/lib/use-latest-ref";
import { matchLocalRepos } from "./mywork-utils";
import {
  proveWorkRepoCheckout,
  reviewRepoCandidates,
} from "./work-repo-checkout";

const browserHandoff = hostBrowserIntegration.handoff(BROWSER_INTEGRATION_ID);

export async function openBrowserMr(
  request: BrowserMr,
  recents: RecentRepo[],
  stillCurrent: () => boolean,
  isBlocked: () => boolean,
) {
  recordDiagnostic("browser_handoff_started");
  const epoch = useUiStore.getState().interactionEpoch;
  let outcome:
    | "browser_handoff_failed"
    | "browser_handoff_cancelled"
    | "browser_handoff_succeeded" = "browser_handoff_cancelled";
  try {
    const { item } = await gitlabResolveMergeRequest(request.url).catch(
      (error) => {
        recordDiagnostic("browser_mr_api_failed");
        throw error;
      },
    );
    recordDiagnostic("browser_mr_api_loaded");
    if (!stillCurrent() || item.provider !== "gitlab" || !item.isPullRequest)
      return;
    const target = {
      provider: item.provider,
      host: item.host,
      repoFullName: item.repoFullName,
      number: item.number,
      title: item.title,
      url: item.url,
      repoPath: "",
      repoName: item.repoName,
    };
    const id = documentId(target);
    if (
      !useUiStore
        .getState()
        .workDocuments.documents.some((doc) => documentId(doc) === id)
    ) {
      for (const candidate of reviewRepoCandidates(
        item,
        recents,
        matchLocalRepos(item, recents),
      )) {
        if (!stillCurrent()) return;
        const checkout = await proveWorkRepoCheckout(
          item,
          candidate.path,
          stillCurrent,
        );
        if (checkout) {
          target.repoPath = checkout.root;
          target.repoName = checkout.name;
          break;
        }
      }
      if (!stillCurrent()) return;
      useUiStore.getState().addBackgroundWorkDocument(target);
    }
    // An automatic handoff adds a tab without changing the current view. Even a
    // foreground request must not supersede newer user navigation or a modal.
    if (
      request.foreground &&
      !isBlocked() &&
      useUiStore.getState().interactionEpoch === epoch
    ) {
      await useUiStore.getState().activateWorkDocument(id);
    }
    outcome = "browser_handoff_succeeded";
  } catch {
    outcome = "browser_handoff_failed";
  } finally {
    recordDiagnostic(outcome);
  }
}

export function useBrowserMrHandoff(
  ready: boolean,
  blocked: boolean,
  recents: RecentRepo[] | undefined,
) {
  const context = useLatestRef({ recents, blocked });
  useEffect(() => {
    if (!ready || !isTauri()) return;
    let alive = true;
    let draining = false;
    let pending = false;
    async function drain() {
      if (!alive) return;
      if (draining) {
        pending = true;
        return;
      }
      draining = true;
      try {
        do {
          pending = false;
          const requests = await browserHandoff.take();
          for (const request of requests) {
            if (!alive) return;
            await openBrowserMr(
              request,
              context.current.recents ?? [],
              () => alive,
              () => context.current.blocked,
            );
          }
        } while (pending && alive);
      } catch {
        recordDiagnostic("browser_handoff_failed");
      } finally {
        draining = false;
      }
    }
    const events = listen("browser-integration-ready", () => void drain());
    const focus = getCurrentWindow().onFocusChanged(({ payload }) => {
      if (payload) void drain();
    });
    // Subscribe before draining the cold-start queue.
    void events
      .then(() => drain())
      .catch(() => recordDiagnostic("browser_handoff_failed"));
    return () => {
      alive = false;
      void events.then((unlisten) => unlisten()).catch(() => undefined);
      void focus.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, [ready]);
}
