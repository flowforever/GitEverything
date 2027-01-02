"use strict";
const invoke = window.__TAURI__.core.invoke;
const status = document.querySelector("#status");
const report = (kind, token) => invoke("fixture_report", {kind, token});
window.fixturePulse = async (token) => {
  status.textContent = "Pulse " + token;
  await report("pulse", token);
};
window.fixtureFault = async (token) => {
  status.textContent = "Synthetic 5s busy loop";
  // Native receipt arrives before entering fault; native probes must then
  // prove they were withheld until the end, not just rely on this report.
  await report("begin", token);
  const started = performance.now();
  while (performance.now() - started < 5000) {}
  status.textContent = "Synthetic loop ended";
  await report("end", token);
};
window.fixtureApply = async (token) => {
  status.textContent = "Host acknowledged synthetic draft v1";
  await report("applied", token);
};
report("ready", 0);
