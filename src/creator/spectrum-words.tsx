import { cancelEvent, stopPropagation } from "../listen";
import { memo, type RefObject } from "react";
import type { LanguageMode } from "../lyssna/language-mode";
import type { SpectrumLine, SpectrumSegment as Segment } from "./spectrum-labels";
import { formatTime, type Cursor } from "./ttml-creator-model";

interface WordProps {
  segments: Segment[];
  selectedKeys: ReadonlySet<string>;
  zoom: number;
  reading?: LanguageMode;
  actions: RefObject<{
    onCursor: (at: Cursor) => void;
    onPickWord: (event: React.MouseEvent, at: Cursor) => void;
    onMergeWords: (event: React.MouseEvent, at: Cursor) => void;
    onWordContextMenu: (event: React.MouseEvent, at: Cursor) => void;
    dragMoved: RefObject<boolean>;
    grab: (event: React.PointerEvent, segment: Segment, edge: "start" | "move" | "end") => void;
  }>;
}

// A zoom changes every label width but leaves its hover text intact.
const titles = new WeakMap<Segment["source"], Pick<Segment, "start" | "end" | "text"> & { title: string }>();
function labelTitle({ source, text, start, end }: Segment) {
  const cached = titles.get(source);
  if (cached && cached.start === start && cached.end === end && cached.text === text) return cached.title;
  const title = `${text} ${formatTime(start)} – ${formatTime(end)}\nHold Shift while dragging to move freely.`;
  titles.set(source, { text, start, end, title });
  return title;
}

// Scrolling moves the whole layer. Retain unchanged labels, including their
// event handlers, while reading the latest editor actions on each click.
function sameWords(a: WordProps, b: WordProps) {
  if (a.actions !== b.actions || a.zoom !== b.zoom ||
      a.reading !== b.reading || a.segments.length !== b.segments.length) return false;
  if (a.segments === b.segments && a.selectedKeys === b.selectedKeys) return true;
  for (let i = 0; i < a.segments.length; i++) {
    const x = a.segments[i], y = b.segments[i];
    // The key identifies the cursor and distinguishes whole-line labels.
    if (x.key !== y.key || x.text !== y.text || x.roman !== y.roman || x.rgb !== y.rgb ||
        x.start !== y.start || x.end !== y.end || x.lane !== y.lane || x.rows !== y.rows ||
        x.kind !== y.kind || x.chosen !== y.chosen || x.current !== y.current) return false;
    if (a.selectedKeys !== b.selectedKeys && a.selectedKeys.has(x.key) !== b.selectedKeys.has(y.key)) return false;
  }
  return true;
}

const SpectrumWords = memo(function SpectrumWords({
  segments, selectedKeys, zoom, reading, actions,
}: WordProps) {
  const ms = (time: number) => (time / 1000) * zoom;
  return segments.map(segment => (
    <div
      key={segment.key}
      className={`ttml-spectrum-word ${segment.kind}${segment.whole ? " whole" : ""}${segment.chosen ? " chosen" : ""}${selectedKeys.has(segment.key) ? " selected" : ""}${segment.current ? " current" : ""}`}
      style={
        {
          left: ms(segment.start),
          width: Math.max(1, ms(segment.end) - ms(segment.start)),
          "--lane": segment.lane,
          "--ttml-spectrum-voice": segment.rgb,
          top: `${100 * segment.lane / segment.rows}%`,
        } as React.CSSProperties
      }
      title={labelTitle(segment)}
      onPointerDown={(event) => {
        stopPropagation(event);
        if (segment.whole || (!event.shiftKey && !event.ctrlKey && !event.metaKey)) actions.current.onCursor(segment.at);
        actions.current.grab(event, segment, "move");
      }}
      onClick={(event) => {
        if (!segment.whole && !actions.current.dragMoved.current) actions.current.onPickWord(event, segment.at);
      }}
      onDoubleClick={(event) => {
        if (!segment.whole && !actions.current.dragMoved.current) actions.current.onMergeWords(event, segment.at);
      }}
      onContextMenu={(event) => {
        cancelEvent(event);
        actions.current.onWordContextMenu(event, segment.at);
      }}
    >
      <div className="ttml-spectrum-head">
        {reading === "off" && segment.roman && <small dir="auto">{segment.roman}</small>}
        <span dir="auto">{segment.text}</span>
        {reading === "inline" && segment.roman && <small dir="auto">{segment.roman}</small>}
      </div>
      <i
        className="ttml-spectrum-edge start"
        aria-label={`Move the start of ${segment.text}`}
        onPointerDown={(event) => actions.current.grab(event, segment, "start")}
      />
      <i
        className="ttml-spectrum-edge end"
        aria-label={`Move the end of ${segment.text}`}
        onPointerDown={(event) => actions.current.grab(event, segment, "end")}
      />
    </div>
  ));
}, sameWords);

// Background stripes sit below all word handles, including other voices.
export function spectrumAnnotations(
  visibleLines: SpectrumLine[],
  zoom: number,
  plotHeight: number,
  romanizationMode: LanguageMode,
  selectedKeys: WordProps["selectedKeys"],
  wordActions: WordProps["actions"],
) {
  const ms = (time: number) => (time / 1000) * zoom;
  return <>
    {visibleLines.map(({ line, lineIndex, span, chosen, rgb }) => (
      <div
        key={lineIndex}
        className={`ttml-spectrum-line${chosen ? " chosen" : ""}${line.background ? " background" : ""}`}
        style={{
          left: ms(span.start),
          width: Math.max(1, ms(span.end) - ms(span.start)),
          "--ttml-spectrum-voice": rgb,
        } as React.CSSProperties}
      />
    ))}
    {visibleLines.map(({ lineIndex, segments }) => (
      <SpectrumWords
        key={lineIndex}
        segments={segments}
        selectedKeys={selectedKeys}
        zoom={zoom}
        reading={segments.length && segments[0].rows * 40 <= plotHeight ? romanizationMode : undefined}
        actions={wordActions}
      />
    ))}
  </>;
}
