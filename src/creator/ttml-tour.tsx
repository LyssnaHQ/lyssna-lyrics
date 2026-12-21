import { useCreatorEnvironment } from "./environment";
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "../host-dom";
import { Check, X } from "lucide-react";
import { type KeyAction, type KeyMap, keyLabel } from "./ttml-keys";
import { IS_MAC, MODIFIER } from "./environment";

export const TOUR_KEY = "lyssna.ttml-tour-done";

interface Step {
  title: string;
  body: ReactNode;
  target?: string;
  abovePlaybar?: boolean;
  previewSpectrum?: boolean;
  // Steps with a try-it check move on by themselves once it passes.
  tryIt?: ReactNode;
  passes?: (event: Event) => boolean;
}

const K = ({ children }: { children: ReactNode }) => <kbd>{children}</kbd>;
const pressed = (event: Event, keys: string[]) =>
  event.type === "keydown" &&
  keys.includes((event as KeyboardEvent).key.toLowerCase());

function steps(keys: KeyMap): Step[] {
  const key = (action: KeyAction) => <K>{keyLabel(keys[action])}</K>;
  const bound = (...actions: KeyAction[]) =>
    actions.map((action) => keys[action]);
  return [
    {
      title: "Welcome to the TTML Creator",
      body: (
        <>
          A quick tour of timing and editing lyrics. Press Next, or try each key
          when asked and the tour moves on by itself.
        </>
      ),
    },
    {
      title: "Your lyrics",
      target: ".ttml-lines",
      body: (
        <>
          Each word gets a start and an end time. Click a word to select it or
          drag to move it. Double-click while paused to edit. During playback,
          double-click replays from the word by default. Change this in Settings.
        </>
      ),
    },
    {
      title: "Play and pause",
      target: ".ttml-transport",
      body: (
        <>
          <K>Space</K> plays or pauses. <K>Shift</K> + <K>←</K> <K>→</K> seeks 3
          seconds. The counter shows how many words have timings.
        </>
      ),
      tryIt: (
        <>
          Press <K>Space</K>
        </>
      ),
      passes: (event) => pressed(event, [" "]),
    },
    {
      title: "Time the words",
      target: ".ttml-unit.selected",
      body: (
        <>
          While the song plays, press {key("start")} as the word starts.{" "}
          {key("next")} ends it and starts the next one. {key("end")} ends a
          word before a pause.
        </>
      ),
      tryIt: (
        <>
          Press {key("start")}, {key("next")} or {key("end")}
        </>
      ),
      passes: (event) => pressed(event, bound("start", "next", "end")),
    },
    {
      title: "Move around",
      target: ".ttml-lines",
      body: (
        <>
          {key("previous")} {key("following")} or <K>←</K> <K>→</K> step between
          words, {key("lineUp")} {key("lineDown")} or <K>↑</K> <K>↓</K> between
          lines. {key("jumpBack")} {key("jumpForward")} jump and seek there, and{" "}
          {key("replay")} replays the line.
        </>
      ),
      tryIt: <>Move to another word</>,
      passes: (event) =>
        pressed(event, [
          "arrowleft",
          "arrowright",
          "arrowup",
          "arrowdown",
          ...bound("previous", "following", "lineUp", "lineDown"),
        ]),
    },
    {
      title: "Fix mistakes",
      target: ".ttml-unit.selected",
      body: (
        <>
          <K>Backspace</K> clears the word's timing.{" "}
          <K>{IS_MAC ? "Fn + Delete" : "Del"}</K> deletes the selected word.
          Select a row by its line number to delete the whole line.{" "}
          <K>{MODIFIER}</K> + <K>Z</K> undoes the change.
        </>
      ),
    },
    {
      title: "Edit a word",
      target: ".ttml-field-word",
      body: (
        <>
          {IS_MAC ? (
            <>
              <K>Cmd</K> + <K>E</K>
            </>
          ) : (
            <>
              <K>F2</K> or <K>Ctrl</K> + <K>E</K>
            </>
          )}{" "}
          jumps here. <K>Enter</K> keeps the change and <K>Esc</K> drops it.
          Type <K>|</K> to split syllables, like <code>beau|ti|ful</code>.
        </>
      ),
      tryIt: <>Open the word field</>,
      passes: (event) =>
        event.type === "focusin" &&
        (event.composedPath()[0] as Element).matches?.('[aria-label="Selected word"]'),
    },
    {
      title: "Word options",
      target: ".ttml-unit.selected",
      body: (
        <>
          Right-click a word to split it, replace it everywhere, join it to the
          word before, or move it to a new line.
        </>
      ),
      tryIt: <>Right-click a word</>,
      passes: (event) =>
        event.type === "contextmenu" &&
        !!(event.composedPath()[0] as Element).closest?.(".ttml-unit"),
    },
    {
      title: "Lines",
      target: ".ttml-line.current",
      body: (
        <>
          <K>Enter</K> adds a line below. Type into <em>Type word here</em> to
          add words. Background marks a backing vocal, Duet switches sides, and{" "}
          <K>{MODIFIER}</K> or <K>Shift</K> + click picks several lines or
          words.
        </>
      ),
    },
    {
      title: "Waveform and spectrogram",
      target: ".ttml-spectrum",
      previewSpectrum: true,
      abovePlaybar: true,
      body: (
        <>
          For the clearest waveform and spectrogram, choose <strong>Share Spotify audio</strong>{" "}
          and play the song through to record it. Click or drag to seek.
          Right-click a word in the spectrogram to hear it on its own.
        </>
      ),
    },
    {
      title: "Playback speed",
      target: '.lyssna-editor-speed',
      abovePlaybar: true,
      body: (
        <>
          Share Spotify audio or open a local audio file to enable slower playback. {key("slower")} and {key("faster")}{" "}
          change speed and {key("normalSpeed")} resets it.
        </>
      ),
    },
    {
      title: "Save and share",
      target: ".ttml-actions",
      body: (
        <>
          Drafts save by themselves. Use for this song puts your lyrics in
          Lyssna, the download button exports TTML and other formats, and the
          tag button edits song details.
        </>
      ),
    },
    {
      title: "Settings and controls",
      target: '.ttml-actions > button[title="Settings"]',
      body: (
        <>
          Open Settings to change timing behavior or restart this walkthrough.
          The Controls tab lists keyboard shortcuts and lets you change timing keys.
        </>
      ),
    },
  ];
}

const CARD = 340;
const MARGIN = 16;
const SPOT_PADDING = 6;
const GAP = 12;

interface TourLayout {
  index: number;
  frame: DOMRect;
  rect: DOMRect | null;
  cardBottom?: number;
}

// The part of a target that can be seen: lines scroll inside their list as
// the song plays, so a word can sit far outside it.
function visible(target: Element | null, width: number, height: number) {
  if (!target) return null;
  const box = target.getBoundingClientRect();
  const frame = target.closest(".ttml-lines")?.getBoundingClientRect();
  const left = Math.max(box.left, frame?.left ?? 0, 0);
  const top = Math.max(box.top, frame?.top ?? 0, 0);
  const right = Math.min(box.right, frame?.right ?? width, width);
  const bottom = Math.min(box.bottom, frame?.bottom ?? height, height);
  if (right - left < 4 || bottom - top < 4) return null;
  return new DOMRect(left, top, right - left, bottom - top);
}
// Tour buttons never take focus, so Space and Enter keep reaching the
// creator's shortcuts.
const keepFocus = (event: { preventDefault: () => void }) =>
  event.preventDefault();

export function TtmlTour({
  keys,
  barSlot,
  onSpectrumPreview,
  onClose,
}: {
  keys: KeyMap;
  barSlot?: HTMLElement | null;
  onSpectrumPreview: (open: boolean) => void;
  onClose: () => void;
}) {
  const { root, portal, view: window } = useCreatorEnvironment();
  const all = steps(keys);
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState(false);
  const [layout, setLayout] = useState<TourLayout | null>(null);
  const [height, setHeight] = useState(200);
  const card = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const step = all[index];
  const last = index === all.length - 1;

  useLayoutEffect(() => {
    // Keep the spotlight in viewport coordinates even across Spotify's sidebars.
    const layer = overlay.current!;
    layer.showPopover();
    return () => layer.hidePopover();
  }, []);

  useLayoutEffect(() => {
    if (!step.previewSpectrum || !barSlot) return;
    onSpectrumPreview(true);
    return () => onSpectrumPreview(false);
  }, [step.previewSpectrum, barSlot, onSpectrumPreview]);

  useLayoutEffect(() => {
    setDone(false);
    const { document } = window;
    const find = () => step.target
      ? root.querySelector(step.target) ?? barSlot?.querySelector(step.target) ?? document.querySelector(step.target)
      : null;
    if (!step.abovePlaybar) {
      const target = find();
      target?.scrollIntoView({
        block: target.closest(".ttml-lines") ? "center" : "nearest",
        behavior: "smooth",
      });
    }
    let shown = "";
    const update = () => {
      const { innerWidth: width, innerHeight: height } = window;
      const frame = visible(root, width, height) ?? new DOMRect(0, 0, width, height);
      const rect = visible(find(), width, height) ?? (step.previewSpectrum
        ? visible(barSlot?.querySelector(".ttml-bar-wave") ?? null, width, height)
        : null);
      let cardBottom: number | undefined;
      if (step.abovePlaybar) {
        const playbar = document.querySelector('[data-testid="now-playing-bar"], .Root__now-playing-bar');
        const controls = playbar?.querySelector('[data-testid="player-controls"], .player-controls');
        // The floating transport can extend above the playbar itself.
        cardBottom = Math.min(
          rect ? rect.top - SPOT_PADDING : height,
          visible(playbar, width, height)?.top ?? height,
          visible(controls ?? null, width, height)?.top ?? height,
        ) - GAP;
      }
      const key = `${frame.x}:${frame.y}:${frame.width}:${frame.height}:${cardBottom}:${rect?.left}:${rect?.top}:${rect?.width}:${rect?.height}`;
      if (key === shown) return;
      shown = key;
      setLayout({ index, frame, rect, cardBottom });
    };
    update();
    // Targets move as lines centre and the song plays.
    const timer = setInterval(update, 200);
    window.addEventListener("resize", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("resize", update);
    };
  }, [index, step.target, step.abovePlaybar, barSlot, root, window]);

  // One listener for the whole tour: the creator re-renders between
  // listeners of the same key press, and a listener swapped out mid-event
  // would never hear it.
  const passes = useRef(step.passes);
  passes.current = done ? undefined : step.passes;
  useEffect(() => {
    const check = (event: Event) => {
      if (passes.current?.(event)) setDone(true);
    };
    const kinds = ["keydown", "focusin", "contextmenu"];
    kinds.forEach((kind) => window.addEventListener(kind, check, true));
    return () =>
      kinds.forEach((kind) => window.removeEventListener(kind, check, true));
  }, []);

  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(
      () => (last ? onClose() : setIndex((at) => at + 1)),
      900,
    );
    return () => clearTimeout(timer);
  }, [done, last, onClose]);

  const currentLayout = layout?.index === index ? layout : null;
  const { frame, rect } = currentLayout ?? {
    frame: new DOMRect(0, 0, window.innerWidth, window.innerHeight),
    rect: null,
  };
  const width = Math.min(CARD, Math.max(0, frame.width - 2 * MARGIN));
  const limit = frame.bottom - MARGIN;
  const cardBottom = currentLayout?.cardBottom ?? limit;
  // A tall spectrogram can leave too little room for the instructions above it.
  const cramped = cardBottom - frame.top < 160;
  const bottom = cramped ? limit : Math.min(cardBottom, limit);
  const maxHeight = Math.max(0, bottom - frame.top - MARGIN);
  const left = rect
    ? Math.min(Math.max(frame.left + MARGIN, rect.left), frame.right - width - MARGIN)
    : frame.left + (frame.width - width) / 2;
  let top = frame.top + (frame.height - height) / 2;
  if (step.abovePlaybar) {
    top = cramped ? frame.top + MARGIN : bottom - height;
  } else if (rect) {
    const above = rect.top - SPOT_PADDING - GAP - height;
    const below = rect.bottom + SPOT_PADDING + GAP;
    top = below + height <= bottom ? below : above >= frame.top + MARGIN ? above : bottom - height;
  }
  const style = {
    left,
    width,
    maxHeight,
    top: Math.max(frame.top + MARGIN, top),
  };

  useLayoutEffect(() => {
    if (card.current) setHeight(card.current.offsetHeight);
  }, [index, width, maxHeight, done]);

  return createPortal(
    <div className="ttml-tour" ref={overlay} popover="manual">
      {rect ? (
        <div
          className="ttml-tour-spot"
          style={{
            left: rect.left - SPOT_PADDING,
            top: rect.top - SPOT_PADDING,
            width: rect.width + SPOT_PADDING * 2,
            height: rect.height + SPOT_PADDING * 2,
          }}
        />
      ) : (
        <div className="ttml-tour-shade" />
      )}
      <div
        ref={card}
        className="ttml-tour-card"
        role="dialog"
        aria-label="Walkthrough"
        style={style}
      >
        <header>
          <small>
            {index + 1} of {all.length}
          </small>
          <button
            className="ttml-tour-close"
            onMouseDown={keepFocus}
            onClick={onClose}
            aria-label="Close walkthrough"
          >
            <X size={15} />
          </button>
        </header>
        <h4>{step.title}</h4>
        <p>{step.body}</p>
        {step.tryIt && (
          <p className={`ttml-tour-try${done ? " done" : ""}`}>
            {done ? <Check size={14} /> : <span>Try it:</span>} {step.tryIt}
          </p>
        )}
        <footer>
          <div className="ttml-tour-dots" aria-hidden>
            {all.map((_, at) => (
              <i key={at} className={at === index ? "on" : ""} />
            ))}
          </div>
          {index > 0 && (
            <button onMouseDown={keepFocus} onClick={() => setIndex(index - 1)}>
              Back
            </button>
          )}
          <button
            className="primary"
            onMouseDown={keepFocus}
            onClick={() => (last ? onClose() : setIndex(index + 1))}
          >
            {last ? "Finish" : "Next"}
          </button>
        </footer>
      </div>
    </div>,
    portal,
  );
}
