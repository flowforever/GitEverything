import { validateManifestText } from "./index.mjs";
import type { DeclarativeManifest, ExtensionList } from "./index.mjs";
const manifest = {
  schemaVersion: 1,
  id: "example.review",
  publisher: "example",
  displayName: "Review",
  version: "1.0.0",
  engines: { gitEverything: ">=0.14.0 <1.0.0", pluginApi: "^1.0.0" },
  runtime: { kind: "declarative" },
  activationEvents: [],
  permissions: [],
  contributes: { reviewProfiles: [{ id: "read", title: "Review", prompt: "Read only" }] },
} satisfies DeclarativeManifest;
const validated = validateManifestText(JSON.stringify(manifest), { appVersion: "0.15.111" });
if (validated.ok) {
  const summary: ExtensionList = {
    developerMode: false,
    plugins: [{
      id: validated.manifest.id, displayName: validated.manifest.displayName,
      publisher: validated.manifest.publisher, version: validated.manifest.version,
      runtimeKind: "declarative", enabled: false, builtIn: false,
      source: "local-directory", digest: "0".repeat(64), permissions: validated.manifest.permissions,
      contributes: { reviewProfiles: validated.manifest.contributes.reviewProfiles ?? [], views: validated.manifest.contributes.views ?? [] },
    }],
  };
  void summary;
}
// @ts-expect-error executable runtime is not supported
const unsupported: DeclarativeManifest = { ...manifest, runtime: { kind: "wasm-component" } };
void unsupported;

// @ts-expect-error the native preview summary always has a verified digest and normalized contribution arrays
const invalidSummary: ExtensionList["plugins"][number] = { id: "example.review", displayName: "Review", publisher: "example", version: "1.0.0", runtimeKind: "declarative", enabled: false, builtIn: false, source: "local-directory", permissions: [], contributes: {} };
void invalidSummary;
