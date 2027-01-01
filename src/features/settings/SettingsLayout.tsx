import { type ReactNode, useId } from "react";

export function SettingsGroup({
  title,
  searchId,
  children,
}: {
  title: string;
  searchId?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      data-settings-anchor={searchId}
      aria-labelledby={id}
      className="space-y-2"
    >
      <h2 id={id} className="text-sm font-semibold">
        {title}
      </h2>
      <div className="gd-settings-group divide-y rounded-xl border bg-card">
        {children}
      </div>
    </section>
  );
}

export function SettingsRow({
  children,
  control,
  searchId,
}: {
  children: ReactNode;
  control: ReactNode;
  searchId?: string;
}) {
  return (
    <div
      data-settings-anchor={searchId}
      className="flex min-h-14 flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 py-2.5"
    >
      <div className="min-w-0 flex-[1_1_12rem] space-y-1 text-xs text-muted-foreground">
        {children}
      </div>
      <div className="ml-auto max-w-full shrink-0">{control}</div>
    </div>
  );
}
