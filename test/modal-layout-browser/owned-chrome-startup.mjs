// Modal geometry only: an owned Chrome launch that never reaches DevTools
// cannot yield application evidence. Retry that startup timeout exactly once,
// with a fresh profile. All non-startup and application errors remain fatal.
import { spawn } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export function devToolsFromProfile(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length !== 2 || !/^[1-9]\d{0,4}$/.test(lines[0])) return null;
  const port = Number(lines[0]);
  if (port > 65535 || !/^\/devtools\/browser\/[a-f0-9-]+$/i.test(lines[1]))
    return null;
  return `ws://127.0.0.1:${port}${lines[1]}`;
}
function validLoopbackDevTools(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "ws:" &&
      ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
      !!url.port &&
      /^\/devtools\/browser\/[a-f0-9-]+$/i.test(url.pathname) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}

async function readyPage(debuggerUrl) {
  // Fresh port-file presence alone is not proof that DevTools accepts client
  // connections yet. Only local startup connection races may wait; malformed
  // HTTP/JSON responses remain fatal.
  const base = new URL(debuggerUrl);
  let response;
  try {
    response = await fetch(`http://${base.host}/json/list`, {
      signal: AbortSignal.timeout(1000),
      redirect: "error",
    });
  } catch (error) {
    if (
      error.name === "TimeoutError" ||
      ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT"].includes(error.cause?.code)
    )
      return null;
    throw error;
  }
  if (!response.ok) throw new Error("Chrome DevTools rejected target listing");
  const targets = await response.json();
  if (!Array.isArray(targets))
    throw new Error("Chrome DevTools target list malformed");
  const page = targets.find((target) => target?.type === "page");
  if (!page) return null;
  const url = new URL(page.webSocketDebuggerUrl);
  if (
    url.protocol !== "ws:" ||
    url.host !== base.host ||
    !/^\/devtools\/page\/[a-f0-9-]+$/i.test(url.pathname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("Unexpected owned Chrome page target");
  return page;
}

function exited(child) {
  return child.exitCode !== null || child.signalCode !== null;
}

export async function stopOwnedChrome(owned) {
  if (!owned) return;
  const { child, group } = owned;
  const signal = (name) => {
    try {
      // A detached Linux child creates its own process group. Never send a
      // signal to a browser name or an arbitrary PID from logs.
      if (group && child.pid) process.kill(-child.pid, name);
      else if (!exited(child)) child.kill(name);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  };
  // Once our leader exits, its numeric PID might eventually be reused. Do
  // not signal that number again, even if the runner reports orphan children.
  if (!child.pid || exited(child)) return;
  const done = new Promise((resolve) => child.once("exit", resolve));
  signal("SIGTERM");
  await Promise.race([done, delay(1500)]);
  // Escalate only while the same owned leader is still alive. The initial
  // group SIGTERM reaches its descendants without targeting unrelated Chrome.
  if (!exited(child)) {
    signal("SIGKILL");
    await Promise.race([done, delay(1500)]);
  }
}

// Only the explicitly typed timeout can trigger retry. An ENOENT, malformed
// URL, exited process, or application assertion is never turned into success.
export class ChromeStartupTimeout extends Error {}
export async function retryOwnedStartup(launch, log = console.log) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await launch(attempt);
    } catch (error) {
      if (!(error instanceof ChromeStartupTimeout) || attempt === 1)
        throw error;
      log(
        "Retrying owned Chrome startup after DevTools timeout:",
        error.message,
      );
    }
  }
  throw new Error("Chrome startup retry exhausted");
}

export async function startOwnedChrome(scratch) {
  return retryOwnedStartup(async (attempt) => {
    const profile = await mkdtemp(path.join(scratch, `profile-${attempt}-`));
    const group = process.platform === "linux";
    const child = spawn(
      process.env.CHROME_BIN || "google-chrome",
      [
        "--headless",
        "--no-sandbox",
        "--no-zygote",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--no-proxy-server",
        "--remote-debugging-port=0",
        `--user-data-dir=${profile}`,
        "about:blank",
      ],
      { stdio: ["ignore", "ignore", "pipe"], detached: group },
    );
    const owned = { child, group };
    let error;
    let stderr = "";
    child.on("error", (cause) => {
      error = cause;
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-16384);
    });
    try {
      const deadline = Date.now() + 20000;
      while (Date.now() < deadline) {
        if (error) throw error;
        if (exited(child)) throw new Error(`Chrome exited: ${stderr}`);
        const line = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];
        const portFile = await readFile(
          path.join(profile, "DevToolsActivePort"),
          "utf8",
        ).catch((cause) => {
          if (cause.code !== "ENOENT") throw cause;
          return "";
        });
        const debuggerUrl = line || devToolsFromProfile(portFile);
        if (debuggerUrl) {
          if (!validLoopbackDevTools(debuggerUrl))
            throw new Error("Invalid owned Chrome DevTools address");
          const page = await readyPage(debuggerUrl);
          if (page) return { ...owned, debuggerUrl, page };
        }
        await delay(50);
      }
      throw new ChromeStartupTimeout(
        `attempt ${attempt + 1}: Chrome DevTools unavailable (stderr tail: ${stderr.slice(-2000)})`,
      );
    } catch (cause) {
      await stopOwnedChrome(owned);
      throw cause;
    }
  });
}
