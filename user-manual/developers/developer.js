// A local, build-time docs index. No tracking, external requests, user data or code execution.
const inputs = [...document.querySelectorAll("[data-search]")];
let indexPromise;
for (const input of inputs) {
  const results = input.parentElement.querySelector("[data-search-results]");
  const root = results.dataset.root;
  let generation = 0;
  input.addEventListener("input", async () => {
    const gen = ++generation;
    results.replaceChildren();
    const query = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean).slice(0,8);
    if (!query.length) return;
    try {
      indexPromise ??= fetch(root + "search.json").then(r => {if(!r.ok)throw Error("unavailable");return r.json()});
      const rows = await indexPromise;
      if (gen !== generation) return;
      const matches = rows.filter(x=>query.every(q=>[x.title,x.zh,x.description,x.text].join(" ").toLowerCase().includes(q))).slice(0,8);
      for (const row of matches) {
        if (!/^(|[a-z]+(?:-[a-z]+)*)$/.test(row.slug)) continue;
        const link = document.createElement("a"); link.href = root + (row.slug?row.slug+"/":"");
        const name = document.createElement("strong"); name.textContent = row.title;
        const desc = document.createElement("small"); desc.textContent = row.zh + " · " + row.description;
        link.append(name,desc); results.append(link);
      }
      if (!results.children.length) { const msg=document.createElement("p"); msg.textContent="No matching topic.";results.append(msg); }
    } catch {if(gen===generation){const msg=document.createElement("p");msg.textContent="Local search unavailable. Use the topic list.";results.append(msg);}}
  });
}
if (navigator.clipboard?.writeText) for (const block of document.querySelectorAll("main pre")) {
  const code=block.querySelector("code");if(!code)continue;
  const button=document.createElement("button"); button.type="button"; button.className="dev-copy"; button.textContent="Copy code";
  button.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(code.textContent);button.textContent="Copied";}catch{button.textContent="Copy unavailable";}});
  block.prepend(button);
}
