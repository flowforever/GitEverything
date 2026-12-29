// Run after user-manual/build.mjs. Check all generated relative navigation and assets.
import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import { dirname, join, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
const dist = resolve(dirname(fileURLToPath(import.meta.url)), "../dist");
const routes = (await readdir(dist,{recursive:true,withFileTypes:true})).filter(e=>e.isFile()&&e.name==="index.html").map(e=>join(e.parentPath,e.name));
const developer=routes.filter(p=>relative(dist,p).split(/[\\/]/)[0]==="developers");
assert.equal(developer.length,10);
for(const name of ["index.html","en/index.html","developers/index.html","developers/getting-started/index.html","developers/rust-wasm/index.html"]) assert.ok((await stat(join(dist,name))).isFile());
for (const page of routes) {
 const html=await readFile(page,"utf8");
 for (const match of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
  const href=match[1]; if (href.startsWith("https://")||href.startsWith("#")) continue;
  assert.ok(!/^(?:[a-z][a-z\d+.-]*:|\/)|\\|[?#%]/i.test(href),`Unsupported generated link in ${relative(dist,page)}`);
  const to=resolve(dirname(page),href); const rel=relative(dist,to);
  assert.ok(rel!==".."&&!rel.startsWith("../")&&!rel.startsWith("..\\"),"Link escapes Pages artifact");
  const info=await stat(to);assert.ok(info.isFile()||info.isDirectory()&&(await stat(join(to,"index.html"))).isFile(),`${relative(dist,page)} -> ${href}`);
 }
}
for(const page of developer){const html=await readFile(page,"utf8");assert.match(html,/aria-label="Developer guide"/);assert.match(html,/DEVELOPER PREVIEW/);assert.match(html,/developer\.css/);assert.match(html,/developer\.js/);assert.match(html,/aria-current="page"/);}
for (const page of [join(dist,"index.html"),join(dist,"en/index.html")]) assert.match(await readFile(page,"utf8"),/href="(?:\.\/|\.\.\/)developers\/"/);
const search=JSON.parse(await readFile(join(dist,"developers/search.json"),"utf8"));assert.equal(search.length,10);assert.equal(new Set(search.map(x=>x.slug)).size,10);assert.ok(search.every(x=>x.text.length>0&&x.title&&x.zh&&x.description));
const landing=await readFile(join(dist,"developers/index.html"),"utf8");assert.match(landing,/f7c9e501/);assert.match(landing,/production execution/);assert.match(landing,/no successful production invocation/);
console.log(`Verified ${routes.length} static pages including ${developer.length} developer pages; local navigation, assets and search index valid.`);
