import { clamp01 } from "../unit-interval";
import { ignoreFailure } from "../ignore-failure";
import { useLatest } from "../component-refs";
import { useEffect, useRef } from "react";
import { gridStep, type Beat } from "./beat-tempo";
import { useCreatorEnvironment } from "./environment";

function scheduleMetronomeClick(audio: AudioContext, output: AudioNode, at: number, downbeat: boolean) {
  const tick = audio.createOscillator();
  const shape = audio.createGain();
  tick.frequency.value = downbeat ? 1250 : 900;
  shape.gain.setValueAtTime(0, at);
  shape.gain.linearRampToValueAtTime(downbeat ? 0.12 : 0.08, at + 0.002);
  shape.gain.exponentialRampToValueAtTime(0.001, at + 0.032);
  tick.connect(shape).connect(output);
  tick.onended = () => { tick.disconnect(); shape.disconnect(); };
  tick.start(at);
  tick.stop(at + 0.035);
  return tick;
}

export function useBeatMetronome(enabled: boolean, beat: Beat | undefined) {
  const { view, read, seekRevision, capture, playbackRate, transportPlaying, playbackVolume } = useCreatorEnvironment();
  const level = useLatest(playbackVolume);
  const context = useRef<AudioContext>(undefined);
  useEffect(() => () => { void context.current?.close().catch(ignoreFailure); }, []);
  useEffect(() => {
    if (!enabled || !beat || !transportPlaying || !(playbackRate > 0)) return;
    let audio: AudioContext;
    try { audio = context.current ??= new view.AudioContext(); }
    catch { return; }
    void audio.resume().catch(ignoreFailure);

    const scheduled = new Set<OscillatorNode>();
    const period = gridStep(beat, 1);
    const offsetMs = beat.offsetMs;
    let nextBeat: number | undefined;
    let anchor: { time: number; position: number; revision: number } | undefined;
    let motion: { time: number; position: number; revision: number } | undefined;
    const output = audio.createGain();
    output.connect(audio.destination);
    function clear() {
      for (const tick of scheduled) tick.stop();
      scheduled.clear();
      nextBeat = undefined;
      anchor = undefined;
    }
    function pass() {
      if (capture.state().status !== "idle" || audio.state !== "running") return;
      const clock = audio.currentTime;
      const position = read();
      const revision = seekRevision();
      output.gain.value = clamp01(level.current);
      if (!motion || motion.revision !== revision || position < motion.position) {
        clear();
        motion = { time: clock, position, revision };
        return;
      }
      if (position > motion.position) motion = { time: clock, position, revision };
      else if (!anchor || clock - motion.time > 0.13) { clear(); return; }
      const predicted = anchor && anchor.position + (clock - anchor.time) * 1000 * playbackRate;
      if (predicted === undefined || !anchor || anchor.revision !== revision || Math.abs(predicted - position) > 85) {
        clear();
        anchor = { time: clock, position, revision };
      } else anchor.position += (position - predicted) * 0.13;

      const latency = audio.outputLatency || audio.baseLatency || 0;
      const now = anchor.position + (clock + latency - anchor.time) * 1000 * playbackRate;
      const first = Math.ceil((now - offsetMs) / period);
      nextBeat = Math.max(first, nextBeat ?? first);
      for (;;) {
        const ms = offsetMs + nextBeat * period;
        const at = anchor.time + (ms - anchor.position) / (1000 * playbackRate) - latency;
        if (at > clock + 0.075) break;
        const downbeat = nextBeat % 4 === 0;
        nextBeat++;
        if (ms < 0 || at < clock) continue;
        const tick = scheduleMetronomeClick(audio, output, at, downbeat);
        tick.addEventListener("ended", () => scheduled.delete(tick), { once: true });
        scheduled.add(tick);
      }
    }
    const unwatch = capture.subscribe(() => { if (capture.state().status !== "idle") clear(); });
    const timer = view.setInterval(pass, 25);
    pass();
    return () => { view.clearInterval(timer); unwatch(); clear(); output.disconnect(); };
  }, [beat, capture, enabled, playbackRate, transportPlaying, read, seekRevision, view]);
}
