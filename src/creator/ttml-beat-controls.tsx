import { spectrumToolClass } from "./spectrum-tools";
import { Dropdown } from "../dropdown";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AudioLines, Timer, X } from "lucide-react";
import { useAnchoredPopover } from "../anchored-popover";
import { addTap, fitTaps, gridStep, MAX_BPM, MIN_BPM, type Beat, type BeatTap, type TapFit, type TempoCandidate } from "./beat-tempo";
import { minimumTempoMs } from "./beat-analysis";
import { useCreatorEnvironment } from "./environment";
import { formatTime } from "./ttml-creator-model";
import { maximumBeatOffset } from "./ttml-timing-view";

function NumberField({ label, value, min, max, step, onCommit }: {
  label: string; value?: number; min?: number; max?: number; step: number; onCommit: (value: number) => void;
}) {
  return <label>{label}<input key={value} type="number" step={step} min={min} max={max} defaultValue={value}
    onBlur={({ currentTarget: input }) => {
      const next = input.valueAsNumber;
      if (next !== value && Number.isFinite(next) && next >= (min ?? -Infinity) && next <= (max ?? Infinity)) onCommit(next);
      else input.value = value === undefined ? "" : String(value);
    }}
    onKeyDown={event => {
      if (event.key === "Escape") event.currentTarget.value = value === undefined ? "" : String(value);
      if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
    }} /></label>;
}

export function BeatControls({ uri, duration, beat, onBeat, onPreview, playing, here, hasAudio, sharing,
  snap, onSnap, divide, onDivide, ticking, onTick }: {
  uri: string; duration: number; beat?: Beat; onBeat: (beat: Beat | undefined) => void; onPreview: (beat: Beat | undefined) => void;
  playing: boolean; here: boolean; hasAudio: boolean; sharing: boolean;
  snap: boolean; onSnap?: (next: boolean) => void; divide: number; onDivide: (next: number) => void;
  ticking: boolean; onTick: (next: boolean) => void;
}) {
  const { view, read, seekRevision, findTempos } = useCreatorEnvironment();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [taps, setTaps] = useState<BeatTap[]>([]);
  const tapRevision = useRef(0);
  const [candidates, setCandidates] = useState<TempoCandidate[]>([]);
  const [picked, setPicked] = useState<Beat>();
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef<AbortController>(undefined);
  const fit = fitTaps(taps);
  useAnchoredPopover(view, open, trigger, panel);

  useEffect(() => () => { request.current?.abort(); onPreview(undefined); }, [findTempos, onPreview]);
  function preview(value?: Beat) {
    setPicked(value);
    onPreview(value);
  }
  function close() {
    request.current?.abort();
    request.current = undefined;
    setSearching(false);
    setOpen(false);
    preview();
  }
  function apply(value?: Beat) {
    onBeat(value);
    preview();
  }
  function tap(wall: number) {
    const revision = seekRevision();
    const continued = tapRevision.current === revision;
    tapRevision.current = revision;
    setTaps(previous => addTap(continued ? previous : [], { at: read(wall), wall, playing: here && playing }));
  }
  async function search(hint?: TapFit) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setSearching(true);
    setMessage("");
    setCandidates([]);
    preview();
    try {
      const { candidates: found, audioMs, unreadableTiles } = await findTempos(uri, duration, hint, controller.signal);
      if (controller.signal.aborted) return;
      setCandidates(found);
      if (hint && found.length) preview(found[0]);
      if (!found.length) {
        if (unreadableTiles && !audioMs) setMessage("Couldn't decode the saved audio.");
        else if (audioMs < minimumTempoMs) setMessage("Find BPM needs at least 5 seconds of saved or imported audio.");
        else setMessage(hint ? "The audio doesn't confirm that tempo. You can still use your taps." : "Couldn't find a steady beat in the available audio.");
      }
    } catch {
      if (!controller.signal.aborted) setMessage("Couldn't analyze the audio.");
    } finally {
      if (request.current === controller) setSearching(false);
    }
  }
  const shown = picked ?? beat;
  const shownBpm = beat && `${Math.round(beat.bpm)} BPM`;
  const tapped = fit && { bpm: fit.bpm, offsetMs: fit.anchorMs ?? beat?.offsetMs ?? (here ? read() : 0) };
  const controls: ReactNode = open && <div ref={panel} className="ttml-spectrum-menu ttml-beat-menu" popover="auto"
    role="dialog" aria-label="Tempo and beat grid" onToggle={event => { if ((event.nativeEvent as ToggleEvent).newState === "closed") close(); }}>
    <div className="ttml-beat-header"><strong>Tempo and beat grid</strong>
      <button type="button" aria-label="Close tempo controls" onClick={close}><X size={15} /></button>
    </div>
    <div className="ttml-beat-fields">
      <NumberField label="BPM" value={shown?.bpm} min={MIN_BPM} max={MAX_BPM} step={0.01}
        onCommit={bpm => apply({ bpm, offsetMs: shown?.offsetMs ?? (here ? read() : 0) })} />
      <NumberField label="Beat at (ms)" value={shown && Math.round(shown.offsetMs)} step={1} min={-maximumBeatOffset} max={maximumBeatOffset}
        onCommit={offsetMs => { if (shown) apply({ ...shown, offsetMs }); }} />
      <label>Grid step<Dropdown aria-label="Grid step" value={divide} onChange={choice => onDivide(Number(choice))}>
        <option value={1}>Beat</option><option value={2}>Half beat</option><option value={3}>Triplet</option><option value={4}>Quarter beat</option>
      </Dropdown></label>
    </div>
    <div className="ttml-beat-actions">
      <button type="button" disabled={!shown || !here} onClick={() => { if (shown) apply({ ...shown, offsetMs: read() }); }}>Beat here</button>
      <button type="button" disabled={!shown || shown.bpm / 2 < MIN_BPM} onClick={() => { if (shown) apply({ ...shown, bpm: shown.bpm / 2 }); }}>Half BPM</button>
      <button type="button" disabled={!shown || shown.bpm * 2 > MAX_BPM} onClick={() => { if (shown) apply({ ...shown, bpm: shown.bpm * 2 }); }}>Double BPM</button>
      {[-1, -0.5, 0.5, 1].map(beats => <button type="button" key={beats} disabled={!shown} title={`Move grid ${Math.abs(beats)} beat ${beats < 0 ? "earlier" : "later"}`}
        onClick={() => { if (shown) apply({ ...shown, offsetMs: shown.offsetMs + beats * gridStep(shown, 1) }); }}>{beats > 0 ? "+" : ""}{beats} beat</button>)}
      {[-10, 10].map(ms => <button type="button" key={ms} disabled={!shown}
        onClick={() => { if (shown) apply({ ...shown, offsetMs: shown.offsetMs + ms }); }}>{ms > 0 ? "+" : ""}{ms} ms</button>)}
    </div>
    <div className="ttml-beat-actions">
      <button type="button" className={snap ? "on" : ""} aria-pressed={snap} disabled={!onSnap}
        title={onSnap ? "Snap to the beat grid while dragging. Hold Shift to move freely." : "Controlled by Timing assistance in TTML Creator Settings"}
        onClick={() => onSnap?.(!snap)}>Snap to grid</button>
      <button type="button" className={ticking ? "on" : ""} aria-pressed={ticking} disabled={sharing}
        title={sharing ? "Metronome is unavailable while Spotify audio is shared" : "Play a click on every beat"}
        onClick={() => onTick(!ticking)}>Metronome</button>
      <button type="button" disabled={!beat} onClick={() => apply()}>Clear grid</button>
    </div>
    <div className="ttml-beat-actions">
      <button type="button" onClick={event => tap(event.timeStamp)}>Tap tempo</button>
      <button type="button" disabled={!tapped} onClick={() => { if (tapped) apply(tapped); }}>Use taps{fit ? ` (${Math.round(fit.bpm)} BPM)` : ""}</button>
      <button type="button" disabled={!taps.length} onClick={() => setTaps([])}>Reset taps</button>
      <button type="button" disabled={!hasAudio || !fit || searching} onClick={() => void search(fit ?? undefined)}>Refine taps</button>
    </div>
    <div className="ttml-beat-actions">
      <button type="button" disabled={!hasAudio || searching} title={hasAudio ? "Find tempos that fit the audio" : "Load or record audio first"}
        onClick={() => void search()}><AudioLines size={14} /> {searching ? "Finding BPM..." : "Find BPM"}</button>
      <button type="button" disabled={!picked} onClick={() => apply(picked)}>Apply preview</button>
    </div>
    {message && <small role="status">{message}</small>}
    {candidates.length > 0 && <div className="ttml-beat-candidates" aria-label="BPM candidates">
      {candidates.map(candidate => <button type="button" key={candidate.bpm} className={picked === candidate ? "on" : ""}
        aria-pressed={picked === candidate} onClick={() => preview(candidate)}>
        {Math.round(candidate.bpm)} BPM <small>{candidate.offsetMs < 0 ? "-" : ""}{formatTime(Math.abs(candidate.offsetMs))} · {Math.round(candidate.fitness * 100)}%</small>
      </button>)}
    </div>}
  </div>;

  return <div className="ttml-spectrum-settings">
    <button ref={trigger} type="button" className={spectrumToolClass(open)}
      aria-expanded={open} aria-label="Tempo and beat grid" title={shownBpm ?? "Tempo and beat grid"}
      onClick={() => { if (open) close(); else setOpen(true); }}><Timer size={15} aria-hidden="true" /> <span>{shownBpm ?? "Tempo"}</span></button>
    {controls}
  </div>;
}
