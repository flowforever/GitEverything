import assert from "node:assert/strict";

/** Actual list surfaces using the existing synthetic provider fixture. No
 * provider mutation or Todo completion is triggered by these style checks. */
export async function verifyMyWorkQueueStyle({
  fixture,
  send,
  evaluate,
  until,
  evidence,
}) {
  const choose = (value, label) =>
    evaluate(`(() => {
      const picker=document.querySelector('select[aria-label="Work queues"]');
      if(picker){picker.value=${JSON.stringify(value)};picker.dispatchEvent(new Event("change",{bubbles:true}));return;}
      const tab=[...document.querySelectorAll('[role="tab"]')].find(e=>e.textContent.includes(${JSON.stringify(label)}));
      if(!tab)throw Error("Missing queue");tab.click();
    })()`);
  const read = (todo) =>
    evaluate(`(() => {
      const table=document.querySelector('.my-work-design .work-list'),header=table?.firstElementChild;
      const row=table?.querySelector(${JSON.stringify(todo ? "[data-work-todo-row]" : '[data-my-work-url^="https://git.example.test/"]')});
      if(!row||!header)return null;
      const s=getComputedStyle(table),h=getComputedStyle(header),r=getComputedStyle(row);
      const rect=e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};};
      const action=row.querySelector('button[aria-label^="Mark complete:"]');
      const ar=action?.getBoundingClientRect();
      return {table:rect(table),bg:s.backgroundColor,radius:s.borderTopLeftRadius,border:s.borderTopWidth,
        header:rect(header),columns:h.gridTemplateColumns,headerText:header.textContent,headerFont:h.fontSize,
        headerBackground:h.backgroundColor,row:rect(row),rowColumns:r.gridTemplateColumns,rowFont:r.fontSize,rowBorder:r.borderBottomWidth,
        rowPadding:[r.paddingTop,r.paddingRight,r.paddingBottom,r.paddingLeft],actionHit:action? action.contains(document.elementFromPoint(ar.x+ar.width/2,ar.y+ar.height/2)):null,
        githubRows:table.querySelectorAll('[data-my-work-url^="https://github.com/"]').length,
        todoRows:table.querySelectorAll('[data-work-todo-row]').length,
        anyFakeStatus:!!table.querySelector('[title^="Pipeline:"]')};
    })()`);
  for (const [layout, dark, width] of [
    ["horizontal", false, 1440],
    ["vertical", false, 1440],
    ["compact", true, 1024],
  ]) {
    const variant = layout + "/" + (dark ? "dark" : "light");
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const url =
      fixture +
      `?page=mywork&layout=${layout}&dark=${dark ? 1 : 0}&aggregate=1&queue-style=1`;
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && !!document.querySelector('[data-my-work-url^="https://github.com/"]') && !!document.querySelector('[data-my-work-url^="https://git.example.test/"]')`,
        ),
      "mixed provider real Mine table",
    );
    const mine = await read(false);
    assert.ok(mine.githubRows > 0);
    assert.ok(mine.headerText.includes("Pull / merge request"));
    await choose("mentioned", "Mentioned Me");
    await until(
      () =>
        evaluate(
          `document.querySelectorAll('[data-my-work-url^="https://git.example.test/"]').length === 3 && !document.querySelector('[data-my-work-url^="https://github.com/"]')`,
        ),
      "actual GitLab Mentioned rows only",
    );
    const mentioned = await read(false);
    assert.equal(mentioned.githubRows, 0);
    for (const k of [
      "bg",
      "radius",
      "border",
      "columns",
      "headerText",
      "headerFont",
      "headerBackground",
      "rowColumns",
      "rowFont",
      "rowBorder",
    ])
      assert.equal(
        mentioned[k],
        mine[k],
        JSON.stringify({ k, mine, mentioned }),
      );
    assert.equal(mentioned.header.height, mine.header.height);
    assert.equal(mentioned.row.height, mine.row.height);
    assert.deepEqual(mentioned.rowPadding, mine.rowPadding);
    evidence("GE-MY-001", "mixed-provider-mentioned-table-style", variant);
    await choose("todos", "Todos");
    await until(
      () =>
        evaluate(
          'document.querySelectorAll("[data-work-todo-row]").length===2',
        ),
      "actual synthetic Todo rows",
    );
    const todos = await read(true);
    assert.ok(
      todos.headerText.includes("To-dos") &&
        todos.headerText.includes("Actions"),
    );
    assert.ok(!/Pipeline|Merge request/.test(todos.headerText));
    assert.equal(todos.todoRows, 2);
    assert.equal(todos.anyFakeStatus, false);
    assert.equal(todos.actionHit, true);
    for (const k of [
      "bg",
      "radius",
      "border",
      "headerFont",
      "headerBackground",
      "rowFont",
      "rowBorder",
    ])
      assert.equal(todos[k], mine[k], JSON.stringify({ k, mine, todos }));
    assert.equal(todos.header.height, mine.header.height);
    assert.ok(todos.row.height >= 52);
    assert.deepEqual(todos.rowPadding, mine.rowPadding);
    assert.ok(
      todos.table.width > 0 && todos.table.x + todos.table.width <= width + 1,
    );
    evidence("GE-MY-001", "todos-shared-work-table-style", variant);
  }
}
