import { useId, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import { ResizeSeparator } from "@/components/resize-separator";
import { repositoryDocumentId } from "@/lib/stores/work-documents";

type RailSectionPreference = {
  repoPath: string;
  section: "opened-files" | "commit";
};

/** Session-only UI preferences, scoped to the exact normalized checkout and
 * section. Do not persist paths or geometry to disk; narrow-window clamping
 * is presentation only and never writes this store. */
export const useRailSectionPreferences = create<{
  heights: Record<string, number>;
}>(() => ({
  heights: {},
}));

/** Only the two repository rail disclosures opt into this helper. The list
 * above keeps its flex allocation; a user preference is never overwritten
 * when a window shrinks, the other disclosure opens, or the rail is hidden. */
export function useRailSectionResize({
  enabled,
  expanded,
  containerSelector,
  reserve,
  initialMax,
  preference,
}: {
  enabled: boolean;
  expanded: boolean;
  containerSelector: string;
  reserve: number;
  initialMax: number;
  preference?: RailSectionPreference;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const bodyId = useId();
  const [localPreferred, setLocalPreferred] = useState<number | null>(null);
  const preferenceKey = preference?.repoPath
    ? JSON.stringify([
        repositoryDocumentId({ repoPath: preference.repoPath }),
        preference.section,
      ])
    : null;
  const remembered = useRailSectionPreferences((s) =>
    preferenceKey === null ? null : (s.heights[preferenceKey] ?? null),
  );
  const preferred = preferenceKey === null ? localPreferred : remembered;
  const setPreferred = (height: number) => {
    if (!enabled || !Number.isFinite(height) || height < 0) return;
    if (preferenceKey === null) {
      setLocalPreferred(height);
      return;
    }
    useRailSectionPreferences.setState((s) =>
      s.heights[preferenceKey] === height
        ? s
        : { heights: { ...s.heights, [preferenceKey]: height } },
    );
  };
  const [measured, setMeasured] = useState({ available: 0, body: 0 });
  useLayoutEffect(() => {
    if (!enabled || !expanded) return;
    const section = sectionRef.current;
    const body = bodyRef.current;
    const container = section?.closest<HTMLElement>(containerSelector);
    if (!container || !body) return;
    const measure = () => {
      const available = container.clientHeight;
      if (!available) return;
      const bodyHeight = body.clientHeight;
      setMeasured((old) =>
        old.available === available && old.body === bodyHeight
          ? old
          : { available, body: bodyHeight },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(body);
    return () => observer.disconnect();
  }, [enabled, expanded, containerSelector]);
  const max = measured.available
    ? Math.max(0, measured.available - reserve)
    : initialMax;
  const min = Math.min(40, max);
  const bounded = (value: number) => Math.min(max, Math.max(min, value));
  const value = bounded(preferred ?? (measured.body || initialMax));
  const style =
    enabled && expanded
      ? {
          maxHeight: preferred === null ? Math.min(initialMax, max) : max,
          height: preferred === null ? undefined : bounded(preferred),
        }
      : undefined;
  return {
    sectionRef,
    bodyRef,
    bodyId,
    style,
    value,
    min,
    max,
    setHeight: setPreferred,
  };
}

export function RailSectionDivider({
  label,
  section,
}: {
  label: string;
  section: ReturnType<typeof useRailSectionResize>;
}) {
  return (
    <ResizeSeparator
      orientation="horizontal"
      direction={-1}
      label={label}
      controls={section.bodyId}
      value={section.value}
      min={section.min}
      max={section.max}
      step={8}
      onValueChange={section.setHeight}
    />
  );
}
