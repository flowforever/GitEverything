/** Approved App Background gallery, in its exact display order. Local-only
 * deterministic procedural materials; no network, audio, images or WebGL. */
export const DYNAMIC_WALLPAPERS = [
  {
    id: "dawn-horizon",
    title: "Dawn Horizon",
    description: "日出光影",
    category: "nature",
    material: "dawn",
    palette: ["#253d65", "#d3b8be", "#f6d6a9", "#6c8198"],
  },
  {
    id: "alpine-mist",
    title: "Alpine Mist",
    description: "层叠山雾",
    category: "nature",
    material: "mountain",
    palette: ["#9db7c4", "#cbd9df", "#708da0", "#455b6d"],
  },
  {
    id: "tidal-drift",
    title: "Tidal Drift",
    description: "海潮波纹",
    category: "nature",
    material: "water",
    palette: ["#163f55", "#5e9ba8", "#b8dce1", "#23647b"],
  },
  {
    id: "rain-on-glass",
    title: "Rain on Glass",
    description: "雨幕微光",
    category: "nature",
    material: "rain",
    palette: ["#263a49", "#7e9ba4", "#cad7d7", "#91b6c1"],
  },
  {
    id: "cloud-sea",
    title: "Cloud Sea",
    description: "云海流动",
    category: "nature",
    material: "cloud",
    palette: ["#7a9bb9", "#cad9e2", "#f8f2e9", "#b2c5d8"],
  },
  {
    id: "northern-lights",
    title: "Northern Lights",
    description: "缓慢极光",
    category: "nature",
    material: "aurora",
    palette: ["#111c36", "#234b61", "#58b09a", "#7f8ec5"],
  },
  {
    id: "desert-light",
    title: "Desert Light",
    description: "沙丘光影",
    category: "nature",
    material: "dunes",
    palette: ["#b8947d", "#ead3b5", "#e8b68e", "#97725d"],
  },
  {
    id: "moonlit-lake",
    title: "Moonlit Lake",
    description: "月光湖影",
    category: "nature",
    material: "moon",
    palette: ["#101b34", "#38516f", "#90aecb", "#365c78"],
  },
  {
    id: "forest-light",
    title: "Forest Light",
    description: "森林光束",
    category: "nature",
    material: "forest",
    palette: ["#1c3c38", "#698b67", "#d7e4ae", "#3a6253"],
  },
  {
    id: "snowfall",
    title: "Snowfall",
    description: "静谧飘雪",
    category: "nature",
    material: "snow",
    palette: ["#637f99", "#b5c6d7", "#eef3f6", "#dce8ef"],
  },
  {
    id: "liquid-silver",
    title: "Liquid Silver",
    description: "银色流体",
    category: "abstract",
    material: "silk",
    palette: ["#aab9c8", "#eaf0f4", "#8093aa", "#f7f2e7"],
  },
  {
    id: "ice-prism",
    title: "Ice Prism",
    description: "冰晶折射",
    category: "abstract",
    material: "prism",
    palette: ["#a4c0d4", "#eaf6fb", "#748fb9", "#c7e7ed"],
  },
  {
    id: "emerald-veil",
    title: "Emerald Veil",
    description: "翡翠薄纱",
    category: "abstract",
    material: "silk",
    palette: ["#2f655a", "#9ec8ae", "#538e78", "#ddf0d8"],
  },
  {
    id: "obsidian-fold",
    title: "Obsidian Fold",
    description: "黑曜石折面",
    category: "abstract",
    material: "fold",
    palette: ["#161922", "#343944", "#7c8594", "#252a33"],
  },
  {
    id: "cobalt-flow",
    title: "Cobalt Flow",
    description: "钴蓝流光",
    category: "abstract",
    material: "silk",
    palette: ["#183b65", "#72a9d9", "#315980", "#a0c7e0"],
  },
  {
    id: "rose-satin",
    title: "Rose Satin",
    description: "玫瑰缎面",
    category: "abstract",
    material: "silk",
    palette: ["#966f90", "#e4c3d7", "#aa8da9", "#f5dce7"],
  },
  {
    id: "copper-bloom",
    title: "Copper Bloom",
    description: "铜色辉光",
    category: "abstract",
    material: "prism",
    palette: ["#754032", "#d9a082", "#a6664b", "#f8d6ab"],
  },
  {
    id: "ocean-iridescence",
    title: "Ocean Iridescence",
    description: "海洋虹彩",
    category: "abstract",
    material: "aurora",
    palette: ["#1e5e77", "#6cb9b6", "#bde4ce", "#7898d0"],
  },
  {
    id: "ink-diffusion",
    title: "Ink Diffusion",
    description: "水墨扩散",
    category: "abstract",
    material: "ink",
    palette: ["#252a33", "#70808d", "#c3cbd0", "#566570"],
  },
  {
    id: "pastel-atmosphere",
    title: "Pastel Atmosphere",
    description: "柔和云彩",
    category: "abstract",
    material: "cloud",
    palette: ["#aea7cd", "#dcd9ed", "#eac5cb", "#c4e0e3"],
  },
] as const;

export type DynamicWallpaper = (typeof DYNAMIC_WALLPAPERS)[number];
export type DynamicWallpaperId = DynamicWallpaper["id"];
const WALLPAPERS = new Map<string, DynamicWallpaper>(
  DYNAMIC_WALLPAPERS.map((entry) => [entry.id, entry]),
);
export function isDynamicWallpaperId(
  value: unknown,
): value is DynamicWallpaperId {
  return typeof value === "string" && WALLPAPERS.has(value);
}
export function dynamicWallpaper(value: unknown): DynamicWallpaper | undefined {
  return typeof value === "string" ? WALLPAPERS.get(value) : undefined;
}
export const DYNAMIC_WALLPAPER_PERIOD_MS = 36_000;
export const DYNAMIC_WALLPAPER_FRAME_MS = 1000 / 24;
export const TAU = Math.PI * 2;
const sin = Math.sin;
const cos = Math.cos;
function grad(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  col: readonly string[],
  t: number,
) {
  const g = c.createLinearGradient(
    w * 0.18 + sin(t) * w * 0.08,
    0,
    w * 0.83,
    h,
  );
  col.forEach((x, i) => g.addColorStop(i / (col.length - 1), x));
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
}
function radial(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  alpha: number,
) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, color + "00");
  c.globalAlpha = alpha;
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
  c.globalAlpha = 1;
}
function wave(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  col: readonly string[],
  y: number,
  amp: number,
  freq: number,
  alpha: number,
) {
  c.beginPath();
  c.moveTo(0, h);
  for (let i = 0; i <= 80; i++) {
    const u = i / 80;
    c.lineTo(
      u * w,
      h * (y + amp * sin(u * freq + t) + amp * 0.35 * cos(u * freq * 1.5 - t)),
    );
  }
  c.lineTo(w, h);
  c.closePath();
  const g = c.createLinearGradient(0, h * (y - amp), 0, h);
  g.addColorStop(0, col[0]);
  g.addColorStop(0.3, col[1]);
  g.addColorStop(1, col[2]);
  c.globalAlpha = alpha;
  c.fillStyle = g;
  c.fill();
  c.globalAlpha = 1;
}
function hills(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  col: readonly string[],
  y: number,
  amp: number,
  t: number,
  seed: number,
) {
  c.beginPath();
  c.moveTo(0, h);
  for (let i = 0; i <= 80; i++) {
    const u = i / 80;
    const v =
      sin(u * 6 + seed) * 0.5 +
      sin(u * 17 + seed * 2) * 0.18 +
      sin(u * 26 + seed) * 0.1;
    c.lineTo(u * w, h * (y + v * amp + sin(t) * 0.004));
  }
  c.lineTo(w, h);
  c.closePath();
  const g = c.createLinearGradient(0, h * y - h * amp, 0, h);
  g.addColorStop(0, col[0]);
  g.addColorStop(1, col[1]);
  c.fillStyle = g;
  c.fill();
}
/** Paint a single repeatable frame. Same approved palette/geometry at the
 * reference 1200×540 canvas; small absolute details scale with its height. */
export function paintDynamicWallpaper(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  id: DynamicWallpaperId,
  phaseRadians: number,
): boolean {
  const entry = dynamicWallpaper(id);
  if (
    !entry ||
    !Number.isFinite(w) ||
    !Number.isFinite(h) ||
    w < 1 ||
    h < 1 ||
    !Number.isFinite(phaseRadians)
  )
    return false;
  const t = ((phaseRadians % TAU) + TAU) % TAU;
  const { material: k, palette: p } = entry;
  const unit = h / 540;
  c.save();
  try {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
    c.clearRect(0, 0, w, h);
    grad(c, w, h, [p[0], p[1], p[3]], t);
    if (k === "dawn" || k === "moon") {
      const y = k === "dawn" ? 0.36 : 0.3;
      radial(
        c,
        w * (0.66 + 0.07 * sin(t)),
        h * (y - 0.03 * cos(t)),
        h * 0.43,
        p[2],
        0.7,
      );
      c.fillStyle = p[2];
      c.globalAlpha = 0.82;
      c.beginPath();
      c.arc(
        w * (0.66 + 0.07 * sin(t)),
        h * (y - 0.03 * cos(t)),
        h * 0.045,
        0,
        TAU,
      );
      c.fill();
      c.globalAlpha = 1;
      hills(c, w, h, [p[3], p[0]], 0.58, 0.21, t, 2);
      hills(c, w, h, [p[0], p[3]], 0.7, 0.12, t, 4);
      wave(c, w, h, t, [p[1], p[3], p[0]], 0.77, 0.018, 10, 0.84);
      for (let j = 0; j < 8; j++) {
        c.globalAlpha = 0.13;
        c.strokeStyle = p[2];
        c.lineWidth = 0.9 * unit;
        c.beginPath();
        c.moveTo(w * 0.28 + j * 2 * unit, h * 0.8 + j * 6 * unit);
        c.lineTo(
          w * 0.85 - j * 3 * unit,
          h * 0.8 + j * 6 * unit + sin(t + j) * 2 * unit,
        );
        c.stroke();
      }
      c.globalAlpha = 1;
    } else if (k === "mountain" || k === "forest") {
      for (let j = 0; j < 4; j++)
        hills(
          c,
          w,
          h,
          [p[(j + 1) % 4], p[(j + 2) % 4]],
          0.28 + j * 0.16,
          0.35 - j * 0.04,
          t,
          j * 2 + 1,
        );
      for (let j = 0; j < 5; j++)
        radial(
          c,
          w * (0.13 + j * 0.21 + 0.08 * sin(t + j)),
          h * (0.4 + j * 0.08),
          h * 0.4,
          p[2],
          0.22,
        );
      if (k === "forest") {
        for (let j = 0; j < 11; j++) {
          const x = (w * j) / 10,
            tree = h * (0.15 + 0.09 * sin(j * 7));
          c.fillStyle = p[0];
          c.beginPath();
          c.moveTo(x, h * 0.81 - tree);
          c.lineTo(x - tree * 0.26, h * 0.83);
          c.lineTo(x + tree * 0.26, h * 0.83);
          c.fill();
        }
        radial(c, w * (0.7 + 0.1 * sin(t)), 0, h * 0.9, p[2], 0.32);
      }
    } else if (k === "water" || k === "dunes") {
      for (let j = 0; j < 5; j++)
        wave(
          c,
          w,
          h,
          t * (j % 2 ? 1 : -1) + j,
          [p[(j + 2) % 4], p[(j + 1) % 4], p[j % 4]],
          0.28 + j * 0.16,
          k === "water" ? 0.05 : 0.1,
          4.5 + j * 0.7,
          0.87,
        );
      if (k === "water") {
        for (let j = 0; j < 5; j++)
          radial(
            c,
            w * (0.31 + j * 0.14 + 0.04 * sin(t)),
            h * (0.5 + j * 0.07),
            h * 0.15,
            p[2],
            0.14,
          );
      }
    } else if (k === "cloud" || k === "ink") {
      for (let j = 0; j < 9; j++)
        radial(
          c,
          w * (0.07 + j * 0.12 + 0.14 * sin(t + j * 0.8)),
          h * (0.2 + 0.62 * (0.5 + 0.5 * cos(j * 2 + 0.5 * sin(t)))),
          h * (0.4 + 0.1 * cos(j)),
          p[(j + 2) % 4],
          k === "ink" ? 0.3 : 0.48,
        );
    } else if (k === "rain" || k === "snow") {
      for (let j = 0; j < 7; j++)
        radial(
          c,
          w * (0.05 + j * 0.15 + 0.05 * sin(t + j)),
          h * 0.35,
          h * 0.25,
          p[2],
          0.24,
        );
      for (let j = 0; j < 45; j++) {
        const x = (w * ((j * 79) % 1200)) / 1200,
          y = h * ((((j * 137) % 997) / 997 + t / TAU) % 1);
        c.fillStyle = p[2];
        c.globalAlpha = 0.18 + 0.14 * sin(j);
        c.beginPath();
        c.ellipse(
          x + sin(t + j) * 3 * unit,
          y,
          (k === "snow" ? 2.2 : 1.2) * unit,
          (k === "snow" ? 2.2 : 8) * unit,
          0,
          0,
          TAU,
        );
        c.fill();
      }
      c.globalAlpha = 1;
    } else if (k === "aurora") {
      grad(c, w, h, [p[0], p[1], p[0]], t);
      for (let j = 0; j < 6; j++) {
        const g = c.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, p[1] + "00");
        g.addColorStop(0.45, p[2]);
        g.addColorStop(0.8, p[3]);
        g.addColorStop(1, p[0] + "00");
        c.globalAlpha = 0.18;
        c.strokeStyle = g;
        c.lineWidth = h * 0.08;
        c.beginPath();
        for (let m = 0; m <= 80; m++) {
          const u = m / 80,
            y =
              h *
              (0.17 +
                j * 0.055 +
                0.16 * sin(u * 5 + t + j * 0.25) +
                0.06 * cos(u * 8 - t));
          m ? c.lineTo(u * w, y) : c.moveTo(0, y);
        }
        c.stroke();
      }
      c.globalAlpha = 1;
    } else if (k === "silk") {
      for (let j = 0; j < 4; j++) {
        wave(
          c,
          w,
          h,
          t - 0.15 * sin(t) + j * 0.9,
          [p[3], p[(j + 1) % 4], p[j % 4]],
          0.05 + j * 0.24,
          0.12 + 0.035 * j,
          2.4 + j * 0.6,
          0.95,
        );
      }
      radial(c, w * (0.85 + 0.1 * sin(t)), h * 0.22, h * 0.65, p[3], 0.26);
    } else if (k === "prism" || k === "fold") {
      for (let j = 0; j < 5; j++) {
        const x = w * (0.08 + j * 0.2 + 0.03 * sin(t + j));
        const g = c.createLinearGradient(x, 0, x + w * 0.45, h);
        g.addColorStop(0, p[(j + 1) % 4]);
        g.addColorStop(0.48, p[j % 4]);
        g.addColorStop(1, p[(j + 2) % 4]);
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(x - w * 0.4, 0);
        c.lineTo(x + w * 0.46, 0);
        c.lineTo(x + w * 0.24, h);
        c.lineTo(x - w * 0.25, h);
        c.closePath();
        c.fill();
        c.globalAlpha = 0.25;
        c.strokeStyle = p[3];
        c.lineWidth = unit;
        c.stroke();
        c.globalAlpha = 1;
      }
      radial(c, w * (0.5 + 0.15 * sin(t)), h * 0.2, h * 0.4, p[2], 0.23);
    }
    return true;
  } finally {
    c.restore();
  }
}
