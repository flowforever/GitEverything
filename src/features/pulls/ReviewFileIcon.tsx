import { hostFileIconResources } from "@/lib/extensions/appearance-icon-resources";

export { reviewFileIconKind } from "./gitlab-file-icon-map";

export function ReviewFileIcon({ path }: { path: string }) {
  const { kind, src } = hostFileIconResources.file(path);
  // Trusted static image assets retain GitLab's original colors and artwork.
  return (
    <img
      alt=""
      aria-hidden="true"
      data-review-file-icon={kind}
      className="size-4 shrink-0"
      src={src}
      draggable={false}
    />
  );
}

export function ReviewFolderIcon({ expanded }: { expanded: boolean }) {
  const icon = hostFileIconResources.folder(expanded);
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      data-file-tree-folder-icon
      data-review-folder-icon={icon.kind}
      className="size-4 shrink-0 text-muted-foreground"
    >
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d={icon.path}
      />
    </svg>
  );
}
