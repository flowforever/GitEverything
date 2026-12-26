import { useCallback, useEffect, useRef, useState } from "react";
import { RelativeTime } from "@/components/relative-time";
import { Button } from "@/components/ui/button";
import { cancelAgentReview } from "@/lib/ai/agent";
import { PROVIDER_LABELS } from "@/lib/ai/providers";
import { streamAi } from "@/lib/ai/stream";
import type { AiSettings } from "@/lib/ai/types";
import { useT } from "@/lib/i18n/runtime";
import {
  buildFindingRecheckPrompt,
  type FindingRecheckResult,
  findingRecheckResults,
  type ReviewFinding,
} from "@/lib/pulls/review-workbench";
import {
  appendFindingRecheck,
  type PersistedReview,
} from "@/lib/pulls/reviews-history";

export interface FindingRecheckProps {
  record: PersistedReview;
  finding: ReviewFinding;
  repoPath: string;
  comparisonKey: string;
  patch: string;
  ai: AiSettings | undefined;
  isCurrent: () => boolean;
  onSaved: () => void;
}
export function FindingRecheck({
  record,
  finding,
  repoPath,
  comparisonKey,
  patch,
  ai,
  isCurrent,
  onSaved,
}: FindingRecheckProps) {
  const t = useT();
  const active = useRef<{
    cancelled: boolean;
    controller?: AbortController;
    cliId?: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [failure, setFailure] = useState(false);
  const [unsaved, setUnsaved] = useState<FindingRecheckResult>();
  const [latest, setLatest] = useState<FindingRecheckResult>();
  const cancel = useCallback(() => {
    const run = active.current;
    if (!run) return;
    run.cancelled = true;
    run.controller?.abort();
    if (run.cliId) void cancelAgentReview(run.cliId).catch(() => undefined);
    active.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);
  async function recheck() {
    if (!ai || active.current || !isCurrent()) return;
    const run: {
      cancelled: boolean;
      controller?: AbortController;
      cliId?: string;
    } = { cancelled: false };
    active.current = run;
    setFailure(false);
    setUnsaved(undefined);
    setBusy(true);
    setStatus("");
    const startedAt = Date.now();
    const { system, prompt, coverage } = buildFindingRecheckPrompt(
      finding,
      patch,
      { headSha: record.headSha, comparisonKey },
    );
    let result = "";
    try {
      await streamAi({
        ai: { ...ai, cliRepoAware: false },
        system,
        prompt,
        repoPath,
        headSha: record.headSha,
        strictReviewHead: true,
        rejectRefusal: true,
        isCancelled: () => run.cancelled || !isCurrent(),
        setText: (text) => {
          if (!run.cancelled && isCurrent()) result = text;
        },
        setStatus: (line) => {
          if (!run.cancelled && isCurrent()) setStatus(line);
        },
        onAbort: (controller) => {
          run.controller = controller;
          if (run.cancelled || !isCurrent()) controller.abort();
        },
        onCliId: (id) => {
          run.cliId = id;
          if (run.cancelled || !isCurrent())
            void cancelAgentReview(id).catch(() => undefined);
        },
      });
      if (run.cancelled || !isCurrent()) return;
      if (!result.trim()) throw new Error("No recheck output");
      const receipt: FindingRecheckResult = {
        id: crypto.randomUUID(),
        findingId: finding.id,
        headSha: record.headSha,
        comparisonKey,
        provider: ai.provider,
        model: ai.model,
        text: result.slice(0, 24000),
        startedAt,
        finishedAt: Date.now(),
        coverage,
      };
      let saved = false;
      try {
        saved = await appendFindingRecheck(repoPath, record.id, receipt);
      } catch {
        /* A private result may be shown without claiming it persisted. */
      }
      if (run.cancelled || !isCurrent()) return;
      if (saved) {
        setLatest(receipt);
        onSaved();
      } else setUnsaved(receipt);
    } catch {
      if (!run.cancelled && isCurrent()) setFailure(true);
    } finally {
      if (!run.cancelled && active.current === run) {
        active.current = null;
        setBusy(false);
        setStatus("");
      }
    }
  }
  const stored = findingRecheckResults(
    record.findingRechecks,
    finding,
    record.headSha,
    comparisonKey,
  );
  const rows = latest
    ? [latest, ...stored.filter((row) => row.id !== latest.id)]
    : stored;
  const output = unsaved ? [unsaved, ...rows] : rows;
  return (
    <div className="mt-2 space-y-2 ph-no-capture">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={!ai || busy}
          onClick={() => void recheck()}
        >
          {t("Re-check finding")}
        </Button>
        {ai && (
          <small className="text-muted-foreground">
            {PROVIDER_LABELS[ai.provider]} · {ai.model}
          </small>
        )}
        {busy && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              cancel();
              setBusy(false);
              setStatus("");
            }}
          >
            {t("Cancel")}
          </Button>
        )}
      </div>
      {busy && (
        <p role="status" className="text-xs text-muted-foreground">
          {status || t("Rechecking this finding only…")}
        </p>
      )}
      {failure && (
        <p role="status" className="text-xs text-warning">
          {t("Recheck failed. Original finding unchanged.")}
        </p>
      )}
      {output.length > 0 && (
        <div className="space-y-1">
          <small className="text-muted-foreground">
            {t("Private recheck sessions · original finding unchanged")}
          </small>
          {output.map((row, index) => (
            <details
              key={row.id}
              open={index === 0}
              className="rounded-md bg-background/70 p-2"
            >
              <summary className="cursor-pointer text-xs">
                {PROVIDER_LABELS[row.provider] ?? row.provider} · {row.model} ·{" "}
                <RelativeTime date={new Date(row.finishedAt).toISOString()} />
              </summary>
              <p className="text-xs text-muted-foreground">
                {row.coverage === "single-file"
                  ? t("Selected file patch supplied")
                  : t("Selected file patch truncated")}
                {row === unsaved ? " · " + t("Not saved") : ""}
              </p>
              <p className="text-sm whitespace-pre-wrap break-words">
                {row.text}
              </p>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
