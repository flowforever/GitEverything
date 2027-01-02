import {
  DEFAULT_THEME_PREFERENCES,
  hostThemeResources,
  isDark,
  isLight,
  migrateLegacyTheme,
  normalizeThemePreferences,
  THEME_ORDER,
  type ThemePreferences,
  type ThemeSetting,
} from "@/lib/extensions/appearance-theme-resources";
import { darkQuery } from "@/lib/use-is-dark";
import {
  decodeThemeResource,
  type ThemeResource,
} from "../../packages/plugin-api/theme-resource.mjs";

export {
  COLOR_LIGHT_THEMES,
  DARK_THEMES,
  type DarkTheme,
  LIGHT_THEMES,
  type LightTheme,
  THEME_LABELS,
  THEME_ORDER,
  THEME_SWATCHES,
  type ThemePreferences,
  type ThemeSetting,
} from "@/lib/extensions/appearance-theme-resources";

export function nextTheme(current: ThemeSetting): ThemeSetting {
  return THEME_ORDER[(THEME_ORDER.indexOf(current) + 1) % THEME_ORDER.length];
}
export function selectTheme(
  current: ThemePreferences,
  theme: ThemeSetting,
): ThemePreferences {
  return normalizeThemePreferences({ ...current, theme });
}

const LS_KEY = "gd-theme";
const DEFAULTS = DEFAULT_THEME_PREFERENCES;
let active = DEFAULTS;
let external: Readonly<ThemeResource> | null = null;

function fromMirror(raw: string | null): ThemePreferences {
  // Previous versions stored an unquoted ID, not a JSON object.
  const legacy = migrateLegacyTheme(raw);
  if (isLight(legacy) || isDark(legacy)) return selectTheme(DEFAULTS, legacy);
  if (!raw) return DEFAULTS;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return DEFAULTS;
    return normalizeThemePreferences(value as Partial<ThemePreferences>);
  } catch {
    return DEFAULTS;
  }
}

const SURFACE_TOKENS = {
  "--workbench-base": "bg",
  "--workbench-rail": "rail",
  "--workbench-raised": "muted",
  "--background": "bg",
  "--foreground": "fg",
  "--card": "bg",
  "--card-foreground": "fg",
  "--popover": "rail",
  "--popover-foreground": "fg",
  "--secondary": "muted",
  "--secondary-foreground": "fg",
  "--muted": "muted",
  "--muted-foreground": "secondary",
  "--accent-foreground": "fg",
  "--border": "border",
  "--input": "border",
  "--sidebar": "rail",
  "--sidebar-foreground": "fg",
  "--sidebar-accent-foreground": "fg",
  "--sidebar-border": "border",
} as const;

function apply(): void {
  const { resolved, dark, slate, darkAccent, railTint, accentTokens } =
    hostThemeResources.resolve(
      external
        ? selectTheme(active, external.mode === "dark" ? "dark" : "light")
        : active,
      darkQuery.matches,
    );
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.classList.toggle("slate", slate);
  root.dataset.theme = resolved;
  // The material is host-owned and independent of palette colors. External
  // declarative appearance resources keep their existing host rendering.
  root.toggleAttribute("data-ge-bundled-glass", external === null);
  if (
    import.meta.env.VITE_GITDESKTOP_FORK_STABLE === "1" ||
    import.meta.env.VITE_GITDESKTOP_REFACTOR_PREVIEW === "1"
  ) {
    root.dataset.appBrand = "giteverything";
  } else {
    delete root.dataset.appBrand;
  }
  root.removeAttribute("data-white-workspace");
  root.toggleAttribute("data-dark-accent-workspace", darkAccent);
  // No plugin-supplied CSS property names. The four validated opaque colors
  // overlay only host-owned neutral surfaces and leave semantic/diff colors.
  const tokens = external
    ? {
        "--primary": external.tokens.primary,
        "--primary-foreground": external.tokens.primaryForeground,
        "--accent": external.tokens.accent,
        "--ring": external.tokens.ring,
        "--sidebar-primary": external.tokens.primary,
        "--sidebar-primary-foreground": external.tokens.primaryForeground,
        "--sidebar-accent": external.tokens.accent,
        "--sidebar-ring": external.tokens.ring,
      }
    : accentTokens;
  for (const [token, value] of Object.entries(tokens)) {
    if (value) root.style.setProperty(token, value);
    else root.style.removeProperty(token);
  }
  // Clear every former per-theme surface override when switching palettes.
  for (const token of Object.keys(SURFACE_TOKENS))
    root.style.removeProperty(token);
  if (railTint) root.style.setProperty("--sidebar", railTint);
}

/** Host-only appearance overlay: resource fields are decoded again at the CSS
 * sink, and no values are ever persisted as authority. */
export function applyExternalThemeResource(input: unknown): void {
  external = decodeThemeResource(input);
  apply();
}

/** Apply the persisted preference and mirror all three choices before next paint. */
export function commitTheme(preferences: ThemePreferences): void {
  active = selectTheme(preferences, preferences.theme);
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(active));
  } catch {
    // Even without the mirror, the settings store remains authoritative.
  }
  apply();
}

export function initTheme(): void {
  try {
    active = fromMirror(localStorage.getItem(LS_KEY));
  } catch {
    active = DEFAULTS;
  }
  // Canonicalize the early-paint mirror so retired IDs do not reappear.
  commitTheme(active);
  darkQuery.addEventListener("change", apply);
}
