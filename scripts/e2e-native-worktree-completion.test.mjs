import assert from "node:assert/strict";
import test from "node:test";
import {
  nativeWorktreeCreationComplete,
  nativeWorktreeRemovalDialog,
  nativeWorktreeRowMenu,
} from "./e2e-native-worktree.mjs";

const DIALOG = '[data-slot="dialog-content"][data-open]';
const TITLE = '[data-slot="dialog-title"]';
const PATH = "button[data-wt-page-path]";
const TRIGGER = 'button[data-slot="dropdown-menu-trigger"][aria-haspopup="menu"]';
const MENUS = '[data-slot="dropdown-menu-content"][data-open][role="menu"]';
const ITEMS = '[data-slot="dropdown-menu-item"][role="menuitem"]';

const el = ({
  text = "", attrs = {}, hidden = false, measured = true, style = {},
  disabled = false, children = {},
} = {}) => ({
  textContent: text,
  id: attrs.id ?? "",
  disabled,
  getAttribute: (name) => attrs[name] ?? null,
  hasAttribute: (name) => Object.hasOwn(attrs, name),
  closest: (selector) => {
    assert.equal(selector, "[hidden], [aria-hidden='true'], [inert]");
    return hidden ? {} : null;
  },
  getBoundingClientRect: () => ({width: measured ? 100 : 0, height: measured ? 20 : 0}),
  getClientRects: () => measured ? [{}] : [],
  style: {visibility: "visible", display: "block", opacity: "1", ...style},
  querySelectorAll: (selector) => children[selector] ?? [],
  querySelector: (selector) => children[selector]?.[0] ?? null,
});
const css = n => n.style;
const primaryPath = "/fixture/FixtureCheckout";
const linkedPath = "/fixture/FixtureLinked";
const linkedBranch = "e2e-native-linked";

function fixture({
  primary = true, open = false, path = primary ? primaryPath : linkedPath,
  branch = primary ? "main" : linkedBranch, repair = !primary,
  triggerLabel = "Actions for " + branch, triggerOpen = String(open),
  controls = "popup-owner", labelledBy = "trigger-owner",
  removeText = primary ? "Remove worktree… (primary)" : "Remove worktree…",
  removeDisabled = primary, hidden = false, extraMenu = false,
  duplicateItem = false, duplicateId = false, pending = false, dialog = null,
  rowKind = primary ? "Current · Primary" : "Linked", rowCurrent = primary,
} = {}) {
  const pathButton = el({attrs: {"data-wt-page-path": path}, disabled: primary});
  const name = el({text: branch, attrs: {title: branch}});
  const kind = el({text: rowKind});
  const trigger = el({attrs: {
    id: "trigger-owner", "aria-label": triggerLabel,
    "aria-expanded": triggerOpen, "aria-controls": controls,
  }});
  const row = el({hidden, attrs: {"data-current": rowCurrent ? "true" : null}, children: {
    [PATH]: [pathButton], "span[title]": [name], p: [kind], [TRIGGER]: [trigger],
  }});
  const repairButton = el({text: "Repair links"});
  const page = el({children: {
    "li.ge-worktree-row": [row],
    button: repair ? [pathButton, trigger, repairButton] : [pathButton, trigger],
  }});
  const remove = el({text: removeText, attrs: {
    id: "remove-owner", "data-variant": "destructive",
    "aria-disabled": removeDisabled ? "true" : null,
    ...(removeDisabled ? {"data-disabled": ""} : {}),
  }});
  const popup = el({attrs: {id: "popup-owner", "aria-labelledby": labelledBy}, children: {
    [ITEMS]: duplicateItem ? [remove, remove] : [remove],
  }});
  return el({children: {
    ".ge-worktrees-page": [page],
    "[id]": [trigger, ...(open ? [popup, remove] : []), ...(duplicateId ? [trigger] : [])],
    [MENUS]: open ? (extraMenu ? [popup, popup] : [popup]) : [],
    [DIALOG]: dialog ? [dialog] : [],
    "#wt-new-branch": pending ? [el()] : [],
  }});
}
const primaryMenu = (doc, open = true) =>
  nativeWorktreeRowMenu(doc, css, primaryPath, "main", false, true, open);
const linkedMenu = (doc, open = true) =>
  nativeWorktreeRowMenu(doc, css, linkedPath, linkedBranch, false, false, open);
const complete = doc => nativeWorktreeCreationComplete(doc, css, linkedPath, linkedBranch, false);

test("primary actual menu is uniquely bound to exact current primary and disabled removal", () => {
  assert.deepEqual(primaryMenu(fixture({open:true})), {
    triggerId:"trigger-owner", rowPath:primaryPath, repairAvailable:false,
    menuId:"popup-owner", removeId:"remove-owner", removeDisabled:true,
  });
  for (const options of [
    {removeDisabled:false}, {removeText:"Remove worktree…"},
    {triggerLabel:"Actions for alternate"}, {controls:"other-popup"},
    {labelledBy:"other-trigger"}, {extraMenu:true}, {duplicateItem:true},
    {duplicateId:true}, {hidden:true}, {rowCurrent:false}, {rowKind:"Linked"},
    {path:"/fixture/Other"}, {pending:true}, {triggerOpen:"false"},
  ]) assert.equal(primaryMenu(fixture({open:true,...options})), null);
});

test("closed exact primary can be reopened, foreign or open popup is not closed", () => {
  assert.deepEqual(primaryMenu(fixture(),false), {
    triggerId:"trigger-owner", rowPath:primaryPath, repairAvailable:false,
  });
  assert.equal(primaryMenu(fixture({open:true}),false),null);
});

test("linked menu must be enabled, same exact checkout and branch, never primary/current", () => {
  const actual=linkedMenu(fixture({primary:false,open:true}));
  assert.equal(actual.removeDisabled,false);
  assert.equal(actual.repairAvailable,true);
  for (const options of [
    {removeDisabled:true}, {removeText:"Remove worktree… (current)"},
    {rowCurrent:true}, {branch:"other-branch"}, {path:"/fixture/Other"},
    {controls:"foreign"}, {extraMenu:true}, {pending:true}, {hidden:true},
  ]) assert.equal(linkedMenu(fixture({primary:false,open:true,...options})),null);
});

test("inline create completion requires exact visible linked row, closed form/menu, Repair links", () => {
  assert.equal(complete(fixture({primary:false})),true);
  for (const options of [
    {pending:true}, {open:true}, {hidden:true}, {repair:false},
    {path:"/fixture/Other"}, {branch:"other-branch"}, {dialog:el()},
    {rowCurrent:true},
  ]) assert.equal(complete(fixture({primary:false,...options})),false);
  assert.equal(complete(fixture()),false);
});

test("normalized paths retain exact platform identity", () => {
  const raw="D:\\a\\_temp\\FixtureCheckout";
  const doc=fixture({open:true,path:raw});
  assert.equal(nativeWorktreeRowMenu(doc,css,"d:/a/_temp/fixturecheckout","main",true,true,true)?.removeDisabled,true);
  assert.equal(nativeWorktreeRowMenu(doc,css,"d:/a/_temp/fixturecheckout","main",false,true,true),null);
  assert.equal(nativeWorktreeRowMenu(fixture({open:true}),css,"/fixture/fixturecheckout","main",false,true,true),null);
  // Linux and macOS use the same exact case-sensitive POSIX normalization.
  assert.equal(nativeWorktreeRowMenu(fixture({open:true,path:primaryPath+"/"}),css,primaryPath,"main",false,true,true)?.removeDisabled,true);
});

const removal = ({path=linkedPath,name=linkedBranch,title="Delete this worktree?",hidden=false,duplicate=false}={}) =>
  el({hidden,children:{
    [TITLE]:[el({text:title})],
    span:duplicate?[el({text:path}),el({text:path})]:[el({text:path}),el({text:name})],
    '[data-slot="dialog-description"] span':[el({text:name})],
  }});
const removalDoc = (...dialogs) => el({children:{[DIALOG]:dialogs}});
const checkRemoval = doc => nativeWorktreeRemovalDialog(doc,css,linkedPath,linkedBranch,false);
test("confirmation must show exactly our linked checkout path and branch", () => {
  assert.equal(checkRemoval(removalDoc(removal())),true);
  for(const options of [
    {path:primaryPath},{name:"main"},{title:"Other dialog"},{hidden:true},{duplicate:true},
  ]) assert.equal(checkRemoval(removalDoc(removal(options))),false);
  assert.equal(checkRemoval(removalDoc(removal(),removal())),false);
  assert.equal(checkRemoval(removalDoc()),false);
});

test("exact serialized native DOM predicates preserve scope, hidden dialog and identity guards", () => {
  const runMenu = new Function("document","window","return ("+nativeWorktreeRowMenu.toString()+
    ")(document,window.getComputedStyle,"+[primaryPath,"main",false,true,true].map(v=>JSON.stringify(v)).join(",")+");");
  const win={getComputedStyle:css};
  assert.equal(runMenu(fixture({open:true}),win)?.removeDisabled,true);
  assert.equal(runMenu(fixture({open:true,removeDisabled:false}),win),null);
  const runCreate=new Function("document","window","return ("+nativeWorktreeCreationComplete.toString()+
    ")(document,window.getComputedStyle,"+[linkedPath,linkedBranch,false].map(v=>JSON.stringify(v)).join(",")+
    ",("+nativeWorktreeRowMenu.toString()+"));");
  assert.equal(runCreate(fixture({primary:false}),win),true);
  assert.equal(runCreate(fixture({primary:false,pending:true}),win),false);
  const runDelete=new Function("document","window","return ("+nativeWorktreeRemovalDialog.toString()+
    ")(document,window.getComputedStyle,"+[linkedPath,linkedBranch,false].map(v=>JSON.stringify(v)).join(",")+");");
  assert.equal(runDelete(removalDoc(removal()),win),true);
  assert.equal(runDelete(removalDoc(removal({path:primaryPath})),win),false);
});
