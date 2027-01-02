import { ArrowRightIcon, GitBranchIcon, UserIcon } from "@phosphor-icons/react";
import { useId, useRef } from "react";
import { usePanelActive } from "@/components/panel-portal";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { copyText } from "@/lib/clipboard";
import { recordDiagnostic } from "@/lib/diagnostics";
import { shortcutAria, shortcutTitle } from "@/lib/hotkeys/hint";
import { useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import type { ActionId } from "@/lib/hotkeys/registry";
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
  binding,
}: {
  branch: string;
  kind: "source" | "target";
  className?: string;
  binding?: string | null;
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
      title={`${shortcutTitle(t("Copy branch name"), binding)}
${branch}`}
      aria-keyshortcuts={shortcutAria(binding)}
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
  bindings,
}: {
  author?: string;
  source: string;
  target: string;
  bindings?: ReadonlyMap<ActionId, string | null>;
}) {
  const t = useT();
  const [measure, width] = useContainerWidth<HTMLDivElement>();
  const compact = width !== null && width > 0 && width < COMPACT_METADATA_WIDTH;
  const label = t("Author and branches");
  const active = usePanelActive();
  const trigger = useRef<HTMLButtonElement>(null);
  useHotkeyAction(
    "pr-copy-source-branch",
    () => {
      void copyText(source, t("Copied"));
    },
    active && !!source,
  );
  useHotkeyAction(
    "pr-copy-target-branch",
    () => {
      void copyText(target, t("Copied"));
    },
    active && !!target,
  );
  useHotkeyAction(
    "pr-author-branches",
    () => trigger.current?.click(),
    active && compact,
  );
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
                ref={trigger}
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={label}
                title={shortcutTitle(
                  label,
                  bindings?.get("pr-author-branches"),
                )}
                aria-keyshortcuts={shortcutAria(
                  bindings?.get("pr-author-branches"),
                )}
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
                  binding={bindings?.get("pr-copy-source-branch")}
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
                  binding={bindings?.get("pr-copy-target-branch")}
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
              binding={bindings?.get("pr-copy-source-branch")}
              className="review-workbench-nav-branch-source"
            />
            {source && target && (
              <ArrowRightIcon aria-label="into" className="size-3 shrink-0" />
            )}
            <ReviewNavBranchCopy
              branch={target}
              kind="target"
              binding={bindings?.get("pr-copy-target-branch")}
              className="review-workbench-nav-branch-target"
            />
          </span>
        </>
      )}
    </div>
  );
}
