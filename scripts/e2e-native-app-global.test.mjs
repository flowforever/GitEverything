import assert from 'node:assert/strict';import test from 'node:test';
import { mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,symlinkSync } from 'node:fs';import os from 'node:os';import path from 'node:path';
import {REPO_HANDOFF_TITLE,seedLegacy,readLegacyProfile,assertLegacyPreserved,legacyFixture,readRepoHandoffSurface,exactRepoSurface,uniqueNewHandle,sameProcess,focusRestored,handoffForegroundReady,replaceOwnedSettings,assertOtherLegacyBytes,settingsDamageState,readSettingsDamageState} from './e2e-native-app-global.mjs';
test('real isolated legacy files, optional corruption retained, foreign or truncated data fails closed',()=>{
 const root=mkdtempSync(path.join(os.tmpdir(),'ge-native-e2e.'));try{const repo=path.join(root,'home','FixtureCheckout');mkdirSync(repo,{recursive:true});mkdirSync(path.join(root,'data'));
 const profile=seedLegacy(root,repo);const before=readLegacyProfile(root,repo,profile);assertLegacyPreserved(before,repo);
 for(const name of ['settings.json','mr-chats.json','pr-review-drafts.json','last-checkout.json'])assert.throws(()=>assertLegacyPreserved({...before,[name]:'{}'},repo));
 const s=JSON.parse(before['settings.json']);s.settings.recentRepos[0].path='/wrong';assert.throws(()=>assertLegacyPreserved({...before,'settings.json':JSON.stringify(s)},repo));
 assert.throws(()=>seedLegacy(root,repo));const f=path.join(profile,'last-checkout.json');rmSync(f);symlinkSync(path.join(profile,'settings.json'),f);assert.throws(()=>readLegacyProfile(root,repo,profile));
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('window handoff requires one different unique handle and exact preserved native repo surface',()=>{
 assert.equal(uniqueNewHandle(['main'],['main','detached']),'detached');for(const handles of [[],['main'],['main','main'],['other','detached'],['main','a','b']])assert.equal(uniqueNewHandle(['main'],handles),null);
 const repo='/fixture/repo',base={rows:1,diffs:1,diffContent:true,cards:['unstaged:e2e-file.txt'],headers:1,headerPath:true,headerSide:true,repoName:true,draft:'Native exact private unsubmitted draft',docks:0,active:[JSON.stringify(['repository',repo])]};assert.ok(exactRepoSurface(base,repo,false));
 for(const changed of [{rows:2},{diffs:0},{diffContent:false},{cards:[]},{cards:['unstaged:other']},{headers:2},{headerPath:false},{headerSide:false},{repoName:false},{draft:'wrong'},{docks:1},{active:[]}])assert.equal(exactRepoSurface({...base,...changed},repo,false),false);
 assert.ok(exactRepoSurface({...base,active:[],docks:1},repo,true));
});
test('actual process and focus oracles reject a PID reuse or keyboard restoration to a different control',()=>{
 const p=[{pid:'101',start:'42'}];assert.ok(sameProcess(p,p));for(const a of [[],[{pid:'101',start:'43'}],[...p,...p]])assert.equal(sameProcess(p,a),false);
 const f={palette:0,documentFocused:true,active:'DIV',row:'unstaged:e2e-file.txt'};assert.ok(focusRestored(f,f));for(const a of [{palette:1},{documentFocused:false},{active:'BODY'},{row:'unstaged:other'}])assert.equal(focusRestored({...f,...a},f),false);
});

test('handoff waits for actual distinct owned native focus; loading or wrong handle never passes',()=>{
 const expected={handle:'detached',pid:'22',mainWindow:'100',detached:true,title:REPO_HANDOFF_TITLE};
 const s={handle:'detached',sameProcess:true,owner:'22',documentFocused:true,window:'101',title:REPO_HANDOFF_TITLE};
 assert.ok(handoffForegroundReady(s,expected));for(const bad of [{documentFocused:false},{sameProcess:false},{owner:'33'},{window:'100'},{title:'wrong'},{title:'FixtureCheckout'},{title:'FixtureCheckout • other — GitEverything'},{title:'Other • main — GitEverything'},{title:'FixtureCheckout • main — Other'},{handle:'main'}])assert.equal(handoffForegroundReady({...s,...bad},expected),false);
 assert.ok(handoffForegroundReady({...s,handle:'main',window:'100'}, {...expected,handle:'main',detached:false}));
});

test('exact settings damage mutation refuses stale bytes and symlinks and preserves independent fixture records',()=>{
 const root=mkdtempSync(path.join(os.tmpdir(),'ge-native-e2e.'));try{
 const repo=path.join(root,'home','FixtureCheckout');mkdirSync(repo,{recursive:true});mkdirSync(path.join(root,'data'));
 const profile=seedLegacy(root,repo),before=readLegacyProfile(root,repo,profile);
 const corrupt='{"settings":';assert.throws(()=>replaceOwnedSettings(root,repo,profile,'wrong',corrupt));
 replaceOwnedSettings(root,repo,profile,before['settings.json'],corrupt);
 const failed=readLegacyProfile(root,repo,profile);
 assert.equal(failed['settings.json'],corrupt);assertOtherLegacyBytes(before,failed);
 assert.throws(()=>assertOtherLegacyBytes(before,{...failed,'mr-chats.json':'{}'}));
 replaceOwnedSettings(root,repo,profile,corrupt,before['settings.json']);
 assert.deepEqual(readLegacyProfile(root,repo,profile),before);
 const file=path.join(profile,'settings.json');rmSync(file);symlinkSync(path.join(profile,'mr-chats.json'),file);
 assert.throws(()=>replaceOwnedSettings(root,repo,profile,before['settings.json'],corrupt));
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('settings acceptance requires exact active section, checkbox, one save and unsaved state',()=>{
 const s={labels:1,labelFor:'checkbox',inputId:'checkbox',inputTag:'INPUT',inputType:'checkbox',inputHidden:'true',inputChecked:true,inputIdUnique:true,switches:1,switchId:'visible',switchIdUnique:true,switchParent:true,checked:'true',active:['settings'],rails:1,general:true,saveButtons:1,dirty:true};
 assert.ok(settingsDamageState(s,true,true));
 for(const bad of [{labels:2},{checked:'false'},{inputChecked:false},{inputHidden:null},{inputIdUnique:false},{switches:2},{switchId:'checkbox'},{switchIdUnique:false},{switchParent:false},{active:['repositories']},{active:['settings','repositories']},{rails:2},{general:false},{saveButtons:0},{dirty:false}])assert.equal(settingsDamageState({...s,...bad},true,true),false);
 assert.ok(settingsDamageState({...s,saveButtons:0,dirty:false},true,false));
});

test('real pinned Base UI switch markup: label owns hidden checkbox, visible sibling owns aria-checked',async()=>{
 const {JSDOM}=await import('jsdom');
 const React=await import('react');
 const dom=new JSDOM('<div id="root"></div>',{pretendToBeVisual:true,url:'https://fixture.invalid'});
 const saved=new Map();
 let root;
 try{
  for(const [name,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,HTMLElement:dom.window.HTMLElement,Element:dom.window.Element,Node:dom.window.Node,IS_REACT_ACT_ENVIRONMENT:true})){
   saved.set(name,Object.getOwnPropertyDescriptor(globalThis,name));
   Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
  }
  // JSDOM has no viewport layout; this is markup-only UT. No claim of native
  // visibility. Actual native driver uses real getClientRects/computed styles.
  dom.window.HTMLElement.prototype.getClientRects=function(){return this.closest('[hidden]')?[]:[{width:1,height:1}];};
  const {createRoot}=await import('react-dom/client');
  const {Switch}=await import('@base-ui/react/switch');
  const h=React.createElement,fixture=checked=>h(React.Fragment,null,
   h('button',{'data-work-tab':'settings','aria-selected':'true'},'Settings'),
   h('nav',{'aria-label':'Settings sections'},h('button',{'data-rail-item':'general','aria-current':'page'},'General')),
   h('section',null,h('div',null,h('label',{htmlFor:'fixture-hide-ai'},'Hide AI features')),
     h('div',null,h(Switch.Root,{id:'fixture-hide-ai','data-slot':'switch',checked},h(Switch.Thumb)))),
   checked?h('footer',{role:'status'},'You have unsaved changes',h('button',null,'Save changes')):null);
  root=createRoot(document.getElementById('root'));
  const selector='nav[aria-label="Settings sections"] button[data-rail-item="general"]';
  await React.act(async()=>root.render(fixture(false)));
  const label=document.querySelector('label');
  assert.equal(label.control.tagName,'INPUT');assert.equal(label.control.getAttribute('aria-checked'),null);
  const initial=readSettingsDamageState(document,selector);assert.ok(settingsDamageState(initial,false,false),JSON.stringify(initial));
  await React.act(async()=>root.render(fixture(true)));
  const dirty=readSettingsDamageState(document,selector);assert.ok(settingsDamageState(dirty,true,true),JSON.stringify(dirty));
  document.getElementById(dirty.switchId).setAttribute('aria-checked','false');
  assert.equal(settingsDamageState(readSettingsDamageState(document,selector),true,true),false);
 }finally{
  if(root)await React.act(async()=>root.unmount());
  dom.window.close();
  for(const [name,descriptor] of saved)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];
 }
});


test('authenticated 18121947493 actual Repo focus observations distinguish correct title from obsolete oracle',{skip:!process.env.GE_NATIVE_REPO_V6_RAW},async()=>{
 const {createHash}=await import('node:crypto'),{execFileSync}=await import('node:child_process');
 const archive=process.env.GE_NATIVE_REPO_V6_RAW;
 assert.equal(createHash('sha256').update(readFileSync(archive)).digest('hex'),'e3fe3ca2a8fe80777b668877b12eb40532db89e0f5949afc45b19c1c7786bf93');
 const read=n=>JSON.parse(execFileSync('unzip',['-p',archive,n],{encoding:'utf8'}));
 const evidence=read('native-case-evidence.json'),samples=read('native-handoff-detached-focus.json');
 assert.equal(evidence.sourceSha,'869272e1fee9947c1148ac41d59f1e16fb6782fd');assert.equal(evidence.sourceTree,'06b18818fc2a0df7ffe79224bd7edd45a1709828');assert.equal(evidence.outcome,'failed');
 assert.equal(evidence.error,'Timed out: actual product activates exact detached native window and focused WebView');
 assert.equal(samples.length,178);const {handle,owner,window:mainWindow}=samples[0];
 const expected={handle,pid:owner,mainWindow,detached:true,title:REPO_HANDOFF_TITLE};
 assert.equal(samples.filter(x=>handoffForegroundReady(x,{...expected,title:'FixtureCheckout'})).length,0);
 const exact=samples.filter(x=>handoffForegroundReady(x,expected));assert.equal(exact.length,175);
 assert.equal(new Set(exact.map(x=>x.window)).size,1);
 assert.ok(exact.every(x=>x.handle===handle&&x.sameProcess===true&&x.owner===owner&&x.documentFocused===true&&x.window!==mainWindow));
 assert.ok(!evidence.checks.some(x=>x.id==='GE-APP-006'));
});


test('active Diff header/card/pane exact source markup survives empty bulk selection but rejects stale, foreign or hidden content',async()=>{
 const {JSDOM}=await import('jsdom');const d=new JSDOM(`<div data-row="unstaged:e2e-file.txt" aria-selected="false"></div><header data-review-file-header><span class="diff-file-path"><span>e2e-file.txt</span><button>Copy</button></span><span>Unstaged</span></header><section data-review-flow-path="unstaged:e2e-file.txt" data-flow-current="true" data-review-flow-body="true"><div data-repo-search-staging="unstaged" data-diff-file-path="e2e-file.txt">base +changed</div></section><input placeholder="Commit title" value="Native exact private unsubmitted draft"><button aria-label="Move to Main Window"></button>`,{pretendToBeVisual:true});
 const w=d.window,doc=w.document;w.HTMLElement.prototype.getClientRects=function(){return this.closest('[hidden],[inert],[aria-hidden=true]')?[]:[{}]};Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent}});
 const check=()=>exactRepoSurface(readRepoHandoffSurface(doc,'[data-row="unstaged:e2e-file.txt"]','[data-diff-file-path="e2e-file.txt"]','input[placeholder="Commit title"]','e2e-file.txt'),'/fixture/repo',true);
 assert.ok(check());const card=doc.querySelector('section'),pane=card.firstElementChild,header=doc.querySelector('header'),label=header.lastElementChild,path=header.querySelector('.diff-file-path > span');
 for(const [node,key,value] of [[card,'data-flow-current','false'],[card,'data-review-flow-path','unstaged:other'],[card,'data-review-flow-body','false'],[pane,'data-repo-search-staging','staged'],[pane,'data-diff-file-path','other'],[pane,'hidden',''],[header,'inert','']]){const old=node.getAttribute(key);node.setAttribute(key,value);assert.equal(check(),false);old===null?node.removeAttribute(key):node.setAttribute(key,old);}
 for(const [node,value] of [[label,'Staged'],[path,'other'],[pane,'base']]){const old=node.textContent;node.textContent=value;assert.equal(check(),false);node.textContent=old;}
 const duplicate=header.cloneNode(true);doc.body.append(duplicate);assert.equal(check(),false);duplicate.remove();assert.ok(check());d.window.close();
});


test('authentic V8 raw 18121988957 reached exact native distinct title and failed before Close, never admitted',{skip:!process.env.GE_NATIVE_REPO_V8_RAW},async()=>{
 const {createHash}=await import('node:crypto'),{execFileSync}=await import('node:child_process'),archive=process.env.GE_NATIVE_REPO_V8_RAW;
 assert.equal(createHash('sha256').update(readFileSync(archive)).digest('hex'),'dfefab7544304164229cdd59b33a0839bea785d63f4555c5d7a293fef8c9a9dd');
 const read=n=>JSON.parse(execFileSync('unzip',['-p',archive,n],{encoding:'utf8'}));const e=read('native-case-evidence.json'),samples=read('native-handoff-detached-focus.json');
 assert.equal(e.sourceSha,'c8ea049f1736691312ec28b77ae577695fbf7c34');assert.equal(e.sourceTree,'aaafc82d40c50d9c9e42be119795b5538ac456f7');assert.equal(e.outcome,'failed');assert.equal(e.error,'Timed out: detached actual repo selected diff and unsent draft');assert.equal(samples.length,4);const {handle,owner,window:mainWindow}=samples[0];assert.ok(handoffForegroundReady(samples.at(-1),{handle,pid:owner,mainWindow,detached:true,title:REPO_HANDOFF_TITLE}));assert.ok(!e.checks.some(x=>x.id==='GE-APP-006'));
});
