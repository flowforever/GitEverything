import { QueryClientProvider } from "@tanstack/react-query";
import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import "@/App.css";
import "@git-diff-view/react/styles/diff-view.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useBrowserMrHandoff } from "@/features/mywork/useBrowserMrHandoff";
import { WorkDocumentBar } from "@/features/mywork/WorkDocumentBar";
import { ReviewDocumentPanels } from "@/features/review-windows/ReviewDocumentPanels";
import { SettingsScreen } from "@/features/settings/SettingsScreen";
import { applyLanguage } from "@/lib/i18n/runtime";
import { queryClient } from "@/lib/query-client";
import type { RecentRepo } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { focusedWorkDocument } from "@/lib/stores/work-documents";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";
import { conversationReads } from "../../apple-review-browser/conversation-fixture-data";

const query = new URLSearchParams(location.search);
const primary = "git.example.test";
const secondary = "other.example.test";
const stale = "stale.example.test";
const group = "team/sub/project";
const mrURL = (host: string, iid = 88) =>
  `https://${host}/${group}/-/merge_requests/${iid}`;
const paths = {
  wrong: "/fixture/stale/project",
  primary: "/fixture/primary/project",
  secondary: "/fixture/secondary/project",
};
function recent(path: string, savedHost: string): RecentRepo {
  return {
    path,
    name: "project",
    host: savedHost,
    owner: "sub",
    repoName: "project",
    provider: "gitlab",
    lastOpenedAt: "",
  };
}
// Same repo basename and saved hints; first path's actual origin intentionally
// differs. Actual proveWorkRepoCheckout must reject it and find exact checkout.
const recents = [
  recent(paths.wrong, primary),
  recent(paths.primary, primary),
  recent(paths.secondary, secondary),
];
const liveOrigin = new Map([
  [paths.wrong, stale],
  [paths.primary, primary],
  [paths.secondary, secondary],
]);
const settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  recentRepos: recents,
  uiLanguage: "en" as const,
  theme: query.get("theme") === "dark" ? ("dark" as const) : ("light" as const),
  analyticsEnabled: false,
  recordReplay: false,
  seenAnalyticsNotice: true,
  autoCheckUpdates: false,
};
queryClient.setQueryData(settingsKeys.settings, settings);
applyLanguage("en");
commitTheme(settings);
document.documentElement.dataset.appBrand = "giteverything";

type Browser = "chrome" | "edge";
let config = {
  chrome: true,
  edge: true,
  hosts: [primary],
  automatic: true,
  background: false,
};
const knownHosts = [primary, secondary];
function getStatus() {
  return {
    supported: true,
    knownHosts,
    config: { ...config, hosts: [...config.hosts] },
    chromeRegistered: true,
    edgeRegistered: true,
    chromeLastSeen: null,
    edgeLastSeen: null,
    updateAvailable: false,
  };
}
type Call = { command: string; args: unknown };
const calls: Call[] = [];
function trace(command: string, args: unknown) {
  calls.push({ command, args });
  document.documentElement.dataset.fixtureCalls = JSON.stringify(calls);
}
const pending: { url: string; foreground: boolean }[] = [];
Object.defineProperty(globalThis, "isTauri", {
  value: true,
  configurable: true,
});
mockWindows("main");
mockIPC(
  async (command, args) => {
    trace(command, args);
    switch (command) {
      case "plugin:store|load":
        return 1;
      case "plugin:store|get":
        return [
          (args as { key?: string })?.key === "settings" ? settings : null,
          (args as { key?: string })?.key === "settings",
        ];
      // Review may read its isolated retained draft store. Never write to native files.
      case "plugin:store|entries":
        return [];
      case "plugin:store|reload":
      case "plugin:store|save":
      case "plugin:store|set":
        return undefined;
      case "plugin:app|identifier":
        return "io.github.flowforever.fixture";
      case "plugin:window|set_title":
        return undefined;
      case "plugin:window|is_focused":
        return true;
      case "record_diagnostic_event":
        return undefined;
      default:
        throw new Error("Unsupported synthetic native command " + command);
    }
  },
  { shouldMockEvents: true },
);
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    trace(command, args);
    if (command === "browser_integration_status") return getStatus() as T;
    if (command === "browser_integration_settings") {
      const v = args as Pick<
        typeof config,
        "automatic" | "background" | "hosts"
      >;
      if (!v.hosts.every((host) => knownHosts.includes(host)))
        throw new Error("Unsupported synthetic host");
      config = {
        ...config,
        hosts: [...v.hosts],
        automatic: v.automatic,
        background: v.background,
      };
      return getStatus() as T;
    }
    if (command === "browser_integration_take") return pending.splice(0) as T;
    if (command === "gitlab_work_watch_mr") {
      const url = String(args?.url);
      const found = [primary, secondary].find((host) => mrURL(host) === url);
      if (!found) throw new Error("Unexpected synthetic MR identity");
      return {
        item: {
          provider: "gitlab",
          host: found,
          repoOwner: "sub",
          repoFullName: group,
          repoName: "project",
          number: 88,
          title: `Exact synthetic MR ${found}`,
          url,
          isPullRequest: true,
        },
      } as T;
    }
    const path = String(args?.repoPath ?? args?.path ?? "");
    const host = liveOrigin.get(path);
    if (command === "validate_repo") {
      if (!host) throw new Error("Unknown synthetic checkout");
      return { root: path, name: "project" } as T;
    }
    if (command === "repo_origin_path") {
      if (!host) throw new Error("Unknown synthetic checkout");
      return { provider: "gitlab", host, authority: host, path: group } as T;
    }
    if (command === "git_repo_identity" || command === "repo_identity") {
      if (!host) throw new Error("Unknown synthetic checkout");
      return `fixture-identity-${host}` as T;
    }
    if (
      command === "agent_progress_events" ||
      command === "agent_progress_recent_repositories"
    )
      return [] as T;
    if (command === "agent_progress_worktree_events")
      return { scopeEnabled: false, events: [] } as T;
    if (command === "git_worktree_list_user" || command === "git_worktree_list")
      return [] as T;
    // Use the pre-existing production MR conversation fixture data, but bind it
    // strictly to the requested checkout and number. Rendering the second host
    // must fetch its own actual RemotePrView, never the first host's title/data.
    if (host === primary || host === secondary) {
      const reads = conversationReads({
        host,
        repoFullName: group,
        number: 88,
        source: "feat/fixture",
        url: mrURL(host),
        headSha: (host === primary ? "a" : "b").repeat(40),
        files: [],
        diff: "",
      });
      if (command === "forge_pr_view") {
        if (args?.number !== 88) throw new Error("Wrong synthetic MR number");
        return {
          ...(reads.get(command) as object),
          title: `Exact synthetic MR ${host}`,
          body: `Synthetic review for verified host ${host}`,
        } as T;
      }
      if (reads.has(command)) return reads.get(command) as T;
    }
    throw new Error("Unsupported synthetic read " + command);
  },
});

// Browser-extension boundary. Run the actual shipped background.js against
// isolated, browser-like events/callbacks. Do NOT load/install an extension,
// contact real native messaging hosts, change browser settings, or open URLs.
type NativeRequest = {
  action: string;
  url?: string;
  automatic?: boolean;
  browser: Browser;
};
type Handler = (...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();
const event = (name: string) => ({
  addListener: (fn: Handler) => {
    handlers.set(name, fn);
  },
});
let active = {
  id: 1,
  url: mrURL(primary) + "/diffs?fixture-private=x#note_88",
};
const tabs = new Map([[active.id, active]]);
const nativeTrace: {
  host: string;
  request: NativeRequest;
  accepted: boolean;
}[] = [];
const permissionTrace: string[][] = [];
function refreshTrace() {
  document.documentElement.dataset.fixtureNative = JSON.stringify(nativeTrace);
  document.documentElement.dataset.fixturePermission =
    JSON.stringify(permissionTrace);
}
Object.defineProperty(globalThis, "chrome", {
  configurable: true,
  value: {
    permissions: {
      contains: async ({ origins }: { origins: string[] }) => {
        permissionTrace.push(origins);
        refreshTrace();
        // Browser retains a permission even when the app disables that host. This
        // makes the independent synthetic native rejection path observable.
        return (
          origins.length === 1 &&
          [primary, secondary].some((h) => origins[0] === `https://${h}/*`)
        );
      },
    },
    tabs: {
      query: async () => [active],
      get: async (id: number) => tabs.get(id),
      onUpdated: event("updated"),
      onActivated: event("activated"),
      onRemoved: event("removed"),
    },
    runtime: {
      onStartup: event("startup"),
      onInstalled: event("installed"),
      sendNativeMessage: async (host: string, request: NativeRequest) => {
        // Deliberately fake only the Rust/OS native service boundary. The real
        // native host independently re-validates the allowlist twice and foreground
        // behavior; this fixture models that contract, cannot prove Rust execution.
        const parsed = request.url ? new URL(request.url) : null;
        const expectedBrowser = query.has("edge") ? "edge" : "chrome";
        const validHost =
          host === "io.github.flowforever.giteverything_browser" &&
          request.browser === expectedBrowser &&
          config[request.browser];
        const accepted = !!(
          validHost &&
          (request.action === "ping" ||
            (request.action === "open" &&
              parsed &&
              config.hosts.includes(parsed.hostname) &&
              parsed.protocol === "https:" &&
              request.url ===
                mrURL(
                  parsed.hostname,
                  Number(parsed.pathname.split("/").at(-1)),
                ) &&
              (!request.automatic || config.automatic)))
        );
        nativeTrace.push({ host, request: structuredClone(request), accepted });
        refreshTrace();
        if (accepted && request.action === "open" && request.url) {
          pending.push({
            url: request.url,
            foreground: !request.automatic || !config.background,
          });
          await emit("browser-integration-ready", {});
        }
        return { ok: accepted };
      },
    },
  },
});
refreshTrace();
async function loadExtension() {
  // No extension API or network access: modules loaded from local bundle.
  // @ts-expect-error shipped extension is JavaScript with no declaration file
  await import("../../../browser-extension/background.js");
  document.documentElement.dataset.fixtureExtension = "ready";
}
void loadExtension();
window.addEventListener("fixture-extension-installed", () =>
  handlers.get("installed")?.(),
);
window.addEventListener("fixture-browser-navigation", (e) => {
  const { id, url, activate } = (
    e as CustomEvent<{ id: number; url: string; activate?: boolean }>
  ).detail;
  active = { id, url };
  tabs.set(id, active);
  if (activate) handlers.get("activated")?.({ tabId: id });
  else handlers.get("updated")?.(id, { url }, active);
});
document.documentElement.dataset.fixtureCalls = "[]";
useUiStore.getState().openSettings("browser-integration");
function AppFixture() {
  const view = useUiStore((s) => s.view);
  const focused = useUiStore(focusedWorkDocument);
  useBrowserMrHandoff(true, false, recents);
  return (
    <div className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
      <WorkDocumentBar titleBar />
      <div className="gd-desktop-content flex min-h-0 min-w-0 flex-1 flex-col overflow-clip">
        <ReviewDocumentPanels focused={focused} moving={null} />
        {view === "settings" && <SettingsScreen />}
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <PanelPortalBoundary>
        <AppFixture />
      </PanelPortalBoundary>
    </TooltipProvider>
  </QueryClientProvider>,
);
