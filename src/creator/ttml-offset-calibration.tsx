import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { diagnosticLoggingEnabled, logCreatorTiming } from "../diagnostics";
import { useCreatorEnvironment } from "./environment";
import { pcmWavHeader } from "./pcm-wav";
import { createCreatorPlaybackClock } from "./playback-clock";

const duration = 10;
const beatIntervalMs = 600; // 100 BPM
const leadMs = beatIntervalMs;
const durationMs = duration * 1000;
const beatCount = Math.ceil(durationMs / beatIntervalMs);
const earlyToleranceMs = 150;
const lateToleranceMs = 400;
const warmupBeats = 2;
const minimumTaps = 6;
const maxTapDeviationMs = beatIntervalMs / 8;

type CalibrationPhase = { kind: "ready" | "starting" | "running" } | { kind: "complete"; offset: number };

type CalibrationRun = {
  audio: HTMLAudioElement;
  url: string;
  clock: ReturnType<typeof createCreatorPlaybackClock>;
  taps: Map<number, number>;
  timer?: number;
};

function medianOfSorted(values: number[]) {
  const middle = Math.floor(values.length / 2);
  return (values[middle] + values[Math.floor((values.length - 1) / 2)]) / 2;
}

function createCalibrationAudio() {
  const sampleRate = 48_000;
  const samples = new Int16Array((leadMs + durationMs) * sampleRate / 1000);
  for (let beat = 0; beat < beatCount; beat++) {
    const start = (leadMs + beat * beatIntervalMs) * sampleRate / 1000;
    const downbeat = beat % 4 === 0;
    const frequency = downbeat ? 1250 : 900;
    const level = downbeat ? 0.12 : 0.08;
    for (let frame = 0; frame < 0.035 * sampleRate; frame++) {
      const seconds = frame / sampleRate;
      const envelope = Math.min(1, seconds / 0.002) * Math.exp(-seconds / 0.008);
      samples[start + frame] = Math.round(32767 * level * envelope * Math.sin(2 * Math.PI * frequency * seconds));
    }
  }
  return new Blob([pcmWavHeader(samples.length, sampleRate, 2, 1), samples], { type: "audio/wav" });
}

export function OffsetCalibration({ nextKey, onStart, onApply, onClose }: {
  nextKey: string;
  onStart(): void;
  onApply(offset: number): void;
  onClose(): void;
}) {
  const { view } = useCreatorEnvironment();
  const title = useId();
  const description = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const run = useRef<CalibrationRun>(undefined);
  const [phase, setPhase] = useState<CalibrationPhase>({ kind: "ready" });
  const [remaining, setRemaining] = useState(duration);
  const [problem, setProblem] = useState("");
  const stop = useCallback(() => {
    const active = run.current;
    run.current = undefined;
    if (!active) return;
    view.clearInterval(active.timer);
    active.audio.pause();
    active.audio.removeAttribute("src");
    active.audio.load();
    view.URL.revokeObjectURL(active.url);
  }, [view]);

  useLayoutEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => {
      panel.close();
      stop();
    };
  }, [stop]);

  useLayoutEffect(() => {
    if (phase.kind !== "starting") action.current?.focus();
  }, [phase.kind]);

  function retry(message: string) {
    stop();
    setProblem(message);
    setPhase({ kind: "ready" });
  }

  async function start() {
    if (run.current) return;
    setProblem("");
    setRemaining(duration);
    setPhase({ kind: "starting" });
    let active: CalibrationRun | undefined;
    try {
      const audio = new view.Audio();
      const url = view.URL.createObjectURL(createCalibrationAudio());
      const clock = createCreatorPlaybackClock();
      const taps = new Map<number, number>();
      active = { audio, url, clock, taps };
      run.current = active;
      audio.src = url;
      onStart();
      await audio.play();
      if (run.current !== active) return;
      logCreatorTiming(view, "calibration-playing", { mediaSampleMs: audio.currentTime * 1000, leadMs, beatIntervalMs });
      let lastBeat = -1;
      active.timer = view.setInterval(() => {
        if (!audio.ended) {
          if (audio.paused || audio.error) { retry("Metronome audio stopped. Try again."); return; }
          const now = view.performance.now();
          const elapsed = clock.readMedia(audio, 0, now) - leadMs;
          const beat = Math.floor(elapsed / beatIntervalMs);
          if (diagnosticLoggingEnabled() && beat > lastBeat && beat < beatCount) {
            lastBeat = beat;
            logCreatorTiming(view, "calibration-beat", { beat, beatAtMs: view.performance.timeOrigin + now - (elapsed - beat * beatIntervalMs) });
          }
          setRemaining(Math.max(0, duration - Math.max(0, Math.floor(elapsed / 1000))));
          return;
        }
        if (taps.size < minimumTaps) {
          retry(`Tap along with at least ${minimumTaps} clicks after the warm-up. Try again.`);
          return;
        }
        const delays = [...taps.values()].sort((a, b) => a - b);
        const median = medianOfSorted(delays);
        const consistent = delays.filter(delay => Math.abs(delay - median) <= maxTapDeviationMs);
        if (consistent.length < minimumTaps || consistent.length <= delays.length / 2) {
          retry("Tap timing varied too much to save an offset. Try again and follow the beat.");
          return;
        }
        const offset = Math.round(-medianOfSorted(consistent));
        logCreatorTiming(view, "calibration-result", { offsetMs: offset, taps: taps.size, usedTaps: consistent.length,
          minDelayMs: delays[0], maxDelayMs: delays.at(-1) });
        stop();
        onApply(offset);
        setPhase({ kind: "complete", offset });
      }, 25);
      setPhase({ kind: "running" });
    } catch {
      if (!active || run.current === active) retry("Couldn't start the metronome. Try again.");
    }
  }

  function tap(at: number) {
    const active = run.current;
    if (!active || phase.kind !== "running" || active.audio.ended || active.audio.paused || active.audio.readyState < 2) return;
    const now = view.performance.now();
    const elapsed = active.clock.readMedia(active.audio, 0, now, at) - leadMs;
    const beat = Math.floor((elapsed + earlyToleranceMs) / beatIntervalMs);
    const delayMs = elapsed - beat * beatIntervalMs;
    const accepted = beat >= warmupBeats && beat < beatCount && delayMs <= lateToleranceMs;
    logCreatorTiming(view, "calibration-tap", { inputAtMs: view.performance.timeOrigin + at, handlerDelayMs: now - at,
      beat, delayMs, accepted });
    if (!accepted) return;
    const previous = active.taps.get(beat);
    if (previous === undefined || Math.abs(delayMs) < Math.abs(previous)) active.taps.set(beat, delayMs);
  }

  const running = phase.kind === "running";
  const complete = phase.kind === "complete";
  return <dialog ref={dialog} className="ttml-dialog ttml-calibration" aria-labelledby={title} aria-describedby={description}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onKeyDown={event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
      const key = event.key.toLowerCase();
      const onPrimary = event.target === action.current;
      const startWithSpace = phase.kind === "ready" && onPrimary && key === " ";
      const tapWithKey = running && (key === nextKey || (onPrimary && (key === " " || key === "enter")));
      if (!startWithSpace && !tapWithKey) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (startWithSpace) void start();
      else tap(event.timeStamp);
    }}>
    <h3 id={title}>{complete ? "Tap offset saved" : "Calibrate Offset"}</h3>
    {complete ? <div id={description} className="ttml-calibration-result">
      <strong>{phase.offset > 0 ? "+" : ""}{phase.offset} ms</strong>
      <p className="ttml-hint">{phase.offset === 0 ? "Future taps keep their original timing."
        : `Future taps will be timed ${phase.offset < 0 ? "earlier" : "later"}.`}</p>
      <p className="ttml-hint">If the lyrics appear out of sync during playback, adjust <strong>Lyric timing offset</strong> under
        <strong> Settings &gt; Lyrics &gt; Timing and scrolling</strong>. Use a negative value if lyrics appear early, or a positive value if they appear late.</p>
    </div> : running ? <p className="ttml-hint" id={description}>
      Press <kbd>{nextKey.toUpperCase()}</kbd> or <kbd>Space</kbd>, or click <strong>Tap</strong>. {remaining}s left.
    </p> : <div id={description} className="ttml-calibration-intro">
      <p className="ttml-hint">Wireless headphones and reaction time can make taps land late. Creator measures the time from each metronome click to your tap and uses it to correct future taps.</p>
      <p className="ttml-hint">Use the headphones or speakers you sync with. Click <strong>Start</strong> or press <kbd>Space</kbd>, then tap in time for {duration} seconds. The first two clicks are a warm-up.</p>
    </div>}
    {problem && <p className="ttml-issues" role="status">{problem}</p>}
    <div className="ttml-dialog-row end">
      {!complete && <button type="button" onClick={onClose}>{phase.kind === "ready" ? "Skip" : "Cancel"}</button>}
      <button ref={action} type="button" className="primary" disabled={phase.kind === "starting"}
        aria-describedby={complete ? description : undefined}
        onPointerDown={event => {
          if (running && event.isPrimary && event.button === 0) tap(event.timeStamp);
        }}
        onClick={event => {
          if (complete) onClose();
          else if (phase.kind === "ready") void start();
          else if (running && event.detail === 0) tap(event.timeStamp);
        }}>
        {complete ? "Done" : running ? "Tap" : phase.kind === "starting" ? "Starting..." : "Start"}
      </button>
    </div>
  </dialog>;
}
