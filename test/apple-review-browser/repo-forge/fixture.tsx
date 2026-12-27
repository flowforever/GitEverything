import { QueryClientProvider } from "@tanstack/react-query";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import {
  settings as baseSettings,
  repo,
} from "../../apple-repo-browser/fixture-data";
import "@/App.css";
import "@git-diff-view/react/styles/diff-view.css";
import "@/features/repository/repo-workbench.css";
import "@/features/pulls/review-workbench.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkDocumentBar } from "@/features/mywork/WorkDocumentBar";
import { RepositoryView } from "@/features/repository/RepositoryView";
import { ReviewDocumentPanels } from "@/features/review-windows/ReviewDocumentPanels";
import type {
  ForgeStatus,
  IssueDetails,
  IssueInfo,
  PrDetails,
  PrInfo,
} from "@/lib/git/types";
import { useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { applyLanguage } from "@/lib/i18n/runtime";
import { queryClient } from "@/lib/query-client";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { focusedWorkDocument } from "@/lib/stores/work-documents";
import { commitTheme } from "@/lib/theme";
import { getTransport, installTransport } from "@/lib/transport";
import { conversationReads } from "../conversation-fixture-data";

const host = "git.example.test",
  repoFullName = "team/orbit-ui",
  headSha = "a".repeat(40);
const settings = {
  ...baseSettings,
  uiLanguage: "en" as const,
  theme: "light" as const,
  autoCheckUpdates: false,
  autoFetch: false,
  createPrsAsDraft: false,
  hideAi: true,
  analyticsEnabled: false,
  seenAnalyticsNotice: true,
};
const root = document.documentElement;
root.dataset.appBrand = "giteverything";
const trace: Array<{ command: string; args?: unknown }> = [],
  rejected: string[] = [];
const record = (command: string, args?: unknown) => {
  trace.push({ command, args });
  root.dataset.fixtureCalls = JSON.stringify(trace);
};
const refuse = (m: string): never => {
  rejected.push(m);
  root.dataset.fixtureRejected = JSON.stringify(rejected);
  throw Error(m);
};
const date = "2026-12-26T10:00:00Z";
const issueUrl = (n: number) => `https://${host}/${repoFullName}/-/issues/${n}`;
const mrUrl = (n: number) =>
  `https://${host}/${repoFullName}/-/merge_requests/${n}`;
const mrs: PrInfo[] = Array.from({ length: 101 }, (_, i) => ({
  number: 200 + i,
  title:
    i === 100
      ? "Unique late-page merge request"
      : `Open merge request ${200 + i}`,
  url: mrUrl(200 + i),
  baseRefName: "master",
  headRefName: "feat/" + (200 + i),
  state: "OPEN",
  isDraft: false,
  author: { login: "maya" },
  labels: [],
  createdAt: date,
  updatedAt: date,
  headSha,
}));
mrs.push(
  {
    ...mrs[0],
    number: 901,
    title: "Merged sentinel",
    url: mrUrl(901),
    state: "MERGED",
  },
  {
    ...mrs[0],
    number: 902,
    title: "Closed sentinel",
    url: mrUrl(902),
    state: "CLOSED",
  },
);
const issues: IssueInfo[] = Array.from({ length: 101 }, (_, i) => ({
  number: 500 + i,
  title: i === 100 ? "Unique late-page issue" : `Open issue ${500 + i}`,
  url: issueUrl(500 + i),
  state: "OPEN",
  createdAt: date,
  updatedAt: date,
  author: { login: "maya" },
  labels: [],
}));
issues.push({
  ...issues[0],
  number: 999,
  title: "Closed issue sentinel",
  url: issueUrl(999),
  state: "CLOSED",
});
const mrReads = conversationReads({
  host,
  repoFullName,
  number: 300,
  source: "feat/300",
  url: mrUrl(300),
  headSha,
  files: [],
  diff: "",
  reviewCenter: true,
});
const forge = mrReads.get("forge_status") as ForgeStatus;
forge.implemented = {
  ...forge.implemented,
  issues: true,
  issueCreate: true,
  mrCreate: true,
};
const detailsFor = (n: number): IssueDetails => {
  const row = issues.find((i) => i.number === n);
  if (!row) return refuse("unknown issue " + n);
  return {
    id: String(n),
    number: n,
    title: row.title,
    body: `Immutable synthetic details for #${n}`,
    author: "maya",
    authorAvatarUrl: "",
    state: row.state,
    createdAt: date,
    url: row.url,
    assignees: [],
    milestone: null,
    issueType: null,
    isPinned: false,
    locked: false,
    lockUnknown: false,
    activeLockReason: null,
    confidential: false,
    dueDate: null,
    comments: [],
    labels: [],
  };
};
const stores = new Map<
  number,
  { name: string; data: Record<string, unknown> }
>();
mockWindows("main");
mockIPC(
  (command, raw) => {
    const a = (raw ?? {}) as Record<string, unknown>;
    if (command === "plugin:store|load") {
      const name = String(a.path);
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
      const store = stores.get(Number(a.rid));
      if (!store) return refuse("unknown store");
      const key = String(a.key);
      switch (command) {
        case "plugin:store|get":
          return [store.data[key] ?? null, Object.hasOwn(store.data, key)];
        case "plugin:store|has":
          return Object.hasOwn(store.data, key);
        case "plugin:store|entries":
          return Object.entries(store.data);
        case "plugin:store|set":
          store.data[key] = a.value;
          return;
        case "plugin:store|delete":
          delete store.data[key];
          return;
        case "plugin:store|reload":
        case "plugin:store|save":
          return;
      }
    }
    if (
      command === "plugin:window|set_title" ||
      command === "record_diagnostic_event"
    )
      return;
    return refuse("unexpected IPC " + command);
  },
  { shouldMockEvents: true },
);
const backing = getTransport();
const securityPreview = new URLSearchParams(location.search).has(
  "security-preview",
);
const previewPaths = [
  "security-good.txt",
  "security-linked.txt",
  "security-recovery.txt",
];
let newIssueCreated = false;
let newMrCreated = false;
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    record(command, args);
    if (securityPreview && command === "git_list_tracked") {
      if (args?.repoPath !== repo) return refuse("wrong security tracked repo");
      const tracked = await backing.invoke<
        { path: string; undecodable: boolean }[]
      >(command, args);
      return [
        ...tracked,
        ...previewPaths.map((path) => ({ path, undecodable: false })),
      ] as T;
    }
    if (
      securityPreview &&
      command === "git_file_base64" &&
      previewPaths.includes(String(args?.filePath))
    ) {
      if (
        args?.repoPath !== repo ||
        args.rev !== null ||
        args.probeSize !== false
      )
        return refuse("wrong security preview scope");
      if (args.filePath === "security-linked.txt")
        throw {
          kind: "invalidArgument",
          message:
            "Can't read security-linked.txt — it's reached through a symbolic link or junction.",
        };
      const text =
        args.filePath === "security-good.txt"
          ? "Synthetic allowed initial preview"
          : "Synthetic allowed recovery preview";
      return {
        base64: btoa(text),
        size: text.length,
        mime: null,
        tooLarge: false,
      } as T;
    }

    if (args?.repoPath && args.repoPath !== repo)
      return refuse("wrong repository " + command);
    const scoped = () => {
      if (args?.repoPath !== repo || args?.lens !== "origin")
        return refuse("wrong Forge scope " + command);
    };
    if (command === "path_is_dir") {
      if (args?.path !== repo) return refuse("unknown path check");
      return true as T;
    }
    if (command === "validate_repo") {
      if (args?.path !== repo) return refuse("wrong repository validation");
      return { root: repo, name: "orbit-ui" } as T;
    }
    if (command === "forge_status") return structuredClone(forge) as T;
    if (command === "repo_origin_path")
      return {
        host,
        path: repoFullName,
        authority: host,
        provider: "gitlab",
      } as T;
    if (command === "forge_pr_list_page") {
      scoped();
      if (
        !["open", "merged", "unmerged"].includes(String(args?.state)) ||
        ![100, 200].includes(Number(args?.limit))
      )
        return refuse("bad MR list args");
      const match =
        args?.state === "open"
          ? "OPEN"
          : args?.state === "merged"
            ? "MERGED"
            : "CLOSED";
      return {
        rows: mrs
          .filter((r) => r.state === match)
          .slice(0, Number(args?.limit)),
        capped: false,
      } as T;
    }
    if (command === "forge_pr_list_mergeability") {
      scoped();
      return Object.fromEntries(mrs.map((r) => [r.number, "mergeable"])) as T;
    }
    if (command === "forge_pr_list_ci") {
      const prs = args?.prs as
        | { number: number; headSha: string }[]
        | undefined;
      if (
        !Array.isArray(prs) ||
        prs.some(
          (r) =>
            r.headSha !== headSha || !mrs.some((m) => m.number === r.number),
        )
      )
        return refuse("bad CI status scope");
      return prs.map((r) => ({ number: r.number, ciStatus: "passing" })) as T;
    }
    if (
      command === "git_cleanup_orphaned_resolve_worktrees" ||
      command === "git_close_abandoned_local_pr_updates"
    )
      return (
        command === "git_close_abandoned_local_pr_updates" ? 0 : undefined
      ) as T;
    if (command === "forge_issue_list") {
      scoped();
      if (
        !["open", "closed"].includes(String(args?.state)) ||
        !(
          [100, 200].includes(Number(args?.limit)) ||
          (args?.state === "open" && args?.limit === 50)
        )
      )
        return refuse("bad issue list args");
      return issues
        .filter((r) => r.state === String(args?.state).toUpperCase())
        .slice(0, Number(args?.limit)) as T;
    }
    if (command === "forge_issue_view") {
      scoped();
      return detailsFor(Number(args?.number)) as T;
    }
    if (command === "forge_issue_create") {
      scoped();
      if (
        newIssueCreated ||
        args?.title !== "Synthetic confirmed issue" ||
        args?.body !== "" ||
        JSON.stringify(args?.labels) !== "[]" ||
        JSON.stringify(args?.assignees) !== "[]" ||
        args?.milestone !== null ||
        args?.issueType !== null
      )
        return refuse("unexpected create payload");
      newIssueCreated = true;
      issues.unshift({
        ...issues[0],
        number: 1200,
        title: "Synthetic confirmed issue",
        url: issueUrl(1200),
      });
      return { number: 1200, url: issueUrl(1200) } as T;
    }
    if (command === "git_status") {
      const data = structuredClone(mrReads.get(command)) as {
        branch: Record<string, unknown>;
        entries: unknown[];
      };
      return {
        ...data,
        branch: {
          ...data.branch,
          name: "feat/nav",
          upstream: "origin/feat/nav",
          upstreamBranch: "feat/nav",
          pushBranch: "feat/nav",
        },
      } as T;
    }
    if (command === "git_branches")
      return ["feat/nav", "master"].map((name, i) => ({
        name,
        isCurrent: i === 0,
        archived: false,
        lastCommitDate: date,
        upstream: "origin/" + name,
        upstreamAhead: 0,
        upstreamBehind: 0,
        upstreamGone: false,
        upstreamRemote: "origin",
        upstreamRemoteRef: "refs/remotes/origin/" + name,
        keepLocal: false,
        upstreamIsRemoteDefault: name === "master",
      })) as T;
    if (command === "git_branch_ahead") {
      if (
        args?.base !== "refs/heads/master" ||
        args?.compare !== "refs/heads/feat/nav"
      )
        return refuse("unexpected MR compare refs");
      return [
        {
          hash: headSha,
          subject: "Fixture change",
          author: "maya",
          authorEmail: "maya@example.test",
          date,
          tags: [],
          parents: [],
          isMerge: false,
        },
      ] as T;
    }
    if (command === "forge_prs_for_branch") {
      scoped();
      if (args?.head !== "feat/nav") return [] as T;
      return newMrCreated
        ? ([mrs.find((m) => m.number === 1300)] as T)
        : ([] as T);
    }
    if (command === "forge_pr_create") {
      scoped();
      if (
        newMrCreated ||
        args?.base !== "master" ||
        args?.head !== "feat/nav" ||
        args?.title !== "Synthetic confirmed MR" ||
        args?.body !== "Exact synthetic MR body" ||
        args?.draft !== false ||
        args?.reviewers !== null ||
        args?.labels !== null ||
        args?.assignees !== null ||
        args?.attachments !== null
      )
        return refuse("unexpected MR create payload " + JSON.stringify(args));
      newMrCreated = true;
      mrs.unshift({
        ...mrs[0],
        number: 1300,
        title: String(args.title),
        url: mrUrl(1300),
        baseRefName: "master",
        headRefName: "feat/nav",
      });
      return { number: 1300, url: mrUrl(1300) } as T;
    }
    if (command === "forge_pr_view") {
      scoped();
      const row = mrs.find((r) => r.number === Number(args?.number));
      if (!row) return refuse("unknown MR");
      return {
        ...(mrReads.get("forge_pr_view") as PrDetails),
        number: row.number,
        title: row.title,
        url: row.url,
        body:
          row.number === 1300
            ? "Exact synthetic MR body"
            : `Immutable synthetic details for !${row.number}`,
        state: row.state,
        headRefName: row.headRefName,
      } as T;
    }
    if (command === "gitlab_work_mr_statuses")
      return ((args?.urls as string[]) ?? []).map((url) => ({
        url,
        pipelineStatus: "success",
        approved: false,
        myReview: null,
      })) as T;
    if (
      command === "forge_issue_timeline" ||
      command === "forge_repo_labels" ||
      command === "forge_milestones"
    )
      return [] as T;
    if (command === "forge_assignable_users")
      return { rows: [], truncated: false } as T;
    if (command === "forge_issue_development")
      return { prs: [], branches: [] } as T;
    if (command === "system_health")
      return {
        system: { os: "linux", osVersion: "test", arch: "x64" },
        tools: [],
      } as T;
    if (
      command === "get_secret" ||
      command === "read_repo_branch_rules" ||
      command === "git_find_remote_pr_resolve"
    )
      return null as T;
    if (command === "git_stash_count") return 0 as T;
    if (command === "git_default_branch") return "master" as T;
    if (command === "agent_progress_settings")
      return { scopeRoots: [], autoTrackRegistered: false } as T;
    if (command === "git_objects_present") return false as T;
    if (command.includes("diagnostic")) return undefined as T;
    if (mrReads.has(command)) return structuredClone(mrReads.get(command)) as T;
    if (
      /^(git_(checkout|switch|reset|restore|stage|unstage|commit$|commit_amend|fetch|pull|push|create|delete|worktree_(add|remove|move)|merge(?!_base)|rebase|cherry_pick|revert|stash_(all|paths|pop|apply|drop)|discard)|forge_.*(?:create|delete|edit|comment|merge|close|approve|assign|update))/.test(
        command,
      )
    )
      return refuse("unexpected write " + command);
    return backing.invoke<T>(command, args).catch((e) => {
      root.dataset.fixtureUnsupported = JSON.stringify([
        ...JSON.parse(root.dataset.fixtureUnsupported ?? "[]"),
        command,
      ]);
      throw e;
    });
  },
});
queryClient.setDefaultOptions({ queries: { retry: false } });
queryClient.setQueryData(settingsKeys.settings, settings);
applyLanguage("en");
commitTheme(settings);
localStorage.setItem(
  "gitdesktop:repo-workbench-pins-v2",
  JSON.stringify(["pulls", "issues"]),
);
function Fixture() {
  useHotkeysListener();
  const focused = useUiStore(focusedWorkDocument);
  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden">
      <WorkDocumentBar />
      <ReviewDocumentPanels focused={focused} moving={null} />
      {focused === null && (
        <div className="min-h-0 flex-1 flex flex-col">
          <RepositoryView />
        </div>
      )}
      <Toaster />
    </div>
  );
}
async function start() {
  await new Promise<void>((onApplied) =>
    useUiStore
      .getState()
      .openRepo(
        { root: repo, name: "orbit-ui" },
        { tab: securityPreview ? "changes" : "pulls", onApplied },
      ),
  );
  createRoot(document.getElementById("root")!).render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <PanelPortalBoundary>
          <Fixture />
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
void start();
