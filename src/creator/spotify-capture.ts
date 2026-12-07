import type { Host } from "../host";
import { spotifySongUri } from "../spotify-song";
import { spectrumBars, VISUALISER_BARS } from "../lyssna/visualiser-frame";
import { createSpectrumAnalyser, spectrumLevel, SPECTRUM_WINDOW_SIZE } from "./spectrum-analysis.js";
import analyserSource from "./spectrum-analysis.js?raw";
import { spotifyWindowMarker } from "./spotify-window";
import { createCapturedReplay, isRecordingComplete, recordedCoverage, savedAudioCleared, type ReplayPacket } from "./captured-replay";
import { trackCapture } from "./capture-sessions";
import { confirmRecordingVolume, recordingVolume } from "./recording-volume";
import processorSource from "./live-spectrum-processor.js?raw";
import {
  LIVE_COLUMNS, LIVE_ROWS, LIVE_SAMPLE_MS,
  AMPLITUDE_COLUMN, MEASURED_COLUMN, INTERPOLATED_COLUMN, saveLiveTiles, type LiveTile,
} from "./spectrum-storage";

type CaptureHandle = { handle: string; origin?: string };
type CaptureDevices = MediaDevices & {
  setCaptureHandleConfig?(config: { handle?: string; exposeOrigin?: boolean; permittedOrigins?: string[] }): void;
};
type CaptureVideo = MediaStreamTrack & { getCaptureHandle?(): CaptureHandle | null };
type DisplayOptions = DisplayMediaStreamOptions & {
  preferCurrentTab: boolean;
  systemAudio: "exclude";
  windowAudio: "window" | "exclude";
  selfBrowserSurface: "include" | "exclude";
  monitorTypeSurfaces: "exclude";
  surfaceSwitching: "exclude";
};
type CaptureStatus = "idle" | "selecting" | "live";
type FrameBatch = { first: number; amplitudes: Float32Array };
type ReplayBatch = { firstFrame: number; samples: Float32Array };
const signalFloor = 10 ** (-120 / 20);
const pcm24Scale = 0x800000;
const minimumCaptureVolume = 0.01;
const limiterRange = 2;
const limiterKnee = 0.97;
const minimumVideo = { width: { max: 16 }, height: { max: 16 }, frameRate: { max: 1 } };

function encodeCapture(samples: Float32Array) {
  return Int32Array.from(samples, (sample) =>
    Math.max(-pcm24Scale, Math.min(pcm24Scale - 1, Math.round(sample * pcm24Scale))));
}

// The preceding gain node maps input ±2 onto this curve. Normal peaks retain
// their shape, and only samples near full scale enter the soft ceiling.
const captureLimiter = Float32Array.from({ length: 2049 }, (_, index) => {
  const sample = (index / 1024 - 1) * limiterRange;
  const over = Math.abs(sample) - limiterKnee;
  return over <= 0 ? sample : Math.sign(sample) * (limiterKnee + over / (1 + over / (1 - limiterKnee)));
});

function captureError(error: unknown) {
  if (!(error instanceof Error)) return "Spotify couldn’t start audio sharing.";
  if (error.name === "NotAllowedError") return "Sharing was cancelled or blocked by this Spotify client (NotAllowedError).";
  return error.message || error.name;
}

type CaptureState = { status: CaptureStatus; message: string; scope?: string; volumeLocked?: boolean };

export function createSpotifyCapture(host: Host, view: Window & typeof globalThis = window) {
  const desktop = view.location.hostname === "xpui.app.spotify.com";
  const sharePrompt = desktop ? "Choose the Spotify window and enable window audio." : "Choose this Spotify tab and enable tab audio.";
  const listeners = new Set<() => void>();
  let state: CaptureState = { status: "idle", message: "" };
  let session: { stop(message?: string): Promise<void> } | undefined;
  let stoppingSession: Promise<void> | undefined;
  let transportRevision = 0;
  let recordingAllowed = false;
  let recordingRevision = 0;
  let usingLocalAudio = false;
  let syncProcessing: (() => void) | undefined;
  let flushSpectrum: (() => Promise<void>) | undefined;
  let unlockVolume: (() => void) | undefined;
  let cancelVolumeWarning: (() => void) | undefined;
  let volumeWarningAccepted = false;
  const spectrum = new Uint8Array(VISUALISER_BARS);
  let spectrumTrack = "";
  let spectrumAt = 0;

  function publish(next: CaptureState) {
    state = next;
    listeners.forEach((listener) => listener());
  }

  function setStatus(status: CaptureStatus) { publish({ ...state, status }); }
  function setMessage(message: string) { if (message !== state.message) publish({ ...state, message }); }

  function syncVolumeLock() {
    const shouldLock = state.status === "live" && recordingAllowed && !usingLocalAudio;
    if (shouldLock === !!unlockVolume) return;
    unlockVolume?.();
    unlockVolume = shouldLock ? host.lockVolume(recordingVolume) : undefined;
    publish({ ...state, volumeLocked: !!unlockVolume });
  }

  function confirmVolumeChanges(accept: () => void, promptView: Window = view) {
    if (volumeWarningAccepted) { accept(); return; }
    if (cancelVolumeWarning) return;
    const windowsMixer = desktop && /^win/i.test(view.navigator.platform);
    cancelVolumeWarning = confirmRecordingVolume(promptView, windowsMixer, (confirmed) => {
      cancelVolumeWarning = undefined;
      if (!confirmed) return;
      volumeWarningAccepted = true;
      accept();
    });
  }

  const recordings = createCapturedReplay(
    (summary) => view.dispatchEvent(new CustomEvent(recordedAudioSaved, { detail: summary })),
    () => setMessage("Couldn’t save all recorded audio. Check Spotify’s local storage space."),
    () => flushSpectrum?.(),
  );
  const { append: appendReplay, flush: flushReplay } = recordings;

  async function start(scope: string) {
    if (session || stoppingSession) return;
    const devices: CaptureDevices | undefined = view.navigator.mediaDevices;
    const origin = view.location.origin;
    if (!devices?.getDisplayMedia || (!desktop && (!devices.setCaptureHandleConfig || origin === "null"))) {
      publish({ status: "idle", scope, message: "This Spotify client can’t verify Spotify-only audio sharing." });
      return;
    }

    const dirty = new Map<string, Map<number, LiveTile>>();
    const durations = new Map<string, number>();
    const sealed = new Set<string>();
    const verification = new AbortController();
    let marker: ReturnType<typeof spotifyWindowMarker> | undefined;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let timer = 0;
    let saveTimer = 0;
    let worklet: AudioWorkletNode | undefined;
    let stopWatching: (() => void) | undefined;
    let stopVolume: (() => void) | undefined;
    let configured = false;
    let spectrumWrites = Promise.resolve();
    let stopping: Promise<void> | undefined;
    let untrack: (() => void) | undefined;
    const flush = () => {
      if (!dirty.size) return spectrumWrites;
      const changed = [...dirty.entries()];
      dirty.clear();
      spectrumWrites = spectrumWrites.then(async () => {
        for (const [uri, tiles] of changed) {
          await saveLiveTiles(uri, [...tiles.values()]);
        }
      }).catch(() => {
        if (session === active) setMessage("Couldn’t save the spectrogram to Spotify’s local storage.");
      });
      return spectrumWrites;
    };
    const clearSeals = (event: Event) => {
      const uri = (event as CustomEvent<string | undefined>).detail;
      if (uri) sealed.delete(uri);
      else sealed.clear();
    };
    const stop = (notice = "") => {
      if (stopping) return stopping;
      if (session !== active) return Promise.resolve();
      session = undefined;
      spectrumAt = 0;
      view.clearInterval(timer);
      view.clearInterval(saveTimer);
      view.removeEventListener(savedAudioCleared, clearSeals);
      stopWatching?.();
      stopVolume?.();
      unlockVolume?.();
      unlockVolume = undefined;
      syncProcessing = undefined;
      if (worklet) {
        worklet.port.close();
        worklet.disconnect();
      }
      verification.abort();
      marker?.remove();
      stream?.getTracks().forEach((track) => track.stop());
      if (configured) {
        try { devices.setCaptureHandleConfig?.({ permittedOrigins: [] }); }
        catch { /* The document may already be unloading. */ }
      }
      if (context) void context.close().catch(() => {});
      const spectrumSaved = flush();
      const audioSaved = flushReplay();
      if (flushSpectrum === flush) flushSpectrum = undefined;
      stopping = stoppingSession = Promise.allSettled([spectrumSaved, audioSaved]).then(() => {
        untrack?.();
        stoppingSession = undefined;
      });
      publish({ status: "idle", message: notice, scope });
      return stopping;
    };
    const active = { stop };
    session = active;
    flushSpectrum = flush;
    view.addEventListener(savedAudioCleared, clearSeals);
    untrack = trackCapture(stop);
    publish({ status: "selecting", message: sharePrompt, scope });
    try {
      const handle = view.crypto.randomUUID();
      if (desktop) marker = spotifyWindowMarker(view);
      else {
        devices.setCaptureHandleConfig?.({ handle, exposeOrigin: true, permittedOrigins: [origin] });
        configured = true;
      }
      context = new view.AudioContext();
      void context.resume().catch(() => {});
      const options: DisplayOptions = {
        video: desktop
          ? { displaySurface: "window", width: { max: 960 }, height: { max: 720 }, frameRate: { max: 1 } }
          : { displaySurface: "browser", ...minimumVideo },
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          restrictOwnAudio: false,
          suppressLocalAudioPlayback: false,
        } as MediaTrackConstraints,
        preferCurrentTab: !desktop,
        systemAudio: "exclude",
        windowAudio: desktop ? "window" : "exclude",
        selfBrowserSurface: desktop ? "exclude" : "include",
        monitorTypeSurfaces: "exclude",
        surfaceSwitching: "exclude",
      };
      stream = await devices.getDisplayMedia(options);
      if (session !== active) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const [video] = stream.getVideoTracks() as CaptureVideo[];
      const [audio] = stream.getAudioTracks();
      if (!audio || audio.readyState !== "live") {
        throw new Error(desktop ? "The picker didn’t supply window audio. Enable Share window audio if offered." :
          "Spotify didn’t share an audio track. Enable tab audio in the picker if offered.");
      }
      let windowVerified = false;
      if (desktop) {
        if (video?.getSettings().displaySurface !== "window" || audio.label !== "Application Audio") {
          throw new Error("Choose the Spotify window with application audio. This client may only offer tab or system audio.");
        }
        setMessage("Verifying the Spotify window…");
        windowVerified = await marker!.matches(video, verification.signal);
        marker?.remove();
        if (session !== active) return;
        if (!windowVerified) throw new Error("Couldn’t verify the Spotify window. Keep it visible and choose it in the picker.");
      }
      const isSpotify = () => {
        if (video?.readyState !== "live") return false;
        if (desktop) return windowVerified && video.getSettings().displaySurface === "window" && audio.label === "Application Audio";
        const source = video?.getCaptureHandle?.();
        return video.getSettings().displaySurface === "browser" &&
          source?.handle === handle && source.origin === origin;
      };
      if (!isSpotify()) throw new Error("Choose the current Spotify tab. Other tabs, windows and system audio are rejected.");
      if (audio.readyState !== "live") throw new Error("Spotify audio sharing ended before capture started.");
      // Keep the track for source and end checks, without consuming its images.
      video.enabled = false;
      if (desktop) void video.applyConstraints(minimumVideo).catch(() => {});

      // Keep a partial recording on one sample grid. New recordings prefer the shared stream's rate.
      await flushReplay();
      const prior = scope === "auto" ? undefined : await recordedCoverage(scope).catch(() => undefined);
      if (session !== active) return;
      const sampleRate = prior?.sampleRate ?? audio.getSettings().sampleRate;
      if (sampleRate && sampleRate !== context.sampleRate) {
        const previous = context;
        try { context = new view.AudioContext({ sampleRate }); }
        catch (error) { if (prior) throw error; }
        if (context !== previous) {
          void previous.close().catch(() => {});
          void context.resume().catch(() => {});
        }
      }

      const stopped = () => stop("Spotify audio sharing ended.");
      video.addEventListener("ended", stopped, { once: true });
      audio.addEventListener("ended", stopped, { once: true });
      video.addEventListener("capturehandlechange", () => { if (!isSpotify()) stop("Spotify audio sharing ended when the source changed."); });
      // Only connect the verified audio track. Captured video is never stored.
      const source = context.createMediaStreamSource(new view.MediaStream([audio]));
      const audioContext = context;
      const gain = audioContext.createGain();
      const limiter = audioContext.createWaveShaper();
      limiter.curve = captureLimiter;
      source.connect(gain).connect(limiter);
      const captureLevel = (volume: number) =>
        volume === 0 ? 0 : 1 / (limiterRange * Math.max(minimumCaptureVolume, Math.min(1, volume)));
      const initialVolume = host.volume();
      let volume = Number.isFinite(initialVolume) ? initialVolume : 1;
      gain.gain.value = captureLevel(volume);
      stopVolume = host.watchVolume(next => {
        if (next === volume || !Number.isFinite(next)) return;
        if (!next || !volume) transportRevision++;
        if (unlockVolume) recordingRevision++;
        volume = next;
        gain.gain.setTargetAtTime(captureLevel(volume), audioContext.currentTime, 0.008);
        syncProcessing?.();
      });
      const halfWindowMs = 500 * SPECTRUM_WINDOW_SIZE / audioContext.sampleRate;
      let previousClock: { uri: string; ms: number; now: number; transportRevision: number } | undefined;
      let lastUri: string | undefined;
      let recordedRevision = recordingRevision;
      let recordingFrom = 0;
      let captureFrom = 0;
      let replayFrom = 0;
      let columnOffset: number | undefined;
      let replayOrigin: number | undefined;
      const leadingAudio: ReplayPacket[] = [];
      let replayHeard = false;
      let suspendedSince = 0;
      let heard = false;
      const levels = new Uint16Array(LIVE_ROWS);
      setStatus("live");
      syncVolumeLock();
      setMessage("");
      function musicTrack() {
        if (!recordingAllowed || !volume || usingLocalAudio || (unlockVolume && volume !== recordingVolume) ||
          !host.playing() || host.djNarrating()) return;
        const track = host.track();
        if (track) return spotifySongUri(track.id);
      }
      const captureClock = () => {
        if (session !== active) return;
        if (!isSpotify()) { stop("Spotify audio sharing ended when the source changed."); return; }
        const uri = musicTrack();
        if (!uri) {
          previousClock = undefined;
          suspendedSince = 0;
          return;
        }
        const now = view.performance.now();
        const audioMs = audioContext.currentTime * 1000;
        if (audioContext.state !== "running") {
          previousClock = undefined;
          if (!suspendedSince) {
            suspendedSince = now;
            void audioContext.resume().catch(() => {});
          }
          if (now - suspendedSince > 3000) stop("Spotify couldn’t start the audio analyser.");
          return;
        }
        suspendedSince = 0;
        const ms = host.position();
        const duration = host.duration();
        if (!Number.isFinite(ms) || duration <= 0) {
          previousClock = undefined;
          return;
        }
        if (!durations.has(uri)) {
          durations.set(uri, duration);
          void isRecordingComplete(uri, duration).then((full) => {
            if (session === active && full) sealed.add(uri);
          }).catch(() => {});
        }
        const playback = { uri, ms, transportRevision };
        const switched = !!lastUri && lastUri !== uri;
        const recordingResumed = recordedRevision !== recordingRevision;
        lastUri = uri;
        recordedRevision = recordingRevision;
        const discontinuity = !previousClock || switched || recordingResumed || playback.transportRevision !== previousClock.transportRevision ||
          playback.ms < previousClock.ms - 40 || Math.abs(playback.ms - previousClock.ms - (now - previousClock.now)) > 100;
        if (discontinuity) {
          captureFrom = audioMs + 160;
          if (recordingResumed) recordingFrom = captureFrom;
          // Allow the first worklet batch at the beginning of a track. Other
          // discontinuities need time for the captured audio to catch up.
          const preroll = switched ? Math.max(0, Math.min(125, playback.ms - 25)) : 125;
          replayFrom = playback.ms < 200 ? Math.max(recordingFrom, audioMs - preroll) : captureFrom;
          columnOffset = undefined;
          replayOrigin = undefined;
          leadingAudio.length = 0;
          replayHeard = false;
        }
        previousClock = { ...playback, now };
        return { uri, duration, ms, now, audioMs, discontinuity };
      };
      const encodeFrame = (amplitudes: Float32Array, start = 0) => {
        if (!heard) {
          let peak = 0;
          for (let row = 0; row < LIVE_ROWS; row++) peak = Math.max(peak, amplitudes[start + row]);
          if (peak <= signalFloor) return false;
          heard = true;
        }
        for (let row = 0; row < LIVE_ROWS; row++) {
          levels[row] = spectrumLevel(amplitudes[start + row]);
        }
        return true;
      };
      const writeFrame = (uri: string, duration: number, frame: number, levels: Uint16Array, before?: Uint16Array, weight = 1) => {
        if (frame < 0 || frame * LIVE_SAMPLE_MS >= duration) return;
        if (!before) {
          spectrumBars(spectrum, levels, 1, 0, true);
          spectrumTrack = uri;
          spectrumAt = view.performance.now();
        }
        const index = Math.floor(frame / LIVE_COLUMNS);
        const column = frame % LIVE_COLUMNS;
        let tiles = dirty.get(uri);
        if (!tiles) dirty.set(uri, tiles = new Map());
        let tile = tiles.get(index);
        if (!tile) {
          tile = { uri, index, levels: new Uint16Array(LIVE_ROWS * LIVE_COLUMNS), filled: new Uint8Array(LIVE_COLUMNS) };
          tiles.set(index, tile);
        }
        if (tile.filled[column] & MEASURED_COLUMN) return;
        for (let row = 0; row < LIVE_ROWS; row++) {
          const level = levels[row];
          tile.levels[row * LIVE_COLUMNS + column] = before ? Math.round(before[row] + (level - before[row]) * weight) : level;
        }
        tile.filled[column] = AMPLITUDE_COLUMN | (before ? INTERPOLATED_COLUMN : MEASURED_COLUMN);
      };
      const sampleOnTimer = () => {
        setMessage("Saving spectrograms only. This client couldn’t start audio recording.");
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = SPECTRUM_WINDOW_SIZE;
        limiter.connect(analyser);
        const samples = new Float32Array(SPECTRUM_WINDOW_SIZE);
        const amplitudes = new Float32Array(LIVE_ROWS);
        const analyse = createSpectrumAnalyser(audioContext.sampleRate, LIVE_ROWS);
        const previousLevels = new Uint16Array(LIVE_ROWS);
        let previousSample = -1;
        let previousSampleAt = 0;
        timer = view.setInterval(() => {
          const clock = captureClock();
          if (!clock || clock.audioMs < captureFrom || audio.muted) {
            previousSample = -1;
            return;
          }
          analyser.getFloatTimeDomainData(samples);
          analyse(samples, samples, samples.length / 2, amplitudes);
          if (!encodeFrame(amplitudes)) return;
          const sample = Math.floor((clock.ms - halfWindowMs) / LIVE_SAMPLE_MS);
          const elapsed = clock.now - previousSampleAt;
          const distance = sample - previousSample;
          if (!clock.discontinuity && previousSample >= 0 && distance > 1 && distance * LIVE_SAMPLE_MS <= 80 && elapsed <= 100 &&
            Math.abs(distance * LIVE_SAMPLE_MS - elapsed) < 35) {
            for (let missing = 1; missing < distance; missing++) writeFrame(clock.uri, clock.duration, previousSample + missing, levels, previousLevels, missing / distance);
          }
          writeFrame(clock.uri, clock.duration, sample, levels);
          previousLevels.set(levels);
          previousSample = sample;
          previousSampleAt = clock.now;
        }, LIVE_SAMPLE_MS);
      };
      saveTimer = view.setInterval(() => { flush(); void flushReplay(); }, 1000);
      try {
        const url = view.URL.createObjectURL(new view.Blob([analyserSource, "\n", processorSource], { type: "text/javascript" }));
        try { await audioContext.audioWorklet.addModule(url); }
        finally { view.URL.revokeObjectURL(url); }
        if (session !== active) return;
        const node = new view.AudioWorkletNode(audioContext, "lyssna-live-spectrum", {
          processorOptions: { rows: LIVE_ROWS, interval: LIVE_SAMPLE_MS },
          outputChannelCount: [1],
        });
        worklet = node;
        const output = audioContext.createGain();
        output.gain.value = 0;
        node.port.onmessage = ({ data }: MessageEvent<FrameBatch | ReplayBatch>) => {
          const clock = captureClock();
          if (!clock || audio.muted) return;
          if ("samples" in data) {
            if (sealed.has(clock.uri)) return;
            const sampleRate = audioContext.sampleRate;
            const firstFrame = Math.max(data.firstFrame, Math.ceil(replayFrom * sampleRate / 1000));
            const firstSample = (firstFrame - data.firstFrame) * 2;
            if (firstSample < data.samples.length) {
              replayOrigin ??= Math.round((clock.ms - clock.audioMs) * sampleRate / 1000);
              const startFrame = firstFrame + replayOrigin;
              const remaining = Math.round(clock.duration * sampleRate / 1000) - startFrame;
              if (remaining <= 0) return;
              const samples = encodeCapture(data.samples.subarray(firstSample, firstSample + remaining * 2));
              const packet = { uri: clock.uri, duration: clock.duration, startFrame, sampleRate, samples, bitrate: host.captureBitrate() };
              replayHeard ||= samples.some((sample) => Math.abs(sample) >= 512);
              if (!replayHeard) {
                leadingAudio.push(packet);
                if (leadingAudio.length > 50) leadingAudio.shift();
                return;
              }
              if (leadingAudio.length) {
                leadingAudio.forEach(appendReplay);
                leadingAudio.length = 0;
              }
              appendReplay(packet);
            }
            return;
          }
          // Map the worklet's continuous audio clock to the Spotify playhead once per uninterrupted stretch.
          const offset = columnOffset ??= Math.round((clock.ms - clock.audioMs - halfWindowMs) / LIVE_SAMPLE_MS);
          for (let i = 0; i < data.amplitudes.length / LIVE_ROWS; i++) {
            if (session !== active) break;
            const sequence = data.first + i;
            if ((sequence + 0.5) * LIVE_SAMPLE_MS < captureFrom || !encodeFrame(data.amplitudes, i * LIVE_ROWS)) continue;
            writeFrame(clock.uri, clock.duration, sequence + offset, levels);
          }
        };
        node.onprocessorerror = () => {
          if (session !== active) return;
          stopWatching?.();
          stopWatching = undefined;
          syncProcessing = undefined;
          node.port.close();
          limiter.disconnect(node);
          node.disconnect();
          worklet = undefined;
          view.clearInterval(timer);
          sampleOnTimer();
        };
        limiter.connect(node).connect(output).connect(audioContext.destination);
        let processing: boolean | undefined;
        const syncWorklet = () => {
          const next = !!musicTrack();
          if (next !== processing) node.port.postMessage(processing = next);
        };
        syncProcessing = syncWorklet;
        stopWatching = host.watchControls(syncWorklet);
        syncWorklet();
        timer = view.setInterval(() => { syncWorklet(); captureClock(); }, 250);
      } catch {
        if (session === active) {
          worklet?.port.close();
          worklet?.disconnect();
          worklet = undefined;
          sampleOnTimer();
        }
      }
    } catch (error) {
      stop(captureError(error));
    }
  }


  return {
    start(scope: string) {
      if (!session && !stoppingSession) confirmVolumeChanges(() => void start(scope));
    },
    confirmVolumeChanges,
    async skipToMissing(uri: string) {
      const track = host.track();
      const duration = host.duration();
      const canSeek = () => !usingLocalAudio && !host.djNarrating() && !!track &&
        spotifySongUri(track.id) === uri && host.track()?.id === track.id && host.duration() === duration;
      if (!canSeek()) throw new Error("Open this track in Spotify playback to skip to missing audio.");
      const position = await recordings.nextMissing(uri, duration, host.position());
      if (!canSeek()) throw new Error("Playback changed while looking for missing audio.");
      if (position === undefined) return false;
      transportRevision++;
      await host.seek(position);
      return true;
    },
    stop() {
      cancelVolumeWarning?.();
      return session?.stop() ?? stoppingSession;
    },
    setRecordingMode(editorOpen: boolean, autoRecord: boolean) {
      const allowed = editorOpen || autoRecord;
      if (recordingAllowed === allowed) return;
      recordingAllowed = allowed;
      recordingRevision++;
      spectrumAt = 0;
      syncVolumeLock();
      syncProcessing?.();
      if (!allowed) {
        void flushSpectrum?.();
        void flushReplay();
      }
    },
    transportChanged: () => { transportRevision++; },
    setLocalAudio(active: boolean) {
      usingLocalAudio = active;
      spectrumAt = 0;
      transportRevision++;
      syncVolumeLock();
      syncProcessing?.();
    },
    state: () => state,
    spectrum(trackId: string) {
      if (spectrumAt && spectrumTrack === spotifySongUri(trackId) && view.performance.now() - spectrumAt < 180) return spectrum;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    sharePrompt,
    recordings,
  };
}

export type SpotifyCapture = ReturnType<typeof createSpotifyCapture>;
export const recordedAudioSaved = "lyssna-lyrics:recorded-audio-saved";
