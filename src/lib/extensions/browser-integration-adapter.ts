import { invoke } from "@/lib/tauri/invoke";

/** Host-only built-in. This registry is not extensible from a manifest.
 * The Core native bridge remains the authority for registered browsers,
 * configured GitLab hosts, queue admission and native registrations. */
export const BROWSER_INTEGRATION_ID = "ge.browser-integration" as const;
export const BROWSER_INTEGRATION_CONTRIBUTION = Object.freeze({
  id: BROWSER_INTEGRATION_ID,
  contributes: Object.freeze([
    "settings.browserIntegration",
    "app.browserMrHandoff",
  ] as const),
  authority: "host-native-browser-bridge" as const,
});

export type Browser = "chrome" | "edge";
export type BrowserConfig = {
  chrome: boolean;
  edge: boolean;
  hosts: string[];
  automatic: boolean;
  background: boolean;
};
export type BrowserStatus = {
  supported: boolean;
  config: BrowserConfig;
  knownHosts: string[];
  chromeRegistered: boolean;
  edgeRegistered: boolean;
  chromeLastSeen: number | null;
  edgeLastSeen: number | null;
  updateAvailable: boolean;
};
export type InstallResult = {
  directory: string;
  settingsPage: string;
  browserOpened: boolean;
};
export type BrowserMr = { url: string; foreground: boolean };

type SettingsPatch = Partial<
  Pick<BrowserConfig, "hosts" | "automatic" | "background">
>;
export const browserIntegrationStatusKey = ["browser-integration"] as const;

function requireBuiltin(id: string) {
  if (id !== BROWSER_INTEGRATION_ID)
    throw new Error("Unsupported host browser integration");
}

function requireBrowser(browser: Browser) {
  if (browser !== "chrome" && browser !== "edge")
    throw new Error("Unsupported host browser");
}

// Settings can use only these existing explicit operations. The separate
// handoff surface can drain only native-approved requests; it cannot install
// or change settings. Discovering either contribution performs no operation.
const settings = Object.freeze({
  status: () => invoke<BrowserStatus>("browser_integration_status"),
  install(browser: Browser) {
    requireBrowser(browser);
    return invoke<InstallResult>("browser_integration_install", { browser });
  },
  remove(browser: Browser) {
    requireBrowser(browser);
    return invoke<BrowserStatus>("browser_integration_remove", { browser });
  },
  save(data: BrowserStatus, patch: SettingsPatch) {
    const next = { ...data.config, ...patch };
    const known = data.knownHosts.map((host) => host.toLowerCase());
    return invoke<BrowserStatus>("browser_integration_settings", {
      hosts: next.hosts.filter((host) => known.includes(host.toLowerCase())),
      automatic: next.automatic,
      background: next.background,
    });
  },
});
const handoff = Object.freeze({
  take: () => invoke<BrowserMr[]>("browser_integration_take"),
});

/** Internal Core access only, with separate fixed contribution surfaces.
 * No arbitrary IPC dispatch, callbacks, credentials or third-party activation.
 * Calling code owns explicit user intent, existing native event lifetime,
 * checkout proof, tab selection and diagnostics. */
export const hostBrowserIntegration = Object.freeze({
  settings(id: string) {
    requireBuiltin(id);
    return settings;
  },
  handoff(id: string) {
    requireBuiltin(id);
    return handoff;
  },
});
