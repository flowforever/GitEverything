import type {
  CapabilityConsumerDeclaration,
  InferCapabilityPayload,
} from "../../packages/plugin-api/capability-manifest.mjs";
import type { CapabilityHostTransport } from "../../packages/plugin-sdk/capability-services.mjs";
import {
  createCapabilityClient,
  projectCapabilityToolCatalog,
} from "../../packages/plugin-sdk/capability-services.mjs";

const schema = {
  type: "object",
  properties: {
    count: { type: "integer", minimum: 0, maximum: 10 },
    label: { type: "string", maxBytes: 20 },
  },
  required: ["count"],
} as const;
type Payload = InferCapabilityPayload<typeof schema>;
const valid: Payload = { count: 1, label: "ok" };
// @ts-expect-error required contract field
const invalid: Payload = { label: "missing" };
// @ts-expect-error wrong contract value type
const wrong: Payload = { count: "one" };

const requirement: CapabilityConsumerDeclaration = {
  capabilityId: "example.repo-summary",
  versionRange: "^1.0.0",
  optional: false,
  operations: [{ name: "read-summary", kind: "request" }],
};
declare const host: CapabilityHostTransport;
const client = createCapabilityClient(host, [requirement]);
const discovered = await client.discover(
  requirement.capabilityId,
  requirement.versionRange,
);
if (discovered.status === "available") {
  await client.invoke(discovered.reference, "read-summary", null);
  await client.discover(
    requirement.capabilityId,
    requirement.versionRange,
    // @ts-expect-error no direct provider selection from a consumer
    "provider",
  );
}
projectCapabilityToolCatalog([]);
void valid;
void invalid;
void wrong;
