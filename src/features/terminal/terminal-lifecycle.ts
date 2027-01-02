// Lightweight bridge: the optional xterm renderer is lazy-loaded only when
// the user opens Terminal. Plugin revocation never imports/starts a terminal.
let retire: (() => void) | undefined;
export function registerWorkspaceTerminalRetirement(fn: () => void) {
  retire = fn;
}
export function retireWorkspaceTerminals() {
  retire?.();
}

let requestClose:
  | ((checkout: string, proceed: () => void) => boolean)
  | undefined;
export function registerTerminalDocumentClose(
  fn: (checkout: string, proceed: () => void) => boolean,
) {
  requestClose = fn;
}
/** Existing UI document-close boundary delegates to the retained terminal
 * controller only when it has active sessions. Ordinary navigation never calls
 * this boundary. The callback re-enters the exact existing document-close path. */
export function interceptTerminalDocumentClose(
  checkout: string,
  proceed: () => void,
): boolean {
  return requestClose?.(checkout, proceed) ?? false;
}
