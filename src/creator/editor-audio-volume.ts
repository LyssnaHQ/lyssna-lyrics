import { ignoreFailure } from "../ignore-failure";

export const importedAudioBoostDb = 2;
const knee = 0.9;
const limiterCurve = Float32Array.from({ length: 2049 }, (_, index) => {
  const sample = (index / 1024 - 1) * 2;
  const excess = Math.abs(sample) - knee;
  return excess <= 0 ? sample : Math.sign(sample) * (knee + excess / (1 + excess / (1 - knee)));
});

export function createEditorAudioVolume(element: HTMLAudioElement, view: Window & typeof globalThis) {
  let context: AudioContext | undefined;
  let gain: GainNode | undefined;
  let level = element.volume;
  let attaching = false;
  let disposed = false;

  function applyVolume() {
    if (!gain || !context) { element.volume = Math.min(level, 1); return; }
    // The limiter maps its [-1, 1] input to [-2, 2] before limiting peaks.
    gain.gain.setTargetAtTime(level / 2, context.currentTime, 0.008);
  }

  function resume() {
    if (disposed || (!context && level <= 1)) return;
    try {
      const active = context ??= new view.AudioContext();
      const ready = active.state === "running" ? Promise.resolve() : active.resume();
      if (gain || attaching) { void ready.catch(ignoreFailure); return; }
      attaching = true;
      void ready.then(() => {
        if (disposed) return;
        const input = active.createGain();
        input.gain.value = level / 2;
        const limiter = active.createWaveShaper();
        limiter.curve = limiterCurve;
        input.connect(limiter).connect(active.destination);
        active.createMediaElementSource(element).connect(input);
        gain = input;
        element.volume = 1;
      }).catch(ignoreFailure).finally(() => { attaching = false; });
    } catch { /* Keep the element's native output if Web Audio is unavailable. */ }
  }

  return {
    setLevel(amplitude: number) {
      if (!Number.isFinite(amplitude) || amplitude < 0) return;
      level = amplitude;
      applyVolume();
      if (!gain && level > 1) resume();
    },
    resume,
    dispose() {
      disposed = true;
      void context?.close().catch(ignoreFailure);
    },
  };
}
