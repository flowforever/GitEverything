import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

/** Local initials only: passive History never resolves identities over the network. */
export function CommitAuthorAvatar({
  name,
  size = "sm",
  className,
}: {
  name: string;
  email: string;
  size?: "sm" | "default" | "lg";
  className?: string;
}) {
  return (
    // Decorative: the author name is always shown as adjacent text, so hide the
    // whole avatar (image OR initial fallback) from assistive tech — otherwise a
    // screen reader announces the fallback letter before the name ("A, Alice").
    <Avatar aria-hidden size={size} className={cn("shrink-0", className)}>
      <AvatarFallback>{(name || "?").charAt(0).toUpperCase()}</AvatarFallback>
    </Avatar>
  );
}
