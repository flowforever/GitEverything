import {
  ArrowRightIcon,
  ArrowSquareOutIcon,
  CheckCircleIcon,
  SparkleIcon,
} from "@phosphor-icons/react";
import { getVersion } from "@tauri-apps/api/app";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { appDisplayName } from "@/lib/app-display-name";
import { recordDiagnostic } from "@/lib/diagnostics";
import {
  useModalGateOpen,
  useModalGateRegistration,
} from "@/lib/hotkeys/modal-gate";
import { useT } from "@/lib/i18n/runtime";
import { useSettings } from "@/lib/settings/queries";
import {
  loadReleaseHistory,
  RELEASES_PAGE,
  type ReleaseNote,
} from "./release-history";
import {
  completeHistory,
  pendingForRun,
  sameRange,
  type VersionRange,
  type WhatsNewState,
} from "./whats-new-state";
import {
  acknowledgeWhatsNew,
  recordWhatsNewLaunch,
  saveCompleteWhatsNew,
} from "./whats-new-store";

export const WHATS_NEW_EVENT = "ge-show-whats-new";
export function showWhatsNew() {
  window.dispatchEvent(new Event(WHATS_NEW_EVENT));
}

type NotesResult =
  | { status: "loading" }
  | { status: "complete" | "partial"; notes: ReleaseNote[] }
  | { status: "failed" };

/** Render release content as text only; no remote images, HTML, scripts or links
 * are interpreted. Keep installation and signing headings as published. */
export function groupNotes(body: string) {
  const groups: { heading: string; entries: string[] }[] = [];
  let heading = "";
  let entries: string[] = [];
  function flush() {
    if (entries.length) groups.push({ heading, entries });
    entries = [];
  }
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^# GitEverything \d/.test(line)) continue;
    if (/^#{1,6}\s/.test(line)) {
      flush();
      heading = line.replace(/^#{1,6}\s+/, "");
    } else if (/^[-*•]\s/.test(line)) {
      entries.push(line.replace(/^[-*•]\s+/, ""));
    } else if (entries.length) {
      entries[entries.length - 1] += ` ${line}`;
    } else entries.push(line);
  }
  flush();
  return groups;
}

function NoteEntry({ text }: { text: string }) {
  const titled = /^\*\*(.+?)\*\*\s*(.*)$/.exec(text);
  return (
    <p className="text-xs/relaxed text-muted-foreground">
      {titled ? (
        <>
          <strong className="font-semibold text-foreground">{titled[1]}</strong>{" "}
          {titled[2]}
        </>
      ) : (
        text
      )}
    </p>
  );
}

function ReleaseNotes({ notes }: { notes: ReleaseNote[] }) {
  const t = useT();
  return notes.map(({ version, body }) => (
    <article
      key={version}
      className="space-y-3 border-border/60 border-b py-4 last:border-b-0"
    >
      {notes.length > 1 && (
        <h3 className="font-semibold text-sm">v{version}</h3>
      )}
      {groupNotes(body).map(({ heading, entries }, index) => (
        <section key={`${heading}-${index}`} className="space-y-1.5">
          {heading && (
            <h4 className="flex items-center gap-2 font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
              <span
                aria-hidden
                className={`size-1.5 rounded-full ${heading === "Added" ? "bg-success" : heading === "Changed" ? "bg-warning" : "bg-muted-foreground"}`}
              />
              {heading === "Added" ||
              heading === "Changed" ||
              heading === "Fixed"
                ? t(heading === "Changed" ? "Improved" : heading)
                : heading}
            </h4>
          )}
          <div className="divide-y divide-border/40 pl-3">
            {entries.map((entry, i) => (
              <div key={`${i}-${entry}`} className="py-2">
                <NoteEntry text={entry} />
              </div>
            ))}
          </div>
        </section>
      ))}
      {!body.trim() && (
        <p className="text-xs text-muted-foreground">
          {t("No notes were published for this version.")}
        </p>
      )}
    </article>
  ));
}

/** Stable main-window launch only, not updater's pre-install offered version. */
export function WhatsNew() {
  const t = useT();
  const settings = useSettings();
  const [state, setState] = useState<WhatsNewState | null>(null);
  const [range, setRange] = useState<VersionRange | null>(null);
  const [open, setOpen] = useState(false);
  const [fetchedResult, setResult] = useState<NotesResult>({
    status: "loading",
  });
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [autoShown, setAutoShown] = useState(false);
  const launch = useRef<Promise<WhatsNewState> | null>(null);
  const installedVersion = useRef<Promise<string | null> | null>(null);
  const modalGate = useModalGateOpen();
  useModalGateRegistration(open);
  const enabled = appDisplayName === "GitEverything" && isTauri();
  const legacy = settings.data?.lastSeenVersion;

  useEffect(() => {
    if (legacy === undefined) return;
    // Retain the installed-version read in all app distributions, but only
    // stable native GitEverything may persist or fetch release history.
    installedVersion.current ??= getVersion().catch(() => null);
    if (!enabled) return;
    launch.current ??= installedVersion.current.then((current) => {
      if (!current) throw new Error("Installed version unavailable");
      return recordWhatsNewLaunch(current, legacy);
    });
    let active = true;
    void launch.current
      .then((next) => {
        if (active) setState(next);
      })
      .catch(() => {
        if (active) recordDiagnostic("whats_new_store_failed");
      });
    return () => {
      active = false;
    };
  }, [enabled, legacy]);

  useEffect(() => {
    if (!state || autoShown || modalGate || open) return;
    const pending = pendingForRun(state);
    if (!pending) return;
    // Some older modals don't register with the hotkey gate; defer until every
    // active body-level dialog is gone instead of stealing a draft's focus.
    let opened = false;
    const tryOpen = () => {
      if (opened) return;
      if (
        document.querySelector(
          '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]',
        )
      )
        return;
      opened = true;
      setAutoShown(true);
      setRange(pending);
      setResult({ status: "loading" });
      setOpen(true);
      recordDiagnostic("whats_new_opened");
    };
    const observer = new MutationObserver(tryOpen);
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      childList: true,
    });
    tryOpen();
    return () => observer.disconnect();
  }, [state, autoShown, modalGate, open]);

  useEffect(() => {
    if (!enabled) return;
    const manual = () => {
      const next = state
        ? (pendingForRun(state) ??
          (state.lastAcknowledgedRange?.to === state.lastRunVersion
            ? state.lastAcknowledgedRange
            : null))
        : null;
      if (!next) {
        void openUrl(RELEASES_PAGE).catch(() =>
          recordDiagnostic("whats_new_open_failed"),
        );
        return;
      }
      if (modalGate || open) return;
      setAutoShown(true);
      setRange(next);
      setResult({ status: "loading" });
      setOpen(true);
      recordDiagnostic("whats_new_opened");
    };
    window.addEventListener(WHATS_NEW_EVENT, manual);
    return () => window.removeEventListener(WHATS_NEW_EVENT, manual);
  }, [enabled, state, modalGate, open]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: explicit retry attempt is the request identity
  useEffect(() => {
    if (!open || !range) return;
    if (state?.cached && sameRange(state.cached, range)) return;
    const controller = new AbortController();
    const deadline = setTimeout(
      () =>
        controller.abort(
          new DOMException("Release notes deadline", "TimeoutError"),
        ),
      15_000,
    );
    let active = true;
    void loadReleaseHistory(range.from, range.to, controller.signal)
      .then(async (history) => {
        if (!active) return;
        const complete = completeHistory(range, history);
        if (!complete) {
          setResult({ status: "partial", notes: history.notes });
          recordDiagnostic("whats_new_incomplete");
          return;
        }
        const committed = await saveCompleteWhatsNew(complete);
        if (!active) return;
        if (!committed.cached || !sameRange(committed.cached, range)) {
          setResult({ status: "partial", notes: history.notes });
          recordDiagnostic("whats_new_incomplete");
          return;
        }
        setState(committed);
        setResult({ status: "complete", notes: complete.notes });
      })
      .catch(() => {
        if (active) {
          setResult({ status: "failed" });
          recordDiagnostic("whats_new_incomplete");
        }
      })
      .finally(() => clearTimeout(deadline));
    return () => {
      active = false;
      clearTimeout(deadline);
      controller.abort();
    };
    // A new cache for the exact range ends fetching. Reopening otherwise retries.
  }, [open, range, attempt, state?.cached]);

  // Cached history is a derived value for the exact current version range,
  // never an open-transition state reset.
  const result: NotesResult =
    range && state?.cached && sameRange(state.cached, range)
      ? { status: "complete", notes: state.cached.notes }
      : fetchedResult;

  async function dismiss() {
    if (!range || saving) return;
    if (
      result.status !== "complete" ||
      !state ||
      !sameRange(pendingForRun(state), range)
    ) {
      setOpen(false);
      return;
    }
    setSaving(true);
    setSaveFailed(false);
    recordDiagnostic("whats_new_acknowledge_started");
    try {
      const committed = await acknowledgeWhatsNew(range);
      if (
        committed.acknowledgedVersion !== range.to ||
        sameRange(committed.pending, range)
      )
        throw new Error("Update history changed");
      setState(committed);
      recordDiagnostic("whats_new_acknowledged");
      setOpen(false);
    } catch {
      setSaveFailed(true);
      recordDiagnostic("whats_new_store_failed");
    } finally {
      setSaving(false);
    }
  }

  if (!range) return null;
  const incomplete = result.status === "partial" || result.status === "failed";
  const notes =
    result.status === "complete" || result.status === "partial"
      ? result.notes
      : [];
  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (!next) {
          if (details.reason === "outside-press") {
            details.cancel();
            return;
          }
          void dismiss();
        }
      }}
    >
      <DialogContent
        overlayClassName="bg-black/35 supports-backdrop-filter:backdrop-blur-none"
        className="flex max-h-[min(48rem,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden rounded-[var(--ge-rail-radius)] bg-popover p-0 shadow-xl sm:max-w-[680px]"
      >
        <div className="border-border/70 border-b bg-linear-to-br from-primary/[.045] to-transparent px-6 pt-6 pb-4">
          <div className="flex items-center gap-3">
            <div className="grid size-11 shrink-0 place-items-center rounded-[var(--ge-panel-radius)] bg-primary/10 text-primary ring-1 ring-primary/15">
              <SparkleIcon size={25} />
            </div>
            <div>
              <div className="font-semibold text-primary text-xs">
                GitEverything
              </div>
              <DialogTitle className="pr-8 text-2xl tracking-tight">
                {t("What's New")}
              </DialogTitle>
            </div>
          </div>
          <DialogDescription className="mt-3 text-sm">
            {t("Here’s what changed since your last installed version.")}
          </DialogDescription>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs tabular-nums">
            <span className="rounded-md bg-muted px-2 py-1 text-muted-foreground">
              {range.from}
            </span>
            <ArrowRightIcon aria-hidden />
            <span className="rounded-md bg-primary/10 px-2 py-1 font-semibold text-primary">
              {range.to}
            </span>
            <span className="ml-auto flex items-center gap-1.5 font-medium text-success">
              <CheckCircleIcon />
              {t("Update installed")}
            </span>
          </div>
        </div>
        <div
          role="region"
          aria-label={t("Release notes by version")}
          tabIndex={0}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-1"
        >
          {result.status === "loading" && (
            <p role="status" className="py-8 text-sm text-muted-foreground">
              {t("Loading release notes…")}
            </p>
          )}
          {incomplete && (
            <div
              role="status"
              className="my-3 space-y-2 rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs"
            >
              <p>
                {t(
                  "The full update history is unavailable. These updates have not been marked as read.",
                )}
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setAttempt((n) => n + 1);
                  setResult({ status: "loading" });
                }}
              >
                {t("Retry loading release notes")}
              </Button>
            </div>
          )}
          <ReleaseNotes notes={notes} />
          {saveFailed && (
            <p role="alert" className="py-2 text-xs text-destructive">
              {t("Could not save update history. Try again.")}
            </p>
          )}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-border/70 border-t bg-muted/25 px-6 py-3">
          <div className="flex flex-col items-start gap-1">
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-sm font-medium text-primary text-xs hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              onClick={() =>
                void openUrl(RELEASES_PAGE).catch(() =>
                  recordDiagnostic("whats_new_open_failed"),
                )
              }
            >
              {t("View full release notes")}
              <ArrowSquareOutIcon aria-hidden />
            </button>
            <span className="text-muted-foreground text-[11px]">
              {t("Available anytime in Settings → About")}
            </span>
          </div>
          <Button disabled={saving} onClick={() => void dismiss()}>
            {t(result.status === "complete" ? "Continue" : "Later")}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
