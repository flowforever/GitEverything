// The real Settings leave guard may intercept tab navigation after hook install.
// Verify the unique actual prompt and fixture-only draft before saving.
// Exact read-only DOM projection, also exercised against the real Settings
// component in the local renderer. The dialog's appended X button is not a
// footer action: its sr-only text is Close, and must be proven separately.
export function readFollowLeaveState(doc,repoTab,input) {
  const shown=n=>n.getClientRects().length>0&&!n.closest('[hidden]');
  const dialogs=[...doc.querySelectorAll('[role=dialog]')].filter(shown).map(n=>{
    const title=[...n.querySelectorAll('[data-slot=dialog-title]')].filter(shown);
    const description=[...n.querySelectorAll('[data-slot=dialog-description]')].filter(shown);
    const footer=[...n.querySelectorAll('[data-slot=dialog-footer]')].filter(shown);
    const close=[...n.querySelectorAll('button[data-slot=dialog-close]')].filter(shown);
    return {title:title.length===1?title[0].textContent.trim():null,
      text:description.length===1?description[0].textContent.trim():null,
      buttons:footer.length===1?[...footer[0].querySelectorAll('button')].filter(shown).map(b=>b.textContent.trim()):[],
      close:close.map(b=>b.textContent.trim()),
      totalButtons:[...n.querySelectorAll('button')].filter(shown).length};
  });
  return {settingsActive:doc.querySelector('[data-work-tab=settings]')?.getAttribute('aria-selected')==='true',repoActive:doc.querySelector(repoTab)?.getAttribute('aria-selected')==='true',input:doc.querySelector(input)?.value??null,dialogs};
}
export function exactFollowSavePrompt(value,providerHome) {
  const d=value?.dialogs?.[0];
  return value?.settingsActive===true && value?.repoActive===false && value?.input===providerHome &&
    Array.isArray(value?.dialogs) && value.dialogs.length===1 &&
    d?.title==="Unsaved changes" && d?.text==="You have changes that haven't been saved yet." &&
    JSON.stringify(d.buttons)===JSON.stringify(["Keep editing","Discard and close","Save and close"]) &&
    JSON.stringify(d.close)===JSON.stringify(["Close"]) && d.totalButtons===4;
}
