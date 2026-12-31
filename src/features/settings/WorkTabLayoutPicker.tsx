import { useId } from "react";
import type { WorkTabMode } from "@/features/mywork/work-tab-layout";
import { useT } from "@/lib/i18n/runtime";
import { cn } from "@/lib/utils";
import { SettingsGroup } from "./SettingsLayout";

export type WorkTabLayoutPickerProps = {
  mode: WorkTabMode;
  onSelect: (mode: WorkTabMode) => void;
};

const OPTIONS = [
  {
    value: "horizontal",
    label: "Horizontal tabs",
    detail: "Tabs across the top",
  },
  {
    value: "vertical",
    label: "Expanded vertical tabs",
    detail: "Expanded vertical navigation",
  },
  {
    value: "compact",
    label: "Compact vertical tabs",
    detail: "Icon-only rail with repository and MR badges",
  },
] as const;

/** Direct selection of the same workspace mode the titlebar cycles. */
export function WorkTabLayoutPicker({
  mode,
  onSelect,
}: WorkTabLayoutPickerProps) {
  const t = useT();
  const name = useId();
  return (
    <SettingsGroup searchId="workspace-layout" title={t("Workspace layout")}>
      <div className="@container/layout-picker">
        <fieldset className="grid grid-cols-1 gap-2 p-3">
          <legend className="sr-only">{t("Workspace layout")}</legend>
          {OPTIONS.map(({ value, label, detail }) => (
            <label
              key={value}
              className={cn(
                "gd-layout-option flex cursor-pointer items-center gap-3 rounded-lg border p-2 text-sm font-medium",
                mode === value
                  ? "border-primary/40 bg-accent text-primary"
                  : "border-border bg-background hover:bg-muted/50",
              )}
            >
              <span
                className="gd-layout-preview gd-layout-row-preview"
                data-layout-preview={value}
                aria-hidden
              >
                <span />
                <span />
              </span>
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <input
                  aria-label={t(label)}
                  className="shrink-0 accent-primary"
                  type="radio"
                  name={name}
                  value={value}
                  checked={mode === value}
                  onChange={() => onSelect(value)}
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span>{t(label)}</span>
                  <span
                    aria-hidden
                    className="text-xs font-normal text-muted-foreground"
                  >
                    {t(detail)}
                  </span>
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      </div>
    </SettingsGroup>
  );
}
