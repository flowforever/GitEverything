import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ConfirmDialogHost } from "@/components/confirm-dialog-host";
import { Spinner } from "@/components/ui/spinner";
import { ActivityDock } from "@/features/activity/ActivityDock";
import { DiffHistoryHost } from "@/features/history/DiffHistoryHost";
import { RepositoryView } from "@/features/repository/RepositoryView";
import { DetachedWindowChrome } from "@/features/review-windows/DetachedWindowChrome";
import { recordDiagnostic } from "@/lib/diagnostics";
import { useCloseReviewTabAction } from "@/lib/hotkeys/close-review-tab";
import { useHotkeyAction, useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { useModalGateOpen } from "@/lib/hotkeys/modal-gate";
import { useT } from "@/lib/i18n/runtime";
import { hasParkedWrites } from "@/lib/parked-writes";
import { queryClient } from "@/lib/query-client";
import { serializedMirror } from "@/lib/serialized-mirror";
import { settingsKeys } from "@/lib/settings/queries";
import { isRepoTab, useUiStore } from "@/lib/stores/ui";
import { repositoryDocumentId } from "@/lib/stores/work-documents";
import { toastError } from "@/lib/toast";
import { scopeRepoWindow } from "./ownership";
import {
  captureRepoWindow,
  landRepoWindow,
  type RepoWindowSnapshot,
  readRepoReloadSnapshot,
  writeRepoReloadSnapshot,
} from "./snapshot";
import {
  repoWindowWritesInProgress,
  validateRepoSnapshot,
} from "./useRepoWindows";

type RepoBoot = {
  snapshot: RepoWindowSnapshot;
  phase: "starting" | "active" | "returning";
};

const mirrorParked = serializedMirror((parked: boolean) =>
  invoke<void>("repo_window_set_parked", { parked }),
);

export function DetachedRepoWindow() {
  const t = useT();
  const [toolbarHost, setToolbarHost] = useState<HTMLDivElement | null>(null);
  const [initial, setInitial] = useState<RepoWindowSnapshot | null>(null);
  const [active, setActive] = useState(false);
  const [moving, setMoving] = useState(false);
  const [bootError, setBootError] = useState(false);
  const resolving = useRef(false);
  const modal = useModalGateOpen();
  const id = initial && repositoryDocumentId(initial.document);
  const applied = useUiStore(
    (state) => state.workDocuments.activeId === id && id !== null,
  );
  useHotkeysListener();
  useHotkeyAction(
    "toggle-notifications",
    () => useUiStore.getState().toggleActivity(),
    !modal && !moving,
  );

  const dock = useCallback(async () => {
    if (!active || !id || resolving.current || modal) return;
    recordDiagnostic("detached_repo_dock_started");
    if (repoWindowWritesInProgress(id)) {
      recordDiagnostic("detached_repo_dock_failed");
      toastError(
        new Error(
          "Finish the pending repository action before moving the window.",
        ),
      );
      return;
    }
    const snapshot = captureRepoWindow(id);
    if (!snapshot) {
      recordDiagnostic("detached_repo_dock_failed");
      return;
    }
    resolving.current = true;
    flushSync(() => setMoving(true));
    try {
      await invoke("repo_window_return", { snapshot });
      recordDiagnostic("detached_repo_dock_requested");
    } catch (error) {
      recordDiagnostic("detached_repo_dock_failed");
      resolving.current = false;
      setMoving(false);
      toastError(error);
    }
  }, [active, id, modal]);

  useCloseReviewTabAction(active ? () => void dock() : null, !modal && !moving);

  const dockRef = useRef(dock);
  dockRef.current = dock;

  useEffect(() => {
    let live = true;
    let clearScope: (() => void) | undefined;
    const current = getCurrentWindow();
    const registrations = [
      listen<string>("repo-window-activated", ({ payload }) => {
        if (live && payload === current.label) setActive(true);
      }),
      listen<string>("repo-window-focus-tab", ({ payload }) => {
        if (live && !resolving.current && isRepoTab(payload))
          useUiStore.getState().setRepoTab(payload);
      }),
      listen<string>("repo-window-return-cancelled", ({ payload }) => {
        if (!live || payload !== current.label) return;
        resolving.current = false;
        setMoving(false);
        recordDiagnostic("detached_repo_dock_cancelled");
      }),
      listen("repo-window-close-requested", () => {
        if (live) void dockRef.current();
      }),
      current.onFocusChanged(({ payload }) => {
        if (payload)
          void queryClient.invalidateQueries({
            queryKey: settingsKeys.settings,
          });
      }),
    ];
    void Promise.all(registrations)
      .then(async () => {
        if (!live) return;
        const boot = await invoke<RepoBoot>("repo_window_boot");
        const checkout = repositoryDocumentId(boot.snapshot.document);
        const plan =
          boot.phase === "active"
            ? (readRepoReloadSnapshot(current.label, checkout) ?? boot.snapshot)
            : boot.snapshot;
        const info = await validateRepoSnapshot(plan);
        if (!live) return;
        clearScope = scopeRepoWindow(repositoryDocumentId(plan.document));
        setInitial(plan);
        landRepoWindow(plan, info, {
          stillValid: () => live,
          onApplied: () => {
            if (!live) return;
            if (boot.phase === "starting") {
              void invoke("repo_window_ready").catch(() => setBootError(true));
            } else {
              resolving.current = boot.phase === "returning";
              setMoving(resolving.current);
              setActive(true);
            }
          },
        });
      })
      .catch(() => {
        if (live) setBootError(true);
      });
    return () => {
      live = false;
      clearScope?.();
      for (const pending of registrations)
        void pending.then((off) => off()).catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (!active || moving || !id) return;
    const label = getCurrentWindow().label;
    const save = () => {
      const snapshot = captureRepoWindow(id);
      if (snapshot) writeRepoReloadSnapshot(label, snapshot);
    };
    save();
    const unsubscribe = useUiStore.subscribe((state, previous) => {
      if (state !== previous) save();
    });
    return unsubscribe;
  }, [active, id, moving]);

  useEffect(() => {
    if (!active) return;
    mirrorParked(hasParkedWrites());
    return queryClient
      .getMutationCache()
      .subscribe(() => mirrorParked(hasParkedWrites()));
  }, [active]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <DetachedWindowChrome
        onToolbarHost={setToolbarHost}
        disabled={!active || moving || modal}
        inert={moving}
        onDock={() => void dock()}
        activity={<ActivityDock />}
      />
      {bootError ? (
        <p role="alert" className="p-6">
          {t("The repository could not open in this window.")}
        </p>
      ) : applied && active ? (
        <main className="flex min-h-0 flex-1 flex-col" inert={moving}>
          <RepositoryView titlebarHost={toolbarHost} />
        </main>
      ) : (
        <div className="grid flex-1 place-items-center">
          <Spinner />
        </div>
      )}
      <ConfirmDialogHost />
      <DiffHistoryHost />
    </div>
  );
}
