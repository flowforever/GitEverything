import {
  FilesIcon,
  FileTextIcon,
  ListBulletsIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react";
import type { Ref } from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useT } from "@/lib/i18n/runtime";

/** Shows the current layout; the label describes the action. */
export function FileListLayoutToggle({
  tree,
  onToggle,
  ref,
}: {
  tree: boolean;
  onToggle: () => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  const t = useT();
  const label = t(tree ? "Switch to flat list" : "Switch to folder tree");
  const Icon = tree ? TreeStructureIcon : ListBulletsIcon;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            ref={ref}
            type="button"
            size="icon-xs"
            variant="ghost"
            className="shrink-0"
            aria-label={label}
            onClick={onToggle}
          >
            <Icon aria-hidden />
          </Button>
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** File scope uses distinct silhouettes without a selected button surface. */
export function FileListScopeIcon({ allFiles }: { allFiles: boolean }) {
  const Icon = allFiles ? FilesIcon : FileTextIcon;
  return (
    <Icon aria-hidden data-file-scope-icon={allFiles ? "all" : "changes"} />
  );
}
