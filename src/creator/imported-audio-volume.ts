const boostDb = 2;
const knee = 0.9;
const limiterCurve = Float32Array.from({ length: 2049 }, (_, index) => {
  const sample = (index / 1024 - 1) * 2;
  const excess = Math.abs(sample) - knee;
  return excess <= 0 ? sample : Math.sign(sample) * (knee + excess / (1 + excess / (1 - knee)));
});

export function createImportedAudioVolume(element: HTMLAudioElement, view: Window & typeof globalThis) {
  let context: AudioContext | undefined;
  try {
    context = new view.AudioContext();
    const gain = context.createGain();
    const limiter = context.createWaveShaper();
    limiter.curve = limiterCurve;
    gain.connect(limiter).connect(context.destination);
    context.createMediaElementSource(element).connect(gain);
    const audioContext = context;
    return {
      setVolume(volume: number) {
        const db = boostDb * Math.max(0, 2 * volume - 1);
        // The limiter maps its [-1, 1] input to [-2, 2] before limiting peaks.
        gain.gain.value = volume * 10 ** (db / 20) / 2;
      },
      resume() {
        if (audioContext.state === "suspended") void audioContext.resume().catch(() => {});
      },
      dispose() { void audioContext.close().catch(() => {}); },
    };
  } catch {
    void context?.close().catch(() => {});
  }
}
