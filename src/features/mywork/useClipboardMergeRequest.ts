import { useQueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import {
  gitlabClipboardMergeRequestUrl,
  gitlabResolveMergeRequest,
} from "@/lib/git/api/gitlab-work";
import {
  GITLAB_WORK_ACCOUNTS_KEY,
  useGitLabWorkAccounts,
} from "@/lib/git/queries/gitlab-work";
import type { WatchedMergeRequest } from "@/lib/git/types/gitlab-work";
import { applyRepoLens } from "@/lib/repo-lens/queries";
import type { AppSettings, RecentRepo } from "@/lib/settings/api";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { documentId, focusedWorkDocument } from "@/lib/stores/work-documents";
import { useLatestRef } from "@/lib/use-latest-ref";
import { clipboardMrActivation } from "./clipboard-mr-activation";
import { matchLocalRepos } from "./mywork-utils";
import { proposalKey, sameWatch } from "./watch-mr-actions";
import {
  proveWorkRepoCheckout,
  reviewRepoCandidates,
} from "./work-repo-checkout";

function sameProposalAccount(
  account: { host: string; login: string | null; accountId?: string | null },
  resolved: WatchedMergeRequest,
) {
  const identity = resolved.eligibility;
  return (
    !!identity &&
    account.host.toLowerCase() === resolved.item.host.toLowerCase() &&
    account.login?.toLowerCase() === identity.login.toLowerCase() &&
    account.accountId === identity.accountId
  );
}

export function useClipboardMergeRequest(
  enabled: boolean,
  blocked: boolean,
  recents: RecentRepo[] | undefined,
) {
  const context = useLatestRef({ blocked, recents });
  const [proposal, setProposal] = useState<WatchedMergeRequest | null>(null);
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<{
    resolved: WatchedMergeRequest;
    valid: () => boolean;
    verifiedSince: number;
  } | null>(null);
  const seen = useRef(new Set<string>());
  const verifiedAt = useRef(0);
  const accounts = useGitLabWorkAccounts(false);
  useEffect(() => {
    if (!enabled) {
      setProposal(null);
      setPending(null);
      return;
    }
    if (!pending || blocked) return;
    let cancelled = false;
    // The clipboard can change while a slow MR lookup or another modal is
    // open, even without a focus transition. Re-read only the native exact
    // canonical MR URL before presenting; never persist or log raw text.
    void gitlabClipboardMergeRequestUrl()
      .then((copied) => {
        if (
          cancelled ||
          !pending.valid() ||
          !copied ||
          !sameWatch(copied, pending.resolved.item.url)
        )
          return;
        const snapshot = queryClient.getQueryState<
          { host: string; login: string | null; accountId?: string | null }[]
        >(GITLAB_WORK_ACCOUNTS_KEY);
        if (
          snapshot?.data &&
          snapshot.dataUpdatedAt >= pending.verifiedSince &&
          !snapshot.data.some((account) =>
            sameProposalAccount(account, pending.resolved),
          )
        )
          return;
        const latest = queryClient.getQueryData<AppSettings>(
          settingsKeys.settings,
        );
        const key = proposalKey(pending.resolved);
        if (
          !key ||
          seen.current.has(key) ||
          !latest ||
          latest.myWorkWatchedMergeRequests.some((saved) =>
            sameWatch(saved, pending.resolved.item.url),
          )
        )
          return;
        if (seen.current.size >= 100)
          seen.current.delete(seen.current.values().next().value!);
        seen.current.add(key);
        verifiedAt.current = pending.verifiedSince;
        setProposal(pending.resolved);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setPending(null);
      });
    return () => {
      cancelled = true;
    };
  }, [pending, blocked, enabled, queryClient]);
  useEffect(() => {
    if (!accounts.data || accounts.dataUpdatedAt < verifiedAt.current) return;
    if (
      proposal &&
      !accounts.data.some((account) => sameProposalAccount(account, proposal))
    )
      setProposal(null);
  }, [accounts.data, accounts.dataUpdatedAt, proposal]);
  useEffect(() => {
    if (!enabled || !isTauri()) return;
    const window = getCurrentWindow();
    const checks = clipboardMrActivation({
      read: gitlabClipboardMergeRequestUrl,
      guard: () => {
        const epoch = useUiStore.getState().interactionEpoch;
        return () =>
          !context.current.blocked &&
          useUiStore.getState().interactionEpoch === epoch;
      },
      open: async (url, stillCurrent, stillFocused) => {
        // The existing open path remains a single exact MR read. Optional
        // Watch eligibility is verified after navigation, never delaying it.
        const resolved = await gitlabResolveMergeRequest(url);
        const { item } = resolved;
        if (
          !stillCurrent() ||
          item.provider !== "gitlab" ||
          !item.isPullRequest
        )
          return;
        const id = documentId({
          host: item.host,
          repoFullName: item.repoFullName,
          number: item.number,
        });
        const offer = () => {
          if (!["opened", "merged"].includes(resolved.state) || !stillFocused())
            return;
          const current = queryClient.getQueryData<AppSettings>(
            settingsKeys.settings,
          );
          if (
            !current ||
            current.myWorkWatchedMergeRequests.some((saved) =>
              sameWatch(saved, item.url),
            )
          )
            return;
          const epoch = useUiStore.getState().interactionEpoch;
          const verifiedSince = Date.now();
          const valid = () =>
            stillFocused() && useUiStore.getState().interactionEpoch === epoch;
          void gitlabResolveMergeRequest(item.url, true)
            .then((verified) => {
              const key = proposalKey(verified);
              const latest = queryClient.getQueryData<AppSettings>(
                settingsKeys.settings,
              );
              const state = useUiStore.getState();
              const connection = state.workDocumentConnection?.document;
              if (
                !key ||
                !valid() ||
                !latest ||
                !sameWatch(verified.item.url, item.url) ||
                (focusedWorkDocument(state) !== id &&
                  (!connection || documentId(connection) !== id)) ||
                latest.myWorkWatchedMergeRequests.some((saved) =>
                  sameWatch(saved, item.url),
                ) ||
                seen.current.has(key)
              )
                return;
              setPending({ resolved: verified, valid, verifiedSince });
            })
            .catch(() => undefined);
        };
        const state = useUiStore.getState();
        if (
          state.workDocuments.documents.some((doc) => documentId(doc) === id)
        ) {
          if (focusedWorkDocument(state) !== id)
            await state.activateWorkDocument(id);
          offer();
          return;
        }

        const recents = context.current.recents ?? [];
        const candidates = reviewRepoCandidates(
          item,
          recents,
          matchLocalRepos(item, recents),
        );
        const target = {
          provider: item.provider,
          host: item.host,
          repoFullName: item.repoFullName,
          number: item.number,
          title: item.title,
          url: item.url,
        };
        for (const candidate of candidates) {
          if (!stillCurrent()) return;
          const checkout = await proveWorkRepoCheckout(
            item,
            candidate.path,
            stillCurrent,
          );
          if (!checkout || !stillCurrent()) continue;
          useUiStore.getState().openPr({
            kind: "remote",
            document: {
              ...target,
              repoPath: checkout.root,
              repoName: checkout.name,
            },
            repoPath: checkout.root,
            repoName: checkout.name,
            ref: String(item.number),
            section: null,
            beforeSelect: () =>
              applyRepoLens(queryClient, checkout.root, "origin", {
                clearSelections: true,
                persist: false,
              }),
            stillValid: (epoch) =>
              stillFocused() &&
              !context.current.blocked &&
              useUiStore.getState().interactionEpoch === epoch,
            onApplied: offer,
          });
          return;
        }
        // Bring up the existing explicit connection dialog. Do not clone or
        // alter a checkout, app watch list, or browser as a side effect.
        if (stillCurrent())
          await useUiStore.getState().activateWorkDocument({
            ...target,
            repoPath: "",
            repoName: item.repoName,
          });
        if (stillFocused()) offer();
      },
    });

    let sawFocusEvent = false;
    const subscription = window.onFocusChanged(({ payload }) => {
      sawFocusEvent = true;
      checks.focus(payload);
    });
    void subscription
      .then(() => window.isFocused())
      .then((focused) => {
        if (!sawFocusEvent) checks.focus(focused);
      })
      .catch(() => undefined);
    return () => {
      checks.dispose();
      void subscription.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, [enabled, queryClient]);
  return { proposal, dismiss: () => setProposal(null) };
}
