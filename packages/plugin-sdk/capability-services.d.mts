import type {
  CapabilityConsumerDeclaration,
  CapabilityOperationDeclaration,
  CapabilityOperationKind,
  JsonValue,
} from "../plugin-api/capability-manifest.mjs";
export type CapabilityRisk = "read" | "write" | "destructive";
export interface CapabilityCatalogOperation {
  operation: CapabilityOperationDeclaration;
  risk: CapabilityRisk;
}
export type CapabilityUnavailableReason =
  | "missing"
  | "version-mismatch"
  | "inactive"
  | "denied"
  | "ambiguous";
/** Native-host adapter DTO. The opaque handle never leaves CapabilityClient. */
export type CapabilityHostDiscovery =
  | {
      status: "available";
      capabilityId: string;
      version: string;
      handle: string;
      operations: CapabilityCatalogOperation[];
    }
  | { status: "unavailable"; reason: CapabilityUnavailableReason };
export interface CapabilityHostEvent {
  subscriptionId: string;
  sequence: number;
  value: JsonValue;
}
export interface CapabilityHostSubscription {
  subscriptionId: string;
  unsubscribe(): Promise<void>;
}
export interface CapabilityHostTransport {
  discover(request: {
    capabilityId: string;
    versionRange: string;
  }): Promise<CapabilityHostDiscovery>;
  invoke(request: {
    handle: string;
    operation: string;
    payload: JsonValue;
  }): Promise<{ value: JsonValue }>;
  subscribe(
    request: { handle: string; operation: string; filter: JsonValue },
    onEvent: (event: CapabilityHostEvent) => void,
  ): Promise<CapabilityHostSubscription>;
}
/** This transport must already be scoped to a real native Plugin/Core/Agent
 * principal. The caller supplies no identity, provider, permission or approval. */
export interface CapabilityReference {
  readonly capabilityId: string;
  readonly version: string;
  readonly operations: readonly {
    readonly name: string;
    readonly kind: CapabilityOperationKind;
    readonly risk: CapabilityRisk;
  }[];
}
export type CapabilityDiscovery =
  | { status: "available"; reference: CapabilityReference }
  | {
      status: "unavailable";
      reason: CapabilityUnavailableReason;
      optional: boolean;
    };
export interface CapabilityClient {
  discover(
    capabilityId: string,
    versionRange: string,
  ): Promise<CapabilityDiscovery>;
  invoke(
    reference: CapabilityReference,
    operation: string,
    payload: JsonValue,
  ): Promise<JsonValue>;
  subscribe(
    reference: CapabilityReference,
    operation: string,
    filter: JsonValue,
    onEvent: (value: JsonValue) => void,
  ): Promise<{ unsubscribe(): Promise<void> }>;
}
export function createCapabilityClient(
  transport: CapabilityHostTransport,
  consumes: readonly CapabilityConsumerDeclaration[],
): CapabilityClient;
/** The native host filters these entries for the authenticated principal. This
 * function merely projects metadata; it cannot publish or call an Agent tool. */
export interface CapabilityToolCatalogEntry {
  capabilityId: string;
  version: string;
  operation: CapabilityOperationDeclaration;
  risk: CapabilityRisk;
}
export interface CapabilityToolMetadata {
  name: string;
  capabilityId: string;
  version: string;
  operation: string;
  risk: CapabilityRisk;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  maxRequestBytes: number;
  maxResponseBytes: number;
  timeoutMs: number;
}
export function projectCapabilityToolCatalog(
  entries: readonly CapabilityToolCatalogEntry[],
): {
  tools: (CapabilityToolMetadata & {
    description: string;
    annotations: { readOnlyHint: boolean; destructiveHint: boolean };
  })[];
  events: CapabilityToolMetadata[];
};
