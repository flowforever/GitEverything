import { FileTextIcon, GitDiffIcon } from "@phosphor-icons/react";
import { DisabledReasonButton } from "@/components/disabled-reason-button";
import { recordDiagnostic } from "@/lib/diagnostics";
import "./diff-toolbar.css";

/** Same compact file-view controls for remote Review and local Changes. */
export function DiffFileViewToggle({
  full,
  onChange,
  disabled,
  reason,
  fullDisabled = disabled,
  fullReason = reason,
}: {
  full: boolean;
  onChange: (full: boolean) => void;
  disabled: boolean;
  reason?: string;
  fullDisabled?: boolean;
  fullReason?: string;
}) {
  return (
    <div role="group" aria-label="File view" className="diff-toolbar-group">
      {([false, true] as const).map((next) => {
        const label = next ? "Full file" : "Diff";
        const Icon = next ? FileTextIcon : GitDiffIcon;
        return (
          <DisabledReasonButton
            key={label}
            size="icon-xs"
            variant="ghost"
            className="diff-toolbar-icon diff-toolbar-segment"
            title={label}
            aria-label={label}
            aria-pressed={full === next}
            disabled={next ? fullDisabled : disabled}
            reason={next ? fullReason : reason}
            onClick={() => {
              if (next === full) return;
              recordDiagnostic(
                next
                  ? "diff_toolbar_full_started"
                  : "diff_toolbar_diff_started",
              );
              onChange(next);
              recordDiagnostic("diff_toolbar_selection_requested");
            }}
          >
            <Icon aria-hidden className="size-3.5" />
          </DisabledReasonButton>
        );
      })}
    </div>
  );
}
