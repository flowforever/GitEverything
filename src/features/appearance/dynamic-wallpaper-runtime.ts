import {
  DYNAMIC_WALLPAPER_FRAME_MS,
  DYNAMIC_WALLPAPER_PERIOD_MS,
  type DynamicWallpaperId,
  paintDynamicWallpaper,
  TAU,
} from "./dynamic-wallpapers";

export type WallpaperPolicy = Readonly<{
  visible?: boolean;
  minimized?: boolean;
  lowPower?: boolean;
  paused?: boolean;
}>;
type Visibility = Readonly<{
  visible: boolean;
  minimized: boolean;
  lowPower: boolean;
  paused: boolean;
  intersection: boolean;
  documentVisible: boolean;
  reducedMotion: boolean;
}>;
export type WallpaperViewport = Readonly<{ width: number; height: number }>;
const MAX_PIXELS = 2_000_000;
const MAX_EDGE = 1920;
const MAX_DPR = 1.5;

/** Background paint is decorative, blurred by the owning shell if desired.
 * Bound backing-store cost regardless of Retina scale or huge monitor. */
export function wallpaperViewport(
  width: number,
  height: number,
  devicePixelRatio: number,
): WallpaperViewport {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  )
    return { width: 0, height: 0 };
  const dpr = Number.isFinite(devicePixelRatio)
    ? Math.max(1, Math.min(MAX_DPR, devicePixelRatio))
    : 1;
  const scale = Math.min(
    dpr,
    MAX_EDGE / width,
    MAX_EDGE / height,
    Math.sqrt(MAX_PIXELS / width / height),
  );
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  };
}

export interface WallpaperFrameDriver {
  request(callback: (now: number) => void): number;
  cancel(handle: number): void;
}
/** One scheduler; deterministic time and renderer seams for tests. */
export function createWallpaperRuntime(
  id: DynamicWallpaperId,
  driver: WallpaperFrameDriver,
  paint: (
    id: DynamicWallpaperId,
    viewport: WallpaperViewport,
    phaseRadians: number,
  ) => void,
) {
  let material = id;
  let viewport: WallpaperViewport = { width: 0, height: 0 };
  let state: Visibility = {
    visible: true,
    minimized: false,
    lowPower: false,
    paused: false,
    intersection: false,
    documentVisible: false,
    reducedMotion: true,
  };
  let pending: number | null = null;
  let lastFrame: number | null = null;
  let lastPaint = -Infinity;
  let elapsed = 0;
  let dirty = true;
  let disposed = false;

  const present = () =>
    !disposed &&
    state.visible &&
    !state.minimized &&
    state.intersection &&
    state.documentVisible &&
    viewport.width > 0 &&
    viewport.height > 0;
  const moving = () =>
    present() && !state.lowPower && !state.paused && !state.reducedMotion;
  function stop() {
    if (pending !== null) driver.cancel(pending);
    pending = null;
    lastFrame = null;
    lastPaint = -Infinity;
  }
  function draw() {
    paint(material, viewport, (elapsed * TAU) / DYNAMIC_WALLPAPER_PERIOD_MS);
    dirty = false;
  }
  function schedule() {
    if (moving() && pending === null) pending = driver.request(frame);
  }
  function frame(now: number) {
    pending = null;
    if (!moving()) return;
    // Time spent paused or a stalled WebView never produces a jump/burst.
    if (lastFrame !== null) {
      elapsed =
        (elapsed + Math.max(0, Math.min(100, now - lastFrame))) %
        DYNAMIC_WALLPAPER_PERIOD_MS;
    }
    lastFrame = now;
    if (dirty || now - lastPaint >= DYNAMIC_WALLPAPER_FRAME_MS) {
      try {
        draw();
      } catch {
        disposed = true;
        stop();
        return;
      }
      lastPaint = now;
    }
    schedule();
  }
  function sync() {
    if (disposed) return;
    if (!moving()) stop();
    if (present() && dirty) {
      try {
        draw();
      } catch {
        disposed = true;
        stop();
        return;
      }
    }
    schedule();
  }
  return {
    select(next: DynamicWallpaperId) {
      if (disposed || next === material) return;
      material = next;
      elapsed = 0;
      dirty = true;
      sync();
    },
    setViewport(next: WallpaperViewport) {
      if (
        disposed ||
        (next.width === viewport.width && next.height === viewport.height)
      )
        return;
      viewport = next;
      dirty = true;
      sync();
    },
    setVisibility(next: Partial<Visibility>) {
      if (disposed) return;
      state = { ...state, ...next };
      sync();
    },
    dispose() {
      disposed = true;
      stop();
    },
  };
}

export interface WallpaperCanvasOwner {
  update(id: DynamicWallpaperId, policy: WallpaperPolicy): void;
  dispose(): void;
}
// Only one animated background per document/WebView. Gallery cards use
// paintDynamicWallpaper directly at a fixed phase, never an animated owner.
const OWNERS = new WeakMap<Document, WallpaperCanvasOwner>();

export function attachDynamicWallpaper(
  canvas: HTMLCanvasElement,
  id: DynamicWallpaperId,
  policy: WallpaperPolicy = {},
): WallpaperCanvasOwner {
  const doc = canvas.ownerDocument;
  const win = doc.defaultView;
  OWNERS.get(doc)?.dispose();
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext("2d", { alpha: false });
  } catch {
    /* Static CSS fallback. */
  }
  if (!win || !ctx)
    return { update: () => undefined, dispose: () => undefined };
  const context = ctx;
  let disposed = false;
  let pageShown = true;
  const canObserveIntersection = typeof IntersectionObserver === "function";
  let inViewport = !canObserveIntersection;
  const runtime = createWallpaperRuntime(
    id,
    {
      request: (callback) => win.requestAnimationFrame(callback),
      cancel: (handle) => win.cancelAnimationFrame(handle),
    },
    (material, viewport, phase) => {
      if (canvas.width !== viewport.width) canvas.width = viewport.width;
      if (canvas.height !== viewport.height) canvas.height = viewport.height;
      paintDynamicWallpaper(
        context,
        viewport.width,
        viewport.height,
        material,
        phase,
      );
    },
  );
  // If preference detection is unavailable, fail conservatively to a still.
  const media =
    typeof win.matchMedia === "function"
      ? win.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
  function visibility() {
    if (disposed) return;
    const style = win?.getComputedStyle(canvas);
    runtime.setVisibility({
      visible: policy.visible !== false,
      minimized: policy.minimized === true,
      lowPower: policy.lowPower === true,
      paused: policy.paused === true,
      intersection:
        inViewport &&
        canvas.isConnected &&
        style?.display !== "none" &&
        style?.visibility !== "hidden",
      documentVisible:
        pageShown && !doc.hidden && doc.visibilityState !== "hidden",
      reducedMotion: !canObserveIntersection || (media?.matches ?? true),
    });
  }
  function measure() {
    if (disposed) return;
    const bounds = canvas.getBoundingClientRect();
    // Check visibility first to avoid one hidden resize draw.
    visibility();
    runtime.setViewport(
      wallpaperViewport(
        bounds.width,
        bounds.height,
        win?.devicePixelRatio ?? 1,
      ),
    );
  }
  function hidePage() {
    pageShown = false;
    visibility();
  }
  function showPage() {
    pageShown = true;
    measure();
  }
  const resize =
    typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
  const intersection =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver((entries) => {
          const entry = entries.find((item) => item.target === canvas);
          if (!entry) return;
          inViewport = entry.isIntersecting && entry.intersectionRatio > 0;
          measure();
        })
      : null;
  const owner: WallpaperCanvasOwner = {
    update(nextId, nextPolicy) {
      if (disposed) return;
      policy = nextPolicy;
      // Apply policy before selection so hiding doesn't trigger a final paint.
      visibility();
      runtime.select(nextId);
      measure();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      runtime.dispose();
      resize?.disconnect();
      intersection?.disconnect();
      if (typeof media?.removeEventListener === "function")
        media.removeEventListener("change", visibility);
      else media?.removeListener(visibility);
      doc.removeEventListener("visibilitychange", visibility);
      win.removeEventListener("resize", measure);
      win.removeEventListener("pagehide", hidePage);
      win.removeEventListener("pageshow", showPage);
      if (OWNERS.get(doc) === owner) OWNERS.delete(doc);
    },
  };
  OWNERS.set(doc, owner);
  resize?.observe(canvas);
  intersection?.observe(canvas);
  if (typeof media?.addEventListener === "function")
    media.addEventListener("change", visibility);
  else media?.addListener(visibility);
  doc.addEventListener("visibilitychange", visibility);
  win.addEventListener("resize", measure);
  win.addEventListener("pagehide", hidePage);
  win.addEventListener("pageshow", showPage);
  measure();
  return owner;
}
