import type { Lyrics } from "./types";
import {
  MOTION,
  SyllableSprings,
  letterGoals,
  vocalEnd,
  wordGoal,
  type SyllableGoal,
} from "./lyric-motion";
import { frameDue } from "./frame-cap";

/** Simple lyrics mode: no scale or glow, a wider soft edge
 *  starting further back, and a small steady rise across each word. */
export function simpleGoal(
  start: number,
  end: number,
  time: number,
): SyllableGoal {
  const at =
    time < start ? 0 : time >= end ? 1 : (time - start) / (end - start || 1);
  return {
    scale: 1,
    lift: 0.01 - 0.043 * at,
    glow: 0,
    gradient: time < start ? -50 : time >= end ? 100 : -50 + 120 * at,
  };
}

interface Piece {
  element: HTMLElement;
  springs: SyllableSprings;
  /** Share of the motion shown: text under the main lyric moves less. */
  calm: number;
  /** Last value written per style property, to skip redundant writes. */
  written: Map<string, string>;
}
interface Syllable extends Piece {
  joinedWord?: Piece & { start: number; end: number };
  start: number;
  end: number;
  letters: Piece[];
  letterOffset: number;
  letterCount: number;
  ripple?: { start: number; end: number };
}
const LAYERED_LINES = 4;
const STYLES = [
  "scale",
  "translate",
  "--gradient-position",
  "--gradient-ratio",
  "--glow",
];
const piece = (element: HTMLElement, letter = false): Piece => ({
  element,
  calm: element.closest(".lyric-romanization, .lyric-translation") ? 0.35 : 1,
  springs: letter
    ? new SyllableSprings(MOTION.letterScale(0), MOTION.letterLift(0))
    : new SyllableSprings(),
  written: new Map(),
});
function write(target: Piece, property: string, value: string) {
  if (target.written.get(property) === value) return;
  target.written.set(property, value);
  target.element.style.setProperty(property, value);
}
function clear(target: Piece) {
  for (const property of STYLES) target.element.style.removeProperty(property);
  target.written.clear();
}

function smoothRamp(value: number) {
  const progress = Math.max(0, Math.min(1, value));
  return progress * progress * (3 - 2 * progress);
}

function paintAppleHighlight(target: Piece, progress: number, glow: number) {
  write(target, "--gradient-ratio", progress <= 0 ? "-0.36" : progress >= 1 ? "1" : (1.36 * progress - 0.36).toFixed(4));
  const halo = glow && progress > 0 && progress < 1
    ? glow * target.calm * smoothRamp(progress * 3) * smoothRamp((1 - progress) * 3)
    : 0;
  write(target, "--glow", halo > 0 ? `0 0 .14em color-mix(in srgb, var(--lyric-glow-color, white) ${(halo * 100).toFixed(1)}%, transparent)` : "");
}

function animateAppleStyle(syllable: Syllable, time: number, reduceMotion: boolean) {
  const elapsed = time - syllable.start;
  const duration = Math.max(1, syllable.end - syllable.start);
  const { ripple, letters } = syllable;
  if (!ripple || !letters.length) {
    paintAppleHighlight(syllable, elapsed / duration, reduceMotion ? 0 : 0.18);
    return;
  }
  const letterMs = duration / letters.length;
  const wordEnvelope = smoothRamp((time - ripple.start) / 120) * smoothRamp((ripple.end - time) / 120);
  for (const [index, letter] of letters.entries()) {
    const progress = (elapsed - index * letterMs) / letterMs;
    paintAppleHighlight(letter, progress, reduceMotion ? 0 : 0.24);
    if (reduceMotion) continue;
    const distance = Math.abs(elapsed - (index + 0.5) * letterMs);
    const wave = 1 - smoothRamp(distance / Math.max(110, letterMs * 0.8));
    const lift = wave * wordEnvelope * letter.calm * 0.016;
    write(letter, "translate", lift > 0 ? `0 ${(-lift).toFixed(4)}em` : "");
  }
}

/** Drives syllable springs on rendered lyric lines. Lines being sung, and
 * lines whose springs are still settling, are stepped every frame and written
 * straight to the DOM. Other lines rest on static styles. */
export class LyricAnimator {
  private live = new Map<number, Syllable[]>();
  /** Finished lines whose words still hold their layers. */
  private layered = new Set<number>();
  private sidebar?: boolean;
  private inSidebar(index: number) {
    return this.sidebar ??= !!this.line(index)?.closest(".lyssna-npv");
  }
  private wiping = new Map<number, string>();
  private ends: number[];
  private time = 0;
  private last = performance.now();
  private frame = 0;
  constructor(
    private lyrics: Lyrics,
    private line: (index: number) => HTMLElement | null,
    private reduceMotion: boolean,
    private simple = false,
    private view: Window = window,
    private motionStrength = 1,
    private animateEstimatedWords = false,
    private appleStyle = false,
  ) {
    this.ends = lyrics.lines.map(vocalEnd);
  }
  /** Sets song time and steps. Keeps stepping on its own while springs
   * settle, such as after a pause or a seek. */
  update(time: number) {
    this.time = time;
    if (!this.frame) this.run();
  }
  /** Drops all motion so text snaps to its resting state, as after a jump
   * in song time. */
  reset() {
    if (this.frame) this.view.cancelAnimationFrame(this.frame);
    this.frame = 0;
    for (const [index, syllables] of this.live) this.release(index, syllables);
    for (const index of this.layered) this.unlayer(index);
    for (const index of [...this.wiping.keys()]) this.wipe(index, undefined);
  }
  /** A line without word timing fills top to bottom while it is sung. It
   *  turns active slightly early, so it rests unfilled until it starts. */
  private wipe(index: number, progress: number | undefined) {
    const element = this.line(index);
    if (progress === undefined) {
      element?.style.removeProperty("--line-wipe");
      this.wiping.delete(index);
      return;
    }
    const value = (1.2 * progress - 0.2).toFixed(4);
    if (this.wiping.get(index) === value) return;
    element?.style.setProperty("--line-wipe", value);
    this.wiping.set(index, value);
  }

  dispose() {
    this.reset();
  }
  private run = () => {
    this.frame = 0;
    const now = performance.now();
    // Under a frame rate cap, wait for the next allowed frame.
    if (!frameDue(this.last, now)) {
      this.frame = this.view.requestAnimationFrame(this.run);
      return;
    }
    const seconds = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.frame = this.step(seconds) ? this.view.requestAnimationFrame(this.run) : 0;
  };
  /** Rests a line's words. A finished line keeps their layers: dropping
   * them redraws the text a fraction of a pixel off, so its words visibly
   * snap. They go once the line is a few lines back. */
  private release(index: number, syllables: Syllable[], finished = false) {
    if (finished) this.layered.add(index);
    else this.unlayer(index);
    for (const syllable of syllables) {
      clear(syllable);
      if (syllable.joinedWord) clear(syllable.joinedWord);
      syllable.letters.forEach(clear);
    }
    this.live.delete(index);
  }
  private unlayer(index: number) {
    this.line(index)?.removeAttribute("data-settling");
    this.layered.delete(index);
  }
  private dropOldLayers() {
    if (!this.layered.size) return;
    let reached = -1;
    this.lyrics.lines.forEach((line, index) => {
      if (line.start_ms <= this.time) reached = index;
    });
    for (const index of this.layered)
      if (index < reached - LAYERED_LINES || index > reached)
        this.unlayer(index);
  }
  private build(index: number): Syllable[] | undefined {
    const element = this.line(index),
      words = this.lyrics.lines[index].words;
    const nodes = element?.querySelectorAll<HTMLElement>(".lyric-syllable");
    if (!nodes?.length) return undefined;
    // Syllables may carry their own timing (Space Gravity splits words
    // across floating pieces); otherwise they match the line's words.
    const timed = nodes[0].dataset.start !== undefined;
    if (!timed && nodes.length !== words.length) return undefined;
    let joinedWord: Syllable["joinedWord"];
    return Array.from(nodes, (node, part) => {
      const emphasis = node.classList.contains("emphasis");
      const start = timed ? Number(node.dataset.start) : words[part].start_ms,
        end = timed ? Number(node.dataset.end) : words[part].end_ms;
      const letters = emphasis
        ? Array.from(
            node.querySelectorAll<HTMLElement>(".lyric-letter"),
            (letter) => piece(letter, true),
          )
        : [];
      const base = piece(node);
      // Only the first syllable drives the box. Each syllable still paints
      // its own sweep, even when timings overlap or arrive out of order.
      const parent = node.parentElement;
      const first = parent !== joinedWord?.element;
      if (first) {
        joinedWord = parent?.hasAttribute("data-joined-script")
          ? { ...piece(parent), start, end } : undefined;
      } else if (joinedWord) {
        joinedWord.start = Math.min(joinedWord.start, start);
        joinedWord.end = Math.max(joinedWord.end, end);
      }
      const word = node.parentElement?.dataset;
      const ripple = this.appleStyle && word?.wordStart !== undefined
        ? { start: Number(word.wordStart), end: Number(word.wordEnd) }
        : undefined;
      if (this.simple)
        base.springs.lift.position = base.springs.lift.goal = simpleGoal(
          1,
          2,
          0,
        ).lift;
      return {
        ...base,
        joinedWord: first ? joinedWord : undefined,
        start,
        end: end - (emphasis && !this.appleStyle ? MOTION.emphasisTailMs : 0),
        letters,
        ripple,
        letterOffset: Number(node.dataset.letterOffset ?? 0),
        letterCount: Number(node.dataset.letterCount ?? letters.length),
      };
    });
  }
  private apply(
    target: Piece,
    goal: SyllableGoal,
    seconds: number,
    glow: [blur: number, opacity: number] | undefined,
  ) {
    if (glow) {
      write(target, "--gradient-position", `${goal.gradient}%`);
      write(target, "--gradient-ratio", `${goal.gradient / 100}`);
    }
    if (this.reduceMotion) return;
    const motion = target.springs.step(goal, seconds * this.motionStrength);
    const calm = target.calm * this.motionStrength;
    write(target, "scale", (1 + (motion.scale - 1) * calm).toFixed(4));
    write(target, "translate", `0 ${(motion.lift * calm).toFixed(4)}em`);
    if (!glow) return;
    const radius = 4 + glow[0] * motion.glow * calm,
      opacity = Math.min(100, Math.max(0, motion.glow * glow[1] * calm));
    write(
      target,
      "--glow",
      `0 0 ${radius.toFixed(2)}px color-mix(in srgb, var(--lyric-glow-color, white) ${opacity.toFixed(1)}%, transparent)`,
    );
  }
  private step(seconds: number): boolean {
    const time = this.time,
      // Springs trail their goals, so syllables aim slightly ahead of the
      // voice; line timing itself stays exact.
      ahead = time + MOTION.leadMs;
    let moving = false;
    this.lyrics.lines.forEach((line, index) => {
      if (line.words.length || this.animateEstimatedWords) return;
      const end = this.ends[index];
      if (this.simple || time < line.start_ms - 1000) {
        if (this.wiping.has(index)) this.wipe(index, undefined);
        return;
      }
      const progress = (time - line.start_ms) / (end - line.start_ms || 1);
      this.wipe(index, Math.min(1, Math.max(0, progress)));
    });
    if (this.simple) {
      this.lyrics.lines.forEach((line, index) => {
        if (!line.words.length && !this.animateEstimatedWords) return;
        const active = line.start_ms <= time && time < this.ends[index];
        let syllables = this.live.get(index);
        if (!active && !syllables) return;
        if (syllables && time < line.start_ms) {
          this.release(index, syllables);
          return;
        }
        if (!syllables) {
          syllables = this.build(index);
          if (!syllables) return;
          this.live.set(index, syllables);
        }
        let awake = false;
        for (const syllable of syllables) {
          const goal = simpleGoal(syllable.start, syllable.end, time);
          if (syllable.letters.length) {
            // Held words fill letter by letter but move as one block.
            const share =
              (syllable.end - syllable.start) / syllable.letterCount;
            syllable.letters.forEach((letter, part) => {
              const from =
                syllable.start + (syllable.letterOffset + part) * share;
              const fill = simpleGoal(from, from + share, time).gradient;
              write(letter, "--gradient-position", `${fill}%`);
              write(letter, "--gradient-ratio", `${fill / 100}`);
            });
          } else {
            write(syllable, "--gradient-position", `${goal.gradient}%`);
            write(syllable, "--gradient-ratio", `${goal.gradient / 100}`);
          }
          if (this.reduceMotion) continue;
          // Return to the static baseline before clearing the inline lift.
          if (!active && this.inSidebar(index)) {
            goal.lift = 0;
            syllable.springs.settle();
          }
          const lift = syllable.springs.step(goal, seconds).lift;
          write(syllable, "translate", `0 ${lift.toFixed(4)}em`);
          awake ||= !syllable.springs.lift.asleep;
        }
        moving ||= awake;
        if (!awake && !active) this.release(index, syllables);
      });
      return moving;
    }
    this.dropOldLayers();
    this.lyrics.lines.forEach((line, index) => {
      if (!line.words.length && !this.animateEstimatedWords) return;
      const active = line.start_ms <= time && time < this.ends[index];
      let syllables = this.live.get(index);
      if (!active && !syllables) return;
      // After a seek back, lines not reached yet snap to their resting
      // styles instead of settling.
      if (syllables && time < line.start_ms) {
        this.release(index, syllables);
        return;
      }
      if (!syllables) {
        syllables = this.build(index);
        if (!syllables) return;
        this.live.set(index, syllables);
        this.layered.delete(index);
        // Its text keeps its own layer until it rests, as a line ending
        // otherwise redraws mid-spring and its words jump.
        if (!this.appleStyle) this.line(index)?.setAttribute("data-settling", "");
      }
      if (this.appleStyle) {
        if (active) {
          for (const syllable of syllables) animateAppleStyle(syllable, time, this.reduceMotion);
        } else this.release(index, syllables);
        return;
      }
      let awake = false;
      for (const syllable of syllables) {
        const goal = wordGoal(syllable.start, syllable.end, ahead);
        const word = syllable.joinedWord;
        // Finished sidebar lines stay sharp, so damp the word's rebound too.
        if (!active && this.inSidebar(index)) {
          syllable.springs.settle();
          word?.springs.settle();
        }
        if (word && !this.reduceMotion) {
          this.apply(word, wordGoal(word.start, word.end, ahead), seconds, undefined);
          awake ||= !word.springs.asleep;
        }
        // Held words move as a block while their letters carry the fill and
        // glow.
        this.apply(
          syllable,
          goal,
          seconds,
          syllable.letters.length ? undefined : [2, 35],
        );
        if (ahead >= syllable.end)
          for (const letter of syllable.letters) letter.springs.settle();
        letterGoals(syllable.start, syllable.end, ahead, syllable.letterCount)
          .slice(
            syllable.letterOffset,
            syllable.letterOffset + syllable.letters.length,
          )
          .forEach((goal, letter) =>
            this.apply(syllable.letters[letter], goal, seconds, [12, 185]),
          );
        awake ||=
          !this.reduceMotion &&
          (!syllable.springs.asleep ||
            syllable.letters.some((letter) => !letter.springs.asleep));
      }
      moving ||= awake;
      if (!awake && !active) this.release(index, syllables, true);
    });
    return moving;
  }
}
