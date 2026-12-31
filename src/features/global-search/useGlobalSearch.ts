import { useEffect, useMemo, useRef, useState } from "react";
import { useExtensionRegistry } from "@/features/extensions/registry";
import { GUIDE_SECTIONS } from "@/features/help/content";
import { resolveBody } from "@/features/help/resolve-body";
import { useSessionsStore } from "@/features/sessions/store";
import { useEffectiveBindings } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import { useSettings } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { documentId, repositoryDocumentId } from "@/lib/stores/work-documents";
import { searchTurnMatches } from "./deep-links";
import {
  collectWork,
  continueLocalSearch,
  remoteRepositoryWaves,
  type SearchReport,
  searchRepositories,
} from "./providers";
import { type GlobalResult, rankResults } from "./results";
import { settingResults } from "./settings-catalog";

const EMPTY: SearchReport = { results: [], partial: false, failures: 0 };
export function useGlobalSearch(
  open: boolean,
  query: string,
  discussions = false,
) {
  const t = useT();
  const settings = useSettings();
  const docs = useUiStore((state) => state.workDocuments);
  const sessions = useSessionsStore((state) => state.sessions);
  const hydrated = useSessionsStore((state) => state.hydrated);
  const bindings = useEffectiveBindings();
  const extensions = useExtensionRegistry(open && query.trim().length > 0);
  const recents = settings.data?.recentRepos;
  // Add already-open checkouts that are not in recents, not arbitrary folders.
  const scoped = useMemo(() => {
    const map = new Map(
      (recents ?? []).map((item) => [
        repositoryDocumentId({ repoPath: item.path }),
        item,
      ]),
    );
    for (const doc of docs.repositories ?? [])
      if (!doc.sourceSnapshot && !map.has(repositoryDocumentId(doc)))
        map.set(repositoryDocumentId(doc), {
          path: doc.repoPath,
          name: doc.repoName,
          lastOpenedAt: "",
        });
    return [...map.values()];
  }, [docs.repositories, recents]);
  const staticResults = useMemo(() => {
    if (!open || !query.trim()) return [];
    const rows: GlobalResult[] = settingResults(t, settings.data);
    for (const repo of scoped)
      rows.push({
        key: repositoryDocumentId({ repoPath: repo.path }),
        label: repo.alias || repo.name,
        detail: repo.path,
        keywords: [repo.owner, repo.repoName, repo.host]
          .filter(Boolean)
          .join(" "),
        category: "Repositories",
        target: { kind: "repo", path: repo.path },
      });
    for (const doc of docs.documents) {
      rows.push({
        key: `review:${documentId(doc)}`,
        label: doc.title,
        detail: `${doc.repoFullName} · !${doc.number}`,
        keywords: `${doc.host} ${doc.number}`,
        category: "MR / PR",
        target: { kind: "doc", id: documentId(doc) },
      });
    }
    if (settings.data?.hideAi === false && hydrated) {
      const paths = new Set(scoped.map((repo) => repo.path));
      // Search hydrated GitEverything-managed conversations locally. Never
      // import native CLI logs or pass transcript content into a remote search.
      const normalized = query.trim().toLowerCase();
      for (const session of sessions)
        if (paths.has(session.repoPath) && !session.historyDetached) {
          const label =
            session.turns[0]?.prompt.trim().slice(0, 160) || "New session";
          const detail = `${scoped.find((repo) => repo.path === session.repoPath)?.name ?? ""} · ${session.running ? "Running" : session.kept ? "Kept" : "Session"}`;
          rows.push({
            key: `session:${session.id}`,
            label,
            keywords: `${session.agent} ${session.id}`,
            detail,
            category: "Agent sessions",
            target: { kind: "session", repo: session.repoPath, id: session.id },
          });
          if (normalized.length >= 3)
            for (const [index, turn] of session.turns.entries()) {
              const match = searchTurnMatches(turn, normalized);
              if (match)
                rows.push({
                  key: `session-turn:${session.id}:${index}`,
                  label: `${label} · Turn ${index + 1}`,
                  keywords: query,
                  detail: `${detail} · conversation match`,
                  category: "Agent sessions",
                  target: {
                    kind: "session",
                    repo: session.repoPath,
                    id: session.id,
                    turn: index,
                    query,
                  },
                });
            }
        }
    }
    if (
      extensions.isSuccess &&
      !extensions.isFetching &&
      Array.isArray(extensions.data.plugins)
    )
      for (const plugin of extensions.data.plugins) {
        // Catalog identity and declared capability names only; do not evaluate a
        // third-party manifest callback, profile prompts or read plugin storage.
        if (
          !plugin ||
          typeof plugin.id !== "string" ||
          typeof plugin.digest !== "string" ||
          typeof plugin.displayName !== "string"
        )
          continue;
        rows.push({
          key: `extension:${plugin.id}:${plugin.digest}`,
          label: plugin.displayName,
          detail: `${plugin.version} · ${plugin.enabled ? "Enabled" : "Disabled"}`,
          keywords: `${plugin.id} ${plugin.publisher} ${Array.isArray(plugin.permissions) ? plugin.permissions.map((p) => (typeof p?.capability === "string" ? p.capability : "")).join(" ") : ""}`,
          category: "Extensions",
          target: { kind: "extension", id: plugin.id, digest: plugin.digest },
        });
      }
    const ai = settings.data?.hideAi === false;
    for (const section of GUIDE_SECTIONS)
      if (ai || !section.ai) {
        rows.push({
          key: `help:${section.id}`,
          label: t(section.label),
          detail: t("User guide"),
          keywords: `${section.label} ${resolveBody(section.body, ai, bindings)}`,
          category: "Help",
          target: { kind: "help", section: section.id },
        });
      }
    return rows;
  }, [
    bindings,
    docs.documents,
    extensions.data,
    extensions.isFetching,
    extensions.isSuccess,
    hydrated,
    open,
    query,
    scoped,
    sessions,
    settings.data,
    t,
  ]);
  // Fresh inbox only once for an opening, reused across keystrokes; no durable
  // cache of private search data. Any settings/account change retires the batch.
  const [work, setWork] = useState<{
    scope: AppScope;
    report: SearchReport;
    pending: boolean;
  } | null>(null);
  const hasQuery = !!query.trim();
  // An inactive search has no request scope. Cleanup retires the previous
  // request and its ephemeral results; these effects never seed form drafts.
  const workScope = open && hasQuery ? settings.data : undefined;
  const repositoryQuery =
    open && query.trim().length >= 2 && scoped.length ? query : null;
  useEffect(() => {
    if (!workScope) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setWork({ scope: workScope, report: EMPTY, pending: true });
      void collectWork(workScope, controller.signal).then((report) => {
        if (!controller.signal.aborted)
          setWork({ scope: workScope, report, pending: false });
      });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      setWork(null);
    };
  }, [workScope]);
  const [remote, setRemote] = useState<{
    query: string;
    scope: typeof scoped;
    report: SearchReport;
    pending: boolean;
    more: boolean;
    discussions: boolean;
  } | null>(null);
  const remoteNext = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (repositoryQuery === null) return;
    const query = repositoryQuery;
    const controller = new AbortController();
    const generator = remoteRepositoryWaves(
      scoped,
      query.trim(),
      controller.signal,
      discussions,
    );
    let pending = false;
    const next = async () => {
      if (pending || controller.signal.aborted) return;
      pending = true;
      setRemote((old) => ({
        query,
        scope: scoped,
        report:
          old?.query === query &&
          old.scope === scoped &&
          old.discussions === discussions
            ? old.report
            : EMPTY,
        discussions,
        pending: true,
        more: false,
      }));
      try {
        const value = await generator.next();
        if (!controller.signal.aborted && !value.done)
          setRemote({
            query,
            scope: scoped,
            report: value.value,
            pending: false,
            more: value.value.more,
            discussions,
          });
      } catch {
        if (!controller.signal.aborted)
          setRemote({
            query,
            scope: scoped,
            report: { ...EMPTY, failures: 1, partial: true },
            pending: false,
            more: false,
            discussions,
          });
      } finally {
        pending = false;
      }
    };
    remoteNext.current = () => {
      void next();
    };
    const timer = window.setTimeout(() => {
      void next();
    }, 650);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      remoteNext.current = null;
      setRemote(null);
    };
  }, [repositoryQuery, scoped, discussions]);
  const activeRemote =
    repositoryQuery !== null &&
    remote?.scope === scoped &&
    remote.query === query &&
    remote.discussions === discussions
      ? remote
      : null;
  const [local, setLocal] = useState<{
    query: string;
    scope: typeof scoped;
    report: SearchReport;
    pending: boolean;
  } | null>(null);
  const localNext = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (repositoryQuery === null) return;
    const query = repositoryQuery;
    const trimmed = query.trim();
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const publish = (report: SearchReport, pending = true) => {
        if (!controller.signal.aborted)
          setLocal({ query, scope: scoped, report, pending });
      };
      publish(EMPTY);
      let final = EMPTY;
      let pending = true;
      void searchRepositories(scoped, trimmed, controller.signal, (report) => {
        final = report;
        publish(report);
      }).then(() => {
        pending = false;
        publish(final, false);
      });
      localNext.current = () => {
        if (pending || !final.continuation?.length || controller.signal.aborted)
          return;
        pending = true;
        publish(final);
        void continueLocalSearch(final, trimmed, controller.signal).then(
          (report) => {
            final = report;
            pending = false;
            publish(final, false);
          },
        );
      };
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      localNext.current = null;
      setLocal(null);
    };
  }, [repositoryQuery, scoped]);
  const activeLocal =
    repositoryQuery !== null && local?.query === query && local.scope === scoped
      ? local
      : null;
  const activeWork = work?.scope === workScope ? work : null;
  const allResults = useMemo(
    () =>
      open && hasQuery
        ? rankResults(
            query,
            [
              ...staticResults,
              ...(activeWork?.report.results ?? []),
              ...(activeLocal?.report.results ?? []),
              ...(activeRemote?.report.results ?? []),
            ],
            5_000,
          )
        : [],
    [
      activeLocal,
      activeRemote,
      activeWork,
      hasQuery,
      open,
      query,
      staticResults,
    ],
  );
  const [visible, setVisible] = useState(50);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset the pagination window on a new opening or query.
  useEffect(() => setVisible(50), [query, open]);
  const results = useMemo(
    () => rankResults(query, allResults, visible),
    [query, allResults, visible],
  );
  return {
    results,
    moreMatches: results.length < allResults.length,
    showMoreMatches: () => setVisible((limit) => limit + 50),
    moreLocal:
      !!activeLocal?.report.continuation?.length && !activeLocal.pending,
    continueLocal: () => localNext.current?.(),
    moreRemote: !!activeRemote?.more,
    continueRemote: () => remoteNext.current?.(),
    pending:
      open &&
      hasQuery &&
      ((query.trim().length >= 2 &&
        scoped.length > 0 &&
        (!activeLocal || activeLocal.pending)) ||
        (workScope && (!activeWork || activeWork.pending)) ||
        !!activeRemote?.pending ||
        extensions.isFetching),
    partial:
      !!activeWork?.report.partial ||
      !!activeLocal?.report.partial ||
      !!activeLocal?.report.continuation?.length ||
      !!activeRemote?.report.partial ||
      !!activeRemote?.more ||
      query.trim().length === 1 ||
      extensions.isError,
    failures:
      (activeWork?.report.failures ?? 0) +
      (activeLocal?.report.failures ?? 0) +
      (activeRemote?.report.failures ?? 0) +
      (extensions.isError ? 1 : 0),
  };
}
type AppScope = NonNullable<ReturnType<typeof useSettings>["data"]>;
