import { useQueryClient } from "@tanstack/react-query";
import { useContext, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { lineComposerOpen } from "@/features/diff/whitespace-mode";
import { useBuiltinEnabled } from "@/features/extensions/builtins";
import {
  closeProjectArtifact,
  openProjectArtifact,
  readProjectArtifact,
} from "@/features/project-tools/native-project-artifact-api";
import { useProjectTools } from "@/features/project-tools/ProjectToolsRail";
import { recordNavigationDiagnostic } from "@/lib/diagnostics";
import {
  definitionRequest,
  readDefinitionResponse,
  supportsCodeNavigation,
} from "@/lib/extensions/code-navigation-contract";
import type { FileBytes } from "@/lib/git/api";
import {
  gitCodeSnapshotFile,
  gitCodeSnapshotListing,
} from "@/lib/git/api/pr-snapshot";
import { FULL_OID_RE } from "@/lib/git/oid";
import {
  prSnapshotComparisonOptions,
  prSnapshotFileOptions,
  prSnapshotFilesOptions,
} from "@/lib/git/queries/pr-snapshot";
import type { RemoteLens } from "@/lib/git/types";
import { loadSettings } from "@/lib/settings/api";
import { useUiStore } from "@/lib/stores/ui";
import {
  exactArtifactRequest,
  resolveInstalledSource,
} from "./installed-source-session";
import { loadPackageSource } from "./load-package-source";
import { currentNodeRoutingIdentity } from "./node-routing-identity";
import { resolveSnapshotDependency } from "./node-snapshot-package-routing";
import {
  canOpenDefinitionSource,
  DefinitionSourceOpenContext,
} from "./open-unchanged-source";
import { prioritizeReferenceSources } from "./prioritize-reference-sources";
import { prioritizePackageRepos } from "./registered-package-catalog";
import {
  type ExternalRevision,
  matchLocalPrivateVersionTag,
  matchPinnedGitSource,
  pickExternalRevision,
  suggestVersionTag,
} from "./resolve-external-revision";
import type { ReviewDefinitionPosition } from "./review-definition-position";
import {
  DEFINITION_FILE_RE,
  type ReviewDefinitionInput,
  type ReviewDefinitionResult,
  type ReviewDefinitionTarget,
} from "./review-definition-types";
import { type PackageSourceOrigin } from "./review-external-sources";
import {
  isWorkspaceManifest,
  MAX_DEFINITION_WORKSPACE_MANIFESTS,
} from "./review-workspace-resolution";
import type { SourceRevisionChoice } from "./SourceRevisionPicker";

export type DefinitionScope = {
  repoPath: string;
  number: number;
  headSha: string;
  lens: RemoteLens;
  path: string | null;
  enabled: boolean;
  comparisonSupported: boolean;
  local?: { old?: string; new?: string };
};

export type ReviewDefinitionPreview = {
  visitId: number;
  references?: { partial: boolean };
  sourceLabel?: string;
  artifactScope?: string;
  side: "old" | "new";
  sha: string;
  targets: (ReviewDefinitionTarget & { text: string })[];
};

const FILE_BYTES = 192_000;
const TOTAL_CHARS = 1_500_000;
// Definition lookups read incrementally. Large dependency graphs may need
// more than the old one-shot 48-file budget, but remain strictly bounded.
const MAX_FILES = 160;
const DEFINITION_TOTAL_CHARS = 4_000_000;
const DEFINITION_MAX_ROUNDS = 24;
const DEFINITION_BATCH_FILES = 32;
const REFERENCE_MAX_FILES = 160;
const REFERENCE_CONTEXT = /(?:^|\/)(?:[jt]sconfig[^/]*|package)\.json$/i;
const MAX_ROUNDS = 10;

type NavigationEvent = Parameters<typeof recordNavigationDiagnostic>[0];

async function navigationApi<T>(
  mode: NavigationEvent["mode"],
  stage: NavigationEvent["stage"],
  reason: NonNullable<NavigationEvent["reason"]>,
  run: () => Promise<T>,
): Promise<T> {
  const start = Date.now();
  try {
    const result = await run();
    recordNavigationDiagnostic({
      mode,
      stage,
      outcome: "success",
      elapsedMs: Date.now() - start,
    });
    return result;
  } catch (error) {
    recordNavigationDiagnostic({
      mode,
      stage,
      outcome:
        error instanceof DOMException && error.name === "AbortError"
          ? "cancelled"
          : "failed",
      reason: error === "timeout" ? "timeout" : reason,
      elapsedMs: Date.now() - start,
    });
    throw error;
  }
}

/** Stop the visible navigation at its deadline/snapshot change even if the
 * underlying shared immutable query is still populating its cache. Do not
 * start additional reads after cancellation. */
function awaitNavigation<T>(
  signal: AbortSignal,
  run: () => Promise<T>,
): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve()
      .then(() => {
        if (signal.aborted) throw signal.reason;
        return run();
      })
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

function decode(data: FileBytes | null) {
  if (
    !data?.base64 ||
    data.tooLarge ||
    (data.size !== null && data.size > FILE_BYTES) ||
    data.base64.length > Math.ceil(FILE_BYTES / 3) * 4
  )
    return data?.size === 0 ? "" : null;
  try {
    const bytes = Uint8Array.from(atob(data.base64), (char) =>
      char.charCodeAt(0),
    );
    if (bytes.includes(0)) return null;
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function resolveInWorker(
  worker: Worker,
  input: ReviewDefinitionInput,
  signal: AbortSignal,
): Promise<ReviewDefinitionResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const clear = () => {
      worker.onmessage = null;
      worker.onerror = null;
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      clear();
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    const request = definitionRequest(input);
    worker.onmessage = ({ data }) => {
      clear();
      const result = readDefinitionResponse(request, data);
      if (!result)
        reject(new Error("Language service did not resolve the file."));
      else resolve(result);
    };
    worker.onerror = () => {
      clear();
      reject(new Error("Language service could not start."));
    };
    worker.postMessage(request);
  });
}

export function useReviewDefinition(scope: DefinitionScope) {
  const client = useQueryClient();
  const tools = useProjectTools();
  const toolsRef = useRef(tools);
  toolsRef.current = tools;
  const artifactKey = () => {
    const scope = toolsRef.current?.artifactScope?.();
    return scope
      ? JSON.stringify([scope.activation.leaseId, scope.revision])
      : null;
  };
  const nativeScopeKey = artifactKey();
  const [artifactOffer, setArtifactOffer] = useState<{
    key: string;
    viewKey: string;
    epoch: number;
    label: string;
    choose: () => Promise<void>;
  } | null>(null);
  const artifactPending = useRef<AbortController | null>(null);
  const nodeEnabled = useBuiltinEnabled("ge.project.node");
  const nodeEnabledRef = useRef(nodeEnabled);
  nodeEnabledRef.current = nodeEnabled;
  const sourceOpening = useContext(DefinitionSourceOpenContext);
  const nextVisit = useRef(0);
  const active = useRef<AbortController | null>(null);
  const [result, setResult] = useState<{
    key: string;
    entries: ReviewDefinitionPreview[];
    index: number;
  } | null>(null);
  const [working, setWorking] = useState(false);
  const [sourcePicker, setSourcePicker] = useState<{
    key: string;
    epoch: number;
    position: ReviewDefinitionPosition;
    preview: ReviewDefinitionPreview | null;
    packageName: string;
    version: string | null;
    sourceHint?: string;
    nodeIdentity: string;
    virtualLocation?: string;
    repos: { path: string; name: string }[];
  } | null>(null);
  const pendingPicker = useRef<AbortController | null>(null);
  const key = JSON.stringify([
    scope.repoPath,
    scope.number,
    scope.lens,
    scope.headSha,
    scope.path,
    scope.local,
  ]);
  const history = result?.key === key && scope.enabled ? result : null;
  useEffect(() => {
    artifactPending.current?.abort();
    setArtifactOffer(null);
    setResult((previous) =>
      previous?.entries.some(
        (entry) =>
          entry.artifactScope && entry.artifactScope !== nativeScopeKey,
      )
        ? null
        : previous,
    );
  }, [nativeScopeKey]);
  const candidatePreview = history?.entries[history.index] ?? null;
  const preview =
    candidatePreview?.artifactScope &&
    candidatePreview.artifactScope !== artifactKey()
      ? null
      : candidatePreview;
  function remember(
    target: Omit<ReviewDefinitionPreview, "visitId">,
    from: ReviewDefinitionPreview | null,
  ) {
    const next = { ...target, visitId: ++nextVisit.current };
    setResult((previous) => {
      const entries =
        from &&
        previous?.key === key &&
        previous.entries[previous.index] === from
          ? [...previous.entries.slice(0, previous.index + 1), next].slice(-20)
          : [next];
      return { key, entries, index: entries.length - 1 };
    });
  }

  function clearSourcePicker() {
    pendingPicker.current?.abort();
    artifactPending.current?.abort();
    setArtifactOffer(null);
    setSourcePicker(null);
  }

  function move(step: -1 | 1) {
    if (
      history &&
      history.index + step >= 0 &&
      history.index + step < history.entries.length
    )
      recordNavigationDiagnostic({
        mode: "peek",
        stage: "result",
        outcome: "success",
      });
    clearSourcePicker();
    active.current?.abort();
    setResult((previous) => {
      if (previous?.key !== key) return previous;
      const index = previous.index + step;
      return index >= 0 && index < previous.entries.length
        ? { ...previous, index }
        : previous;
    });
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: abort pending lookups on a review snapshot or availability change.
  useEffect(() => {
    const clear = () => {
      active.current?.abort();
      pendingPicker.current?.abort();
      artifactPending.current?.abort();
      setArtifactOffer(null);
      setSourcePicker(null);
    };
    const unsubscribe = useUiStore.subscribe((state, previous) => {
      if (state.interactionEpoch !== previous.interactionEpoch) clear();
    });
    return () => {
      unsubscribe();
      clear();
    };
  }, [key, scope.enabled, nodeEnabled]);

  async function open(
    position: ReviewDefinitionPosition,
    from: ReviewDefinitionPreview | null = null,
    mode?: "references",
    selectedSource?: {
      revision: ExternalRevision;
      packageName: string;
      nodeIdentity: string;
      virtualLocation?: string;
    },
  ): Promise<boolean | undefined> {
    const navigationMode = mode ?? (from ? "peek" : "definition");
    const started = Date.now();
    const declined = (reason: NonNullable<NavigationEvent["reason"]>) =>
      recordNavigationDiagnostic({
        mode: navigationMode,
        stage: "result",
        outcome: "cancelled",
        reason,
      });
    if (
      from &&
      (from.artifactScope || from !== preview || from.side !== position.side)
    ) {
      declined("snapshot_mismatch");
      return;
    }
    if (
      !scope.enabled ||
      lineComposerOpen() ||
      !supportsCodeNavigation(position.path)
    ) {
      declined("unsupported");
      return;
    }
    if (
      (!from && position.shownPath !== scope.path) ||
      position.paintedHead !== scope.headSha
    ) {
      declined("snapshot_mismatch");
      return;
    }
    recordNavigationDiagnostic({
      mode: navigationMode,
      stage: "start",
      outcome: "started",
    });
    let outcome: NavigationEvent["outcome"] = "failed";
    let reason: NavigationEvent["reason"] = "unknown";
    let readCount = 0;
    let manifestReadCount = 0;
    let chars = 0;
    let rounds = 0;
    let targetCount = 0;
    const maxChars = mode ? TOTAL_CHARS : DEFINITION_TOTAL_CHARS;
    const maxRounds = mode ? MAX_ROUNDS : DEFINITION_MAX_ROUNDS;
    let budgetReason: NavigationEvent["reason"];
    const api = <T>(
      stage: NavigationEvent["stage"],
      failure: NonNullable<NavigationEvent["reason"]>,
      run: () => Promise<T>,
    ) =>
      navigationApi(navigationMode, stage, failure, () =>
        awaitNavigation(task.signal, run),
      );
    if (!selectedSource) clearSourcePicker();
    active.current?.abort();
    const task = new AbortController();
    active.current = task;
    const timeout = setTimeout(() => task.abort("timeout"), 20000);
    const epoch = useUiStore.getState().interactionEpoch;
    const nodeAtStart = nodeEnabledRef.current;
    const current = () =>
      !task.signal.aborted &&
      nodeEnabledRef.current === nodeAtStart &&
      useUiStore.getState().interactionEpoch === epoch &&
      !lineComposerOpen();
    setWorking(true);
    let worker: Worker | undefined;
    try {
      let sha = from?.sha ?? scope.headSha;
      let path = position.path;
      if (!scope.local && !from && position.side === "old") {
        if (!scope.comparisonSupported) {
          reason = "snapshot_unavailable";
          toast.info("The old-side snapshot is unavailable for this review.");
          return;
        }
        reason = "snapshot_unavailable";
        const pair = await api("api_comparison", "snapshot_unavailable", () =>
          client.fetchQuery(
            prSnapshotComparisonOptions(
              scope.repoPath,
              scope.number,
              sha,
              position.shownPath,
              scope.lens,
            ),
          ),
        );
        if (!current()) return;
        if (
          pair.headSha !== sha ||
          !FULL_OID_RE.test(pair.baseSha) ||
          (position.paintedBefore && position.paintedBefore !== pair.baseSha) ||
          pair.oldPath !== path
        ) {
          reason = "snapshot_mismatch";
          toast.info("Could not verify the old-side source for this line.");
          return;
        }
        sha = pair.baseSha;
        path = pair.oldPath;
      }
      const localRevision =
        scope.local && (from?.sha ?? scope.local[position.side]);
      if (scope.local && !localRevision) {
        reason = "snapshot_unavailable";
        return;
      }
      reason = "snapshot_unavailable";
      const localSnapshot = localRevision
        ? await api("api_listing", "snapshot_unavailable", () =>
            gitCodeSnapshotListing(scope.repoPath, localRevision),
          )
        : null;
      if (localSnapshot) sha = localSnapshot.revision;
      const listing =
        localSnapshot?.paths ??
        (await api("api_listing", "snapshot_unavailable", () =>
          client.fetchQuery(
            prSnapshotFilesOptions(
              scope.repoPath,
              scope.number,
              sha,
              scope.lens,
            ),
          ),
        ));
      const sourceLabel =
        localRevision === "worktree"
          ? "Working copy"
          : localRevision === "index"
            ? "Index"
            : localRevision === "HEAD"
              ? "HEAD"
              : scope.local
                ? (from?.sourceLabel ??
                  (position.side === "old" ? "Parent" : "Commit"))
                : undefined;
      if (!current()) return;
      const paths = listing
        .filter((entry) => !entry.undecodable)
        .map((entry) => entry.path);
      const manifestCount = paths.filter(isWorkspaceManifest).length;
      recordNavigationDiagnostic({
        mode: navigationMode,
        stage: "snapshot",
        outcome: "success",
        manifests: manifestCount,
      });
      const snapshotPaths = [...paths];
      const known = new Set(paths);
      const files: Record<string, string | null> = Object.create(null);
      const origins = new Map<string, PackageSourceOrigin>();
      const sourceRevisions = new Map<string, ExternalRevision>();
      let dependencyPartial = false;
      const triedRegistry = new Set<string>();
      let routingIdentity: string | null | undefined;
      const routingCache = new Map<
        string,
        Awaited<ReturnType<typeof resolveSnapshotDependency>>
      >();
      async function gateIdentity() {
        if (!nodeAtStart || !current()) return null;
        const identity = await awaitNavigation(
          task.signal,
          currentNodeRoutingIdentity,
        );
        if (!current() || !identity) return null;
        if (routingIdentity !== undefined && routingIdentity !== identity)
          return null;
        routingIdentity = identity;
        return identity;
      }
      const sourceReaders = new Map<
        string,
        NonNullable<Awaited<ReturnType<typeof loadPackageSource>>>
      >();
      reason = "external_source_unavailable";
      if (
        selectedSource &&
        (await gateIdentity()) !== selectedSource.nodeIdentity
      )
        return;
      const picked =
        selectedSource &&
        (await api("api_package_source", "external_source_unavailable", () =>
          loadPackageSource(
            selectedSource.revision,
            selectedSource.packageName,
            current,
            decode,
            selectedSource.virtualLocation,
          ),
        ));
      if (selectedSource && (!picked || !current())) return;
      function registerPicked(
        source: NonNullable<Awaited<ReturnType<typeof loadPackageSource>>>,
        revision: ExternalRevision,
      ) {
        if (
          [...source.origins.keys()].some((name) => known.has(name)) ||
          [...known].some((name) => name.startsWith(source.configPrefix))
        )
          return false;
        for (const [name, origin] of source.origins) {
          known.add(name);
          paths.push(name);
          origins.set(name, origin);
          sourceReaders.set(name, source);
          sourceRevisions.set(name, revision);
        }
        return true;
      }
      if (
        picked &&
        selectedSource &&
        !registerPicked(picked, selectedSource.revision)
      )
        return;
      async function read(names: readonly string[]) {
        const missing = [...new Set(names)].filter(
          (name) => known.has(name) && !Object.hasOwn(files, name),
        );
        const maxFiles = mode ? REFERENCE_MAX_FILES : MAX_FILES;
        let sourceSlots = maxFiles - readCount;
        let manifestSlots =
          MAX_DEFINITION_WORKSPACE_MANIFESTS - manifestReadCount;
        // Definition reads are incremental. A worker requesting more than one
        // batch no longer rejects *all* files in that round.
        const take = missing.filter((name) => {
          if (!mode && isWorkspaceManifest(name)) {
            if (manifestSlots <= 0) {
              budgetReason = "manifest_limit";
              return false;
            }
            manifestSlots--;
            return true;
          }
          if (sourceSlots <= 0) {
            budgetReason = "file_limit";
            return false;
          }
          if (
            !mode &&
            maxFiles - readCount - sourceSlots >= DEFINITION_BATCH_FILES
          )
            return false;
          sourceSlots--;
          return true;
        });
        if (!take.length || (mode && take.length !== missing.length)) {
          budgetReason ??= "no_progress";
          return false;
        }
        const readStart = Date.now();
        let madeProgress = false;
        let unavailableReason: NavigationEvent["reason"];
        const log = (
          outcome: NavigationEvent["outcome"],
          failure?: NavigationEvent["reason"],
        ) =>
          recordNavigationDiagnostic({
            mode: navigationMode,
            stage: "api_file",
            outcome,
            reason: failure,
            elapsedMs: Date.now() - readStart,
            reads: readCount,
            manifests: manifestReadCount,
            chars,
            rounds,
          });
        for (let i = 0; i < take.length; i += 6) {
          if (!current()) {
            log("cancelled");
            return false;
          }
          const batch = take.slice(i, i + 6);
          for (const name of batch) {
            if (!mode && isWorkspaceManifest(name)) manifestReadCount++;
            else readCount++;
          }
          let loaded: (readonly [
            string,
            string | null,
            NavigationEvent["reason"]?,
          ])[];
          try {
            loaded = await awaitNavigation(task.signal, () =>
              Promise.all(
                batch.map(async (name) => {
                  try {
                    const source = sourceReaders.get(name);
                    if (source) {
                      const value = await source.read(name);
                      return [
                        name,
                        value,
                        value === null ? "read_failed" : undefined,
                      ] as const;
                    }
                    const data = scope.local
                      ? await gitCodeSnapshotFile(scope.repoPath, sha, name)
                      : await client.fetchQuery(
                          prSnapshotFileOptions(
                            scope.repoPath,
                            sha,
                            name,
                            scope.lens,
                          ),
                        );
                    const value = decode(data);
                    return [
                      name,
                      value,
                      value === null
                        ? data === null
                          ? "snapshot_unavailable"
                          : "unsupported"
                        : undefined,
                    ] as const;
                  } catch (error) {
                    if (!mode) throw error;
                    return [name, null, "read_failed"] as const;
                  }
                }),
              ),
            );
          } catch (error) {
            reason = "read_failed";
            log(
              task.signal.aborted && task.signal.reason !== "timeout"
                ? "cancelled"
                : "failed",
              task.signal.reason === "timeout" ? "timeout" : reason,
            );
            throw error;
          }
          if (!current()) {
            log("cancelled");
            return false;
          }
          for (const [name, value, failure] of loaded) {
            // Report a genuine failed request ahead of unavailable or
            // unsupported content. Never include the path or payload.
            if (failure === "read_failed" || !unavailableReason)
              unavailableReason = failure;
            if (chars + (value?.length ?? 0) > maxChars) {
              budgetReason = "char_limit";
              log("partial", budgetReason);
              return !mode && madeProgress;
            }
            chars += value?.length ?? 0;
            files[name] = value;
            madeProgress = true;
          }
        }
        const incomplete =
          take.length !== missing.length ||
          take.some((name) => files[name] === null);
        log(
          incomplete ? "partial" : "success",
          incomplete ? (budgetReason ?? unavailableReason) : undefined,
        );
        return madeProgress;
      }
      reason = "read_failed";
      if (known.has(path) && (!(await read([path])) || !current())) {
        reason = budgetReason ?? "read_failed";
        return;
      }
      // Node metadata reads are request-scoped and local-only, even for MR
      // commits. Do not hydrate an absent dependency lock from a remote.
      const metadataCache = new Map<string, string | null>();
      async function metadataText(name: string) {
        if (metadataCache.has(name)) return metadataCache.get(name) ?? null;
        if (
          !current() ||
          !snapshotPaths.includes(name) ||
          readCount >= MAX_FILES
        )
          return null;
        readCount++;
        let text: string | null = null;
        try {
          text = decode(
            await api("api_file", "read_failed", () =>
              gitCodeSnapshotFile(scope.repoPath, sha, name),
            ),
          );
        } catch {
          return null;
        }
        if (!current() || chars + (text?.length ?? 0) > maxChars) return null;
        chars += text?.length ?? 0;
        metadataCache.set(name, text);
        return text;
      }
      async function dependencyRouting(packageName: string, issuerPath = path) {
        const identity = await gateIdentity();
        if (!identity) return null;
        const key = JSON.stringify([issuerPath, packageName]);
        const cached = routingCache.get(key);
        if (cached) return cached;
        const route = await resolveSnapshotDependency({
          paths: snapshotPaths,
          issuerPath,
          packageName,
          readText: metadataText,
          current,
          immutable: FULL_OID_RE.test(sha),
        });
        if (!current() || (await gateIdentity()) !== identity) return null;
        routingCache.set(key, route);
        return route;
      }
      // The exact selected npm row may prove a full Git pin in an already
      // registered matching local repository. Never preload every same-named
      // package into a flat node_modules tree or automatically query a registry.
      // References and inherited config imports need their own exact issuer
      // proof and are intentionally partial in this stage.
      async function loadRegistrySource(
        packageName: string,
        configIssuer?: string,
      ) {
        const routeKey = JSON.stringify([configIssuer ?? path, packageName]);
        if (mode || triedRegistry.has(routeKey) || triedRegistry.size >= 4)
          return null;
        triedRegistry.add(routeKey);
        const route = await dependencyRouting(packageName, configIssuer);
        if (
          !route ||
          route.status !== "resolved" ||
          !route.npmPinMetadata ||
          !route.virtualLocation
        )
          return null;
        const identity = routingIdentity;
        const { recentRepos } = await api(
          "api_settings",
          "external_source_unavailable",
          loadSettings,
        );
        if (!current() || (await gateIdentity()) !== identity) return null;
        const repos = prioritizePackageRepos(recentRepos, packageName);
        let candidate = await api(
          "api_package_source",
          "external_source_unavailable",
          () =>
            matchPinnedGitSource(
              { repos, packageName, current, decode },
              route.npmPinMetadata as string,
            ),
        );
        // Preserve the existing private config-tag fallback only for a unique
        // actual declaring config. This is local, inferred and partial;
        // it is not a registry artifact/source identity.
        if (
          !candidate &&
          configIssuer &&
          current() &&
          (await gateIdentity()) === identity
        ) {
          candidate = await api(
            "api_package_source",
            "external_source_unavailable",
            () =>
              matchLocalPrivateVersionTag(
                { repos, packageName, current, decode },
                route.npmPinMetadata as string,
              ),
          );
          if (candidate) dependencyPartial = true;
        }
        if (!candidate || !current() || (await gateIdentity()) !== identity)
          return null;
        const source = await api(
          "api_package_source",
          "external_source_unavailable",
          () =>
            loadPackageSource(
              candidate,
              packageName,
              current,
              decode,
              route.virtualLocation,
            ),
        ).catch(() => null);
        if (
          !source ||
          !current() ||
          (await gateIdentity()) !== identity ||
          !registerPicked(source, candidate)
        )
          return null;
        return candidate;
      }
      if (mode === "references") {
        const configs = paths.filter((name) => REFERENCE_CONTEXT.test(name));
        const sources = paths.filter(
          (name) => DEFINITION_FILE_RE.test(name) && name !== path,
        );
        await read(
          configs
            .filter((name) => !Object.hasOwn(files, name))
            .slice(0, REFERENCE_MAX_FILES - readCount),
        );
        if (!current()) return;
        await read(
          prioritizeReferenceSources(path, sources, files)
            .filter((name) => !Object.hasOwn(files, name))
            .slice(0, Math.max(0, REFERENCE_MAX_FILES - readCount)),
        );
        if (!current()) return;
      }
      if (!current()) return;
      if (!known.has(path)) {
        reason = "snapshot_unavailable";
        toast.info("This file was not found in the selected revision.");
        return;
      }
      reason = "worker_failed";
      worker = new Worker(
        new URL("./review-definition-worker.ts", import.meta.url),
        { type: "module" },
      );
      for (let round = 0; round < maxRounds && current(); round++) {
        rounds = round + 1;
        reason = "worker_failed";
        const activeWorker = worker;
        const output = await api("worker", "worker_failed", () =>
          resolveInWorker(
            activeWorker,
            {
              mode,
              path,
              paths,
              files,
              line: position.line,
              column: position.column,
              lineText: position.lineText,
            },
            task.signal,
          ),
        );
        if (!current()) return;
        if (output.read.length) {
          reason = "read_failed";
          budgetReason = undefined;
          if (await read(output.read)) continue;
          break;
        }
        if (
          !mode &&
          !output.targets.length &&
          output.missingConfigPackages?.length
        ) {
          let added = false;
          for (const packageName of output.missingConfigPackages.slice(0, 4)) {
            const issuers = Object.entries(files).filter(([name, body]) => {
              if (
                !snapshotPaths.includes(name) ||
                typeof body !== "string" ||
                !/(?:^|\/)[jt]sconfig[^/]*\.json$/i.test(name)
              )
                return false;
              try {
                const ref = JSON.parse(body).extends;
                return (Array.isArray(ref) ? ref : [ref]).some(
                  (value) =>
                    typeof value === "string" &&
                    (value === packageName ||
                      value.startsWith(packageName + "/")),
                );
              } catch {
                return false;
              }
            });
            if (
              issuers.length === 1 &&
              (await loadRegistrySource(packageName, issuers[0][0]))
            )
              added = true;
          }
          if (added) continue;
        }
        if (
          output.missingConfigPackages?.length ||
          (mode && output.unresolvedPackageImport)
        ) {
          // No exact issuer for inherited config packages, and a flat virtual
          // package can contaminate cross-project references. Keep partial
          // rather than present guessed semantic targets.
          dependencyPartial = true;
        }
        const targets = [
          ...new Map(
            output.targets.map((target) => [
              JSON.stringify([target.path, target.line, target.column]),
              target,
            ]),
          ).values(),
        ]
          .filter((target) => typeof files[target.path] === "string")
          .slice(0, mode ? 100 : 12)
          .map((target) => ({ ...target, text: files[target.path] as string }));
        targetCount = targets.length;
        const localTargets = targets.filter(
          (target) => !origins.has(target.path),
        );
        if (!mode && !localTargets.length && targets.length === 1) {
          const target = targets[0];
          const origin = origins.get(target.path);
          if (origin) {
            if (!routingIdentity || (await gateIdentity()) !== routingIdentity)
              return;
            const { recentRepos } = await api(
              "api_settings",
              "external_source_unavailable",
              loadSettings,
            );
            const repo = recentRepos.find(
              (entry) => entry.path === origin.repoPath,
            );
            if (
              !repo ||
              !current() ||
              (await gateIdentity()) !== routingIdentity
            ) {
              reason = "external_source_unavailable";
              return;
            }
            const resolvedSource = sourceRevisions.get(target.path);
            useUiStore.getState().openRepositorySource({
              repoName: repo.name,
              repoPath: repo.path,
              sourceSnapshot: {
                commit: origin.commit,
                path: origin.path,
                line: target.line,
                column: target.column,
                label: resolvedSource
                  ? resolvedSource.basis === "tag"
                    ? `Matched by version tag · ${resolvedSource.ref}`
                    : resolvedSource.basis === "local-tag"
                      ? `Matched local package version · ${resolvedSource.ref}`
                      : resolvedSource.basis === "git-pin"
                        ? "Pinned by lockfile"
                        : `Manually specified · ${resolvedSource.ref}`
                  : "Pinned by lockfile",
              },
            });
            outcome = "success";
            reason = undefined;
            return true;
          }
        }
        if (localTargets.length) {
          outcome =
            output.partial ||
            dependencyPartial ||
            (mode && output.targets.length > 100)
              ? "partial"
              : "success";
          reason = undefined;
          const target = localTargets[0];
          if (
            !mode &&
            !from &&
            !output.partial &&
            output.targets.length === 1 &&
            targets.length === 1 &&
            target &&
            target.path !== path &&
            known.has(target.path) &&
            canOpenDefinitionSource(
              position.side,
              sha,
              scope.local ? scope.local.new : scope.headSha,
            ) &&
            sourceOpening?.open({ ...target, repoPath: scope.repoPath, sha })
          ) {
            recordNavigationDiagnostic({
              mode: navigationMode,
              stage: "source",
              outcome: "started",
            });
            return true;
          }
          remember(
            {
              side: position.side,
              sha,
              sourceLabel,
              targets: localTargets,
              ...(mode
                ? {
                    references: {
                      partial:
                        !!output.partial ||
                        dependencyPartial ||
                        output.targets.length > 100,
                    },
                  }
                : {}),
            },
            from,
          );
        } else if (mode) {
          reason = !output.resolved ? "no_definition" : "no_references";
          outcome = output.partial || dependencyPartial ? "partial" : "failed";
          toast.info(
            !output.resolved
              ? "Could not resolve this symbol in the selected MR revision."
              : output.partial || dependencyPartial
                ? "No references found in the files analyzed. Coverage is partial."
                : "No references found in this MR revision.",
          );
        } else if (output.workspacePackageUnavailable) {
          reason =
            manifestCount > MAX_DEFINITION_WORKSPACE_MANIFESTS
              ? "manifest_limit"
              : "workspace_package_unavailable";
          toast.info(
            output.workspacePackageUnavailable === "internal"
              ? "No definition found for this workspace package in the selected revision."
              : "Could not verify this workspace package in the selected revision.",
          );
        } else if (!selectedSource && output.unresolvedPackageImport) {
          reason = "external_source_unavailable";
          const { packageName } = output.unresolvedPackageImport;
          const identity = await gateIdentity();
          if (!identity) {
            if (current())
              toast.info(
                "Enable Node Project Tools to resolve external package sources.",
              );
            return;
          }
          const route = await dependencyRouting(packageName);
          if (!current() || (await gateIdentity()) !== identity) return;
          if (
            route?.status === "resolved" &&
            (route.locator.workspace || route.locator.name !== packageName)
          ) {
            toast.info(
              "This package needs a verified workspace or alias source mapping.",
            );
            return;
          }
          // Installed bytes may only answer a current local working-copy
          // query, never a historical commit, index, or remote MR.
          const nativeScope = toolsRef.current?.artifactScope?.();
          const nativeKey = artifactKey();
          if (
            !from &&
            localRevision === "worktree" &&
            nativeScope &&
            nativeKey &&
            nativeScope.activation.repoPath === scope.repoPath &&
            route?.status === "resolved" &&
            typeof files[path] === "string"
          ) {
            const prepared = await exactArtifactRequest(
              nativeScope,
              route,
              path,
              files[path] as string,
              snapshotPaths,
              metadataText,
              current,
            );
            if (prepared && current() && artifactKey() === nativeKey) {
              const input = {
                path,
                paths: [...snapshotPaths],
                files: { ...files },
                line: position.line,
                column: position.column,
                lineText: position.lineText,
              };
              const choose = async () => {
                if (
                  artifactPending.current &&
                  !artifactPending.current.signal.aborted
                )
                  return;
                const controller = new AbortController();
                artifactPending.current = controller;
                const live = () =>
                  !controller.signal.aborted &&
                  nodeEnabledRef.current &&
                  artifactKey() === nativeKey &&
                  useUiStore.getState().interactionEpoch === epoch &&
                  !lineComposerOpen();
                const timer = setTimeout(() => controller.abort(), 20000);
                let dependencyWorker: Worker | undefined;
                setWorking(true);
                try {
                  if (
                    !live() ||
                    (await currentNodeRoutingIdentity()) !== identity ||
                    !live()
                  )
                    return;
                  dependencyWorker = new Worker(
                    new URL("./review-definition-worker.ts", import.meta.url),
                    { type: "module" },
                  );
                  const worker = dependencyWorker;
                  const targets = await resolveInstalledSource(
                    nativeScope,
                    prepared.request,
                    prepared.prefix,
                    input,
                    live,
                    {
                      open: openProjectArtifact,
                      read: readProjectArtifact,
                      close: closeProjectArtifact,
                      resolve: (input) =>
                        resolveInWorker(worker, input, controller.signal),
                    },
                  );
                  if (
                    !live() ||
                    (await currentNodeRoutingIdentity()) !== identity ||
                    !live()
                  )
                    return;
                  setArtifactOffer(null);
                  if (!targets.length) {
                    toast.info(
                      "No definition verified in the installed package.",
                    );
                    return;
                  }
                  remember(
                    {
                      side: position.side,
                      sha,
                      artifactScope: nativeKey,
                      sourceLabel: targets[0].provenance,
                      targets,
                    },
                    null,
                  );
                } catch {
                  if (live())
                    toast.info(
                      "Installed package source unavailable or changed.",
                    );
                } finally {
                  clearTimeout(timer);
                  dependencyWorker?.terminate();
                  if (artifactPending.current === controller) {
                    artifactPending.current = null;
                    setWorking(false);
                  }
                }
              };
              setArtifactOffer({
                key: nativeKey,
                viewKey: key,
                epoch,
                label: packageName + "@" + prepared.request.version,
                choose,
              });
              outcome = "partial";
              reason = "source_picker";
              return;
            }
          }
          const candidate = await loadRegistrySource(packageName);
          if (candidate) continue;
          if (!current() || (await gateIdentity()) !== identity) return;
          const { recentRepos } = await api(
            "api_settings",
            "external_source_unavailable",
            loadSettings,
          );
          if (!current() || (await gateIdentity()) !== identity) return;
          const repos = prioritizePackageRepos(recentRepos, packageName);
          if (repos.length) {
            reason = "source_picker";
            outcome = "partial";
            setSourcePicker({
              key,
              epoch,
              position,
              preview: from,
              packageName,
              version: route?.status === "resolved" ? route.versionHint : null,
              sourceHint:
                route?.status === "resolved"
                  ? route.sourceHint
                  : "Dependency source not verified in this revision.",
              nodeIdentity: identity,
              virtualLocation:
                route?.status === "resolved"
                  ? route.virtualLocation
                  : undefined,
              repos,
            });
          } else
            toast.info("No added repository is available as a package source.");
        } else if (!selectedSource) {
          reason = "no_definition";
          toast.info("No definition found in this MR revision.");
        }
        return;
      }
      if (current()) {
        reason = budgetReason ?? "round_limit";
        toast.info(
          "Could not resolve the definition within the snapshot limit.",
        );
      }
    } catch {
      if (task.signal.reason === "timeout") reason = "timeout";
      if (current())
        toast.info(
          mode
            ? "Could not analyze references in this MR revision."
            : "Could not load the definition from this MR revision.",
        );
    } finally {
      if (task.signal.reason === "timeout") {
        reason = "timeout";
        outcome = "failed";
        if (
          active.current === task &&
          useUiStore.getState().interactionEpoch === epoch
        )
          toast.info(
            mode
              ? "Reference analysis timed out."
              : "Definition lookup timed out.",
          );
      } else if (!current() && outcome !== "success" && outcome !== "partial") {
        outcome = "cancelled";
        reason = undefined;
      }
      recordNavigationDiagnostic({
        mode: navigationMode,
        stage: "result",
        outcome,
        reason,
        elapsedMs: Date.now() - started,
        reads: readCount,
        manifests: manifestReadCount,
        chars,
        rounds,
        targets: targetCount,
      });
      clearTimeout(timeout);
      worker?.terminate();
      if (active.current === task) {
        active.current = null;
        setWorking(false);
      }
    }
  }
  async function openFile(path: string, line: number, sha: string) {
    const start = Date.now();
    const mode = "quick_open";
    let outcome: NavigationEvent["outcome"] = "failed";
    let reason: NavigationEvent["reason"] = "snapshot_unavailable";
    recordNavigationDiagnostic({ mode, stage: "start", outcome: "started" });
    if (
      !scope.enabled ||
      lineComposerOpen() ||
      sha !== scope.headSha ||
      !FULL_OID_RE.test(sha)
    ) {
      recordNavigationDiagnostic({
        mode,
        stage: "result",
        outcome: "cancelled",
        reason: "snapshot_mismatch",
      });
      return;
    }
    clearSourcePicker();
    active.current?.abort();
    const task = new AbortController();
    active.current = task;
    const epoch = useUiStore.getState().interactionEpoch;
    const current = () =>
      !task.signal.aborted &&
      useUiStore.getState().interactionEpoch === epoch &&
      !lineComposerOpen();
    setWorking(true);
    try {
      const files = await navigationApi(
        mode,
        "api_listing",
        "snapshot_unavailable",
        () =>
          client.fetchQuery(
            prSnapshotFilesOptions(
              scope.repoPath,
              scope.number,
              sha,
              scope.lens,
            ),
          ),
      );
      if (
        !current() ||
        !files.some((file) => !file.undecodable && file.path === path)
      )
        return;
      reason = "read_failed";
      const text = decode(
        await navigationApi(mode, "api_file", "read_failed", () =>
          client.fetchQuery(
            prSnapshotFileOptions(scope.repoPath, sha, path, scope.lens),
          ),
        ),
      );
      if (!current()) return;
      if (text === null) {
        toast.info("This file is unavailable as text in this MR revision.");
        return;
      }
      const targetLine = Math.max(
        1,
        Math.min(line, text.split(/\r?\n/).length),
      );
      remember(
        {
          sha,
          side: "new",
          targets: [{ path, line: targetLine, column: 0, name: path, text }],
        },
        preview,
      );
      outcome = "success";
      reason = undefined;
    } catch {
      if (current())
        toast.info("Could not open this file from the MR revision.");
    } finally {
      if (!current()) {
        outcome = "cancelled";
        reason = undefined;
      }
      recordNavigationDiagnostic({
        mode,
        stage: "result",
        outcome,
        reason,
        elapsedMs: Date.now() - start,
      });
      if (active.current === task) {
        active.current = null;
        setWorking(false);
      }
    }
  }

  const chooser =
    sourcePicker?.key === key &&
    sourcePicker.epoch === useUiStore.getState().interactionEpoch
      ? sourcePicker
      : null;

  async function chooseSource(choice: SourceRevisionChoice) {
    if (!chooser) return false;
    pendingPicker.current?.abort();
    const controller = new AbortController();
    pendingPicker.current = controller;
    const current = () =>
      !controller.signal.aborted &&
      useUiStore.getState().interactionEpoch === chooser.epoch &&
      !lineComposerOpen();
    if (
      !nodeEnabledRef.current ||
      (await currentNodeRoutingIdentity()) !== chooser.nodeIdentity ||
      !current()
    )
      return false;
    const revisionScope = {
      repos: chooser.repos,
      packageName: chooser.packageName,
      current,
      decode,
    };
    const revision = await navigationApi(
      "definition",
      "api_package_source",
      "external_source_unavailable",
      async () =>
        choice.kind === "version-tag"
          ? chooser.version &&
            (await suggestVersionTag(
              revisionScope,
              choice.path,
              chooser.version,
            ))
          : await pickExternalRevision(revisionScope, {
              ...choice,
              kind: choice.kind,
            }),
    );
    if (!revision || !current())
      recordNavigationDiagnostic({
        mode: "definition",
        stage: "source",
        outcome: current() ? "failed" : "cancelled",
        reason: "external_source_unavailable",
      });
    if (
      !revision ||
      !current() ||
      (await currentNodeRoutingIdentity()) !== chooser.nodeIdentity
    )
      return false;
    const opened = await open(chooser.position, chooser.preview, undefined, {
      revision,
      packageName: chooser.packageName,
      nodeIdentity: chooser.nodeIdentity,
      virtualLocation: chooser.virtualLocation,
    });
    if (!opened && current()) setSourcePicker(chooser);
    return opened === true;
  }

  return {
    open,
    chooser,
    artifactOffer:
      artifactOffer?.key === artifactKey() &&
      artifactOffer.viewKey === key &&
      artifactOffer.epoch === useUiStore.getState().interactionEpoch
        ? artifactOffer
        : null,
    chooseSource,
    cancelSource: () => {
      recordNavigationDiagnostic({
        mode: "definition",
        stage: "source",
        outcome: "cancelled",
      });
      clearSourcePicker();
      active.current?.abort();
    },
    findReferences: (position: ReviewDefinitionPosition) =>
      open(position, null, "references"),
    openFile,
    working,
    preview,
    canBack: !!history && history.index > 0,
    canForward: !!history && history.index + 1 < history.entries.length,
    historyIndex: history?.index ?? 0,
    move,
    close: () => {
      recordNavigationDiagnostic({
        mode: "peek",
        stage: "result",
        outcome: "cancelled",
      });
      clearSourcePicker();
      active.current?.abort();
      setResult(null);
    },
  };
}
