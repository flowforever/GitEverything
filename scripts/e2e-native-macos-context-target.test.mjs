import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  exactMacHelperProof,
  assertMacContextHelperPath,
  MAC_CONTEXT_ROW,
  trustedMacMove,
  validMacViewport,
} from "./e2e-native-macos-context-target.mjs";

test("requires exact finite Mac viewport coordinates, bounded dimensions and hit", () => {
  const viewport = {
    x: 200,
    y: 224,
    screenX: 12,
    screenY: 40,
    innerWidth: 1280,
    innerHeight: 800,
    outerWidth: 1280,
    outerHeight: 800,
    devicePixelRatio: 2,
  };
  assert.equal(validMacViewport(viewport), true);
  for (const bad of [
    { x: 1280 },
    { y: -1 },
    { x: 1.5 },
    { innerWidth: Infinity },
    { devicePixelRatio: 0 },
    { outerHeight: "800" },
    { screenY: NaN },
  ])
    assert.equal(validMacViewport({ ...viewport, ...bad }), false);
  const move = {
    type: "mousemove",
    trusted: true,
    onExactRow: true,
    selector: MAC_CONTEXT_ROW,
    x: 200,
    y: 224,
  };
  assert.equal(trustedMacMove([move], viewport), true);
  for (const bad of [
    { trusted: false },
    { onExactRow: false },
    { selector: "wrong" },
    { x: 210 },
    { type: "mousedown" },
  ])
    assert.equal(trustedMacMove([{ ...move, ...bad }], viewport), false);
  const proof = {
    phase: "move-posted",
    coordinateMode: "dom-global-exact",
    existingGrant: true,
    pid: 123,
    windowID: 5,
    x: 212,
    y: 264,
    windowX: 12,
    windowY: 40,
    windowWidth: 1280,
    windowHeight: 800,
    accessRequested: false,
    permissionsChanged: false,
    globalInputPosted: false,
  };
  assert.equal(exactMacHelperProof(proof, viewport, 123, "move-posted"), true);
  for (const bad of [
    { existingGrant: false },
    { pid: 124 },
    { windowID: 0 },
    { x: 180 },
    { windowY: 50 },
    { windowHeight: 790 },
    { accessRequested: true },
    { permissionsChanged: true },
    { globalInputPosted: true },
  ])
    assert.equal(
      exactMacHelperProof({ ...proof, ...bad }, viewport, 123, "move-posted"),
      false,
    );
  assert.equal(
    exactMacHelperProof(proof, viewport, 123, "context-posted"),
    false,
  );
});
test("accepts only exact owned-window proof in actual hosted 1x zero-outer WK viewport shape", () => {
  const v = {
    x: 200, y: 224, screenX: 0, screenY: 1080,
    innerWidth: 1280, innerHeight: 768,
    outerWidth: 0, outerHeight: 0, devicePixelRatio: 1,
  };
  // Illustrative possible verified owned window origin. No claim this was
  // the actual hosted window bounds (old raw could not reach that guard).
  const p = {
    phase: "move-posted", coordinateMode: "owned-window-relative-zero-outer",
    existingGrant: true, pid: 123, windowID: 5,
    x: 212, y: 264, windowX: 12, windowY: 40,
    windowWidth: 1280, windowHeight: 768,
    accessRequested: false, permissionsChanged: false, globalInputPosted: false,
  };
  assert.equal(exactMacHelperProof(p, v, 123, "move-posted"), true);
  for (const bad of [
    { coordinateMode: "dom-global-exact" }, { windowHeight: 769.5 },
    { x: 200 }, { y: 1304 }, { globalInputPosted: true },
    { existingGrant: false }, { windowX: NaN }, { pid: 124 },
  ]) assert.equal(exactMacHelperProof({...p, ...bad}, v, 123, "move-posted"), false);
  const observed={...p,coordinateMode:"owned-window-relative-zero-outer-observed-32",windowHeight:800};
  assert.equal(exactMacHelperProof(observed,v,123,"move-posted"),true);
  for(const invalid of [{windowHeight:799},{windowWidth:1279},{y:296},{coordinateMode:"owned-window-relative-zero-outer"}])
    assert.equal(exactMacHelperProof({...observed,...invalid},v,123,"move-posted"),false);
  assert.equal(exactMacHelperProof(observed,{...v,innerHeight:767},123,"move-posted"),false);
  for (const bad of [{ outerHeight: 768 }, { devicePixelRatio: 2 }])
    assert.equal(exactMacHelperProof(p, {...v, ...bad}, 123, "move-posted"), false);
});
test("native source checks pre-existing grant and exact owned front window twice, waits for trusted target confirmation, never global posts", () => {
  const swift = readFileSync(
    new URL("./e2e-native-macos-context-target.swift", import.meta.url),
    "utf8",
  );
  assert.match(swift, /require\(CGPreflightPostEventAccess\(\)/);
  assert.match(swift, /frontmostApplication\?\.processIdentifier == pid/);
  assert.match(swift, /canonical\(url.path\) == binary/);
  assert.match(swift, /covering.first, owner\(top\) == pid/);
  assert.match(swift, /equalCoordinate\(rect.minX, v.screenX\)/);
  assert.match(swift, /v.outerWidth == 0 && v.outerHeight == 0 && v.devicePixelRatio == 1/);
  assert.match(swift, /owned.count == 1, let rect = boundsFor\(owned\[0\]\)/);
  assert.match(swift, /equalCoordinate\(rect.width,v.innerWidth\), relativeHeight\(rect\)/);
  assert.match(swift, /point = CGPoint\(x: rect.minX \+ v.x, y: rect.minY \+ v.y\)/);
  assert.match(swift, /let initial = verifyTarget\(\)/);
  assert.match(swift, /readLine\(\)/);
  assert.match(swift, /confirmation == "confirmed-exact-conflict-row"/);
  assert.match(swift, /let final = verifyTarget\(\)/);
  assert.match(
    swift,
    /initial.id == final.id && initial.bounds == final.bounds/,
  );
  assert.match(swift, /event\(\.mouseMoved,\.right,initial\)\.postToPid\(pid\)/);
  assert.match(swift, /down.postToPid\(pid\)\s+up.postToPid\(pid\)/);
  assert.doesNotMatch(
    swift,
    /CGRequestPostEventAccess|CGEventPost\(|\.post\(tap:|AXIsProcessTrusted|NSAppleScript|\.activate\(/,
  );
});

test("compiled context helper path is bound to exact private fixture",()=>{
 assertMacContextHelperPath("/tmp/ge-native-mac.fixture","/tmp/ge-native-mac.fixture/native-mac-context-helper");
 for(const p of ["/tmp/native-mac-context-helper","/tmp/ge-native-mac.foreign/native-mac-context-helper","/tmp/ge-native-mac.fixture/swift"])assert.throws(()=>assertMacContextHelperPath("/tmp/ge-native-mac.fixture",p));
});
