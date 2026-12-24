import assert from "node:assert/strict";
import { test } from "node:test";
import {
  gitLabFileIconData,
  gitLabFolderOpenPath,
  gitLabFolderPath,
} from "../src/features/pulls/gitlab-file-icon-data.ts";
import {
  fileExtensionIcons,
  fileNameIcons,
  reviewFileIconKind,
  threeFileExtensionIcons,
  twoFileExtensionIcons,
} from "../src/features/pulls/gitlab-file-icon-map.ts";

test("the pinned GitLab filename and extension tables resolve bundled icons", () => {
  for (const table of [
    fileNameIcons,
    threeFileExtensionIcons,
    twoFileExtensionIcons,
    fileExtensionIcons,
  ]) {
    for (const icon of Object.values(table)) {
      assert.ok(Object.hasOwn(gitLabFileIconData, icon), icon);
    }
  }
  assert.equal(reviewFileIconKind("src/example.d.ts"), "typescript-def");
  assert.equal(reviewFileIconKind("src/example.test.tsx"), "test-jsx");
  assert.equal(reviewFileIconKind("src/example.tsx"), "react");
  assert.equal(reviewFileIconKind("src/example.TS"), "typescript");
  assert.equal(reviewFileIconKind("config/.gitlab-ci.yml"), "gitlab");
  assert.equal(reviewFileIconKind("constructor"), "file");
  assert.equal(reviewFileIconKind("x.__proto__"), "file");
  assert.equal(reviewFileIconKind("foo.unknown"), "file");
});

test("all 188 file icons are local static SVG image data and folder shapes differ", () => {
  assert.equal(Object.keys(gitLabFileIconData).length, 188);
  for (const [id, uri] of Object.entries(gitLabFileIconData)) {
    assert.match(uri, /^data:image\/svg\+xml;base64,/u, id);
    const svg = Buffer.from(uri.slice(uri.indexOf(",") + 1), "base64").toString();
    assert.match(svg, /^<svg\b/u, id);
    assert.doesNotMatch(svg, /<(?:script|foreignObject)\b|\bon\w+=/iu, id);
    assert.doesNotMatch(svg, /\b(?:href|src)=["'](?!#)/iu, id);
  }
  assert.notEqual(gitLabFolderPath, gitLabFolderOpenPath);
});
