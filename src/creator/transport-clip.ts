import type { PlayerRequest } from "./types";

type Preview = {
  uri: string;
  from: number;
  end: number;
  started: boolean;
  expires: number;
  local?: { element: HTMLAudioElement; rate: number };
};

const pollMs = 20;

// Word previews use the transport when no decoded buffer is available.
// Keep the clip across monitor changes, but poll only while it's active.
export function createTransportClip(setAuditioning: (active: boolean) => void) {
  let current: Preview | undefined;
  let monitor: (() => () => void) | undefined;
  let stop: (() => void) | undefined;

  function detach() {
    stop?.();
    stop = undefined;
  }

  function clear() {
    if (!current) return;
    detach();
    const { local } = current;
    current = undefined;
    if (local) {
      local.element.playbackRate = local.rate;
      setAuditioning(false);
    }
  }

  function start(uri: string, from: number, end: number, element?: HTMLAudioElement) {
    clear();
    const local = element ? { element, rate: element.playbackRate } : undefined;
    current = { uri, from, end, local, started: false, expires: Date.now() + 4_000 + (end - from) };
    stop = monitor?.();
    if (local) {
      local.element.playbackRate = 1;
      setAuditioning(true);
    }
  }

  function watch(view: Window, uri: string | undefined, read: () => number, player: (request: PlayerRequest) => void) {
    const epoch = view.performance.now();

    function check() {
      const active = current;
      if (!active) return;
      if (active.uri !== uri) { clear(); return; }
      const position = read();
      if (position >= active.from - 50 && position < active.end) active.started = true;
      if ((active.started && position >= active.end) || Date.now() >= active.expires) {
        player({ command: "pause" });
        if (active.started) player({ command: "seek", positionMs: active.end });
      }
    }

    monitor = () => {
      // The caller seeks after start(). A short preview can fit between
      // ticks, especially with background throttling. Sample after the seek.
      let live = true;
      if (current && current.uri === uri && !current.started && (current.end - current.from <= pollMs || view.document.hidden))
        queueMicrotask(() => { if (live) check(); });

      // Resume on the next tick of the editor's original 20 ms cadence.
      const delay = pollMs - (view.performance.now() - epoch) % pollMs;
      let timer: number | undefined;
      const first = view.setTimeout(() => {
        timer = view.setInterval(check, pollMs);
        check();
      }, delay);
      return () => {
        live = false;
        if (timer === undefined) view.clearTimeout(first);
        else view.clearInterval(timer);
      };
    };
    if (current) stop = monitor();
    return () => {
      detach();
      monitor = undefined;
    };
  }

  return { get current() { return current; }, start, clear, watch };
}
