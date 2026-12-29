// Build the developer handbook into the existing Pages artifact AFTER manual build.
// All API/code links refer to the same independently tested Preview source, not master.
import { readFile, writeFile, mkdir, copyFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";
const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, "../dist");
const out = join(dist, "developers");
const source = "https://github.com/flowforever/GitEverything";
const pin = "f7c9e501d2d8cf3caaa3145ad71871f920ef1016";
const guide = await readFile(join(root, "../../docs/extension-development.md"), "utf8");
const chapters = [
  ["", "Overview", "开发者入口", "Supported, reference-only and unavailable capabilities."],
  ["getting-started", "Getting started", "快速开始", "Create, validate, install and see a working static extension."],
  ["manifest", "Manifest & API", "Manifest 与版本", "Schema, engine compatibility, fields and exact example."],
  ["ui", "UI contributions", "界面与扩展点", "Repo, MR, My Work, themes, structured views and routes."],
  ["installation", "Install & distribute", "安装与分发", "Local, public GitHub, npm and private SDK artifacts."],
  ["permissions", "Permissions & lifecycle", "权限与生命周期", "Immutable snapshots, approvals, upgrades, revocation and restart."],
  ["rust-wasm", "Rust / WASM", "Rust / WASM", "Standalone Component authoring, quarantine and Worker boundary."],
  ["harness", "Agent Harness adapters", "Agent Adapter", "Codex, OpenCode, Pi and normalized protocol."],
  ["testing", "Test & debug", "测试与调试", "Offline tests, diagnostic logs and release checklist."],
  ["reference", "Source reference", "源码与参考", "Pinned API, SDK, CLI, UI and native implementation links."],
];
const groups = [["START HERE", [0, 1]], ["EXTENSION API", [2, 3, 4, 5]], ["RUNTIME & ADAPTERS", [6, 7]], ["DEVELOPER TOOLS", [8, 9]]];
const escape = (text) => text.replace(/[&<>"']/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]);
const headings = [...guide.matchAll(/^## (\d+)\. ([^\r\n]+)\r?$/gm)];
if (!guide.startsWith("# Extension developer guide / 插件开发指南\n") || headings.length !== chapters.length || headings.some((x,i)=>Number(x[1])!==i+1)) throw Error("Developer guide chapters must match exact navigation");
const appendix = headings.map((h,i)=>guide.slice(h.index+h[0].length,headings[i+1]?.index??guide.length).trim());
const intro = guide.slice(guide.indexOf("\n")+1,headings[0].index).trim();
const markdown = new Marked({walkTokens(token){
  if(token.type==="html")throw Error("Developer guide must not contain raw HTML");
  if(token.type==="image")throw Error("Developer guide images require reviewed local asset routing");
  if(token.type==="link" && !/^https:\/\//i.test(token.href))throw Error("Developer guide source links must be HTTPS: "+token.href);
}});
await stat(join(dist,"index.html")); await stat(join(dist,"en/index.html"));
await mkdir(out,{recursive:true});
const href=(rel,slug)=>rel+(slug?slug+"/":"");
function nav(rel,index) {
 return groups.map(([group,ids])=>`<section><h2>${group}</h2><ul>${ids.map(i=>{const [slug,title]=chapters[i];return `<li><a href="${href(rel,slug)}"${index===i?' aria-current="page"':''}>${escape(title)}</a></li>`;}).join("")}</ul></section>`).join("");
}
function search(rel,suffix) {return `<div class="dev-search"><label for="dev-search-${suffix}">Find a topic</label><input id="dev-search-${suffix}" data-search="" autocomplete="off" type="search" placeholder="例如 WASM, npm, Pi…"><div class="search-results" aria-live="polite" data-search-results="" data-root="${rel}"></div></div>`;}
for (let i=0;i<chapters.length;i++) {
 const [slug,title,zh,description]=chapters[i]; const rel=slug?"../":"./"; const manual=slug?"../../":"../"; const navHtml=nav(rel,i);
 const content = (i===0? await markdown.parse(intro):"") + await markdown.parse(appendix[i]);
 const hero=i===0?`<div class="dev-eyebrow">EXTENSION PLATFORM <span>DEVELOPER PREVIEW</span></div><h1>Build on GitEverything.</h1><p class="dev-lead">Extension Developer Portal · 插件开发者文档</p><p>Develop a declarative extension, package it safely, or explore typed Rust and Agent Harness reference APIs. Know exactly which features are available, and which are still blocked.</p><div class="dev-badges"><span>Engine 0.14.0</span><span>API 1.0.0</span><span>SDK 1.0.0-preview.1</span><a href="${source}/tree/${pin}">Source f7c9e501</a></div><div class="dev-hero-actions"><a class="dev-primary" href="getting-started/">Build your first extension →</a><a class="dev-secondary" href="manifest/">API reference</a></div><div class="dev-cards">${[3,4,6,7].map(n=>{const [route,name,zhText,desc]=chapters[n];return `<a class="dev-card" href="${route}/"><span>${escape(zhText)}</span><strong>${escape(name)} →</strong><small>${escape(desc)}</small></a>`;}).join("")}</div><h2>Capability and verification status</h2>`:`<div class="dev-eyebrow">EXTENSION PLATFORM <span>DEVELOPER PREVIEW</span></div><h1>${escape(title)}</h1><p class="dev-lead">${escape(zh)} · ${escape(description)}</p>`;
 const pagination=`<div class="dev-pagination">${i>0?`<a href="${href(rel,chapters[i-1][0])}">← ${escape(chapters[i-1][1])}</a>`:"<span></span>"}${i+1<chapters.length?`<a href="${href(rel,chapters[i+1][0])}">${escape(chapters[i+1][1])} →</a>`:"<span></span>"}</div>`;
 const html=`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="${escape(description)} GitEverything Extension Developer Preview."><title>${escape(title)} · GitEverything Developers</title><link rel="icon" href="${manual}assets/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="${manual}assets/manual.css"><link rel="stylesheet" href="${rel}developer.css"><script src="${rel}developer.js" defer></script></head>
<body class="developer-body"><a class="skip" href="#content">Skip to content</a><header class="top"><div class="top-inner"><a class="brand" href="${rel}"><img src="${manual}assets/icon.svg" width="32" height="32" alt="">GitEverything<span>Developers</span></a><div class="top-actions"><a class="language" href="${manual}en/">User manual</a><a class="download" href="${source}/tree/${pin}">Source</a></div></div></header><div class="layout dev-layout"><nav class="desktop-nav" aria-label="Developer guide">${search(rel,"desktop")}${navHtml}</nav><details class="mobile-nav"><summary>Developer guide · 开发目录</summary><nav aria-label="Developer guide">${search(rel,"mobile")}${navHtml}</nav></details><main id="content" tabindex="-1">${hero}${content}${pagination}<footer><a href="${source}/blob/master/docs/extension-development.md">View Markdown</a><a href="${manual}">中文用户手册</a><a href="${source}">GitHub repository</a><span>Preview source only; no production execution claim.</span></footer></main></div></body></html>`;
 const dest=join(out,slug); await mkdir(dest,{recursive:true});await writeFile(join(dest,"index.html"),html);
}
// Kept separate from user-manual locale registrations; only developer subtree added.
for (const file of ["developer.css","developer.js"])await copyFile(join(root,file),join(out,file));
await writeFile(join(out,"search.json"),JSON.stringify(chapters.map(([slug,title,zh,description],i)=>({slug,title,zh,description,text:(i===0?intro+" ":"")+appendix[i]}))));
console.log(`Built ${chapters.length} developer pages, checked HTTPS source links and preserved existing manual routes.`);
