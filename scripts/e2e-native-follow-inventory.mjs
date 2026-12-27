// Actual All Files UI has a different contract from the Changes-only list:
// inventory row keys, current file, and its dedicated filter. No synthetic UI
// mutation. The exact real Git diff remains independently required.
export const followInventoryFilter='input[aria-label="Filter repository files"][placeholder="Filter files by path"]';
export function followInventoryRow(path) {
  return '[data-inventory-path='+JSON.stringify(path)+'][data-inventory-folder="false"][data-inventory-unreadable="false"] > button[data-inventory-row='+JSON.stringify('file:'+path)+'][title='+JSON.stringify(path)+']';
}
export function readFollowInventory(doc,file){
  const shown=n=>n.getClientRects().length>0&&!n.closest('[hidden],[inert]');
  const query=s=>[...doc.querySelectorAll(s)].filter(shown);
  const scopes=query('button[role="switch"][aria-label="All files"]');
  const filters=query('input[aria-label="Filter repository files"][placeholder="Filter files by path"]');
  const current=query('button[data-inventory-row][aria-current="true"]').map(n=>{
    const parent=n.closest('[data-inventory-path]'),p=parent?.getAttribute('data-inventory-path');
    return {path:p,key:n.getAttribute('data-inventory-row'),title:n.getAttribute('title'),file:parent?.getAttribute('data-inventory-folder')==='false'&&parent?.getAttribute('data-inventory-unreadable')==='false'};
  });
  const row=query('[data-inventory-path='+JSON.stringify(file)+'][data-inventory-folder="false"][data-inventory-unreadable="false"] > button[data-inventory-row='+JSON.stringify('file:'+file)+'][title='+JSON.stringify(file)+']');
  const target=row.length===1?row[0]:null;
  const stage=target?[...target.parentElement.querySelectorAll('button[aria-label='+JSON.stringify('Stage '+file)+']')].filter(shown):[];
  const badge=target?[...target.querySelectorAll('[title="Git change during agent activity"]')].filter(shown).map(n=>n.textContent.trim()):[];
  const diff=query('[data-repo-search-staging="unstaged"][data-diff-file-path='+JSON.stringify(file)+']');
  return {all:scopes.length===1&&scopes[0].getAttribute('aria-checked')==='true',filterCount:filters.length,focused:filters.length===1&&doc.hasFocus()&&doc.activeElement===filters[0],current,
    rowCount:row.length,stageCount:stage.length,stageEnabled:stage.length===1&&!stage[0].disabled,badge,
    diffCount:diff.length,diffContent:diff.length===1&&diff[0].textContent.includes('Synthetic observed '+file)};
}
export function exactInventoryScope(s){return s?.all===true&&s.filterCount===1;}
export function exactInventoryObservedRow(s){return exactInventoryScope(s)&&s.rowCount===1&&s.stageCount===1&&s.stageEnabled===true&&JSON.stringify(s.badge)===JSON.stringify(['Observed Git change']);}
export function exactInventoryCurrent(s,file){
  // WebDriver object serialization may sort properties; field identity and
  // the exact key set, not JSON insertion order, are the contract.
  if(!exactInventoryObservedRow(s)||!Array.isArray(s.current)||s.current.length!==1||s.diffCount!==1||s.diffContent!==true)return false;
  const row=s.current[0];
  return !!row&&typeof row==='object'&&!Array.isArray(row)&&
    JSON.stringify(Object.keys(row).sort())===JSON.stringify(['file','key','path','title'])&&
    row.path===file&&row.key==='file:'+file&&row.title===file&&row.file===true;
}
