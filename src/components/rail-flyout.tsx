import {
  type Icon,
  SidebarSimpleIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { usePanelActive } from "@/components/panel-portal";
import { Button } from "@/components/ui/button";
import { recordDiagnostic } from "@/lib/diagnostics";
import { cn } from "@/lib/utils";
import "./rail-flyout.css";

type Flyout = "tree" | "opened" | "commit";

/** The rail's children never move to a different React parent. When unpinned,
 * the same content layer is positioned over the code and made inert when
 * closed; this preserves the real tree, its virtual viewport and row state. */
export function useRailFlyout(
  railRef: RefObject<HTMLElement | null>,
  collapsed: boolean,
  scope: string,
) {
  const panelActive = usePanelActive();
  const [state, setState] = useState<{
    scope: string;
    kind: Flyout;
    clicked: boolean;
  } | null>(null);
  const open =
    collapsed && panelActive && state?.scope === scope ? state.kind : null;
  const pinned = open !== null && Boolean(state?.clicked);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressFocus = useRef(false);
  const triggerRefs = useRef<Record<Flyout, HTMLButtonElement | null>>({
    tree: null,
    opened: null,
    commit: null,
  });
  const clearTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const close = useCallback(
    (restoreFocus = false) => {
      clearTimer();
      if (!open) return;
      recordDiagnostic("rail_popover_close_started");
      setState(null);
      recordDiagnostic("rail_popover_closed");
      if (restoreFocus) {
        suppressFocus.current = true;
        triggerRefs.current[open]?.focus({ preventScroll: true });
        suppressFocus.current = false;
      }
    },
    [clearTimer, open],
  );
  // Never reopen a formerly hidden panel or a previous snapshot's popup.
  if (state && (!collapsed || !panelActive || state.scope !== scope))
    setState(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: cancel pending hover whenever the rail identity/visibility changes.
  useEffect(() => clearTimer, [clearTimer, scope, collapsed, panelActive]);
  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: PointerEvent) {
      if (
        !(event.target instanceof Node) ||
        railRef.current?.contains(event.target)
      )
        return;
      // Context menus and tooltips opened by one of the real tree controls
      // have their own portal; let these operate before hiding the tree.
      const target = event.target instanceof Element ? event.target : null;
      if (
        target?.closest(
          '[data-slot="context-menu-content"], [data-slot="dropdown-menu-content"], [data-slot="select-content"], [data-slot="popover-content"]',
        )
      )
        return;
      close();
    }
    function dismissKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const inside = railRef.current?.contains(document.activeElement);
      // Don't swallow another component's Escape (e.g. a review search).
      if (inside || pinned) event.preventDefault();
      close(Boolean(inside));
    }
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("keydown", dismissKey);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("keydown", dismissKey);
    };
  }, [close, open, pinned, railRef]);
  const show = (kind: Flyout, clicked: boolean) => {
    clearTimer();
    if (!collapsed || !panelActive) return;
    if (clicked && open === kind && pinned) {
      close();
      return;
    }
    if (open === kind && (!clicked || pinned)) return;
    recordDiagnostic("rail_popover_open_started");
    setState({ scope, kind, clicked });
    recordDiagnostic(
      kind === "tree"
        ? "rail_popover_tree_opened"
        : kind === "commit"
          ? "rail_popover_commit_opened"
          : "rail_popover_opened_files_opened",
    );
  };
  const leave = () => {
    clearTimer();
    if (!open || pinned) return;
    timer.current = setTimeout(() => {
      // Keyboard focus in the content keeps a hover popup reachable. Merely
      // hovering the trigger does not strand it on screen.
      if (
        railRef.current
          ?.querySelector("[data-rail-flyout-visible]")
          ?.contains(document.activeElement)
      )
        return;
      close();
    }, 180);
  };
  return {
    open,
    close,
    leave,
    enter: clearTimer,
    focusTrigger: () => {
      suppressFocus.current = true;
      triggerRefs.current.tree?.focus({ preventScroll: true });
      suppressFocus.current = false;
    },
    trigger: (kind: Flyout) => ({
      ref: (node: HTMLButtonElement | null) => {
        triggerRefs.current[kind] = node;
      },
      onMouseEnter: () => show(kind, false),
      onMouseLeave: leave,
      onFocus: () => {
        if (!suppressFocus.current) show(kind, false);
      },
      onBlur: leave,
      onClick: () => show(kind, true),
    }),
  };
}

export type RailFlyoutController = ReturnType<typeof useRailFlyout>;

/** One compact sidebar icon. The same action expands the docked panel on
 * click, while hover/focus reveals its complete, retained left panel. */
export function RailFlyoutTrigger({
  controller,
  label,
  title,
  controls,
  keyshortcuts,
  onExpand,
  buttonRef,
}: {
  controller: RailFlyoutController;
  label: string;
  title?: string;
  controls: string;
  keyshortcuts?: string;
  onExpand: () => void;
  buttonRef?:
    | RefObject<HTMLButtonElement | null>
    | ((node: HTMLButtonElement | null) => void);
}) {
  const trigger = controller.trigger("tree");
  return (
    <Button
      {...trigger}
      ref={(node) => {
        trigger.ref(node);
        if (typeof buttonRef === "function") buttonRef(node);
        else if (buttonRef) buttonRef.current = node;
      }}
      size="icon-xs"
      variant="ghost"
      type="button"
      title={title ?? label}
      aria-label={label}
      aria-expanded={controller.open === "tree"}
      aria-controls={controls}
      aria-keyshortcuts={keyshortcuts}
      className="ge-rail-flyout-trigger"
      data-rail-flyout-trigger="tree"
      onClick={onExpand}
    >
      <SidebarSimpleIcon aria-hidden />
    </Button>
  );
}

/** Expanded and collapsed are styles on one stable content node. Do not
 * replace it with two trees or reparent the tree through a conditional portal. */
export function RailFlyoutLayer({
  id,
  kind,
  collapsed,
  controller,
  width,
  className,
  children,
}: {
  id: string;
  kind: Flyout;
  collapsed: boolean;
  controller: RailFlyoutController;
  width: number;
  className?: string;
  children: ReactNode;
}) {
  const visible = !collapsed || controller.open === kind;
  const style = collapsed
    ? ({
        "--ge-rail-flyout-width": `${Math.max(250, width)}px`,
      } as CSSProperties)
    : undefined;
  return (
    <div
      id={id}
      data-rail-flyout-layer={collapsed ? kind : undefined}
      data-rail-flyout-visible={collapsed && visible ? "" : undefined}
      aria-hidden={!visible || undefined}
      inert={!visible}
      style={style}
      className={cn(
        "ge-rail-content flex min-h-0 min-w-0 flex-1 flex-col",
        className,
      )}
      onMouseEnter={controller.enter}
      onMouseLeave={controller.leave}
      onFocus={controller.enter}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          controller.leave();
      }}
    >
      {children}
    </div>
  );
}

export function RailFlyoutHeading({
  title,
  icon: IconComponent = TreeStructureIcon,
  subtitle,
  actions,
}: {
  title: string;
  icon?: Icon;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="ge-rail-flyout-heading">
      <IconComponent className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 truncate font-semibold">{title}</span>
      {subtitle && <span className="ge-rail-flyout-chip">{subtitle}</span>}
      <div className="ml-auto flex items-center">{actions}</div>
    </div>
  );
}
