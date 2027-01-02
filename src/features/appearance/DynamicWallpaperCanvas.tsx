import { useLayoutEffect, useRef } from "react";
import {
  attachDynamicWallpaper,
  type WallpaperCanvasOwner,
  type WallpaperPolicy,
} from "./dynamic-wallpaper-runtime";
import {
  type DynamicWallpaperId,
  dynamicWallpaper,
} from "./dynamic-wallpapers";

/** Decorative App Background only. The host supplies window minimization and
 * power preference where supported. Static gallery cards use the paint API. */
export function DynamicWallpaperCanvas({
  id,
  visible = true,
  minimized = false,
  lowPower = false,
  paused = false,
  className,
}: WallpaperPolicy & { id: DynamicWallpaperId; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const owner = useRef<WallpaperCanvasOwner | null>(null);
  const initial = useRef({
    id,
    policy: { visible, minimized, lowPower, paused },
  });
  useLayoutEffect(() => {
    if (!canvas.current) return;
    const state = initial.current;
    const attached = attachDynamicWallpaper(
      canvas.current,
      state.id,
      state.policy,
    );
    owner.current = attached;
    return () => {
      attached.dispose();
      if (owner.current === attached) owner.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    owner.current?.update(id, { visible, minimized, lowPower, paused });
  }, [id, visible, minimized, lowPower, paused]);
  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      data-dynamic-wallpaper={id}
      className={className}
      style={{
        pointerEvents: "none",
        background: dynamicWallpaper(id)?.palette[0],
      }}
    />
  );
}
