export const CAPABILITY_MANIFEST_SCHEMA: 4;
export const CAPABILITY_MAX_PAYLOAD_BYTES: 65536;
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };
export type CapabilityPayloadSchema =
  | { type: "null" | "boolean" }
  | { type: "integer"; minimum: number; maximum: number }
  | { type: "string"; maxBytes: number }
  | { type: "array"; items: CapabilityPayloadSchema; maxItems: number }
  | {
      type: "object";
      properties: Readonly<Record<string, CapabilityPayloadSchema>>;
      required: readonly string[];
    };
/** Infer the compile-time shape of a known contract schema; native/SDK runtime checks still apply byte and numeric bounds. */
export type InferCapabilityPayload<S extends CapabilityPayloadSchema> =
  S extends { type: "null" }
    ? null
    : S extends { type: "boolean" }
      ? boolean
      : S extends { type: "integer" }
        ? number
        : S extends { type: "string" }
          ? string
          : S extends {
                type: "array";
                items: infer I extends CapabilityPayloadSchema;
              }
            ? InferCapabilityPayload<I>[]
            : S extends {
                  type: "object";
                  properties: infer P extends Readonly<
                    Record<string, CapabilityPayloadSchema>
                  >;
                  required: infer R extends readonly string[];
                }
              ? {
                  [K in keyof P as K extends R[number]
                    ? K
                    : never]-?: InferCapabilityPayload<P[K]>;
                } & {
                  [K in keyof P as K extends R[number]
                    ? never
                    : K]?: InferCapabilityPayload<P[K]>;
                }
              : never;
export type CapabilityOperationKind = "request" | "event";
export interface CapabilityOperationDeclaration {
  name: string;
  kind: CapabilityOperationKind;
  request: CapabilityPayloadSchema;
  response: CapabilityPayloadSchema;
  maxRequestBytes: number;
  maxResponseBytes: number;
  timeoutMs: number;
}
export interface CapabilityOperationReference {
  name: string;
  kind: CapabilityOperationKind;
}
export interface CapabilityServiceDeclaration {
  capabilityId: string;
  version: string;
  schemaDigest: string;
  operations: CapabilityOperationDeclaration[];
}
export interface CapabilityConsumerDeclaration {
  capabilityId: string;
  versionRange: string;
  optional: boolean;
  operations: CapabilityOperationReference[];
}
/** Inactive metadata only. Not an installable legacy declaration or an authority. */
export interface CapabilityManifest {
  schemaVersion: 4;
  id: string;
  publisher: string;
  version: string;
  displayName: string;
  engines: { gitEverything: string; pluginApi: string };
  runtime: { kind: "capability-descriptor" };
  activationEvents: [];
  permissions: [];
  contributes: Record<string, never>;
  provides?: CapabilityServiceDeclaration[];
  consumes?: CapabilityConsumerDeclaration[];
}
export type CapabilityManifestValidation =
  | { ok: true; manifest: CapabilityManifest; enableEligible: false }
  | { ok: false; issues: { path: string; code: string }[] };
export function validCapabilityId(value: unknown): value is string;
export function capabilityVersionMatches(
  current: unknown,
  range: unknown,
): boolean;
export function validCapabilityPayloadSchema(
  schema: unknown,
  depth?: number,
): schema is CapabilityPayloadSchema;
export function validCapabilityOperation(
  operation: unknown,
): operation is CapabilityOperationDeclaration;
export function validateCapabilityPayload(
  schema: unknown,
  value: unknown,
  maxBytes?: number,
): value is JsonValue;
export function capabilityContractDigest(
  provider: Omit<CapabilityServiceDeclaration, "schemaDigest"> & {
    schemaDigest?: string;
  },
): Promise<string>;
export function validateCapabilityDeclarations(
  provides: unknown,
  consumes: unknown,
): Promise<boolean>;
export function validateCapabilityManifestText(
  source: unknown,
  options: { appVersion: string },
): Promise<CapabilityManifestValidation>;
