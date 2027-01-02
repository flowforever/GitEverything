/** Fixed bundled theme resources. No manifest can add CSS, choose a URL,
 * install a stylesheet or modify the trusted host DOM through this provider. */
export const COLOR_LIGHT_THEMES = [
  "apple-neutral-light",
  "light",
  "warm-paper",
  "mist-blue",
  "sage",
  "soft-lavender",
  "teal",
  "indigo",
  "amber",
  "rose",
  "ink-gray",
] as const;
// Only these former built-in IDs migrate. Never trim arbitrary/custom IDs.
const LEGACY_WHITE_WORKSPACE_BASE = {
  "light-white": "light",
  "warm-paper-white": "warm-paper",
  "mist-blue-white": "mist-blue",
  "sage-white": "sage",
  "soft-lavender-white": "soft-lavender",
  "teal-white": "teal",
  "indigo-white": "indigo",
  "amber-white": "amber",
  "rose-white": "rose",
  "ink-gray-white": "ink-gray",
} as const satisfies Record<string, (typeof COLOR_LIGHT_THEMES)[number]>;
type LegacyWhiteWorkspaceTheme = keyof typeof LEGACY_WHITE_WORKSPACE_BASE;
export const LIGHT_THEMES = COLOR_LIGHT_THEMES;

export const DARK_THEMES = [
  "apple-neutral-dark",
  "dark",
  "slate",
  "warm-graphite",
  "deep-ocean",
  "smoked-violet",
  "teal-dark",
  "indigo-dark",
  "amber-dark",
  "rose-dark",
  "ink-gray-dark",
] as const;
export const THEME_ORDER = ["system", ...LIGHT_THEMES, ...DARK_THEMES] as const;

export type LightTheme = (typeof LIGHT_THEMES)[number];
export type DarkTheme = (typeof DARK_THEMES)[number];
export type ThemeSetting = (typeof THEME_ORDER)[number];
type PaletteTheme = LightTheme | DarkTheme;
export type ThemePreferences = {
  theme: ThemeSetting;
  lightTheme: LightTheme;
  darkTheme: DarkTheme;
};

/** One authority for new installs, invalid/missing memories and the early-paint mirror. */
export const DEFAULT_LIGHT_THEME: LightTheme = "apple-neutral-light";
export const DEFAULT_DARK_THEME: DarkTheme = "apple-neutral-dark";
export const DEFAULT_THEME_PREFERENCES: Readonly<ThemePreferences> =
  Object.freeze({
    theme: "system",
    lightTheme: DEFAULT_LIGHT_THEME,
    darkTheme: DEFAULT_DARK_THEME,
  });

export const THEME_LABELS: Record<ThemeSetting, string> = {
  system: "Follow system",
  "apple-neutral-light": "Apple Neutral Light",
  "apple-neutral-dark": "Apple Neutral Dark",
  light: "Classic White",
  "warm-paper": "Warm Paper",
  "mist-blue": "Mist Blue",
  sage: "Sage",
  "soft-lavender": "Soft Lavender",
  dark: "Classic Black",
  slate: "Slate",
  "warm-graphite": "Warm Graphite",
  "deep-ocean": "Deep Ocean",
  "smoked-violet": "Smoked Violet",
  teal: "Teal",
  "teal-dark": "Teal Dark",
  indigo: "Indigo",
  "indigo-dark": "Indigo Dark",
  amber: "Amber",
  "amber-dark": "Amber Dark",
  rose: "Rose",
  "rose-dark": "Rose Dark",
  "ink-gray": "Ink Gray",
  "ink-gray-dark": "Ink Gray Dark",
};

type Palette = {
  bg: string;
  rail: string;
  border: string;
  fg: string;
  secondary: string;
  muted: string;
};

// The first light group shares Classic White's surfaces. Keep semantic
// success, destructive and diff colors out of the accent overrides.
const LIGHT_ACCENTS = {
  "apple-neutral-light": {
    primary: "#41454A",
    soft: "#E7E9EB",
    ring: "#61676E",
  },
  "warm-paper": { primary: "#86501E", soft: "#F7ECE0", ring: "#97602E" },
  "mist-blue": { primary: "#225D95", soft: "#E4EFFA", ring: "#376DA1" },
  sage: { primary: "#35634A", soft: "#E7F1E9", ring: "#49785B" },
  "soft-lavender": { primary: "#6D4691", soft: "#F0E8F7", ring: "#8053A2" },
  teal: { primary: "#087367", soft: "#E5F4EF", ring: "#087367" },
  indigo: { primary: "#4846B3", soft: "#EDEBFC", ring: "#4846B3" },
  amber: { primary: "#855700", soft: "#FCF0D2", ring: "#855700" },
  rose: { primary: "#9A315D", soft: "#FBE9F2", ring: "#9A315D" },
  "ink-gray": { primary: "#45515E", soft: "#EAF0F4", ring: "#45515E" },
} as const satisfies Record<
  Exclude<(typeof COLOR_LIGHT_THEMES)[number], "light">,
  { primary: string; soft: string; ring: string }
>;

const NEW_VARIANT_ACCENTS = {
  "apple-neutral-dark": {
    primary: "#D4D7DA",
    soft: "#35383B",
    ring: "#B9BDC2",
    foreground: "#202224",
  },
  "warm-graphite": {
    primary: "#E8C29A",
    soft: "#3A3028",
    ring: "#E8C29A",
    foreground: "#13181D",
  },
  "deep-ocean": {
    primary: "#9BC9F8",
    soft: "#26394C",
    ring: "#9BC9F8",
    foreground: "#13181D",
  },
  "smoked-violet": {
    primary: "#C4ABF4",
    soft: "#372E48",
    ring: "#C4ABF4",
    foreground: "#13181D",
  },
  "teal-dark": {
    primary: "#6CD7C0",
    soft: "#29453F",
    ring: "#6CD7C0",
    foreground: "#13181D",
  },
  "indigo-dark": {
    primary: "#B2AEFF",
    soft: "#383B61",
    ring: "#B2AEFF",
    foreground: "#13181D",
  },
  "amber-dark": {
    primary: "#FFC971",
    soft: "#4B3A24",
    ring: "#FFC971",
    foreground: "#13181D",
  },
  "rose-dark": {
    primary: "#FF9AC8",
    soft: "#4B3746",
    ring: "#FF9AC8",
    foreground: "#13181D",
  },
  "ink-gray-dark": {
    primary: "#C0CEDD",
    soft: "#384149",
    ring: "#C0CEDD",
    foreground: "#13181D",
  },
} as const;

function whiteAccentSwatch(accent: string) {
  return `linear-gradient(90deg, #FFFFFF 56%, ${accent} 56%)`;
}

function darkAccentSwatch(accent: string) {
  return `linear-gradient(90deg, #15181E 56%, ${accent} 56%)`;
}

// Retain each theme identity and its navigation tint; workspace surface ramps are shared.
const PALETTES: Record<
  Exclude<DarkTheme, "dark" | "slate" | "apple-neutral-dark">,
  Palette
> = {
  "teal-dark": {
    bg: "#142724",
    rail: "#1C3430",
    border: "#3A5850",
    fg: "#F5F4F3",
    secondary: "#C1C5C9",
    muted: "#29453F",
  },
  "indigo-dark": {
    bg: "#20223B",
    rail: "#2B2E4E",
    border: "#4A4D70",
    fg: "#F5F4F3",
    secondary: "#C1C5C9",
    muted: "#383B61",
  },
  "amber-dark": {
    bg: "#2C2317",
    rail: "#3B2E1C",
    border: "#635039",
    fg: "#F5F4F3",
    secondary: "#C1C5C9",
    muted: "#4B3A24",
  },
  "rose-dark": {
    bg: "#2D2028",
    rail: "#3B2936",
    border: "#62505C",
    fg: "#F5F4F3",
    secondary: "#C1C5C9",
    muted: "#4B3746",
  },
  "ink-gray-dark": {
    bg: "#202428",
    rail: "#2B3137",
    border: "#4C5965",
    fg: "#F5F4F3",
    secondary: "#C1C5C9",
    muted: "#384149",
  },
  "warm-graphite": {
    bg: "#251F1D",
    rail: "#302724",
    border: "#51413A",
    fg: "#F2E8E1",
    secondary: "#C8B3A6",
    muted: "#3A2E2A",
  },
  "deep-ocean": {
    bg: "#102234",
    rail: "#172E43",
    border: "#304C66",
    fg: "#EDF4FB",
    secondary: "#ACBED1",
    muted: "#213B54",
  },
  "smoked-violet": {
    bg: "#251D2E",
    rail: "#30243C",
    border: "#533E61",
    fg: "#F1E8FA",
    secondary: "#C7B3D5",
    muted: "#3B2D48",
  },
};

export const THEME_SWATCHES: Record<PaletteTheme, string> = {
  "apple-neutral-light": "linear-gradient(90deg, #EFF0F1 56%, #41454A 56%)",
  "apple-neutral-dark": "linear-gradient(90deg, #242628 56%, #D4D7DA 56%)",
  light: whiteAccentSwatch("#B2243A"),
  dark: "#0A0A0A",
  slate: "#1C2128",
  "warm-paper": whiteAccentSwatch(LIGHT_ACCENTS["warm-paper"].primary),
  "mist-blue": whiteAccentSwatch(LIGHT_ACCENTS["mist-blue"].primary),
  sage: whiteAccentSwatch(LIGHT_ACCENTS.sage.primary),
  "soft-lavender": whiteAccentSwatch(LIGHT_ACCENTS["soft-lavender"].primary),
  "warm-graphite": darkAccentSwatch(
    NEW_VARIANT_ACCENTS["warm-graphite"].primary,
  ),
  "deep-ocean": darkAccentSwatch(NEW_VARIANT_ACCENTS["deep-ocean"].primary),
  "smoked-violet": darkAccentSwatch(
    NEW_VARIANT_ACCENTS["smoked-violet"].primary,
  ),
  teal: whiteAccentSwatch(LIGHT_ACCENTS["teal"].primary),
  "teal-dark": darkAccentSwatch(NEW_VARIANT_ACCENTS["teal-dark"].primary),
  indigo: whiteAccentSwatch(LIGHT_ACCENTS["indigo"].primary),
  "indigo-dark": darkAccentSwatch(NEW_VARIANT_ACCENTS["indigo-dark"].primary),
  amber: whiteAccentSwatch(LIGHT_ACCENTS["amber"].primary),
  "amber-dark": darkAccentSwatch(NEW_VARIANT_ACCENTS["amber-dark"].primary),
  rose: whiteAccentSwatch(LIGHT_ACCENTS["rose"].primary),
  "rose-dark": darkAccentSwatch(NEW_VARIANT_ACCENTS["rose-dark"].primary),
  "ink-gray": whiteAccentSwatch(LIGHT_ACCENTS["ink-gray"].primary),
  "ink-gray-dark": darkAccentSwatch(
    NEW_VARIANT_ACCENTS["ink-gray-dark"].primary,
  ),
};

export function isLight(value: unknown): value is LightTheme {
  return (LIGHT_THEMES as readonly unknown[]).includes(value);
}
export function isDark(value: unknown): value is DarkTheme {
  return (DARK_THEMES as readonly unknown[]).includes(value);
}

/** Accept retired built-in IDs only at the preference/read boundary. */
export function migrateLegacyTheme(value: unknown): unknown {
  return typeof value === "string" &&
    Object.hasOwn(LEGACY_WHITE_WORKSPACE_BASE, value)
    ? LEGACY_WHITE_WORKSPACE_BASE[value as LegacyWhiteWorkspaceTheme]
    : value;
}

export function normalizeThemePreferences(input: {
  theme?: unknown;
  lightTheme?: unknown;
  darkTheme?: unknown;
}): ThemePreferences {
  const explicit = migrateLegacyTheme(input.theme);
  const rememberedLight = migrateLegacyTheme(input.lightTheme);
  const theme = isLight(explicit) || isDark(explicit) ? explicit : "system";
  return {
    theme,
    lightTheme: isLight(theme)
      ? theme
      : isLight(rememberedLight)
        ? rememberedLight
        : DEFAULT_LIGHT_THEME,
    darkTheme: isDark(theme)
      ? theme
      : isDark(input.darkTheme)
        ? input.darkTheme
        : DEFAULT_DARK_THEME,
  };
}

function resolveTheme(input: ThemePreferences, systemDark: boolean) {
  const preferences = normalizeThemePreferences(input);
  const resolved =
    preferences.theme === "system"
      ? systemDark
        ? preferences.darkTheme
        : preferences.lightTheme
      : preferences.theme;
  const darkAccent =
    isDark(resolved) &&
    resolved !== "dark" &&
    resolved !== "slate" &&
    resolved !== "apple-neutral-dark";
  const railTint = darkAccent
    ? PALETTES[
        resolved as Exclude<DarkTheme, "dark" | "slate" | "apple-neutral-dark">
      ].rail
    : undefined;
  // Preserve the remaining light/dark surface ramps and accent identities.
  const accentTheme = resolved;
  const accent = Object.hasOwn(NEW_VARIANT_ACCENTS, accentTheme)
    ? NEW_VARIANT_ACCENTS[accentTheme as keyof typeof NEW_VARIANT_ACCENTS]
    : Object.hasOwn(LIGHT_ACCENTS, accentTheme)
      ? {
          ...LIGHT_ACCENTS[accentTheme as keyof typeof LIGHT_ACCENTS],
          foreground: "#FFFFFF",
        }
      : null;
  const accentTokens = {
    "--primary": accent?.primary,
    "--primary-foreground": accent?.foreground,
    "--accent": accent?.soft,
    "--ring": accent?.ring,
    "--sidebar-primary": accent?.primary,
    "--sidebar-primary-foreground": accent?.foreground,
    "--sidebar-accent": accent?.soft,
    "--sidebar-ring": accent?.ring,
  };
  return {
    resolved,
    dark: isDark(resolved),
    slate: resolved === "slate",
    darkAccent,
    railTint,
    accentTokens,
  };
}

// These built-in catalog values are shared by every existing host consumer.
for (const resource of [
  COLOR_LIGHT_THEMES,
  LIGHT_THEMES,
  DARK_THEMES,
  THEME_ORDER,
  THEME_LABELS,
  THEME_SWATCHES,
])
  Object.freeze(resource);

export const hostThemeResources = Object.freeze({
  id: "ge.appearance.themes",
  authority: "host-fixed-bundled-resource" as const,
  contributes: Object.freeze([
    "appearance.themeCatalog",
    "appearance.themeTokens",
  ] as const),
  order: THEME_ORDER,
  labels: THEME_LABELS,
  swatches: THEME_SWATCHES,
  groups: Object.freeze([
    Object.freeze({ label: "Light themes", themes: COLOR_LIGHT_THEMES }),
    Object.freeze({ label: "Dark themes", themes: DARK_THEMES }),
  ] as const),
  resolve: resolveTheme,
});
