import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(
  new URL("../src/features/pulls/review-workbench.css", import.meta.url),
  "utf8",
);
const source = readFileSync(
  new URL("../src/features/pulls/RemotePrView.tsx", import.meta.url),
  "utf8",
);
const rule = (selector) => css.split(`${selector} {`)[1]?.split("}")[0] ?? "";

test("Review and AI Chat headers use the same fixed toolbar height, without a second metadata row", () => {
  assert.match(
    rule(".review-workbench-nav"),
    /height: var\(--mr-review-nav-height/,
  );
  assert.match(
    rule(".review-workbench-chat-header"),
    /height: var\(--mr-review-nav-height/,
  );
  assert.match(rule(".review-workbench-nav-meta"), /flex: 1 1 0;/);
  const toolbar = source.slice(
    source.indexOf("  const chrome = ("),
    source.indexOf("  const conversationChrome = ("),
  );
  assert.match(
    toolbar,
    /<ReviewNavMetadata[\s\S]+?\/>[\s\S]+?<div className="review-workbench-nav-actions">[\s\S]+?<ReviewOpenLocally[\s\S]+?<\/nav>/,
  );
  assert.doesNotMatch(toolbar, /<div className="review-workbench-nav-meta"/);
});

test("Source shrinks before author and target without stretching a short branch; theme accent comes from the active theme", () => {
  assert.match(
    rule(".review-workbench-nav-branches .review-workbench-nav-branch-source"),
    /flex: 0 1 auto;/,
  );
  assert.match(
    rule(".review-workbench-nav-branches .review-workbench-nav-branch-source"),
    /min-width: 2\.125rem;/,
  );
  assert.match(
    rule(".review-workbench-nav-branch-copy"),
    /display: inline-flex;/,
  );
  assert.match(rule(".review-workbench-nav-branch-copy"), /cursor: pointer;/);
  assert.match(
    rule(".review-workbench-nav-branches .review-workbench-nav-branch-target"),
    /flex: none;/,
  );
  assert.match(rule(".review-workbench-nav-author"), /flex: none;/);
  assert.match(
    css,
    /\.review-workbench-nav-author,\s*\.review-workbench-nav-author-full,\s*\.review-workbench-nav-branch-target > span:first-child\s*\{\s*color: var\(--primary\);/,
  );
});
