import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { useIsDark } from "@/lib/use-is-dark";
import {
  loadBackgroundMedia,
  readBackgroundPowerPolicy,
} from "./background-media";
import { DynamicWallpaperCanvas } from "./DynamicWallpaperCanvas";
import { staticWallpaperUrl } from "./wallpaper-assets";
import {
  useWallpaperPreferences,
  type WallpaperSource,
  wallpaperFor,
} from "./wallpaper-preferences";
import "./app-background.css";

const ACCESS_QUERY =
  "(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)";
function useMediaQuery(query: string) {
  const [active, setActive] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const update = () => setActive(m.matches);
    update();
    m.addEventListener("change", update);
    return () => m.removeEventListener("change", update);
  }, [query]);
  return active;
}
function useHour(enabled: boolean) {
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    if (!enabled) return;
    const tick = () => setHour(new Date().getHours());
    tick();
    const timer = window.setInterval(tick, 15_000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [enabled]);
  return hour;
}
type BatteryStatus = EventTarget & { charging: boolean; level: number };
function useMotionPolicy(enabled: boolean, wantMotion: boolean) {
  const [focused, setFocused] = useState(() => document.hasFocus());
  const [minimized, setMinimized] = useState(false);
  const [visible, setVisible] = useState(() => !document.hidden);
  const [lowPower, setLowPower] = useState(false);
  const [nativeLowPower, setNativeLowPower] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true,
      unlisten: (() => void) | undefined;
    let battery: BatteryStatus | undefined;
    const focus = () => setFocused(true),
      blur = () => setFocused(false);
    const visibility = () => setVisible(!document.hidden);
    const batteryChange = () =>
      setLowPower(!!battery && !battery.charging && battery.level <= 0.2);
    setFocused(document.hasFocus());
    visibility();
    window.addEventListener("focus", focus);
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", visibility);
    if (isTauri()) {
      try {
        const win = getCurrentWindow();
        const updateMin = () => {
          void win
            .isMinimized()
            .then((x) => {
              if (live) setMinimized(x);
            })
            .catch(() => {
              if (live) setMinimized(true);
            });
        };
        updateMin();
        void win
          .onFocusChanged(({ payload }) => {
            if (!live) return;
            setFocused(payload);
            updateMin();
          })
          .then((f) => {
            if (live) unlisten = f;
            else f();
          })
          .catch(() => {
            /* DOM focus/visibility still gate motion. */
          });
      } catch {
        /* Native window bridge absent: DOM events still gate motion. */
      }
    }
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<BatteryStatus>;
    };
    if (nav.getBattery)
      void nav
        .getBattery()
        .then((value) => {
          if (!live) return;
          battery = value;
          batteryChange();
          value.addEventListener("chargingchange", batteryChange);
          value.addEventListener("levelchange", batteryChange);
        })
        .catch(() => {
          /* Battery API may be unavailable or restricted. */
        });
    return () => {
      live = false;
      unlisten?.();
      window.removeEventListener("focus", focus);
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", visibility);
      battery?.removeEventListener("chargingchange", batteryChange);
      battery?.removeEventListener("levelchange", batteryChange);
    };
  }, [enabled]);
  // Native power data is only polled for an eligible moving wallpaper.
  // A native low-power signal OR the browser battery signal can pause motion.
  // Failed/unavailable power APIs never crash the workspace, and do not
  // overwrite the last valid reading while the same window remains active.
  useEffect(() => {
    if (
      !enabled ||
      !wantMotion ||
      !visible ||
      !focused ||
      minimized ||
      !isTauri()
    )
      return;
    let live = true,
      busy = false;
    const query = async () => {
      if (!live || busy) return;
      busy = true;
      try {
        const policy = await readBackgroundPowerPolicy();
        if (live && policy.available) setNativeLowPower(policy.lowPower);
      } catch {
        /* Native power policy may be unavailable in a preview or OS. */
      } finally {
        busy = false;
      }
    };
    void query();
    const interval = window.setInterval(() => void query(), 30_000);
    return () => {
      live = false;
      window.clearInterval(interval);
    };
  }, [enabled, wantMotion, visible, focused, minimized]);
  return {
    visible: visible && focused,
    minimized,
    lowPower: lowPower || nativeLowPower,
  };
}

function useLocalUrl(source: WallpaperSource | undefined) {
  const id = source?.kind === "local" ? source.id : undefined;
  const [result, setResult] = useState<{
    id: string;
    url: string;
    kind: "image" | "video";
  }>();
  useEffect(() => {
    setResult(undefined);
    if (!id) return;
    let live = true,
      url: string | undefined;
    void loadBackgroundMedia(id)
      .then(({ blob, kind }) => {
        if (!live) return;
        url = URL.createObjectURL(blob);
        setResult({ id, url, kind });
      })
      .catch(() => {
        if (live) setResult(undefined);
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return result?.id === id ? result : undefined;
}

function WallpaperVideo({
  url,
  play,
  onReady,
  onError,
}: {
  url: string;
  play: boolean;
  onReady: () => void;
  onError: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const el = ref.current;
    if (play)
      void el.play().catch(() => {
        /* poster/first frame remains available */
      });
    else el.pause();
    return () => el.pause();
  }, [play]);
  return (
    <video
      ref={ref}
      src={url}
      muted
      loop
      playsInline
      preload="auto"
      aria-hidden
      onLoadedData={onReady}
      onError={onError}
      className="ge-wallpaper-media"
    />
  );
}

export function AppBackgroundShell({
  children,
  className,
}: {
  children: ReactNode;
  className: string;
}) {
  const prefs = useWallpaperPreferences();
  const dark = useIsDark();
  const restricted = useMediaQuery(ACCESS_QUERY);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const hour = useHour(prefs.mode === "schedule");
  const source = restricted ? undefined : wallpaperFor(prefs, dark, hour);
  const local = useLocalUrl(source);
  const staticUrl =
    source?.kind === "static" ? staticWallpaperUrl(source.id) : undefined;
  const mediaUrl = staticUrl ?? local?.url;
  const dynamic = source?.kind === "dynamic" ? source.id : undefined;
  const mediaKey = dynamic ? "dynamic:" + dynamic : mediaUrl;
  const [decodedKey, setDecodedKey] = useState<string>();
  const active = !!dynamic || (!!mediaUrl && decodedKey === mediaKey);
  const policy = useMotionPolicy(
    !!dynamic || local?.kind === "video",
    !reducedMotion && !prefs.pauseMotion,
  );
  const play =
    policy.visible &&
    !policy.minimized &&
    !policy.lowPower &&
    !reducedMotion &&
    !prefs.pauseMotion;
  const tone = dark ? prefs.dark : prefs.light;
  const style = active
    ? ({
        "--ge-wall-visibility": tone.visibility + "%",
        "--ge-wall-panel-tint": tone.tint + "%",
        "--ge-wall-blur": prefs.blur + "px",
        "--ge-wall-fit": prefs.fit === "fit" ? "contain" : "cover",
        "--ge-wall-scale": prefs.fit === "fill" ? 1 + prefs.blur / 400 : 1,
      } as CSSProperties)
    : undefined;
  return (
    <div
      className={className}
      data-app-background={active ? "active" : undefined}
      style={style}
    >
      {source && (dynamic || mediaUrl) && (
        <div
          aria-hidden
          className="ge-wallpaper-layer"
          data-ready={active ? "true" : "false"}
        >
          {dynamic ? (
            <DynamicWallpaperCanvas
              id={dynamic}
              {...policy}
              paused={reducedMotion || prefs.pauseMotion}
              className="ge-wallpaper-media"
            />
          ) : local?.kind === "video" && mediaUrl ? (
            <WallpaperVideo
              key={mediaKey}
              url={mediaUrl}
              play={play}
              onReady={() => setDecodedKey(mediaKey)}
              onError={() => setDecodedKey(undefined)}
            />
          ) : (
            <img
              key={mediaKey}
              className="ge-wallpaper-media"
              src={mediaUrl}
              alt=""
              draggable={false}
              onLoad={() => setDecodedKey(mediaKey)}
              onError={() => setDecodedKey(undefined)}
            />
          )}
          <div className="ge-wallpaper-wash" />
        </div>
      )}
      {children}
    </div>
  );
}
