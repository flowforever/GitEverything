import {
  type FormEvent,
  type RefObject,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { usePanelActive } from "@/components/panel-portal";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useCloseSettled } from "@/features/repository/publish-confirm";
import { useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { useUiStore } from "@/lib/stores/ui";
import { useLatestRef } from "@/lib/use-latest-ref";

import {
  findSharedViewport,
  type SharedViewportAccess,
  sameViewportRegistration,
} from "./viewport-shared-bridge";

type Side = "old" | "new";

/** Only exact numbers from the painted source side; no hunk index guesses and
 * no jumping to another file, parked pane, or incomplete line. */
export function findPaintedSourceLine(
  host: HTMLElement,
  side: Side,
  line: number,
) {
  if (!Number.isSafeInteger(line) || line < 1) return null;
  for (const marker of host.querySelectorAll<HTMLElement>(
    `[data-line-${side}-num="${line}"], .diff-line-${side}-num [data-line-num="${line}"]`,
  )) {
    const row = marker.closest<HTMLElement>("tr.diff-line[data-line]");
    if (
      row &&
      (row.dataset.state === "plain" || row.dataset.state === "diff") &&
      marker.closest("[data-gd-diff-row-focus]") === host &&
      !row.closest("[inert],[hidden]") &&
      !marker.closest("[hidden]")
    )
      return row;
  }
  return null;
}

/** Mounted by the real DiffColumns for both unified and split text views.
 * Only the focused live diff owns this keyboard action. */
export function DiffGoToLine({
  contentRef,
  identity,
}: {
  contentRef: RefObject<HTMLDivElement | null>;
  identity?: string;
}) {
  const panel = usePanelActive();
  const [focused, setFocused] = useState(false);
  const [openFor, setOpenFor] = useState<{
    identity?: string;
    host: HTMLElement;
    viewport?: SharedViewportAccess;
  } | null>(null);
  const [line, setLine] = useState("");
  const [side, setSide] = useState<Side>("new");
  const [error, setError] = useState("");
  const landing = useRef<HTMLElement | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const hostNow = () => {
    const host = contentRef.current;
    return panel &&
      host &&
      !host.closest("[inert],[hidden],[aria-hidden=true]") &&
      host.querySelector("tr.diff-line[data-line]")
      ? host
      : null;
  };
  const refresh = useEffectEvent(() => {
    const host = hostNow();
    setFocused(!!host && host.contains(document.activeElement));
  });
  useEffect(() => {
    document.addEventListener("focusin", refresh);
    refresh();
    return () => document.removeEventListener("focusin", refresh);
  }, []);
  useHotkeyAction(
    "diff-go-to-line",
    () => {
      const host = hostNow();
      if (!host || !host.contains(document.activeElement)) return;
      landing.current = null;
      setLine("");
      setError("");
      setSide(
        host.querySelector(
          "[data-line-new-num], .diff-line-new-num [data-line-num]",
        )
          ? "new"
          : "old",
      );
      setOpenFor({ identity, host, viewport: findSharedViewport(host) });
    },
    panel && focused && !openFor,
  );
  const open = !!openFor && openFor.identity === identity && panel;
  const closing = useCloseSettled(open);
  const popup = useRef<HTMLDivElement>(null);
  const live = useLatestRef({ panel, identity });
  function submit(event: FormEvent) {
    event.preventDefault();
    if (
      !openFor ||
      !open ||
      openFor.host !== contentRef.current ||
      !openFor.host.isConnected
    )
      return;
    const number = /^\d+$/.test(line.trim()) ? Number(line.trim()) : 0;
    if (openFor.viewport) {
      const captured = openFor.viewport;
      const current = sameViewportRegistration(captured);
      const receipt = current?.model.resolve(side, number);
      if (!current || !receipt) {
        setError(
          number > 0
            ? "Line is not in this displayed diff. Open Full file or expand hidden context and try again."
            : "Enter a positive whole line number.",
        );
        return;
      }
      const owner = openFor.host;
      const capturedIdentity = openFor.identity;
      const epoch = useUiStore.getState().interactionEpoch;
      landing.current = owner;
      setOpenFor(null);
      // aria-hidden can be removed before the Base UI closing animation
      // finishes. Revealing then lets the modal's later finalFocus replace
      // the exact physical row with the broad diff host. Wait for the real
      // popup completion and retain the original owner and generation.
      void closing.waitClosed().then(() => {
        const started = performance.now();
        const land = () => {
          const registered = sameViewportRegistration(captured);
          if (
            !registered ||
            performance.now() - started > 1000 ||
            landing.current !== owner ||
            contentRef.current !== owner ||
            !live.current.panel ||
            live.current.identity !== capturedIdentity ||
            useUiStore.getState().interactionEpoch !== epoch
          )
            return;
          if (popup.current?.isConnected) {
            requestAnimationFrame(land);
            return;
          }
          const focused = document.activeElement;
          if (focused !== document.body && !owner.contains(focused)) return;
          if (findSharedViewport(registered.host) === registered) {
            registered.reveal(receipt, true);
            return;
          }
          requestAnimationFrame(land);
        };
        requestAnimationFrame(land);
      });
      return;
    }
    const row = findPaintedSourceLine(openFor.host, side, number);
    if (!row) {
      setError(
        number > 0
          ? "Line is not in this displayed diff. Open Full file or expand hidden context and try again."
          : "Enter a positive whole line number.",
      );
      return;
    }
    row.tabIndex = -1;
    landing.current = row;
    setOpenFor(null);
    requestAnimationFrame(() => {
      if (row.isConnected && !row.closest("[inert],[hidden]"))
        row.scrollIntoView({ block: "center", inline: "nearest" });
    });
  }
  if (openFor && (!panel || openFor.identity !== identity)) setOpenFor(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setOpenFor(null);
      }}
      onOpenChangeComplete={closing.onOpenChangeComplete}
    >
      <DialogContent
        ref={popup}
        className="sm:max-w-sm"
        initialFocus={input}
        finalFocus={() => landing.current ?? contentRef.current}
      >
        <DialogTitle>Go to source line</DialogTitle>
        <DialogDescription>
          Jump to the exact line in the currently displayed file.
        </DialogDescription>
        <form className="grid gap-3" onSubmit={submit}>
          <label className="grid gap-1 text-xs">
            Line number
            <Input
              ref={input}
              inputMode="numeric"
              value={line}
              onChange={(e) => {
                setLine(e.target.value);
                setError("");
              }}
            />
          </label>
          <fieldset className="flex gap-4 text-xs">
            <legend className="mb-1">Source side</legend>
            {(["old", "new"] as const).map((value) => (
              <label key={value} className="flex gap-1 items-center">
                <input
                  type="radio"
                  checked={side === value}
                  onChange={() => {
                    setSide(value);
                    setError("");
                  }}
                />
                {value === "new" ? "After" : "Before"}
              </label>
            ))}
          </fieldset>
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <Button type="submit">Go to line</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
