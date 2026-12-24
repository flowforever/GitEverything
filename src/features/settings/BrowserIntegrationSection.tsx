import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { writeClipboard } from "@/lib/clipboard";
import { recordDiagnostic } from "@/lib/diagnostics";
import { gitlabWorkHosts } from "@/lib/git/api/gitlab-work";
import { useT } from "@/lib/i18n/runtime";
import { invoke } from "@/lib/tauri/invoke";
import { SettingsGroup, SettingsRow } from "./SettingsLayout";

type Browser = "chrome" | "edge";
type BrowserConfig = {
  chrome: boolean;
  edge: boolean;
  hosts: string[];
  automatic: boolean;
  background: boolean;
};
type BrowserStatus = {
  supported: boolean;
  config: BrowserConfig;
  chromeRegistered: boolean;
  edgeRegistered: boolean;
  chromeLastSeen: number | null;
  edgeLastSeen: number | null;
  updateAvailable: boolean;
};
type InstallResult = {
  directory: string;
  settingsPage: string;
  browserOpened: boolean;
};

const statusKey = ["browser-integration"] as const;
async function loadStatus() {
  try {
    const status = await invoke<BrowserStatus>("browser_integration_status");
    recordDiagnostic("browser_status_loaded");
    return status;
  } catch (error) {
    recordDiagnostic("browser_status_failed");
    throw error;
  }
}

export function BrowserIntegrationSection() {
  const t = useT();
  const client = useQueryClient();
  const status = useQuery({
    queryKey: statusKey,
    networkMode: "always",
    queryFn: loadStatus,
    enabled: isTauri(),
    refetchOnWindowFocus: false,
  });
  const hosts = useQuery({
    queryKey: ["browser-integration-hosts"],
    networkMode: "always",
    queryFn: async () => {
      try {
        const result = await gitlabWorkHosts();
        recordDiagnostic("browser_hosts_api_loaded");
        return result;
      } catch (error) {
        recordDiagnostic("browser_hosts_api_failed");
        throw error;
      }
    },
    enabled: status.data?.supported === true,
  });
  const [pending, setPending] = useState(false);
  const [guide, setGuide] = useState<InstallResult | null>(null);
  const [message, setMessage] = useState("");
  const data = status.data;

  async function copy(value: string) {
    recordDiagnostic("browser_copy_started");
    try {
      await writeClipboard(value);
      setMessage(t("Copied"));
      recordDiagnostic("browser_copy_succeeded");
    } catch {
      setMessage(t("Could not copy to clipboard"));
      recordDiagnostic("browser_copy_failed");
    }
  }
  async function install(browser: Browser) {
    recordDiagnostic("browser_install_started");
    setPending(true);
    setMessage("");
    try {
      const result = await invoke<InstallResult>(
        "browser_integration_install",
        { browser },
      );
      setGuide(result);
      await status.refetch();
      recordDiagnostic("browser_install_succeeded");
      await copy(result.directory);
    } catch {
      setMessage(
        t(
          "Could not prepare browser integration. Check the application permissions.",
        ),
      );
      recordDiagnostic("browser_install_failed");
    } finally {
      setPending(false);
    }
  }
  async function remove(browser: Browser) {
    recordDiagnostic("browser_remove_started");
    setPending(true);
    setMessage("");
    try {
      const next = await invoke<BrowserStatus>("browser_integration_remove", {
        browser,
      });
      client.setQueryData(statusKey, next);
      setGuide(null);
      setMessage(
        t(
          "Native host disconnected. Remove the extension from your browser separately.",
        ),
      );
      recordDiagnostic("browser_remove_succeeded");
    } catch {
      setMessage(t("Could not remove the browser integration registration."));
      recordDiagnostic("browser_remove_failed");
      await status.refetch();
    } finally {
      setPending(false);
    }
  }
  async function save(
    patch: Partial<Pick<BrowserConfig, "hosts" | "automatic" | "background">>,
  ) {
    if (!data) return;
    recordDiagnostic("browser_settings_started");
    setPending(true);
    setMessage("");
    const next = { ...data.config, ...patch };
    const known = hosts.data?.map((host) => host.toLowerCase());
    next.hosts = next.hosts.filter((host) =>
      known?.includes(host.toLowerCase()),
    );
    try {
      const result = await invoke<BrowserStatus>(
        "browser_integration_settings",
        {
          hosts: next.hosts,
          automatic: next.automatic,
          background: next.background,
        },
      );
      client.setQueryData(statusKey, result);
      recordDiagnostic("browser_settings_succeeded");
    } catch {
      setMessage(t("Could not save browser integration settings."));
      recordDiagnostic("browser_settings_failed");
    } finally {
      setPending(false);
    }
  }

  if (!isTauri() || data?.supported === false) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("Browser integration is available on macOS and Windows.")}
      </p>
    );
  }
  if (!data) {
    return (
      <div className="space-y-2 text-sm">
        <p>
          {status.isError
            ? t("Could not load browser integration.")
            : t("Loading…")}
        </p>
        {status.isError && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void status.refetch()}
          >
            {t("Refresh")}
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        {t(
          "Open GitLab merge requests from your browser. The local extension needs no store account; the browser must allow Load unpacked.",
        )}
      </p>
      <SettingsGroup title={t("Browsers")}>
        {(["chrome", "edge"] as const).map((browser) => {
          const registered =
            browser === "chrome" ? data.chromeRegistered : data.edgeRegistered;
          const lastSeen =
            browser === "chrome" ? data.chromeLastSeen : data.edgeLastSeen;
          return (
            <SettingsRow
              key={browser}
              control={
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => void install(browser)}
                  >
                    {registered
                      ? data.updateAvailable
                        ? t("Update extension")
                        : t("Setup instructions")
                      : t("Install")}
                  </Button>
                  {data.config[browser] && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => void remove(browser)}
                    >
                      {t("Disconnect")}
                    </Button>
                  )}
                </div>
              }
            >
              <p className="font-medium text-foreground">
                {browser === "chrome" ? "Google Chrome" : "Microsoft Edge"}
              </p>
              <p>
                {!registered
                  ? t("Not installed")
                  : lastSeen
                    ? t("Native host contacted")
                    : t("Awaiting browser setup")}
              </p>
              {registered && lastSeen && (
                <p>{new Date(lastSeen * 1000).toLocaleString()}</p>
              )}
            </SettingsRow>
          );
        })}
        <SettingsRow
          control={
            <Button
              size="sm"
              variant="ghost"
              disabled={pending || status.isFetching}
              onClick={() => void status.refetch()}
            >
              {t("Refresh")}
            </Button>
          }
        >
          <p>
            {t(
              "Open the extension popup to verify the connection, then refresh here.",
            )}
          </p>
        </SettingsRow>
      </SettingsGroup>
      {guide && (
        <div className="space-y-2 rounded-lg border bg-muted/25 p-4 text-sm">
          <p className="font-medium">{t("Complete browser setup")}</p>
          <p>
            {guide.browserOpened
              ? t(
                  "In the browser extension page, enable Developer mode and select Load unpacked.",
                )
              : t(
                  "Open the browser extension page below, enable Developer mode and select Load unpacked.",
                )}
          </p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all text-xs">
              {guide.settingsPage}
            </code>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void copy(guide.settingsPage)}
            >
              {t("Copy")}
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all text-xs">
              {guide.directory}
            </code>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void copy(guide.directory)}
            >
              {t("Copy path")}
            </Button>
          </div>
          <p>
            {t(
              "Select this folder. On each GitLab site, open the extension popup and grant automatic sync only if you want it. After an update, reload the extension in the browser.",
            )}
          </p>
        </div>
      )}
      <SettingsGroup title={t("GitLab hosts")}>
        <SettingsRow
          control={
            <Button
              variant="ghost"
              size="sm"
              disabled={pending || hosts.isFetching}
              onClick={() => void hosts.refetch()}
            >
              {t("Refresh")}
            </Button>
          }
        >
          <p>
            {t(
              "Allow only configured GitLab hosts. The extension also requires permission for each site in the browser.",
            )}
          </p>
        </SettingsRow>
        {hosts.isError && (
          <p className="p-4 text-sm text-muted-foreground">
            {t("Could not load GitLab hosts.")}
          </p>
        )}
        {hosts.data?.length === 0 && (
          <p className="p-4 text-sm text-muted-foreground">
            {t("Connect GitLab in Settings → Accounts first.")}
          </p>
        )}
        {hosts.data?.map((host) => {
          const enabled = data.config.hosts.includes(host.toLowerCase());
          return (
            <SettingsRow
              key={host}
              control={
                <Switch
                  aria-label={host}
                  checked={enabled}
                  disabled={pending}
                  onCheckedChange={(checked) =>
                    void save({
                      hosts: checked
                        ? [...data.config.hosts, host]
                        : data.config.hosts.filter(
                            (h) => h.toLowerCase() !== host.toLowerCase(),
                          ),
                    })
                  }
                />
              }
            >
              <p className="break-all font-medium text-foreground">{host}</p>
            </SettingsRow>
          );
        })}
      </SettingsGroup>
      <SettingsGroup title={t("MR sync")}>
        <SettingsRow
          control={
            <Switch
              aria-label={t("Automatically open GitLab MRs")}
              checked={data.config.automatic}
              disabled={pending || !hosts.isSuccess}
              onCheckedChange={(automatic) => void save({ automatic })}
            />
          }
        >
          <p className="font-medium text-foreground">
            {t("Automatically open GitLab MRs")}
          </p>
          <p>
            {t(
              "Open a matching MR tab when visiting an authorized GitLab site.",
            )}
          </p>
        </SettingsRow>
        <SettingsRow
          control={
            <Switch
              aria-label={t("Open in background")}
              checked={data.config.background}
              disabled={pending || !hosts.isSuccess}
              onCheckedChange={(background) => void save({ background })}
            />
          }
        >
          <p className="font-medium text-foreground">
            {t("Open in background")}
          </p>
          <p>
            {t(
              "Keep your active GitEverything tab and browser focus unchanged for automatic sync.",
            )}
          </p>
        </SettingsRow>
      </SettingsGroup>
      {message && (
        <p role="status" className="text-sm text-muted-foreground">
          {message}
        </p>
      )}
    </div>
  );
}
