import type { SpotifyCapture } from "./creator/spotify-capture";
import type { Host } from "./host";

// Build two short mono samples once per show. Reuse them at slightly different
// pitches so a volley doesn't require a new noise generator for every spark.
function samples(audio: AudioContext) {
  const rate = 24_000;
  const launch = audio.createBuffer(1, rate * 0.72, rate);
  const burst = audio.createBuffer(1, rate * 1.5, rate);
  const rise = launch.getChannelData(0);
  const boom = burst.getChannelData(0);
  let phase = 0, rumble = 0, crackle = 0;
  for (let i = 0; i < boom.length; i++) {
    const t = i / rate;
    const noise = Math.random() * 2 - 1;
    if (i < rise.length) {
      const p = i / rise.length;
      phase += 2 * Math.PI * (480 + 950 * p + 18 * Math.sin(t * 45)) / rate;
      rise[i] = Math.sin(Math.PI * p) * (0.06 * Math.sin(phase) + 0.1 * noise * (1 - p));
    }
    rumble += 0.045 * (noise - rumble);
    if (t > 0.09 && Math.random() < 0.0018) crackle = Math.random() * 0.35;
    crackle *= 0.992;
    const thump = Math.sin(2 * Math.PI * (56 * t + 4 * (1 - Math.exp(-22 * t))));
    boom[i] = Math.min(1, t * 600, (1.5 - t) * 12) * (
      noise * 0.65 * Math.exp(-45 * t) + thump * 0.46 * Math.exp(-9 * t) +
      rumble * 1.5 * Math.exp(-3.8 * t) + noise * crackle * Math.exp(-1.8 * t)
    );
  }
  return { launch, burst };
}

export function fireworkAudio(view: Window & typeof globalThis, host: Host, capture: SpotifyCapture) {
  let audio: AudioContext;
  try { audio = new view.AudioContext(); }
  catch { return; }
  const { launch, burst } = samples(audio);
  const master = audio.createGain();
  master.gain.value = 0;
  master.connect(audio.destination);
  let volume = 0, playerVolume = host.volume();
  function update() {
    const level = capture.state().status === "idle" ? playerVolume : 0;
    master.gain.value = Math.min(1, Math.max(0, level || 0)) * volume * 0.45;
  }
  const unwatch = host.watchVolume(value => { playerVolume = value; update(); });
  const unsubscribe = capture.subscribe(update);
  const resume = () => { if (audio.state === "suspended") void audio.resume().catch(() => {}); };
  resume();
  view.addEventListener("pointerdown", resume);
  view.addEventListener("keydown", resume);

  function play(buffer: AudioBuffer, at: number, pan: number, pitch: number) {
    const source = audio.createBufferSource();
    const stereo = audio.createStereoPanner();
    source.buffer = buffer;
    source.playbackRate.value = pitch;
    stereo.pan.value = pan;
    source.connect(stereo).connect(master);
    source.onended = () => { source.disconnect(); stereo.disconnect(); };
    source.start(at);
  }
  return {
    setVolume(percent: number) {
      volume = Math.min(100, Math.max(0, percent || 0)) / 100;
      update();
    },
    rocket(delayMs: number, x: number) {
      if (!master.gain.value) return;
      const started = view.performance.now();
      const pan = (x - 0.5) * 1.3;
      function schedule() {
        if (audio.state !== "running" || !master.gain.value) return;
        // Context startup can take a frame. Never replay old bursts after autoplay unlocks.
        const elapsed = view.performance.now() - started;
        if (elapsed > delayMs + 80) return;
        const at = audio.currentTime;
        if (delayMs > 0 && elapsed < 60) play(launch, at, pan, 0.9 + Math.random() * 0.25);
        play(burst, at + Math.max(0, delayMs - elapsed) / 1000, pan, 0.8 + Math.random() * 0.4);
      }
      if (audio.state === "suspended") void audio.resume().then(schedule).catch(() => {});
      else schedule();
    },
    close() {
      unwatch();
      unsubscribe();
      view.removeEventListener("pointerdown", resume);
      view.removeEventListener("keydown", resume);
      master.disconnect();
      void audio.close().catch(() => {});
    },
  };
}
