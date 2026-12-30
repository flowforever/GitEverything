// Private candidate core. Call only from an independently reviewed current
// retained-artifact launcher/one fixed native case. No entrypoint, fetch,
// build, provider, profile setup, App launch or historical admission.
// The native WebDriver session and appPid must come from the owned fixture.
import assert from "node:assert/strict";
import path from "node:path";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {constants,openSync,closeSync,fstatSync,lstatSync,readFileSync,readlinkSync,readdirSync,realpathSync,writeFileSync} from "node:fs";
const APP="8775814f664db67a238f583ad37c7e7b28ed77008d4de4e49b0d6c77cf5b5643";
const PROFILE="io.github.flowforever.giteverything.e2e";
const BRANCH="refs/heads/test/e2e-current-linux-fresh-host-app008-47b85579-pane-v5";
const ELEMENT="element-6066-11e4-a52e-4f735466cecf";
const hash=b=>createHash("sha256").update(b).digest("hex");
function plain(p,directory=false){
 assert.equal(realpathSync(p),p);const s=lstatSync(p);
 assert.ok(!s.isSymbolicLink()&&s.uid===process.getuid()&&!(s.mode&0o022));
 assert.ok(directory?s.isDirectory():s.isFile()&&s.nlink===1);return s;
}
function heldBytes(p,limit=2*1024*1024){
 plain(p);const fd=openSync(p,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{const a=fstatSync(fd);assert.ok(a.isFile()&&a.nlink===1&&a.uid===process.getuid()&&a.size<=limit);
 const bytes=readFileSync(fd);const b=fstatSync(fd);const c=lstatSync(p);
 assert.deepEqual([a.dev,a.ino,a.size,a.mtimeMs],[b.dev,b.ino,b.size,b.mtimeMs]);
 assert.deepEqual([b.dev,b.ino,b.size,b.mtimeMs],[c.dev,c.ino,c.size,c.mtimeMs]);assert.equal(bytes.length,a.size);return bytes;
 }finally{closeSync(fd);}
}
function procStart(pid){
 const s=readFileSync("/proc/"+pid+"/stat","utf8");assert.ok(s.startsWith(pid+" ("));
 const a=s.slice(s.lastIndexOf(")")+2).split(" ");assert.ok(a[0]!=="Z");assert.match(a[19],/^[0-9]+$/);return a[19];
}
function hosted(root,repo,out,appPid){
 const e=process.env;assert.equal(process.platform,"linux");assert.equal(e.GITHUB_ACTIONS,"true");assert.equal(e.RUNNER_ENVIRONMENT,"github-hosted");assert.equal(e.GITHUB_REPOSITORY,"flowforever/GitEverything");
 // Scope is fixed. The outer exact source guard must independently pin
 // this new branch/head and pass only fixed nonsecret literals through scrub.
 assert.equal(e.GITHUB_EVENT_NAME,"workflow_dispatch");assert.equal(e.GITHUB_REF,BRANCH);assert.equal(e.GE_NATIVE_NETWORK_ISOLATED,"1");assert.equal(e.GE_NATIVE_SCENARIO,"current-app008");assert.equal(e.GE_CURRENT_FORWARD_ROW,"app008");
 assert.equal(e.GIT_ALLOW_PROTOCOL,"file");assert.equal(e.GIT_CONFIG_GLOBAL,"/dev/null");assert.equal(e.GIT_CONFIG_NOSYSTEM,"1");
 for(const k of ["GH_TOKEN","GITHUB_TOKEN","GLAB_TOKEN","GITLAB_TOKEN","OPENAI_API_KEY","ANTHROPIC_API_KEY","SSH_AUTH_SOCK","GIT_DIR","GIT_WORK_TREE","HTTP_PROXY","HTTPS_PROXY","ALL_PROXY"])assert.equal(e[k],undefined,k);
 assert.equal(root,e.GE_NATIVE_DIR);assert.equal(repo,e.GE_NATIVE_REPO);assert.equal(out,e.GE_E2E_OUTPUT_DIR);assert.equal(path.dirname(root),realpathSync(e.RUNNER_TEMP));assert.equal(path.dirname(out),path.dirname(root));assert.match(path.basename(root),/^ge-native-e2e\.[A-Za-z0-9]+$/);assert.equal(repo,path.join(root,"home","FixtureCheckout"));
 for(const p of [root,repo,out,path.join(root,"home"),path.join(root,"data"),path.join(root,"gh-config"),path.join(root,"glab-config")])plain(p,true);
 const proof=JSON.parse(heldBytes(path.join(root,"network-isolation.json")));
 assert.equal(proof.scope,"disposable hosted Linux loopback-only network namespace");assert.equal(proof.scenario,e.GE_NATIVE_SCENARIO);assert.equal(proof.sourceSha,e.GITHUB_SHA);assert.equal(proof.fixtureRoot,root);assert.equal(proof.result,"running");assert.equal(proof.uid,process.getuid());
 for(const k of ["capabilitiesDropped","noNewPrivileges","credentialEnvironmentAllowlistOnly","loopbackOnly","noNonLoopbackRoutes","freshGhConfig","freshGlabConfig"])assert.equal(proof[k],true,k);
 assert.equal(proof.defaultRoute,false);assert.notEqual(proof.parentNetns,proof.privateNetns);assert.notEqual(proof.parentMountns,proof.privateMountns);
 assert.equal(readlinkSync("/proc/self/ns/net"),proof.privateNetns);assert.equal(readlinkSync("/proc/self/ns/mnt"),proof.privateMountns);
 assert.deepEqual(readdirSync("/sys/class/net"),["lo"]);assert.equal(readlinkSync("/proc/"+appPid+"/ns/net"),proof.privateNetns);
 assert.equal(readlinkSync("/proc/"+appPid+"/ns/mnt"),proof.privateMountns);
 const bin=path.join(root,"gitdesktop");assert.equal(e.GE_NATIVE_BIN,bin);assert.equal(readlinkSync("/proc/"+appPid+"/exe"),bin);
 assert.equal(lstatSync("/proc/"+appPid).uid,process.getuid());assert.equal(hash(heldBytes(bin,128*1024*1024)),APP);
 return procStart(appPid);
}
function gitSnapshot(repo){
 const q=(...args)=>{const r=spawnSync("/usr/bin/git",["-C",repo,"--no-optional-locks",...args],{encoding:null,timeout:10000,env:{PATH:"/usr/bin:/bin",HOME:process.env.HOME,GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null",GIT_ALLOW_PROTOCOL:"file"}});assert.equal(r.status,0,"owned fixture Git observation failed");return r.stdout;};
 const file=heldBytes(path.join(repo,"e2e-file.txt"));
 assert.equal(q("remote").toString(),"");
 return {head:q("rev-parse","HEAD").toString().trim(),indexSha256:hash(q("ls-files","--stage","-z")),worktreeSha256:hash(file),status:q("status","--porcelain=v1").toString(),branch:q("branch","--show-current").toString().trim()};
}
const activeRow='[data-row="unstaged:e2e-file.txt"]';
const title='section[aria-label="Commit form"] input[placeholder="Commit title"]';
const palette='[role="dialog"] input[aria-label="Search commands"]';
const stateScript=String.raw`const active=document.activeElement,s=getSelection(),vis=n=>!!n&&n.getClientRects().length>0&&!n.closest("[hidden],[inert],[aria-hidden=true]")&&getComputedStyle(n).visibility==="visible"; const selected=[...document.querySelectorAll('[data-row][aria-selected=true]')].filter(vis).map(n=>n.dataset.row);const code=s?.focusNode?.parentElement?.closest(".diff-line-content-raw,.diff-line-syntax-raw");const pane=code?.closest("[data-diff-file-path]");return {documentFocused:document.hasFocus(),selected,focusRow:active?.closest("[data-row]")?.dataset.row??null,editable:active?.matches(arguments[0])??false,value:active?.matches(arguments[0])?active.value:null,start:active?.matches(arguments[0])?active.selectionStart:null,end:active?.matches(arguments[0])?active.selectionEnd:null,palette:[...document.querySelectorAll(arguments[1])].filter(vis).length,paletteFocused:active?.matches(arguments[1])??false,menuFocused:!!active?.closest("[role=menu]"),codePath:pane?.dataset.diffFilePath??null,codeLine:code?.textContent??null,anchor:s?.anchorOffset??null,offset:s?.focusOffset??null,collapsed:s?.isCollapsed??null,text:s?.toString()??null};`;
function exactSelection(s){assert.equal(s.documentFocused,true);assert.deepEqual(s.selected,["unstaged:e2e-file.txt"]);}
function sameCaret(a,b){assert.deepEqual([a.codePath,a.codeLine,a.anchor,a.offset,a.collapsed,a.text],[b.codePath,b.codeLine,b.anchor,b.offset,b.collapsed,b.text]);}
// Read-only source-bound Settings rail contract. Native caller still holds
// exact app/handle and uses one trusted click; no DOM activation or fallback.
// Pure semantic geometry resolver. The document is supplied by the owned WebDriver session.
// Never clicks, focuses, changes selection, or resolves a caller-supplied selector.
export function exactNativePointerGeometry(doc,kind,{scroll=false,arm=false}={}){
 const view=doc.defaultView, rowSelector='[data-row="unstaged:e2e-file.txt"]', paneSelector='[data-diff-file-path="e2e-file.txt"]', shellSelector=paneSelector+'[data-repo-search-staging="unstaged"]', groupSelector=paneSelector+'[role="group"][aria-label="Diff of e2e-file.txt"]';
 const visible=n=>!!n&&n.isConnected&&n.getClientRects().length>0&&!n.closest("[hidden],[inert],[aria-hidden=true]")&&view.getComputedStyle(n).visibility==="visible";
 const diagnostic={kind,rowCount:0,paneCount:0,shellCount:0,groupCount:0,lineCount:0,glyphCount:0,clip:null,hit:false,reason:"unresolved"};
 if(!["row","code"].includes(kind))throw new Error("wrong exact pointer kind");
 if(view.__geCurrentForwardPointer){diagnostic.reason="already-armed";return diagnostic;}
 let target,rects;
 if(kind==="row"){
  const rows=[...doc.querySelectorAll(rowSelector)].filter(visible);diagnostic.rowCount=rows.length;
  if(rows.length!==1){diagnostic.reason="row-not-unique";return diagnostic;}
  target=rows[0];rects=[...target.getClientRects()];
 }else{
  diagnostic.paneCount=[...doc.querySelectorAll(paneSelector)].filter(visible).length;
  // Actual retained product has TWO matching elements: the interactive
  // DiffViewer staging shell and its DiffSurface named ARIA group.
  // The shell's path marker is set only when interactive, not kept/placeholder
  // or fetching; data-repo-search-staging proves the selected Unstaged side.
  const shells=[...doc.querySelectorAll(shellSelector)].filter(visible);diagnostic.shellCount=shells.length;
  if(shells.length!==1){diagnostic.reason="unstaged-shell-not-unique";return diagnostic;}
  const groups=[...shells[0].querySelectorAll(groupSelector)].filter(visible);diagnostic.groupCount=groups.length;
  if(groups.length===0){diagnostic.reason="named-diff-group-missing";return diagnostic;}
  const glyphs=[];
  for(const group of groups)for(const line of group.querySelectorAll(".diff-line-content-raw,.diff-line-syntax-raw")){
   if(!visible(line)||line.textContent!=="changed")continue;
   diagnostic.lineCount++;
   const walker=doc.createTreeWalker(line,view.NodeFilter.SHOW_TEXT);
   let offset=0;
   for(let node=walker.nextNode();node;node=walker.nextNode()){
    const length=node.length;
    if(offset<=2&&2<offset+length&&!node.parentElement.closest("button,a,svg")){
     const start=2-offset,range=doc.createRange();range.setStart(node,start);range.setEnd(node,start+1);
     // Nested vendor wrappers may expose the same exact text node. Deduplicate
     // only that physical glyph, not distinct visible lines or copies.
     if(!glyphs.some(g=>g.node===node&&g.start===start))glyphs.push({node,start,line,range});
    }
    offset+=length;
   }
  }
  diagnostic.glyphCount=glyphs.length;
  if(glyphs.length!==1){diagnostic.reason="glyph-not-unique";return diagnostic;}
  const glyph=glyphs[0];target=glyph.node.parentElement;rects=[...glyph.range.getClientRects()];
 }
 const clippedRect=r=>{
  let left=Math.max(0,r.left),top=Math.max(0,r.top),right=Math.min(view.innerWidth,r.right),bottom=Math.min(view.innerHeight,r.bottom);
  for(let n=target.parentElement;n&&n!==doc.documentElement;n=n.parentElement){
   const st=view.getComputedStyle(n),b=n.getBoundingClientRect();
   if(/^(auto|scroll|hidden|clip)$/.test(st.overflowX)){left=Math.max(left,b.left+n.clientLeft);right=Math.min(right,b.left+n.clientLeft+n.clientWidth);}
   if(/^(auto|scroll|hidden|clip)$/.test(st.overflowY)){top=Math.max(top,b.top+n.clientTop);bottom=Math.min(bottom,b.top+n.clientTop+n.clientHeight);}
  }
  return {left,top,right,bottom};
 };
 let point;
 for(const r of rects){
  const b=clippedRect(r);
  if(!(b.right>b.left&&b.bottom>b.top))continue;
  diagnostic.clip=Object.fromEntries(Object.entries(b).map(([k,v])=>[k,Math.round(v*100)/100]));
  // Probe only the actual clipped rectangle, not hardcoded screen coordinates.
  for(const fx of [0.5,0.25,0.75])for(const fy of [0.5,0.25,0.75]){
   const x=Math.floor(b.left+(b.right-b.left)*fx),y=Math.floor(b.top+(b.bottom-b.top)*fy);
   if(x>=b.left&&x<b.right&&y>=b.top&&y<b.bottom&&target.contains(doc.elementFromPoint(x,y))){point={x,y};break;}
  }
  if(point)break;
 }
 if(!point){diagnostic.reason=diagnostic.clip?"no-exact-hit":"clipped";
  if(scroll){target.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});diagnostic.scrolled=true;}
  return diagnostic;
 }
 diagnostic.hit=true;diagnostic.reason="exact-hit";Object.assign(diagnostic,point);
 if(arm){
  const events=[],listener=e=>{if(events.length<16)events.push({type:e.type,trusted:e.isTrusted,sameTarget:e.composedPath().includes(target),connected:target.isConnected});};
  const types=["pointerdown","pointerup","mousedown","mouseup","click","contextmenu"];
  for(const t of types)doc.addEventListener(t,listener,{capture:true,passive:true});
  view.__geCurrentForwardPointer={target,...point,events,listener,types};
 }
 return diagnostic;
}

export function settingsKeyboardPanel(doc){
 const visible=n=>!!n&&n.isConnected&&n.getClientRects().length>0&&!n.closest("[hidden],[inert],[aria-hidden=true]")&&doc.defaultView.getComputedStyle(n).visibility==="visible";
 const rails=[...doc.querySelectorAll('nav[aria-label="Settings sections"]')].filter(visible);
 if(rails.length!==1)return null;
 const rail=rails[0],buttons=[...rail.querySelectorAll("button[data-rail-item]")].filter(visible);
 const key=buttons.filter(n=>n.getAttribute("data-rail-item")==="keyboard"),active=buttons.filter(n=>n.getAttribute("aria-current")==="page");
 if(key.length!==1||key[0].textContent.trim()!=="Keyboard"||key[0].disabled||key[0].getAttribute("aria-disabled")==="true"||active.length!==1)return null;
 const headings=[...doc.querySelectorAll("h1")].filter(visible);
 const filter=[...doc.querySelectorAll('input[aria-label="Filter shortcuts"]')].filter(visible);
 if(headings.length!==1)return null;
 if(active[0]===key[0]&&headings[0].textContent.trim()==="Keyboard"&&filter.length===1&&!filter[0].disabled&&filter[0].getAttribute("aria-disabled")!=="true")return "keyboard";
 if(active[0].getAttribute("data-rail-item")==="general"&&active[0].textContent.trim()==="General"&&headings[0].textContent.trim()==="General"&&filter.length===0)return "general";
 return null;
}
export function canonicalOwnedPid(raw){
 assert.equal(typeof raw,"string");assert.match(raw,/^[1-9][0-9]{0,15}$/);
 const n=Number(raw);assert.ok(Number.isSafeInteger(n)&&n>0&&String(n)===raw);return n;
}
export async function runCurrentApp008({api,dom,until,appPid,root,repo,out,clickExact,screenshot}){
 assert.ok(Number.isSafeInteger(appPid)&&appPid>0);const start=hosted(root,repo,out,appPid),git=gitSnapshot(repo);
 assert.equal(git.branch,"main");assert.ok(git.status.includes("e2e-file.txt"));const mainHandle=await api("GET","/window");
 const xd=(...args)=>{const r=spawnSync("/usr/bin/xdotool",args,{encoding:"utf8",timeout:10000});assert.equal(r.status,0,"owned X11 input failed");return r.stdout.trim();};
 const window=xd("getactivewindow");assert.match(window,/^[0-9]+$/);assert.equal(xd("getwindowpid",window),String(appPid));
 const guard=async()=>{assert.equal(procStart(appPid),start);assert.equal(readlinkSync("/proc/"+appPid+"/exe"),path.join(root,"gitdesktop"));assert.equal(xd("getactivewindow"),window);assert.equal(xd("getwindowpid",window),String(appPid));assert.equal(await api("GET","/window"),mainHandle);assert.deepEqual(await api("GET","/window/handles"),[mainHandle]);assert.equal(await dom("return document.hasFocus()"),true);assert.deepEqual(gitSnapshot(repo),git);};
 const state=()=>dom(stateScript,[title,palette]);const samples=[];const observe=async(label)=>{await guard();const s=await state();samples.push({label,state:s});return s;};
 const key=async(k)=>{assert.ok(["ctrl+k","ctrl+f","ctrl+comma","Escape","Left","Right","Down","shift+Left"].includes(k));await guard();xd("key","--clearmodifiers",k);};
 const type=async(text)=>{assert.ok(["Command palette","private fixture draft"].includes(text));await guard();xd("type","--clearmodifiers","--",text);};
 // clickExact must be pre-reviewed unique visible/hit WebDriver adapter in
 // the same owned window. Never bypass or recover a failed native action.
 const click=async(selector)=>{await guard();await clickExact("css selector",selector);};
 const assertPalette=async(chord)=>{await key(chord);await until(async()=>{const s=await state();return s.palette===1&&s.paletteFocused&&s.documentFocused;},"exact owned palette focus");await key("Escape");await until(async()=>!(await state()).palette,"exact palette closed");};
 const readProfile=async()=>{
  const p=await api("POST","/execute/async",{script:"const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",args:[]});
  assert.equal(p,path.join(root,"data",PROFILE));plain(p,true);return p;
 };
 const profile=await readProfile(),settings=path.join(profile,"settings.json");
 const hotkeys=()=>{const data=JSON.parse(heldBytes(settings));assert.ok(data.settings&&typeof data.settings==="object");return data.settings.hotkeys??{};};
 await click(activeRow);const initial=await observe("row-before");exactSelection(initial);assert.equal(initial.focusRow,"unstaged:e2e-file.txt");
 assert.deepEqual(hotkeys(),{});await assertPalette("ctrl+k");const rowDefault=await until(async()=>{const s=await state();return s.focusRow===initial.focusRow&&s;},"exact default row restored");exactSelection(rowDefault);samples.push({label:"row-default",state:rowDefault});
 await key("ctrl+comma");const filter='input[aria-label="Filter shortcuts"]',keyboard='nav[aria-label="Settings sections"] button[data-rail-item="keyboard"]';
 const panel=()=>dom("return ("+settingsKeyboardPanel.toString()+")(document)");
 const initialPanel=await until(async()=>{await guard();return await panel();},"actual exact Settings rail and selected General or Keyboard");
 await screenshot("current-app008-settings-initial");
 let keyboardClicked=false;
 if(initialPanel==="general"){await guard();assert.equal(await panel(),"general");await click(keyboard);keyboardClicked=true;}
 await until(async()=>{await guard();return await panel()==="keyboard";},"actual exact selected Keyboard rail heading and filter");
 samples.push({label:"actual-keyboard-settings",initialPanel,keyboardClicked,currentPanel:"keyboard"});await screenshot("current-app008-settings-keyboard");
 await click(filter);assert.equal(await dom("return document.activeElement===document.querySelector(arguments[0])",[filter]),true);await type("Command palette");
 await click('button[aria-label^="Shortcut for Command palette:"]');await key("ctrl+f");
 await until(()=>dom("return document.body.innerText.includes('was taken from \"Focus the filter\", which is now unbound.')"),"exact visible binding conflict");
 await guard();await clickExact("xpath",'//button[normalize-space(.)="Save changes"]');
 await until(()=>{const h=hotkeys();return h["command-palette"]==="mod+f"&&h["focus-filter"]===null;},"actual private durable remap");
 assert.deepEqual(hotkeys(),{"command-palette":"mod+f","focus-filter":null});
 await key("Escape");await until(()=>dom("return !document.querySelector(arguments[0])&&!!document.querySelector(arguments[1])",[filter,activeRow]),"actual return to Repo");
 await click(activeRow);await key("ctrl+k");assert.equal((await state()).palette,0);await assertPalette("ctrl+f");
 const rowRemap=await observe("row-remap");exactSelection(rowRemap);assert.equal(rowRemap.focusRow,initial.focusRow);
 await click('section[aria-label="Commit form"] button[aria-label="Commit"][aria-expanded="false"]');await click(title);
 assert.equal((await state()).value,"");assert.equal((await state()).editable,true);await type("private fixture draft");await key("Left");
 const draft=await observe("draft-before");assert.equal(draft.value,"private fixture draft");assert.equal(draft.start,draft.value.length-1);assert.equal(draft.end,draft.start);
 await assertPalette("ctrl+f");const draftAfter=await observe("draft-after");assert.deepEqual([draftAfter.value,draftAfter.start,draftAfter.end],[draft.value,draft.start,draft.end]);assert.equal(draftAfter.editable,true);
 await key("Left");assert.equal((await state()).start,draft.start-1);
 // Exact native W3C pointer input: target choice is limited to one visible
 // fixture row or one changed code glyph, never an arbitrary selector.
 // Arm passive observations on the held DOM object. No programmatic focus,
 // click, range selection or DOM mutation; only a read-only geometry Range.
 const pointer=async(kind,button)=>{
  assert.ok(kind==="row"&&button===2||kind==="code"&&button===0);
  await guard();
  const resolve=(scroll,arm)=>dom("return ("+exactNativePointerGeometry.toString()+")(document,arguments[0],{scroll:arguments[1],arm:arguments[2]})",[kind,scroll,arm]);
  const report=record=>writeFileSync(path.join(out,"current-app008-pointer-"+kind+".json"),JSON.stringify(record,null,2),{flag:"w"});
  const first=await resolve(true,false);report({stage:kind,initial:first});
  try{
   await until(async()=>{await guard();const q=await resolve(false,false);report({stage:kind,initial:first,latest:q});return q.hit;},"exact "+kind+" owned target settled");
  }finally{await screenshot("current-app008-pointer-"+kind);}
  await guard();
  const request=await resolve(false,true);
  report({stage:kind,initial:first,armed:request});
  assert.ok(request?.hit&&Number.isSafeInteger(request.x)&&Number.isSafeInteger(request.y),"exact "+kind+" owned target geometry unavailable");
  try{
   await guard();
   assert.equal(await dom("const p=window.__geCurrentForwardPointer;return !!p?.target?.isConnected&&p.events.length===0&&p.target.contains(document.elementFromPoint(p.x,p.y))"),true);
   await api("POST","/actions",{actions:[{type:"pointer",id:"current-native-forward-exact",parameters:{pointerType:"mouse"},actions:[{type:"pointerMove",duration:100,origin:"viewport",x:request.x,y:request.y},{type:"pointerDown",button},{type:"pointerUp",button}]}]});
   const events=await dom("const p=window.__geCurrentForwardPointer;return p?.events??[]");
   const expected=kind==="row"?"contextmenu":"click";
   const observed=events.filter(e=>e.type===expected);
   assert.equal(observed.length,1);assert.deepEqual(observed[0],{type:expected,trusted:true,sameTarget:true,connected:true});
   samples.push({label:kind+"-actual-input",events});
  }finally{
   await api("DELETE","/actions");
   await dom("const p=window.__geCurrentForwardPointer;if(p){for(const t of p.types)document.removeEventListener(t,p.listener,true);delete window.__geCurrentForwardPointer;}return true");
  }
 };
 await pointer("row",2);
 await until(()=>dom('return [...document.querySelectorAll("[role=menu]")].filter(n=>n.getClientRects().length>0).length===1'),"one visible exact file menu");
 await key("Down");const menu=await observe("menu-key");assert.equal(menu.menuFocused,true);assert.equal(menu.palette,0);
 await key("Escape");await until(()=>dom('return ![...document.querySelectorAll("[role=menu]")].some(n=>n.getClientRects().length>0)'),"actual menu dismissed");exactSelection(await observe("menu-closed"));
 await pointer("code",0);
 await until(async()=>{const q=await state();return q.codePath==="e2e-file.txt"&&q.codeLine==="changed"&&q.collapsed;},"actual exact code glyph caret");
 const code=await observe("code-initial");await key("Right");const advanced=await observe("code-before-palette");
 assert.equal(advanced.codeLine,code.codeLine);assert.equal(advanced.offset,code.offset+1);assert.equal(advanced.collapsed,true);
 await assertPalette("ctrl+f");const codeAfter=await until(async()=>{const q=await state();return q.codeLine===advanced.codeLine&&q.offset===advanced.offset&&q.collapsed===advanced.collapsed&&q; },"exact code caret restored");sameCaret(codeAfter,advanced);samples.push({label:"code-after-palette",state:codeAfter});
 await key("Right");const next=await observe("code-next");assert.equal(next.codeLine,advanced.codeLine);assert.equal(next.offset,advanced.offset+1);
 await key("shift+Left");const range=await observe("backward-before");assert.equal(range.codeLine,next.codeLine);assert.equal(range.collapsed,false);assert.equal(range.anchor,next.offset);assert.equal(range.offset,next.offset-1);assert.equal(range.text.length,1);
 await assertPalette("ctrl+f");const restored=await until(async()=>{const q=await state();return q.codeLine===range.codeLine&&q.anchor===range.anchor&&q.offset===range.offset&&!q.collapsed&&q.text===range.text&&q;},"actual backwards code selection restored");sameCaret(range,restored);samples.push({label:"backward-after",state:restored});exactSelection(restored);
 await screenshot("current-app008-native-final");
 await guard();const receipt={scope:"current native APP008 selected UI semantics only; no historical or signed admission",samples,hotkeys:hotkeys(),gitBefore:git,gitAfter:gitSnapshot(repo),sourceSha:process.env.GITHUB_SHA,appSha256:APP,caseAdmission:false,nativeExecutionObservedOnlyIfHosted:true};
 writeFileSync(path.join(out,"current-app008-native.json"),JSON.stringify(receipt,null,2),{flag:"wx"});return receipt;
}
export {sameCaret,exactSelection};
