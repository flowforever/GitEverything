import {
  CheckCircleIcon,
  ClockIcon,
  ProhibitIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { clipTitleFromText } from "@/lib/clip-title";
import type { CiStatus, MyWorkItem } from "@/lib/git/types";
import { useT } from "@/lib/i18n/runtime";
import { cn } from "@/lib/utils";
import { WorkItemAuthor, WorkItemLabels } from "./WorkItemMetadata";
import { WorkUpdated } from "./WorkMrStatuses";

export const WORK_ROW_COLUMNS =
  "grid grid-cols-[minmax(0,1fr)_minmax(3.5rem,13%)_minmax(4rem,14%)_1rem] @min-[40rem]/work-list:grid-cols-[minmax(0,1fr)_minmax(5rem,16%)_minmax(4.25rem,12%)_minmax(5rem,15%)_1rem]";

export const WORK_MR_ROW_COLUMNS =
  "grid grid-cols-[minmax(0,1fr)_minmax(3.5rem,13%)_minmax(4rem,14%)_1rem] @min-[40rem]/work-list:grid-cols-[minmax(0,1fr)_minmax(5rem,16%)_minmax(4.25rem,12%)_minmax(5rem,15%)_1rem] @min-[50rem]/work-list:grid-cols-[minmax(0,1fr)_minmax(5rem,13%)_minmax(4.25rem,9%)_5.5rem_minmax(5rem,15%)_1rem]";

export const WORK_LIST_ROW_CONTENT =
  "min-h-[52px] w-full items-center gap-2 px-3 py-1.5 text-left text-xs";

export function workListLoadingCells(hasPipeline: boolean) {
  return [
    "",
    "hidden @min-[40rem]/work-list:block",
    "",
    ...(hasPipeline ? ["hidden @min-[50rem]/work-list:block"] : []),
    "",
    "",
  ];
}

/** Shared header and exact responsive tracks, including the final optional
 * action/indicator slot. The caller owns selection, scope and provider data. */
export function WorkListHeading({
  title,
  hasPipeline,
  className,
}: {
  title: string;
  hasPipeline: boolean;
  className?: string;
}) {
  const t = useT();
  return (
    <div
      aria-hidden
      className={cn(
        hasPipeline ? WORK_MR_ROW_COLUMNS : WORK_ROW_COLUMNS,
        "shrink-0 items-center gap-2 border-b bg-muted/50 px-3 py-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase",
        className,
      )}
    >
      <span className="pl-6">{t(title)}</span>
      <span className="hidden @min-[40rem]/work-list:inline">
        {t("Author")}
      </span>
      <span>{t("Status")}</span>
      {hasPipeline && (
        <span className="hidden @min-[50rem]/work-list:inline">
          {t("Pipeline")}
        </span>
      )}
      <span>{t("Updated")}</span>
    </div>
  );
}

/** Only visual cells: no data fetch, navigation, nested action or tab stop.
 * Repo and My Works keep their independent backing list and keyboard model. */
export function WorkListRowCells({
  title,
  number,
  typeLabel,
  icon,
  labels,
  authorLogin,
  titleExtra,
  discussion,
  review,
  details,
  context,
  pipeline,
  hasPipeline,
  status,
  updatedAt,
  targetBranch,
  action,
}: {
  title: string;
  number: string;
  typeLabel: string;
  icon: ReactNode;
  labels: Pick<MyWorkItem, "labels" | "labelColors">;
  authorLogin?: string | null;
  titleExtra?: ReactNode;
  discussion?: ReactNode;
  review?: ReactNode;
  details?: ReactNode;
  context?: ReactNode;
  pipeline?: ReactNode;
  hasPipeline: boolean;
  status: ReactNode;
  updatedAt?: string | null;
  targetBranch?: string | null;
  action?: ReactNode;
}) {
  return (
    <>
      <span className="flex min-w-0 items-start gap-2.5">
        <span
          role="img"
          aria-label={typeLabel}
          title={typeLabel}
          className="mt-0.5 shrink-0 text-muted-foreground"
        >
          {icon}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span
            className="truncate text-sm font-bold"
            onMouseEnter={clipTitleFromText}
          >
            {title}
          </span>
          {titleExtra}
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {number}
            </span>
            {discussion}
            {review}
            <WorkItemLabels item={labels} overflowRow />
          </span>
          {pipeline != null && (
            <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 @min-[50rem]/work-list:hidden">
              {pipeline}
            </span>
          )}
          {details}
          {context != null && <span className="sr-only">{context}</span>}
        </span>
      </span>
      <span className="sr-only min-w-0 @min-[40rem]/work-list:not-sr-only @min-[40rem]/work-list:inline-flex">
        <WorkItemAuthor login={authorLogin} />
      </span>
      <span>{status}</span>
      {hasPipeline && (
        <span className="hidden min-w-0 @min-[50rem]/work-list:inline">
          {pipeline}
        </span>
      )}
      <WorkUpdated updatedAt={updatedAt} targetBranch={targetBranch} />
      <span className="text-muted-foreground">{action}</span>
    </>
  );
}

/** Existing aggregated GitHub/Bitbucket check signal, not a guessed GitLab
 * pipeline. Unknown and explicitly no checks remain distinct. */
export function WorkListCheckStatus({ state }: { state?: CiStatus }) {
  const t = useT();
  const known = {
    passing: ["Passed", CheckCircleIcon, "text-success"],
    failing: ["Failed", XCircleIcon, "text-destructive"],
    pending: ["Pending", ClockIcon, "text-warning"],
    neutral: ["Canceled", ProhibitIcon, "text-muted-foreground"],
  } as const;
  const presentation = state && state !== "none" ? known[state] : undefined;
  const [name, Icon, tone] = presentation ?? [];
  // Do not claim a passing pipeline when the provider supplied no rollup.
  const label = name
    ? t(name)
    : state === "none"
      ? t("No checks")
      : t("Not available");
  return (
    <span
      title={`Checks: ${label}`}
      className="inline-flex min-w-0 max-w-full items-center gap-1.5 align-middle text-xs text-muted-foreground"
    >
      <span className="sr-only">Checks: </span>
      {Icon ? (
        <>
          <Icon aria-hidden className={cn("size-3.5 shrink-0", tone)} />
          <span className="truncate">{label}</span>
        </>
      ) : (
        <>
          <span aria-hidden>—</span>
          <span className="sr-only">{label}</span>
        </>
      )}
    </span>
  );
}
