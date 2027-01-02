"use strict";
const invoke = window.__TAURI__.core.invoke;
const status = document.querySelector("#status");
let eventSequence = 0;
let faultEpoch = 0;
let faultPhase = 0; // 0 = not started, 1 = busy task, 2 = completed
let faultStarted = 0;
const report = (kind, token, checkpointText = null, checkpointScroll = null) => invoke("fixture_report", {
  kind, token, faultEpoch, faultPhase, checkpointText, checkpointScroll,
  faultElapsedMs: faultEpoch === 0 ? 0 : Math.floor(performance.now() - faultStarted),
  eventSequence: ++eventSequence,
});
window.fixturePulse = async (token) => {
  status.textContent = "Pulse " + token;
  await report("pulse", token);
};
window.fixtureFault = (token) => {
  if (faultEpoch !== 0) throw new Error("Synthetic fault already used");
  status.textContent = "Synthetic 5s busy loop";
  faultEpoch = token;
  faultPhase = 1;
  faultStarted = performance.now();
  // Send the begin IPC, but do NOT yield to its Promise. The whole busy
  // interval and end report belong to this same synchronous JS task.
  void report("begin", token);
  while (performance.now() - faultStarted < 5000) {}
  faultPhase = 2;
  status.textContent = "Synthetic loop ended";
  void report("end", token);
};
window.fixtureApply = async (token) => {
  document.querySelector("#checkpoint-probe").hidden = false;
  document.querySelector("#draft").value = "synthetic acknowledged text";
  document.querySelector("#scroll-probe").scrollTop = 123;
  status.textContent = "Host acknowledged synthetic draft v1";
  await report("applied", token);
};
let sealed = false;
window.fixtureSeal = async (token) => {
  const draft = document.querySelector("#draft");
  const scroller = document.querySelector("#scroll-probe");
  if (sealed) throw new Error("wrong checkpoint");
  // Report actual sealed values even when wrong; native host owns verification.
  sealed = true;
  await report("sealed", token, draft.value, scroller.scrollTop);
};
window.fixtureRestore = async (token, text, scroll) => {
  const draft = document.querySelector("#draft");
  const scroller = document.querySelector("#scroll-probe");
  if (sealed || draft.value !== "" || scroller.scrollTop !== 0) throw new Error("not a fresh renderer");
  document.querySelector("#checkpoint-probe").hidden = false;
  draft.value = text;
  scroller.scrollTop = scroll;
  await report("restored", token, draft.value, scroller.scrollTop);
};
let armedPeerToken = null;
window.fixtureArmPeerInput = (token) => {
  if (armedPeerToken !== null) throw new Error("Peer input already armed");
  armedPeerToken = token;
  void report("armed", token);
};
document.addEventListener("keydown", (event) => {
  if (armedPeerToken === null || event.key.toLowerCase() !== "z" ||
      event.repeat || !event.isTrusted || !document.hasFocus()) return;
  const token = armedPeerToken;
  armedPeerToken = null;
  status.textContent = "Actual trusted peer keyboard input";
  void report("trusted_input", token);
});
report("ready", 0);
