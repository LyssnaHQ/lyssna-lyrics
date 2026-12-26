import paths from "./fullscreen.paths.json";

/**
 * Full screen transport, like and volume glyphs from the pixels-spicy-lyrics
 * fork's `src/components/Styling/Icons.ts` (100.10.54, AGPL-3.0): filled
 * rounded shapes, with double-triangle skips, sized by their buttons.
 */
const filled = (viewBox: string, children: React.ReactNode, flip = false) => (
  <svg
    viewBox={viewBox}
    fill="currentColor"
    aria-hidden="true"
    style={flip ? { rotate: "180deg" } : undefined}
  >
    {children}
  </svg>
);

export const SkipNextIcon = () => filled("0 0 35 20", <path d={paths.skip} />);
export const SkipPreviousIcon = () =>
  filled("0 0 35 20", <path d={paths.skip} />, true);

export const FullscreenPlayIcon = () => filled("0 0 18 20", <path d={paths.play} />);
export const FullscreenPauseIcon = () => filled("0 0 15 20", <path d={paths.pause} />);
export const FullscreenShuffleIcon = () => filled("0 0 25 20", <path d={paths.shuffle} />);
export const FullscreenRepeatIcon = ({ one = false }: { one?: boolean }) =>
  filled("0 0 20 17", <path d={one ? paths.repeatOne : paths.repeat} />);

/** An outlined heart whose fill fades in once the song is liked. */
export const FullscreenHeartIcon = () => (
  <svg viewBox="0 0 1000 1000" fill="none" aria-hidden="true">
    <path className="heart-fill" d={paths.heart} fill="currentColor" stroke="none" />
    <path
      d={paths.heart}
      stroke="currentColor"
      strokeWidth="22"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** One speaker for every level; the waves and the cross show by level. */
export const FullscreenVolumeIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d={paths.speaker} />
    <path className="volume-wave-low" d={paths.low} />
    <path className="volume-wave-high" d={paths.high} />
    <path className="volume-mute" d={paths.mute} />
  </svg>
);
