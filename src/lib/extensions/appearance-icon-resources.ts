import {
  gitLabFileIconData,
  gitLabFolderOpenPath,
  gitLabFolderPath,
} from "@/features/pulls/gitlab-file-icon-data";
import { reviewFileIconKind } from "@/features/pulls/gitlab-file-icon-map";

/** Bundled and licensed icon data only. A path is used for lookup, never as a
 * resource URL. The file tree still owns markup, aria, styling, and expansion. */
export const hostFileIconResources = Object.freeze({
  id: "ge.appearance.file-icons",
  authority: "host-fixed-bundled-resource" as const,
  contributes: Object.freeze([
    "appearance.fileIcons",
    "appearance.folderIcons",
  ] as const),
  file(path: string) {
    const kind = reviewFileIconKind(path);
    return { kind, src: gitLabFileIconData[kind] ?? gitLabFileIconData.file };
  },
  folder(expanded: boolean) {
    return {
      kind: expanded ? "folder-open" : "folder",
      path: expanded ? gitLabFolderOpenPath : gitLabFolderPath,
    };
  },
});
