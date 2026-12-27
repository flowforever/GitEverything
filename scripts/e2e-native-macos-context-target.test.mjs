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
    devicePixelRatio: 1,
    nativeWindow:{label:"main",scale:1,innerX:12,innerY:40,innerWidth:1280,innerHeight:800,outerX:12,outerY:40,outerWidth:1280,outerHeight:800},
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
    coordinateMode: "tauri-native-inner-exact",
    innerX:12,innerY:40,innerWidth:1280,innerHeight:800,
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
test("exact native inner geometry replaces unreliable WK outer geometry, never assumes offset", () => {
  const nativeWindow={label:"main",scale:1,innerX:12,innerY:72,innerWidth:1280,innerHeight:768,outerX:12,outerY:40,outerWidth:1280,outerHeight:800};
  const v={x:200,y:224,screenX:0,screenY:1080,innerWidth:1280,innerHeight:768,outerWidth:0,outerHeight:0,devicePixelRatio:1,nativeWindow};
  const p={phase:"move-posted",coordinateMode:"tauri-native-inner-exact",existingGrant:true,pid:123,windowID:5,x:212,y:296,windowX:12,windowY:40,windowWidth:1280,windowHeight:800,innerX:12,innerY:72,innerWidth:1280,innerHeight:768,accessRequested:false,permissionsChanged:false,globalInputPosted:false};
  assert.equal(exactMacHelperProof(p,v,123,"move-posted"),true);
  for(const bad of [{y:264},{windowY:72},{innerY:40},{windowWidth:1278},{coordinateMode:"owned-window-relative-zero-outer"},{globalInputPosted:true},{existingGrant:false},{pid:124}])
    assert.equal(exactMacHelperProof({...p,...bad},v,123,"move-posted"),false);
  for(const bad of [{label:"other"},{scale:2},{innerY:39},{innerX:11},{innerHeight:767},{outerHeight:799},{outerWidth:1279},{outerY:NaN}])
    assert.equal(validMacViewport({...v,nativeWindow:{...nativeWindow,...bad}}),false);
  assert.equal(validMacViewport({...v,nativeWindow:undefined}),false);
  assert.equal(validMacViewport({...v,devicePixelRatio:2}),false);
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
  assert.match(swift, /equalCoordinate\(ownedRect.minX,n.outerX\)/);
  assert.match(swift, /equalCoordinate\(ownedRect.minY,n.outerY\)/);
  assert.match(swift, /owned.count == 1, let ownedRect = boundsFor\(owned\[0\]\)/);
  assert.match(swift, /let point = CGPoint\(x: n.innerX \+ v.x, y: n.innerY \+ v.y\)/);
  assert.match(swift, /n.innerWidth == v.innerWidth && n.innerHeight == v.innerHeight/);
  assert.doesNotMatch(swift, /relativeHeight|missingOuterGeometry/);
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
