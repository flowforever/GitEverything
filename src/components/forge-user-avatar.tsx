import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import type { ForgeUserRef } from "@/lib/git/types";
import { cn } from "@/lib/utils";

/**
 * Shared local avatar for forge users. Provider URLs and host hints are not
 * trusted image sources: rendering a row must not contact a remote host, even
 * for GitHub bot handles or a same-origin URL that could redirect elsewhere.
 */
export function ForgeUserAvatar({
  user,
  login,
  size = "sm",
  className,
  decorative = false,
}: {
  /** A full forge user reference (id + label + avatarUrl). */
  user?: ForgeUserRef;
  /** A bare login, when the caller has no `ForgeUserRef`. Ignored if `user` is set. */
  login?: string;
  /** Provider metadata retained for callers; never loaded as an image. */
  avatarUrl?: string;
  /** Provider context retained for callers; never used to construct an image URL. */
  ghHost?: string | null;
  size?: "sm" | "default" | "lg";
  className?: string;
  /** Hide the whole avatar from assistive tech when the login is shown as adjacent
   *  text — otherwise a screen reader announces the fallback letter before the name. */
  decorative?: boolean;
}) {
  const label = user?.label || user?.id || login || "?";
  return (
    <Avatar
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : label}
      size={size}
      className={cn("shrink-0", className)}
    >
      <AvatarFallback aria-hidden>
        {label.charAt(0).toUpperCase()}
      </AvatarFallback>
    </Avatar>
  );
}
