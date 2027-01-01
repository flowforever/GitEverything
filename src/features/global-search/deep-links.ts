import { useEffect } from "react";
import "./landing.css";
import { create } from "zustand";
import type { SessionTurn } from "@/features/sessions/store";
import { type SettingsPanel, useUiStore } from "@/lib/stores/ui";

type Request =
  | { type: "settings"; panel: SettingsPanel; anchor: string }
  | { type: "help"; section: string }
  | { type: "session"; id: string; turn: number; query: string };
interface Pending {
  request: Request;
  epoch: number;
}
const useSearchLink = create<{ pending: Pending | null }>(() => ({
  pending: null,
}));
export function openSearchSetting(panel: SettingsPanel, anchor?: string) {
  const ui = useUiStore.getState();
  ui.openSettings(panel);
  useSearchLink.setState({
    pending: anchor
      ? {
          request: { type: "settings", panel, anchor },
          epoch: useUiStore.getState().interactionEpoch,
        }
      : null,
  });
  scheduleExpiry();
}
export function openSearchHelp(section: string) {
  useUiStore.getState().openHelp();
  useSearchLink.setState({
    pending: {
      request: { type: "help", section },
      epoch: useUiStore.getState().interactionEpoch,
    },
  });
  scheduleExpiry();
}
function scheduleExpiry() {
  const target = useSearchLink.getState().pending;
  if (target) window.setTimeout(() => consume(target), 3000);
}
function consume(target: Pending) {
  if (useSearchLink.getState().pending === target)
    useSearchLink.setState({ pending: null });
}
export function useSearchSettingLanding(
  panel: SettingsPanel,
  root: React.RefObject<HTMLDivElement | null>,
  loaded: boolean,
) {
  const pending = useSearchLink((state) => state.pending);
  const epoch = useUiStore((state) => state.interactionEpoch);
  useEffect(() => {
    if (!pending || pending.request.type !== "settings") return;
    if (epoch !== pending.epoch) {
      consume(pending);
      return;
    }
    if (pending.request.panel !== panel || !loaded || !root.current) return;
    const anchor = pending.request.anchor;
    const surface = root.current;
    let timer: number | undefined;
    let highlighted: HTMLElement | undefined;
    let priorTabIndex: string | null = null;
    let observer: MutationObserver | undefined;
    const reveal = () => {
      if (highlighted || useUiStore.getState().interactionEpoch !== epoch)
        return;
      const el = Array.from(
        surface.querySelectorAll<HTMLElement>("[data-settings-anchor]"),
      ).find((el) => el.dataset.settingsAnchor === anchor);
      if (!el || el.closest("[hidden]")) return;
      highlighted = el;
      observer?.disconnect();
      el.scrollIntoView?.({ block: "center" });
      priorTabIndex = el.getAttribute("tabindex");
      if (el.tabIndex < 0) el.tabIndex = -1;
      el.focus({ preventScroll: true });
      el.dataset.globalSearchHighlight = "true";
      // Consume the request after the effect has retired the highlight, not
      // synchronously (which would run cleanup before the first paint).
      window.clearTimeout(timer);
      timer = window.setTimeout(() => consume(pending), 1600);
    };
    observer = new MutationObserver(reveal);
    observer.observe(surface, { childList: true, subtree: true });
    timer = window.setTimeout(() => consume(pending), 2000);
    reveal();
    return () => {
      observer?.disconnect();
      window.clearTimeout(timer);
      if (highlighted) {
        delete highlighted.dataset.globalSearchHighlight;
        if (priorTabIndex === null) highlighted.removeAttribute("tabindex");
        else highlighted.setAttribute("tabindex", priorTabIndex);
      }
    };
  }, [epoch, loaded, panel, pending, root]);
}

export function useSearchHelpLanding(select: (section: string) => void) {
  const pending = useSearchLink((state) => state.pending);
  const epoch = useUiStore((state) => state.interactionEpoch);
  useEffect(() => {
    if (!pending || pending.request.type !== "help") return;
    if (pending.epoch === epoch) select(pending.request.section);
    consume(pending);
  }, [epoch, pending, select]);
}

export function requestSearchSessionTurn(
  id: string,
  turn: number,
  query: string,
) {
  useSearchLink.setState({
    pending: {
      request: { type: "session", id, turn, query },
      epoch: useUiStore.getState().interactionEpoch,
    },
  });
  scheduleExpiry();
}
export function searchTurnMatches(
  turn: SessionTurn | undefined,
  query: string,
) {
  if (!turn || !query.trim()) return false;
  const q = query.trim().toLowerCase();
  return [
    turn.prompt,
    turn.narration,
    ...(turn.followUps ?? []).map((f) => f.prompt),
  ].some((text) => text.toLowerCase().includes(q));
}
export function useSearchSessionLanding(
  id: string | undefined,
  turns: SessionTurn[],
  root: React.RefObject<HTMLDivElement | null>,
  unpin: () => void,
) {
  const pending = useSearchLink((s) => s.pending);
  const epoch = useUiStore((s) => s.interactionEpoch);
  useEffect(() => {
    if (
      !pending ||
      pending.request.type !== "session" ||
      id !== pending.request.id
    )
      return;
    if (
      epoch !== pending.epoch ||
      !searchTurnMatches(turns[pending.request.turn], pending.request.query)
    ) {
      consume(pending);
      return;
    }
    const node = root.current?.querySelector<HTMLElement>(
      `[data-global-search-turn="${pending.request.turn}"]`,
    );
    if (!node) return;
    unpin();
    node.scrollIntoView?.({ block: "center" });
    node.tabIndex = -1;
    node.focus({ preventScroll: true });
    node.dataset.globalSearchHighlight = "true";
    const timer = window.setTimeout(() => {
      delete node.dataset.globalSearchHighlight;
      node.removeAttribute("tabindex");
      consume(pending);
    }, 1500);
    return () => {
      window.clearTimeout(timer);
      delete node.dataset.globalSearchHighlight;
      node.removeAttribute("tabindex");
    };
  }, [id, epoch, pending, turns, root, unpin]);
}
