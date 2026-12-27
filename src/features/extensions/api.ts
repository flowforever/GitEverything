import { recordDiagnostic } from "@/lib/diagnostics";
import { invoke } from "@/lib/tauri/invoke";

export interface ExtensionPermission {
  capability: string;
  scope: string;
}

export interface ExtensionReviewProfile {
  id: string;
  title: string;
  prompt: string;
  description?: string;
}

export interface ExtensionView {
  id: string;
  title: string;
  location: "repo.tab";
  kind: "dashboard";
  description?: string;
  sections: { title: string; items: { label: string; value: string }[] }[];
}

export interface ExtensionSummary {
  id: string;
  displayName: string;
  version: string;
  publisher: string;
  runtimeKind: "declarative";
  enabled: boolean;
  builtIn: boolean;
  source: "local-directory";
  digest: string;
  permissions: ExtensionPermission[];
  contributes: {
    reviewProfiles?: ExtensionReviewProfile[];
    views?: ExtensionView[];
  };
}

export interface ExtensionState {
  developerMode: boolean;
  plugins: ExtensionSummary[];
}

export const extensionKey = ["extensions", "registry"] as const;

export type ExtensionAction =
  | { kind: "developerMode"; enabled: boolean }
  | { kind: "install"; path: string; expectedDigest: string }
  | { kind: "enabled"; id: string; enabled: boolean }
  | { kind: "uninstall"; id: string };

// Same typed transport as the existing native setting panels. Diagnostics
// carry only fixed event names: never plugin names, digests, paths or errors.
async function request<T>(operation: () => Promise<T>): Promise<T> {
  recordDiagnostic("extension_manager_started");
  try {
    const result = await operation();
    recordDiagnostic("extension_manager_succeeded");
    return result;
  } catch (error) {
    recordDiagnostic("extension_manager_failed");
    throw error;
  }
}

export const listExtensions = () =>
  request(() => invoke<ExtensionState>("extension_list"));

export const previewExtensionDirectory = (path: string) =>
  request(() =>
    invoke<ExtensionSummary>("extension_preview_directory", { path }),
  );

export function changeExtensions(
  action: ExtensionAction,
): Promise<ExtensionState> {
  return request(() => {
    switch (action.kind) {
      case "developerMode":
        return invoke<ExtensionState>("extension_set_dev_mode", {
          enabled: action.enabled,
        });
      case "install":
        // The backend revalidates and binds the exact preview digest. Never
        // issue an install based on a stale or missing manifest identity.
        if (!/^[0-9a-f]{64}$/.test(action.expectedDigest)) {
          throw new Error("Extension preview is no longer valid.");
        }
        return invoke<ExtensionState>("extension_install_directory", {
          path: action.path,
          expectedDigest: action.expectedDigest,
        });
      case "enabled":
        return invoke<ExtensionState>("extension_set_enabled", {
          id: action.id,
          enabled: action.enabled,
        });
      case "uninstall":
        return invoke<ExtensionState>("extension_uninstall", { id: action.id });
    }
  });
}
