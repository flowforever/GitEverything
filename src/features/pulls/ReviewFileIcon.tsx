import {
  gitLabFileIconData,
  gitLabFolderOpenPath,
  gitLabFolderPath,
} from "./gitlab-file-icon-data";
import { reviewFileIconKind } from "./gitlab-file-icon-map";

export { reviewFileIconKind } from "./gitlab-file-icon-map";

export function ReviewFileIcon({ path }: { path: string }) {
  const kind = reviewFileIconKind(path);
  // Trusted static image assets retain GitLab's original colors and artwork.
  return (
    <img
      alt=""
      aria-hidden="true"
      data-review-file-icon={kind}
      className="size-4 shrink-0"
      src={gitLabFileIconData[kind] ?? gitLabFileIconData.file}
      draggable={false}
    />
  );
}

export function ReviewFolderIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      data-file-tree-folder-icon
      data-review-folder-icon={expanded ? "folder-open" : "folder"}
      className="size-4 shrink-0 text-muted-foreground"
    >
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d={expanded ? gitLabFolderOpenPath : gitLabFolderPath}
      />
    </svg>
  );
}
