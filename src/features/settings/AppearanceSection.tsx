import { MinusIcon, PlusIcon } from "@phosphor-icons/react";
import { Fragment, useId, useSyncExternalStore } from "react";
import { DisabledReasonButton } from "@/components/disabled-reason-button";
import { ButtonGroup, ButtonGroupText } from "@/components/ui/button-group";
import { Kbd } from "@/components/ui/kbd";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
  hostThemeResources,
} from "@/lib/extensions/appearance-theme-resources";
import { externalThemeHost } from "@/lib/extensions/external-theme-host";
import { formatBinding } from "@/lib/hotkeys/binding";
import { useEffectiveBindings } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import { useApplyTheme, useSettings } from "@/lib/settings/queries";
import { DARK_THEMES, type ThemeSetting } from "@/lib/theme";
import { cn } from "@/lib/utils";
import {
  formatZoom,
  ZOOM_DEFAULT,
  ZOOM_HARD_MAX,
  ZOOM_MIN,
} from "@/lib/zoom/steps";
import { useZoom } from "@/lib/zoom/use-zoom";
import { resetZoom, stepZoom } from "@/lib/zoom/zoom";
import { AppBackgroundSection } from "./AppBackgroundSection";
import { LanguagePreferenceRow } from "./LanguagePreferenceRow";
import { SettingsGroup, SettingsRow } from "./SettingsLayout";
import {
  WorkTabLayoutPicker,
  type WorkTabLayoutPickerProps,
} from "./WorkTabLayoutPicker";

// The buttons sit in plain wrapper spans, so ButtonGroup's data-slot border
// collapse never engages: each child after the first overlaps its neighbour's
// border instead, and the focused one rises so its ring stays on top.
const GROUP_FOLLOWER = "relative -ml-px focus-within:z-10";

/**
 * Settings → Appearance. The theme picker is an apply-on-change preference owned
 * by this control (not the bulk Save bar), mirroring `diffViewMode`: it persists
 * and applies the class immediately, so picking a theme previews it live.
 */
export function AppearanceSection({
  layoutPicker,
}: {
  layoutPicker?: WorkTabLayoutPickerProps;
} = {}) {
  const t = useT();
  const settings = useSettings();
  const applyTheme = useApplyTheme();
  const labelId = useId();
  const theme = settings.data?.theme ?? "system";
  const mode =
    theme === "system"
      ? "system"
      : DARK_THEMES.some((id) => id === theme)
        ? "dark"
        : "light";
  const schemes = [
    { mode: "system", label: "System", theme: "system" },
    {
      mode: "light",
      label: "Light",
      theme: settings.data?.lightTheme ?? DEFAULT_LIGHT_THEME,
    },
    {
      mode: "dark",
      label: "Dark",
      theme: settings.data?.darkTheme ?? DEFAULT_DARK_THEME,
    },
  ] as const;

  function selectTheme(next: ThemeSetting) {
    if (settings.data) applyTheme(settings.data, next);
  }

  return (
    <section className="space-y-4">
      <div className="flex justify-end">
        <span className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground">
          {t("Applies immediately")}
        </span>
      </div>
      <SettingsGroup searchId="color-scheme" title={t("Color scheme")}>
        <div
          className="grid grid-cols-3 gap-2 p-3"
          role="group"
          aria-label={t("Color scheme")}
        >
          {schemes.map((scheme) => (
            <button
              key={scheme.mode}
              type="button"
              disabled={!settings.data}
              aria-pressed={mode === scheme.mode}
              className={cn(
                "gd-color-scheme rounded-lg border p-2 text-xs font-medium",
                mode === scheme.mode
                  ? "border-primary/60 bg-accent text-primary"
                  : "bg-background hover:bg-muted/50",
              )}
              onClick={() => selectTheme(scheme.theme)}
            >
              <span
                className="gd-color-preview"
                data-color-scheme={scheme.mode}
                aria-hidden
              >
                <span />
                <span>
                  <i />
                  <i />
                </span>
              </span>
              {t(scheme.label)}
            </button>
          ))}
        </div>
      </SettingsGroup>
      <SettingsGroup title={t("Theme")}>
        <SettingsRow
          searchId="theme"
          control={
            <div className="w-68 max-w-full">
              <Select
                items={hostThemeResources.order.map((value) => ({
                  value,
                  label: t(hostThemeResources.labels[value]),
                }))}
                value={theme}
                onValueChange={(value) => selectTheme(value as ThemeSetting)}
              >
                <SelectTrigger
                  aria-labelledby={labelId}
                  className="w-full rounded-lg"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="system">
                    {t(hostThemeResources.labels.system)}
                  </SelectItem>
                  {hostThemeResources.groups.map(({ label, themes }) => (
                    <SelectGroup key={label} className="border-t">
                      <SelectLabel>{t(label)}</SelectLabel>
                      {themes.map((id) => (
                        <SelectItem key={id} value={id}>
                          <span
                            aria-hidden
                            className="size-3.5 shrink-0 rounded-sm border border-foreground/25"
                            style={{
                              background: hostThemeResources.swatches[id],
                            }}
                          />
                          {t(hostThemeResources.labels[id])}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </div>
          }
        >
          <span id={labelId} className="text-sm font-medium text-foreground">
            {t("Theme")}
          </span>
          <p className="text-xs text-muted-foreground">
            {t("Follow system uses your last selected light and dark themes.")}
          </p>
          {theme === "system" && (
            <p className="text-xs text-muted-foreground">
              {t("Light: {light} · Dark: {dark}")
                .replace(
                  "{light}",
                  t(
                    hostThemeResources.labels[
                      settings.data?.lightTheme ?? DEFAULT_LIGHT_THEME
                    ],
                  ),
                )
                .replace(
                  "{dark}",
                  t(
                    hostThemeResources.labels[
                      settings.data?.darkTheme ?? DEFAULT_DARK_THEME
                    ],
                  ),
                )}
            </p>
          )}
        </SettingsRow>
      </SettingsGroup>
      <ExternalThemeChoices />
      {layoutPicker && <WorkTabLayoutPicker {...layoutPicker} />}
      <SettingsGroup title={t("Interface")}>
        <LanguagePreferenceRow />
        <InterfaceZoomRow />
      </SettingsGroup>
      <AppBackgroundSection />
    </section>
  );
}

/**
 * Apply-on-change like the theme: it drives the zoom controller with the
 * "settings" source, which shows no zoom toast, and renders the APPLIED level
 * (a saved level the display can't fit reads as its clamped value). Reset
 * stays live while either level is off 100%, as Ctrl+0 does.
 */
function InterfaceZoomRow() {
  const t = useT();
  const { level, max, saved } = useZoom();
  const labelId = useId();
  const atMin = level <= ZOOM_MIN;
  const atMax = level >= max;
  const atDefault = level === ZOOM_DEFAULT && saved === ZOOM_DEFAULT;
  const maxReason =
    max < ZOOM_HARD_MAX
      ? "Maximum zoom for this display"
      : `Maximum zoom (${formatZoom(ZOOM_HARD_MAX)})`;

  return (
    <SettingsRow
      searchId="zoom"
      control={
        <div className="flex items-center gap-2">
          <ButtonGroup aria-labelledby={labelId}>
            <DisabledReasonButton
              variant="outline"
              size="icon"
              aria-label={t("Zoom out")}
              wrapperClassName="relative focus-within:z-10"
              disabled={atMin}
              reason={`Minimum zoom (${formatZoom(ZOOM_MIN)})`}
              onClick={() => stepZoom(-1, "settings")}
            >
              <MinusIcon />
            </DisabledReasonButton>
            <ButtonGroupText
              role="status"
              className={`${GROUP_FOLLOWER} min-w-16 justify-center tabular-nums`}
            >
              <span className="sr-only">Zoom </span>
              {formatZoom(level)}
            </ButtonGroupText>
            <DisabledReasonButton
              variant="outline"
              size="icon"
              aria-label={t("Zoom in")}
              wrapperClassName={GROUP_FOLLOWER}
              disabled={atMax}
              reason={maxReason}
              onClick={() => stepZoom(1, "settings")}
            >
              <PlusIcon />
            </DisabledReasonButton>
          </ButtonGroup>
          <DisabledReasonButton
            variant="outline"
            aria-label={t("Reset zoom")}
            disabled={atDefault}
            reason={`Already at ${formatZoom(ZOOM_DEFAULT)}`}
            onClick={() => resetZoom("settings")}
          >
            {t("Reset")}
          </DisabledReasonButton>
        </div>
      }
    >
      <span id={labelId} className="text-sm font-medium text-foreground">
        {t("Interface zoom")}
      </span>
      <ZoomHint />
    </SettingsRow>
  );
}

/** One Kbd per whole chord, so a line can break only between chords; an
 *  unbound action's chord drops out of the sentence. */
function ZoomHint() {
  const t = useT();
  const bindings = useEffectiveBindings();
  const steps = (["app-zoom-in", "app-zoom-out"] as const).flatMap((id) => {
    const binding = bindings.get(id);
    return binding ? [{ id, binding }] : [];
  });
  const reset = bindings.get("app-zoom-reset");
  return (
    <p className="text-xs text-muted-foreground">
      {t("Scales the whole app, diffs included.")}
      {steps.length > 0 && (
        <>
          {" "}
          {steps.map(({ id, binding }, i) => (
            <Fragment key={id}>
              {i > 0 ? " / " : null}
              <Kbd>{formatBinding(binding)}</Kbd>
            </Fragment>
          ))}
          .
        </>
      )}
      {reset && (
        <>
          {" "}
          <Kbd>{formatBinding(reset)}</Kbd> resets.
        </>
      )}
    </p>
  );
}

// External accents are a distinct, exact-version resource selection. The
// regular built-in setting is retained as fallback and never stores tokens.
function ExternalThemeChoices() {
  const t = useT();
  const { available, selected, loading } = useSyncExternalStore(
    externalThemeHost.subscribe,
    externalThemeHost.getSnapshot,
  );
  if (!available.length && !selected && !loading) return null;
  return (
    <SettingsGroup searchId="extension-themes" title={t("Extension themes")}>
      <div className="space-y-2 p-3">
        <p className="text-xs text-muted-foreground">
          {t(
            "Enabled extension color resources. Your built-in theme remains the fallback.",
          )}
        </p>
        {loading && (
          <p role="status" className="text-xs text-muted-foreground">
            {t("Checking extension registry…")}
          </p>
        )}
        {available.map((entry) => {
          const active =
            selected !== null &&
            JSON.stringify(selected.reference) ===
              JSON.stringify(entry.reference);
          return (
            <button
              key={JSON.stringify(entry.reference)}
              type="button"
              className={cn(
                "flex w-full items-center gap-2 rounded-md border p-2 text-left text-xs",
                active
                  ? "border-primary/60 bg-accent"
                  : "bg-background hover:bg-muted/50",
              )}
              aria-pressed={active}
              disabled={loading}
              onClick={() => void externalThemeHost.select(entry.reference)}
            >
              <span
                aria-hidden
                className="size-4 shrink-0 rounded border border-foreground/25"
                style={{ backgroundColor: entry.resource.tokens.primary }}
              />
              <span className="min-w-0 flex-1 break-words">
                {entry.resource.title}
                <span className="block text-muted-foreground">
                  {entry.name} · {entry.reference.version} ·{" "}
                  {t(entry.resource.mode === "light" ? "Light" : "Dark")}
                </span>
              </span>
            </button>
          );
        })}
        {selected && (
          <button
            type="button"
            className="rounded-md border px-2 py-1 text-xs"
            onClick={externalThemeHost.clear}
          >
            {t("Use built-in theme")}
          </button>
        )}
      </div>
    </SettingsGroup>
  );
}
