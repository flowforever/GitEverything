import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import { useOpenRepoByPath } from "@/features/repository/useOpenRepoByPath";
import { useLatestRef } from "@/lib/use-latest-ref";

/** Both OS entry points carry one explicitly selected checkout directory. */
export function useShellOpenFolder(enabled: boolean) {
  const openRef = useLatestRef(useOpenRepoByPath());
  useEffect(() => {
    if (!enabled || !isTauri()) return;
    let cancelled = false;
    function drain() {
      if (cancelled) return;
      void invoke<string | null>("take_shell_open_folder")
        .then((path) => {
          // Once consumed, do not strand the request during a remount.
          if (path) return openRef.current(path, "picker");
        })
        .catch(() => undefined);
    }
    const subscription = listen("shell-open-folder", drain);
    // Subscribe before the initial drain: a launch can arrive at any point.
    void subscription.then(drain).catch(() => undefined);
    return () => {
      cancelled = true;
      void subscription.then((off) => off()).catch(() => undefined);
    };
  }, [enabled, openRef]);
}
