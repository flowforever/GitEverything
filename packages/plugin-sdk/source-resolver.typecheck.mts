import { acquirePluginPreview, verifyPreviewConsent, type SourceTransport } from "./source-resolver.mjs";
const transport: SourceTransport = async (request) => {
  // Test type boundary only; real implementation validates exact HTTPS.
  return new TextEncoder().encode(request.url);
};
const preview = await acquirePluginPreview("npm:example@1.0.0", { appVersion: "0.14.0", transport });
if (preview.sourceLock.kind === "npm") {
  const resolvedVersion: string = preview.sourceLock.resolvedVersion;
  void resolvedVersion;
}
const approved = verifyPreviewConsent(preview, {
  approved: true,
  expectedLockDigest: preview.lockDigest,
  expectedPackageDigest: preview.sourceLock.packageDigest,
});
const bytes: Uint8Array = approved.files["manifest.json"];
void bytes;
// @ts-expect-error acquisition does not expose executable or install API.
void preview.execute;
