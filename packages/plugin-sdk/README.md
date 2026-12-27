# Plugin SDK (private developer preview)

From the GitEverything checkout:

```ts
import { validateManifestText } from "./packages/plugin-sdk/index.mjs";
import type { DeclarativeManifest } from "./packages/plugin-sdk/index.mjs";

const manifest: DeclarativeManifest = {
  schemaVersion: 1,
  id: "example.preview",
  publisher: "example",
  displayName: "Preview",
  version: "1.0.0",
  engines: { gitEverything: ">=0.14.0 <1.0.0", pluginApi: "^1.0.0" },
  runtime: { kind: "declarative" },
  activationEvents: [],
  permissions: [],
  contributes: {
    reviewProfiles: [{ id: "review", title: "Review", prompt: "Review the selected changes." }]
  }
};
const result = validateManifestText(JSON.stringify(manifest), {
  appVersion: "0.15.111"
});
```

Validation reads only supplied text. A successful result describes a
syntactically valid, compatible manifest; `enableEligible` merely indicates
that no permission was requested. It is not installation, grant, activation,
or provider execution evidence. The local sibling API and SDK packages are
private, deliberately not npm-published, and have no added dependencies.
