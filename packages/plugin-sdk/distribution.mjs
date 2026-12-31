/** Deterministic private developer artifacts. Never publishes or installs. */
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SDK = ["index", "source-resolver", "harness-reference", "harness-trust", "harness-release", "pi-rpc-reference", "opencode-v2-reference", "worker-invocation", "capability-services", "user-mode-host"];
const DOCS = ["README.md", "HARNESS-ADAPTER-CONFORMANCE.md", "HARNESS-EXCLUSIVE-PI-QUEUE-REFERENCE.md", "HARNESS-LIFECYCLE-REFERENCE.md", "HARNESS-TRUST.md", "OPENCODE-V2-REFERENCE.md", "PI-RPC-REFERENCE.md", "WORKER-INVOCATION.md", "USER-MODE-HOST.md", "DISTRIBUTION.md"];
const API = ["index.mjs", "index.d.mts", "manifest.schema.json", "theme-resource.mjs", "theme-resource.d.mts", "capability-manifest.mjs", "capability-manifest.d.mts", "capability-manifest.schema.json", "user-mode-host.schema.json"];
const EXAMPLES = ["structured-dashboard", "harness-descriptor", "passive-workflow-guide"];
const sha = (bytes, algorithm = "sha256") => createHash(algorithm).update(bytes).digest("hex");
const require = (condition, reason) => { if (!condition) throw new Error(reason); };
const data = (value) => Buffer.from(JSON.stringify(value, null, 2) + "\n");
function readSource(root, relative) {
  const path = join(root, relative), info = lstatSync(path);
  require(realpathSync(path) === path && info.isFile() && !info.isSymbolicLink() && info.nlink === 1 && info.size <= 1024 * 1024, "invalid source file: " + relative);
  const bytes = readFileSync(path);
  require(bytes.length === info.size, "source changed: " + relative);
  return bytes;
}
function entry(name, bytes, mode = 0o644) {
  require(/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(name) && !name.split("/").some(p => p === "." || p === ".."), "unsafe archive name");
  require(Buffer.byteLength("package/" + name) <= 100 && Buffer.isBuffer(bytes) && [0o644, 0o755].includes(mode), "invalid archive member");
  return { name, bytes, mode };
}
// Fixed, canonical USTAR, uid/gid/mtime=0, no links/PAX or file metadata from
// the host. The app's inert source resolver accepts this same format.
export function packPrivate(entries) {
  const sorted = [...entries].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  require(new Set(sorted.map(e => e.name.toLowerCase())).size === sorted.length, "duplicate archive member");
  const blocks = [];
  for (const { name, bytes, mode } of sorted.map(e => entry(e.name, e.bytes, e.mode))) {
    const h = Buffer.alloc(512);
    const put = (value, at, width) => { const b = Buffer.from(value); require(b.length <= width, "tar field overflow"); b.copy(h, at); };
    const octal = (value, at, width) => put(value.toString(8).padStart(width - 1, "0") + "\0", at, width);
    put("package/" + name, 0, 100); octal(mode, 100, 8); octal(0, 108, 8); octal(0, 116, 8);
    octal(bytes.length, 124, 12); octal(0, 136, 12); h.fill(32, 148, 156); put("0", 156, 1);
    put("ustar\0", 257, 6); put("00", 263, 2);
    put(h.reduce((n, b) => n + b, 0).toString(8).padStart(6, "0") + "\0 ", 148, 8);
    blocks.push(h, bytes, Buffer.alloc((512 - bytes.length % 512) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks), { level: 9, mtime: 0 });
}
function sdkPackage(root) {
  const pkg = JSON.parse(readSource(root, "packages/plugin-sdk/package.json"));
  require(pkg.private === true && !pkg.scripts && !pkg.dependencies && !pkg.optionalDependencies && !pkg.peerDependencies, "private dependency-free SDK only");
  const expectedExports = Object.fromEntries(SDK.map(n => [n === "index" ? "." : "./" + n, { types: "./" + n + ".d.mts", default: "./" + n + ".mjs" }]));
  require(JSON.stringify(pkg.exports) === JSON.stringify(expectedExports) && JSON.stringify(pkg.bin) === JSON.stringify({ "ge-harness-release": "./harness-release-cli.mjs" }), "review new SDK exports first");
  const files = [];
  // Preserve all implementation/declaration bytes and their sibling API
  // relationship, without adding a registry dependency or rewriting imports.
  for (const n of SDK) for (const suffix of [".mjs", ".d.mts"]) files.push(entry("sdk/" + n + suffix, readSource(root, "packages/plugin-sdk/" + n + suffix)));
  files.push(entry("sdk/harness-release-cli.mjs", readSource(root, "packages/plugin-sdk/harness-release-cli.mjs"), 0o755));
  files.push(entry("sdk/harness-trust.schema.json", readSource(root, "packages/plugin-sdk/harness-trust.schema.json")));
  for (const n of DOCS) files.push(entry(n, readSource(root, "packages/plugin-sdk/" + n)));
  for (const n of ["distribution-smoke.mjs", "distribution-smoke.mts"]) files.push(entry("examples/" + n, readSource(root, "packages/plugin-sdk/" + n)));
  for (const n of API) files.push(entry("plugin-api/" + n, readSource(root, "packages/plugin-api/" + n)));
  for (const n of ["LICENSE", "NOTICE"]) files.push(entry(n, readSource(root, n)));
  files.push(entry("wit/user-mode-host.wit", readSource(root, "plugin-host/wit/user-mode-host/plugin.wit")));
  const exports = Object.fromEntries(Object.entries(pkg.exports).map(([name, target]) => [name, { types: "./sdk/" + target.types.slice(2), default: "./sdk/" + target.default.slice(2) }]));
  const metadata = { ...pkg, exports, bin: { "ge-harness-release": "./sdk/harness-release-cli.mjs" }, files: files.map(f => f.name).sort() };
  files.push(entry("package.json", data(metadata)));
  return { filename: "giteverything-plugin-sdk-" + pkg.version + ".tgz", entries: files };
}
function developerVersion(root) {
  const sdk=JSON.parse(readSource(root,"packages/plugin-sdk/package.json"));
  require(/^\d+\.\d+\.\d+-preview\.\d+$/.test(sdk.version),"invalid developer SDK preview version");
  return sdk.version;
}
function cliPackage(root) {
  const pkg=JSON.parse(readSource(root,"packages/plugin-cli/package.json"));
  require(pkg.name==="@giteverything/plugin-cli"&&pkg.version===developerVersion(root)&&pkg.private===true&&pkg.type==="module"&&
    JSON.stringify(pkg.bin)===JSON.stringify({"ge-plugin":"./cli.mjs"})&&
    JSON.stringify(pkg.scripts)===JSON.stringify({test:"node --test ./cli.test.mjs"})&&
    !pkg.dependencies&&!pkg.optionalDependencies&&!pkg.peerDependencies,"unexpected CLI package contract");
  const files=["cli.mjs","pack.mjs","templates.mjs","test-contract.mjs"].map(n=>entry("cli/"+n,readSource(root,"packages/plugin-cli/"+n),n==="cli.mjs"?0o755:0o644));
  // Preserve the exact source's relative imports, including its reviewed
  // private SDK/API closure. No registry resolution or rewritten code.
  for(const n of SDK)files.push(entry("plugin-sdk/"+n+".mjs",readSource(root,"packages/plugin-sdk/"+n+".mjs")));
  files.push(entry("plugin-sdk/harness-trust.schema.json",readSource(root,"packages/plugin-sdk/harness-trust.schema.json")));
  for(const n of API.filter(n=>!n.endsWith(".d.mts")))files.push(entry("plugin-api/"+n,readSource(root,"packages/plugin-api/"+n)));
  files.push(entry("README.md",readSource(root,"packages/plugin-cli/README.md")));
  for(const n of ["LICENSE","NOTICE"])files.push(entry(n,readSource(root,n)));
  const metadata={name:pkg.name,version:pkg.version,private:true,type:"module",license:pkg.license,
    bin:{"ge-plugin":"./cli/cli.mjs"},files:files.map(f=>f.name).sort()};
  files.push(entry("package.json",data(metadata)));
  return {filename:"giteverything-plugin-cli-"+pkg.version+".tgz",entries:files};
}
function apiPackage(root) {
  const pkg=JSON.parse(readSource(root,"packages/plugin-api/package.json"));
  require(pkg.name==="@giteverything/plugin-api"&&pkg.version===developerVersion(root)&&pkg.private===true&&pkg.type==="module"&&
    !pkg.scripts&&!pkg.dependencies&&!pkg.optionalDependencies&&!pkg.peerDependencies,"unexpected API package contract");
  const expected=["README.md",...API].sort();
  require(JSON.stringify([...pkg.files].sort())===JSON.stringify(expected),"review new API members first");
  const expectedExports={".":{types:"./index.d.mts",default:"./index.mjs"},"./manifest.schema.json":"./manifest.schema.json",
    "./theme-resource.mjs":{types:"./theme-resource.d.mts",default:"./theme-resource.mjs"},
    "./capability-manifest":{types:"./capability-manifest.d.mts",default:"./capability-manifest.mjs"},
    "./capability-manifest.schema.json":"./capability-manifest.schema.json","./user-mode-host.schema.json":"./user-mode-host.schema.json"};
  require(JSON.stringify(pkg.exports)===JSON.stringify(expectedExports),"review new API exports first");
  const files=expected.map(n=>entry(n,readSource(root,"packages/plugin-api/"+n)));
  for(const n of ["LICENSE","NOTICE"])files.push(entry(n,readSource(root,n)));
  files.push(entry("package.json",data({...pkg,files:files.map(f=>f.name).sort()})));
  return {filename:"giteverything-plugin-api-"+pkg.version+".tgz",entries:files};
}
function examplePackage(root, name) {
  const files = ["manifest.json", "README.md"].map(n => entry(n, readSource(root, "examples/plugins/" + name + "/" + n)));
  const manifest = JSON.parse(files[0].bytes);
  require(manifest.id === "example." + name && manifest.runtime.kind === "declarative" && manifest.permissions.length === 0 && manifest.activationEvents.length === 0, "example must remain inert");
  const pkg = { name: "@giteverything/example-" + name, version: manifest.version, private: true, license: "Apache-2.0", gitEverything: { manifest: "manifest.json" }, files: files.map(f => f.name) };
  files.push(entry("package.json", data(pkg)));
  return { filename: "giteverything-example-" + name + "-" + manifest.version + ".tgz", entries: files };
}
export function distributionArtifacts(root = realpathSync(ROOT)) {
  require(root === realpathSync(root), "noncanonical source root");
  return [sdkPackage(root), cliPackage(root), apiPackage(root), ...EXAMPLES.map(n => examplePackage(root, n))].map(({ filename, entries }) => {
    const bytes = packPrivate(entries);
    return { filename, bytes, receipt: { filename, size: bytes.length, sha256: sha(bytes), integrity: "sha512-" + createHash("sha512").update(bytes).digest("base64"), members: entries.map(e => ({ path: "package/" + e.name, size: e.bytes.length, sha256: sha(e.bytes), mode: e.mode })).sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0) } };
  });
}
export function writeDistribution(out) {
  require(resolve(out) === out && realpathSync(dirname(out)) === dirname(out), "use a new absolute output directory");
  mkdirSync(out, { mode: 0o700 });
  const artifacts = distributionArtifacts();
  for (const artifact of artifacts) writeFileSync(join(out, artifact.filename), artifact.bytes, { flag: "wx", mode: 0o600 });
  writeFileSync(join(out, "distribution-receipt.json"), data({ schema: 1, private: true, published: false, runtimeAuthority: false, artifacts: artifacts.map(a => a.receipt) }), { flag: "wx", mode: 0o600 });
  return artifacts.map(a => a.receipt);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  require(process.argv.length === 4 && process.argv[2] === "--out", "usage: node packages/plugin-sdk/distribution.mjs --out /absolute/new/directory");
  console.log(JSON.stringify(writeDistribution(resolve(process.argv[3])), null, 2));
}
