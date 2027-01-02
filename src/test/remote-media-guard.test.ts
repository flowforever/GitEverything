import DOMPurify from "dompurify";
import { describe, expect, it } from "vitest";
import { ownsImageUrl } from "@/components/markdown/markdown-images";
import {
  BLOCKED_MEDIA,
  blockedMediaTarget,
  GUARDED_SRC,
  GUARDED_SRCSET,
  guardUntrustedHtml,
} from "@/components/markdown/remote-media-guard";

const TRACK = "https://tracker.invalid/pixel?unique=example";
const HOSTED =
  "https://github.com/user-attachments/assets/c162f463-c831-4173-8a80-4197acc4a8ac";

function guard(raw: string, hosted = false, media = true) {
  return guardUntrustedHtml(
    raw,
    (url) => ownsImageUrl(url, hosted ? "github.com" : null),
    media,
  );
}
function inspect(raw: string, hosted = false) {
  // Only the already guarded string reaches a browser parser.
  const safe = guard(raw, hosted);
  const doc = document.createElement("template");
  doc.innerHTML = DOMPurify.sanitize(safe);
  return doc.content;
}

describe("untrusted HTML passive remote media guard", () => {
  it.each([
    `<img src="${TRACK}">`,
    `<img src="&#104;ttps://tracker.invalid/pixel">`,
    '<img src="//tracker.invalid/pixel">',
    '<img src="https://user:password@tracker.invalid/pixel">',
    `<img srcset="${TRACK} 2x, https://tracker.invalid/second 3x">`,
    `<picture><source media="(prefers-color-scheme:dark)" srcset="${TRACK}"><img src="${TRACK}"></picture>`,
    `<div style="background:url(${TRACK});mask-image:url(${TRACK})">Text</div>`,
    `<style>@import url(${TRACK});div{background-image:url(${TRACK})}</style>`,
    `<table background="${TRACK}"><tr><td>Text</td></tr></table>`,
    `<iframe src="${TRACK}" srcdoc="<img src=${TRACK}>"></iframe>`,
    `<object data="${TRACK}"></object><embed src="${TRACK}">`,
    `<video src="${TRACK}" poster="${TRACK}"><source src="${TRACK}"></video>`,
    `<audio><source src="${TRACK}"><track src="${TRACK}"></audio>`,
    `<svg><image href="${TRACK}"/><use href="${TRACK}"/><rect fill="url(${TRACK})"/><foreignObject><img src="${TRACK}"></foreignObject></svg>`,
    `<math><annotation-xml encoding="text/html"><img src="${TRACK}"></annotation-xml></math>`,
    `<link rel="preload" as="image" href="${TRACK}"><meta http-equiv="refresh" content="0;url=${TRACK}"><base href="${TRACK}">`,
    `<input type="image" src="${TRACK}"><img src="${TRACK}" onerror="fetch('${TRACK}')">`,
    `<form action="${TRACK}"><button formaction="${TRACK}">Send</button></form>`,
    `<template><img src="${TRACK}"></template><noscript><img src="${TRACK}"></noscript>`,
    `<a href="https://example.invalid/page" ping="${TRACK}">Normal link</a>`,
    `<img src="${TRACK}" ${GUARDED_SRC}="docs/forged.png" data-repo-src="docs/forged.png">`,
    `<img srcset="data:image/png;base64,iVBORw0KGgo= 1x, ${TRACK} 2x">`,
    `<img srcset="data:image/png;base64,iVBORw0KGgo= 1x(${TRACK}), ${TRACK} 2x">`,
    "<img src='data:image/svg+xml,%3Csvg%20onload%3D1%3E'>",
    "<img src='data:image/png;base64,PHN2Zz48L3N2Zz4='>",
  ])("does not expose any automatic resource attribute: %s", (raw) => {
    const doc = inspect(raw);
    expect(
      doc.querySelector(
        "style,script,link,meta,base,iframe,object,embed,svg,math,video,audio,template,noscript,form",
      ),
    ).toBeNull();
    expect(
      doc.querySelector(
        "[style],[onerror],[ping],[poster],[background],[srcdoc],[action],[formaction]",
      ),
    ).toBeNull();
    expect(
      doc.querySelector(`[${GUARDED_SRC}],[${GUARDED_SRCSET}],[data-repo-src]`),
    ).toBeNull();
    for (const node of doc.querySelectorAll("[src],[srcset]")) {
      for (const attr of ["src", "srcset"]) {
        const value = node.getAttribute(attr);
        if (value !== null)
          expect(value).toMatch(
            /^data:image\/png;base64,iVBORw0KGgo=(?: 1x)?$/,
          );
      }
    }
  });

  it("routes exact owned and repo URLs through inert markers, not direct src", () => {
    const doc = inspect(
      `<picture><source srcset="${HOSTED} 1x, ${TRACK} 2x"><img src="docs/a.png"></picture>`,
      true,
    );
    expect(doc.querySelector("source")?.getAttribute(GUARDED_SRCSET)).toBe(
      `${HOSTED} 1x`,
    );
    expect(doc.querySelector("img")?.getAttribute(GUARDED_SRC)).toBe(
      "docs/a.png",
    );
    expect(doc.querySelector("[src],[srcset]")).toBeNull();
    expect(doc.querySelector(`a[${BLOCKED_MEDIA}]`)?.getAttribute("href")).toBe(
      TRACK,
    );
  });
  it("no selected forge context means even a known forge attachment is a deliberate link", () => {
    const doc = inspect(`<img src="${HOSTED}">`);
    expect(doc.querySelector("img")).toBeNull();
    expect(doc.querySelector(`a[${BLOCKED_MEDIA}]`)?.getAttribute("href")).toBe(
      HOSTED,
    );
  });
  it("preserves prose, safe links, forge reference markers and task checkboxes", () => {
    const doc = inspect(
      '<h2 id="heading">Title</h2><p><a href="https://example.invalid/">Link</a><a href="#" data-ref="pr" data-ref-num="1">#1</a><input type="checkbox" checked> Task</p>',
    );
    expect(doc.querySelector("h2#heading")?.textContent).toBe("Title");
    expect(
      doc.querySelector("a[href='https://example.invalid/']")?.textContent,
    ).toBe("Link");
    expect(
      doc.querySelector("a[data-ref='pr']")?.getAttribute("data-ref-num"),
    ).toBe("1");
    expect(doc.querySelector<HTMLInputElement>("input")?.disabled).toBe(true);
    expect(doc.querySelector<HTMLInputElement>("input")?.checked).toBe(true);
    expect(doc.querySelector(`a[${BLOCKED_MEDIA}]`)).toBeNull();
  });
  it("does not create nested interactive links or honor forged private markers", () => {
    const doc = inspect(
      `<a href="https://example.invalid/"><img src="${TRACK}"></a><a href="#" ${BLOCKED_MEDIA}="true">Forgery</a>`,
    );
    expect(doc.querySelectorAll("a")).toHaveLength(2);
    expect(doc.querySelector(`a[${BLOCKED_MEDIA}]`)).toBeNull();
    expect(doc.querySelector("a img")).toBeNull();
  });
  it("Jira uses the same inert parse without any image/media capability", () => {
    const safe = guard(
      `<p><a href="https://example.invalid/">Link</a><img src="${TRACK}"><audio src="${TRACK}"></audio></p>`,
      false,
      false,
    );
    expect(safe).not.toContain(TRACK);
    expect(safe).toContain('href="https://example.invalid/"');
  });
  it("explicit browser target rejects credentials, other schemes and relative destinations", () => {
    for (const raw of [
      "javascript:alert(1)",
      "file:///tmp/x",
      "//tracker.invalid/x",
      "https://u:p@tracker.invalid/x",
      "https:tracker.invalid",
    ]) {
      expect(blockedMediaTarget(raw)).toBeNull();
    }
    expect(blockedMediaTarget(TRACK)).toBe(TRACK);
  });
});
