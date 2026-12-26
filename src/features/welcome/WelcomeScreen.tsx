import {
  BookOpenIcon,
  CompassIcon,
  DotsThreeIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  GearIcon,
  GitForkIcon,
} from "@phosphor-icons/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { WorkspaceToolbar } from "@/components/workspace-toolbar";
import { formatBinding } from "@/lib/hotkeys/binding";
import { dispatchAction, useEffectiveBindings } from "@/lib/hotkeys/hotkeys";
import { useLanguage, useT } from "@/lib/i18n/runtime";
import { useSettings } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { toastErrorWithNote } from "@/lib/toast";
import { RecentRepoList } from "./RecentRepoList";
import { RecentWorktreesPanel } from "./RecentWorktreesPanel";
import { RepositoryAutoScan } from "./RepositoryAutoScan";
import "./repositories-workbench.css";

const ACTIONS = [
  {
    id: "add-local-repository",
    label: "Open repository",
    icon: FolderOpenIcon,
    variant: "default",
  },
  {
    id: "clone-repository",
    label: "Clone",
    icon: GitForkIcon,
    variant: "outline",
  },
  {
    id: "new-repository",
    label: "Create",
    icon: FolderPlusIcon,
    variant: "outline",
  },
] as const;

export function WelcomeScreen({
  titlebarHost,
}: {
  titlebarHost?: HTMLElement | null;
} = {}) {
  const [searchHost, setSearchHost] = useState<HTMLDivElement | null>(null);
  const t = useT();
  const openSettings = useUiStore((s) => s.openSettings);
  const openHelp = useUiStore((s) => s.openHelp);
  const language = useLanguage();
  const openExplore = useUiStore((s) => s.openExplore);
  const settings = useSettings();
  const bindings = useEffectiveBindings();

  function openOnlineGuide() {
    const suffix = language === "zh-CN" ? "" : "en/";
    void openUrl(`https://flowforever.github.io/GitEverything/${suffix}`).catch(
      (error) => toastErrorWithNote(error, t("Couldn't open the user guide")),
    );
  }

  return (
    <div className="repositories-workbench flex min-h-0 flex-1 flex-col">
      <ScrollArea className="repositories-outer min-h-0 flex-1 overflow-hidden">
        <main className="repositories-frame">
          <header className={titlebarHost ? "contents" : "repositories-header"}>
            <h1 className="sr-only">{t("Repositories")}</h1>
            <WorkspaceToolbar host={titlebarHost}>
              <div
                className="repositories-actions"
                role="group"
                aria-label="Repository actions"
              >
                {ACTIONS.map(({ id, label, icon: Icon, variant }) => {
                  const binding = bindings.get(id);
                  return (
                    <Button
                      key={id}
                      variant={variant}
                      size="sm"
                      className="repositories-action"
                      title={
                        binding ? `${label} (${formatBinding(binding)})` : label
                      }
                      onClick={() => dispatchAction(id)}
                    >
                      <Icon aria-hidden />
                      {label}
                    </Button>
                  );
                })}
                <RepositoryAutoScan />
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="More repository actions"
                      />
                    }
                  >
                    <DotsThreeIcon aria-hidden weight="bold" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={openExplore}>
                      <CompassIcon aria-hidden />
                      {t("Explore repositories")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => openSettings()}>
                      <GearIcon aria-hidden />
                      {t("Settings")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={openHelp}>
                      <BookOpenIcon aria-hidden />
                      {t("User guide")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={openOnlineGuide}>
                      <BookOpenIcon aria-hidden />
                      {t("Online manual")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                {titlebarHost && (
                  <div
                    ref={setSearchHost}
                    className="repositories-titlebar-search-host"
                  />
                )}
              </div>
            </WorkspaceToolbar>
          </header>
          <div
            className="repositories-layout"
            data-workspace-toolbar-align=""
            aria-busy={settings.isPending}
          >
            {!settings.isPending && (
              <RecentRepoList
                titlebarSearchHost={titlebarHost ? searchHost : null}
              />
            )}
            <aside
              className="repositories-side"
              aria-label={t("Worktree shortcuts")}
            >
              <RecentWorktreesPanel />
              <p className="repositories-drop-note">
                <FolderOpenIcon aria-hidden className="size-3.5" />
                Drop a repository folder to open it.
              </p>
            </aside>
          </div>
        </main>
      </ScrollArea>
    </div>
  );
}
