// The shipped extension entry is plain JS and exposes no application API.
// Its import is side-effect-only (registers listeners on the injected browser).
declare module "*browser-extension/background.js" {}
