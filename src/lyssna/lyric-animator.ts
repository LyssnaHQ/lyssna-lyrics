import { clamp01, smoothRamp } from "../unit-interval";
import { motionPreference } from "../motion-preference";
import { fixed } from "./motion-format";
import { AnimationSchedule } from "./animation-schedule";
import type { Lyrics } from "./types";
import {
  MOTION,
  SyllableLift,
  SyllableSprings,
  sampleLetterGoals,
  vocalEnd,
  wordGoal,
  type SpringTuning,
  type SyllableGoal,
} from "./lyric-motion";
import { frameDue } from "./frame-cap";

/** The first spring sweep and its singer tint must start on the same frame. */
export function lyricEntryLead(playing: boolean, appleStyle: boolean, reduceMotion: boolean, simple: boolean) {
  return playing && !appleStyle && !reduceMotion && !simple ? MOTION.leadMs : 0;
}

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

type AnimatedProperty = "scale" | "translate" | "filter" | "--gradient-ratio" | "--glow";

interface Piece {
  element: HTMLElement;
  /** Paint the gradient on its glyph without passing it down through the word. */
  paint?: HTMLElement;
  voice?: boolean;
  ratio?: number;
  lastFill?: number;
  finished?: boolean;
  lastScale?: number;
  lastLift?: number;
  lastGlow?: number;
  springs?: SyllableSprings;
  /** Last value or short comparison key per style property. */
  written?: Partial<Record<AnimatedProperty, string>>;
}
interface Syllable extends Piece {
  simpleLift?: SyllableLift;
  wave?: boolean;
  rest?: "before" | "after";
  joinedWord?: Piece & { start: number; end: number };
  start: number;
  end: number;
  letters: readonly Piece[];
  letterTuning?: SpringTuning;
  startedLetters?: number;
  letterOffset: number;
  letterCount: number;
  ripple?: { start: number; end: number };
}
function inMotion(piece: Piece) {
  return piece.springs && !piece.springs.asleep;
}

const wordGlow = { blur: 2, opacity: 35 };
const letterGlow = { blur: 12, opacity: 185 };
function piece(element: HTMLElement, springs?: SyllableSprings, direct = false, voice = false): Piece {
  const child = direct ? element.firstElementChild : null;
  return {
    element,
    voice,
    paint: child?.classList.contains("lyric-paint") ? child as HTMLElement : undefined,
    springs,
    written: undefined,
  };
}

const noLetters: readonly Piece[] = [];

function letterPieces(node: HTMLElement, direct: boolean, voice: boolean) {
  const glyphs = node.querySelectorAll<HTMLElement>(".lyric-letter");
  const letters = new Array<Piece>(glyphs.length);
  for (let i = 0; i < letters.length; i++) {
    letters[i] = piece(glyphs[i], undefined, direct, voice);
  }
  return letters;
}

function rememberStyle(target: Piece, property: AnimatedProperty, key: string) {
  const written: NonNullable<Piece["written"]> = target.written ??= {};
  if (written[property] === key) return false;
  written[property] = key;
  return true;
}

function write(target: Piece, property: AnimatedProperty, value: string) {
  if (rememberStyle(target, property, value)) target.element.style.setProperty(property, value);
}

function clear(target: Piece) {
  if (target.written) {
    for (const property of Object.keys(target.written)) target.element.style.removeProperty(property);
    target.written = undefined;
  }
  target.paint?.style.removeProperty("--sweep-start-stop");
}

function sweep(target: Piece, ratio: number) {
  if (target.ratio === ratio) return;
  target.ratio = ratio;
  if (!target.paint) {
    write(target, "--gradient-ratio", fixed(ratio, 4));
    return;
  }
  target.paint.style.setProperty("--sweep-start-stop", sweepStops.get(ratio) ?? sweepStop(ratio));
}

function sweepStop(ratio: number) {
  // Expand the horizontal sweep in lyrics.css once. The paint box includes
  // 0.35em of bleed per side, with extra travel at each end for italics.
  const overrun = (Math.max(0, ratio - 0.95) - Math.max(0, -0.15 - ratio)) * 20;
  const percent = 100 * ratio + 20 * overrun;
  const em = 0.35 * (1 - 2 * ratio + 0.6 * overrun);
  return `calc(${fixed(percent, 3)}% + ${fixed(em, 5)}em)`;
}

// The three motion modes use different starting positions and one shared end.
const sweepStops = new Map([1, -0.2, -0.5, -0.36].map(ratio => [ratio, sweepStop(ratio)]));

const voicePeak = 0.52;
const fullVoice = fixed(voicePeak, 4);

function shadow(target: Piece, radius: string, opacity: number) {
  if (!target.paint) {
    const percent = opacity < 0.05 ? "" : fixed(opacity, 1);
    if (rememberStyle(target, "--glow", percent && radius + "/" + percent)) {
      const glow = percent ? `0 0 ${radius} color-mix(in srgb, var(--lyric-glow-color, white) ${percent}%, transparent)` : "";
      target.element.style.setProperty("--glow", glow);
    }
    return;
  }

  const alpha = opacity >= 0.05 ? fixed(opacity, 1) : "";
  let amount = "";
  if (target.voice) {
    // Match lyrics.css. Keep singer color and row fade live after the
    // glyph has stopped receiving frame updates.
    const strength = clamp01(((target.ratio ?? -0.2) + 0.15) / 0.55) * voicePeak;
    if (strength > 0) amount = strength === voicePeak ? fullVoice : fixed(strength, 4);
  }

  // Compare the short dynamic parts before building the long CSS value.
  const key = alpha ? radius + "/" + alpha + "/" + amount : amount;
  if (!rememberStyle(target, "filter", key)) return;
  let value = "";
  if (alpha) {
    const level = target.voice ? `calc(var(--lyssna-playback-glow, 1) * ${alpha}%)` : `${alpha}%`;
    value = `drop-shadow(0 0 ${radius} rgb(var(--lyric-glow-rgb, 255 255 255) / ${level}))`;
  }
  if (amount)
    value += ` drop-shadow(0 0 11px rgb(var(--voice-rgb) / calc(var(--voice-presence, 0) * var(--lyssna-playback-glow, 1) * ${amount})))`;
  else if (target.voice && !value) value = "none";
  target.element.style.setProperty("filter", value);
}

function updateWave(syllable: Syllable, active: boolean) {
  if (syllable.wave === undefined || syllable.wave === active) return;
  syllable.wave = active;
  syllable.element.toggleAttribute("data-lyric-wave", active);
}

function paintAppleHighlight(target: Piece, progress: number, glow: number) {
  const ratio = progress <= 0 ? -0.36 : progress >= 1 ? 1 : 1.36 * progress - 0.36;
  const glowing = glow && progress > 0 && progress < 1;
  // A letter can still be lifting while its fill and halo stay at rest.
  if (!glowing && target.ratio === ratio) return;
  sweep(target, ratio);
  const halo = glowing ? glow * smoothRamp(progress * 3) * smoothRamp((1 - progress) * 3) : 0;
  shadow(target, ".14em", halo * 100);
}

function animateAppleStyle(syllable: Syllable, time: number, reduceMotion: boolean) {
  const elapsed = time - syllable.start;
  const duration = Math.max(1, syllable.end - syllable.start);
  const { ripple, letters } = syllable;
  // Letter lift may begin before its fill and end after it. Only skip
  // a repeated endpoint when the whole word's envelope is also quiet.
  const rest = elapsed < 0 && (!ripple || time <= ripple.start) ? "before"
    : elapsed > duration + 1 && (!ripple || time >= ripple.end) ? "after" : undefined;
  if (rest && rest === syllable.rest) return;
  syllable.rest = rest;
  if (!ripple || !letters.length) {
    paintAppleHighlight(syllable, elapsed / duration, reduceMotion ? 0 : 0.18);
    return;
  }
  const letterMs = duration / letters.length;
  const wordEnvelope = smoothRamp((time - ripple.start) / 120) * smoothRamp((ripple.end - time) / 120);
  const width = Math.max(110, letterMs * 0.8);
  for (let index = 0; index < letters.length; index++) {
    const letter = letters[index];
    const progress = (elapsed - index * letterMs) / letterMs;
    paintAppleHighlight(letter, progress, reduceMotion ? 0 : 0.24);
    if (reduceMotion) continue;
    const distance = Math.abs(elapsed - (index + 0.5) * letterMs);
    const wave = 1 - smoothRamp(distance / width);
    const lift = wave * wordEnvelope * 0.016;
    write(letter, "translate", lift > 0 ? `0 ${fixed(-lift, 4)}em` : "");
  }
}

const playbackClocks = new WeakMap<Element, LyricAnimator>();
const wordRevealMs = 250;

/** Drives syllable springs on rendered lyric lines. Lines being sung, and
 * lines whose springs are still settling, are stepped every frame and written
 * straight to the DOM. Other lines rest on static styles. */
export class LyricAnimator {
  static forRoot(root: Element) {
    return playbackClocks.get(root);
  }

  #launched = new WeakSet<HTMLElement>();
  #missing = new Map<HTMLElement, { start: number; end: number }>();

  launchWord(word: HTMLElement, start: number, end: number, flightMs: number) {
    if (this.#launched.has(word)) return false;
    const upcoming = start > this.#time;
    // Leave enough time for the word to fly away before it is needed.
    if (upcoming && start - this.#time < flightMs + wordRevealMs) return false;
    this.#launched.add(word);
    this.#missing.set(word, { start, end });
    word.setAttribute("data-lyric-launched", "");
    return true;
  }

  syncWordVisibility(time: number) {
    if (this.#missing.size) this.revealWords(time);
    this.#time = time;
  }

  // A click can replay the active line without a detectable clock jump.
  // Leave later words hidden until their own lead-in, even after a rewind.
  revealWords(time: number, clickedLine?: HTMLElement) {
    const rewind = time < this.#time - 80;
    const due: { word: HTMLElement; start: number }[] = [];
    for (const [word, { start, end }] of this.#missing) {
      if (!word.isConnected) {
        word.removeAttribute("data-lyric-launched");
        this.#missing.delete(word);
        continue;
      }
      if (start - time > wordRevealMs) continue;
      if (clickedLine ? !clickedLine.contains(word) : start <= this.#time && !(rewind && time <= end)) continue;
      due.push({ word, start });
      this.#missing.delete(word);
    }
    if (!due.length) return;
    const animate = !this.#reduceMotion && !motionPreference(this.#view).matches;
    // Launch order is random. Use lyric order for shared timestamps and
    // compress the stagger when a seek crosses many cues in one frame.
    due.sort((a, b) => a.start - b.start ||
      (a.word.compareDocumentPosition(b.word) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const step = Math.min(55, 180 / Math.max(1, due.length - 1));
    due.forEach(({ word, start }, index) => {
      word.removeAttribute("data-lyric-launched");
      if (!animate) return;
      const delay = index * step;
      const duration = Math.max(130, Math.min(wordRevealMs, start - time - delay));
      const rtl = word.matches(":dir(rtl)");
      // Keep the wrapper invisible during the delay without delaying syllables.
      word.animate([
        { opacity: 0, clipPath: rtl ? "inset(-50% 0 -50% 100%)" : "inset(-50% 100% -50% 0)" },
        { opacity: 1, clipPath: "inset(-50% -25%)" },
      ], { delay, duration, fill: "backwards", easing: "ease-out" });
    });
  }

  attachClock(root: Element | null) {
    if (root) playbackClocks.set(root, this);
    return () => {
      if (root) playbackClocks.delete(root);
      this.dispose();
    };
  }

  // apply() copies the values into the springs synchronously.
  #goal: SyllableGoal = { scale: 1, lift: 0, glow: 0, gradient: 0 };
  #waveGoals: SyllableGoal[] = [];
  #live = new Map<number, Syllable[]>();
  #wiping = new Map<number, string>();
  #ends: number[];
  #words: AnimationSchedule;
  #wipes: AnimationSchedule;
  #time = 0;
  #playing = false;
  #last = performance.now();
  #frame = 0;
  readonly #lyrics: Lyrics;
  readonly #line: (index: number) => HTMLElement | null;
  readonly #reduceMotion: boolean;
  readonly #simple: boolean;
  readonly #view: Window;
  readonly #motionStrength: number;
  readonly #animateEstimatedWords: boolean;
  readonly #appleStyle: boolean;

  constructor(
    lyrics: Lyrics,
    line: (index: number) => HTMLElement | null,
    reduceMotion: boolean,
    simple = false,
    view: Window = window,
    motionStrength = 1,
    animateEstimatedWords = false,
    appleStyle = false,
  ) {
    this.#lyrics = lyrics;
    this.#line = line;
    this.#reduceMotion = reduceMotion;
    this.#simple = simple;
    this.#view = view;
    this.#motionStrength = motionStrength;
    this.#animateEstimatedWords = animateEstimatedWords;
    this.#appleStyle = appleStyle;
    this.#ends = lyrics.lines.map(vocalEnd);
    const words: number[] = [];
    const wipes: number[] = [];
    lyrics.lines.forEach((line, index) => {
      if (line.words.length || animateEstimatedWords) words.push(index);
      else if (!simple) wipes.push(index);
    });
    this.#words = new AnimationSchedule(lyrics.lines, words, this.#ends);
    this.#wipes = new AnimationSchedule(lyrics.lines, wipes, this.#ends);
  }
  /** Sets song time and steps. Keeps stepping on its own while springs
   * settle, such as after a pause or a seek. */
  update(time: number, playing = false) {
    this.syncWordVisibility(time);
    this.#playing = playing;
    if (!this.#frame) this.#run();
  }
  /** Drops all motion so text snaps to its resting state, as after a jump
   * in song time. */
  reset() {
    if (this.#frame) this.#view.cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#words.reset();
    this.#wipes.reset();
    for (const [index, syllables] of this.#live) this.#release(index, syllables);
    for (const index of this.#wiping.keys()) this.#line(index)?.style.removeProperty("--line-wipe");
    this.#wiping.clear();
  }

  dispose() {
    for (const word of this.#missing.keys()) word.removeAttribute("data-lyric-launched");
    this.#missing.clear();
    this.reset();
  }
  // A new scroll spring should write scrollTop before word styles dirty layout.
  // Both loops then reschedule in that order until one stops.
  scheduleAfterScroll() {
    if (!this.#frame) return;
    this.#view.cancelAnimationFrame(this.#frame);
    this.#frame = this.#view.requestAnimationFrame(this.#run);
  }
  #run = () => {
    this.#frame = 0;
    const now = performance.now();
    // Under a frame rate cap, wait for the next allowed frame.
    if (!frameDue(this.#last, now)) {
      this.#frame = this.#view.requestAnimationFrame(this.#run);
      return;
    }
    const seconds = Math.min(0.1, Math.max(0, (now - this.#last) / 1000));
    this.#last = now;
    this.#frame = this.#step(seconds) ? this.#view.requestAnimationFrame(this.#run) : 0;
  };
  #release(index: number, syllables: Syllable[]) {
    this.#line(index)?.removeAttribute("data-lyric-animating");
    for (const syllable of syllables) {
      if (syllable.wave) syllable.element.removeAttribute("data-lyric-wave");
      clear(syllable);
      if (syllable.joinedWord) clear(syllable.joinedWord);
      syllable.letters.forEach(clear);
    }
    this.#live.delete(index);
  }
  #build(index: number): Syllable[] | undefined {
    const element = this.#line(index),
      words = this.#lyrics.lines[index].words;
    if (!element) return undefined;
    const nodes = element.querySelectorAll<HTMLElement>(".lyric-syllable");
    if (!nodes.length) return undefined;
    // Syllables may carry their own timing (Space Gravity splits words
    // across floating pieces); otherwise they match the line's words.
    const timed = nodes[0].dataset.start !== undefined;
    if (!timed && nodes.length !== words.length) return undefined;
    const gravity = element.classList.contains("gravity-line");
    const layers = !this.#reduceMotion && !this.#animateEstimatedWords &&
      !/Mac/i.test(this.#view.navigator.platform) && !gravity &&
      !element.closest(".wrapped-captions");
    if (layers && !this.#appleStyle)
      element.setAttribute("data-lyric-animating", "");
    const colored = !!element.style.getPropertyValue("--voice-rgb");
    const direct = !gravity && !element.closest("[data-rainbow-lyrics]") &&
      !(colored && this.#reduceMotion);
    // Simple mode moves the whole syllable. Apple and reduced motion
    // paint directly from the clock. Only normal motion springs each letter.
    const move = !this.#reduceMotion && (this.#simple || !this.#appleStyle);
    const fullMotion = move && !this.#simple;
    const initialLift = move && this.#simple ? simpleGoal(1, 2, 0).lift : undefined;
    // An opened line keeps its spring settings if another window changes the preset.
    let letterTuning: SpringTuning | undefined;
    let joinedWord: Syllable["joinedWord"];
    const syllables = new Array<Syllable>(nodes.length);
    for (let part = 0; part < syllables.length; part++) {
      const node = nodes[part];
      const data = node.dataset;
      const emphasis = node.classList.contains("emphasis");
      const voice = direct && colored && !this.#simple && !!node.closest(".lyric-main");
      const start = timed ? Number(data.start) : words[part].start_ms,
        end = timed ? Number(data.end) : words[part].end_ms;
      const letters = emphasis ? letterPieces(node, direct, voice) : noLetters;
      const base = piece(node, fullMotion ? new SyllableSprings() : undefined, direct, voice);
      // Only the first syllable drives the box. Each syllable still paints
      // its own sweep, even when timings overlap or arrive out of order.
      const parent = node.parentElement;
      const first = parent !== joinedWord?.element;
      if (first) {
        joinedWord = fullMotion && parent?.hasAttribute("data-joined-script")
          ? { ...piece(parent, new SyllableSprings()), start, end } : undefined;
      } else if (joinedWord) {
        joinedWord.start = Math.min(joinedWord.start, start);
        joinedWord.end = Math.max(joinedWord.end, end);
      }
      const word = this.#appleStyle ? parent?.dataset : undefined;
      const ripple = word?.wordStart !== undefined
        ? { start: Number(word.wordStart), end: Number(word.wordEnd) }
        : undefined;
      syllables[part] = {
        ...base,
        simpleLift: initialLift === undefined ? undefined : new SyllableLift(initialLift),
        wave: layers && !this.#simple && letters.length ? false : undefined,
        joinedWord: first ? joinedWord : undefined,
        start,
        end: end - (emphasis && !this.#appleStyle ? MOTION.emphasisTailMs : 0),
        letters,
        ripple,
        letterTuning: fullMotion && letters.length
          ? letterTuning ??= { springs: MOTION.springs, settleWords: MOTION.settleWords }
          : undefined,
        letterOffset: Number(data.letterOffset ?? 0),
        letterCount: Number(data.letterCount ?? letters.length),
      };
    }
    return syllables;
  }
  #apply(
    target: Piece,
    goal: SyllableGoal,
    seconds: number,
    finished: boolean,
    glow: typeof wordGlow | undefined,
  ) {
    if (finished && target.finished) return;
    const ratio = goal.gradient / 100;
    const previous = target.ratio;
    if (glow && ratio !== previous) {
      // Each gradient change allocates new paint data in Chromium. On fast
      // displays combine small forward steps, never a letter wave, a seek
      // backwards, a fast syllable or the final fill. Springs still tick.
      const defer = glow === wordGlow && target.paint && !this.#reduceMotion &&
        previous !== undefined && ratio > previous && ratio - previous < 0.04 &&
        !finished && target.lastFill !== undefined && this.#last - target.lastFill < 7.5;
      if (!defer) {
        sweep(target, ratio);
        target.lastFill = this.#last;
      }
    }
    const voiceChanged = target.voice && target.ratio !== previous;
    const motion = target.springs;
    if (!motion) {
      if (!this.#reduceMotion) {
        // Untouched letters have their first paint before their springs.
        write(target, "scale", "1.0000");
        write(target, "translate", "0 0.0000em");
        shadow(target, "", 0);
      }
      return;
    }
    motion.step(goal, seconds * this.#motionStrength, finished, !!glow);
    target.finished = finished && motion.asleep;
    // Only coalesce the tail after the fill ends. Compare against the last
    // painted value so small deltas accumulate, and always paint the endpoint.
    const tail = finished && !target.finished;
    // The glow can outlive both transforms. Flush each resting value before
    // the glow finishes, even if the final delta is below the paint cutoff.
    const scaleDone = finished && motion.scale.asleep;
    const liftDone = finished && motion.lift.asleep;
    const scale = 1 + ((scaleDone ? goal.scale : motion.scale.position) - 1) * this.#motionStrength;
    const lift = (liftDone ? goal.lift : motion.lift.position) * this.#motionStrength;
    if (target.lastScale === undefined || (scale !== target.lastScale &&
      (!tail || scaleDone || Math.abs(scale - target.lastScale) >= 0.0005))) {
      target.lastScale = scale;
      write(target, "scale", fixed(scale, 4));
    }
    if (target.lastLift === undefined || (lift !== target.lastLift &&
      (!tail || liftDone || Math.abs(lift - target.lastLift) >= 0.0005))) {
      target.lastLift = lift;
      write(target, "translate", `0 ${fixed(lift, 4)}em`);
    }
    if (!glow) return;
    const strength = motion.glow.position * this.#motionStrength;
    if (!voiceChanged && (strength === target.lastGlow ||
        tail && target.lastGlow !== undefined && Math.abs(strength - target.lastGlow) * glow.opacity < 0.3))
      return;
    target.lastGlow = strength;
    const radius = 4 + glow.blur * strength,
      opacity = Math.min(100, Math.max(0, strength * glow.opacity));
    shadow(target, opacity < 0.05 ? "" : `${fixed(radius, 2)}px`, opacity);
  }
  // Untimed words fill top to bottom, staying empty during the lead-in.
  #paintFill = (index: number, time: number) => {
    const start = this.#lyrics.lines[index].start_ms;
    if (time < start - 1000) {
      if (this.#wiping.delete(index)) this.#line(index)?.style.removeProperty("--line-wipe");
      return false;
    }
    const duration = this.#ends[index] - start || 1;
    const progress = (time - start) / duration;
    const value = progress >= 1 ? "1.0000" : progress <= 0 ? "-0.2000" : fixed(1.2 * progress - 0.2, 4);
    if (this.#wiping.get(index) !== value) {
      this.#line(index)?.style.setProperty("--line-wipe", value);
      this.#wiping.set(index, value);
    }
    return !(duration > 0 && progress >= 1);
  };
  #stepSimple(syllables: Syllable[], time: number, seconds: number) {
    let awake = false;
    for (const syllable of syllables) {
      // A fragment may cover just part of a held word. Avoid rounding
      // the last letter across its endpoint on a fractional timestamp.
      const { start, end, letters, letterOffset, letterCount, simpleLift: lift } = syllable;
      const valid = end >= start && letterOffset >= 0 && letterOffset + letters.length <= letterCount;
      const rest = !valid ? undefined : time < start ? "before" : time > end + 1 ? "after" : undefined;
      if (rest && rest === syllable.rest) continue;
      syllable.rest = rest;
      const goal = simpleGoal(start, end, time);
      if (letters.length) {
        // Held words fill letter by letter but move as one block.
        const share = (end - start) / letterCount;
        for (let i = 0; i < letters.length; i++) {
          const from = start + (letterOffset + i) * share;
          sweep(letters[i], simpleGoal(from, from + share, time).gradient / 100);
        }
      } else {
        sweep(syllable, goal.gradient / 100);
      }
      if (!lift) continue;
      lift.stepLift(goal.lift, seconds, time >= end);
      if (lift.position !== lift.goal || lift.velocity) syllable.rest = undefined;
      write(syllable, "translate", `0 ${fixed(lift.position, 4)}em`);
      awake ||= !lift.asleep;
    }
    return awake;
  }

  #stepLetters(syllable: Syllable, ahead: number, seconds: number) {
    const { start, end, letters, letterCount, letterOffset } = syllable;
    const finished = ahead >= end;
    const goals = this.#waveGoals;
    const reached = sampleLetterGoals(start, end, ahead, letterCount, goals);
    // Paint the whole word once. After that the untouched suffix rests
    // at the initial goal. Retain the furthest reach on rewinds so the
    // previously active letters can settle back into place.
    const previous = syllable.startedLetters;
    const started = finished || !Number.isInteger(letterOffset) ? letters.length
      : Math.min(letters.length, Math.max(previous ?? 0, reached - letterOffset));
    syllable.startedLetters = started;
    if (syllable.letterTuning) {
      for (let i = previous ?? 0; i < started; i++) {
        letters[i].springs = new SyllableSprings(1, 0, syllable.letterTuning);
      }
    }
    const limit = previous === undefined ? letters.length : started;
    let moving = false;
    let waving = ahead < end;
    for (let i = 0; i < limit; i++) {
      const letter = letters[i];
      if (finished) {
        if (letter.finished) continue;
        letter.springs?.settle();
      }
      const index = letterOffset + i;
      const goal = index < letterCount ? goals[index] : undefined;
      if (goal) this.#apply(letter, goal, seconds, finished, letterGlow);
      if (!letter.springs) continue;
      moving ||= !letter.springs.asleep;
      waving ||= !letter.springs.transformAsleep;
    }
    // Letter layers follow the wave independently of the word's glow.
    updateWave(syllable, ahead >= start - 100 && waving);
    return moving;
  }

  #stepSprings(syllables: Syllable[], time: number, seconds: number) {
    // Springs trail their goals, so aim slightly ahead of the voice.
    const ahead = time + MOTION.leadMs;
    let awake = false;
    for (const syllable of syllables) {
      const word = syllable.joinedWord;
      // A settled syllable has constant goals until the clock crosses
      // its timing again. A joined word can outlast its first syllable.
      const rest = ahead < (word?.start ?? syllable.start) ? "before"
        : ahead >= (word?.end ?? syllable.end) ? "after" : undefined;
      // Resting waves still need the lead-in when the clock approaches.
      if (rest && syllable.rest === rest) {
        if (rest === "before")
          updateWave(syllable, ahead >= syllable.start - 100);
        continue;
      }
      if (word) {
        this.#apply(word, wordGoal(word.start, word.end, ahead, this.#goal), seconds, ahead >= word.end, undefined);
      }
      // Held words move as a block while their letters carry the fill and
      // glow.
      this.#apply(
        syllable,
        wordGoal(syllable.start, syllable.end, ahead, this.#goal),
        seconds,
        ahead >= syllable.end,
        syllable.letters.length ? undefined : wordGlow,
      );
      const lettersMoving = syllable.letters.length > 0 && this.#stepLetters(syllable, ahead, seconds);
      const animating = inMotion(syllable) || (word && inMotion(word)) || lettersMoving;
      syllable.rest = animating ? undefined : rest;
      awake ||= animating;
    }
    return awake;
  }

  #step(seconds: number): boolean {
    const time = this.#time;
    this.#wipes.due(time + 1000, time, this.#paintFill);
    const entryTime = time + lyricEntryLead(this.#playing, this.#appleStyle, this.#reduceMotion, this.#simple);
    const pending = this.#words.due(entryTime, time);
    let moving = false;
    for (const index of pending) {
      const start = this.#lyrics.lines[index].start_ms;
      const active = start <= entryTime && time < this.#ends[index];
      let syllables = this.#live.get(index);
      if (entryTime < start || (!active && !syllables)) {
        // Rewinds snap future lines back to rest. Forward seeks skip missed lines.
        if (syllables) this.#release(index, syllables);
        pending.delete(index);
        continue;
      }
      if (!syllables) {
        syllables = this.#build(index);
        if (!syllables) continue; // The row may mount on a later frame.
        this.#live.set(index, syllables);
      }

      let awake = false;
      if (this.#simple) awake = this.#stepSimple(syllables, time, seconds);
      else if (this.#appleStyle) {
        if (active) {
          for (const syllable of syllables) {
            updateWave(syllable, time >= syllable.start - 120 && time < syllable.end + 120);
            animateAppleStyle(syllable, time, this.#reduceMotion);
          }
        }
      } else awake = this.#stepSprings(syllables, time, seconds);

      moving ||= awake;
      if (!awake && !active) {
        this.#release(index, syllables);
        pending.delete(index);
      }
    }
    return moving;
  }
}
