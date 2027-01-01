import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { copyText } from "@/lib/clipboard";
import { useT } from "@/lib/i18n/runtime";
import {
  useChangeDiffNavigation,
  useDiffNavigation,
} from "@/lib/settings/diff-navigation";
import {
  DIFF_NAVIGATION_PRESETS,
  DIFF_NAVIGATION_RANGES,
  type DiffNavigationSettings,
} from "@/lib/settings/diff-navigation-profile";
import { cn } from "@/lib/utils";

type NumberKey = keyof typeof DIFF_NAVIGATION_RANGES;
type BoolKey = {
  [K in keyof DiffNavigationSettings]: DiffNavigationSettings[K] extends boolean
    ? K
    : never;
}[keyof DiffNavigationSettings];

function NumberPreference({
  field,
  label,
  value,
  write,
  unit,
}: {
  field: NumberKey;
  label: string;
  value: number;
  write: (next: number) => void;
  unit?: string;
}) {
  const id = useId();
  const [min, max, step] = DIFF_NAVIGATION_RANGES[field];
  const [draft, setDraft] = useState<number | null>(null);
  const visible = draft ?? value;
  function commit() {
    if (draft !== null && Number.isFinite(draft) && draft !== value)
      write(draft);
    setDraft(null);
  }
  return (
    <div className="space-y-1 px-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="range"
          className="min-w-0 flex-1 accent-primary"
          min={min}
          max={max}
          step={step}
          value={visible}
          onChange={(e) => setDraft(e.currentTarget.valueAsNumber)}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
        />
        <div className="flex items-center gap-1 rounded-md border bg-background px-1.5">
          <input
            type="number"
            aria-label={label}
            className="w-11 bg-transparent py-0.5 text-right text-xs tabular-nums"
            min={min}
            max={max}
            value={Number.isFinite(visible) ? visible : ""}
            onChange={(e) => setDraft(e.currentTarget.valueAsNumber)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
          />
          {unit && (
            <span className="text-[10px] text-muted-foreground">{unit}</span>
          )}
        </div>
      </div>
    </div>
  );
}

export function DiffNavigationOptions() {
  const t = useT();
  const prefs = useDiffNavigation();
  const write = useChangeDiffNavigation();
  const [advanced, setAdvanced] = useState(false);
  const fieldId = useId();
  const modeLabels = {
    sensitive: t("Sensitive"),
    balanced: t("Balanced"),
    steady: t("Steady"),
    custom: t("Custom"),
  };
  const boolean = (field: BoolKey, label: string) => (
    <div className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted">
      <Label htmlFor={`${fieldId}-${field}`} className="flex-1 text-xs">
        {label}
      </Label>
      <Switch
        id={`${fieldId}-${field}`}
        size="sm"
        checked={prefs[field]}
        aria-label={label}
        onCheckedChange={(next) => write({ patch: { [field]: next === true } })}
      />
    </div>
  );
  const number = (field: NumberKey, label: string, unit?: string) => (
    <NumberPreference
      key={field}
      field={field}
      label={label}
      unit={unit}
      value={prefs[field]}
      write={(next) => write({ patch: { [field]: next } })}
    />
  );
  return (
    <>
      <Separator aria-hidden />
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-1 px-1">
          <span className="font-medium text-xs">{t("File navigation")}</span>
          <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] text-primary">
            {modeLabels[prefs.preset]}
            {prefs.preset === "balanced" ? ` · ${t("Default")}` : ""}
          </span>
        </div>
        <div
          role="group"
          aria-label={t("File navigation mode")}
          className="grid grid-cols-3 gap-1 rounded-md border bg-muted p-0.5"
        >
          {DIFF_NAVIGATION_PRESETS.map((preset) => (
            <Button
              type="button"
              key={preset}
              size="xs"
              variant="ghost"
              aria-pressed={prefs.preset === preset}
              className={cn(
                "h-7 min-w-0 rounded-md text-[11px]",
                prefs.preset === preset &&
                  "bg-background text-primary shadow-sm",
              )}
              onClick={() => write({ preset })}
            >
              {modeLabels[preset]}
            </Button>
          ))}
        </div>
        <p className="flex items-center justify-between px-1 text-[10px] text-muted-foreground">
          <span>
            {prefs.distance} px · {prefs.minMs} ms
          </span>
          <span>{t("Across files")}</span>
        </p>
        {boolean("showCue", t("Show edge progress"))}
        {boolean("slide", t("Slide between files"))}
        <Separator aria-hidden />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full justify-between px-1 text-xs"
          aria-expanded={advanced}
          onClick={() => setAdvanced((v) => !v)}
        >
          {t("Advanced settings")}
          <span aria-hidden>{advanced ? "⌃" : "⌄"}</span>
        </Button>
        {advanced && (
          <div className="max-h-[min(40vh,320px)] space-y-1.5 overflow-y-auto overscroll-contain">
            <div
              role="group"
              aria-label={t("Edge gesture")}
              className="space-y-1.5"
            >
              <span className="font-medium text-[10px] text-muted-foreground">
                {t("Edge gesture")}
              </span>
              {number("distance", t("Push distance"), "px")}
              {number("release", t("Release gap"), "ms")}
              {number("minMs", t("Minimum duration"), "ms")}
              {number("ticks", t("Minimum events"))}
              {boolean("fresh", t("Require a fresh push"))}
              {boolean("cancelReverse", t("Reverse to cancel"))}
              {boolean("commitRelease", t("Commit on release"))}
            </div>
            <Separator aria-hidden />
            <div
              role="group"
              aria-label={t("Short files")}
              className="space-y-1.5"
            >
              <span className="font-medium text-[10px] text-muted-foreground">
                {t("Short files")}
              </span>
              {number("shortFill", t("Minimum content height"), "%")}
              {boolean("shortGuard", t("Prevent inertia skipping"))}
              {number("shortRest", t("New gesture gap"), "ms")}
            </div>
            <Separator aria-hidden />
            {number("slideMs", t("Slide duration"), "ms")}
            {number("noise", t("Ignore small delta"), "px")}
            {number("linePx", t("Wheel line distance"), "px")}
            {boolean("decelerate", t("Filter deceleration"))}
            {boolean("legacyNotch", t("Legacy wheel notches"))}
          </div>
        )}
        <div className="flex items-center justify-between gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="text-[11px] text-primary"
            onClick={() => write({ preset: "balanced" })}
          >
            {t("Reset to default")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() =>
              void copyText(
                JSON.stringify(prefs, null, 2),
                t("Parameters copied"),
              )
            }
          >
            {t("Copy parameters")}
          </Button>
        </div>
      </div>
    </>
  );
}
