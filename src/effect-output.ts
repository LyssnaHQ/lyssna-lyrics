export const EFFECT_RATE = 44_100;

export function decodeClip(url: string) {
  const raw = atob(url.slice(url.indexOf(",") + 1));
  return new OfflineAudioContext(2, 1, EFFECT_RATE).decodeAudioData(
    Uint8Array.from(raw, c => c.charCodeAt(0)).buffer,
  );
}

// Place the clip on the wall clock even if decoding or audio startup took a moment.
export function effectOutput(level: () => number) {
  let audio: AudioContext;
  try { audio = new AudioContext(); }
  catch { return { update() {}, play() {}, close() {} }; }
  const gain = audio.createGain();
  gain.connect(audio.destination);
  const update = () => { gain.gain.value = Math.min(1, Math.max(0, level() || 0)); };
  const timer = window.setInterval(update, 50);
  let closed = false;
  const resume = () => { if (audio.state === "suspended") void audio.resume().catch(() => {}); };
  window.addEventListener("pointerdown", resume);
  window.addEventListener("keydown", resume);
  resume();
  return {
    update,
    async play(buffer: AudioBuffer, at: number) {
      if (closed) return;
      if (audio.state === "suspended") await audio.resume().catch(() => {});
      const delay = (at - Date.now()) / 1000;
      if (closed || audio.state !== "running" || -delay >= buffer.duration) return;
      update();
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(gain);
      source.start(audio.currentTime + Math.max(0, delay), Math.max(0, -delay));
    },
    close() {
      closed = true;
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", resume);
      window.removeEventListener("keydown", resume);
      gain.gain.setTargetAtTime(0, audio.currentTime, 0.015);
      window.setTimeout(() => void audio.close().catch(() => {}), 100);
    },
  };
}
