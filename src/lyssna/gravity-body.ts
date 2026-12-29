// Space Gravity, ported from pixels-spicy-lyrics 100.10.54 (AGPL-3.0).
export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface Bounds {
  width: number;
  height: number;
}
/** Where words may float: the stage, the play area inside it, the artwork
 * they shrink beside, other blockers, and the credits footer below. */
export interface Field {
  bounds: Bounds;
  area?: Rect;
  /** Where lines are laid out before their words float: the lyrics column,
   * even when words may roam the whole page over Canvas. */
  layout?: Rect;
  cover?: Rect;
  blockers?: Rect[];
  footer?: Rect;
}
export interface Body {
  seed: number;
  /** Line start and position across shown words, for seeded bounces. */
  lineStart: number;
  order: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  axisAngle: number;
  axisCos: number;
  axisSin: number;
  spin: number;
  bounces: number;
  speed: number;
  width: number;
  height: number;
  halfDiagonal: number;
  baseRadius: number;
  radius: number;
  scale: number;
  naturalX: number;
  naturalY: number;
}

export const GRAVITY = {
  edgePadding: 18,
  obstacleClearance: 12,
  wordOverhang: 0.3,
  maxSpeed: 16,
  wpmThreshold: 60,
  wpmMax: 180,
  maxWpmMultiplier: 1.75,
  highSpeedDrag: 0.6,
  windowSmoothing: 0.18,
  windowImpulse: 1.1,
  restitution: 0.82,
  maxRestitution: 2.4,
  separationGap: 10,
  separationAcceleration: 5,
  upwardAcceleration: 0.4,
  spinDamping: 0.18,
  minVisibleWords: 12,
  maxVisibleWords: 120,
  areaPerWord: 33_334,
  /** Gap between stacked lines, as a share of the stage height. */
  lineGap: 0.01,
  presenceFadeMs: 180,
  spawnAttempts: 48,
  spawnClearance: 4,
  maxStep: 0.05,
};

/** FNV-1a string hash, for stable per-word randomness. */
export function hash(value: string, result = 2166136261) {
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

/** Deterministic random number in [0, 1) from a seed. */
export function random(seed: number) {
  let value = seed + 0x6d2b79f5;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
}

/** Faster lines drift faster: 1x up to 60 wpm, 1.75x from 180 wpm. */
export function speedMultiplier(words: readonly { start_ms: number }[]) {
  if (words.length < 2) return 1;
  let first = words[0].start_ms, last = first;
  let intervals = 0;
  for (let i = 1; i < words.length; i++) {
    const start = words[i].start_ms;
    if (start === last) continue;
    if (!(start > last)) {
      // Out-of-order syllables can repeat an earlier timestamp.
      const sorted = [...new Set(words.map(word => word.start_ms))].sort((a, b) => a - b);
      first = sorted[0];
      last = sorted.at(-1)!;
      intervals = sorted.length - 1;
      break;
    }
    last = start;
    intervals++;
  }
  const duration = last - first;
  const wpm = duration > 0 ? (intervals * 60_000) / duration : 0;
  if (wpm <= GRAVITY.wpmThreshold) return 1;
  const progress = Math.min(
    1,
    (wpm - GRAVITY.wpmThreshold) / (GRAVITY.wpmMax - GRAVITY.wpmThreshold),
  );
  return 1 + progress * (GRAVITY.maxWpmMultiplier - 1);
}

export interface GravityBody extends Body {
  /** Undefined until placed. A word carried over from a prior view starts at frame zero. */
  entryFrame: number | undefined;
  previousAngle?: number;
}

export function createBody(
  seed: number,
  speed: number,
  lineStart = 0,
  order = 0,
): GravityBody {
  const velocity = (4.4 + random(seed + 3) * 5.6) * speed;
  const direction = random(seed + 4) * Math.PI * 2;
  return {
    seed,
    lineStart,
    entryFrame: undefined,
    order,
    x: 0,
    y: 0,
    vx: Math.cos(direction) * velocity,
    vy: Math.sin(direction) * velocity,
    angle: 0,
    axisAngle: 0,
    axisCos: 1,
    axisSin: 0,
    spin: (random(seed + 2) * 2 - 1) * 19,
    bounces: 0,
    speed,
    width: 48,
    height: 48,
    halfDiagonal: 24 * Math.SQRT2,
    baseRadius: 24,
    radius: 24,
    scale: 1,
    naturalX: 0,
    naturalY: 0,
  };
}

/** Collision circle for a word box, with room for glyph overhang. */
export function measure(body: Body, width: number, height: number) {
  body.width = width;
  body.height = height;
  body.halfDiagonal = Math.hypot(width, height) / 2;
  body.baseRadius = Math.max(14, body.halfDiagonal + height * GRAVITY.wordOverhang);
  body.radius = body.baseRadius * body.scale;
}
