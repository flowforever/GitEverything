import { QueryClientProvider } from "@tanstack/react-query";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import "@/App.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ErrorDialog } from "@/features/errors/ErrorDialog";
import { MyWorkScreen } from "@/features/mywork/MyWorkScreen";
import { WorkDocumentBar } from "@/features/mywork/WorkDocumentBar";
import { TabPanel } from "@/features/repository/TabPanel";
import { SettingsScreen } from "@/features/settings/SettingsScreen";
import type { WorkRepoPageRequest } from "@/lib/git/api/work-paging";
import type { MyWorkItem } from "@/lib/git/types";
import { applyLanguage } from "@/lib/i18n/runtime";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";

const params = new URLSearchParams(location.search);
const mrFailureScenario = params.get("scenario") === "mr009";
const key =
  "mywork-fixture-settings-" +
  params.get("variant") +
  (mrFailureScenario ? "-mr009" : "");
let settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  ...JSON.parse(sessionStorage.getItem(key) ?? "{}"),
  uiLanguage: "en",
  autoCheckUpdates: false,
  analyticsEnabled: false,
  recordReplay: false,
  seenAnalyticsNotice: true,
  recentRepos: [],
  theme: params.get("variant") === "dark" ? "dark" : "light",
  myWorkTeamLabels: ["fixture-team"],
};
if (mrFailureScenario) settings.myWorkIncludeGitHub = false;
let diskSettings = structuredClone(settings);
queryClient.setQueryData(settingsKeys.settings, settings);
applyLanguage("en");
commitTheme(settings);
document.documentElement.dataset.appBrand = "giteverything";

const gh = "github.com";
const gl = "git.example.invalid";
const secondary = "git.shadow.invalid";
function item(
  provider: "github" | "gitlab",
  number: number,
  host = provider === "github" ? gh : gl,
  repoFullName = "team/project",
  title = `${provider} ${host} change ${number}`,
  authorLogin = "viewer",
  labels: string[] = ["fixture-team"],
): MyWorkItem {
  return {
    provider,
    host,
    repoFullName,
    repoOwner: repoFullName.split("/")[0],
    repoName: repoFullName.split("/").at(-1)!,
    number,
    title,
    isPullRequest: true,
    isDraft: false,
    updatedAt: new Date(Date.UTC(2026, 11, 1) - number * 60000).toISOString(),
    authorLogin,
    labels,
    url: `https://${host}/${repoFullName}/${provider === "github" ? "pull" : "-/merge_requests"}/${number}`,
    targetBranch: "main",
  };
}
const calls: { command: string; args: unknown }[] = [];
function trace(command: string, args: unknown) {
  calls.push({ command, args });
  document.documentElement.dataset.fixtureCalls = JSON.stringify(calls);
}
function rejected(command: string): never {
  document.documentElement.dataset.fixtureViolation = command;
  throw Error("Unexpected synthetic native command " + command);
}
function gate(name: string) {
  document.documentElement.dataset.fixtureGate = name;
  return new Promise<void>((resolve) => {
    window.addEventListener(
      "fixture-release-" + name,
      () => {
        document.documentElement.dataset.fixtureGate = "";
        resolve();
      },
      { once: true },
    );
  });
}
const first = item(
  "github",
  1,
  gh,
  "team/project",
  "Shared number GitHub",
  "alice",
  ["feature"],
);
const second = item(
  "gitlab",
  1,
  gl,
  "team/project",
  "Shared number GitLab",
  "bob",
  ["fix"],
);
const shadow = item(
  "gitlab",
  1,
  secondary,
  "team/project",
  "Shared number Shadow",
  "bob",
  ["feature"],
);
const other = item(
  "github",
  7,
  gh,
  "team/other",
  "Independent GitHub repository",
  "alice",
  ["fix"],
);
const sequence = (a: number, b: number) =>
  Array.from({ length: b - a + 1 }, (_, i) => item("github", a + i));
let todos = [gl, secondary].map((host) => ({
  id: "9007199254740993",
  host,
  title: "Review " + host,
  action: "mentioned",
  targetType: "MergeRequest",
  url: "https://" + host + "/team/project/-/merge_requests/1",
  updatedAt: "2026-12-01T00:00:00Z",
  item: null,
}));
let failed = false;
let hold = false;
const faultMessages = {
  "401": "HTTP 401: Unauthorized",
  "403": "HTTP 403: Forbidden",
  "429": "HTTP 429: Too Many Requests",
  "503": "HTTP 503: Service Unavailable",
} as const;
type FaultCode = keyof typeof faultMessages;
type FailureMode =
  | FaultCode
  | "empty"
  | "partial"
  | "first"
  | "second"
  | "logout";
const scenarioModes = [
  "401",
  "403",
  "429",
  "503",
  "empty",
  "partial",
  "first",
  "second",
  "logout",
] as const;
let failureMode = (params.get("fault") ?? "empty") as FailureMode;
let failureAccount = "first-user";
let failureHeld = false;
window.addEventListener("fixture-mr009-source", (event) => {
  if (!mrFailureScenario) return rejected("MR009 event outside scenario");
  const next = (event as CustomEvent<{ mode: FailureMode; hold?: boolean }>)
    .detail;
  if (!scenarioModes.includes(next.mode))
    return rejected("invalid synthetic source state");
  failureMode = next.mode;
  failureHeld = next.hold === true;
  if (next.mode === "first") failureAccount = "first-user";
  if (next.mode === "second") failureAccount = "second-user";
});

window.addEventListener("fixture-hold-page", () => {
  hold = true;
});
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    trace(command, args);
    switch (command) {
      case "github_work_accounts":
        if (mrFailureScenario)
          return rejected("opted-out GitHub account lookup");
        return [{ host: gh, login: "gh-viewer" }] as T;
      case "gitlab_work_hosts":
        if (mrFailureScenario)
          return (failureMode === "logout" ? [] : [gl]) as T;
        return [gl, secondary] as T;
      case "gitlab_work_accounts":
        if (mrFailureScenario) {
          document.documentElement.dataset.fixtureFailureAccount =
            failureMode === "logout" ? "none" : failureAccount;
          return (
            failureMode === "logout"
              ? []
              : [
                  {
                    host: gl,
                    login: failureAccount,
                    accountId: failureAccount === "first-user" ? "42" : "43",
                  },
                ]
          ) as T;
        }
        return [
          { host: gl, login: "gl-viewer", accountId: "42" },
          { host: secondary, login: "shadow-viewer", accountId: "84" },
        ] as T;
      case "github_work_items":
        if (args?.status === "merged")
          return {
            items: [
              item("github", 501, gh, "team/project", "Merged GitHub exact"),
            ],
            truncated: false,
          } as T;
        if (args?.status === "closed")
          return {
            items: [
              item("github", 601, gh, "team/project", "Closed GitHub exact"),
            ],
            truncated: false,
          } as T;
        return { items: [first, other], truncated: true } as T;
      case "gitlab_work_items":
        if (mrFailureScenario) {
          if (args?.section !== "mine" || args?.status !== "open")
            return rejected("unexpected MR009 queue " + JSON.stringify(args));
          const mode = failureMode;
          if (Object.hasOwn(faultMessages, mode))
            throw { kind: "glab", message: faultMessages[mode as FaultCode] };
          if (failureHeld) await gate("mr009-account");
          return {
            items:
              mode === "first"
                ? [
                    item(
                      "gitlab",
                      17,
                      gl,
                      "team/project",
                      "First account only",
                      "first-user",
                    ),
                  ]
                : mode === "second"
                  ? [
                      item(
                        "gitlab",
                        18,
                        gl,
                        "team/project",
                        "Second account only",
                        "second-user",
                      ),
                    ]
                  : [],
            truncated: mode === "partial",
          } as T;
        }
        if (args?.section === "team") {
          const labels = args.labels as string[];
          return {
            items: [second, shadow].filter(
              (x) =>
                (x.labels ?? []).some((v) => labels.includes(v)) ||
                labels.includes("fixture-team"),
            ),
            truncated: false,
          } as T;
        }
        if (args?.section === "mentioned")
          return {
            items: [
              item("gitlab", 901, gl, "team/project", "Mentioned GitLab exact"),
              item(
                "gitlab",
                901,
                secondary,
                "team/project",
                "Mentioned Shadow exact",
              ),
            ],
            truncated: false,
          } as T;
        if (args?.status === "merged")
          return {
            items: [
              item("gitlab", 502, gl, "team/project", "Merged GitLab exact"),
            ],
            truncated: false,
          } as T;
        if (args?.status === "closed")
          return {
            items: [
              item("gitlab", 602, gl, "team/project", "Closed GitLab exact"),
            ],
            truncated: false,
          } as T;
        return { items: [second, shadow], truncated: false } as T;
      case "gitlab_work_mr_statuses":
        if (!Array.isArray(args?.urls)) return rejected(command + ":urls");
        if (mrFailureScenario)
          return (args.urls as string[]).map((url) => ({
            url,
            pipelineStatus: null,
            approved: null,
            myReview: null,
          })) as T;
        return (args.urls as string[]).map((url) => ({
          url,
          pipelineStatus: url.startsWith("https://" + gl + "/")
            ? "failed"
            : null,
          approved: url.startsWith("https://" + gl + "/") ? false : null,
          myReview: url.startsWith("https://" + gl + "/") ? "lgtm" : null,
        })) as T;
      case "gitlab_work_todos":
        return { items: [...todos], truncated: false } as T;
      case "gitlab_work_todo_done":
        if (args?.host !== gl || args?.id !== "9007199254740993")
          return rejected(command);
        todos = todos.filter(
          (todo) => todo.host !== args.host || todo.id !== args.id,
        );
        return undefined as T;
      case "record_diagnostic_event":
        return undefined as T;
      case "app_store_lock_acquire":
        if (args?.store !== "settings.json")
          return rejected(command + ":" + args?.store);
        return "fixture-settings-lock" as T;
      case "app_store_lock_release":
        if (args?.id !== "fixture-settings-lock") return rejected(command);
        return undefined as T;
      case "work_repo_page": {
        const req = args?.request as WorkRepoPageRequest;
        if (
          req.provider !== "github" ||
          req.host !== gh ||
          req.repoFullName !== "team/project" ||
          req.login !== "gh-viewer" ||
          req.status !== "open"
        )
          return rejected(
            "unexpected work_repo_page scope: " + JSON.stringify(req),
          );
        if (hold) {
          hold = false;
          await gate("late-page");
          return {
            items: [
              item(
                "github",
                999,
                gh,
                "team/project",
                "Stale page must not reappear",
              ),
            ],
            nextCursor: null,
          } as T;
        }
        switch (req.cursor) {
          case null:
            // Native boundary returns short pages. Host/provider/path decoys and
            // overlapping items must not count toward this 200-unique-row action.
            return {
              items: [first, second, other, ...sequence(2, 101)],
              nextCursor: "page-b",
            } as T;
          case "page-b":
            return {
              items: [item("github", 101), ...sequence(102, 201)],
              nextCursor: "page-c",
            } as T;
          case "page-c":
            if (!failed) {
              failed = true;
              throw Error("Synthetic transient pagination failure");
            }
            return {
              items: [item("github", 201), ...sequence(202, 261)],
              nextCursor: null,
            } as T;
          default:
            return rejected("unexpected cursor " + req.cursor);
        }
      }
      default:
        return rejected(command);
    }
  },
});
Object.defineProperty(globalThis, "isTauri", {
  value: true,
  configurable: true,
});
mockWindows("main");
mockIPC(
  async (command, args) => {
    trace(command, args);
    const a = args as { key?: string; value?: unknown };
    switch (command) {
      case "plugin:store|load":
        return 1;
      case "plugin:store|get":
        return a.key === "settings" ? [settings, true] : [null, false];
      case "plugin:store|set":
        if (a.key !== "settings") return rejected(command + ":" + a.key);
        settings = a.value;
        return undefined;
      case "plugin:store|entries":
        return [["settings", settings]];
      case "plugin:store|reload":
        settings = structuredClone(diskSettings);
        return undefined;
      case "plugin:store|save":
        diskSettings = structuredClone(settings);
        sessionStorage.setItem(key, JSON.stringify(diskSettings));
        return undefined;
      case "plugin:app|identifier":
        return "io.github.flowforever.gitdesktop";
      case "plugin:app|version":
        return "0.15.111";
      case "record_diagnostic_event":
        return undefined;
      default:
        return rejected(command);
    }
  },
  { shouldMockEvents: true },
);
document.documentElement.dataset.fixtureCalls = "[]";
useUiStore.getState().openMyWork();

function Fixture() {
  const view = useUiStore((s) => s.view);
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <PanelPortalBoundary>
          <div className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
            <WorkDocumentBar titleBar />
            <div className="gd-desktop-content flex min-h-0 min-w-0 flex-1 flex-col overflow-clip">
              {view === "settings" && <SettingsScreen />}
              {/* App.tsx keeps this real Activity/Portal boundary mounted. A
                  test-only remount would incorrectly erase transient filters. */}
              <TabPanel active={view === "mywork"}>
                <div
                  id="work-home-panel"
                  role="tabpanel"
                  aria-labelledby="work-tab-home"
                  className="flex min-h-0 flex-1 flex-col"
                >
                  <MyWorkScreen active={view === "mywork"} />
                </div>
              </TabPanel>
            </div>
          </div>
          {mrFailureScenario && <ErrorDialog />}
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
createRoot(document.getElementById("root")!).render(<Fixture />);
