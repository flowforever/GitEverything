import type { ReactNode } from "react";

/** Retain the existing structural wrapper around sensitive content. */
export function Redacted({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={className}>{children}</div>;
}
