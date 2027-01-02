import {
  ImageIcon,
  PlusIcon,
  TrashIcon,
  VideoCameraIcon,
} from "@phosphor-icons/react";
import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  type BackgroundMedia,
  deleteBackgroundMedia,
  importBackgroundMedia,
  listBackgroundMedia,
} from "@/features/appearance/background-media";
import {
  DYNAMIC_WALLPAPERS,
  type DynamicWallpaperId,
  paintDynamicWallpaper,
} from "@/features/appearance/dynamic-wallpapers";
import { staticWallpaperUrl } from "@/features/appearance/wallpaper-assets";
import {
  DEFAULT_WALLPAPER,
  getWallpaperPreferences,
  removeMediaReference,
  STATIC_WALLPAPERS,
  saveWallpaperPreferences,
  useWallpaperPreferences,
  type WallpaperMode,
  type WallpaperPreferences,
  type WallpaperSource,
} from "@/features/appearance/wallpaper-preferences";
import { useT } from "@/lib/i18n/runtime";
import { useIsDark } from "@/lib/use-is-dark";
import { cn } from "@/lib/utils";
import { SettingsGroup, SettingsRow } from "./SettingsLayout";

function DynamicThumbnail({ id }: { id: DynamicWallpaperId }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (c && ctx) paintDynamicWallpaper(ctx, c.width, c.height, id, 0);
  }, [id]);
  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      width={240}
      height={135}
      className="block aspect-video w-full rounded-md object-cover"
    />
  );
}
function equal(a: WallpaperSource, b: WallpaperSource) {
  return a.kind === b.kind && a.id === b.id;
}
type Category = "static" | "dynamic" | "local";
type Selection = "manual" | "day" | "night";

export function AppBackgroundSection() {
  const t = useT();
  const dark = useIsDark();
  const prefs = useWallpaperPreferences();
  const [target, setTarget] = useState<"day" | "night">("day");
  const selection: Selection =
    prefs.mode === "appearance" || prefs.mode === "schedule"
      ? target
      : "manual";
  const chosen = prefs[selection];
  const [category, setCategory] = useState<Category>(chosen.kind);
  const [media, setMedia] = useState<BackgroundMedia[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [deleteId, setDeleteId] = useState<string>();
  const operation = useRef(false);
  const mounted = useRef(true);
  const native = isTauri();

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!native || category !== "local") return;
    let live = true;
    void listBackgroundMedia()
      .then((list) => {
        if (live) setMedia(list);
      })
      .catch(() => {
        if (live) setError(t("Local background library unavailable."));
      });
    return () => {
      live = false;
    };
  }, [category, native, t]);

  const patch = (delta: Partial<WallpaperPreferences>) => {
    if (!saveWallpaperPreferences({ ...getWallpaperPreferences(), ...delta })) {
      setError(t("Could not save background preferences."));
      return false;
    }
    setError("");
    return true;
  };
  const select = (source: WallpaperSource) => {
    patch({
      [selection]: source,
      ...(prefs.mode === "off" ? { mode: "manual" as const } : {}),
    });
  };
  const setMode = (mode: WallpaperMode) => {
    if (patch({ mode }))
      setCategory(
        mode === "appearance" || mode === "schedule"
          ? prefs[target].kind
          : prefs.manual.kind,
      );
  };
  const onImport = async () => {
    if (operation.current) return;
    operation.current = true;
    setLoading(true);
    setError("");
    try {
      const item = await importBackgroundMedia();
      if (!item || !mounted.current) return;
      const list = await listBackgroundMedia();
      if (!mounted.current) return;
      setMedia(list);
      setCategory("local");
      // User may switch selection during a native picker. On return use the
      // last committed preferences, never an obsolete whole-settings snapshot.
      select({ kind: "local", id: item.id });
    } catch {
      if (mounted.current)
        setError(
          t(
            "Could not import this background. Choose a supported image or video.",
          ),
        );
    } finally {
      operation.current = false;
      if (mounted.current) setLoading(false);
    }
  };
  const onDelete = async (id: string) => {
    if (operation.current || deleteId !== id) return;
    operation.current = true;
    setLoading(true);
    try {
      if (!(await deleteBackgroundMedia(id))) throw Error("Delete failed");
      if (!mounted.current) return;
      if (
        !saveWallpaperPreferences(
          removeMediaReference(getWallpaperPreferences(), id),
        )
      )
        setError(t("Could not save background preferences."));
      setMedia((list) => list.filter((x) => x.id !== id));
      setDeleteId(undefined);
    } catch {
      if (mounted.current) setError(t("Could not remove this background."));
    } finally {
      operation.current = false;
      if (mounted.current) setLoading(false);
    }
  };
  const tone = dark ? prefs.dark : prefs.light;
  const changeTone = (key: "visibility" | "tint", value: number) =>
    patch({ [dark ? "dark" : "light"]: { ...tone, [key]: value } });
  const screenName = dark ? t("Dark") : t("Light");
  const modes: readonly [WallpaperMode, string][] = [
    ["off", "Off"],
    ["manual", "Choose wallpaper"],
    ["appearance", "Follow appearance"],
    ["schedule", "Time of day"],
  ];
  const categories: readonly [Category, string][] = [
    ["static", "Default images"],
    ["dynamic", "Dynamic wallpapers"],
    ["local", "Local media"],
  ];
  const itemLabel = (source: WallpaperSource) =>
    source.kind === "static"
      ? (STATIC_WALLPAPERS.find(([id]) => id === source.id)?.[1] ?? "Wallpaper")
      : source.kind === "dynamic"
        ? (DYNAMIC_WALLPAPERS.find((x) => x.id === source.id)?.title ??
          "Wallpaper")
        : t("Local media");
  return (
    <SettingsGroup title={t("App background")} searchId="app-background">
      <div className="space-y-3 px-4 py-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {t("Personalize the workspace without changing your theme.")}
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={loading}
            onClick={() => {
              if (patch(structuredClone(DEFAULT_WALLPAPER)))
                setCategory("static");
            }}
          >
            {t("Reset")}
          </Button>
        </div>
        <div
          role="group"
          aria-label={t("Background mode")}
          className="flex flex-wrap gap-1 rounded-lg bg-muted/40 p-1"
        >
          {modes.map(([mode, label]) => (
            <Button
              key={mode}
              type="button"
              size="sm"
              variant={prefs.mode === mode ? "secondary" : "ghost"}
              aria-pressed={prefs.mode === mode}
              disabled={loading}
              onClick={() => setMode(mode)}
            >
              {t(label)}
            </Button>
          ))}
        </div>
        {(prefs.mode === "appearance" || prefs.mode === "schedule") && (
          <div className="flex flex-wrap items-center gap-2">
            {(["day", "night"] as const).map((v) => (
              <Button
                type="button"
                key={v}
                size="sm"
                variant={target === v ? "secondary" : "outline"}
                aria-pressed={target === v}
                disabled={loading}
                onClick={() => {
                  setTarget(v);
                  setCategory(prefs[v].kind);
                }}
              >
                {t(v === "day" ? "Day / Light" : "Night / Dark")} ·{" "}
                {itemLabel(prefs[v])}
              </Button>
            ))}
            {prefs.mode === "schedule" && (
              <div className="ml-auto flex items-center gap-2 text-xs">
                <label>
                  {t("Day starts")}{" "}
                  <select
                    value={prefs.dayHour}
                    disabled={loading}
                    onChange={(e) => patch({ dayHour: Number(e.target.value) })}
                    className="rounded-md border bg-background px-2 py-1"
                  >
                    {Array.from({ length: 24 }, (_, i) => (
                      <option key={i} value={i}>
                        {String(i).padStart(2, "0")}:00
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("Night starts")}{" "}
                  <select
                    value={prefs.nightHour}
                    disabled={loading}
                    onChange={(e) =>
                      patch({ nightHour: Number(e.target.value) })
                    }
                    className="rounded-md border bg-background px-2 py-1"
                  >
                    {Array.from({ length: 24 }, (_, i) => (
                      <option key={i} value={i}>
                        {String(i).padStart(2, "0")}:00
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1">
          {categories.map(([id, label]) => (
            <Button
              key={id}
              type="button"
              variant={category === id ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={category === id}
              disabled={loading}
              onClick={() => setCategory(id)}
            >
              {t(label)}
              {id !== "local" ? " · 20" : ""}
            </Button>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading || !native}
            className="ml-auto"
            onClick={() => void onImport()}
          >
            <PlusIcon />
            {t("Add local media")}
          </Button>
        </div>
        {category === "static" && (
          <div
            className="grid grid-cols-2 gap-x-2 gap-y-3 sm:grid-cols-3 lg:grid-cols-5"
            aria-label={t("Default images")}
          >
            {STATIC_WALLPAPERS.map(([id, title]) => {
              const pressed =
                equal(chosen, { kind: "static", id }) && prefs.mode !== "off";
              const url = staticWallpaperUrl(id);
              return (
                <button
                  key={id}
                  type="button"
                  disabled={!url || loading}
                  aria-pressed={pressed}
                  onClick={() => select({ kind: "static", id })}
                  className={cn(
                    "min-w-0 rounded-md text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                    pressed && "font-semibold text-primary",
                  )}
                >
                  <span
                    className={cn(
                      "block overflow-hidden rounded-md bg-muted",
                      pressed && "outline-2 outline-offset-2 outline-primary",
                    )}
                  >
                    {url ? (
                      <img
                        loading="lazy"
                        src={url}
                        alt=""
                        className="block aspect-video w-full rounded-md object-cover"
                      />
                    ) : (
                      <span className="block aspect-video" />
                    )}
                  </span>
                  <span className="block truncate pt-1">{t(title)}</span>
                </button>
              );
            })}
          </div>
        )}
        {category === "dynamic" && (
          <div
            className="grid grid-cols-2 gap-x-2 gap-y-3 sm:grid-cols-3 lg:grid-cols-5"
            aria-label={t("Dynamic wallpapers")}
          >
            {DYNAMIC_WALLPAPERS.map(({ id, title }) => {
              const pressed =
                equal(chosen, { kind: "dynamic", id }) && prefs.mode !== "off";
              return (
                <button
                  key={id}
                  type="button"
                  disabled={loading}
                  aria-pressed={pressed}
                  onClick={() => select({ kind: "dynamic", id })}
                  className={cn(
                    "min-w-0 rounded-md text-left text-xs focus-visible:outline-2 focus-visible:outline-ring",
                    pressed && "font-semibold text-primary",
                  )}
                >
                  <span
                    className={cn(
                      "block overflow-hidden rounded-md",
                      pressed && "outline-2 outline-offset-2 outline-primary",
                    )}
                  >
                    <DynamicThumbnail id={id} />
                  </span>
                  <span className="block truncate pt-1">{t(title)}</span>
                </button>
              );
            })}
          </div>
        )}
        {category === "local" && (
          <div className="space-y-1">
            {media.length === 0 && (
              <p className="py-3 text-xs text-muted-foreground">
                {t(
                  native
                    ? "No local backgrounds yet."
                    : "Local backgrounds require the desktop app.",
                )}
              </p>
            )}
            {media.map((item, index) => (
              <div key={item.id} className="flex items-center gap-2">
                <Button
                  type="button"
                  variant={
                    equal(chosen, { kind: "local", id: item.id }) &&
                    prefs.mode !== "off"
                      ? "secondary"
                      : "ghost"
                  }
                  size="sm"
                  aria-pressed={
                    equal(chosen, { kind: "local", id: item.id }) &&
                    prefs.mode !== "off"
                  }
                  disabled={loading}
                  onClick={() => select({ kind: "local", id: item.id })}
                  className="min-w-0 flex-1 justify-start"
                >
                  {item.kind === "video" ? <VideoCameraIcon /> : <ImageIcon />}
                  {t(item.kind === "video" ? "Local video" : "Local image")}{" "}
                  {index + 1}
                  <span className="ml-auto text-xs text-muted-foreground">
                    {item.width}×{item.height}
                  </span>
                </Button>
                {deleteId === item.id ? (
                  <>
                    <Button
                      variant="destructive"
                      size="sm"
                      type="button"
                      disabled={loading}
                      onClick={() => void onDelete(item.id)}
                    >
                      {t("Remove")}
                    </Button>
                    <Button
                      variant="ghost"
                      type="button"
                      size="sm"
                      onClick={() => setDeleteId(undefined)}
                    >
                      {t("Cancel")}
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="ghost"
                    type="button"
                    size="icon"
                    disabled={loading}
                    aria-label={t("Remove local background")}
                    onClick={() => setDeleteId(item.id)}
                  >
                    <TrashIcon />
                  </Button>
                )}
              </div>
            ))}
            <p className="text-xs text-muted-foreground">
              {t(
                "Added media stays on this device. Supported: PNG, JPEG, WebP, MP4 (H.264), WebM (VP8). Playback depends on the platform decoder.",
              )}
            </p>
          </div>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
      <SettingsRow
        control={
          <div className="flex gap-1">
            {(["fill", "fit"] as const).map((value) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={prefs.fit === value ? "secondary" : "outline"}
                aria-pressed={prefs.fit === value}
                onClick={() => patch({ fit: value })}
              >
                {t(value === "fill" ? "Fill" : "Fit")}
              </Button>
            ))}
          </div>
        }
      >
        <span className="text-sm font-medium text-foreground">
          {t("Position")}
        </span>
      </SettingsRow>
      <SettingsRow
        control={
          <label className="flex items-center gap-2">
            <input
              aria-label={t("Blur")}
              type="range"
              min={0}
              max={20}
              value={prefs.blur}
              onChange={(e) => patch({ blur: Number(e.target.value) })}
            />
            <output>{prefs.blur}px</output>
          </label>
        }
      >
        <span className="text-sm font-medium text-foreground">{t("Blur")}</span>
      </SettingsRow>
      <SettingsRow
        control={
          <label className="flex items-center gap-2">
            <input
              aria-label={t("Image visibility")}
              type="range"
              min={0}
              max={100}
              value={tone.visibility}
              onChange={(e) => changeTone("visibility", Number(e.target.value))}
            />
            <output>{tone.visibility}%</output>
          </label>
        }
      >
        <span className="text-sm font-medium text-foreground">
          {t("Image visibility")} · {screenName}
        </span>
      </SettingsRow>
      <SettingsRow
        control={
          <label className="flex items-center gap-2">
            <input
              aria-label={t("Panel tint")}
              type="range"
              min={72}
              max={100}
              value={tone.tint}
              onChange={(e) => changeTone("tint", Number(e.target.value))}
            />
            <output>{tone.tint}%</output>
          </label>
        }
      >
        <span className="text-sm font-medium text-foreground">
          {t("Panel tint")} · {screenName}
        </span>
        <p>
          {t(
            "Higher panel tint keeps text readable. Code and diff colors stay unchanged.",
          )}
        </p>
      </SettingsRow>
      <SettingsRow
        control={
          <Button
            type="button"
            variant={prefs.pauseMotion ? "secondary" : "outline"}
            size="sm"
            aria-pressed={prefs.pauseMotion}
            onClick={() => patch({ pauseMotion: !prefs.pauseMotion })}
          >
            {t(prefs.pauseMotion ? "Motion off" : "Motion on")}
          </Button>
        }
      >
        <span className="text-sm font-medium text-foreground">
          {t("Pause motion")}
        </span>
        <p>
          {t(
            "Motion pauses when the window is inactive, hidden, minimized, reduced motion, or supported low-power mode is enabled.",
          )}
        </p>
      </SettingsRow>
    </SettingsGroup>
  );
}
