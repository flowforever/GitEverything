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
  { value: "horizontal", label: "Horizontal tabs" },
  { value: "vertical", label: "Expanded vertical tabs" },
  { value: "compact", label: "Compact vertical tabs" },
] as const;

/** Direct selection of the same workspace mode the titlebar cycles. */
export function WorkTabLayoutPicker({
  mode,
  onSelect,
}: WorkTabLayoutPickerProps) {
  const t = useT();
  const name = useId();
  return (
    <SettingsGroup title={t("Workspace layout")}>
      <div className="@container/layout-picker">
        <fieldset className="grid grid-cols-1 gap-2 p-3 @min-[36rem]/layout-picker:grid-cols-3">
          <legend className="sr-only">{t("Workspace layout")}</legend>
          {OPTIONS.map(({ value, label }) => (
            <label
              key={value}
              className={cn(
                "gd-layout-option flex cursor-pointer flex-col gap-2 rounded-lg border p-2.5 text-sm font-medium",
                mode === value
                  ? "border-primary/40 bg-accent text-primary"
                  : "border-border bg-background hover:bg-muted/50",
              )}
            >
              <span
                className="gd-layout-preview"
                data-layout-preview={value}
                aria-hidden
              >
                <span />
                <span />
              </span>
              <span className="flex items-start gap-2">
                <input
                  className="mt-0.5 shrink-0 accent-primary"
                  type="radio"
                  name={name}
                  value={value}
                  checked={mode === value}
                  onChange={() => onSelect(value)}
                />
                {t(label)}
              </span>
            </label>
          ))}
        </fieldset>
      </div>
    </SettingsGroup>
  );
}
