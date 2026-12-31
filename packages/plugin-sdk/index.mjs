import { decodeThemeResource } from "../plugin-api/theme-resource.mjs";
import schema from "../plugin-api/manifest.schema.json" with { type: "json" };
import { MANIFEST_LIMIT_BYTES, PLUGIN_API_VERSION, parseVersion, versionSatisfies } from "../plugin-api/index.mjs";

const utf8Length = value => new TextEncoder().encode(value).length;
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const reservedSegment = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/;
const stableVersion = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function validateSchema(value, rule, path, issues) {
  const fail = code => issues.push({path,code});
  if (rule.$ref) return validateSchema(value, schema.$defs[rule.$ref.split("/").at(-1)], path, issues);
  if (rule.oneOf) {
    const matched=rule.oneOf.filter(branch=>{const branchIssues=[];validateSchema(value,branch,path,branchIssues);return branchIssues.length===0;});
    if(matched.length!==1)fail("invalid-union");
    return;
  }
  if (rule.const !== undefined && value !== rule.const) return fail("invalid-literal");
  if (rule.enum && !rule.enum.includes(value)) return fail("invalid-enum");
  if (rule.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return fail("expected-object");
    for (const key of rule.required ?? []) if (!Object.hasOwn(value,key)) issues.push({path:path+"."+key,code:"required"});
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(rule.properties,key)) { fail("unknown-field"); continue; }
      validateSchema(value[key], rule.properties[key], path+"."+key, issues);
    }
  } else if (rule.type === "array") {
    if (!Array.isArray(value)) return fail("expected-array");
    if (value.length < (rule.minItems??0) || value.length > (rule.maxItems??Infinity)) return fail("array-size");
    if (rule.uniqueItems && value.some((x,i)=>value.slice(0,i).some(y=>same(x,y)))) fail("duplicate-item");
    value.forEach((item,i)=>validateSchema(item,rule.items??{},path+"["+i+"]",issues));
  } else if (rule.type === "boolean") {
    if(typeof value!=="boolean")fail("expected-boolean");
  } else if (rule.type === "integer") {
    if(!Number.isSafeInteger(value)||value<(rule.minimum??-Infinity)||value>(rule.maximum??Infinity))fail("invalid-integer");
  } else if (rule.type === "string") {
    if (typeof value !== "string") return fail("expected-string");
    if (utf8Length(value) > (rule.maxLength??Infinity) || value.length < (rule.minLength??0) ||
        (rule.minLength && !value.trim()) || (rule === schema.$defs.description && value !== "" && !value.trim())) fail("string-size");
    if (rule.pattern && !new RegExp(rule.pattern.replace(/\$$/, "(?![\\s\\S])"),"u").test(value)) fail("string-format");
    if (!value.isWellFormed()) fail("invalid-unicode");
  }
}

// The JSON source validator is deliberately stricter than JSON.parse: duplicate
// keys are invalid rather than silently replacing a manifest field.
export function assertUniqueKeys(source) {
  let i=0;
  const whitespace=()=>{while (/\s/.test(source[i]??"")) i++;};
  function string() {
    const start=i++;
    while (i<source.length) {
      if (source[i]==="\\") i+=2;
      else if (source[i++]==='"') return JSON.parse(source.slice(start,i));
    }
    throw new Error("invalid-json");
  }
  function value(depth) {
    if (depth>32) throw new Error("nesting-limit");
    whitespace();
    if (source[i]==='"') {string();return;}
    if (source[i]==="{" || source[i]==="[") {
      const object=source[i++]==="{", close=object?"}":"]", keys=new Set();
      whitespace();
      if(source[i]===close){i++;return;}
      while(i<source.length) {
        whitespace();
        if(object){
          if(source[i]!=='"')throw new Error("invalid-json");
          const key=string();
          if(keys.has(key))throw new Error("duplicate-key");
          keys.add(key); whitespace();
          if(source[i++]!==":")throw new Error("invalid-json");
        }
        value(depth+1); whitespace();
        const delimiter=source[i++];
        if(delimiter===close)return;
        if(delimiter!==",")throw new Error("invalid-json");
      }
      throw new Error("invalid-json");
    }
    const match=/^(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/.exec(source.slice(i));
    if(!match)throw new Error("invalid-json");
    i+=match[0].length;
  }
  value(0); whitespace();
  if(i!==source.length)throw new Error("invalid-json");
}

export function validateManifestText(source, options) {
  const issues=[];
  if(typeof source!=="string" || utf8Length(source)>MANIFEST_LIMIT_BYTES)
    return {ok:false,issues:[{path:"$",code:"manifest-size"}]};
  let manifest;
  try { assertUniqueKeys(source); manifest=JSON.parse(source); }
  catch (error) {
    const code=["duplicate-key","nesting-limit"].includes(error?.message)?error.message:"invalid-json";
    return {ok:false,issues:[{path:"$",code}]};
  }
  validateSchema(manifest,schema,"$",issues);
  if(issues.length) return {ok:false,issues};
  const idParts=manifest.id.split(".");
  if(idParts[0]!==manifest.publisher) issues.push({path:"$.id",code:"publisher-prefix"});
  if(idParts.some(part=>reservedSegment.test(part)) || manifest.publisher==="giteverything")
    issues.push({path:"$.id",code:"reserved-identity"});
  if(manifest.schemaVersion===1) {
    if(Object.hasOwn(manifest.contributes,"agentAdapters"))
      issues.push({path:"$.contributes.agentAdapters",code:"descriptor-schema-version"});
    if(!(manifest.contributes.reviewProfiles?.length || manifest.contributes.views?.length || manifest.contributes.themes?.length))
      issues.push({path:"$.contributes",code:"missing-contribution"});
  } else {
    if(manifest.permissions.length || manifest.contributes.reviewProfiles?.length ||
       manifest.contributes.views?.length || Object.hasOwn(manifest.contributes,"themes") || manifest.contributes.agentAdapters?.length !== 1)
      issues.push({path:"$.contributes",code:"descriptor-only"});
    for(const item of manifest.contributes.agentAdapters??[]){
      if(!parseVersion(item.providerVersion))
        issues.push({path:"$.contributes.agentAdapters",code:"invalid-provider-version"});
    }
  }
  if(Object.hasOwn(manifest.contributes,"themes")){
    if(manifest.schemaVersion!==1||manifest.permissions.length||manifest.contributes.reviewProfiles?.length||
      manifest.contributes.views?.length||Object.hasOwn(manifest.contributes,"agentAdapters"))
      issues.push({path:"$.contributes.themes",code:"theme-resource-only"});
    for(const item of manifest.contributes.themes??[]){
      if(!decodeThemeResource(item))issues.push({path:"$.contributes.themes",code:"invalid-theme-resource"});
    }
  }
  for(const key of ["reviewProfiles","views","agentAdapters","themes"]){
    const seen=new Set();
    for(const item of manifest.contributes[key]??[]){
      if(reservedSegment.test(item.id))issues.push({path:"$.contributes."+key,code:"reserved-identity"});
      if(seen.has(item.id))issues.push({path:"$.contributes."+key,code:"duplicate-id"});
      seen.add(item.id);
    }
  }
  const routeAllowed=(location,command)=>location==="repo.tab"
    ? ["repo.changes","repo.history","repo.worktrees"].includes(command)
    : location==="myWork.queue" && ["myWork.mine","myWork.mentioned","myWork.watched","myWork.issues","myWork.todos"].includes(command);
  function uniqueNodeIds(items,path){
    const seen=new Set();
    for(const item of items){
      if(reservedSegment.test(item.id)||seen.has(item.id))issues.push({path,code:"invalid-node-id"});
      seen.add(item.id);
    }
  }
  for(const view of manifest.contributes.views??[]){
    if(view.kind!=="structured")continue;
    const path="$.contributes.views.nodes";
    const flat=view.nodes.flatMap(node=>node.type==="stack"?[node,...node.children]:[node]);
    if(flat.length>16)issues.push({path,code:"view-node-budget"});
    uniqueNodeIds(flat,path);
    for(const node of flat){
      if(node.type==="markdown"){
        const lines=node.content.split("\n");
        if(lines.length>64||lines.some(line=>utf8Length(line)>512))issues.push({path,code:"markdown-line-budget"});
      }
      if(node.type==="button"&&!routeAllowed(view.location,node.commandId))issues.push({path,code:"unsupported-view-route"});
      if(node.type==="checklist")uniqueNodeIds(node.items,path);
      if(node.type==="table"){
        uniqueNodeIds(node.columns,path);uniqueNodeIds(node.rows,path);
        if(node.rows.some(row=>row.cells.length!==node.columns.length))issues.push({path,code:"table-cell-count"});
      }
    }
  }
  const permissionKeys=new Set();
  for(const {capability,scope} of manifest.permissions){
    const key=capability+":"+scope;
    if(permissionKeys.has(key))issues.push({path:"$.permissions",code:"duplicate-item"});
    permissionKeys.add(key);
  }
  if(!parseVersion(manifest.version))issues.push({path:"$.version",code:"invalid-version"});
  const hostMatch=typeof options?.appVersion==="string" ? stableVersion.exec(options.appVersion):null;
  const host=hostMatch?.slice(1,4).join(".");
  if(!versionSatisfies(host,manifest.engines.gitEverything))issues.push({path:"$.engines.gitEverything",code:"incompatible-engine"});
  if(!versionSatisfies(PLUGIN_API_VERSION,manifest.engines.pluginApi))issues.push({path:"$.engines.pluginApi",code:"incompatible-engine"});
  if(issues.length)return {ok:false,issues};
  return {ok:true,manifest,enableEligible:manifest.schemaVersion===1&&manifest.permissions.length===0};
}
