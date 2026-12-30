// Exact hosted disposable Mac Worktrees keyboard probe. Never requests grants.
ObjC.import("Foundation");
ObjC.import("AppKit");
ObjC.import("CoreGraphics");

function need(ok, label) { if (!ok) throw Error("Blocked JXA sort: " + label); }
function own(value) { return ObjC.unwrap(value); }
function positive(v) { return Number.isSafeInteger(v) && v > 0 && v <= 2147483647; }
function guardHost() {
  // Do not request access, modify TCC or use global event posting.
  for (const name of ["CGPreflightPostEventAccess","CGWindowListCopyWindowInfo",
    "CGEventCreateKeyboardEvent","CGEventSetFlags","CGEventPostToPid"]) {
    need(typeof $[name] === "function", "missing fixed CoreGraphics function: " + name);
  }
  need($.CGPreflightPostEventAccess() === true, "no existing post-event grant");
}
function exactNonNil(value) {
  return !!value && typeof value.isNil === "function" && value.isNil() === false;
}
function exactLiveApplication(app) {
  // Apple's Objective-C declaration uses getter=isTerminated; an unavailable
  // bridge getter must not be silently interpreted as a live application.
  return exactNonNil(app) && app.isTerminated === false;
}
function exactWindowList() {
  const raw = $.CGWindowListCopyWindowInfo(17, 0);
  need(exactNonNil(raw), "no on-screen window list");
  const windows = ObjC.deepUnwrap(raw);
  need(Array.isArray(windows) && windows.length <= 1024, "invalid bounded window list");
  return windows;
}
function makeKeyPair(key) {
  need(key === 48 || key === 125, "unapproved fixed key");
  const down = $.CGEventCreateKeyboardEvent(null, key, true);
  const up = $.CGEventCreateKeyboardEvent(null, key, false);
  need(exactNonNil(down) && exactNonNil(up), "cannot create fixed key pair");
  $.CGEventSetFlags(down, 0);
  $.CGEventSetFlags(up, 0);
  return {down,up};
}
function preflightRepresentations() {
  exactWindowList(); makeKeyPair(48); makeKeyPair(125);
  // No input dispatch. This only validates actual bridge objects.
  return {eventObjectsQualified:true,windowListDecodable:true};
}
function guardOwner(pid, bin, expectedWindow) {
  guardHost();
  const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
  need(exactLiveApplication(app), "exact app not running");
  const front = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  need(exactNonNil(front) && Number(front.processIdentifier) === pid, "exact app not foreground");
  const url = app.executableURL;
  need(exactNonNil(url) && own(url.path) === bin, "exact executable URL mismatch");
  const windows = exactWindowList();
  const owned = windows.filter(w => w.kCGWindowOwnerPID === pid && w.kCGWindowLayer === 0);
  need(owned.length === 1 && positive(owned[0].kCGWindowNumber), "no unique owning normal window");
  const id = owned[0].kCGWindowNumber;
  need(expectedWindow === 0 || expectedWindow === id, "owning window changed");
  return id;
}
function run(argv) {
  const env = $.NSProcessInfo.processInfo.environment;
  const get = key => own(env.objectForKey(key));
  for (const [k,v] of Object.entries({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",
    RUNNER_OS:"macOS",GITHUB_REPOSITORY:"flowforever/GitEverything",
    GITHUB_REF:"refs/heads/test/e2e-native-functional-frozen",GITHUB_EVENT_NAME:"workflow_dispatch",
    GITHUB_RUN_ATTEMPT:"1",GE_NATIVE_DESKTOP_GIT_SCENARIO:"desktop-global-worktrees",
    GE_NATIVE_MAC_SORT_JXA:"1",GE_NATIVE_MAC_SORT_KEYBOARD_ONLY:"1"})) need(get(k) === v, "wrong exact hosted scope");
  guardHost();
  if (argv.length === 1 && argv[0] === "host-preflight") {
    return JSON.stringify({operation:"read-only JXA CoreGraphics preflight",existingGrant:true,
      globalInputPosted:false,permissionsChanged:false,keyPosted:false,...preflightRepresentations()});
  }
  need(argv.length === 4 && ["owner-preflight","global-tab","global-down"].includes(argv[0]), "unapproved operation");
  const mode = argv[0], pid = Number(argv[1]), bin = argv[2], expectedWindow = Number(argv[3]);
  need(positive(pid) && String(pid) === argv[1] && get("GE_NATIVE_PID") === argv[1] &&
    get("GE_NATIVE_BIN") === bin && bin === get("GE_NATIVE_DIR") + "/gitdesktop" &&
    get("GE_FROZEN_DESKTOP_RUNTIME") === "1" && /\/ge-native-mac\.[A-Za-z0-9]+\/gitdesktop$/.test(bin), "invalid held app identity");
  need((mode === "owner-preflight" && argv[3] === "0") ||
    (mode !== "owner-preflight" && positive(expectedWindow) && String(expectedWindow) === argv[3]), "invalid held window identity");
  const id = guardOwner(pid, bin, expectedWindow);
  if (mode === "owner-preflight") return JSON.stringify({operation:"read-only exact owner preflight",
    pid,windowID:id,existingGrant:true,globalInputPosted:false,permissionsChanged:false,keyPosted:false});
  const key = mode === "global-tab" ? 48 : 125;
  const {down,up} = makeKeyPair(key);
  need(guardOwner(pid, bin, id) === id, "owner changed before key");
  $.CGEventPostToPid(pid, down);
  $.CGEventPostToPid(pid, up);
  need(guardOwner(pid, bin, id) === id, "owner changed after key");
  return JSON.stringify({operation:mode === "global-tab" ? "fixed native worktree Tab" : "fixed native worktree ArrowDown",
    pid,windowID:id,keys:mode === "global-tab" ? ["Tab"] : ["Down"],
    existingGrant:true,globalInputPosted:false,permissionsChanged:false,keyPosted:true});
}
