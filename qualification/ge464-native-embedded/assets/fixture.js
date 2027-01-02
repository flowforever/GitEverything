"use strict";
const invoke = window.__TAURI__.core.invoke;
const status = document.querySelector("#status");
let eventSequence = 0;
let faultEpoch = 0;
let faultPhase = 0; // 0 = not started, 1 = busy task, 2 = completed
let faultStarted = 0;
const report = (kind, token) => invoke("fixture_report", {
  kind, token, faultEpoch, faultPhase,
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
  status.textContent = "Host acknowledged synthetic draft v1";
  await report("applied", token);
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
