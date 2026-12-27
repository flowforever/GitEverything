import { QueryClientProvider } from "@tanstack/react-query";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import "@/App.css";
import "@git-diff-view/react/styles/diff-view.css";
import "@/features/pulls/review-workbench.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkDocumentBar } from "@/features/mywork/WorkDocumentBar";
import { RepositorySourcePanel } from "@/features/pulls/definition/RepositorySourcePanel";
import { useMrChatStore } from "@/features/pulls/mr-chat/store";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import { TabPanel } from "@/features/repository/TabPanel";
import {
  branchRulesOptions,
  sharedBranchRulesOptions,
} from "@/lib/branch-rules/queries";
import { EMPTY_BRANCH_RULES } from "@/lib/branch-rules/types";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { useUiStore } from "@/lib/stores/ui";
import {
  focusedRepositorySource,
  repositoryDocumentId,
} from "@/lib/stores/work-documents";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";
import { conversationReads } from "../conversation-fixture-data";

const identity = {
  host: "git.example.test",
  repoFullName: "team/navigation",
  number: 7,
};
const repoPath = "/fixture/navigation";
const headSha = "a".repeat(40);
const baseSha = "b".repeat(40);
const scenario = new URLSearchParams(location.search).get("scenario");
const workspace =
  scenario === "workspace" || scenario === "duplicate-workspace";
const external = scenario === "cross-repo";
const member = scenario === "member";
const partial = scenario === "partial-references";
const toolbar = scenario === "toolbar";
let toolbarLock: string | null = null;
let toolbarLockSequence = 0;
const unavailableReference = "src/too-large-reference.ts";
const main = workspace ? "apps/web/src/index.ts" : "src/main.ts";
const math = "src/math.ts";
const consumer = "src/consumer.ts";
const decoy = "src/decoy.ts";
const source = "feat/navigation";
const url = "https://git.example.test/team/navigation/-/merge_requests/7";
const oldBasic = {
  [main]:
    'import { total } from "./math";\nconst local = 17;\nexport const result = local + total();\n',
  [math]:
    "// unchanged source at the new snapshot\nexport function total() { return 90; }\n",
  [consumer]:
    'import { total } from "./math";\n\nexport const newConsumer = total();\n',
  [decoy]:
    "function total() { return 12; }\nexport const unrelated = total();\n",
};
const newerBasic = {
  [main]:
    'import { total } from "./math";\n\nconst local = 97;\nexport const result = local + total() + 1;\n',
  [math]:
    "// unchanged source at the new snapshot\nexport function total() { return 90; }\n",
  [consumer]:
    'import { total } from "./math";\n\nexport const newConsumer = total();\n',
  [decoy]:
    "function total() { return 12; }\nexport const unrelated = total();\n",
} as Record<string, string>;
// Only main is changed. The unchanged files are deliberately absent from
// MR diff entries so source navigation must read from the exact snapshot.
const basicPatch = [
  "diff --git a/src/main.ts b/src/main.ts",
  "index 1111aaa..2222bbb 100644",
  "--- a/src/main.ts",
  "+++ b/src/main.ts",
  "@@ -1,3 +1,4 @@",
  ' import { total } from "./math";',
  "-const local = 17;",
  "-export const result = local + total();",
  "+",
  "+const local = 97;",
  "+export const result = local + total() + 1;",
  "",
].join("\n");
const workspaceImports = [
  'import { workspaceTotal } from "@demo/utils/math";',
  'import { leafValue } from "@/barrel";',
];
const workspaceOldLine = "export const result = workspaceTotal() + leafValue;";
const workspaceNewLine =
  "export const result = workspaceTotal() + leafValue + 1;";
const manifest = '{"name":"@demo/utils","exports":{"./math":"./src/math.ts"}}';
const workspaceFiles = {
  "package.json": '{"private":true,"workspaces":["apps/*","packages/*"]}',
  "apps/web/tsconfig.json": '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}',
  "apps/web/src/barrel.ts": 'export { leafValue } from "./leaf";\n',
  "apps/web/src/leaf.ts":
    "// exact tracked alias target\nexport const leafValue = 7;\n",
  "packages/utils/package.json": manifest,
  "packages/utils/src/math.ts":
    "// exact unbuilt tracked workspace export\nexport function workspaceTotal() { return 73; }\n",
  ...(scenario === "duplicate-workspace"
    ? {
        "packages/duplicate/package.json": manifest,
        "packages/duplicate/src/math.ts":
          "export function workspaceTotal() { return 999; }\n",
      }
    : {}),
};
const workspaceOld = {
  ...workspaceFiles,
  [main]: [...workspaceImports, workspaceOldLine, ""].join("\n"),
};
const workspaceNew = {
  ...workspaceFiles,
  [main]: [...workspaceImports, workspaceNewLine, ""].join("\n"),
};
const workspacePatch = [
  "diff --git a/" + main + " b/" + main,
  "index 1111aaa..2222bbb 100644",
  "--- a/" + main,
  "+++ b/" + main,
  "@@ -1,3 +1,3 @@",
  ...workspaceImports.map((line) => " " + line),
  "-" + workspaceOldLine,
  "+" + workspaceNewLine,
  "",
].join("\n");
const externalImport = 'import { externalCount } from "@team/sdk";';
const externalOldLine = "export const result = externalCount();";
const externalNewLine = "export const result = externalCount() + 1;";
// No lockfile and no workspace manifest: the production resolver must ask
// explicitly about a registered local source. Never call a registry or remote.
const externalOld = {
  [main]: [externalImport, externalOldLine, ""].join("\n"),
};
const externalNew = {
  [main]: [externalImport, externalNewLine, ""].join("\n"),
};
const externalPatch = [
  "diff --git a/" + main + " b/" + main,
  "index 1111aaa..2222bbb 100644",
  "--- a/" + main,
  "+++ b/" + main,
  "@@ -1,2 +1,2 @@",
  " " + externalImport,
  "-" + externalOldLine,
  "+" + externalNewLine,
  "",
].join("\n");
const memberOld = {
  [main]:
    "class Counter {\n  private value = 17;\n  read() { return this.value; }\n}\n",
};
const memberNew = {
  [main]:
    "class Counter {\n  // retained exact new snapshot\n  private value = 97;\n  read() { return this.value + 1; }\n}\n",
};
const memberPatch = [
  "diff --git a/" + main + " b/" + main,
  "index 1111aaa..2222bbb 100644",
  "--- a/" + main,
  "+++ b/" + main,
  "@@ -1,4 +1,5 @@",
  " class Counter {",
  "-  private value = 17;",
  "-  read() { return this.value; }",
  "+  // retained exact new snapshot",
  "+  private value = 97;",
  "+  read() { return this.value + 1; }",
  " }",
  "",
].join("\n");
const old = member
  ? memberOld
  : external
    ? externalOld
    : workspace
      ? workspaceOld
      : oldBasic;
const newer = member
  ? memberNew
  : external
    ? externalNew
    : workspace
      ? workspaceNew
      : newerBasic;
const patch = member
  ? memberPatch
  : external
    ? externalPatch
    : workspace
      ? workspacePatch
      : basicPatch;
const files = [
  {
    path: main,
    additions: workspace || external ? 1 : 3,
    deletions: workspace || external ? 1 : 2,
  },
];
const selectedRepo = "/fixture/sdk-verified";
const shadowRepo = "/fixture/sdk-shadow";
const pinnedCommit = "c".repeat(40);
const latestCommit = "e".repeat(40);
const shadowCommit = "d".repeat(40);
const sourceFile = "packages/sdk/src/index.ts";
const sourceManifest = "packages/sdk/package.json";
function packageRevision(
  repo: unknown,
  revision: unknown,
): Record<string, string> | null {
  if (repo === selectedRepo && revision === pinnedCommit)
    return {
      [sourceManifest]:
        '{"name":"@team/sdk","version":"2.4.1","exports":"./src/index.ts"}',
      [sourceFile]:
        "// immutable version 2.4.1\nexport function externalCount() { return 241; }\n",
    };
  if (repo === selectedRepo && revision === latestCommit)
    return {
      [sourceManifest]:
        '{"name":"@team/sdk","version":"9.0.0","exports":"./src/index.ts"}',
      [sourceFile]: "export function externalCount() { return 900; }\n",
    };
  if (repo === shadowRepo && revision === shadowCommit)
    return {
      [sourceManifest]:
        '{"name":"@team/sdk","version":"2.4.1","exports":"./src/index.ts"}',
      [sourceFile]: "export function externalCount() { return 999; }\n",
    };
  return null;
}
const reads = conversationReads({
  ...identity,
  source,
  url,
  headSha,
  files,
  diff: patch,
});
const trace: Array<{ command: string; args?: Record<string, unknown> }> = [];
function record(command: string, args?: Record<string, unknown>) {
  trace.push({ command, args });
  document.documentElement.dataset.navigationTrace = JSON.stringify(trace);
}
const bytes = (text: string) => ({
  base64: btoa(text),
  size: new TextEncoder().encode(text).length,
  mime: null,
  tooLarge: false,
});
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (command.includes("diagnostic")) return undefined as T;
    record(command, args);
    if (toolbar && command === "app_store_lock_acquire") {
      if (args?.store !== "settings.json" || toolbarLock !== null)
        throw Error("Unexpected synthetic toolbar lock acquire");
      toolbarLock = "toolbar-settings-lock-" + ++toolbarLockSequence;
      return toolbarLock as T;
    }
    if (toolbar && command === "app_store_lock_release") {
      if (!toolbarLock || args?.id !== toolbarLock)
        throw Error("Unexpected synthetic toolbar lock release");
      toolbarLock = null;
      return undefined as T;
    }
    if (
      [
        "git_pr_snapshot_files",
        "git_pr_snapshot_file",
        "git_pr_snapshot_comparison",
      ].includes(command)
    ) {
      if (
        args?.repoPath !== repoPath ||
        args?.lens !== "origin" ||
        ![headSha, baseSha].includes(String(args?.headSha))
      )
        throw Error("Unexpected immutable snapshot identity");
      const data = (args.headSha === headSha ? newer : old) as Record<
        string,
        string
      >;
      if (command === "git_pr_snapshot_files") {
        if (args.number !== identity.number) throw Error("Wrong MR listing");
        return [
          ...Object.keys(data),
          ...(partial ? [unavailableReference] : []),
        ].map((path) => ({
          path,
          undecodable: false,
        })) as T;
      }
      if (command === "git_pr_snapshot_comparison") {
        if (
          args.number !== identity.number ||
          args.headSha !== headSha ||
          args.filePath !== main
        )
          throw Error("Wrong MR comparison");
        return {
          headSha,
          baseSha,
          oldPath: main,
          newPath: main,
          before: bytes(old[main]),
          after: bytes(newer[main]),
          patch,
        } as T;
      }
      // Listed but genuinely unavailable from the read boundary, not a
      // fabricated UI state. All other exact snapshot bytes remain readable.
      if (partial && args.filePath === unavailableReference)
        return {
          base64: null,
          size: 20_000_001,
          mime: null,
          tooLarge: true,
        } as T;
      if (
        typeof args.filePath !== "string" ||
        !Object.hasOwn(data, args.filePath)
      )
        throw Error("Unknown synthetic file");
      return bytes(data[args.filePath]) as T;
    }
    if (external && command === "git_code_source_refs") {
      if (
        ![selectedRepo, shadowRepo].includes(String(args?.repoPath)) ||
        args?.kind !== "tag"
      )
        throw Error("Unexpected source refs identity");
      return ["v9.0.0", "v2.4.1"] as T;
    }
    if (external && command === "git_code_source_commit") {
      if (
        args?.kind !== "tag" ||
        !["v2.4.1", "v9.0.0"].includes(String(args.name))
      )
        throw Error("Unexpected source version selection");
      if (args.repoPath === selectedRepo)
        return (args.name === "v2.4.1" ? pinnedCommit : latestCommit) as T;
      if (args.repoPath === shadowRepo) return shadowCommit as T;
      throw Error("Unexpected package repository");
    }
    if (
      external &&
      ["git_code_snapshot_listing", "git_code_snapshot_file"].includes(command)
    ) {
      const data = packageRevision(args?.repoPath, args?.revision);
      if (!data)
        throw Error(
          "External source request did not use a verified immutable revision",
        );
      if (command === "git_code_snapshot_listing")
        return {
          revision: args?.revision,
          paths: Object.keys(data).map((path) => ({
            path,
            undecodable: false,
          })),
        } as T;
      if (
        typeof args?.filePath !== "string" ||
        !Object.hasOwn(data, args.filePath)
      )
        throw Error("Unexpected source path");
      return bytes(data[args.filePath]) as T;
    }
    if (
      external &&
      command === "repo_origin_path" &&
      [selectedRepo, shadowRepo].includes(String(args?.repoPath))
    )
      return {
        path: args?.repoPath === selectedRepo ? "team/sdk" : "another-team/sdk",
        host:
          args?.repoPath === selectedRepo
            ? "git.example.test"
            : "shadow.example.test",
        authority:
          args?.repoPath === selectedRepo
            ? "git.example.test"
            : "shadow.example.test",
        provider: "gitlab",
      } as T;
    if (reads.has(command)) return reads.get(command) as T;
    if (command === "repo_origin_path")
      return {
        path: identity.repoFullName,
        host: identity.host,
        authority: identity.host,
        provider: "gitlab",
      } as T;
    if (command === "agent_progress_settings")
      return { scopeRoots: [], autoTrackRegistered: false } as T;
    throw Error("Unexpected synthetic transport command: " + command);
  },
});
const settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  diffViewMode: "split" as const,
  diffFileListCollapsed: false,
  autoCheckUpdates: false,
  seenGuideNudge: true,
  theme:
    new URLSearchParams(location.search).get("theme") === "dark"
      ? ("dark" as const)
      : ("light" as const),
  recentRepos: [
    {
      name: "navigation",
      repoName: "navigation",
      path: repoPath,
      owner: "team",
      host: identity.host,
      provider: "gitlab" as const,
      visibility: "private" as const,
      isFork: false,
      lastOpenedAt: "2026-10-01T08:00:00Z",
    },
    ...(external
      ? [
          {
            name: "sdk",
            repoName: "sdk",
            path: selectedRepo,
            owner: "team",
            host: "git.example.test",
            provider: "gitlab" as const,
            visibility: "private" as const,
            isFork: false,
            lastOpenedAt: "2026-10-01T08:00:00Z",
          },
          {
            name: "sdk",
            repoName: "sdk",
            path: shadowRepo,
            owner: "another-team",
            host: "shadow.example.test",
            provider: "gitlab" as const,
            visibility: "private" as const,
            isFork: false,
            lastOpenedAt: "2026-10-01T08:00:00Z",
          },
        ]
      : []),
  ],
};
// loadSettings() in the resolver uses the real native store API directly.
// Supply a synthetic, read-only settings store at that service boundary;
// all settings writes are rejected and logged for this source-navigation case.
if (external) {
  mockWindows("main");
  mockIPC(
    (command, args) => {
      if (command === "plugin:store|load") return 1;
      if (command === "plugin:store|get")
        return (args as { key?: string })?.key === "settings"
          ? [settings, true]
          : [null, false];
      if (command === "plugin:store|entries") return [["settings", settings]];
      record(command, args as Record<string, unknown> | undefined);
      throw Error("Unexpected isolated cross-repo IPC command: " + command);
    },
    { shouldMockEvents: true },
  );
}
if (toolbar) {
  // Synthetic settings backend only. Observe exact committed settings at
  // store save; do not mutate renderer state or intercept clipboard API.
  const stores = new Map<
    number,
    { name: string; data: Record<string, unknown> }
  >();
  const committed: unknown[] = [];
  mockWindows("main");
  mockIPC(
    (command, raw) => {
      const args = (raw ?? {}) as Record<string, unknown>;
      if (command === "plugin:store|load") {
        const name = String(args.path);
        if (
          !/^(settings|pr-reviews|notifications|notification-overrides|analytics|pr-review-drafts|jira-links|repo-lens|mr-chat|agent-sessions)\.json$/.test(
            name,
          )
        )
          throw Error("Unexpected isolated toolbar store " + name);
        const old = [...stores].find(([, s]) => s.name === name);
        if (old) return old[0];
        const rid = stores.size + 1;
        stores.set(rid, {
          name,
          data: name === "settings.json" ? { settings } : {},
        });
        return rid;
      }
      if (command.startsWith("plugin:store|")) {
        const store = stores.get(Number(args.rid));
        if (!store) throw Error("Unknown synthetic store");
        const key = String(args.key);
        if (command === "plugin:store|get")
          return [store.data[key] ?? null, Object.hasOwn(store.data, key)];
        if (command === "plugin:store|entries")
          return Object.entries(store.data);
        if (command === "plugin:store|has")
          return Object.hasOwn(store.data, key);
        if (command === "plugin:store|reload") return;
        if (
          command === "plugin:store|set" &&
          store.name === "settings.json" &&
          key === "settings"
        ) {
          store.data[key] = args.value;
          return;
        }
        if (command === "plugin:store|save" && store.name === "settings.json") {
          committed.push(structuredClone(store.data.settings));
          document.documentElement.dataset.navigationToolbarSettings =
            JSON.stringify(committed);
          return;
        }
      }
      record(command, args);
      throw Error("Unexpected isolated toolbar IPC command " + command);
    },
    { shouldMockEvents: true },
  );
}
document.documentElement.dataset.appBrand = "giteverything";
document.documentElement.dataset.navigationTrace = "[]";
commitTheme(settings);
queryClient.setDefaultOptions({ queries: { retry: false } });
queryClient.setQueryData(settingsKeys.settings, settings);
queryClient.setQueryData(
  branchRulesOptions(repoPath).queryKey,
  EMPTY_BRANCH_RULES,
);
queryClient.setQueryData(
  sharedBranchRulesOptions(repoPath).queryKey,
  EMPTY_BRANCH_RULES,
);
useDiffLayoutStore.setState({ mrChatCollapsed: true });
useMrChatStore.setState({ hydrated: true });
// Match App's real source-panel / retained Review / WorkDocumentBar wiring.
// The resolver alone opens the repository source tab; the fixture never
// calls openRepositorySource or sets repositorySourceFocus itself.
function CrossRepoFrame() {
  const sourceDocument = useUiStore(focusedRepositorySource);
  const sourceTabId = sourceDocument
    ? repositoryDocumentId(sourceDocument)
    : null;
  return (
    <>
      <WorkDocumentBar />
      {sourceDocument?.sourceSnapshot && sourceTabId && (
        <RepositorySourcePanel
          key={sourceTabId + ":" + sourceDocument.sourceSnapshot.line}
          repoPath={sourceDocument.repoPath}
          snapshot={sourceDocument.sourceSnapshot}
          tabId={sourceTabId}
        />
      )}
      <TabPanel active={!sourceTabId}>
        <RemotePrView repoPath={repoPath} number={identity.number} />
      </TabPanel>
    </>
  );
}
const root = document.getElementById("root");
if (!root) throw Error("Missing mount");
async function start() {
  await new Promise<void>((onApplied) =>
    useUiStore
      .getState()
      .openRepo({ root: repoPath, name: "navigation" }, { onApplied }),
  );
  await new Promise<void>((onApplied) =>
    useUiStore.getState().openPr({
      kind: "remote",
      ref: String(identity.number),
      repoPath,
      repoName: "navigation",
      section: "files",
      document: {
        ...identity,
        title: "Exact source navigation",
        repoPath,
        repoName: "navigation",
        url,
      },
      onApplied,
    }),
  );
  createRoot(root!).render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <PanelPortalBoundary>
          <div className="flex h-dvh min-h-0 min-w-0 flex-col overflow-hidden">
            {external ? (
              <CrossRepoFrame />
            ) : (
              <RemotePrView repoPath={repoPath} number={identity.number} />
            )}
            <Toaster />
          </div>
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
void start();
