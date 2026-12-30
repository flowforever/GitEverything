import { validateManifestText } from "./index.mjs";
import type { DeclarativeManifest, HarnessDescriptorManifest, ExtensionList } from "./index.mjs";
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

const descriptor = {
  ...manifest, schemaVersion:2, permissions:[], activationEvents:[],
  contributes:{agentAdapters:[{id:"adapter",provider:"pi",providerVersion:"1.2.3",protocolVersion:1,transport:"local-companion",declaredProfileSha256:"a".repeat(64),capabilities:["subscribeEvents","sendMessage","cancelRun"]}]},
} satisfies HarnessDescriptorManifest;
const checkedDescriptor=validateManifestText(JSON.stringify(descriptor),{appVersion:"0.15.111"});
if(checkedDescriptor.ok&&checkedDescriptor.manifest.schemaVersion===2) {
  const id=checkedDescriptor.manifest.contributes.agentAdapters[0].id;
  void id;
}
// @ts-expect-error a descriptor is not an executable command registration
const executableDescriptor:HarnessDescriptorManifest={...descriptor,contributes:{agentAdapters:[{...descriptor.contributes.agentAdapters[0],binPath:"/bin/sh"}]}};
void executableDescriptor;

import type { StackViewNode, ReadOnlyViewNode } from "../plugin-api/index.mjs";
const markdownNode: ReadOnlyViewNode = { type: "markdown", id: "notes", label: "Notes", content: "# Guide" };
const stackNode: StackViewNode = { type: "stack", id: "group", label: "Group", children: [markdownNode] };
void stackNode;
// @ts-expect-error stack children cannot dispatch even closed Host routes
const actionChild: StackViewNode = { ...stackNode, children: [{ type: "button", id: "bad", label: "Bad", commandId: "repo.history", enabled: true }] };
// @ts-expect-error stack children cannot nest additional groups
const groupChild: StackViewNode = { ...stackNode, children: [stackNode] };
void actionChild; void groupChild;
