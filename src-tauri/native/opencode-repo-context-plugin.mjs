/**
 * Bundled OpenCode 2.3.2 user-local read-only Repo Context tool.
 * Structural Promise Plugin (Plugin.define is identity at the pinned release).
 * Only loaded by the separately opted-in native owned child; no credential,
 * arbitrary capability, URL, shell, MCP registration, or provider discovery.
 * Native actor, NOT this plugin or a model field, owns permission and run.
 */
import { createConnection } from "node:net";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { isAbsolute, basename } from "node:path";

const ID = "giteverything.repo-context-bridge";
const TOOL = "giteverything_repo_context";
const PROTOCOL = "ge-local-opencode-capability/1";
const CONTRACT = "fc335c28ca9327f210af431c6d75a421299dbfe82662a9a89d31b1c7b8662de6";
const MAX_FRAME = 8192;
const MAX_CALLS = 64;
const MAX_WAIT_MS = 150000;
const safeError = () => new Error("GitEverything Repo Context is unavailable or was denied");
const exact = (v, keys) => !!v && typeof v === "object" && !Array.isArray(v) &&
  Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const hex = (v, n) => typeof v === "string" && v.length === n && /^[0-9a-f]+$/.test(v) && /[1-9a-f]/.test(v);
const id = (v, prefix) => typeof v === "string" && v.startsWith(prefix) &&
  v.length > prefix.length && v.length <= 128 && /^[A-Za-z0-9_-]+$/.test(v);
const label = (v, max=128) => typeof v === "string" && v.length > 0 &&
  [...v].length <= max && !/[\u0000-\u001f\u007f-\u009f]/u.test(v);
const oid = v => typeof v === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(v);
const generation = v => typeof v === "string" && /^(0|[1-9][0-9]{0,19})$/.test(v) && BigInt(v) <= 18446744073709551615n;
function endpoint(value, platform) {
  if (typeof value !== "string" || value.includes("\0")) return false;
  if (platform === "win32") return /^\\\\\.\\pipe\\ge-oc-capability-[0-9a-f]{32}$/.test(value);
  if (platform !== "linux" && platform !== "darwin") return false;
  return isAbsolute(value) && Buffer.byteLength(value) <= 100 &&
    /^ge-oc-capability-[0-9a-f]{32}\.sock$/.test(basename(value)) &&
    !value.split("/").some(part => part === "." || part === "..");
}
function bootstrap(ctx, platform) {
  const o = ctx?.options;
  if (ctx?.app?.version !== "2.3.2" || !exact(o, ["endpoint","generation","sessionID","directory"]) ||
      !endpoint(o.endpoint, platform) || !hex(o.generation,32) || !id(o.sessionID,"ses_") ||
      !label(o.directory,4096) || ctx?.location?.directory !== o.directory) throw safeError();
  return Object.freeze({...o});
}
function pack(value) {
  const line = JSON.stringify(value);
  if (typeof line !== "string" || Buffer.byteLength(line) >= MAX_FRAME) throw safeError();
  return Buffer.from(line + "\n","utf8");
}
function decode(frame) {
  if (!Buffer.isBuffer(frame) || frame.length < 2 || frame.length > MAX_FRAME ||
      frame.at(-1) !== 10 || frame.subarray(0,-1).includes(10) || frame.includes(13)) throw safeError();
  const line = new TextDecoder("utf-8",{fatal:true}).decode(frame.subarray(0,-1));
  const value = JSON.parse(line);
  // Canonical compact response grammar also rejects duplicate keys,
  // alternate encodings, extra whitespace and unconsumed records.
  if (JSON.stringify(value) !== line) throw safeError();
  return value;
}
const joins = ["protocol","generation","sessionID","messageID","callID","nonce"];
function same(row, request) {
  return joins.every(k => row[k] === request[k]);
}
function offer(row, request) {
  if (!exact(row, ["type",...joins,"receipt"]) || row.type !== "offer" ||
      !same(row,request) || !hex(row.receipt,64)) throw safeError();
  return row.receipt;
}
function result(row, request, receipt) {
  if (!exact(row,["type",...joins,"receipt","value"]) || row.type !== "result" ||
      !same(row,request) || row.receipt !== receipt) throw safeError();
  const v = row.value;
  if (!exact(v,["repository","worktree","base","head","generation"]) ||
      !label(v.repository) || !label(v.worktree) || !oid(v.base) || !oid(v.head) ||
      v.base.length !== v.head.length || !generation(v.generation)) throw safeError();
  return {repository:v.repository,worktree:v.worktree,base:v.base,head:v.head,generation:v.generation};
}
function requestFor(o, input, c, nonce) {
  if (!exact(input,[]) || c?.sessionID !== o.sessionID || !id(c?.messageID,"msg_") ||
      typeof c?.id !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(c.id) ||
      !label(c?.agent) || !(c?.signal instanceof AbortSignal) || c.signal.aborted ||
      !hex(nonce,64)) throw safeError();
  return {type:"invoke",protocol:PROTOCOL,generation:o.generation,sessionID:o.sessionID,
    messageID:c.messageID,callID:c.id,nonce,capability:"giteverything.repo-context",
    version:"1.0.0",operation:"read-context",contractDigest:CONTRACT,args:null};
}
function accepted(request, receipt) {
  return {type:"accept",...Object.fromEntries(joins.map(k=>[k,request[k]])),receipt};
}
async function openNative(endpointValue) {
  // This exact OS-local path is supplied by native private bootstrap.
  // No TCP/HTTP or renderer-provided endpoints. No reconnect.
  const socket = createConnection({path:endpointValue});
  let closed = false;
  const close = () => { if (!closed){closed = true;socket.destroy();} };
  try {
    const timer = setTimeout(() => socket.destroy(safeError()), 5000);
    try { await once(socket,"connect"); } finally { clearTimeout(timer); }
    if (closed || socket.destroyed) throw safeError();
    const iterator = socket[Symbol.asyncIterator]();
    return {
      close,
      async write(value) {
        if (closed || socket.destroyed) throw safeError();
        const frame = pack(value);
        try { await new Promise((resolve,reject)=>socket.write(frame,e=>e?reject(safeError()):resolve())); }
        finally { frame.fill(0); }
      },
      async read() {
        if (closed || socket.destroyed) throw safeError();
        let buffer = Buffer.alloc(0);
        try {
          for (;;) {
            const part = await iterator.next();
            if (part.done || !Buffer.isBuffer(part.value) ||
                buffer.length + part.value.length > MAX_FRAME) throw safeError();
            const next = Buffer.concat([buffer, part.value]);
            buffer.fill(0);buffer = next;
            const newline = buffer.indexOf(10);
            if (newline !== -1) {
              if (newline !== buffer.length-1) throw safeError();
              return decode(buffer);
            }
          }
        } finally { buffer.fill(0); }
      },
    };
  } catch { close();throw safeError(); }
}
/** Test-only injection exercises the same fixed executor without a live socket. */
export function createBridgePlugin(open = openNative, entropy = () => randomBytes(32).toString("hex"), platform = process.platform) {
  return {
    id: ID,
    async setup(ctx) {
      const o = bootstrap(ctx,platform);
      let channel, busy = false, retired = false;
      const used = new Set();
      const retire = () => { retired=true;channel?.close(); };
      const registration = await ctx.tool.transform(editor => {
        editor.add({
          name: TOOL,
          description: "Read the approved GitEverything repository and worktree context. Native user consent is required for each call.",
          input: {type:"object",properties:{},additionalProperties:false},
          options:{codemode:false,permission:TOOL},
          async execute(input,context) {
            if (retired || busy || used.size >= MAX_CALLS) throw safeError();
            let req;
            try { req = requestFor(o,input,context,entropy()); } catch { throw safeError(); }
            const key = req.messageID+"\0"+req.callID;
            if (used.has(key)) throw safeError();
            used.add(key);busy = true;
            const abort = () => retire();
            context.signal.addEventListener("abort",abort,{once:true});
            const timer = setTimeout(retire,MAX_WAIT_MS);
            try {
              if (context.signal.aborted || retired) throw safeError();
              if (!channel) {
                channel = await open(o.endpoint);
                if (retired || context.signal.aborted) { channel.close();throw safeError(); }
              }
              await channel.write(req);
              const receipt = offer(await channel.read(),req);
              if (retired || context.signal.aborted) throw safeError();
              await channel.write(accepted(req,receipt));
              const output = result(await channel.read(),req,receipt);
              if (retired || context.signal.aborted) throw safeError();
              // Only fixed typed capability result is model-facing; no
              // local endpoint, receipt, nonce or native authority data.
              return {content:JSON.stringify(output)};
            } catch { retire();throw safeError(); }
            finally {clearTimeout(timer);context.signal.removeEventListener("abort",abort);busy=false;}
          }
        });
      });
      return async () => { retire();await registration.dispose(); };
    },
  };
}
export default createBridgePlugin();
