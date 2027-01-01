import { ArrowLineLeftIcon } from "@phosphor-icons/react";
import { isTauri } from "@tauri-apps/api/core";
import { type ComponentProps, type ReactNode, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useTitlebarDragRegion } from "@/components/use-titlebar-drag-region";
import { useT } from "@/lib/i18n/runtime";
import "./review-windows.css";

type DockPointerProps = Pick<
  ComponentProps<typeof Button>,
  | "onPointerDown"
  | "onPointerMove"
  | "onPointerUp"
  | "onPointerCancel"
  | "onLostPointerCapture"
>;

/** The only application toolbar in a detached window. The document's existing
 * WorkspaceToolbar portal owns its controls, keeping focus and menus intact.
 * Native controls and a real drag target never overlap the interactive host. */
export function DetachedWindowChrome({
  onToolbarHost,
  onReviewChatHost,
  disabled,
  inert = false,
  onDock,
  dockPointerProps,
  activity,
}: {
  onToolbarHost: (host: HTMLDivElement | null) => void;
  onReviewChatHost?: (host: HTMLDivElement | null) => void;
  disabled: boolean;
  inert?: boolean;
  onDock: NonNullable<ComponentProps<typeof Button>["onClick"]>;
  dockPointerProps?: DockPointerProps;
  activity?: ReactNode;
}) {
  const t = useT();
  const dockLabel = t("Move to Main Window");
  const titlebarRef = useRef<HTMLElement>(null);
  useTitlebarDragRegion(titlebarRef, isTauri());
  return (
    <header
      ref={titlebarRef}
      className="detached-window-chrome gd-workspace-toolbar"
    >
      <div
        className="detached-window-native-reservation"
        aria-hidden
        data-tauri-drag-region
      />
      <div
        ref={onToolbarHost}
        inert={inert}
        className="detached-window-toolbar-host"
      />
      <div
        className="detached-window-drag-region"
        aria-hidden
        data-tauri-drag-region
      />
      {activity}
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        className="detached-window-dock"
        aria-label={dockLabel}
        title={dockLabel}
        disabled={disabled}
        onClick={onDock}
        {...dockPointerProps}
      >
        <ArrowLineLeftIcon aria-hidden />
      </Button>
      {onReviewChatHost && (
        <div
          ref={onReviewChatHost}
          inert={inert || disabled}
          className="detached-window-review-chat-host contents"
        />
      )}
    </header>
  );
}
