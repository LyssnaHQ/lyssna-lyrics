import { readLocalJson, writeLocalJson } from "./local-storage";
import type { Host } from "./host";
import { playbackIsLocal } from "./spotify-connect";
import { spotifyVolumeGain } from "./creator/spotify-volume-curve";

const key = "lyssna-lyrics.new-year-volume";
let active: { base: number; restore: () => void } | undefined;

export function effectVolume(host: Host) {
  const volume = host.volume();
  return volume > 0 ? spotifyVolumeGain(active?.base ?? volume) : 0;
}

// Only recover the exact level we left behind if Spotify closed during the fade.
export function recoverNewYearVolume(host: Host) {
  if (active || !playbackIsLocal() || host.lockedVolume() !== undefined) return;
  try {
    const saved = readLocalJson(key);
    localStorage.removeItem(key);
    if (saved && saved.base > 0 && saved.base <= 1 && Math.abs(host.volume() - saved.level) < 0.002) {
      void host.setVolumeIf(saved.base, () => !active && Math.abs(host.volume() - saved.level) < 0.002);
    }
  } catch { /* No recovery marker available. */ }
}

export function lowerNewYearMusic(host: Host) {
  const base = host.volume();
  if (active || !playbackIsLocal() || host.lockedVolume() !== undefined || !(base >= 0.05 && base <= 1)) return;
  // Invert Spotify's volume curve for the app's 10 dB dip.
  const target = spotifyVolumeGain(base) * 10 ** (-10 / 20);
  const knee = spotifyVolumeGain(0.1);
  const low = target < knee ? 0.1 * target / knee : 1 + 0.4 * Math.log10(target);
  let level = base;
  let timer = 0;
  let writing = false;
  const session = { base, restore: () => ramp(base, 3500) };
  active = session;
  const stop = host.watchVolume(value => {
    // A manual adjustment takes precedence, including mute.
    if (Math.abs(value - level) > 0.002) release();
  });
  function release() {
    if (active !== session) return;
    active = undefined;
    window.clearInterval(timer);
    stop();
    try { localStorage.removeItem(key); } catch { /* Optional recovery. */ }
  }
  function ramp(to: number, duration: number) {
    if (active !== session) return;
    window.clearInterval(timer);
    const start = Date.now();
    const from = level;
    const id = timer = window.setInterval(async () => {
      if (writing) return;
      if (!playbackIsLocal() || host.lockedVolume() !== undefined) return release();
      const t = Math.min(1, (Date.now() - start) / duration);
      const next = from + (to - from) * t * t * (3 - 2 * t);
      writing = true;
      try {
        await host.setVolumeIf(next, () => {
          if (active !== session || id !== timer) return false;
          level = next;
          try { writeLocalJson(key, { base, level }); } catch { /* Optional recovery. */ }
          return true;
        });
      } catch {
        return release();
      } finally {
        writing = false;
      }
      if (t === 1 && active === session && id === timer && level === next) {
        window.clearInterval(timer);
        if (to === base) release();
      }
    }, 100);
  }
  ramp(low, 2500);
  return session.restore;
}
