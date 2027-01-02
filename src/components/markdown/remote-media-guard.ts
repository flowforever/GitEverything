// Parse untrusted HTML without a browser (and hence without resource loading)
// before any DOM parser, sanitizer or insertion can see a live URL attribute.
// Keep document formatting and the existing native repo/forge image path;
// never turn a raw external URL into a browser resource automatically.
import {
  html,
  parseFragment,
  serialize,
  type DefaultTreeAdapterTypes as Tree,
  defaultTreeAdapter as tree,
} from "parse5";
import { normalizeHref, parseSrcset, serializeSrcset } from "./markdown-images";

export const GUARDED_SRC = "data-ge-guarded-src";
export const GUARDED_SRCSET = "data-ge-guarded-srcset";
export const BLOCKED_MEDIA = "data-ge-blocked-media";

const DOCUMENT_TAGS = new Set(
  "a abbr b bdi bdo blockquote br button caption cite code col colgroup dd del details dfn div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i img input ins kbd label li mark ol p picture pre q rp rt ruby s samp small source span strong sub summary sup table tbody td tfoot th thead time tr u ul var wbr".split(
    " ",
  ),
);
const INTERACTIVE = new Set(["a", "button", "label"]);
const GLOBAL_ATTRS = new Set(["id", "class", "title", "lang", "dir", "role"]);
const LOCAL_ATTRS: Record<string, readonly string[]> = {
  a: ["href"],
  col: ["span"],
  colgroup: ["span"],
  details: ["open"],
  img: ["alt", "width", "height"],
  ol: ["start", "reversed", "type"],
  li: ["value"],
  q: [],
  source: ["media", "type", "width", "height"],
  td: ["colspan", "rowspan", "headers", "align"],
  th: ["colspan", "rowspan", "headers", "scope", "align"],
  time: ["datetime"],
};
const FORGE_REF_ATTRS = new Set(["data-ref", "data-ref-num", "data-ref-user"]);
const SRCSET_DESCRIPTOR = /^(?:\d+w|(?:\d+(?:\.\d+)?|\.\d+)x)$/;
const MAX_EXTERNAL_LINKS = 8;
const RASTER_DATA =
  /^data:image\/(png|jpeg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon);base64,([a-z0-9+/]+={0,2})$/i;

type Owns = (url: string) => boolean;
type Node = Tree.ChildNode;
type Element = Tree.Element;

function isElement(node: Node): node is Element {
  return "tagName" in node;
}
function value(node: Element, name: string) {
  return node.attrs.find((a) => a.name === name && !a.namespace)?.value;
}
function put(node: Element, name: string, value: string) {
  node.attrs.push({ name, value });
}

export function blockedMediaTarget(raw: string): string | null {
  const normalized = normalizeHref(raw);
  if (normalized.length > 4096 || !/^https?:\/\//i.test(normalized))
    return null;
  try {
    // Protocol-relative references have no trusted document origin here.
    const url = new URL(normalized);
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.username ||
      url.password
    ) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

function rasterData(raw: string) {
  if (raw.length > 16 * 1024 * 1024) return false;
  const parts = RASTER_DATA.exec(raw);
  if (!parts || parts[2].length % 4 !== 0) return false;
  try {
    // Refuse mislabeled SVG/HTML data before the browser sees it. Only check
    // a bounded signature prefix, never decode the full script-controlled input.
    const bytes = atob(parts[2].slice(0, 32));
    switch (parts[1].toLowerCase()) {
      case "png":
        return bytes.startsWith(
          String.fromCharCode(137, 80, 78, 71, 13, 10, 26, 10),
        );
      case "jpeg":
        return bytes.startsWith(String.fromCharCode(255, 216, 255));
      case "gif":
        return bytes.startsWith("GIF87a") || bytes.startsWith("GIF89a");
      case "webp":
        return bytes.startsWith("RIFF") && bytes.slice(8, 12) === "WEBP";
      case "avif":
        return (
          bytes.slice(4, 8) === "ftyp" &&
          ["avif", "avis"].includes(bytes.slice(8, 12))
        );
      case "bmp":
        return bytes.startsWith("BM");
      case "x-icon":
      case "vnd.microsoft.icon":
        return bytes.startsWith(String.fromCharCode(0, 0, 1, 0));
      default:
        return false;
    }
  } catch {
    return false;
  }
}

function cleanAttributes(node: Element) {
  const allowed = LOCAL_ATTRS[node.tagName] ?? [];
  return node.attrs.filter(({ name, namespace, value }) => {
    if (namespace) return false;
    // Preserve semantic formatting/highlighter classes, not arbitrary CSS.
    if (name === "class") return /^[a-z0-9_\-\s]*$/i.test(value);
    return (
      GLOBAL_ATTRS.has(name) ||
      allowed.includes(name) ||
      name.startsWith("aria-") ||
      (node.tagName === "a" && FORGE_REF_ATTRS.has(name))
    );
  });
}

function remember(blocked: Set<string>, raw: string) {
  const target = blockedMediaTarget(raw);
  if (target && blocked.size < MAX_EXTERNAL_LINKS) blocked.add(target);
}

function links(blocked: Set<string>, nested: boolean): Node[] {
  const result: Node[] = [];
  for (const target of blocked) {
    // Existing interactive anchors/buttons keep their own click semantics.
    // No nested active element, no automatic image or link-preview request.
    const node = tree.createElement(
      nested ? "span" : "a",
      html.NS.HTML,
      nested
        ? []
        : [
            { name: "href", value: target },
            { name: BLOCKED_MEDIA, value: "true" },
            { name: "rel", value: "noopener noreferrer" },
          ],
    );
    tree.insertText(
      node,
      nested
        ? "External media blocked"
        : `External media blocked · Open ${new URL(target).hostname} in browser`,
    );
    result.push(node);
  }
  return result;
}

function sourceAttributes(node: Element, owns: Owns, blocked: Set<string>) {
  const src = value(node, "src");
  const srcset = value(node, "srcset");
  node.attrs = cleanAttributes(node);
  if (node.tagName === "img" && src !== undefined) {
    if (owns(src)) put(node, GUARDED_SRC, src);
    else if (rasterData(src)) put(node, "src", src);
    else remember(blocked, src);
  }
  if (srcset !== undefined) {
    const candidates = parseSrcset(srcset).filter(({ url, descriptor }) => {
      if (descriptor !== "" && !SRCSET_DESCRIPTOR.test(descriptor))
        return false;
      if (owns(url) || rasterData(url)) return true;
      remember(blocked, url);
      return false;
    });
    const kept = serializeSrcset(candidates);
    if (kept !== "") {
      put(
        node,
        candidates.some(({ url }) => owns(url)) ? GUARDED_SRCSET : "srcset",
        kept,
      );
    }
  }
}
function hasImageSource(node: Element) {
  return ["src", "srcset", GUARDED_SRC, GUARDED_SRCSET].some(
    (name) => value(node, name) !== undefined,
  );
}

function clean(
  node: Node,
  owns: Owns,
  nested: boolean,
  media: boolean,
  pictureBlocked?: Set<string>,
): Node[] {
  if (!isElement(node)) {
    return node.nodeName === "#text" ? [node] : [];
  }
  if (node.namespaceURI !== html.NS.HTML) return [];
  const name = node.tagName;
  if (media && (name === "audio" || name === "video")) {
    const blocked = new Set<string>();
    remember(blocked, value(node, "src") ?? "");
    for (const child of node.childNodes) {
      if (isElement(child) && child.tagName === "source") {
        remember(blocked, value(child, "src") ?? "");
      }
    }
    return links(blocked, nested);
  }
  if (!DOCUMENT_TAGS.has(name)) return [];
  if (!media && ["picture", "img", "source"].includes(name)) return [];

  if (name === "picture") {
    const blocked = new Set<string>();
    node.attrs = cleanAttributes(node);
    node.childNodes = node.childNodes.flatMap((child) =>
      clean(child, owns, nested, media, blocked),
    );
    const hasAllowed = node.childNodes.some(
      (child) =>
        isElement(child) &&
        (child.tagName === "img" || child.tagName === "source") &&
        hasImageSource(child),
    );
    return [...(hasAllowed ? [node] : []), ...links(blocked, nested)];
  }
  if (name === "img" || name === "source") {
    const blocked = pictureBlocked ?? new Set<string>();
    sourceAttributes(node, owns, blocked);
    if (pictureBlocked) return [node];
    return [
      ...(name === "img" && hasImageSource(node) ? [node] : []),
      ...links(blocked, nested),
    ];
  }
  if (name === "input") {
    if (value(node, "type") !== "checkbox") return [];
    const checked = value(node, "checked") !== undefined;
    node.attrs = cleanAttributes(node);
    put(node, "type", "checkbox");
    put(node, "disabled", "");
    if (checked) put(node, "checked", "");
    return [node];
  }
  node.attrs = cleanAttributes(node);
  if (name === "button") put(node, "type", "button");
  node.childNodes = node.childNodes.flatMap((child) =>
    clean(child, owns, nested || INTERACTIVE.has(name), media),
  );
  return [node];
}

/** Existing native image routing decides what is owned. The browser never
 * sees an owned URL in a live src/srcset until the native loader has resolved
 * it to safe local bytes. Untrusted SVG, CSS, iframe, script, template and
 * unrecognized tags/attributes are deliberately not admitted. The app's
 * internally generated flowcharts are inserted separately after this guard. */
export function guardUntrustedHtml(
  raw: string,
  owns: Owns,
  media = true,
): string {
  try {
    const fragment = parseFragment(raw, { scriptingEnabled: false });
    fragment.childNodes = fragment.childNodes.flatMap((child) =>
      clean(child, owns, false, media),
    );
    return serialize(fragment);
  } catch {
    // Deep or malformed input must never fall back to the unguarded HTML.
    return "<p>Document preview unavailable</p>";
  }
}
