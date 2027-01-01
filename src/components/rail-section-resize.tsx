import { useId, useLayoutEffect, useRef, useState } from "react";
import { ResizeSeparator } from "@/components/resize-separator";

/** Only the two repository rail disclosures opt into this helper. The list
 * above keeps its flex allocation; a user preference is never overwritten
 * when a window shrinks, the other disclosure opens, or the rail is hidden. */
export function useRailSectionResize({
  enabled,
  expanded,
  containerSelector,
  reserve,
  initialMax,
}: {
  enabled: boolean;
  expanded: boolean;
  containerSelector: string;
  reserve: number;
  initialMax: number;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const bodyId = useId();
  const [preferred, setPreferred] = useState<number | null>(null);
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
