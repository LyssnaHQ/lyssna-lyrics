import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { Disc3 } from "lucide-react";
import type { Host } from "./host";
import { FullscreenHeartIcon, FullscreenPauseIcon, FullscreenPlayIcon, FullscreenRepeatIcon, FullscreenShuffleIcon, FullscreenVolumeIcon, SkipNextIcon, SkipPreviousIcon } from "./lyssna/fullscreen-icons";
import type { Settings } from "./settings";
import { clock, usePlaybackControls, usePosition } from "./playback";
import type { CreatorPlayback } from "./creator/surface";
import type { SpotifyCapture } from "./creator/spotify-capture";
import { recordingVolume } from "./creator/recording-volume";

function clearPointerFocus({ currentTarget }: { currentTarget: HTMLInputElement }) {
  delete currentTarget.dataset.pointerFocus;
}

const rangeFocus = {
  onPointerDown({ currentTarget }: { currentTarget: HTMLInputElement }) { currentTarget.dataset.pointerFocus = ""; },
  onKeyDown: clearPointerFocus,
  onBlur: clearPointerFocus,
};

// Keep the progress clock out of the artwork, volume and transport controls.
function FullscreenSeek({ host, playing, view, trackId, localPlayback, narrating }: {
  host: Host; playing: boolean; view: Window; trackId?: string; localPlayback?: CreatorPlayback; narrating: boolean;
}) {
  const position = usePosition(host, playing, view, localPlayback?.read, 1000 / 30);
  const seek = localPlayback?.seek ?? host.seek;
  const duration = host.duration();
  const [seeking, setSeeking] = useState<number>();
  const pendingSeek = useRef<number | undefined>(undefined);
  const seekInput = useRef<HTMLInputElement>(null);
  function finishSeek(commit = true) {
    const target = pendingSeek.current;
    pendingSeek.current = undefined;
    setSeeking(undefined);
    if (commit && target !== undefined) seek(target);
  }
  useLayoutEffect(() => {
    pendingSeek.current = undefined;
    setSeeking(undefined);
  }, [trackId]);
  useLayoutEffect(() => {
    const page = seekInput.current?.closest<HTMLElement>(".lyrics-page");
    if (seeking === undefined || !page) return;
    page.dataset.seeking = "true";
    return () => { delete page.dataset.seeking; };
  }, [seeking !== undefined]);
  const elapsed = Math.min(seeking ?? position, duration);
  const total = clock(duration);
  return <>
    <div className="lyrics-glass-seek">
      <span className="lyrics-glass-fill" aria-hidden="true" style={{ translate: `${elapsed / Math.max(1, duration) * 100 - 100}%` }} />
      <input ref={seekInput} aria-label="Seek position" type="range" min={0} max={duration || 1} {...rangeFocus}
        disabled={narrating || !duration} value={elapsed}
        onChange={(event) => {
          pendingSeek.current = event.target.valueAsNumber;
          setSeeking(pendingSeek.current);
        }}
        onPointerDown={(event) => {
          rangeFocus.onPointerDown(event);
          event.currentTarget.setPointerCapture(event.pointerId);
          setSeeking(position);
        }}
        onPointerUp={(event) => { finishSeek(); event.currentTarget.blur(); }}
        onPointerCancel={() => finishSeek(false)}
        onKeyUp={() => finishSeek()}
        onBlur={(event) => { clearPointerFocus(event); finishSeek(); }} />
    </div>
    <div className="lyrics-fullscreen-times"><time>{clock(elapsed)}</time><time>{total}</time></div>
  </>;
}

function FullscreenVolume({ host, capture, view, settings, overCover }: {
  host: Host;
  capture: SpotifyCapture;
  view: Window;
  settings: Settings;
  overCover: boolean;
}) {
  const [volume, setVolume] = useState(host.volume);
  const volumeLocked = useSyncExternalStore(capture.subscribe, () => !!capture.state().volumeLocked);
  const displayedVolume = volumeLocked ? host.lockedVolume() ?? recordingVolume : volume;
  const audible = useRef(volume || 0.5);
  const volumeWrite = useRef<{ timer?: number; level?: number; lastWrite: number }>({ lastWrite: -Infinity });
  function flushVolume() {
    const pending = volumeWrite.current;
    view.clearTimeout(pending.timer);
    pending.timer = undefined;
    if (pending.level === undefined) return;
    const level = pending.level;
    pending.level = undefined;
    if (host.lockedVolume() !== undefined) return;
    pending.lastWrite = view.performance.now();
    host.setVolume(level);
  }
  useEffect(() => {
    if (volumeLocked) volumeWrite.current.lastWrite = -Infinity;
    const unwatch = host.watchVolume((level) => {
      const pending = volumeWrite.current;
      if (pending.level !== undefined || view.performance.now() - pending.lastWrite < 150) return;
      if (!volumeLocked && level > 0) audible.current = level;
      setVolume(level);
    });
    return () => { unwatch(); flushVolume(); };
  }, [host, view, volumeLocked]);
  function changeVolume(level: number) {
    if (host.lockedVolume() !== undefined) return;
    if (level > 0) audible.current = level;
    setVolume(level);
    const pending = volumeWrite.current;
    pending.level = level;
    const delay = 100 - (view.performance.now() - pending.lastWrite);
    if (delay <= 0) flushVolume();
    else pending.timer ??= view.setTimeout(flushVolume, delay);
  }
  return settings.fullscreen_volume !== "off" && (
    <div className={`lyrics-fullscreen-volume ${overCover ? settings.fullscreen_volume : "below"}`}>
      <div className="lyrics-volume-pill" data-level={displayedVolume <= 0 ? "muted" : displayedVolume < 0.5 ? "low" : "high"}
        data-recording-locked={volumeLocked || undefined} title={volumeLocked ? `Volume is locked at ${Math.round(displayedVolume * 100)}% while recording` : undefined}
        style={{ "--range": `${displayedVolume * 100}%` } as CSSProperties}>
        <span className="lyrics-volume-fill" aria-hidden="true" />
        <input aria-label="Volume" type="range" min={0} max={1} step={0.01} {...rangeFocus}
          value={displayedVolume} disabled={volumeLocked} onChange={(event) => changeVolume(event.target.valueAsNumber)}
          onPointerUp={(event) => event.currentTarget.blur()} onPointerCancel={flushVolume} onKeyUp={flushVolume}
          onBlur={(event) => { clearPointerFocus(event); flushVolume(); }} />
        <button className="lyrics-volume-icon" type="button" aria-label={displayedVolume ? "Mute" : "Unmute"} disabled={volumeLocked}
          onClick={() => { changeVolume(volume ? 0 : audible.current); flushVolume(); }}><FullscreenVolumeIcon /></button>
      </div>
    </div>
  );
}

export function FullscreenControls({ host, capture, playing, settings, view, trackId, narrating, localPlayback, renderCover, details, coverOnly }: {
  host: Host; capture: SpotifyCapture; playing: boolean; settings: Settings; view: Window; trackId?: string; narrating: boolean; localPlayback?: CreatorPlayback;
  renderCover?: (controls: ReactNode) => ReactElement; details?: ReactNode; coverOnly: boolean;
}) {
  const { liked, shuffle, repeat, canJumpDJ, activate, cycleRepeat } = usePlaybackControls(host, trackId, true);
  const likeLabel = liked ? "Remove from Liked Songs" : "Save to Liked Songs";
  const always = settings.fullscreen_always_show;
  const timeChars = { "--time-chars": clock(host.duration()).length } as CSSProperties;
  const seekPart = <FullscreenSeek host={host} playing={playing} view={view} trackId={trackId}
    localPlayback={localPlayback} narrating={narrating} />;
  const heart = trackId && <button type="button" className={`icon-button lyrics-fullscreen-like${liked ? " is-saved" : ""}`}
    title={likeLabel} aria-label={likeLabel} aria-pressed={liked}
    onClick={activate(host.toggleLiked)}><FullscreenHeartIcon /></button>;
  const transport = <>
    <button type="button" className={`icon-button lyrics-fullscreen-shuffle${shuffle ? " active" : ""}`}
      title="Shuffle" aria-label="Shuffle" aria-pressed={shuffle} onClick={activate(host.toggleShuffle)}><FullscreenShuffleIcon /></button>
    <button type="button" className="icon-button lyrics-fullscreen-skip" aria-label="Previous" onClick={host.previous}><SkipPreviousIcon /></button>
    <button type="button" className="icon-button lyrics-fullscreen-play" aria-label={playing ? "Pause" : "Play"} onClick={localPlayback?.toggle ?? host.toggle}>
      {playing ? <FullscreenPauseIcon /> : <FullscreenPlayIcon />}
    </button>
    <button type="button" className="icon-button lyrics-fullscreen-skip" aria-label="Next" onClick={host.next}><SkipNextIcon /></button>
    <button type="button" className={`icon-button lyrics-fullscreen-repeat${repeat !== "off" ? " active" : ""}`}
      title={`Repeat (${repeat})`} aria-label={`Repeat (${repeat})`} aria-pressed={repeat !== "off"}
      onClick={activate(cycleRepeat)}><FullscreenRepeatIcon one={repeat === "track"} /></button>
    {canJumpDJ && <button type="button" className="icon-button lyssna-dj" title="Change the DJ mix"
      aria-label="Change the DJ mix" onClick={activate(host.jumpDJ)}><Disc3 /></button>}
  </>;
  const seekOutside = renderCover && (coverOnly || always === "time" || always === "both");
  const transportOutside = renderCover && (coverOnly || always === "controls" || always === "both");
  const controls = <div className="lyrics-fullscreen-controls" style={timeChars}>
    {!seekOutside && seekPart}
    <div className="lyrics-fullscreen-buttons">{heart}{!transportOutside && transport}</div>
    <FullscreenVolume host={host} capture={capture} view={view} settings={settings} overCover={!!renderCover} />
  </div>;
  return renderCover ? <>
    {renderCover(controls)}
    {seekOutside && <div className="lyrics-fullscreen-controls lyrics-outside-controls outside-seek" style={timeChars}>{seekPart}</div>}
    {details}
    {transportOutside && <div className="lyrics-fullscreen-controls lyrics-outside-controls outside-transport">
      <div className="lyrics-fullscreen-buttons">{transport}</div>
    </div>}
  </> : controls;
}
