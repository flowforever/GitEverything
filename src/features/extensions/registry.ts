import {
  type QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useMemo } from "react";
import {
  type ExtensionReviewProfile,
  type ExtensionState,
  type ExtensionView,
  extensionKey,
  extensionKind,
  listExtensions,
  validExtensionSource,
} from "./api";

export interface ContributionIdentity {
  pluginId: string;
  version: string;
  digest: string;
  contributionId: string;
}

interface Owner {
  pluginId: string;
  displayName: string;
  version: string;
  digest: string;
}
export type RegisteredReviewProfile = {
  identity: ContributionIdentity;
  owner: Owner;
  profile: ExtensionReviewProfile;
};
export type RegisteredDashboard = {
  identity: ContributionIdentity;
  owner: Owner;
  view: ExtensionView;
};
export interface ContributionRegistry {
  reviews: RegisteredReviewProfile[];
  dashboards: RegisteredDashboard[];
}

const EMPTY: ContributionRegistry = { reviews: [], dashboards: [] };

export function contributionKey(identity: ContributionIdentity) {
  // Namespace the contribution by the entire immutable installed identity.
  // Neither a title nor a manifest-local ID grants authority.
  return JSON.stringify([
    identity.pluginId,
    identity.version,
    identity.digest,
    identity.contributionId,
  ]);
}

function uniqueIds(rows: readonly { id: string }[]) {
  return (
    rows.every((row) => row && typeof row.id === "string") &&
    new Set(rows.map((row) => row.id)).size === rows.length
  );
}

/** Only declarations from the authoritative *enabled*, zero-permission,
 * supported host registry can mount. No raw HTML, IPC names, code, or runtime
 * capabilities are derived from the manifest. */
export function deriveContributions(
  state: ExtensionState | undefined,
): ContributionRegistry {
  if (state?.developerMode !== true || !Array.isArray(state.plugins))
    return EMPTY;
  if (!uniqueIds(state.plugins)) return EMPTY;
  const reviews: RegisteredReviewProfile[] = [];
  const dashboards: RegisteredDashboard[] = [];
  for (const plugin of state.plugins) {
    if (
      plugin.enabled !== true ||
      plugin.builtIn !== false ||
      plugin.runtimeKind !== "declarative" ||
      extensionKind(plugin) !== "declarative" ||
      !validExtensionSource(plugin) ||
      !Array.isArray(plugin.permissions) ||
      plugin.permissions.length !== 0 ||
      typeof plugin.digest !== "string" ||
      !/^[0-9a-f]{64}$/.test(plugin.digest) ||
      typeof plugin.displayName !== "string" ||
      typeof plugin.id !== "string" ||
      !plugin.id ||
      typeof plugin.version !== "string" ||
      !plugin.version ||
      !plugin.contributes
    )
      continue;
    const profiles = plugin.contributes.reviewProfiles ?? [];
    const views = plugin.contributes.views ?? [];
    if (
      !Array.isArray(profiles) ||
      !Array.isArray(views) ||
      !uniqueIds(profiles) ||
      !uniqueIds(views)
    )
      continue;
    const owner: Owner = {
      pluginId: plugin.id,
      displayName: plugin.displayName,
      version: plugin.version,
      digest: plugin.digest,
    };
    const identity = (contributionId: string): ContributionIdentity => ({
      pluginId: owner.pluginId,
      version: owner.version,
      digest: owner.digest,
      contributionId,
    });
    for (const profile of profiles) {
      if (
        typeof profile.id === "string" &&
        profile.id &&
        typeof profile.title === "string" &&
        typeof profile.prompt === "string" &&
        profile.prompt.trim()
      ) {
        reviews.push({ identity: identity(profile.id), owner, profile });
      }
    }
    for (const view of views) {
      if (
        typeof view.id === "string" &&
        view.id &&
        typeof view.title === "string" &&
        view.kind === "dashboard" &&
        view.location === "repo.tab" &&
        Array.isArray(view.sections) &&
        view.sections.every(
          (section) =>
            typeof section.title === "string" &&
            Array.isArray(section.items) &&
            section.items.every(
              (item) =>
                typeof item.label === "string" &&
                typeof item.value === "string",
            ),
        )
      ) {
        dashboards.push({ identity: identity(view.id), owner, view });
      }
    }
  }
  return { reviews, dashboards };
}

export function activeReviewProfile(
  state: ExtensionState | undefined,
  identity: ContributionIdentity,
) {
  const key = contributionKey(identity);
  return deriveContributions(state).reviews.find(
    (entry) => contributionKey(entry.identity) === key,
  );
}

// Native events originate ONLY after successful Core registry writes. They
// carry no plugin input or identity: invalidate and read the native registry.
const subscriptions = new WeakMap<
  QueryClient,
  { refs: number; unlisten: Promise<() => void> }
>();
function subscribe(client: QueryClient): () => void {
  if (!isTauri()) return () => undefined;
  let current = subscriptions.get(client);
  if (!current) {
    current = {
      refs: 0,
      unlisten: listen("extensions-registry-changed", () => {
        void client.invalidateQueries({ queryKey: extensionKey, exact: true });
      }),
    };
    // Avoid an unhandled rejection if the host event API is unavailable;
    // refetch on visible window focus still verifies the registry.
    void current.unlisten.catch(() => undefined);
    subscriptions.set(client, current);
  }
  current.refs++;
  const subscription = current;
  return () => {
    subscription.refs--;
    if (subscription.refs === 0) {
      subscriptions.delete(client);
      void subscription.unlisten.then((stop) => stop()).catch(() => undefined);
    }
  };
}

export function useExtensionRegistry(enabled = true) {
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    return subscribe(client);
  }, [client, enabled]);
  return useQuery({
    queryKey: extensionKey,
    queryFn: listExtensions,
    enabled,
    retry: false,
    networkMode: "always",
    staleTime: 30_000,
    refetchOnWindowFocus: "always",
  });
}

export function useExtensionContributions(enabled = true) {
  const registry = useExtensionRegistry(enabled);
  // Hide contribution content while its authority is being revalidated or
  // when a fresh registry read failed. Never mount from stale cached data.
  const contributions = useMemo(
    () =>
      enabled && registry.isSuccess && !registry.isFetching
        ? deriveContributions(registry.data)
        : EMPTY,
    [enabled, registry.data, registry.isSuccess, registry.isFetching],
  );
  return { registry, ...contributions };
}
