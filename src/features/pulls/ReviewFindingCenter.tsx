import {
  ArrowRightIcon,
  CaretDownIcon,
  CaretUpIcon,
  XIcon,
} from "@phosphor-icons/react";
import { RelativeTime } from "@/components/relative-time";
import { Button } from "@/components/ui/button";
import { PROVIDER_LABELS } from "@/lib/ai/providers";
import { useT } from "@/lib/i18n/runtime";
import {
  currentReviewAnchor,
  type FindingSeverity,
  findingRecheckResults,
  parseReviewFindings,
  type ReviewFinding,
} from "@/lib/pulls/review-workbench";
import { type PersistedReview, reviewText } from "@/lib/pulls/reviews-history";
import { formatDuration, validEpochMs } from "@/lib/time";
import { FindingRecheck, type FindingRecheckProps } from "./FindingRecheck";

export const findingRows = (
  record: PersistedReview | undefined,
): ReviewFinding[] =>
  record && record.workbench?.format === "finding-headings-v1" && !record.phase
    ? parseReviewFindings(reviewText(record))
    : [];
export const countFindings = (
  findings: readonly ReviewFinding[],
  severity: FindingSeverity,
) => findings.filter((finding) => finding.severity === severity).length;
const runLabel = (record: PersistedReview) =>
  typeof record.workbench?.focus?.name === "string"
    ? record.workbench.focus.name
    : record.mode === "security"
      ? "Security audit"
      : "Review";
const shaLabel = (record: PersistedReview) =>
  typeof record.headSha === "string" ? record.headSha.slice(0, 8) : "—";
const reviewProviderLabel = (record: PersistedReview) =>
  record.workbench
    ? (PROVIDER_LABELS[record.workbench.provider] ?? record.model)
    : record.model;
export function ReviewFindingBadge({
  severity,
}: {
  severity: FindingSeverity;
}) {
  return (
    <span data-review-severity={severity} className="review-finding-badge">
      {severity.toUpperCase()}
    </span>
  );
}
export function LatestReviewSummary({
  record,
  currentHead,
  comparisonKey,
  canNavigate,
  onOpen,
}: {
  record?: PersistedReview;
  currentHead?: string;
  comparisonKey?: string;
  canNavigate?: (record: PersistedReview, finding: ReviewFinding) => boolean;
  onOpen?: (record: PersistedReview, finding?: ReviewFinding) => void;
}) {
  const t = useT();
  if (!record)
    return (
      <p className="review-center-note">
        {t("No completed review yet. Run a review from Quick Run.")}
      </p>
    );
  const metadata = record.workbench;
  const findings = findingRows(record);
  const rechecks =
    typeof metadata?.comparisonKey === "string"
      ? findings.flatMap((finding) =>
          findingRecheckResults(
            record.findingRechecks,
            finding,
            record.headSha,
            metadata.comparisonKey!,
          ).map((result) => ({ finding, result })),
        )
      : [];
  return (
    <div className="review-center-summary">
      <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
        <span>{runLabel(record)}</span>
        <span>{reviewProviderLabel(record)}</span>
        <span className="font-mono">{shaLabel(record)}</span>
        {currentReviewAnchor(record, currentHead, comparisonKey) ? (
          <span className="text-success">{t("Current")}</span>
        ) : record.headSha && currentHead && record.headSha !== currentHead ? (
          <span className="text-warning">{t("Older revision")}</span>
        ) : null}
      </div>
      {metadata?.format === "finding-headings-v1" ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            {(["high", "medium", "low"] as const).map((severity) => (
              <div
                className="review-center-metric"
                data-review-severity={severity}
                key={severity}
              >
                <strong>{countFindings(findings, severity)}</strong>
                <small>
                  {severity === "high"
                    ? t("High")
                    : severity === "medium"
                      ? t("Medium")
                      : t("Low")}
                </small>
              </div>
            ))}
          </div>
          <div className="text-sm">
            <strong>{t("Scope")}</strong>
            <p className="text-xs text-muted-foreground">
              {Number.isSafeInteger(metadata.suppliedFiles)
                ? metadata.suppliedFiles
                : "—"}{" "}
              {t("files supplied")} ·{" "}
              {metadata.diffTruncated || metadata.filesUnknown
                ? t("Partial diff or file list")
                : t("Diff supplied")}{" "}
              · {t("Additional reads and tests not reported")}
            </p>
          </div>
          <div className="review-center-subheading">
            <span>{t("Findings")}</span>
            {onOpen && findings.some((f) => canNavigate?.(record, f)) && (
              <Button size="xs" variant="ghost" onClick={() => onOpen(record)}>
                {t("Open all in Changes")} <ArrowRightIcon />
              </Button>
            )}
          </div>
          {!findings.length && (
            <p className="review-center-note">
              {t(
                "No structured findings reported. Read the original result below.",
              )}
            </p>
          )}
          {findings.map((f) => (
            <button
              type="button"
              className="review-center-row review-finding-link w-full text-left"
              key={f.id}
              onClick={() => onOpen?.(record, f)}
              disabled={!onOpen || !canNavigate?.(record, f)}
            >
              <ReviewFindingBadge severity={f.severity} />
              <div className="flex-1 min-w-0">
                <p className="truncate font-medium">{f.title}</p>
                <p className="font-mono truncate text-xs text-muted-foreground">
                  {f.path}:{f.line}
                </p>
                {!canNavigate?.(record, f) && (
                  <span className="text-xs text-muted-foreground">
                    {t("Location not verified in current comparison")}
                  </span>
                )}
              </div>
              <ArrowRightIcon className="shrink-0 text-primary" />
            </button>
          ))}
          {rechecks.length > 0 && (
            <details className="review-center-note">
              <summary className="cursor-pointer font-medium">
                {t("Private recheck sessions")} ({rechecks.length})
              </summary>
              <div className="space-y-2 mt-2">
                {rechecks.map(({ finding, result }) => (
                  <article
                    key={result.id}
                    className="rounded-md bg-background/70 p-2"
                  >
                    <div className="text-sm font-medium">{finding.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {PROVIDER_LABELS[result.provider] ?? result.provider} ·{" "}
                      {result.model} ·{" "}
                      <RelativeTime
                        date={new Date(result.finishedAt).toISOString()}
                      />{" "}
                      ·{" "}
                      {result.coverage === "single-file"
                        ? t("Selected file patch supplied")
                        : t("Selected file patch truncated")}
                    </div>
                    <p className="text-sm whitespace-pre-wrap break-words">
                      {result.text}
                    </p>
                  </article>
                ))}
              </div>
            </details>
          )}
        </>
      ) : (
        <p className="review-center-note">
          {t(
            "This earlier review has no structured findings or recorded coverage. Its original result is preserved.",
          )}
        </p>
      )}
    </div>
  );
}
export function ReviewHistorySummary({
  records,
  currentHead,
  comparisonKey,
  onSelect,
}: {
  records: PersistedReview[];
  currentHead?: string;
  comparisonKey?: string;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  if (!records.length)
    return (
      <p className="review-center-note">{t("No completed review history")}</p>
    );
  return (
    <div className="overflow-x-auto">
      <table className="review-center-table w-full text-sm">
        <thead>
          <tr>
            {[
              "Review",
              "Revision",
              "Findings",
              "Provider",
              "Duration",
              "Time",
              "Actions",
            ].map((label) => (
              <th key={label}>{t(label)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {records.map((record) => {
            const rows = findingRows(record);
            const source = record.workbench?.focus?.extension;
            return (
              <tr key={record.id}>
                <td>
                  {runLabel(record)}
                  {source &&
                    typeof source.pluginId === "string" &&
                    typeof source.version === "string" && (
                      <p
                        className="text-xs text-muted-foreground break-all"
                        title={
                          typeof source.digest === "string"
                            ? source.digest
                            : undefined
                        }
                      >
                        {source.pluginId} · {source.version}
                        {source.edited === true ? " · " + t("Edited") : ""}
                      </p>
                    )}
                </td>
                <td>
                  <span className="font-mono">{shaLabel(record)}</span>{" "}
                  {currentReviewAnchor(record, currentHead, comparisonKey) ? (
                    <span className="text-success">{t("Current")}</span>
                  ) : null}
                </td>
                <td>
                  {record.workbench?.format === "finding-headings-v1"
                    ? countFindings(rows, "high") +
                      " high · " +
                      countFindings(rows, "medium") +
                      " medium · " +
                      countFindings(rows, "low") +
                      " low"
                    : t("Not recorded")}
                </td>
                <td>{reviewProviderLabel(record)}</td>
                <td>
                  {validEpochMs(record.finishedAt) &&
                  validEpochMs(record.startedAt) &&
                  record.finishedAt >= record.startedAt
                    ? formatDuration(record.finishedAt - record.startedAt)
                    : "—"}
                </td>
                <td>
                  {validEpochMs(record.finishedAt) ? (
                    <RelativeTime
                      date={new Date(record.finishedAt).toISOString()}
                    />
                  ) : (
                    "—"
                  )}
                </td>
                <td>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => onSelect(record.id)}
                  >
                    {t("Open result")} <ArrowRightIcon />
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
export function ReviewFindingCard({
  finding,
  onDraft,
  onAsk,
  onDismiss,
  drafted,
  recheck,
}: {
  finding: ReviewFinding;
  onDraft?: () => void;
  onAsk?: () => void;
  onDismiss: () => void;
  drafted?: boolean;
  recheck?: FindingRecheckProps;
}) {
  const t = useT();
  return (
    <article className="review-inline-finding ph-no-capture">
      <div className="flex items-center gap-2">
        <ReviewFindingBadge severity={finding.severity} />
        <small className="text-muted-foreground">
          {t("Verified location · AI finding")}
        </small>
        <Button
          className="ml-auto"
          size="icon-xs"
          variant="ghost"
          aria-label={t("Dismiss finding")}
          onClick={onDismiss}
        >
          <XIcon />
        </Button>
      </div>
      <strong>{finding.title}</strong>
      <p className="whitespace-pre-wrap break-words text-sm">
        {finding.detail}
      </p>
      <div className="flex gap-2">
        {onDraft && (
          <Button size="sm" disabled={drafted} onClick={onDraft}>
            {drafted ? t("Draft added") : t("Add review draft")}
          </Button>
        )}
        {onAsk && (
          <Button size="sm" variant="outline" onClick={onAsk}>
            {t("Ask AI in MR Chat")}
          </Button>
        )}
        <span className="ml-auto self-center text-xs text-muted-foreground">
          {t("Private")}
        </span>
      </div>
      {recheck && (
        <FindingRecheck
          key={
            recheck.record.id + ":" + recheck.comparisonKey + ":" + finding.id
          }
          {...recheck}
        />
      )}
    </article>
  );
}
export function ReviewFindingsPanel({
  findings,
  selectedId,
  onSelect,
  onClose,
  onReview,
}: {
  findings: ReviewFinding[];
  selectedId?: string;
  onSelect: (finding: ReviewFinding) => void;
  onClose: () => void;
  onReview: () => void;
}) {
  const t = useT();
  const index = Math.max(
    0,
    findings.findIndex((f) => f.id === selectedId),
  );
  return (
    <aside className="review-findings-sidebar ph-no-capture">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">
          {t("AI Findings")}{" "}
          <span className="review-center-tag">{findings.length}</span>
        </h2>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t("Close findings")}
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>{t("Verified current comparison")}</span>
        <Button
          size="icon-xs"
          variant="secondary"
          disabled={index === 0}
          aria-label={t("Previous finding")}
          onClick={() => onSelect(findings[index - 1])}
        >
          <CaretUpIcon />
        </Button>
        <Button
          size="icon-xs"
          variant="secondary"
          disabled={index >= findings.length - 1}
          aria-label={t("Next finding")}
          onClick={() => onSelect(findings[index + 1])}
        >
          <CaretDownIcon />
        </Button>
        <span>
          {findings.length ? index + 1 : 0} / {findings.length}
        </span>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        {findings.map((f) => (
          <button
            className="review-finding-side-row text-left w-full"
            data-selected={f.id === selectedId || undefined}
            key={f.id}
            onClick={() => onSelect(f)}
          >
            <ReviewFindingBadge severity={f.severity} />
            <p className="font-medium">{f.title}</p>
            <p className="font-mono text-xs text-primary truncate">
              {f.path}:{f.line}
            </p>
          </button>
        ))}
      </div>
      <Button size="sm" variant="outline" onClick={onReview}>
        {t("View Review result")} <ArrowRightIcon />
      </Button>
      <p className="review-center-note">
        {t(
          "Verified locations do not prove findings are correct. Nothing is posted automatically.",
        )}
      </p>
    </aside>
  );
}
