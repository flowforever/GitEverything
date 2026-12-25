import { useState } from "react";
import { ImageLightbox } from "@/components/image-lightbox";
import { recordDiagnostic } from "@/lib/diagnostics";

/** A read-only, inert image preview shared by MR and local source viewers.
 *  The lightbox gives large images the existing fit/100% controls. */
export function SourceImagePreview({
  src,
  alt,
  onLoad,
  onError,
}: {
  src: string;
  alt: string;
  onLoad?: () => void;
  onError: () => void;
}) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
      <figure className="flex min-w-0 flex-col items-center gap-2">
        <button
          type="button"
          aria-label="View image fullscreen"
          title="View image fullscreen"
          className="max-w-full cursor-zoom-in overflow-hidden rounded-sm border outline-none focus-visible:ring-1 focus-visible:ring-ring"
          style={{
            backgroundImage:
              "conic-gradient(rgba(128,128,128,0.2) 25%, transparent 0 50%, rgba(128,128,128,0.2) 0 75%, transparent 0)",
            backgroundSize: "16px 16px",
          }}
          onClick={() => {
            recordDiagnostic("source_image_zoom_started");
            setOpen(true);
            recordDiagnostic("source_image_zoom_opened");
          }}
        >
          <img
            alt={alt}
            src={src}
            className="block h-auto max-h-[65vh] max-w-full object-contain"
            onLoad={(event) => {
              setSize({
                w: event.currentTarget.naturalWidth,
                h: event.currentTarget.naturalHeight,
              });
              onLoad?.();
            }}
            onError={onError}
          />
        </button>
        {size && size.w > 0 && size.h > 0 && (
          <figcaption className="text-xs text-muted-foreground tabular-nums">
            {size.w} × {size.h}
          </figcaption>
        )}
      </figure>
      <ImageLightbox
        images={[{ src, alt, naturalWidth: size?.w, naturalHeight: size?.h }]}
        index={0}
        onIndexChange={() => undefined}
        open={open}
        onOpenChange={setOpen}
      />
    </div>
  );
}
