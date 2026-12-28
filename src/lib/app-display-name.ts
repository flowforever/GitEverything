// A refactor preview is an independently installed app, never a stable update.
export const isRefactorPreview =
  import.meta.env.VITE_GITDESKTOP_REFACTOR_PREVIEW === "1";
export const isRefactorPreviewV4 =
  isRefactorPreview && import.meta.env.VITE_GITDESKTOP_REFACTOR_PREVIEW_V4 === "1";
// Rebrand only the fork stable build; upstream and preview keep their own names.
export const appDisplayName = isRefactorPreviewV4
  ? "GitEverything Refactor Preview V4"
  : isRefactorPreview
    ? "GitEverything Refactor Preview"
    : import.meta.env.VITE_GITDESKTOP_FORK_STABLE === "1"
      ? "GitEverything"
      : "GitDesktop";
