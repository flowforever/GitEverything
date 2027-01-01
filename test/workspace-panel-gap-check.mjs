import assert from "node:assert/strict";

// Check the painted first body panel, not merely the transparent workspace
// wrapper. The body always owns its 8px gutter, independent of titlebar
// utility clearance. Assert exact feasible chrome alignment separately.
export async function checkWorkspacePanelGap({ evaluate, layout, selector }) {
  if (layout === "horizontal") return;
  const observed = await evaluate(`(() => {
    const content=document.querySelector(".gd-desktop-content");
    const rail=document.querySelector(".work-vertical-tabs");
    const panel=[...content.querySelectorAll(${JSON.stringify(selector)})]
      .find(el=>el.getClientRects().length && el.getBoundingClientRect().width>0);
    if(!rail || !panel)return null;
    const rr=rail.getBoundingClientRect(), cr=content.getBoundingClientRect(), pr=panel.getBoundingClientRect();
    const style=getComputedStyle(content), scale=parseFloat(style.zoom)||1;
    const gap=parseFloat(style.getPropertyValue("--ge-workspace-adjacent-gap"));
    const inset=parseFloat(content.style.getPropertyValue("--work-titlebar-content-inset"))||0;
    const controls=document.querySelector(".work-layout-controls"), host=document.querySelector(".work-titlebar-workspace-host");
    const hostRect=host?.getBoundingClientRect();
    const grip=rail.querySelector(".work-rail-resizer");
    const min=controls ? controls.getBoundingClientRect().right + (parseFloat(getComputedStyle(controls.closest(".work-vertical-chrome")).columnGap)||0)*(parseFloat(getComputedStyle(controls.closest(".work-vertical-chrome")).zoom)||1) : null;
    return {railRight:rr.right, contentLeft:cr.left, panelLeft:pr.left,
      native:!!controls?.closest("[data-titlebar]"),
      gap, scale, inset, controlMinimum:min, hostLeft:hostRect?.width>0?hostRect.left:null,
      gripWidth:grip?.getBoundingClientRect().width, railWidth:rr.width};
  })()`);
  assert.ok(observed, "visible vertical workspace body panel " + selector);
  assert.equal(observed.gap, 8);
  assert.ok(
    Math.abs(observed.contentLeft - observed.railRight) <= 1,
    JSON.stringify(observed),
  );
  const actualGap = observed.panelLeft - observed.railRight;
  assert.ok(
    Math.abs(actualGap - observed.gap * observed.scale) <= 1.5,
    JSON.stringify(observed),
  );
  assert.equal(observed.inset, 0, JSON.stringify(observed));
  if (layout === "vertical") assert.ok(observed.gripWidth >= 7, JSON.stringify(observed));
  if (observed.hostLeft !== null && observed.controlMinimum !== null) {
    assert.ok(
      observed.hostLeft >= observed.controlMinimum - 1,
      JSON.stringify(observed),
    );
    assert.ok(
      Math.abs(observed.hostLeft - (layout === "compact" && !observed.native
        ? Math.max(observed.panelLeft, observed.controlMinimum)
        : observed.panelLeft)) <= 1.5,
      JSON.stringify(observed),
    );
  }
}
