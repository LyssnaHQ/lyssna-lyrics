import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { scheduleMetronomeClick } from "./beat-metronome";
import { useCreatorEnvironment } from "./environment";

const duration = 10;
const beatInterval = 0.6; // 100 BPM
const beatCount = Math.ceil(duration / beatInterval);
const tapWindow = 0.18;
const minimumTaps = 6;

type CalibrationRun = {
  audio: AudioContext;
  firstBeat: number;
  taps: Map<number, number>;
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
  const dialog = useRef<HTMLDialogElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const run = useRef<CalibrationRun>(undefined);
  const [phase, setPhase] = useState<"ready" | "starting" | "running">("ready");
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
    if (phase !== "starting") action.current?.focus();
  }, [phase]);

  function retry(message: string) {
    stop();
    setProblem(message);
    setPhase("ready");
  }

  async function start() {
    if (run.current) return;
    setProblem("");
    setRemaining(duration);
    setPhase("starting");
    let active: CalibrationRun | undefined;
    try {
      const audio = new view.AudioContext();
      active = { audio, firstBeat: Infinity, taps: new Map() };
      run.current = active;
      await audio.resume();
      if (run.current !== active) return;
      if (audio.state !== "running") throw new Error("Metronome audio did not start");
      onStart();
      const { taps } = active;
      const firstBeat = audio.currentTime + beatInterval;
      active.firstBeat = firstBeat;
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
        const delays = [...taps.values()].sort((a, b) => a - b);
        const middle = Math.floor(delays.length / 2);
        const median = (delays[middle] + delays[Math.floor((delays.length - 1) / 2)]) / 2;
        stop();
        onApply(Math.round(-median * 1000));
      }, 100);
      setPhase("running");
    } catch {
      if (!active || run.current === active) retry("Couldn't start the metronome. Try again.");
    }
  }

  function tap(at: number) {
    const active = run.current;
    if (!active || phase !== "running") return;
    const elapsed = audibleTime(active.audio, view.performance, at) - active.firstBeat;
    const beat = Math.round(elapsed / beatInterval);
    const delay = elapsed - beat * beatInterval;
    if (beat < 0 || beat >= beatCount || Math.abs(delay) > tapWindow) return;
    const previous = active.taps.get(beat);
    if (previous === undefined || Math.abs(delay) < Math.abs(previous)) active.taps.set(beat, delay);
  }

  const running = phase === "running";
  return <dialog ref={dialog} className="ttml-dialog ttml-calibration" aria-labelledby={title}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onKeyDown={event => {
      if (!running || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
      const key = event.key.toLowerCase();
      if (key !== nextKey && !(event.target === action.current && (key === " " || key === "enter"))) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) tap(event.timeStamp);
    }}>
    <h3 id={title}>Calibrate Offset</h3>
    <p className="ttml-hint">Tap with each metronome click for {duration} seconds. Creator saves the correction for future timing taps.</p>
    {running && <p className="ttml-hint">
      Press <kbd>{nextKey.toUpperCase()}</kbd> or <kbd>Space</kbd>, or click <strong>Tap</strong>. {remaining}s left.
    </p>}
    {problem && <p className="ttml-issues" role="status">{problem}</p>}
    <div className="ttml-dialog-row end">
      <button type="button" onClick={onClose}>{phase === "ready" ? "Skip" : "Cancel"}</button>
      <button ref={action} type="button" className="primary" disabled={phase === "starting"}
        onPointerDown={event => {
          if (running && event.isPrimary && event.button === 0) tap(event.timeStamp);
        }}
        onClick={event => {
          if (!running) void start();
          else if (event.detail === 0) tap(event.timeStamp);
        }}>
        {running ? "Tap" : phase === "starting" ? "Starting..." : "Start calibration"}
      </button>
    </div>
  </dialog>;
}
