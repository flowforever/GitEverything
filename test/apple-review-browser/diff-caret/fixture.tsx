import { QueryClientProvider } from "@tanstack/react-query";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import "@/App.css";
import "@git-diff-view/react/styles/diff-view.css";
import "@/features/pulls/review-workbench.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useMrChatStore } from "@/features/pulls/mr-chat/store";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import {
  branchRulesOptions,
  sharedBranchRulesOptions,
} from "@/lib/branch-rules/queries";
import { EMPTY_BRANCH_RULES } from "@/lib/branch-rules/types";
import type { ExpectedGitLabComparison, PrDetails } from "@/lib/git/types";
import { useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { MrDocumentDraftScope } from "@/lib/pulls/mr-document-drafts";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { useUiStore } from "@/lib/stores/ui";
import { documentId } from "@/lib/stores/work-documents";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";
import { conversationReads } from "../conversation-fixture-data";

const identity = {
  host: "git.example.test",
  repoFullName: "team/diff-caret",
  number: 7,
};
const repoPath = "/fixture/diff-caret";
const source = "feat/immutable-caret";
const url = "https://git.example.test/team/diff-caret/-/merge_requests/7";
const headA = "a".repeat(40),
  base = "b".repeat(40),
  start = "c".repeat(40);
const a: ExpectedGitLabComparison = {
  headSha: headA,
  targetBranch: "master",
  refs: { baseSha: base, startSha: start, headSha: headA },
};
// All snapshots have CRLF bytes, including both sides of the real MR diff.
// The normal rendered copy contract is LF, not a lossy reconstruction of the
// original immutable bytes. Non-BMP scalars and CJK are deliberately distinct.
const oldCode =
  "// 😀旧侧 Alpha\r\nconst before = '旧值🦊';\r\n// shared 文本\r\n";
const newCode =
  "// 🧪新侧 Beta\r\nconst after = '新值🐱';\r\n// shared 文本\r\n";
const oldMd = "# 😀旧标题\r\n\r\n旧正文 **粗体** 🦊\r\n";
const newMd = "# 🧪新标题\r\n\r\n新正文 **新加粗** 🐱\r\n";
const ordinaryPath = "ordinary.ts";
const ordinary = "// 😀普通源文件\r\nconst value = '普通🦊';\r\n// 最后一行";
const cases = [
  {
    path: "unicode.ts",
    oldPath: "unicode.ts",
    before: oldCode,
    after: newCode,
    additions: 2,
    deletions: 2,
    patch:
      "diff --git a/unicode.ts b/unicode.ts\n--- a/unicode.ts\n+++ b/unicode.ts\n@@ -1,3 +1,3 @@\n-// 😀旧侧 Alpha\r\n-const before = '旧值🦊';\r\n+// 🧪新侧 Beta\r\n+const after = '新值🐱';\r\n // shared 文本\r\n",
  },
  {
    path: "unicode.md",
    oldPath: "unicode.md",
    before: oldMd,
    after: newMd,
    additions: 2,
    deletions: 2,
    patch:
      "diff --git a/unicode.md b/unicode.md\n--- a/unicode.md\n+++ b/unicode.md\n@@ -1,3 +1,3 @@\n-# 😀旧标题\r\n+# 🧪新标题\r\n \r\n-旧正文 **粗体** 🦊\r\n+新正文 **新加粗** 🐱\r\n",
  },
];
const files = cases.map(({ path, additions, deletions }) => ({
  path,
  additions,
  deletions,
}));
const patch = cases.map((f) => f.patch).join("");
const reads = conversationReads({
  ...identity,
  source,
  url,
  headSha: headA,
  files,
  diff: patch,
  reviewCenter: true,
});
const details = {
  ...(reads.get("forge_pr_view") as PrDetails),
  body: "Immutable Unicode caret fixture overview",
  gitlabDiffRefs: a.refs,
};
const root = document.documentElement;
root.dataset.appBrand = "giteverything";
root.dataset.refreshTrace = "[]";
root.dataset.refreshViolation = "";
const trace: Array<{ command: string; args?: Record<string, unknown> }> = [];
const record = (command: string, args?: Record<string, unknown>) => {
  trace.push({ command, args });
  root.dataset.refreshTrace = JSON.stringify(trace);
};
const violation = (message: string): never => {
  root.dataset.refreshViolation = [root.dataset.refreshViolation, message]
    .filter(Boolean)
    .join("; ");
  throw Error(message);
};
const expect = (condition: unknown, message: string) => {
  if (!condition) violation(message);
};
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
      name: "diff-caret",
      repoName: "diff-caret",
      path: repoPath,
      owner: "team",
      host: identity.host,
      provider: "gitlab" as const,
      visibility: "private" as const,
      isFork: false,
      lastOpenedAt: "2026-10-01T08:00:00Z",
    },
  ],
};
const stores = new Map<
  number,
  { name: string; data: Record<string, unknown> }
>();
mockWindows("main");
mockIPC(
  (command, raw) => {
    const args = (raw ?? {}) as Record<string, unknown>;
    if (command === "plugin:store|load") {
      const name = String(args.path);
      expect(
        /^(settings|pr-reviews|notifications|notification-overrides|analytics|pr-review-drafts|jira-links|repo-lens|mr-chat|agent-sessions)\.json$/.test(
          name,
        ),
        "unexpected store " + name,
      );
      const existing = [...stores].find(([, s]) => s.name === name);
      if (existing) return existing[0];
      const rid = stores.size + 1;
      stores.set(rid, {
        name,
        data: name === "settings.json" ? { settings } : {},
      });
      return rid;
    }
    if (command.startsWith("plugin:store|")) {
      const store = stores.get(Number(args.rid));
      if (!store) return violation("unknown store");
      const key = String(args.key);
      if (command === "plugin:store|get")
        return [store.data[key] ?? null, Object.hasOwn(store.data, key)];
      if (command === "plugin:store|has") return Object.hasOwn(store.data, key);
      if (command === "plugin:store|entries") return Object.entries(store.data);
      if (command === "plugin:store|reload") return;
      // No staged review drafts or settings writes are intended in this case.
      if (
        store.name === "settings.json" &&
        command === "plugin:store|set" &&
        key === "settings"
      ) {
        store.data[key] = args.value;
        return;
      }
      if (store.name === "settings.json" && command === "plugin:store|save")
        return;
      record(command, { store: store.name, ...args });
      return violation("unexpected fixture store mutation " + command);
    }
    return violation("unexpected isolated IPC command " + command);
  },
  { shouldMockEvents: true },
);
const bytes = (text: string) => {
  const encoded = new TextEncoder().encode(text);
  return {
    base64: btoa(String.fromCharCode(...encoded)),
    size: encoded.length,
    mime: null,
    tooLarge: false,
  };
};
root.dataset.fixtureSnapshotBytes = JSON.stringify({
  codeOld: bytes(oldCode),
  codeNew: bytes(newCode),
  markdownOld: bytes(oldMd),
  markdownNew: bytes(newMd),
  ordinary: bytes(ordinary),
});
root.dataset.fixtureInput = "[]";
// Observe the browser's actual trusted keyboard-generated Copy event, never
// dispatch a copy event or alter the selected DOM/clipboard data here.
document.addEventListener(
  "copy",
  (e) => {
    const list = JSON.parse(root.dataset.fixtureInput || "[]");
    list.push({
      type: e.type,
      trusted: e.isTrusted,
      text: document.getSelection()?.toString(),
    });
    root.dataset.fixtureInput = JSON.stringify(list);
  },
  true,
);
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (command.includes("diagnostic")) return undefined as T;
    record(command, args);
    if (command === "git_repo_identity") return (repoPath + "/.git") as T;
    if (command === "repo_origin_path")
      return {
        path: identity.repoFullName,
        host: identity.host,
        authority: identity.host,
        provider: "gitlab",
      } as T;
    const exactMr = () =>
      expect(
        args?.repoPath === repoPath &&
          args?.number === identity.number &&
          args?.lens === "origin",
        "incorrect MR read identity",
      );
    if (command === "forge_pr_view") {
      exactMr();
      return structuredClone(details) as T;
    }
    if (command === "forge_pr_diff") {
      exactMr();
      expect(
        !args?.expectedComparison ||
          JSON.stringify(args.expectedComparison) === JSON.stringify(a),
        "wrong comparison",
      );
      return patch as T;
    }
    if (command === "git_pr_snapshot_comparison") {
      exactMr();
      expect(args?.headSha === headA, "wrong comparison head");
      const f = cases.find((f) => f.path === args?.filePath);
      if (!f) return violation("unknown comparison path");
      return {
        baseSha: base,
        headSha: headA,
        oldPath: f.oldPath,
        newPath: f.path,
        before: bytes(f.before),
        after: bytes(f.after),
        patch: f.patch,
      } as T;
    }
    if (command === "git_pr_snapshot_files") {
      exactMr();
      expect(args?.headSha === headA, "wrong files head");
      return [
        ...cases.map((f) => ({ path: f.path, undecodable: false })),
        { path: ordinaryPath, undecodable: false },
      ] as T;
    }
    if (command === "git_pr_snapshot_file") {
      expect(
        args?.repoPath === repoPath &&
          args?.lens === "origin" &&
          args?.headSha === headA,
        "wrong file snapshot identity",
      );
      if (args?.filePath === ordinaryPath) return bytes(ordinary) as T;
      const f = cases.find((f) => f.path === args?.filePath);
      if (!f) return violation("unknown snapshot path");
      return bytes(f.after) as T;
    }
    if (command === "git_file_base64") {
      expect(
        args?.repoPath === repoPath &&
          [base, headA].includes(String(args?.rev)),
        "wrong file revision",
      );
      const f = cases.find((f) =>
        args?.rev === base
          ? f.oldPath === args?.filePath
          : f.path === args?.filePath,
      );
      if (!f) return violation("unknown file revision");
      const t = args?.rev === base ? f.before : f.after;
      return bytes(t) as T;
    }
    if (command === "system_health")
      return {
        system: { os: "linux", osVersion: "test", arch: "x64" },
        tools: [],
      } as T;
    if (
      command === "get_secret" ||
      command === "git_find_remote_pr_resolve" ||
      command === "read_repo_syntax"
    )
      return null as T;
    if (command === "forge_repo_labels") return [] as T;
    if (command === "git_objects_present") return false as T;
    if (command === "agent_progress_settings")
      return { scopeRoots: [], autoTrackRegistered: false } as T;
    if (reads.has(command)) return structuredClone(reads.get(command)) as T;
    return violation("unexpected fixture command " + command);
  },
});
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
function Fixture() {
  useHotkeysListener();
  return (
    <div className="flex h-dvh min-h-0 min-w-0 flex-col overflow-hidden">
      <MrDocumentDraftScope id={documentId(identity)}>
        <RemotePrView
          repoPath={repoPath}
          number={identity.number}
          retainedDocument
        />
      </MrDocumentDraftScope>
      <Toaster />
    </div>
  );
}
async function startFixture() {
  await new Promise<void>((onApplied) =>
    useUiStore
      .getState()
      .openRepo({ root: repoPath, name: "diff-caret" }, { onApplied }),
  );
  await new Promise<void>((onApplied) =>
    useUiStore.getState().openPr({
      kind: "remote",
      ref: String(identity.number),
      repoPath,
      repoName: "diff-caret",
      section: "conversation",
      document: {
        ...identity,
        title: "Immutable Unicode caret fixture",
        repoPath,
        repoName: "diff-caret",
        url,
      },
      onApplied,
    }),
  );
  const mount = document.getElementById("root");
  if (!mount) throw Error("missing mount");
  createRoot(mount).render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <PanelPortalBoundary>
          <Fixture />
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
void startFixture();
