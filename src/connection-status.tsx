import { isString } from "./value-types";
import { ignoreFailure } from "./ignore-failure";
import { useEffect, useRef, useState } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { topbar } from "./topbar";
import type { Host } from "./host";
import { createPortal } from "./host-dom";
import { hasLyssnaSession, lyssnaAccountRequest, subscribeLyssnaAccount } from "./lyssna-account";
import { lyssnaApiOrigin, lyssnaRequest } from "./lyssna-api";
import type { BuildOptions } from "./settings-panel";

type Probe = {
  label: string;
  health: "ok" | "down" | "degraded" | "skipped";
  detail: string;
  ms?: number;
  status?: number;
  // The Lyssna API server that answered, e.g. "vancouver-ca-priv-101-api.lyssna.org".
  pop?: string;
};

// "vancouver-ca-priv-101-api.lyssna.org" -> "Vancouver, CA". A name in another shape is shown as it is.
export function popName(host: string) {
  const name = /^([a-z0-9-]+)-([a-z]{2})-[a-z0-9]+-\d+-api\./i.exec(host);
  if (!name) return host;
  const city = name[1].split("-").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  return city + ", " + name[2].toUpperCase();
}

async function measure(label: string, request: () => Promise<Response | string | null | undefined>): Promise<Probe> {
  const start = performance.now();
  let timer: number | undefined;
  try {
    const response = await Promise.race([request(), new Promise<never>((_, reject) => {
      timer = window.setTimeout(reject, 5000);
    })]);
    if (!response) return { label, health: "degraded", detail: "Unavailable" };
    const ms = Math.round(performance.now() - start);
    // Cross-origin sites may only expose whether a connection was made.
    if (isString(response) || response.type === "opaque") return { label, health: "ok", ms, detail: "Reachable" };
    const status = response.status;
    const health = response.ok ? "ok" : status >= 500 ? "down" : "degraded";
    const pop = response.headers.get("lyssna-pop") || undefined;
    return { label, status, health, ms, pop, detail: response.ok ? "Connected" : status === 429 ? "Rate limited" : "HTTP " + status };
  } catch {
    return { label, health: "down", detail: "Could not connect" };
  } finally {
    window.clearTimeout(timer);
  }
}

const pingInterval = 30_000;
const fullInterval = 600_000;
const pingUrl = lyssnaApiOrigin + "/health";
function healthRequest() {
  return fetch(pingUrl, {
    cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(4000),
  });
}

async function measurePing() {
  // Observe this fetch even when Spotify's resource timing buffer is full.
  const start = performance.now();
  let timing: PerformanceResourceTiming | undefined;
  const collect = (entries: PerformanceEntry[]) => {
    timing ??= entries.find(entry => entry.name === pingUrl && entry.startTime >= start) as PerformanceResourceTiming | undefined;
  };
  const observer = new PerformanceObserver(list => collect(list.getEntries()));
  observer.observe({ entryTypes: ["resource"] });
  try {
    let response: Response | undefined;
    const probe = await measure("Lyssna API", async () => response = await healthRequest());
    // Keep measuring time to headers. Timing entries arrive after the body finishes.
    await response?.arrayBuffer().catch(ignoreFailure);
    collect(observer.takeRecords());
    if (timing && timing.connectStart !== timing.connectEnd) probe.ms = undefined;
    return probe;
  } finally {
    observer.disconnect();
  }
}

let lastPing = 0;
let recent: Promise<Probe> | undefined;
function ping() {
  if (!recent || Date.now() - lastPing >= pingInterval) {
    lastPing = Date.now();
    recent = measurePing();
  }
  return recent;
}

async function services(options: BuildOptions): Promise<Probe[]> {
  const website = (label: string, url: string) => measure(label, () => fetch(url, {
    method: "HEAD", mode: "no-cors", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(4000),
  }));
  const probes = [
    measure("Plugin key", () => lyssnaRequest("/v1/stats", { waitForInstall: true, revalidate: true, signal: AbortSignal.timeout(4000) })),
    hasLyssnaSession() ? measure("Lyssna account", () => lyssnaAccountRequest("/v1/me"))
      : Promise.resolve<Probe>({ label: "Lyssna account", health: "skipped", detail: "Signed out" }),
    website("Spotify servers", "https://apresolve.spotify.com/?type=accesspoint&type=spclient"),
    website("Lyssna website", "https://lyssna.org/"),
  ];
  const latest = options.latestVersion;
  if (latest) probes.push(measure("Update server", () => latest(AbortSignal.timeout(4000))));
  return Promise.all(probes);
}

function ConnectionStatus({ host, options }: { host: Host; options: BuildOptions }) {
  const [online, setOnline] = useState(navigator.onLine);
  const [api, setApi] = useState<Probe>();
  const [checks, setChecks] = useState<Probe[]>([]);
  const [checked, setChecked] = useState(0);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [copy, setCopy] = useState("Copy diagnostics");
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const refresh = useRef(() => {});
  useEffect(() => {
    let live = true;
    let running = false;
    let lastFull = 0;
    let timer: number;
    const check = async (force = false) => {
      if (!live || running || !navigator.onLine || document.hidden) return;
      running = true;
      window.clearTimeout(timer);
      const full = force || Date.now() - lastFull >= fullInterval;
      if (full) setBusy(true);
      const next = ping();
      const details = full ? services(options) : undefined;
      const result = await next;
      if (live) setApi(result);
      if (details) {
        const rows = await details;
        lastFull = Date.now();
        if (live) {
          setChecks(rows);
          setChecked(lastFull);
          setBusy(false);
        }
      }
      running = false;
      if (live) timer = window.setTimeout(() => void check(), Math.max(100, lastPing + pingInterval - Date.now()));
    };
    refresh.current = () => void check(true);
    const visibility = () => { if (!document.hidden) void check(); };
    const network = () => { setOnline(navigator.onLine); if (navigator.onLine) void check(true); };
    timer = window.setTimeout(() => void check(), 4000);
    const unsubscribe = subscribeLyssnaAccount(() => {
      lastFull = 0;
    });
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("online", network);
    window.addEventListener("offline", network);
    return () => {
      live = false;
      unsubscribe();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("online", network);
      window.removeEventListener("offline", network);
    };
  }, [options]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const path = event.composedPath();
      if (!path.includes(button.current!) && !path.includes(panel.current!)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); button.current?.focus(); }
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  const rows = api ? [api, ...checks] : checks;
  let issues = 0;
  for (const row of rows) if (row.health === "down" || row.health === "degraded") issues++;
  const down = !online || api?.health === "down" || checks.some(row => row.label === "Spotify servers" && row.health === "down");
  const state = down ? "down" : issues ? "degraded" : api ? "ok" : "skipped";
  const pingText = api?.ms != null ? api.ms + " ms" : "";
  const server = api?.pop ? popName(api.pop) : "";
  const label = !online ? "Offline" : api?.health === "down" ? "Down" : down ? "Disconnected" : issues ? "Issues" : pingText || "Checking";
  const title = "Lyssna connection status, " + label;
  const headline = !online ? "Offline" : down ? "Connection problem" : issues
    ? issues + (issues === 1 ? " issue" : " issues") : !checked ? "Checking services..." : "Connected";
  const version = options.hiddenVersion ?? options.channels[options.channel] ?? options.channel;
  const anchor = open ? button.current?.getBoundingClientRect() : undefined;
  const player = open && host.trackId() ? host.paused() ? "Paused" : "Playing" : "Idle";
  const diagnostics = async () => {
    const report = ["Lyssna Lyrics " + version, "Network " + (online ? "online" : "offline"),
      "Checked " + (checked ? new Date(checked).toISOString() : "pending"), "Player " + player,
      ...(api?.pop ? ["Server " + api.pop] : []),
      ...rows.map(row => [row.label, row.detail, row.ms != null && row.ms + " ms", row.status && "HTTP " + row.status].filter(Boolean).join(" - "))];
    try { await navigator.clipboard.writeText(report.join("\n")); setCopy("Copied"); }
    catch { setCopy("Copy failed"); }
  };
  return <>
    <button ref={button} className="lyssna-connection" data-health={state} title={title}
      aria-label={title} aria-expanded={open} aria-haspopup="dialog"
      onClick={() => {
        setOpen(!open);
        setCopy("Copy diagnostics");
        if (!open && navigator.onLine) {
          if (!checked || Date.now() - checked >= pingInterval) refresh.current();
        }
      }}><i />{label}</button>
    {open && createPortal(<div ref={panel} className="lyssna-connection-panel" role="dialog" aria-label="Connection status"
      style={{ top: (anchor?.bottom ?? 48) + 10,
        right: Math.max(10, Math.min(innerWidth - 350, innerWidth - (anchor?.right ?? innerWidth))) }}>
      <header data-health={state}><i /><div><strong>{headline}</strong>
        <small>{pingText && "Lyssna API " + pingText + " / "}{server && <span title={api?.pop}>{server + " / "}</span>}{checked ? "Checked " + new Date(checked).toLocaleTimeString() : "Waiting for checks"}</small></div>
        <button aria-label="Check again" title="Check again" disabled={busy || !online} onClick={() => refresh.current()}><RefreshCw size={16} /></button>
      </header>
      <h4>Services</h4>
      <ul>{rows.map(row => <li key={row.label} data-health={row.health} title={[row.status && "HTTP " + row.status, row.pop].filter(Boolean).join(" / ") || undefined}>
        <i /><div>{row.label}<small>{[row.detail, row.pop && popName(row.pop)].filter(Boolean).join(" / ")}</small></div>
        {row.ms != null && <b data-speed={row.ms < 300 ? "fast" : row.ms < 1000 ? "slow" : "high"}>{row.ms} ms</b>}
      </li>)}</ul>
      <h4>Plugin</h4>
      <footer><div>Lyssna Lyrics<small>{version} / {player}</small></div>
        <button onClick={() => void diagnostics()}><Copy size={14} />{copy}</button></footer>
    </div>, document.body)}
  </>;
}

export function connectionTopbar(host: Host, options: BuildOptions) {
  const slot = document.createElement("div");
  slot.className = "lyssna-connection-slot";
  const root = host.mount(slot);
  const sync = () => {
    const nav = document.querySelector(topbar.controls);
    if (!nav) return null;
    // Spotify inserts its optional update button before the action row.
    // Re-anchor when it mounts, including after the pill is already visible.
    const actions = nav.querySelector(topbar.actions);
    if (actions) {
      if (actions.previousElementSibling !== slot) actions.before(slot);
    } else if (slot.parentElement !== nav) nav.prepend(slot);
    return nav;
  };
  sync();
  root.render(<ConnectionStatus host={host} options={options} />);
  return { sync, dispose() { root.unmount(); slot.remove(); } };
}
