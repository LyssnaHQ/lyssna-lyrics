import { ignoreFailure } from "../ignore-failure";
import { watchPlaybar } from "../host-layout";
import { playbarSelectors } from "../playbar-controls";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "../host-dom";
import { AudioLines, Square, X } from "lucide-react";
import type { Host } from "../host";
import { spotifySongUri } from "../spotify-song";
import { useLocalDevice } from "../spotify-connect";
import { useCreatorPlaybackTransitions } from "./playback-transitions";
import { usePlayback } from "../playback";
import { recordedAudioSaved, type SpotifyCapture } from "./spotify-capture";
import { couldBeComplete, isRecordingComplete, recordedCoverage, previousPercent, recordingPercent, savedAudioCleared, type RecordingCoverage } from "./captured-replay";
import { RecordingDetails, useRecordingKey } from "./recording-meter";
import { exportSection } from "./stored-export";
import type { RecordingFormat } from "./recording-export";
import type { CreatorPlayback } from "./surface";

function PlaybarRecordingMeter({ host, capture, message, start, stop, playback, manageStoredData }: {
  host: Host; capture: SpotifyCapture; message: string; start?(uri: string): void; stop?(): void;
  playback?: CreatorPlayback; manageStoredData(trigger: HTMLElement | null): void;
}) {
  const { track, narrating } = usePlayback(host, true);
  const uri = track && spotifySongUri(track.id);
  const recording = useRecordingKey(uri);
  const duration = host.duration();
  const [coverage, setCoverage] = useState<RecordingCoverage>();
  const [complete, setComplete] = useState<{ uri: string; duration: number }>();
  const [deleting, setDeleting] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const revision = useRef(0);
  const [slot, setSlot] = useState<HTMLElement>();
  const saved = coverage?.uri === uri ? coverage : undefined;
  const full = saved?.version !== 4 && !!complete && complete.uri === uri && complete.duration === duration;
  const percent = recordingPercent(saved, duration, full) ?? 0;
  const local = playback?.trackId === track?.id ? playback : undefined;

  useEffect(() => {
    if (!uri) return;
    let current = true;
    const attempt = revision.current;
    const update = (event: Event) => {
      const summary = (event as CustomEvent<RecordingCoverage>).detail;
      if (summary.uri === uri) {
        revision.current++;
        setCoverage(summary);
      }
    };
    const cleared = (event: Event) => {
      const removed = (event as CustomEvent<string | undefined>).detail;
      if (removed && removed !== uri) return;
      revision.current++;
      setCoverage(undefined);
      setComplete(undefined);
    };
    setRemoveError("");
    setComplete(undefined);
    window.addEventListener(recordedAudioSaved, update);
    window.addEventListener(savedAudioCleared, cleared);
    void recordedCoverage(uri, true).then(summary => summary ?? recordedCoverage(uri)).then((summary) => {
      if (current && attempt === revision.current) {
        setCoverage(summary);
      }
    }).catch(ignoreFailure);
    return () => {
      current = false;
      window.removeEventListener(recordedAudioSaved, update);
      window.removeEventListener(savedAudioCleared, cleared);
    };
  }, [uri, recording]);

  useEffect(() => {
    if (!uri || !saved || saved.version === 4 || saved.sealed || full || !couldBeComplete(saved.frames, duration, saved.sampleRate)) return;
    let current = true;
    const attempt = revision.current;
    void isRecordingComplete(uri, duration).then((complete) => {
      if (current && attempt === revision.current && complete) setComplete({ uri, duration });
    }).catch(ignoreFailure);
    return () => { current = false; };
  }, [uri, saved?.version, saved?.frames, saved?.sampleRate, saved?.sealed, duration, full]);

  useLayoutEffect(() => {
    const container = document.createElement("div");
    container.className = "lyssna-auto-record-slot";
    let attached: boolean | undefined;
    const observer = watchPlaybar(window, () => {
      const bar = document.querySelector(playbarSelectors.bar);
      const repeat = bar?.querySelector('[data-testid="control-button-repeat"]');
      if (!repeat) container.remove();
      else if (repeat.nextElementSibling !== container) repeat.after(container);
      if (attached === !!repeat) return;
      attached = !!repeat;
      setSlot(attached ? container : undefined);
    });
    return () => { observer.disconnect(); container.remove(); };
  }, []);

  async function remove() {
    if (!uri || deleting) return;
    setDeleting(true);
    setRemoveError("");
    try {
      local?.returnToSpotify?.();
      await capture.recordings.remove(uri);
    } catch { setRemoveError("Couldn’t delete the saved recording."); }
    finally { setDeleting(false); }
  }
  async function exportAudio(format: RecordingFormat) {
    if (!uri || !track) return;
    const recording = await capture.recordings.read(uri, local?.read() ?? host.position(), duration);
    if (!recording) throw new Error("There’s no saved section to export.");
    await exportSection(host, track, recording, format);
  }

  const meter = <RecordingDetails view={window} capture={capture} percent={percent}
    isLegacy={!!saved && saved.version !== 4} legacyPercent={previousPercent(saved, duration)} deleting={deleting}
    track={uri && track ? { uri, name: track.title, artists: track.artists, cover: track.cover } : undefined}
    message={removeError || message || (stop && (narrating ? "Waiting for the DJ to finish…" : "Sharing Spotify audio.")) || undefined}
    start={start && uri ? () => start(uri) : undefined} stop={stop}
    skipToMissing={uri && !local && !narrating && percent > 0 && percent < 100 ? () => capture.skipToMissing(uri) : undefined}
    returnToSpotify={local?.returnToSpotify} remove={remove} exportAudio={exportAudio} manageStoredData={manageStoredData} />;
  return slot ? createPortal(meter, slot) : <div className="lyssna-auto-record-slot floating">{meter}</div>;
}

export function PlaybarRecorder({ capture, host, editorOpen, prompt, playback, manageStoredData }: {
  capture: SpotifyCapture; host: Host; editorOpen: boolean; prompt: boolean;
  playback?: CreatorPlayback; manageStoredData(trigger: HTMLElement | null): void;
}) {
  const state = useSyncExternalStore(capture.subscribe, capture.state);
  useCreatorPlaybackTransitions(host, { audioCrossfade: state.status === "live", autoMix: state.status === "live" });
  const [skipped, setSkipped] = useState(false);
  const here = useLocalDevice();
  useEffect(() => {
    if (state.status === "live") setSkipped(true);
  }, [state.status]);
  if (editorOpen || !here) return null;

  const selecting = state.status === "selecting";
  const stop = () => { setSkipped(true); void capture.stop(); };
  const showPrompt = prompt && !skipped && (state.status === "idle" || (selecting && state.scope === "auto"));
  return <>
    <PlaybarRecordingMeter host={host} capture={capture} message={state.message}
      start={state.status === "idle" ? () => void capture.start("auto") : undefined}
      stop={state.status !== "idle" ? stop : undefined} playback={playback} manageStoredData={manageStoredData} />
    {showPrompt && <aside className="lyssna-auto-record" aria-label="Lyssna Auto Record">
      <AudioLines size={18} aria-hidden="true" />
      <div role="status">
        <strong>Lyssna Auto Record</strong>
        <p>{state.message || capture.sharePrompt}</p>
      </div>
      {selecting ? <button type="button" onClick={stop}>
        <Square size={14} aria-hidden="true" />Cancel
      </button> : <>
        <button type="button" onClick={() => void capture.start("auto")}>Share Spotify audio</button>
        <button type="button" title="Skip Auto Record this session" aria-label="Skip Auto Record this session" onClick={() => setSkipped(true)}>
          <X size={16} />
        </button>
      </>}
    </aside>}
  </>;
}
