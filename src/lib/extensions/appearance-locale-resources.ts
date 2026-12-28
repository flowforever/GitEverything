import { zhCN } from "@/lib/i18n/zh-CN";

export const LANGUAGE_PREFERENCES = Object.freeze([
  "system",
  "en",
  "zh-CN",
] as const);
export type LanguagePreference = (typeof LANGUAGE_PREFERENCES)[number];
export type UiLanguage = Exclude<LanguagePreference, "system">;

export function isLanguagePreference(
  value: unknown,
): value is LanguagePreference {
  return LANGUAGE_PREFERENCES.some((item) => item === value);
}

/** Only Simplified Chinese is offered. An unsupported system locale falls back
 * to English; users can still choose Simplified Chinese explicitly. */
export function resolveLanguage(
  preference: LanguagePreference,
  systemLanguage: string,
): UiLanguage {
  if (preference !== "system") return preference;
  return /^zh(?:$|-(?:hans(?:-|$)|cn(?:-|$)|sg(?:-|$)))/i.test(systemLanguage)
    ? "zh-CN"
    : "en";
}
type Dictionary = Partial<Record<string, string>>;
const source: Readonly<Dictionary> = Object.freeze(
  Object.assign(Object.create(null), zhCN),
);
export function translate(language: UiLanguage, english: string): string {
  return language === "zh-CN" ? (source[english] ?? english) : english;
}

/** Fixed bundled UI strings and selection metadata. No external runtime,
 * dictionary override, URL, HTML or user-content translation authority. */
export const hostLocaleResources = Object.freeze({
  id: "ge.appearance.locale",
  authority: "host-fixed-bundled-resource" as const,
  contributes: Object.freeze([
    "appearance.interfaceLanguages",
    "appearance.uiDictionary",
  ] as const),
  preferences: LANGUAGE_PREFERENCES,
  labels: Object.freeze({
    system: "System",
    en: "English",
    "zh-CN": "简体中文",
  }),
  resolve: resolveLanguage,
  translate,
});
