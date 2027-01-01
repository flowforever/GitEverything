import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { lineComposerOpen } from "@/features/diff/whitespace-mode";
import {
  type NavigationDiagnostic,
  recordNavigationDiagnostic,
} from "@/lib/diagnostics";
import { FULL_OID_RE } from "@/lib/git/oid";
import {
  prSnapshotComparisonOptions,
  prSnapshotFileOptions,
  prSnapshotFilesOptions,
} from "@/lib/git/queries/pr-snapshot";
import type { RemoteLens } from "@/lib/git/types";
import { useUiStore } from "@/lib/stores/ui";
import { toastErrorWithNote } from "@/lib/toast";
import { resolveCodeImportCandidates } from "./code-import-resolution";
import type { ReviewDefinitionPosition } from "./definition/review-definition-position";
import { PR_CODE_IMPORT_MAX_CHARS } from "./pr-code-imports";
import { decodePrFullFile } from "./pr-full-context";

type Navigation = {
  repoPath: string;
  number: number;
  lens: RemoteLens;
  headSha: string;
  path: string | null;
  enabled: boolean;
  comparisonSupported: boolean;
  onNavigate: (path: string) => void;
  onExternalImport?: (position: ReviewDefinitionPosition) => boolean;
};
type ImportChoices = {
  specifier: string;
  paths: string[];
  identity: string;
  epoch: number;
  generation: number;
  request: number;
};

function identity(value: Navigation) {
  return JSON.stringify([
    value.repoPath,
    value.lens,
    value.number,
    value.headSha,
    value.path,
  ]);
}

function textOf(data: Parameters<typeof decodePrFullFile>[0]): string | null {
  const result = decodePrFullFile(data);
  return result.kind === "text" &&
    result.text !== null &&
    result.text.length <= PR_CODE_IMPORT_MAX_CHARS
    ? result.text
    : null;
}

/** Snapshot reads may outlive the file, request or navigation that started them. */
export function usePrImportNavigation(value: Navigation) {
  const queryClient = useQueryClient();
  const live = useRef<Navigation | null>(null);
  const generation = useRef(0);
  const activation = useRef(0);
  const epochNow = useUiStore((state) => state.interactionEpoch);
  const [pendingChoices, setPendingChoices] = useState<ImportChoices | null>(
    null,
  );
  useLayoutEffect(() => {
    if (
      live.current === null ||
      identity(live.current) !== identity(value) ||
      (live.current.enabled && !value.enabled)
    )
      generation.current++;
    live.current = value;
    if (
      pendingChoices &&
      (!value.enabled ||
        pendingChoices.identity !== identity(value) ||
        pendingChoices.epoch !== epochNow)
    )
      setPendingChoices(null);
  });
  useLayoutEffect(
    () => () => {
      live.current = null;
      generation.current++;
    },
    [],
  );

  const onOpen = useCallback(
    async (specifier: string, sourcePath: string, kind?: string) => {
      const start = live.current;
      if (!start?.enabled || lineComposerOpen()) return;
      useUiStore.getState().noteUserInteraction();
      const epoch = useUiStore.getState().interactionEpoch;
      const request = ++activation.current;
      setPendingChoices(null);
      const version = generation.current;
      const current = () =>
        live.current !== null &&
        live.current.enabled &&
        generation.current === version &&
        activation.current === request &&
        useUiStore.getState().interactionEpoch === epoch &&
        !lineComposerOpen();
      const started = Date.now();
      let outcome: NavigationDiagnostic["outcome"] = "failed";
      let reason: NavigationDiagnostic["reason"] = "snapshot_unavailable";
      let reads = 0,
        chars = 0,
        manifests = 0,
        targetsCount = 0,
        readFailures = 0;
      let unsupported = 0;
      let resolutionLimit: NavigationDiagnostic["reason"];
      let externalPackage: string | undefined;
      recordNavigationDiagnostic({
        mode: "import",
        stage: "start",
        outcome: "started",
      });
      try {
        const files = await queryClient.fetchQuery(
          prSnapshotFilesOptions(
            start.repoPath,
            start.number,
            start.headSha,
            start.lens,
          ),
        );
        if (!current()) return;
        recordNavigationDiagnostic({
          mode: "import",
          stage: "api_listing",
          outcome: "success",
          elapsedMs: Date.now() - started,
        });
        const paths = new Set(
          files.filter((file) => !file.undecodable).map((file) => file.path),
        );
        manifests = [...paths].filter((path) =>
          /(?:^|\/)package\.json$/.test(path),
        ).length;
        recordNavigationDiagnostic({
          mode: "import",
          stage: "snapshot",
          outcome: "success",
          manifests,
        });
        reason = "read_failed";
        const candidates = await resolveCodeImportCandidates({
          sourcePath,
          specifier,
          kind,
          paths,
          onExternalPackage: (name) => {
            externalPackage = name;
          },
          onLimit: (limit) => {
            resolutionLimit ??= limit;
          },
          readText: async (path) => {
            if (!current() || !paths.has(path)) return null;
            reads++;
            try {
              const data = await queryClient.fetchQuery(
                prSnapshotFileOptions(
                  start.repoPath,
                  start.headSha,
                  path,
                  start.lens,
                ),
              );
              if (!current()) return null;
              const text = textOf(data);
              if (text === null) unsupported++;
              else chars += text.length;
              return text;
            } catch {
              readFailures++;
              return null;
            }
          },
        });
        if (!current()) return;
        const targets = [...new Set(candidates)]
          .filter((path) => paths.has(path))
          .slice(0, 64);
        targetsCount = targets.length;
        if (targets.length === 0) {
          // Preserve the local resolver's ambiguity and coverage limits. Route
          // to the existing definition source picker only on an exact external
          // import literal in this head, never a guessed package or old blob.
          if (
            externalPackage &&
            !resolutionLimit &&
            !readFailures &&
            !unsupported &&
            start.path === sourcePath &&
            paths.has(sourcePath) &&
            FULL_OID_RE.test(start.headSha) &&
            live.current?.onExternalImport
          ) {
            reads++;
            const data = await queryClient.fetchQuery(
              prSnapshotFileOptions(
                start.repoPath,
                start.headSha,
                sourcePath,
                start.lens,
              ),
            );
            const text = textOf(data);
            if (!current()) return;
            if (text !== null) {
              chars += text.length;
              const { staticImportPosition } = await import(
                "./definition/focus-import"
              );
              if (!current()) return;
              const position = staticImportPosition(
                sourcePath,
                text,
                specifier,
              );
              if (
                position &&
                live.current?.onExternalImport?.({
                  ...position,
                  path: sourcePath,
                  shownPath: sourcePath,
                  side: "new",
                  paintedHead: start.headSha,
                })
              ) {
                outcome = "partial";
                reason = "source_picker";
                return;
              }
            } else unsupported++;
          }
          reason =
            resolutionLimit ??
            (readFailures
              ? "read_failed"
              : unsupported
                ? "unsupported"
                : "no_definition");
          toast.info(`Could not find ${specifier} in this request's files.`);
          return;
        }
        outcome = "success";
        reason = undefined;
        if (targets.length === 1) live.current?.onNavigate(targets[0]);
        else
          setPendingChoices({
            specifier,
            paths: targets,
            identity: identity(start),
            epoch,
            generation: version,
            request,
          });
      } catch (error) {
        if (current()) {
          if (reason === "snapshot_unavailable")
            recordNavigationDiagnostic({
              mode: "import",
              stage: "api_listing",
              outcome: "failed",
              reason,
              elapsedMs: Date.now() - started,
            });
          toastErrorWithNote(error, "The current file is still open.");
        }
      } finally {
        if (!current() && outcome !== "success") {
          outcome = "cancelled";
          reason = undefined;
        }
        if (reads)
          recordNavigationDiagnostic({
            mode: "import",
            stage: "api_file",
            outcome:
              outcome === "cancelled"
                ? "cancelled"
                : readFailures || unsupported
                  ? "partial"
                  : "success",
            reason:
              outcome === "cancelled"
                ? undefined
                : readFailures
                  ? "read_failed"
                  : unsupported
                    ? "unsupported"
                    : undefined,
            reads,
            chars,
          });
        recordNavigationDiagnostic({
          mode: "import",
          stage: "result",
          outcome,
          reason,
          elapsedMs: Date.now() - started,
          reads,
          manifests,
          chars,
          targets: targetsCount,
        });
      }
    },
    [queryClient],
  );

  const getSource = useCallback(
    async (side: "old" | "new") => {
      const start = live.current;
      if (!start?.enabled || start.path === null) return null;
      const version = generation.current;
      const current = () =>
        live.current?.enabled && generation.current === version;
      try {
        if (side === "new") {
          const files = await queryClient.fetchQuery(
            prSnapshotFilesOptions(
              start.repoPath,
              start.number,
              start.headSha,
              start.lens,
            ),
          );
          if (
            !current() ||
            !files.some((file) => !file.undecodable && file.path === start.path)
          )
            return null;
          const data = await queryClient.fetchQuery(
            prSnapshotFileOptions(
              start.repoPath,
              start.headSha,
              start.path,
              start.lens,
            ),
          );
          const text = textOf(data);
          return current() && text !== null ? { path: start.path, text } : null;
        }
        if (!start.comparisonSupported) return null;
        const pair = await queryClient.fetchQuery(
          prSnapshotComparisonOptions(
            start.repoPath,
            start.number,
            start.headSha,
            start.path,
            start.lens,
          ),
        );
        if (
          !current() ||
          pair.headSha.toLowerCase() !== start.headSha.toLowerCase() ||
          !FULL_OID_RE.test(pair.baseSha) ||
          typeof pair.oldPath !== "string" ||
          (pair.newPath ?? pair.oldPath) !== start.path
        )
          return null;
        const text = textOf(pair.before);
        return text === null ? null : { path: pair.oldPath, text };
      } catch {
        return null;
      }
    },
    [queryClient],
  );

  const choices =
    pendingChoices &&
    value.enabled &&
    pendingChoices.identity === identity(value) &&
    pendingChoices.epoch === epochNow
      ? pendingChoices
      : null;
  const chooseTarget = (path: string) => {
    if (
      !choices ||
      !live.current?.enabled ||
      choices.generation !== generation.current ||
      choices.request !== activation.current ||
      choices.epoch !== useUiStore.getState().interactionEpoch ||
      lineComposerOpen() ||
      !choices.paths.includes(path)
    )
      return;
    setPendingChoices(null);
    live.current.onNavigate(path);
  };
  const dismissChoices = () => {
    activation.current++;
    setPendingChoices(null);
  };
  return { onOpen, getSource, choices, chooseTarget, dismissChoices };
}
