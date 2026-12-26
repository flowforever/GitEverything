import type { QueryClient } from "@tanstack/react-query";
import type { WatchedMergeRequest } from "@/lib/git/types/gitlab-work";
import type { AppSettings } from "@/lib/settings/api";
import { settingsKeys } from "@/lib/settings/queries";

const WATCH_LIMIT = 100;
const changes = new WeakMap<QueryClient, Promise<unknown>>();
type Save = (patch: {
  myWorkWatchedMergeRequests: string[];
}) => Promise<unknown>;

/** Shared local watch writer. Serializes add/remove from the queue and popup. */
export function changeWatch(
  client: QueryClient,
  save: Save,
  canonical: string,
  add: boolean,
) {
  const previous = changes.get(client) ?? Promise.resolve();
  const current = previous
    .catch(() => undefined)
    .then(async () => {
      const settings = client.getQueryData<AppSettings>(settingsKeys.settings);
      if (!settings)
        throw new Error(
          "Couldn't load your watched merge requests. Try again.",
        );
      const watches = settings.myWorkWatchedMergeRequests;
      const existing = watches.some((url) => sameWatch(url, canonical));
      if (add && existing) return;
      if (add && watches.length >= WATCH_LIMIT)
        throw new Error(
          "You can watch up to 100 merge requests. Stop watching another request before adding one.",
        );
      const next = add
        ? [...watches, canonical]
        : watches.filter((url) => !sameWatch(url, canonical));
      if (next.length !== watches.length)
        await save({ myWorkWatchedMergeRequests: next });
    });
  changes.set(client, current);
  return current;
}

/** Only canonical link identity, never compare title, partial names or query. */
export function sameWatch(a: string, b: string): boolean {
  try {
    const first = new URL(a);
    const last = new URL(b);
    return (
      !first.username &&
      !last.username &&
      !first.password &&
      !last.password &&
      first.port === last.port &&
      first.hostname.toLowerCase() === last.hostname.toLowerCase() &&
      first.pathname.replace(/\/$/, "") === last.pathname.replace(/\/$/, "")
    );
  } catch {
    return a === b;
  }
}

export function proposalKey(resolved: WatchedMergeRequest) {
  const account = resolved.eligibility;
  if (
    !account?.nonparticipant ||
    !/^[1-9]\d*$/.test(account.accountId) ||
    resolved.item.provider !== "gitlab" ||
    !resolved.item.isPullRequest ||
    !["opened", "merged"].includes(resolved.state)
  )
    return null;
  return JSON.stringify([
    resolved.item.host.toLowerCase(),
    account.accountId,
    resolved.item.repoFullName,
    resolved.item.number,
  ]);
}
