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
  repoFullName: "team/diff-media",
  number: 7,
};
const repoPath = "/fixture/diff-media";
const source = "feat/media";
const url = "https://git.example.test/team/diff-media/-/merge_requests/7";
const headA = "a".repeat(40),
  base = "b".repeat(40),
  start = "c".repeat(40);
const a: ExpectedGitLabComparison = {
  headSha: headA,
  targetBranch: "master",
  refs: { baseSha: base, startSha: start, headSha: headA },
};
// Fixed, generated RGBA PNGs (no file/network dependency): 4×3 red and 5×2 blue.
const oldPng =
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAYAAAC09K7GAAAAEklEQVR4nGP4z8DwHxkzEBQAAGHtF+mRbBMEAAAAAElFTkSuQmCC";
const newPng =
  "iVBORw0KGgoAAAANSUhEUgAAAAUAAAACCAYAAACQahZdAAAAEUlEQVR4nGNgYPj/HxNjEQQAjqkT7UTwgGQAAAAASUVORK5CYII=";
const oldSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="12"><rect width="16" height="12" fill="#ff0000"/></svg>';
const newSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="#0000ff"/></svg>';
const binaryCase = (path: string, before: string, after: string) => ({
  path,
  oldPath: path,
  before,
  after,
  additions: 0,
  deletions: 0,
  patch: `diff --git a/${path} b/${path}\nBinary files a/${path} and b/${path} differ\n`,
});
const cases = [
  {
    path: "added.ts",
    oldPath: null,
    before: null,
    after: "export const created = 42;\n// created tail\n",
    additions: 2,
    deletions: 0,
    patch:
      "diff --git a/added.ts b/added.ts\nnew file mode 100644\n--- /dev/null\n+++ b/added.ts\n@@ -0,0 +1,2 @@\n+export const created = 42;\n+// created tail\n",
  },
  {
    path: "deleted.ts",
    oldPath: "deleted.ts",
    before: "export const removed = 99;\n",
    after: null,
    additions: 0,
    deletions: 1,
    patch:
      "diff --git a/deleted.ts b/deleted.ts\ndeleted file mode 100644\n--- a/deleted.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-export const removed = 99;\n",
  },
  {
    path: "modified.ts",
    oldPath: "modified.ts",
    before: "// context\nexport const updated = 10;\n",
    after: "// context\nexport const updated = 20;\n",
    additions: 1,
    deletions: 1,
    patch:
      "diff --git a/modified.ts b/modified.ts\n--- a/modified.ts\n+++ b/modified.ts\n@@ -1,2 +1,2 @@\n // context\n-export const updated = 10;\n+export const updated = 20;\n",
  },
  {
    path: "renamed.ts",
    oldPath: "old-name.ts",
    before: "// retained line\nexport const renamed = 30;\n",
    after: "// retained line\nexport const renamed = 31;\n",
    additions: 1,
    deletions: 1,
    patch:
      "diff --git a/old-name.ts b/renamed.ts\nsimilarity index 73%\nrename from old-name.ts\nrename to renamed.ts\n--- a/old-name.ts\n+++ b/renamed.ts\n@@ -1,2 +1,2 @@\n // retained line\n-export const renamed = 30;\n+export const renamed = 31;\n",
  },
  {
    path: "opaque.dat",
    oldPath: "opaque.dat",
    before: null,
    after: null,
    additions: 0,
    deletions: 0,
    patch:
      "diff --git a/opaque.dat b/opaque.dat\nBinary files a/opaque.dat and b/opaque.dat differ\n",
  },
  {
    path: "guide.md",
    oldPath: "guide.md",
    before: "# Old heading\n\nOld **emphasis**.\n",
    after: "# New heading\n\nNew **emphasis**.\n",
    additions: 2,
    deletions: 2,
    patch:
      "diff --git a/guide.md b/guide.md\n--- a/guide.md\n+++ b/guide.md\n@@ -1,3 +1,3 @@\n-# Old heading\n+# New heading\n \n-Old **emphasis**.\n+New **emphasis**.\n",
  },
  binaryCase("raster.png", "fixture-png:" + oldPng, "fixture-png:" + newPng),
  binaryCase("refused.png", "fixture-png:" + oldPng, "fixture-too-large"),
  binaryCase(
    "not-image.png",
    "fixture-png:" + oldPng,
    "<html><body>Not an image</body></html>",
  ),
  {
    path: "vector.svg",
    oldPath: "vector.svg",
    before: oldSvg + "\n",
    after: newSvg + "\n",
    additions: 1,
    deletions: 1,
    patch: `diff --git a/vector.svg b/vector.svg\n--- a/vector.svg\n+++ b/vector.svg\n@@ -1 +1 @@\n-${oldSvg}\n+${newSvg}\n`,
  },
];
// Separate large-collection journey: realistic large full text beneath the
// hard comparison budget, and one file above it. No change to the regular
// fixture (or to the paired PERF measurement harness).
if (new URLSearchParams(location.search).has("large-collection")) {
  for (let i = 0; i < 102; i++) {
    const path = `mass/file-${String(i).padStart(3, "0")}.txt`;
    const count = i === 80 ? 1800 : i === 81 ? 6000 : 64;
    const lines = Array.from(
      { length: count },
      (_, line) => `line-${line + 1} file-${i} unchanged`,
    );
    const old = [...lines],
      next = [...lines];
    old[0] = `OLD file-${i} marker`;
    next[0] = `NEW file-${i} marker`;
    cases.push({
      path,
      oldPath: path,
      before: old.join("\n") + "\n",
      after: next.join("\n") + "\n",
      additions: 1,
      deletions: 1,
      patch: `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-${old[0]}\n+${next[0]}\n`,
    });
  }
}
const sourceOnly: Record<string, string> = {
  "context/deep/exact.ts":
    "export const exact = 72;\n\nexport const tail = 91;",
  "context/unrelated/other.ts": "export const wrong = 999;",
  "encoding/invalid.txt": "fixture-invalid-utf8",
  "encoding/nul.txt": "fixture-nul",
  "encoding/unknown.zqx":
    "<script>not an executable document</script>\nkept as text",
  "encoding/huge.txt": "fixture-too-large-text",
  "encoding/large.txt": Array.from(
    { length: 12000 },
    (_, i) => `line-${i + 1} immutable preview`,
  ).join("\n"),
};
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
  body: "Immutable media fixture overview",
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
// Only the explicitly separate layout-persistence journey simulates a durable
// native settings store across real Page.reload. Other fixture runs remain
// byte-for-byte behaviorally unchanged and no product preference is injected.
const layoutPersistence = new URLSearchParams(location.search).has(
  "layout-persist",
);
const layoutStorageKey = "ge-synthetic-diff-media-layout-mode";
const priorMode = layoutPersistence
  ? sessionStorage.getItem(layoutStorageKey)
  : null;
expect(
  priorMode === null || priorMode === "unified" || priorMode === "split",
  "invalid synthetic saved mode",
);
const settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  diffViewMode:
    priorMode === "unified" ? ("unified" as const) : ("split" as const),
  diffFileListCollapsed: false,
  autoCheckUpdates: false,
  seenGuideNudge: true,
  theme: "light" as const,
  recentRepos: [
    {
      name: "revision",
      repoName: "revision",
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
      if (store.name === "settings.json" && command === "plugin:store|save") {
        if (layoutPersistence) {
          const value = store.data.settings as typeof settings;
          expect(
            value.diffViewMode === "unified" || value.diffViewMode === "split",
            "invalid saved synthetic mode",
          );
          sessionStorage.setItem(layoutStorageKey, value.diffViewMode);
          const saved = JSON.parse(
            root.dataset.mediaLayoutWrites ?? "[]",
          ) as string[];
          saved.push(value.diffViewMode);
          root.dataset.mediaLayoutWrites = JSON.stringify(saved);
        }
        return;
      }
      record(command, { store: store.name, ...args });
      return violation("unexpected fixture store mutation " + command);
    }
    return violation("unexpected isolated IPC command " + command);
  },
  { shouldMockEvents: true },
);
const bytes = (text: string) => {
  if (text === "fixture-invalid-utf8" || text === "fixture-nul")
    return {
      base64: btoa(
        text === "fixture-invalid-utf8"
          ? String.fromCharCode(255, 254, 65)
          : "A\0B",
      ),
      size: 3,
      mime: null,
      tooLarge: false,
    };
  if (text === "fixture-too-large-text")
    return {
      base64: null,
      size: 100 * 1024 * 1024,
      mime: null,
      tooLarge: true,
    };
  if (text === "fixture-too-large")
    return {
      base64: null,
      size: 100 * 1024 * 1024,
      mime: "image/png",
      tooLarge: true,
    };
  if (text.startsWith("fixture-png:")) {
    const base64 = text.slice("fixture-png:".length);
    return {
      base64,
      size: atob(base64).length,
      mime: "image/png",
      tooLarge: false,
    };
  }
  return {
    base64: btoa(text),
    size: new TextEncoder().encode(text).length,
    mime: null,
    tooLarge: false,
  };
};
let layoutLock: string | null = null;
let layoutLockCount = 0;
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (command.includes("diagnostic")) return undefined as T;
    record(command, args);
    if (layoutPersistence && command === "app_store_lock_acquire") {
      expect(
        args?.store === "settings.json" && layoutLock === null,
        "wrong synthetic layout settings lock",
      );
      layoutLock = "media-layout-lock-" + ++layoutLockCount;
      return layoutLock as T;
    }
    if (layoutPersistence && command === "app_store_lock_release") {
      expect(
        layoutLock !== null && args?.id === layoutLock,
        "wrong synthetic layout settings release",
      );
      layoutLock = null;
      return undefined as T;
    }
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
        newPath: f.after === null && f.path !== "opaque.dat" ? null : f.path,
        before: f.before === null ? null : bytes(f.before),
        after: f.after === null ? null : bytes(f.after),
        patch: f.patch,
      } as T;
    }
    if (command === "git_pr_snapshot_files") {
      exactMr();
      expect(args?.headSha === headA, "wrong files head");
      return [
        ...cases
          .filter((f) => f.after !== null || f.path === "opaque.dat")
          .map((f) => f.path),
        ...Object.keys(sourceOnly),
      ].map((path) => ({ path, undecodable: false })) as T;
    }
    if (command === "git_pr_snapshot_file") {
      expect(
        args?.repoPath === repoPath &&
          args?.lens === "origin" &&
          args?.headSha === headA,
        "wrong file snapshot identity",
      );
      if (Object.hasOwn(sourceOnly, String(args?.filePath)))
        return bytes(sourceOnly[String(args?.filePath)]) as T;
      const f = cases.find((f) => f.path === args?.filePath);
      if (!f) return violation("unknown snapshot path");
      return (f.after === null ? null : bytes(f.after)) as T;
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
      return (t === null ? null : bytes(t)) as T;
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
      .openRepo({ root: repoPath, name: "diff-media" }, { onApplied }),
  );
  await new Promise<void>((onApplied) =>
    useUiStore.getState().openPr({
      kind: "remote",
      ref: String(identity.number),
      repoPath,
      repoName: "diff-media",
      section: "conversation",
      document: {
        ...identity,
        title: "Immutable media fixture",
        repoPath,
        repoName: "diff-media",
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
