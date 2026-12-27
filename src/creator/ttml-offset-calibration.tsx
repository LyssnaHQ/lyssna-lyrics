import { isString } from "../value-types";
import { ignoreFailure } from "../ignore-failure";
import { cancelEvent, preventDefault } from "../listen";
import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { diagnosticLoggingEnabled, logCreatorTiming } from "../diagnostics";
import { useCreatorEnvironment } from "./environment";
import { pcmWavHeader } from "./pcm-wav";

const duration = 10;
const beatIntervalMs = 600; // 100 BPM
const leadMs = beatIntervalMs;
const durationMs = duration * 1000;
const beatCount = Math.ceil(durationMs / beatIntervalMs);
const warmupBeats = 2;
const minimumTaps = 10;
const maxClockShiftMs = 60;
const maxTapDeviationMs = 45;
const maxSegmentShiftMs = 45;
const maxRoundDifferenceMs = 20;
const maxSuggestionMs = 80;
const neutralMs = 15;

type Round = { delay: number; used: number; estimated: boolean };
type CalibrationPhase = { kind: "ready" | "starting" | "running" }
  | { kind: "complete"; offset: number; second: Round };

type CalibrationRun = {
  audio: AudioContext;
  source?: AudioBufferSourceNode;
  start: number;
  period: number;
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
  if (!run.clock && renderedMs >= run.period * 2) run.clock = valid ? "output" : "estimated";
  const clock = run.clock ?? (valid ? "output" : "estimated");
  const positionMs = clock === "output" ? deviceMs
    : renderedMs - ((audio.baseLatency || 0) + (audio.outputLatency || 0)) * 1000;
  if (positionMs === undefined || (clock === "output" && !valid)) return;
  const originMs = now - positionMs;
  if (run.clock) run.originMs ??= originMs;
  return { clock, positionMs, outputDelayMs: renderedMs - positionMs,
    clockShiftMs: originMs - (run.originMs ?? originMs) };
}

function median(samples: number[]) {
  const values = [...samples].sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return (values[middle] + values[Math.floor((values.length - 1) / 2)]) / 2;
}

// A steady bias should persist across the entire round. Check the middle
// too, before filtering outliers, so speeding up then slowing down is visible.
function assessRound(run: CalibrationRun): Round | string {
  const groups: number[][] = [[], [], []];
  for (const [beat, delay] of run.taps) {
    groups[Math.floor((beat - warmupBeats) * 3 / (beatCount - warmupBeats))].push(delay);
  }
  if (run.taps.size < minimumTaps || groups.some(group => group.length < 3))
    return "Too few taps across the round. Tap once per click after the first two.";
  const centers = groups.map(median);
  if (Math.max(...centers) - Math.min(...centers) > maxSegmentShiftMs)
    return "Your timing shifted during the round. A fixed offset would only help part of it.";
  const delays = [...run.taps.values()];
  const center = median(delays);
  const consistent = delays.filter(delay => Math.abs(delay - center) <= maxTapDeviationMs);
  if (consistent.length < minimumTaps || consistent.length < run.attempts * 0.75)
    return "The taps varied too much to suggest a reliable offset.";
  const delay = median(consistent);
  if (Math.abs(delay) > maxSuggestionMs)
    return "The taps were too far from the clicks to recommend a safe adjustment. Listen for two clicks before joining in.";
  return { delay, used: consistent.length, estimated: run.clock === "estimated" };
}

function formatOffset(value: number) {
  return (value > 0 ? "+" : "") + value + " ms";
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

export function OffsetCalibration({ nextKey, currentOffset, onStart, onApply, onClose }: {
  currentOffset: number;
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
  const [first, setFirst] = useState<Round>();
  const [remaining, setRemaining] = useState(duration);
  const [problem, setProblem] = useState("");
  const stop = useCallback(() => {
    const active = run.current;
    run.current = undefined;
    if (!active) return;
    view.clearInterval(active.timer);
    active.source?.disconnect();
    void active.audio.close().catch(ignoreFailure);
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
    if (phase.kind === "complete" || (phase.kind === "ready" && (first || problem))) dialog.current?.focus();
    else if (phase.kind !== "starting") action.current?.focus();
  }, [phase.kind, first, problem]);

  function retry(message: string) {
    stop();
    setFirst(undefined);
    setProblem(message);
    setPhase({ kind: "ready" });
  }

  async function start() {
    if (run.current) return;
    setProblem("");
    // Replay the same click track faster for the confirmation round.
    // Keep delays in real milliseconds so both estimates are comparable.
    const rate = first ? 1.2 : 1;
    const period = beatIntervalMs / rate;
    const roundDuration = durationMs / rate;
    setRemaining(Math.ceil(roundDuration / 1000));
    setPhase({ kind: "starting" });
    let active: CalibrationRun | undefined;
    try {
      const audio = new view.AudioContext({ latencyHint: "interactive" });
      const taps = new Map<number, number>();
      const session: CalibrationRun = { audio, start: 0, period, attempts: 0, taps };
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
      source.playbackRate.value = rate;
      source.connect(audio.destination);
      session.start = audio.currentTime + 0.05;
      source.start(session.start);
      session.source = source;
      const startedAt = view.performance.now();
      logCreatorTiming?.(view, "calibration-playing", {
        round: first ? 2 : 1, leadMs: period, beatIntervalMs: period, sampleRate: audio.sampleRate, startContextMs: session.start * 1000,
        baseLatencyMs: audio.baseLatency * 1000, outputLatencyMs: audio.outputLatency * 1000,
      });
      let lastBeat = -1;
      session.timer = view.setInterval(() => {
        if (run.current !== session) return;
        const now = view.performance.now();
        const sample = outputPosition(session, now);
        if (audio.state !== "running" || !sample || Math.abs(sample.clockShiftMs) > maxClockShiftMs ||
            now - startedAt > period + roundDuration + 3000) {
          logCreatorTiming?.(view, "calibration-output-interrupted", { state: audio.state, ...sample });
          retry("Audio playback or its timing changed. Try again with the same output device.");
          return;
        }
        const elapsed = sample.positionMs - period;
        if (elapsed < roundDuration) {
          const beat = Math.floor(elapsed / period);
          if (diagnosticLoggingEnabled() && beat > lastBeat && beat < beatCount) {
            lastBeat = beat;
            logCreatorTiming?.(view, "calibration-beat", {
              beat, beatAtMs: view.performance.timeOrigin + now - (elapsed - beat * period), ...sample,
            });
          }
          setRemaining(Math.max(0, Math.ceil((roundDuration - Math.max(0, elapsed)) / 1000)));
          return;
        }
        const result = assessRound(session);
        logCreatorTiming?.(view, "calibration-round", {
          round: first ? 2 : 1, attempts: session.attempts, taps: taps.size, clock: session.clock,
          ...(isString(result) ? { reason: result } : result),
        });
        if (isString(result)) return retry(result);
        if (!first) {
          stop();
          setFirst(result);
          setPhase({ kind: "ready" });
          return;
        }
        if (first.estimated !== result.estimated || Math.abs(first.delay - result.delay) > maxRoundDifferenceMs) {
          retry("The two rounds disagreed. Keep your current offset and try again when ready.");
          return;
        }
        const correction = -(first.delay + result.delay) / 2;
        const offset = Math.abs(correction) <= neutralMs ? 0 : Math.round(correction);
        logCreatorTiming?.(view, "calibration-result", { offsetMs: offset, firstMs: first.delay, secondMs: result.delay });
        stop();
        setPhase({ kind: "complete", offset, second: result });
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
    if (!sample || Math.abs(sample.clockShiftMs) > maxClockShiftMs) return;
    const mediaSampleMs = sample.positionMs;
    const handlerDelayMs = now - at;
    const elapsed = mediaSampleMs - handlerDelayMs - active.period;
    const beat = Math.round(elapsed / active.period);
    const delayMs = elapsed - beat * active.period;
    const scored = beat >= warmupBeats && beat < beatCount;
    if (scored) active.attempts++;
    const duplicate = active.taps.has(beat);
    const accepted = scored && !duplicate && Math.abs(delayMs) <= active.period / 2 - 50 &&
      handlerDelayMs >= -1 && handlerDelayMs < active.period / 2;
    logCreatorTiming?.(view, "calibration-tap", { inputAtMs: view.performance.timeOrigin + at, handlerDelayMs,
      ...sample, mediaSampleMs, beat, delayMs, duplicate, accepted });
    if (accepted) active.taps.set(beat, delayMs);
  }

  const running = phase.kind === "running";
  const complete = phase.kind === "complete";
  const unchanged = complete && phase.offset === currentOffset;
  const round = first ? 2 : 1;
  const startLabel = problem ? "Try again" : first ? "Start round 2" : "Start round 1";
  const actionLabel = complete ? (unchanged ? "Done" : "Apply offset")
    : running ? "Tap" : phase.kind === "starting" ? "Starting..." : startLabel;
  return <dialog ref={dialog} className="ttml-dialog ttml-calibration" aria-labelledby={title} aria-describedby={description}
    onCancel={event => { preventDefault(event); onClose(); }}
    onKeyDown={event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
      const key = event.key.toLowerCase();
      if (complete && event.target === dialog.current && (key === " " || key === "enter")) {
        preventDefault(event);
        return;
      }
      const onPrimary = event.target === action.current;
      const startWithSpace = phase.kind === "ready" && onPrimary && key === " ";
      const tapWithKey = running && (key === nextKey || (onPrimary && (key === " " || key === "enter")));
      if (!startWithSpace && !tapWithKey) return;
      cancelEvent(event);
      if (event.repeat) return;
      if (startWithSpace) void start();
      else tap(event.timeStamp);
    }}>
    <h3 id={title}>{complete ? unchanged ? "Keep your current offset" : "Suggested tap offset"
      : problem ? "No reliable offset" : "Calibrate Offset"}</h3>
    {complete && first ? <div id={description} className="ttml-calibration-result">
      <strong>{formatOffset(phase.offset)}</strong>
      <p className="ttml-hint">Both speeds agreed within {maxRoundDifferenceMs} ms.
        {" "}{first.used + phase.second.used} taps contributed to the result.</p>
      {phase.second.estimated && <p className="ttml-hint">Output timestamps were unavailable. Both rounds used estimated audio latency.</p>}
      {!unchanged && <p className="ttml-hint">This would replace your current offset of {formatOffset(currentOffset)}.
        {" "}{phase.offset === 0 ? "Future taps will use their original timing."
          : "Future taps will be timed " + Math.abs(phase.offset) + " ms " + (phase.offset < 0 ? "earlier." : "later.")}</p>}
    </div> : running || phase.kind === "starting" ? <div id={description} className="ttml-calibration-intro">
      <b>Round {round} of 2, {remaining}s left</b>
      <p className="ttml-hint">Listen for two clicks, then tap once per click with <kbd>{nextKey.toUpperCase()}</kbd>, <kbd>Space</kbd> or the <strong>Tap</strong> button.</p>
    </div> : <div id={description} className="ttml-calibration-intro">
      {problem ? <p role="status">{problem}</p> : first
        ? <p>Round 1 complete. Round 2 is faster. Use the same key and audio device.</p>
        : <p>Tap along at two speeds. Both rounds need to agree before you can apply an offset.</p>}
      <p className="ttml-hint">Your current offset is {formatOffset(currentOffset)}. Nothing changes until you choose <strong>Apply offset</strong>.</p>
      {!problem && <p className="ttml-hint">Listen to the first two clicks. Start tapping on the third.</p>}
    </div>}
    <div className="ttml-dialog-row end">
      {!unchanged && <button type="button" onClick={onClose}>Cancel</button>}
      {complete && <button type="button" onClick={() => { setFirst(undefined); setPhase({ kind: "ready" }); }}>Try again</button>}
      <button key={complete ? "apply" : "tap"} ref={action} type="button" className="primary" disabled={phase.kind === "starting"}
        aria-describedby={complete ? description : undefined}
        onPointerDown={event => {
          if (running && event.isPrimary && event.button === 0) tap(event.timeStamp);
        }}
        onClick={event => {
          if (complete) {
            if (unchanged) { onClose(); return; }
            onApply(phase.offset);
            logCreatorTiming?.(view, "calibration-applied", { offsetMs: phase.offset });
            onClose();
          } else if (phase.kind === "ready") void start();
          else if (running && event.detail === 0) tap(event.timeStamp);
        }}>
        {actionLabel}
      </button>
    </div>
  </dialog>;
}
