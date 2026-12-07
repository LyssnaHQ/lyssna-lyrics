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
  let boost = 0;
  let attaching = false;
  let disposed = false;

  function applyVolume() {
    if (!gain || !context) { element.volume = level; return; }
    const db = boost * Math.max(0, 2 * level - 1);
    // The limiter maps its [-1, 1] input to [-2, 2] before limiting peaks.
    gain.gain.setTargetAtTime(level * 10 ** (db / 20) / 2, context.currentTime, 0.008);
  }

  function resume() {
    if (disposed || (!context && (!boost || level <= 0.5))) return;
    try {
      const active = context ??= new view.AudioContext();
      const ready = active.state === "running" ? Promise.resolve() : active.resume();
      if (gain || attaching) { void ready.catch(() => {}); return; }
      attaching = true;
      void ready.then(() => {
        if (disposed) return;
        const input = active.createGain();
        input.gain.value = 0;
        const limiter = active.createWaveShaper();
        limiter.curve = limiterCurve;
        input.connect(limiter).connect(active.destination);
        active.createMediaElementSource(element).connect(input);
        gain = input;
        element.volume = 1;
        applyVolume();
      }).catch(() => {}).finally(() => { attaching = false; });
    } catch { /* Keep the element's native output if Web Audio is unavailable. */ }
  }

  return {
    setVolume(volume: number, boostDb: number) {
      if (!Number.isFinite(volume) || volume < 0 || volume > 1) return;
      level = volume;
      boost = boostDb;
      applyVolume();
      if (!gain && boost && level > 0.5) resume();
    },
    resume,
    dispose() {
      disposed = true;
      void context?.close().catch(() => {});
    },
  };
}
