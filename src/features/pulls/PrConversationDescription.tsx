import { CaretDownIcon, FileTextIcon } from "@phosphor-icons/react";
import { type ReactNode, useId, useState } from "react";
import { CopyIconButton } from "@/components/CopyIconButton";
import { Button } from "@/components/ui/button";
import { recordDiagnostic } from "@/lib/diagnostics";
import { useT } from "@/lib/i18n/runtime";

export function PrConversationDescription({
  body,
  actions,
  children,
}: {
  body: string | (() => string);
  actions: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  const id = useId();
  const [expanded, setExpanded] = useState(true);
  function toggle() {
    recordDiagnostic(
      expanded
        ? "conversation_description_collapse_started"
        : "conversation_description_expand_started",
    );
    setExpanded(!expanded);
    recordDiagnostic("conversation_description_toggled");
  }
  return (
    <section className="conversation-description" aria-label={t("Description")}>
      <div className="conversation-description-header flex min-w-0 items-center justify-between gap-2">
        <h3 className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold">
          <FileTextIcon
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden
          />
          {t("Description")}
        </h3>
        <CopyIconButton
          text={body}
          label={t("Copy description Markdown")}
          toast={t("Markdown copied")}
          onCopyStart={() =>
            recordDiagnostic("conversation_description_copy_started")
          }
          onCopyResult={(ok) =>
            recordDiagnostic(
              ok
                ? "conversation_description_copy_succeeded"
                : "conversation_description_copy_failed",
            )
          }
        />
        {actions}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t(
            expanded ? "Collapse description" : "Expand description",
          )}
          aria-expanded={expanded}
          aria-controls={id}
          onClick={toggle}
          className="text-muted-foreground"
        >
          <CaretDownIcon
            className={expanded ? "size-4" : "size-4 -rotate-90"}
            aria-hidden
          />
        </Button>
      </div>
      <div id={id} hidden={!expanded} className="conversation-description-body">
        {expanded && children}
      </div>
    </section>
  );
}
