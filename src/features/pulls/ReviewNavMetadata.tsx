import { ArrowRightIcon, GitBranchIcon, UserIcon } from "@phosphor-icons/react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { copyText } from "@/lib/clipboard";
import { recordDiagnostic } from "@/lib/diagnostics";
import { useT } from "@/lib/i18n/runtime";
import { useContainerWidth } from "@/lib/use-container-width";
import { cn } from "@/lib/utils";

/** The flex slot measures the space left by tabs and actions, not the window
 * width (a docked chat or minimized searches also consume toolbar space). */
const COMPACT_METADATA_WIDTH = 230;

/** Only titlebar metadata uses a branch label as the copy action. The
 * Conversation overview keeps its separate copy affordances. */
function ReviewNavBranchCopy({
  branch,
  kind,
  className,
}: {
  branch: string;
  kind: "source" | "target";
  className?: string;
}) {
  const t = useT();
  const description = useId();
  if (!branch) return null;
  const label =
    kind === "source"
      ? t("Copy source branch name")
      : t("Copy target branch name");
  return (
    <button
      type="button"
      className={cn(
        "review-workbench-branch review-workbench-nav-branch-copy",
        className,
      )}
      aria-label={label}
      aria-describedby={description}
      title={`${t("Copy branch name")}
${branch}`}
      onClick={(event) => {
        event.stopPropagation();
        recordDiagnostic("review_nav_branch_copy_started");
        void copyText(branch, t("Copied")).then((ok) =>
          recordDiagnostic(
            ok
              ? "review_nav_branch_copy_succeeded"
              : "review_nav_branch_copy_failed",
          ),
        );
      }}
    >
      <span id={description} className="min-w-0 truncate">
        {branch}
      </span>
    </button>
  );
}

export function ReviewNavMetadata({
  author,
  source,
  target,
}: {
  author?: string;
  source: string;
  target: string;
}) {
  const t = useT();
  const [measure, width] = useContainerWidth<HTMLDivElement>();
  const compact = width !== null && width > 0 && width < COMPACT_METADATA_WIDTH;
  const label = t("Author and branches");
  return (
    <div
      ref={measure}
      className="review-workbench-nav-meta"
      data-compact={compact || undefined}
    >
      {compact ? (
        <Popover>
          <PopoverTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={label}
                title={label}
              />
            }
          >
            <GitBranchIcon aria-hidden />
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="w-[min(26rem,var(--available-width))] min-w-0"
          >
            <PopoverTitle>{label}</PopoverTitle>
            {author && (
              <span className="review-workbench-nav-author-full" title={author}>
                <UserIcon aria-hidden className="inline size-3.5 shrink-0" />{" "}
                {author}
              </span>
            )}
            {source && (
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-muted-foreground">
                  {t("Source branch")}
                </span>
                <ReviewNavBranchCopy
                  branch={source}
                  kind="source"
                  className="review-workbench-nav-branch-full"
                />
              </div>
            )}
            {target && (
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-muted-foreground">
                  {t("Target branch")}
                </span>
                <ReviewNavBranchCopy
                  branch={target}
                  kind="target"
                  className="review-workbench-nav-branch-full review-workbench-nav-branch-target"
                />
              </div>
            )}
          </PopoverContent>
        </Popover>
      ) : (
        <>
          {author && (
            <span className="review-workbench-nav-author" title={author}>
              <UserIcon aria-hidden className="size-3.5 shrink-0" />
              <span className="truncate">{author}</span>
            </span>
          )}
          <span className="review-workbench-nav-branches font-mono">
            <ReviewNavBranchCopy
              branch={source}
              kind="source"
              className="review-workbench-nav-branch-source"
            />
            {source && target && (
              <ArrowRightIcon aria-label="into" className="size-3 shrink-0" />
            )}
            <ReviewNavBranchCopy
              branch={target}
              kind="target"
              className="review-workbench-nav-branch-target"
            />
          </span>
        </>
      )}
    </div>
  );
}
