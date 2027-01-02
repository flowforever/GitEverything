import type { StaticWallpaperId } from "./wallpaper-preferences";

const urls = import.meta.glob<string>("./wallpapers/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});
export function staticWallpaperUrl(id: StaticWallpaperId): string | undefined {
  return urls["./wallpapers/" + id + ".webp"];
}
