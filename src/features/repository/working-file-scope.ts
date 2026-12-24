/** A status read initializes scope once; later Git refreshes cannot replace a
 * deliberate choice. An external preview requires the All files inventory. */
export function workingFileScope(
  remembered: boolean | undefined,
  cleanStatus: boolean | undefined,
  hasPreview: boolean,
): boolean | undefined {
  return hasPreview ? true : (remembered ?? cleanStatus);
}
