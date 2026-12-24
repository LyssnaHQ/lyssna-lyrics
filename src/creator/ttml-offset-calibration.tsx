import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { diagnosticLoggingEnabled, logCreatorTiming } from "../diagnostics";
import { useCreatorEnvironment } from "./environment";
import { pcmWavHeader } from "./pcm-wav";

const duration = 10;
const beatIntervalMs = 600; // 100 BPM
const leadMs = beatIntervalMs;
const durationMs = duration * 1000;
const beatCount = Math.ceil(durationMs / beatIntervalMs);
// Match the nearest click in either direction. Leave a dead zone near
// the midpoint where a tap cannot reliably be assigned to either click.
const toleranceMs = beatIntervalMs / 2 - 50;
const warmupBeats = 2;
const minimumTaps = 6;
const maxTapDeviationMs = beatIntervalMs / 8;
const maxDriftMs = beatIntervalMs / 10;

type CalibrationPhase = { kind: "ready" | "starting" | "running" } | { kind: "complete"; offset: number; used: number; total: number; estimated: boolean };

type CalibrationRun = {
  audio: AudioContext;
  source?: AudioBufferSourceNode;
  start: number;
  clock?: "output" | "estimated";
  originMs?: number;
  attempts: number;
  taps: Map<number, number>;
  timer?: number;
};

// The audio thread renders ahead of the device. Project the output sample
// onto the same performance timeline as the input event, without adding
// outputLatency a second time. Keep one reference during the scored beats.
function outputPosition(run: CalibrationRun, now: number) {
  const { audio, start } = run;
  const renderedMs = (audio.currentTime - start) * 1000;
  const stamp = audio.getOutputTimestamp?.();
  const age = now - (stamp?.performanceTime ?? 0);
  const deviceMs = stamp?.contextTime && stamp.performanceTime && age >= -20 && age <= 250
    ? (stamp.contextTime - start) * 1000 + age : undefined;
  const valid = deviceMs !== undefined && deviceMs <= renderedMs + 20 && renderedMs - deviceMs < 1000;
  if (!run.clock && renderedMs >= leadMs + beatIntervalMs) run.clock = valid ? "output" : "estimated";
  const clock = run.clock ?? (valid ? "output" : "estimated");
  const positionMs = clock === "output" ? deviceMs
    : renderedMs - ((audio.baseLatency || 0) + (audio.outputLatency || 0)) * 1000;
  if (positionMs === undefined || (clock === "output" && !valid)) return;
  const originMs = now - positionMs;
  if (run.clock) run.originMs ??= originMs;
  return { clock, positionMs, outputDelayMs: renderedMs - positionMs,
    clockShiftMs: originMs - (run.originMs ?? originMs) };
}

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
    active.source?.disconnect();
    void active.audio.close().catch(() => {});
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
    // A final Space or Enter tap must never confirm a result.
    if (phase.kind === "complete") dialog.current?.focus();
    else if (phase.kind !== "starting") action.current?.focus();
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
      const audio = new view.AudioContext({ latencyHint: "interactive" });
      const taps = new Map<number, number>();
      const session: CalibrationRun = { audio, start: 0, attempts: 0, taps };
      active = session;
      run.current = session;
      onStart();
      session.timer = view.setTimeout(() => {
        if (run.current === session) retry("Audio output did not start. Check your output device and try again.");
      }, 5000);
      const [, buffer] = await Promise.all([
        audio.resume(),
        createCalibrationAudio().arrayBuffer().then(bytes => audio.decodeAudioData(bytes)),
      ]);
      if (run.current !== session) return;
      view.clearTimeout(session.timer);
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(audio.destination);
      session.start = audio.currentTime + 0.05;
      source.start(session.start);
      session.source = source;
      const startedAt = view.performance.now();
      logCreatorTiming(view, "calibration-playing", {
        leadMs, beatIntervalMs, sampleRate: audio.sampleRate, startContextMs: session.start * 1000,
        baseLatencyMs: audio.baseLatency * 1000, outputLatencyMs: audio.outputLatency * 1000,
      });
      let lastBeat = -1;
      session.timer = view.setInterval(() => {
        if (run.current !== session) return;
        const now = view.performance.now();
        const sample = outputPosition(session, now);
        if (audio.state !== "running" || !sample || Math.abs(sample.clockShiftMs) > maxDriftMs ||
            now - startedAt > leadMs + durationMs + 3000) {
          logCreatorTiming(view, "calibration-output-interrupted", { state: audio.state, ...sample });
          retry("Audio playback or its timing changed. Try again with the same output device.");
          return;
        }
        const elapsed = sample.positionMs - leadMs;
        if (elapsed < durationMs) {
          const beat = Math.floor(elapsed / beatIntervalMs);
          if (diagnosticLoggingEnabled() && beat > lastBeat && beat < beatCount) {
            lastBeat = beat;
            logCreatorTiming(view, "calibration-beat", {
              beat, beatAtMs: view.performance.timeOrigin + now - (elapsed - beat * beatIntervalMs), ...sample,
            });
          }
          setRemaining(Math.max(0, duration - Math.max(0, Math.floor(elapsed / 1000))));
          return;
        }
        if (taps.size < minimumTaps) {
          retry(`Tap along with at least ${minimumTaps} clicks after the warm-up. Try again.`);
          return;
        }
        // A player gradually gaining or losing time can still have a tight
        // cluster around the middle. Check both ends before removing outliers.
        const delays = [...taps.values()];
        const windowSize = Math.min(5, Math.floor(delays.length / 2));
        const first = medianOfSorted(delays.slice(0, windowSize).sort((a, b) => a - b));
        const last = medianOfSorted(delays.slice(-windowSize).sort((a, b) => a - b));
        const drift = last - first;
        logCreatorTiming(view, "calibration-drift", {
          firstMedianMs: first, lastMedianMs: last, driftMs: drift, windowSize, taps: taps.size,
        });
        if (Math.abs(drift) > maxDriftMs) {
          const direction = drift < 0 ? "earlier" : "later";
          retry(`Your taps landed about ${Math.round(Math.abs(drift))} ms ${direction} toward the end. A fixed offset won't correct that shift. Try again, following each click.`);
          return;
        }
        delays.sort((a, b) => a - b);
        const median = medianOfSorted(delays);
        const consistent = delays.filter(delay => Math.abs(delay - median) <= maxTapDeviationMs);
        if (consistent.length < minimumTaps || consistent.length <= session.attempts / 2) {
          retry("Tap timing varied too much. Try again with one tap per click.");
          return;
        }
        const offset = Math.round(-medianOfSorted(consistent));
        logCreatorTiming(view, "calibration-result", { offsetMs: offset, taps: taps.size, attempts: session.attempts, usedTaps: consistent.length,
          minDelayMs: delays[0], maxDelayMs: delays.at(-1) });
        stop();
        setPhase({ kind: "complete", offset, used: consistent.length, total: session.attempts,
          estimated: session.clock === "estimated" });
      }, 25);
      setPhase({ kind: "running" });
    } catch {
      if (!active || run.current === active) retry("Couldn't start the metronome. Try again.");
    }
  }

  function tap(at: number) {
    const active = run.current;
    if (!active || phase.kind !== "running" || active.audio.state !== "running") return;
    const now = view.performance.now();
    const sample = outputPosition(active, now);
    if (!sample || Math.abs(sample.clockShiftMs) > maxDriftMs) return;
    const mediaSampleMs = sample.positionMs;
    const handlerDelayMs = now - at;
    const elapsed = mediaSampleMs - handlerDelayMs - leadMs;
    const beat = Math.round(elapsed / beatIntervalMs);
    const delayMs = elapsed - beat * beatIntervalMs;
    const scored = beat >= warmupBeats && beat < beatCount;
    if (scored) active.attempts++;
    const duplicate = active.taps.has(beat);
    const accepted = scored && !duplicate && Math.abs(delayMs) <= toleranceMs &&
      handlerDelayMs >= -1 && handlerDelayMs < beatIntervalMs / 2;
    logCreatorTiming(view, "calibration-tap", { inputAtMs: view.performance.timeOrigin + at, handlerDelayMs,
      ...sample, mediaSampleMs, beat, delayMs, duplicate, accepted });
    if (accepted) active.taps.set(beat, delayMs);
  }

  const running = phase.kind === "running";
  const complete = phase.kind === "complete";
  return <dialog ref={dialog} className="ttml-dialog ttml-calibration" aria-labelledby={title} aria-describedby={description}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onKeyDown={event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
      const key = event.key.toLowerCase();
      if (complete && event.target === dialog.current && (key === " " || key === "enter")) {
        event.preventDefault();
        return;
      }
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
    <h3 id={title}>{complete ? "Suggested tap offset" : "Calibrate Offset"}</h3>
    {complete ? <div id={description} className="ttml-calibration-result">
      <strong>{phase.offset > 0 ? "+" : ""}{phase.offset} ms</strong>
      <p className="ttml-hint">{phase.used} of {phase.total} taps after warm-up matched consistently.
        {" "}{phase.offset === 0 ? "Your taps lined up with the clicks." :
          <>Your taps were typically {Math.abs(phase.offset)} ms {phase.offset > 0 ? "early" : "late"}.
          Applying this moves future taps {phase.offset > 0 ? "later" : "earlier"}.</>}</p>
      {phase.estimated && <p className="ttml-hint">Output timestamps were unavailable. This result uses estimated audio latency.</p>}
      <p className="ttml-hint">Applying replaces your tap offset. Existing timings stay unchanged.</p>
      {Math.abs(phase.offset) >= 100 && <p className="ttml-hint">This is a large adjustment. Try again to check that it repeats before applying.</p>}
    </div> : running ? <p className="ttml-hint" id={description}>
      Press <kbd>{nextKey.toUpperCase()}</kbd> or <kbd>Space</kbd>, or click <strong>Tap</strong>. {remaining}s left.
    </p> : <div id={description} className="ttml-calibration-intro">
      <p className="ttml-hint">Tap in time with the clicks. Creator will suggest an offset for future taps. You can review it before saving.</p>
      <p className="ttml-hint">Use the headphones or speakers you sync with. Click <strong>Start</strong> or press <kbd>Space</kbd>. Listen to the first two clicks, then tap along from the third click onward.</p>
    </div>}
    {problem && <p className="ttml-issues" role="status">{problem}</p>}
    <div className="ttml-dialog-row end">
      <button type="button" onClick={onClose}>Cancel</button>
      {complete && <button type="button" onClick={() => setPhase({ kind: "ready" })}>Try again</button>}
      <button key={complete ? "apply" : "tap"} ref={action} type="button" className="primary" disabled={phase.kind === "starting"}
        aria-describedby={complete ? description : undefined}
        onPointerDown={event => {
          if (running && event.isPrimary && event.button === 0) tap(event.timeStamp);
        }}
        onClick={event => {
          if (complete) {
            onApply(phase.offset);
            logCreatorTiming(view, "calibration-applied", { offsetMs: phase.offset });
            onClose();
          } else if (phase.kind === "ready") void start();
          else if (running && event.detail === 0) tap(event.timeStamp);
        }}>
        {complete ? "Apply offset" : running ? "Tap" : phase.kind === "starting" ? "Starting..." : "Start"}
      </button>
    </div>
  </dialog>;
}
