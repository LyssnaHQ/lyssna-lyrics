import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const [path, port = "8088", duration = "30"] = process.argv.slice(2);
const minutes = Number(duration);
if (process.platform !== "win32" || !path || !/^\d{1,5}$/.test(port) ||
    !Number.isInteger(minutes) || minutes < 1 || minutes > 60) {
  throw new Error("Usage on Windows: node scripts/log-creator-timing.mjs <log.jsonl> [debug port] [minutes]");
}

const output = createWriteStream(path, { flags: "wx" });
const stop = new AbortController();
const { signal } = stop;
const limit = setTimeout(() => stop.abort(), minutes * 60_000);
process.once("SIGINT", () => stop.abort());
process.once("SIGTERM", () => stop.abort());
const write = record => output.write(JSON.stringify(record) + "\n");
const portUrl = "http://127.0.0.1:" + port;
const binding = "__lyssnaCreatorTiming";
const events = new Set(["timing-key", "timing-key-missed", "calibration-playing", "calibration-beat",
  "calibration-tap", "calibration-round", "calibration-result", "calibration-applied", "calibration-output-interrupted"]);

async function collectCreator() {
  while (!signal.aborted) {
    let socket;
    try {
      const response = await fetch(portUrl + "/json/list", { signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]) });
      const pages = await response.json();
      const page = pages.find(target => target.type === "page" && new URL(target.url).hostname.endsWith(".spotify.com"));
      if (!page) throw new Error("Spotify page is unavailable");
      const url = new URL(page.webSocketDebuggerUrl);
      if (url.protocol !== "ws:" || url.hostname !== "127.0.0.1" || url.port !== port) throw new Error("Unexpected debugger address");
      socket = new WebSocket(url);
      await new Promise(resolve => {
        let requestId = 1;
        const bindingRequests = new Set();
        const close = () => { socket.close(); resolve(); };
        if (signal.aborted) { close(); return; }
        signal.addEventListener("abort", close, { once: true });
        const finish = () => {
          signal.removeEventListener("abort", close);
          resolve();
        };
        socket.addEventListener("open", () => {
          socket.send(JSON.stringify({ id: 1, method: "Runtime.enable" }));
        });
        socket.addEventListener("error", finish, { once: true });
        socket.addEventListener("close", finish, { once: true });
        socket.addEventListener("message", ({ data }) => {
          const message = JSON.parse(data);
          if (message.id === 1 && message.error) {
            write({ event: "creator-attach-error", timestampMs: Date.now() });
            socket.close();
          }
          if (message.method === "Runtime.executionContextCreated") {
            const context = message.params.context;
            if (context.auxData?.isDefault && context.origin === new URL(page.url).origin) {
              const id = ++requestId;
              bindingRequests.add(id);
              socket.send(JSON.stringify({ id, method: "Runtime.addBinding", params: { name: binding, executionContextId: context.id } }));
            }
          }
          if (bindingRequests.delete(message.id)) {
            write({ event: message.error ? "creator-attach-error" : "creator-attached", timestampMs: Date.now() });
          }
          if (message.method !== "Runtime.bindingCalled" || message.params.name !== binding) return;
          const payload = message.params.payload;
          if (typeof payload !== "string" || payload.length > 3000) return;
          try {
            const entry = JSON.parse(payload);
            if (events.has(entry?.event)) write({ ...entry, receivedAtMs: Date.now() });
          } catch { /* Ignore malformed events. */ }
        });
      });
    } catch (error) {
      if (!signal.aborted) write({ event: "creator-unavailable", timestampMs: Date.now(), error: String(error) });
    } finally {
      socket?.close();
    }
    await delay(2000, undefined, { signal }).catch(() => {});
  }
}

async function collectWindows() {
  const script = fileURLToPath(new URL("./creator-timing-loopback.ps1", import.meta.url));
  while (!signal.aborted) {
    const child = spawn("pwsh", ["-NoProfile", "-File", script, "-Minutes", duration],
      { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const kill = () => child.kill();
    signal.addEventListener("abort", kill, { once: true });
    createInterface({ input: child.stdout }).on("line", line => output.write(line + "\n"));
    createInterface({ input: child.stderr }).on("line", line => {
      write({ event: "windows-audio-error", timestampMs: Date.now(), error: line });
    });
    await new Promise(resolve => {
      child.once("close", resolve);
      child.once("error", error => write({ event: "windows-audio-error", timestampMs: Date.now(), error: String(error) }));
    });
    signal.removeEventListener("abort", kill);
    await delay(2000, undefined, { signal }).catch(() => {});
  }
}

write({ event: "session-start", timestampMs: Date.now(), minutes });
try {
  await Promise.all([collectCreator(), collectWindows()]);
} finally {
  clearTimeout(limit);
  output.end(JSON.stringify({ event: "session-end", timestampMs: Date.now() }) + "\n");
}
