import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import { useOpenRepoByPath } from "@/features/repository/useOpenRepoByPath";
import { recordDiagnostic } from "@/lib/diagnostics";
import { useLatestRef } from "@/lib/use-latest-ref";

/** Both OS entry points carry one explicitly selected checkout directory. */
export function useShellOpenFolder(enabled: boolean) {
  const openRef = useLatestRef(useOpenRepoByPath());
  useEffect(() => {
    if (!enabled || !isTauri()) return;
    let cancelled = false;
    async function drain() {
      if (cancelled) return;
      let path: string | null;
      try {
        path = await invoke<string | null>("take_shell_open_folder");
      } catch {
        recordDiagnostic("shell_folder_api_failed");
        return;
      }
      if (!path) return;
      // Once consumed, do not strand the request during a remount.
      recordDiagnostic("shell_folder_open_started");
      try {
        const requested = await openRef.current(path, "picker");
        recordDiagnostic(
          requested
            ? "shell_folder_open_requested"
            : "shell_folder_open_not_requested",
        );
      } catch {
        recordDiagnostic("shell_folder_open_failed");
      }
    }
    const subscription = listen("shell-open-folder", () => void drain());
    // Subscribe before the initial drain: a launch can arrive at any point.
    void subscription
      .then(drain)
      .catch(() => recordDiagnostic("shell_folder_api_failed"));
    return () => {
      cancelled = true;
      void subscription.then((off) => off()).catch(() => undefined);
    };
  }, [enabled]);
}
