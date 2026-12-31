export interface ThemeResource {
  resourceVersion: 1;
  id: string;
  title: string;
  mode: "light" | "dark";
  tokens: { primary: string; primaryForeground: string; accent: string; ring: string };
}
/** Pure strict decoder for canonical hexadecimal, accessible host-base accent resources. */
export function decodeThemeResource(value: unknown): Readonly<ThemeResource> | null;
