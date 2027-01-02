import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

// Production compositor measurement. No replacement styles or modified DOM:
// pausing an actual CSS transition at the middle only makes review reproducible.
export async function verifyGlassMove({
  evaluate,
  send,
  until,
  group,
  selector,
  active,
  target,
  name,
  reduced = false,
}) {
  const host = `document.querySelector(${JSON.stringify(`[data-glass-group="${group}"]`)})`;
  const layer = `${host}?.querySelector("[data-glass-selection]")`;
  const seat = `(() => {const h=${host};const l=${layer};if(!h || !l || l.hidden)return null;const a=h.querySelector(${JSON.stringify(active)});if(!a)return null;const t=a.closest(".work-document-pill")??a; const bounds=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}};return {layer:bounds(l),active:bounds(t),count:h.querySelectorAll("[data-glass-selection]").length,transform:getComputedStyle(a).transform,scale:getComputedStyle(a).scale,pointer:getComputedStyle(l).pointerEvents,filter:getComputedStyle(a).filter,background:getComputedStyle(t).backgroundColor,backgroundImage:getComputedStyle(t).backgroundImage};})()`;
  const settled = await until(
    () => evaluate(seat),
    "initial glass seat " + name,
  );
  assert.equal(settled.count, 1);
  assert.equal(settled.pointer, "none");
  const near = (a, b) =>
    ["x", "y", "w", "h"].every((k) => Math.abs(a[k] - b[k]) <= 2);
  assert.ok(near(settled.layer, settled.active), JSON.stringify(settled));
  const clicked = `document.querySelector(${JSON.stringify(selector)})`;
  await evaluate(`${clicked}.click()`);
  const expression = `(() => { const h=${host};const l=${layer};if(!h||!l||l.hidden)return false;const t=h.querySelector(${JSON.stringify(active)});if (!t || !t.matches(${JSON.stringify(target)})) return false;const motion=l.getAnimations().filter(a=>a.transitionProperty);if(${!reduced} && !motion.length) return false;for(const a of motion){a.pause();a.currentTime=100;}return true; })()`;
  await until(() => evaluate(expression), "selection transition " + name);
  const mid = await evaluate(seat);
  assert.equal(mid.transform, "none");
  assert.equal(mid.scale, "none");
  assert.equal(mid.filter, "none");
  assert.equal(mid.background, "rgba(0, 0, 0, 0)");
  assert.equal(mid.backgroundImage, "none");
  if (reduced) assert.ok(near(mid.layer, mid.active), JSON.stringify(mid));
  else {
    assert.ok(
      !near(mid.layer, settled.layer),
      "material moved " + JSON.stringify(mid),
    );
    assert.ok(
      !near(mid.layer, mid.active),
      "intermediate material frame " + JSON.stringify(mid),
    );
    await captureMotion(send, name + "-mid");
    if (
      process.env.GE_GLASS_CAPTURE_SEQUENCE === "1" &&
      [
        "workspace-horizontal-light-motion",
        "workspace-vertical-dark-motion",
        "review-vertical-light",
        "review-compact-dark",
        "repo-pulls-compact-dark",
      ].includes(name)
    ) {
      for (const [i, t] of [0, 30, 60, 90, 120, 150, 180, 199].entries()) {
        await evaluate(
          `${layer}.getAnimations().forEach(a=>a.currentTime=${t})`,
        );
        await captureMotion(send, name + "-frame-" + i);
      }
    }
  }
  await evaluate(`${layer}.getAnimations().forEach(a=>a.finish())`);
  await until(async () => {
    const s = await evaluate(seat);
    return s && near(s.layer, s.active) && s;
  }, "final glass seat " + name);
  await captureMotion(send, name + "-rest");
  console.log("Glass selection " + name + " passed");
}

export async function captureMotion(send, name) {
  const dir = process.env.GE_GLASS_CAPTURE_DIR;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  const shot = await send("Page.captureScreenshot", { format: "png" });
  await writeFile(
    path.join(dir, name + ".png"),
    Buffer.from(shot.data, "base64"),
  );
}

// Normalize CSS color() and oklab()/oklch() through actual sRGB canvas pixels.
// Direct navigation is transparent. Sample the actual shell background and
// its rendered gradient stops. Test all reachable seat-alpha samples, including
// unpainted shell and the actual painted material, not imaginary opaque RGB.
export const contrastProbe = String.raw`(() => {
  const host=document.querySelector('[data-glass-group="workspace"]');
  const layer=host?.querySelector('[data-glass-selection]');
  const active=host?.querySelector('[data-work-tab][aria-selected="true"]');
  const shell=document.querySelector(".gd-desktop-shell");
  if(!layer||!active||layer.hidden||!shell)return null;
  const ctx=document.createElement("canvas").getContext("2d",{willReadFrequently:true});
  const rgba=(css)=>{
    if(!CSS.supports("color",css))throw Error("Invalid contrast color: "+css);
    ctx.clearRect(0,0,1,1);ctx.fillStyle=css;ctx.fillRect(0,0,1,1);
    return [...ctx.getImageData(0,0,1,1).data];
  };
  const rgb=css=>rgba(css).slice(0,3);
  const lum=(rgb)=>rgb.map(c=>c/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
  const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
  const composite=(fg,bg)=>bg.map((v,i)=>Math.round(fg[i]*fg[3]/255+v*(1-fg[3]/255)));
  const shellStyle=getComputedStyle(shell), shellColor=rgba(shellStyle.backgroundColor);
  if(shellColor[3]!==255)return null;
  const backgrounds=[shellColor.slice(0,3)];
  for(const stop of shellStyle.backgroundImage.match(/(?:rgba?|hsla?|oklab|oklch|lab|lch|color)\([^()]+\)/g)??[]){
    const value=rgba(stop);if(value[3]>0)backgrounds.push(composite(value,backgrounds[0]));
  }
  const seatStyle=getComputedStyle(layer);
  const durations=seatStyle.transitionDuration.split(",").map(v=>parseFloat(v));
  const paintTransition=seatStyle.transitionProperty.split(",").some((raw,i)=>{
    const property=raw.trim();
    return durations[i%durations.length]>0 && ["all","background","background-color","opacity"].includes(property);
  });
  const animations=seatStyle.animationDuration.split(",").map(v=>parseFloat(v));
  const animated=seatStyle.animationName.split(",").some((name,i)=>name.trim()!=="none"&&animations[i%animations.length]>0);
  if(paintTransition||animated)return {error:"Selection paint can animate",transition:seatStyle.transitionProperty,animation:seatStyle.animationName};
  const seat=rgba(seatStyle.backgroundColor), background=seat.slice(0,3);
  const movingSeats=backgrounds.flatMap(bg=>Array.from({length:256},(_,i)=>composite([...background,seat[3]*i/255],bg)));
  const surface=rgb(getComputedStyle(document.documentElement).getPropertyValue("--ge-surface").trim());
  const color=rgb(getComputedStyle(active).color);
  const idleColors=[...host.querySelectorAll('[data-work-tab][aria-selected="false"]')].filter(e=>e.getBoundingClientRect().width>0).map(e=>rgb(getComputedStyle(e).color));
  if(!idleColors.length)return null;
  const minimum=(colors,backs)=>Math.min(...colors.flatMap(fg=>backs.map(bg=>contrast(fg,bg))));
  return {active:minimum([color],movingSeats),moving:minimum([color],[surface,...backgrounds]),idle:minimum(idleColors,movingSeats),idleRest:minimum(idleColors,backgrounds),background,seatAlpha:seat[3]/255,color,idleColors,backgrounds,theme:document.documentElement.dataset.theme};
})()`;

export async function verifyPopup({
  evaluate,
  send,
  until,
  selector,
  name,
  reduced = false,
}) {
  const query = `document.querySelector(${JSON.stringify(selector)})`;
  await until(() => evaluate(`!!(${query})`), name + " visible");
  const mid = await evaluate(
    `(()=>{const e=${query};const a=e.getAnimations().find(a=>a.animationName?.startsWith("ge-glass"));if(a){a.pause();a.currentTime=75;}const s=getComputedStyle(e);const r=e.getBoundingClientRect();return {animation:s.animationName,opacity:Number(s.opacity),transform:s.transform,scale:s.scale,filter:s.filter,rect:{x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom},inside:r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,hit:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),duration:s.animationDuration};})()`,
  );
  assert.equal(mid.transform, "none");
  assert.equal(mid.scale, "none");
  assert.equal(mid.filter, "none");
  assert.ok(mid.inside && mid.hit, JSON.stringify(mid));
  if (reduced) assert.equal(mid.duration, "0s");
  else {
    assert.match(mid.animation, /^ge-glass-/);
    assert.ok(mid.opacity >= 0.85 && mid.opacity <= 1, JSON.stringify(mid));
    await captureMotion(send, name + "-mid");
  }
  await evaluate(`${query}.getAnimations().forEach(a=>a.finish())`);
  const rest = await evaluate(
    `(()=>{const e=${query};const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom};})()`,
  );
  assert.deepEqual(rest, mid.rect, name + " does not shift after motion");
  if (!reduced) await captureMotion(send, name + "-rest");
  console.log("Glass popup " + name + " passed");
}
