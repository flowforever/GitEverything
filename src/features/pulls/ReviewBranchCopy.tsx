import { CopySimpleIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/clipboard";
import { useT } from "@/lib/i18n/runtime";
import { cn } from "@/lib/utils";

export function ReviewBranchCopy({
  branch,
  kind,
  className,
}: {
  branch: string;
  kind: "source" | "target";
  className?: string;
}) {
  const t = useT();
  if (!branch) return null;
  const label =
    kind === "source"
      ? t("Copy source branch name")
      : t("Copy target branch name");
  return (
    <span
      className={cn(
        "review-workbench-branch inline-flex min-w-0 items-center gap-1",
        className,
      )}
    >
      <span className="min-w-0 truncate" title={branch}>
        {branch}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="size-5 shrink-0"
        aria-label={label}
        title={label}
        onClick={() => void copyText(branch, t("Branch name copied"))}
      >
        <CopySimpleIcon aria-hidden className="size-3" />
      </Button>
    </span>
  );
}
