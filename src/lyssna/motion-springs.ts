export interface ScrollSpring {
  position: number;
  velocity: number;
  target: number;
}
/** Analytic critical damping preserves velocity when the active line changes,
 * so scrolling glides between lines instead of snapping. */
export function stepScroll(spring: ScrollSpring, seconds: number): number {
  const frequency = 7,
    offset = spring.position - spring.target;
  const combined = spring.velocity + frequency * offset;
  const decay = Math.exp(-frequency * seconds);
  spring.position = spring.target + (offset + combined * seconds) * decay;
  spring.velocity = (spring.velocity - frequency * combined * seconds) * decay;
  return spring.position;
}

/** Letters with the same tuning share the trigonometry for a frame.
 * Keep just one sample per channel, even as the frame rate varies. */
export class SpringFactors {
  private seconds = NaN;
  private frequency = NaN;
  private damping = NaN;
  private decay = 0;
  private position = 0;
  private velocity = 0;
  private time = 0;
  private force = 0;

  advance(spring: Spring, offset: number, seconds: number, f: number, d: number) {
    if (this.seconds !== seconds || this.frequency !== f || this.damping !== d) {
      this.seconds = seconds;
      this.frequency = f;
      this.damping = d;
      const c = Math.sqrt(1 - d * d);
      const angle = seconds * f * c;
      const i = Math.cos(angle), j = Math.sin(angle), z = j / c;
      this.decay = Math.exp(-d * f * seconds);
      this.position = i + z * d;
      this.velocity = i - z * d;
      this.time = j / (f * c);
      this.force = z * f;
    }
    const v = spring.velocity;
    spring.position = (offset * this.position + v * this.time) * this.decay + spring.goal;
    spring.velocity = (v * this.velocity - offset * this.force) * this.decay;
  }
}

const sharedFactors = new SpringFactors();

/** Analytic damped spring ported from Fraktality/spr (MIT). Frequency is in
 * hertz. */
export class Spring {
  position: number;
  velocity = 0;
  goal: number;
  private angularFrequency: number;
  constructor(
    position: number,
    frequency: number,
    public damping: number,
  ) {
    this.position = this.goal = position;
    this.angularFrequency = frequency * 2 * Math.PI;
  }
  step(seconds: number, restTolerance = 0, settleRate = 0, factors = sharedFactors): number {
    const offset = this.position - this.goal;
    let v = this.velocity;
    if (!offset && !v) return this.position;
    // A critically damped return can still cross the goal if the incoming
    // velocity is too high. Bound it so offset + (v + f * offset) * t
    // keeps its sign even as the return speeds up.
    const d = settleRate ? 1 : this.damping;
    const f = this.angularFrequency * (settleRate || 1);
    if (settleRate && offset * (v + f * offset) <= 0) v = -f * offset;
    // With a fixed goal, the undamped amplitude bounds the remaining travel.
    // Checking velocity too keeps a fast crossing from ending a bounce early.
    if (restTolerance && f > 0 && d >= 0 &&
        offset ** 2 + (v / f) ** 2 <= restTolerance ** 2) {
      this.velocity = 0;
      return this.position = this.goal;
    }
    if (d === 1) {
      const q = Math.exp(-f * seconds),
        w = seconds * q;
      this.position = offset * (q + w * f) + v * w + this.goal;
      this.velocity = v * (q - w * f) - offset * (w * f * f);
    } else if (d < 1) {
      factors.advance(this, offset, seconds, f, d);
    } else {
      const c = Math.sqrt(d * d - 1),
        r1 = -f * (d + c),
        r2 = -f * (d - c),
        co2 = (v - offset * r1) / (2 * f * c),
        co1 = Math.exp(r1 * seconds) * (offset - co2);
      this.position = co1 + co2 * Math.exp(r2 * seconds) + this.goal;
      this.velocity = co1 * r1 + co2 * Math.exp(r2 * seconds) * r2;
    }
    return this.position;
  }
  get asleep() {
    const offset = this.position - this.goal;
    return this.velocity ** 2 <= 1e-4 && offset ** 2 <= (1 / 3840) ** 2;
  }
}
