import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useMutation } from "@/lib/started-mutation";
import { toastError } from "@/lib/toast";
import { type AppSettings, saveDiffNavigation } from "./api";
import {
  applyDiffNavigationChange,
  DEFAULT_DIFF_NAVIGATION,
  type DiffNavigationChange,
} from "./diff-navigation-profile";
import { settingsSeedCallbacks } from "./heal";
import { settingsKeys, useSettings } from "./queries";

const CHANNEL = "giteverything-diff-navigation-settings";
type WriteState = {
  seq: number;
  pending: number;
  settled: AppSettings["diffNavigation"];
};
const writes = new WeakMap<QueryClient, WriteState>();
function getWrites(client: QueryClient) {
  let state = writes.get(client);
  if (!state) {
    state = { seq: 0, pending: 0, settled: undefined };
    writes.set(client, state);
  }
  return state;
}
function makeChannel() {
  try {
    return typeof BroadcastChannel === "undefined"
      ? null
      : new BroadcastChannel(CHANNEL);
  } catch {
    return null;
  }
}

/** Same QueryClient across all MR and repo views. A detached webview receives
 * an invalidation signal only after the shared app store's save resolves. */
export function useDiffNavigation() {
  const queryClient = useQueryClient();
  const settings = useSettings();
  useEffect(() => {
    const channel = makeChannel();
    if (!channel) return;
    channel.onmessage = () => {
      if (getWrites(queryClient).pending === 0)
        void queryClient.invalidateQueries({ queryKey: settingsKeys.settings });
    };
    return () => channel.close();
  }, [queryClient]);
  return settings.data?.diffNavigation ?? DEFAULT_DIFF_NAVIGATION;
}

/** Uses the settings write chain, not a document-local preference or a bulk
 * save of an old cache snapshot. Changes are applied immediately in this
 * runtime, then reconciled against the committed settings. */
export function useChangeDiffNavigation() {
  const client = useQueryClient();
  const seed = settingsSeedCallbacks(client, settingsKeys.settings);
  const state = getWrites(client);
  const mutation = useMutation({
    mutationFn: ({ change }: { change: DiffNavigationChange; seq: number }) =>
      saveDiffNavigation(change),
    networkMode: "always",
    ...seed,
    onSuccess: async (data, variables, context) => {
      state.settled = data.diffNavigation;
      state.pending--;
      await seed.onSuccess(data, variables, context);
      const channel = makeChannel();
      if (channel) {
        channel.postMessage("saved");
        channel.close();
      }
    },
    onError: (error, variables, context) => {
      state.pending--;
      if (variables.seq === state.seq) {
        const latest = client.getQueryData<AppSettings>(settingsKeys.settings);
        if (latest)
          client.setQueryData(settingsKeys.settings, {
            ...latest,
            diffNavigation: state.settled,
          });
      }
      seed.onError(error, variables, context);
      toastError(error);
    },
  });
  return (change: DiffNavigationChange) => {
    const current = client.getQueryData<AppSettings>(settingsKeys.settings);
    if (!current) return;
    if (state.pending === 0) state.settled = current.diffNavigation;
    const seq = ++state.seq;
    state.pending++;
    const next = applyDiffNavigationChange(current.diffNavigation, change);
    void client.cancelQueries({ queryKey: settingsKeys.settings, exact: true });
    client.setQueryData(settingsKeys.settings, {
      ...current,
      diffNavigation: next,
    });
    void mutation.mutateAsync({ change, seq }).catch(() => {
      // The started mutation owns rollback and error feedback.
    });
  };
}
