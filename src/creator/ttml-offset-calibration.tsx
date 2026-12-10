import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { scheduleMetronomeClick } from "./beat-metronome";
import { useCreatorEnvironment } from "./environment";

const duration = 10;
const beatInterval = 0.6; // 100 BPM
const beatCount = Math.ceil(duration / beatInterval);
const earlyTolerance = 0.15;
const lateTolerance = 0.4;
const minimumTaps = 6;

type CalibrationPhase = { kind: "ready" | "starting" | "running" } | { kind: "complete"; offset: number };

type CalibrationRun = {
  audio: AudioContext;
  firstBeat: number;
  firstBeatAt: number;
  taps: Map<number, { heardError: number; delayMs: number }>;
  timer?: number;
};

function audibleTime(audio: AudioContext, performance: Performance, at: number) {
  const output = audio.getOutputTimestamp?.();
  if (output?.performanceTime && output.contextTime !== undefined) {
    return output.contextTime + (at - output.performanceTime) / 1000;
  }
  return audio.currentTime - (audio.baseLatency || 0) - (audio.outputLatency || 0) + (at - performance.now()) / 1000;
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
      const audio = new view.AudioContext();
      active = { audio, firstBeat: Infinity, firstBeatAt: Infinity, taps: new Map() };
      run.current = active;
      await audio.resume();
      if (run.current !== active) return;
      if (audio.state !== "running") throw new Error("Metronome audio did not start");
      onStart();
      const { taps } = active;
      const firstBeat = audio.currentTime + beatInterval;
      active.firstBeat = firstBeat;
      active.firstBeatAt = view.performance.now() + beatInterval * 1000;
      for (let beat = 0; beat < beatCount; beat++) {
        scheduleMetronomeClick(audio, audio.destination, firstBeat + beat * beatInterval, beat % 4 === 0);
      }
      active.timer = view.setInterval(() => {
        if (audio.state !== "running") {
          retry("Metronome audio stopped. Try again.");
          return;
        }
        const elapsed = audibleTime(audio, view.performance, view.performance.now()) - firstBeat;
        if (elapsed < duration) {
          setRemaining(duration - Math.max(0, Math.floor(elapsed)));
          return;
        }
        if (taps.size < minimumTaps) {
          retry(`Tap along with at least ${minimumTaps} clicks. Try again.`);
          return;
        }
        const delays = [...taps.values()].map(tap => tap.delayMs).sort((a, b) => a - b);
        const middle = Math.floor(delays.length / 2);
        const median = (delays[middle] + delays[Math.floor((delays.length - 1) / 2)]) / 2;
        const offset = Math.round(-median);
        stop();
        onApply(offset);
        setPhase({ kind: "complete", offset });
      }, 100);
      setPhase({ kind: "running" });
    } catch {
      if (!active || run.current === active) retry("Couldn't start the metronome. Try again.");
    }
  }

  function tap(at: number) {
    const active = run.current;
    if (!active || phase.kind !== "running") return;
    const elapsed = audibleTime(active.audio, view.performance, at) - active.firstBeat;
    const beat = Math.floor((elapsed + earlyTolerance) / beatInterval);
    const beatTime = beat * beatInterval;
    const heardDelay = elapsed - beatTime;
    if (beat < 0 || beat >= beatCount || heardDelay > lateTolerance) return;
    // Match the heard beat, then measure from its scheduled time to include output delay.
    const delayMs = at - (active.firstBeatAt + beatTime * 1000);
    const heardError = Math.abs(heardDelay);
    const previous = active.taps.get(beat);
    if (!previous || heardError < previous.heardError) active.taps.set(beat, { heardError, delayMs });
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
    </div> : running ? <p className="ttml-hint" id={description}>
      Press <kbd>{nextKey.toUpperCase()}</kbd> or <kbd>Space</kbd>, or click <strong>Tap</strong>. {remaining}s left.
    </p> : <div id={description} className="ttml-calibration-intro">
      <p className="ttml-hint">Wireless headphones and reaction time can make taps land late. Creator measures the time from each metronome click to your tap and uses it to correct future taps.</p>
      <p className="ttml-hint">Use the headphones or speakers you sync with. Click <strong>Start</strong> or press <kbd>Space</kbd>, then tap in time for {duration} seconds.</p>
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
