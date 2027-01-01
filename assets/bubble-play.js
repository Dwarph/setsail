// Built from Dwarph/Porthole design/site-homepage/bubble-play.ts: the app's own camera bubble (Jellyfish, Cannonball, DiscGl). Don't edit here; rebuild there with: npx esbuild design/site-homepage/bubble-play.ts --bundle --format=esm --outfile=<this file>

// src/main/bubble-coast.ts
var COAST_TUNING = Object.freeze({
  throwSpeed: 700,
  glideMs: 730,
  dragPxPerSecond2: 2200,
  bounceKeep: 0.45,
  restSpeed: 30,
  reducedSlide: 0.35,
  sizeWeighting: 0.35
});
var SLIDE_REFERENCE = 0.5;
var SLIDE_AMOUNT_DEFAULT = 0.7;
var SLIDE_REFERENCE_SIZE = 240;
var MAX_DT_MS = 32;
var PROBE_EPS = 0.5;
var SEAM_SLOP = 1;
function slideScale(amount, size, weighting) {
  if (!(amount > 0) || !(size > 0)) return 0;
  return amount / SLIDE_REFERENCE * (SLIDE_REFERENCE_SIZE / size) ** weighting;
}
function stopDistance(speed, tau, drag) {
  if (!(speed > 0)) return 0;
  if (!(drag > 0)) return speed * tau;
  return speed * tau - drag * tau * tau * Math.log(1 + speed / (drag * tau));
}
function decay(speed, dt, tau, drag) {
  const e = Math.exp(-dt / tau);
  const next = (speed + drag * tau) * e - drag * tau;
  if (next > 0)
    return { speed: next, distance: (speed + drag * tau) * tau * (1 - e) - drag * tau * dt };
  return { speed: 0, distance: stopDistance(speed, tau, drag) };
}
var shouldThrow = (v, tuning = COAST_TUNING) => Math.hypot(v.vx, v.vy) >= tuning.throwSpeed;
function coveredSpans(displays, axis, other) {
  const X = axis === "x";
  const spans = displays.filter(
    (d) => X ? other >= d.y && other <= d.y + d.height : other >= d.x && other <= d.x + d.width
  ).map((d) => X ? [d.x, d.x + d.width] : [d.y, d.y + d.height]).sort((p, q) => p[0] - q[0]);
  const merged = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s[0] <= last[1] + SEAM_SLOP) last[1] = Math.max(last[1], s[1]);
    else merged.push([s[0], s[1]]);
  }
  return merged;
}
function nearestDisplay(displays, x, y) {
  let best = null;
  let bestDistance = Infinity;
  for (const d of displays) {
    const dx = Math.max(d.x - x, 0, x - (d.x + d.width));
    const dy = Math.max(d.y - y, 0, y - (d.y + d.height));
    if (dx * dx + dy * dy < bestDistance) {
      bestDistance = dx * dx + dy * dy;
      best = d;
    }
  }
  return best;
}
var Coast = class {
  x;
  y;
  vx;
  vy;
  size;
  /** This throw's friction, with the slide amount and reduced motion folded in: seconds, px/s². */
  tau;
  drag;
  keep;
  rest;
  held = false;
  /** The cursor at release, until the first step with an area has read it. */
  cursor;
  /** Whether the screen edge holds a disc already hanging off it. */
  screenHolds;
  /** The cursor was in the area at release: hold the disc until its centre is in. */
  pin = false;
  /** The cursor had left the area at release: no hold until the centre is out. */
  escaping = false;
  finished;
  /** How far this throw carries with no walls in the way, px. */
  distance;
  constructor(disc, v, options) {
    const tuning = options.tuning ?? COAST_TUNING;
    const k = slideScale(options.amount, options.size, tuning.sizeWeighting) * (options.reducedMotion ? tuning.reducedSlide : 1);
    const finite = Number.isFinite(v.vx) && Number.isFinite(v.vy);
    this.x = disc.x;
    this.y = disc.y;
    this.vx = finite ? v.vx : 0;
    this.vy = finite ? v.vy : 0;
    this.size = options.size;
    this.cursor = options.cursor ?? null;
    this.screenHolds = options.cursor !== void 0;
    this.tau = tuning.glideMs / 1e3 * k;
    this.drag = k > 0 ? tuning.dragPxPerSecond2 / k : 0;
    this.keep = options.reducedMotion ? 0 : tuning.bounceKeep;
    this.rest = tuning.restSpeed;
    const speed = Math.hypot(this.vx, this.vy);
    this.finished = !(k > 0) || !(speed > 0) || speed < this.rest;
    if (this.finished) {
      this.vx = 0;
      this.vy = 0;
    }
    this.distance = this.finished ? 0 : stopDistance(speed, this.tau, this.drag);
  }
  get done() {
    return this.finished;
  }
  /** Whether the recording area holds the disc: its centre was inside at the last step that had an area. */
  get captured() {
    return this.held;
  }
  get position() {
    return { x: this.x, y: this.y };
  }
  get velocity() {
    return { vx: this.vx, vy: this.vy };
  }
  step(dtMs, world) {
    const hits = [];
    if (this.finished) return { x: this.x, y: this.y, done: true, hits };
    const dt = Math.min(Math.max(dtMs, 0), MAX_DT_MS) / 1e3;
    if (world.area) this.held = this.holds(world.area);
    const speed = Math.hypot(this.vx, this.vy);
    const ux = this.vx / speed;
    const uy = this.vy / speed;
    const next = decay(speed, dt, this.tau, this.drag);
    this.vx = ux * next.speed;
    this.vy = uy * next.speed;
    this.moveAxis("x", ux * next.distance, world, hits);
    this.moveAxis("y", uy * next.distance, world, hits);
    this.holdCentre(world.displays);
    const left = Math.hypot(this.vx, this.vy);
    if (!(left > 0) || left < this.rest) {
      this.vx = 0;
      this.vy = 0;
      this.finished = true;
    }
    return { x: this.x, y: this.y, done: this.finished, hits };
  }
  /** Whether `area` holds the disc this step. Reads the release cursor once. */
  holds(area) {
    const inside = this.centreInside(area);
    if (this.cursor) {
      const { x, y } = this.cursor;
      const cursorIn = x >= area.x && x <= area.x + area.width && y >= area.y && y <= area.y + area.height;
      this.pin = cursorIn;
      this.escaping = !cursorIn && inside;
      this.cursor = null;
    }
    if (inside) this.pin = false;
    if (this.escaping) {
      if (!inside) this.escaping = false;
      return false;
    }
    return inside || this.pin;
  }
  centreInside(r) {
    const cx = this.x + this.size / 2;
    const cy = this.y + this.size / 2;
    return cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height;
  }
  moveAxis(axis, delta, world, hits) {
    if (delta === 0) return;
    const X = axis === "x";
    const dir = Math.sign(delta);
    const before = X ? this.x : this.y;
    const after = before + delta;
    const lead = (p) => dir > 0 ? p + this.size : p;
    const other = X ? this.y + this.size / 2 : this.x + this.size / 2;
    let wall = null;
    let kind = "screen";
    const probe = lead(before) - dir * PROBE_EPS;
    const spans = coveredSpans(world.displays, axis, other);
    const centre = (X ? this.x : this.y) + this.size / 2;
    const span = spans.find(([lo, hi]) => probe >= lo && probe <= hi) ?? (this.screenHolds ? spans.find(([lo, hi]) => centre >= lo && centre <= hi) : void 0);
    if (span) {
      const edge = dir > 0 ? span[1] : span[0];
      if ((lead(after) - edge) * dir > 0) wall = edge;
    }
    if (this.held && world.area) {
      const a = world.area;
      const edge = X ? dir > 0 ? a.x + a.width : a.x : dir > 0 ? a.y + a.height : a.y;
      if ((lead(after) - edge) * dir > 0 && (wall === null || (edge - wall) * dir < 0)) {
        wall = edge;
        kind = "area";
      }
    }
    let next = after;
    if (wall !== null) {
      const turned = Math.min((lead(after) - wall) * dir, Math.abs(delta));
      next = after - dir * turned;
      if (X) this.vx = -this.vx * this.keep;
      else this.vy = -this.vy * this.keep;
      hits.push({ axis, at: wall, kind });
    }
    if (X) this.x = next;
    else this.y = next;
  }
  /**
   * `clampDiscToDisplays`, stopping the disc on whichever axis it held. Only acts
   * once the centre has left every display — the end of a disc that was thrown
   * outward while already hanging off an edge.
   */
  holdCentre(displays) {
    const cx = this.x + this.size / 2;
    const cy = this.y + this.size / 2;
    const d = nearestDisplay(displays, cx, cy);
    if (!d) return;
    const inX = Math.min(Math.max(cx, d.x), d.x + d.width);
    const inY = Math.min(Math.max(cy, d.y), d.y + d.height);
    if (inX !== cx) {
      this.x += inX - cx;
      this.vx = 0;
    }
    if (inY !== cy) {
      this.y += inY - cy;
      this.vy = 0;
    }
  }
};

// src/main/bubble-velocity.ts
var VELOCITY_WINDOW_MS = 48;
var VELOCITY_MAX = 12e3;
var VelocityEstimator = class {
  constructor(capacity = 32, windowMs = VELOCITY_WINDOW_MS, maxSpeed = VELOCITY_MAX) {
    this.capacity = capacity;
    this.windowMs = windowMs;
    this.maxSpeed = maxSpeed;
    this.t = new Float64Array(capacity);
    this.x = new Float64Array(capacity);
    this.y = new Float64Array(capacity);
  }
  t;
  x;
  y;
  head = 0;
  count = 0;
  reset() {
    this.head = 0;
    this.count = 0;
  }
  /** A sample at `t` (ms, monotonic). Push every tick, including still ones. */
  push(t, x, y) {
    this.t[this.head] = t;
    this.x[this.head] = x;
    this.y[this.head] = y;
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) this.count++;
  }
  velocity(now) {
    const index = (i) => (this.head - 1 - i + this.capacity) % this.capacity;
    let n = 0;
    let st = 0;
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < this.count; i++) {
      const k = index(i);
      if (now - this.t[k] > this.windowMs) break;
      n++;
      st += this.t[k];
      sx += this.x[k];
      sy += this.y[k];
    }
    if (n < 2) return { vx: 0, vy: 0 };
    const mt = st / n;
    const mx = sx / n;
    const my = sy / n;
    let stt = 0;
    let stx = 0;
    let sty = 0;
    for (let i = 0; i < n; i++) {
      const k = index(i);
      const dt = this.t[k] - mt;
      stt += dt * dt;
      stx += dt * (this.x[k] - mx);
      sty += dt * (this.y[k] - my);
    }
    if (!(stt > 0)) return { vx: 0, vy: 0 };
    let vx = stx / stt * 1e3;
    let vy = sty / stt * 1e3;
    const speed = Math.hypot(vx, vy);
    if (speed > this.maxSpeed) {
      vx *= this.maxSpeed / speed;
      vy *= this.maxSpeed / speed;
    }
    return { vx: Math.abs(vx) < 1e-6 ? 0 : vx, vy: Math.abs(vy) < 1e-6 ? 0 : vy };
  }
};

// src/shared/bubble-layout.ts
var SIZE_MAX = 480;
var SIZE_MIN = 80;
var FEATHER_MAX = 40;
var SHADOW_BLUR_MAX = 60;
var SHADOW_OFFSET_MAX = 24;
var SHADOW_PAD_MAX = SHADOW_BLUR_MAX * 2 + SHADOW_OFFSET_MAX + 16;
var ROW_OVERHANG = 44;
function windowChrome(_config) {
  return Math.max(FEATHER_MAX + SHADOW_PAD_MAX, (SIZE_MAX - SIZE_MIN) / 2 + ROW_OVERHANG);
}
function bubbleWindowSize(config) {
  return SIZE_MAX + 2 * windowChrome(config);
}
function discMask(config, s) {
  const feather = Math.min(config.feather, SIZE_MAX / 4) * s / SIZE_MAX;
  const side = s - 2 * feather;
  return {
    feather,
    side,
    radius: side * config.cornerRadius / 100,
    blur: feather / 2
  };
}
function centreDisc(config, size) {
  const c0 = windowChrome(config);
  const c1 = c0 + SIZE_MAX;
  const centred = (c0 + c1 - size) / 2;
  const place = Math.min(Math.max(centred, c0), c1 - size);
  return { left: place, top: place, size };
}

// src/shared/bubble-deform.ts
var growOf = (d) => d.grow !== void 0 && d.grow > 1 ? d.grow : 1;
var IDENTITY_DEFORM = Object.freeze({
  angle: 0,
  stretch: 1,
  lean: 0
});
var DEFORM_TAIL = 1;
var DEFORM_NOSE = 0;
var STRETCH_LIMIT = 2;
var isIdentity = (d) => !(d.stretch > 1) && growOf(d) === 1;
function matrixFor(angle, sx, sy) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { m11: sx * c * c + sy * s * s, m12: (sx - sy) * c * s, m22: sx * s * s + sy * c * c };
}
function stretchForSpeed(speed, max, v0, minSpeed = 0) {
  if (!(max > 0) || !(v0 > 0)) return 1;
  const moving = Math.max(0, speed - minSpeed);
  return 1 + max * (1 - Math.exp(-moving / v0));
}
var STRETCH_AT_SIZE_MIN = 0.9;
var STRETCH_AT_SIZE_MAX = 0.3;
var STRETCH_SMALL_SIZE = 120;
var STRETCH_REFERENCE_SIZE = 240;
function stretchForSize(amount, size) {
  if (!(amount > 0)) return 0;
  const at = (s) => {
    const t = Math.min(
      1,
      Math.max(0, (s - STRETCH_SMALL_SIZE) / (SIZE_MAX - STRETCH_SMALL_SIZE))
    );
    return STRETCH_AT_SIZE_MIN + (STRETCH_AT_SIZE_MAX - STRETCH_AT_SIZE_MIN) * t;
  };
  return Math.min(STRETCH_LIMIT - 1, amount * at(size) / at(STRETCH_REFERENCE_SIZE));
}
var squareness = (cornerRadius) => Math.min(1, Math.max(0, 1 - cornerRadius / 50));
function alignToSquare(d, k) {
  if (!(k > 0) || !(d.stretch > 1)) return d;
  const quarter = Math.PI / 2;
  const side = Math.round(d.angle / quarter) * quarter;
  const off = d.angle - side;
  const pull = 1 - k + k * (Math.abs(off) / (quarter / 2)) ** 4;
  const onSide = Math.abs(Math.cos(2 * off));
  return {
    angle: side + off * pull,
    stretch: 1 + (d.stretch - 1) * (1 - k * (1 - onSide)),
    lean: d.lean
  };
}
function halvesFor(d, tail = DEFORM_TAIL, nose = DEFORM_NOSE) {
  const s = Math.max(1, d.stretch);
  const across = 1 / s;
  const lean = d.lean || 0;
  const extra = s - across;
  let pos = s - tail * lean * extra;
  let neg = s + tail * lean * extra;
  const flatten = 2 * nose * Math.abs(lean) * extra;
  const shortest = 0.25 * across;
  if (lean >= 0) {
    const take = Math.min(flatten, Math.max(0, pos - shortest));
    pos -= take;
    neg += take;
  } else {
    const take = Math.min(flatten, Math.max(0, neg - shortest));
    neg -= take;
    pos += take;
  }
  const g = growOf(d);
  return { pos: pos * g, neg: neg * g, across: across * g };
}
function deformExtent(config, angle, sx, sy, size) {
  const { m11, m12, m22 } = matrixFor(angle, sx, sy);
  const { feather, radius } = discMask(config, size);
  const r = Math.min(size / 2, radius + feather);
  const core = size / 2 - r;
  return {
    hx: core * (Math.abs(m11) + Math.abs(m12)) + r * Math.hypot(m11, m12),
    hy: core * (Math.abs(m12) + Math.abs(m22)) + r * Math.hypot(m12, m22)
  };
}
function deformBounds(config, d, size) {
  const half = size / 2;
  if (isIdentity(d)) return { left: -half, top: -half, right: half, bottom: half };
  const { feather, radius } = discMask(config, size);
  const r = Math.min(half, radius + feather);
  const core = half - r;
  const c = Math.cos(d.angle);
  const s = Math.sin(d.angle);
  const reach = (ux, uy) => core * (Math.abs(ux) + Math.abs(uy)) + r;
  const a = reach(c, s);
  const b = reach(-s, c);
  const h = halvesFor(d);
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const along of [-h.neg * a, h.pos * a]) {
    for (const across of [-h.across * b, h.across * b]) {
      const x = along * c - across * s;
      const y = along * s + across * c;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return { left, top, right, bottom };
}
function shadowReach(config) {
  if (!config.shadow.enabled) return { x: 0, y: 0 };
  const blur = 2 * config.shadow.blur;
  return {
    x: Math.abs(config.shadow.offsetX) + blur,
    y: Math.abs(config.shadow.offsetY) + blur
  };
}
function capStretch(config, d, disc, frame, reach) {
  if (!(d.stretch > 1)) return 1;
  const roomX = Math.max(0, Math.min(disc.left, frame - disc.left - disc.size) - reach.x);
  const roomY = Math.max(0, Math.min(disc.top, frame - disc.top - disc.size) - reach.y);
  const fits = (stretch) => {
    const h = halvesFor({ ...d, stretch });
    const e = deformExtent(config, d.angle, Math.max(h.pos, h.neg), h.across, disc.size);
    return e.hx - disc.size / 2 <= roomX + 1e-6 && e.hy - disc.size / 2 <= roomY + 1e-6;
  };
  if (fits(d.stretch)) return d.stretch;
  let lo = 1;
  let hi = d.stretch;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}
var ANGLE_STEP = Math.PI / 60;
function quantizeDeform(d) {
  const stretch = Math.round(d.stretch * 100) / 100;
  const grow = Math.round(growOf(d) * 200) / 200;
  if (!(stretch > 1)) return grow > 1 ? { ...IDENTITY_DEFORM, grow } : IDENTITY_DEFORM;
  const angle = Math.round(d.angle / ANGLE_STEP) * ANGLE_STEP;
  const turns = Math.floor(angle / Math.PI);
  const lean = Math.round(d.lean * 50) / 50 * (turns % 2 === 0 ? 1 : -1);
  const out = {
    angle: angle - turns * Math.PI,
    stretch,
    lean: lean === 0 ? 0 : lean
  };
  if (grow > 1) out.grow = grow;
  return out;
}

// src/shared/colour-fill.ts
var COLOUR_DEFAULT = "#d2e7f4";
var FILL_DEFAULT = {
  type: "radial",
  stops: [
    { pos: 0, colour: COLOUR_DEFAULT },
    { pos: 1, colour: "#5eb7ec" }
  ],
  angle: 180
};

// src/shared/camera-background.ts
var NO_BACKGROUND = {
  kind: "none",
  blur: "light",
  transparency: 1,
  colour: COLOUR_DEFAULT,
  fill: FILL_DEFAULT,
  roomBlur: false,
  picture: "ocean"
};

// src/renderer/shared/motion.ts
function parseDurationMs(raw) {
  const text = raw.trim();
  const value = parseFloat(text);
  if (!Number.isFinite(value)) return 0;
  if (text.endsWith("ms")) return value;
  if (text.endsWith("s")) return value * 1e3;
  return value;
}
function tokenMs(name) {
  return parseDurationMs(getComputedStyle(document.documentElement).getPropertyValue(name));
}
function cubicBezier(x1, y1, x2, y2) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t) => ((ax * t + bx) * t + cx) * t;
  const slopeX = (t) => (3 * ax * t + 2 * bx) * t + cx;
  const sampleY = (t) => ((ay * t + by) * t + cy) * t;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const d = sampleX(t) - x;
      if (Math.abs(d) < 1e-5) return sampleY(t);
      const sl = slopeX(t);
      if (Math.abs(sl) < 1e-6) break;
      t -= d / sl;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    while (hi - lo > 1e-6) {
      const v = sampleX(t);
      if (Math.abs(v - x) < 1e-5) break;
      if (v < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sampleY(t);
  };
}
var easeStandard = cubicBezier(0.3, 0.9, 0.4, 1);

// src/renderer/bubble/jellyfish.ts
var TUNING = Object.freeze({
  v0: 2150,
  minSpeed: 540,
  headingHold: 480,
  minSpeedJelliest: 300,
  headingHoldJelliest: 260,
  growMs: 480,
  shrinkMs: 190,
  turnMs: 10,
  flipMs: 20,
  spinCalm: 0.55,
  spinFullDegPerSecond: 510,
  squareCalm: 0.25,
  squareAxes: 0.55
});
var AMOUNT_DEFAULT = 0.7;
function thresholdsFor(t, amount) {
  const k = clamp((amount - AMOUNT_DEFAULT) / (1 - AMOUNT_DEFAULT), 0, 1);
  return {
    minSpeed: t.minSpeed + (t.minSpeedJelliest - t.minSpeed) * k,
    headingHold: t.headingHold + (t.headingHoldJelliest - t.headingHold) * k
  };
}
var SPIN_SMOOTH_MS = 120;
var SPIN_GATE_FLOOR = 60;
var LEAN_FULL_FRACTION = 0.25;
var SNAP = 5e-3;
var COAST_GROW_MS = 120;
var COAST_SHRINK_MS = 70;
var MAX_DT_MS2 = 50;
var clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
var Jellyfish = class {
  tuning;
  v = { vx: 0, vy: 0 };
  /** Continuous (never folded), so the direction below it can't flip on its own. */
  heading = 0;
  /** The stretch's line as (cos 2θ, sin 2θ): the same whichever way along it you go. */
  axis = { x: 1, y: 0 };
  lean = 0;
  stretch = 1;
  target = 1;
  settle = null;
  lastT = null;
  spin = 0;
  spinPrev = null;
  spinT = null;
  calm = 0;
  /** The spin's speed gate, for the amount the last frame was drawn at. */
  gate;
  /** A throw in flight: the stretch it was let go with, and its launch speed.
   *  See `setCoasting`. */
  coast = null;
  constructor(tuning = {}) {
    this.tuning = { ...TUNING, ...tuning };
    this.gate = Math.max(SPIN_GATE_FLOOR, this.tuning.headingHold, this.tuning.minSpeed);
  }
  /** A `bubble:velocity` message (px/s), at the time it arrived. */
  onVelocity(v, now) {
    this.trackSpin(v, now);
    this.v = { vx: v.vx, vy: v.vy };
    if (this.coast) this.coast.launch = Math.max(this.coast.launch, Math.hypot(v.vx, v.vy));
  }
  /**
   * A throw (`bubble:coasting`) started or ended. While it flies, the stretch is
   * measured against the throw's own launch speed rather than the drag curve:
   * it starts at what it was let go with and eases off in proportion as the
   * bubble slows, so each bounce (which keeps 0.45 of the speed) visibly
   * shortens it. On the drag curve a throw — up to 12,000px/s against a drag's
   * ~3,000 — sat at full stretch through its bounces until it had nearly
   * stopped (Pip, 2026-10-09: "stays the same length even whilst the bubble
   * slows").
   */
  setCoasting(on) {
    const speed = Math.hypot(this.v.vx, this.v.vy);
    const base = Math.max(this.target, this.stretch);
    this.coast = on ? { base, launch: speed, fromRest: base <= 1 + SNAP } : null;
  }
  /** Keep calling `frame` while this is true; stop once it isn't. */
  get settling() {
    return !(this.stretch === 1 && this.target === 1);
  }
  /** A loop starting from idle — the first frame must not see the whole idle gap as one step. */
  wake(now) {
    this.lastT = now;
  }
  /** Straight back to round: a settle that stalled, or the disc handed to something else. */
  reset() {
    this.v = { vx: 0, vy: 0 };
    this.coast = null;
    this.stretch = 1;
    this.target = 1;
    this.settle = null;
    this.spin = 0;
    this.spinPrev = null;
    this.calm = 0;
  }
  /** For tests and diagnostics. */
  get state() {
    return {
      heading: this.heading,
      lean: this.lean,
      stretch: this.stretch,
      target: this.target,
      spin: this.spin,
      calm: this.calm
    };
  }
  frame(now, f) {
    const t = this.tuning;
    const dt = this.lastT === null ? 0 : clamp(now - this.lastT, 0, MAX_DT_MS2);
    this.lastT = now;
    const blend = (tau) => tau > 0 ? 1 - Math.exp(-dt / tau) : 1;
    const { vx, vy } = this.v;
    const speed = Math.hypot(vx, vy);
    const { minSpeed, headingHold } = thresholdsFor(t, f.config.stretch.amount);
    this.gate = Math.max(SPIN_GATE_FLOOR, headingHold, minSpeed);
    if (speed > headingHold) {
      const a = Math.atan2(vy, vx);
      const ux = Math.cos(2 * a);
      const uy = Math.sin(2 * a);
      if (t.turnMs <= 0) {
        this.axis = { x: ux, y: uy };
      } else {
        const k = blend(t.turnMs) * Math.min(1, speed / t.v0);
        const x = this.axis.x + (ux - this.axis.x) * k;
        const y = this.axis.y + (uy - this.axis.y) * k;
        const len = Math.hypot(x, y);
        if (len > 1e-6) this.axis = { x: x / len, y: y / len };
      }
      const line = Math.atan2(this.axis.y, this.axis.x) / 2;
      this.heading = line + Math.PI * Math.round((this.heading - line) / Math.PI);
      const along = vx * Math.cos(this.heading) + vy * Math.sin(this.heading);
      const leanTarget = clamp(along / (LEAN_FULL_FRACTION * t.v0), -1, 1);
      this.lean += (leanTarget - this.lean) * (this.stretch <= 1 + SNAP ? 1 : blend(t.flipMs));
    }
    const full = t.spinFullDegPerSecond;
    const ramp = full > 0 ? clamp((this.spin - 0.3 * full) / (0.7 * full), 0, 1) : 0;
    this.calm = t.spinCalm * ramp * ramp * (3 - 2 * ramp);
    const raw = stretchForSpeed(speed, f.maxStretch, t.v0, minSpeed);
    const square = squareness(f.config.cornerRadius);
    const dragCalmed = 1 + (raw - 1) * (1 - this.calm) * (1 - t.squareCalm * square);
    const coast = this.coast;
    const reach = shadowReach(f.config);
    const shape = { angle: this.heading, lean: this.lean };
    if (coast?.fromRest && speed >= coast.launch) {
      const capped = capStretch(
        f.config,
        { ...shape, stretch: dragCalmed },
        f.disc,
        f.frameSize,
        reach
      );
      coast.base = Math.max(coast.base, capped);
    }
    const calmed = coast && coast.launch > 0 ? 1 + (coast.base - 1) * clamp(speed / coast.launch, 0, 1) : dragCalmed;
    const target = capStretch(
      f.config,
      { ...shape, stretch: calmed },
      f.disc,
      f.frameSize,
      reach
    );
    this.target = target;
    const capNow = capStretch(
      f.config,
      { ...shape, stretch: this.stretch },
      f.disc,
      f.frameSize,
      reach
    );
    if (capNow < this.stretch) {
      this.stretch = capNow;
      this.settle = null;
    }
    if (target >= this.stretch) {
      this.stretch += (target - this.stretch) * blend(this.coast ? COAST_GROW_MS : t.growMs);
      this.settle = null;
    } else if (target > 1 && t.shrinkMs > 0) {
      this.stretch += (target - this.stretch) * blend(this.coast ? COAST_SHRINK_MS : t.shrinkMs);
      this.settle = null;
    } else if (f.settleMs <= 1) {
      this.stretch = target;
      this.settle = null;
    } else {
      if (!this.settle || Math.abs(this.settle.to - target) > 0.01) {
        this.settle = { from: this.stretch, to: target, t0: now, dur: f.settleMs };
      }
      const p = clamp((now - this.settle.t0) / this.settle.dur, 0, 1);
      this.stretch = this.settle.from + (this.settle.to - this.settle.from) * easeStandard(p);
      if (p >= 1) this.settle = null;
    }
    if (this.stretch - 1 < SNAP && target - 1 < SNAP) {
      this.stretch = 1;
      this.target = 1;
      this.settle = null;
    }
    if (this.stretch === 1) return IDENTITY_DEFORM;
    const aligned = alignToSquare(
      { angle: this.heading, stretch: this.stretch, lean: this.lean },
      t.squareAxes * square
    );
    const stretch = capStretch(f.config, aligned, f.disc, f.frameSize, reach);
    return quantizeDeform({ ...aligned, stretch });
  }
  /**
   * How fast the drag is turning, °/s, smoothed. Measured on the doubled angle,
   * like the axis, so a straight back-and-forth reads as no turning at all —
   * only a path that actually curves counts. Zeroed the moment it stops.
   */
  trackSpin(v, now) {
    const speed = Math.hypot(v.vx, v.vy);
    const gate = this.gate;
    let rate = 0;
    if (speed > gate) {
      const a2 = 2 * Math.atan2(v.vy, v.vx);
      if (this.spinPrev && now > this.spinPrev.t) {
        const d = Math.atan2(Math.sin(a2 - this.spinPrev.a2), Math.cos(a2 - this.spinPrev.a2));
        rate = Math.abs(d) / 2 * (180 / Math.PI) / ((now - this.spinPrev.t) / 1e3);
      }
      this.spinPrev = { a2, t: now };
    } else {
      this.spinPrev = null;
    }
    const dt = this.spinT === null ? 0 : clamp(now - this.spinT, 0, 100);
    this.spinT = now;
    this.spin = speed === 0 ? 0 : this.spin + (rate - this.spin) * (1 - Math.exp(-dt / SPIN_SMOOTH_MS));
  }
};

// src/shared/camera-crop.ts
var NO_CROP = { x: 0, y: 0, zoom: 1 };
var CROP_ZOOM_MAX = 2;
function clampCrop(crop) {
  const num = (v, fallback) => typeof v === "number" && Number.isFinite(v) ? v : fallback;
  const clamp3 = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  return {
    x: clamp3(num(crop?.x, 0), -1, 1),
    y: clamp3(num(crop?.y, 0), -1, 1),
    zoom: clamp3(num(crop?.zoom, 1), 1, CROP_ZOOM_MAX)
  };
}
function cropBox(vw, vh, aspect, crop = NO_CROP) {
  const c = clampCrop(crop);
  const w = Math.min(vw, vh * aspect) / c.zoom;
  const h = w / aspect;
  return {
    // Mirrored: the view at the right of what you see (x = +1) is the left
    // of the source, so x runs the other way here. Don't "fix" the sign.
    x: (vw - w) / 2 * (1 - c.x),
    y: (vh - h) / 2 * (1 + c.y),
    w,
    h
  };
}

// src/renderer/shared/disc-gl.ts
function fullscreenSharpen(enlarged) {
  if (!(enlarged > 1)) return 0;
  return Math.min(1, (enlarged - 1) / 1.5);
}
function boxPx(view) {
  if (view.rect) return { w: view.rect.width * view.scale, h: view.rect.height * view.scale };
  const px = view.size * view.scale;
  return { w: px, h: px };
}
function shadowSize(view) {
  return view.rect ? Math.min(view.rect.width, view.rect.height) : view.size;
}
var NO_FRAME = [17 / 255, 17 / 255, 17 / 255];
var GRID_MAX = 8;
var GRID_SIGMA_MIN = 1.5;
var TAPS_MAX = 31;
var MASK_STEP = 32;
function discShadow(config, size, scale) {
  const s = config.shadow;
  if (!s.enabled || !(s.opacity > 0)) return null;
  const k = scale * Math.min(1, Math.max(0, size) / SIZE_MIN);
  return {
    sigma: s.blur * k / 2,
    offX: s.offsetX * k,
    offY: s.offsetY * k,
    opacity: s.opacity
  };
}
function shadowGrid(sigma) {
  let k = 1;
  while (k < GRID_MAX && sigma / (k * 2) >= GRID_SIGMA_MIN) k *= 2;
  const low = Math.sqrt(Math.max(sigma * sigma - k * k / 4, 0)) / k;
  const radius = Math.min(TAPS_MAX, Math.ceil(3 * low));
  const weights = new Float32Array(TAPS_MAX + 1);
  let sum = 0;
  for (let i = 0; i <= radius; i++) {
    weights[i] = low > 0 ? Math.exp(-(i * i) / (2 * low * low)) : i === 0 ? 1 : 0;
    sum += i === 0 ? weights[i] : 2 * weights[i];
  }
  for (let i = 0; i <= radius; i++) weights[i] /= sum;
  return { k, radius, weights };
}
function discReach(view) {
  const { w, h } = boxPx(view);
  const b = view.rect ? { left: -w / 2, top: -h / 2, right: w / 2, bottom: h / 2 } : deformBounds(view.config, view.deform, w);
  const sh = discShadow(view.config, shadowSize(view), view.scale);
  const pad = (sh ? Math.ceil(3 * sh.sigma) + GRID_MAX * 2 : 0) + 2;
  return {
    left: b.left - pad + Math.min(0, sh?.offX ?? 0),
    top: b.top - pad + Math.min(0, sh?.offY ?? 0),
    right: b.right + pad + Math.max(0, sh?.offX ?? 0),
    bottom: b.bottom + pad + Math.max(0, sh?.offY ?? 0)
  };
}
var VERT = `#version 300 es
  in vec2 aPos;
  void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;
var DISC = `#version 300 es
  precision highp float;
  uniform float uH;
  uniform vec2 uCentre;
  uniform vec2 uSize;      // the box, px: the disc's square or the rect
  uniform int uRect;       // 1: the fullscreen rect, its mask worked out here
  uniform float uRadius;   // the rect's opaque corners, px
  uniform float uFeather;  // the rect's soft edge, px: inset and blur
  uniform vec4 uWarp;      // cos, sin of the heading; the half towards it, the half away
  uniform float uAcross;
  uniform vec4 uCrop;      // the source's box (cropBox), in UV: u0, v0, du, dv
  uniform float uMirror;   // 1: flip it, as every webcam preview is
  uniform int uHasSource;
  uniform vec2 uTexel;     // one texel of the source, in UV
  uniform float uSharp;    // 0: as it comes; up to 1: the fullscreen sharpen
  uniform int uSeeThrough; // 1: the source's alpha is kept (premultiplied)
  uniform vec3 uFill;
  uniform sampler2D uMask;
  uniform sampler2D uSource;
  out vec4 o;
  // Abramowitz and Stegun 7.1.26: within 1.5e-7, far under a byte of alpha.
  float erf(float x) {
    float t = 1.0 / (1.0 + 0.3275911 * abs(x));
    float y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-x * x);
    return sign(x) * y;
  }
  void main() {
    vec2 p = vec2(gl_FragCoord.x, uH - gl_FragCoord.y) - uCentre;
    float a = p.x * uWarp.x + p.y * uWarp.y;
    float b = -p.x * uWarp.y + p.y * uWarp.x;
    a /= a >= 0.0 ? uWarp.z : uWarp.w;
    b /= uAcross;
    vec2 u = vec2(a * uWarp.x - b * uWarp.y, a * uWarp.y + b * uWarp.x) / uSize + 0.5;
    // Sampled everywhere, then cut to the box: never a return ahead of the
    // reads. The camera is mipmapped, and its level comes from how u changes
    // across each 2\xD72 block of pixels; a block straddling the box's edge with
    // half its pixels gone has no answer, and some GPUs then read a tiny mip,
    // the whole frame's average, in a hairline round the disc (Pip,
    // 2026-10-10: "small outlines on certain sizes").
    float inside = all(greaterThanEqual(u, vec2(0.0))) && all(lessThanEqual(u, vec2(1.0))) ? 1.0 : 0.0;
    float m;
    if (uRect == 1) {
      // The opaque rounded rect's signed distance, then the feather's Gaussian
      // (\u03C3 = feather / 2, as discMask's blur) across it; 1px of AA without one.
      vec2 q = abs(p) - (uSize * 0.5 - uFeather) + uRadius;
      float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
      m = uFeather > 0.0 ? 0.5 - 0.5 * erf(d / (uFeather * 0.70710678)) : clamp(0.5 - d, 0.0, 1.0);
      m *= inside;
    } else {
      m = texture(uMask, u).a * inside;
    }
    float x = mix(u.x, 1.0 - u.x, uMirror);
    vec2 su = vec2(uCrop.x + x * uCrop.z, uCrop.y + u.y * uCrop.w);
    vec4 src = texture(uSource, su);
    vec3 cam = src.rgb;
    // A see-through source is uploaded premultiplied, so its colour is already
    // scaled by its alpha and only the alpha is left to apply. Opaque, it's 1.
    float alpha = uHasSource == 1 && uSeeThrough == 1 ? src.a : 1.0;
    // Not across a see-through edge: the clear side reads as black, and the
    // sharpen would push the presenter's edge away from it.
    if (uSharp > 0.0 && alpha >= 1.0) {
      // Contrast-adaptive sharpening (after AMD's CAS) at the source's own texel
      // scale: each pixel is pushed away from its four neighbours, less where
      // they already span most of the range, so soft detail sharpens and hard
      // edges don't ring.
      vec3 n = texture(uSource, su - vec2(0.0, uTexel.y)).rgb;
      vec3 s = texture(uSource, su + vec2(0.0, uTexel.y)).rgb;
      vec3 e = texture(uSource, su + vec2(uTexel.x, 0.0)).rgb;
      vec3 w = texture(uSource, su - vec2(uTexel.x, 0.0)).rgb;
      vec3 lo = min(cam, min(min(n, s), min(e, w)));
      vec3 hi = max(cam, max(max(n, s), max(e, w)));
      vec3 amp = sqrt(clamp(min(lo, 1.0 - hi) / max(hi, vec3(1e-4)), 0.0, 1.0));
      vec3 k = -amp / mix(8.0, 5.0, uSharp);
      cam = clamp((cam + k * (n + s + e + w)) / (1.0 + 4.0 * k), 0.0, 1.0);
    }
    vec3 c = uHasSource == 1 ? cam : uFill;
    o = vec4(c * m, alpha * m);
  }`;
var DOWN = `#version 300 es
  precision highp float;
  uniform sampler2D uTex;
  uniform int uK;
  uniform ivec4 uBox;
  out vec4 o;
  void main() {
    ivec2 base = ivec2(gl_FragCoord.xy) * uK;
    float a = 0.0;
    for (int y = 0; y < ${GRID_MAX}; y++) {
      if (y >= uK) break;
      for (int x = 0; x < ${GRID_MAX}; x++) {
        if (x >= uK) break;
        ivec2 t = base + ivec2(x, y);
        if (t.x >= uBox.x && t.x < uBox.z && t.y >= uBox.y && t.y < uBox.w) a += texelFetch(uTex, t, 0).a;
      }
    }
    o = vec4(0.0, 0.0, 0.0, a / float(uK * uK));
  }`;
var BLUR = `#version 300 es
  precision highp float;
  uniform sampler2D uTex;
  uniform ivec2 uDir;
  uniform int uR;
  uniform float uW[${TAPS_MAX + 1}];
  uniform ivec4 uBox;
  out vec4 o;
  void main() {
    ivec2 c = ivec2(gl_FragCoord.xy);
    float a = 0.0;
    for (int k = -${TAPS_MAX}; k <= ${TAPS_MAX}; k++) {
      if (k < -uR || k > uR) continue;
      ivec2 t = c + uDir * k;
      if (t.x >= uBox.x && t.x < uBox.z && t.y >= uBox.y && t.y < uBox.w)
        a += texelFetch(uTex, t, 0).a * uW[k < 0 ? -k : k];
    }
    o = vec4(0.0, 0.0, 0.0, a);
  }`;
var FINAL = `#version 300 es
  precision highp float;
  uniform sampler2D uDisc;
  uniform sampler2D uShadow;
  uniform int uHasShadow;
  uniform float uK;
  uniform vec2 uOff;       // GL px, y up
  uniform float uOpacity;
  uniform vec4 uGridBox;   // the grid's box, half a texel in, for the bilinear read
  uniform float uPad;      // the passes' margin round the canvas, px
  out vec4 o;
  void main() {
    vec2 q = gl_FragCoord.xy + uPad;
    vec4 disc = texelFetch(uDisc, ivec2(q), 0);
    if (uHasShadow == 0) { o = disc; return; }
    vec2 t = (q - uOff) / uK;
    float a = 0.0;
    if (t.x >= uGridBox.x && t.x <= uGridBox.z && t.y >= uGridBox.y && t.y <= uGridBox.w)
      a = texture(uShadow, t / vec2(textureSize(uShadow, 0))).a;
    o = disc + vec4(0.0, 0.0, 0.0, uOpacity * a) * (1.0 - disc.a);
  }`;
var DiscGl = class {
  constructor(canvas) {
    this.canvas = canvas;
    this.init();
    canvas.addEventListener("webglcontextlost", (e) => {
      if (!this.released) e.preventDefault();
      this.g = null;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      if (!this.released) this.init();
    });
  }
  g = null;
  maskKey = "";
  maskCanvas = document.createElement("canvas");
  /** The box last drawn, GL px, and the canvas size it was drawn at: only that is cleared next time. */
  last = null;
  released = false;
  get ok() {
    return this.g !== null;
  }
  init() {
    this.maskKey = "";
    this.last = null;
    const gl = this.canvas.getContext("webgl2", {
      premultipliedAlpha: true,
      antialias: false,
      preserveDrawingBuffer: true
    });
    if (!gl || gl.isContextLost()) {
      this.g = null;
      return;
    }
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const shader = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      return s;
    };
    const program = (src, names) => {
      const prog = gl.createProgram();
      gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, src));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
        throw new Error(gl.getProgramInfoLog(prog) ?? "link");
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const loc = gl.getAttribLocation(prog, "aPos");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      return {
        prog,
        vao,
        u: Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(prog, n)]))
      };
    };
    const texture = (min = gl.LINEAR) => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return tex;
    };
    const target = () => ({ tex: texture(), fb: gl.createFramebuffer(), w: 0, h: 0 });
    this.g = {
      gl,
      disc: program(DISC, [
        "uH",
        "uCentre",
        "uSize",
        "uRect",
        "uRadius",
        "uFeather",
        "uWarp",
        "uAcross",
        "uCrop",
        "uMirror",
        "uHasSource",
        "uTexel",
        "uSharp",
        "uSeeThrough",
        "uFill",
        "uMask",
        "uSource"
      ]),
      down: program(DOWN, ["uTex", "uK", "uBox"]),
      blur: program(BLUR, ["uTex", "uDir", "uR", "uW", "uBox"]),
      final: program(FINAL, [
        "uDisc",
        "uShadow",
        "uHasShadow",
        "uK",
        "uOff",
        "uOpacity",
        "uGridBox",
        "uPad"
      ]),
      discT: target(),
      gridA: target(),
      gridB: target(),
      source: texture(gl.LINEAR_MIPMAP_LINEAR),
      mask: texture()
    };
  }
  size(t, w, h) {
    const gl = this.g.gl;
    if (t.w === w && t.h === h) return;
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
    t.w = w;
    t.h = h;
  }
  /** The shape's mask, at `px` canvas px rounded up to MASK_STEP — rebuilt only when that or the shape changes. */
  uploadMask(config, px) {
    const s = Math.max(MASK_STEP, Math.ceil(px / MASK_STEP) * MASK_STEP);
    const key = `${s}|${config.cornerRadius}|${config.feather}`;
    if (key === this.maskKey) return;
    this.maskKey = key;
    const c = this.maskCanvas;
    c.width = s;
    c.height = s;
    const ctx = c.getContext("2d");
    const { feather, side, radius, blur } = discMask(config, s);
    ctx.clearRect(0, 0, s, s);
    ctx.filter = feather > 0 ? `blur(${blur}px)` : "none";
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.roundRect(feather, feather, side, side, radius);
    ctx.fill();
    const gl = this.g.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.g.mask);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  }
  /** Give the context and its textures back now, rather than whenever the canvas is collected. */
  release() {
    const g = this.g;
    this.g = null;
    this.released = true;
    g?.gl.getExtension("WEBGL_lose_context")?.loseContext();
    this.canvas.width = 0;
    this.canvas.height = 0;
  }
  /** Clear the canvas to nothing. */
  clear() {
    const g = this.g;
    if (!g) return;
    const gl = g.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.last = null;
  }
  /** Draw the disc. Everything else on the canvas is cleared. */
  render(view) {
    const g = this.g;
    if (!g) return;
    const { gl } = g;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const { w: pw, h: ph } = boxPx(view);
    const px = Math.min(pw, ph);
    if (!(px >= 0.5) || W === 0 || H === 0) {
      this.clear();
      return;
    }
    const cx = view.cx * view.scale;
    const cy = view.cy * view.scale;
    const reach = discReach(view);
    const yTop = Math.max(0, Math.floor(cy + reach.top));
    const yBot = Math.min(H, Math.ceil(cy + reach.bottom));
    const box = [
      Math.max(0, Math.floor(cx + reach.left)),
      H - yBot,
      Math.min(W, Math.ceil(cx + reach.right)),
      H - yTop
    ];
    const lastBox = this.last && this.last.w === W && this.last.h === H ? this.last.box : null;
    if (box[2] <= box[0] || box[3] <= box[1]) {
      this.clear();
      return;
    }
    const sh = discShadow(view.config, shadowSize(view), view.scale);
    const pad = sh ? Math.ceil(Math.max(Math.abs(sh.offX), Math.abs(sh.offY)) + 3 * sh.sigma) + GRID_MAX * 2 : 0;
    const PW = W + 2 * pad;
    const PH = H + 2 * pad;
    const pTop = Math.max(0, Math.floor(cy + reach.top) + pad);
    const pBot = Math.min(PH, Math.ceil(cy + reach.bottom) + pad);
    const pbox = [
      Math.max(0, Math.floor(cx + reach.left) + pad),
      PH - pBot,
      Math.min(PW, Math.ceil(cx + reach.right) + pad),
      PH - pTop
    ];
    this.size(g.discT, PW, PH);
    if (!view.rect) this.uploadMask(view.config, px);
    const src = view.source;
    const image = src?.image;
    const iw = image instanceof HTMLVideoElement ? image.videoWidth : image?.width ?? 0;
    const ih = image instanceof HTMLVideoElement ? image.videoHeight : image?.height ?? 0;
    const hasSource = !!image && iw > 0 && ih > 0;
    const seeThrough = hasSource && src.seeThrough === true;
    if (hasSource) {
      gl.bindTexture(gl.TEXTURE_2D, g.source);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, seeThrough);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    const aspect = pw / ph;
    const cut = cropBox(iw, ih, aspect, src?.cropped ? NO_CROP : src?.crop);
    const crop = !hasSource ? [0, 0, 1, 1] : [cut.x / iw, cut.y / ih, cut.w / iw, cut.h / ih];
    gl.disable(gl.BLEND);
    gl.enable(gl.SCISSOR_TEST);
    const flat = view.rect || isIdentity(view.deform);
    const h = halvesFor(flat ? { angle: 0, stretch: 1, lean: 0 } : view.deform);
    const angle = flat ? 0 : view.deform.angle || 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.discT.fb);
    gl.viewport(0, 0, PW, PH);
    gl.scissor(pbox[0], pbox[1], pbox[2] - pbox[0], pbox[3] - pbox[1]);
    const d = g.disc;
    gl.useProgram(d.prog);
    gl.bindVertexArray(d.vao);
    gl.uniform1f(d.u.uH, PH);
    gl.uniform2f(d.u.uCentre, cx + pad, cy + pad);
    gl.uniform2f(d.u.uSize, pw, ph);
    gl.uniform1i(d.u.uRect, view.rect ? 1 : 0);
    if (view.rect) {
      const feather = Math.max(0, Math.min(view.rect.feather * view.scale, px / 2));
      gl.uniform1f(d.u.uFeather, feather);
      gl.uniform1f(
        d.u.uRadius,
        Math.max(0, Math.min(view.rect.radius * view.scale, px / 2 - feather))
      );
    }
    gl.uniform4f(d.u.uWarp, Math.cos(angle), Math.sin(angle), h.pos, h.neg);
    gl.uniform1f(d.u.uAcross, h.across);
    gl.uniform4f(d.u.uCrop, crop[0], crop[1], crop[2], crop[3]);
    gl.uniform1f(d.u.uMirror, src && !src.cropped ? 1 : 0);
    gl.uniform1i(d.u.uHasSource, hasSource ? 1 : 0);
    gl.uniform2f(d.u.uTexel, 1 / Math.max(1, iw), 1 / Math.max(1, ih));
    gl.uniform1f(d.u.uSharp, view.rect && hasSource ? fullscreenSharpen(pw / cut.w) : 0);
    gl.uniform1i(d.u.uSeeThrough, seeThrough ? 1 : 0);
    const fill = view.fill ?? NO_FRAME;
    gl.uniform3f(d.u.uFill, fill[0], fill[1], fill[2]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, g.mask);
    gl.uniform1i(d.u.uMask, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, g.source);
    gl.uniform1i(d.u.uSource, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    let k = 1;
    let grid = [0, 0, 0, 0];
    if (sh) {
      const s = shadowGrid(sh.sigma);
      k = s.k;
      const gw = Math.ceil(PW / k);
      const gh = Math.ceil(PH / k);
      this.size(g.gridA, gw, gh);
      this.size(g.gridB, gw, gh);
      grid = [
        Math.floor(pbox[0] / k),
        Math.floor(pbox[1] / k),
        Math.ceil(pbox[2] / k),
        Math.ceil(pbox[3] / k)
      ];
      gl.viewport(0, 0, gw, gh);
      gl.scissor(grid[0], grid[1], grid[2] - grid[0], grid[3] - grid[1]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, g.gridA.fb);
      gl.useProgram(g.down.prog);
      gl.bindVertexArray(g.down.vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, g.discT.tex);
      gl.uniform1i(g.down.u.uTex, 0);
      gl.uniform1i(g.down.u.uK, k);
      gl.uniform4i(g.down.u.uBox, ...pbox);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(g.blur.prog);
      gl.bindVertexArray(g.blur.vao);
      gl.uniform1i(g.blur.u.uTex, 0);
      gl.uniform1i(g.blur.u.uR, s.radius);
      gl.uniform1fv(g.blur.u.uW, s.weights);
      gl.uniform4i(g.blur.u.uBox, ...grid);
      const passes = [
        [g.gridA, g.gridB, [1, 0]],
        [g.gridB, g.gridA, [0, 1]]
      ];
      for (const [from, to, dir] of passes) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
        gl.bindTexture(gl.TEXTURE_2D, from.tex);
        gl.uniform2i(g.blur.u.uDir, dir[0], dir[1]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    if (lastBox)
      gl.scissor(lastBox[0], lastBox[1], lastBox[2] - lastBox[0], lastBox[3] - lastBox[1]);
    else gl.disable(gl.SCISSOR_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(box[0], box[1], box[2] - box[0], box[3] - box[1]);
    const f = g.final;
    gl.useProgram(f.prog);
    gl.bindVertexArray(f.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, g.discT.tex);
    gl.uniform1i(f.u.uDisc, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, g.gridA.tex);
    gl.uniform1i(f.u.uShadow, 1);
    gl.uniform1i(f.u.uHasShadow, sh ? 1 : 0);
    gl.uniform1f(f.u.uK, k);
    gl.uniform2f(f.u.uOff, sh?.offX ?? 0, -(sh?.offY ?? 0));
    gl.uniform1f(f.u.uOpacity, sh?.opacity ?? 0);
    gl.uniform4f(f.u.uGridBox, grid[0] + 0.5, grid[1] + 0.5, grid[2] - 0.5, grid[3] - 0.5);
    gl.uniform1f(f.u.uPad, pad);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    this.last = { box, w: W, h: H };
  }
};

// src/main/bubble-skim.ts
var SKIM_TUNING = Object.freeze({
  maxDist: 1600,
  // 2 on the tuning page; 1 so a short shot is one skim and a slide.
  skimsMin: 1,
  skimsMax: 6,
  hopDecay: 0.62,
  // Was a share of the whole shot (8%), which left the slide 2–3× the little
  // hops before it — a glide of its own (Pip, 2026-10-10: "no longer stops
  // after all the little skims, it then has one final glide").
  lastSlide: 0.8,
  stopKeep: 0.45,
  runOut: 2,
  runOutDecay: 0.8,
  hopJitter: 0.18,
  bankKeep: 0.8,
  sizeWeighting: 0.35,
  skimSizeWeighting: 0.5,
  reducedSlide: 0.35,
  // 0.42 on the tuning page; Pip, 2026-10-06: the flight "isn't fast enough".
  // A third quicker over the same path: a full-power shot at the default Slide
  // amount (0.7) flies 2.3s, not 3.5s; 2.8s, not 4.2s, at the maximum.
  tempo: 0.28
});
var PULL = Object.freeze({
  /** Let go within this of where you pressed, px, and nothing happens. Also
   *  where the preview starts, so it is the wait before the stones show: 14 on
   *  the tuning page, cut to 6 (Pip, 2026-10-06, "preview doesn't appear
   *  instantly"). Still clear of a click's wobble. */
  dead: 6,
  /** How far you pull for a full-power shot, px. */
  max: 220,
  /** How power rises with the pull: above 1, fine control over short shots. */
  curve: 1.4
});
var JUMP = 0.32;
var JUMP_HOP = 300;
var JUMP_FLOOR = 0.3;
var MIN_HOP_SHARE = 0.8;
var MARCH_STEP = 2;
var PROBE_EPS2 = 0.5;
var clamp2 = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
function pullFrom(press, pointer) {
  const px = press.x - pointer.x;
  const py = press.y - pointer.y;
  const length = Math.hypot(px, py);
  const live = length > PULL.dead;
  const f = clamp2((length - PULL.dead) / (PULL.max - PULL.dead), 0, 1);
  return {
    live,
    dir: live ? { x: px / length, y: py / length } : { x: 0, y: 0 },
    power: f ** PULL.curve,
    length
  };
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function skimSeed() {
  return Math.floor(Math.random() * 4294967296);
}
function wallAhead(p, axis, delta, size, world, held) {
  const X = axis === "x";
  const dir = Math.sign(delta);
  const before = X ? p.x : p.y;
  const after = before + delta;
  const lead = (v) => dir > 0 ? v + size : v;
  const other = X ? p.y + size / 2 : p.x + size / 2;
  let wall = null;
  let kind = "screen";
  const probe = lead(before) - dir * PROBE_EPS2;
  const span = coveredSpans(world.displays, axis, other).find(
    ([lo, hi]) => probe >= lo && probe <= hi
  );
  if (span) {
    const edge = dir > 0 ? span[1] : span[0];
    if ((lead(after) - edge) * dir > 0) wall = edge;
  }
  if (held && world.area) {
    const a = world.area;
    const edge = X ? dir > 0 ? a.x + a.width : a.x : dir > 0 ? a.y + a.height : a.y;
    if ((lead(after) - edge) * dir > 0 && (wall === null || (edge - wall) * dir < 0)) {
      wall = edge;
      kind = "area";
    }
  }
  return wall === null ? null : { wall, kind, over: (lead(after) - wall) * dir, after };
}
function skimPower(power, size, weighting) {
  if (!(size > 0)) return clamp2(power, 0, 1);
  return clamp2(power * Math.max(1, SIZE_MAX / size) ** weighting, 0, 1);
}
function planSkim(o) {
  const t = o.tuning ?? SKIM_TUNING;
  const { size, world, reducedMotion } = o;
  const k = slideScale(o.amount, size, t.sizeWeighting) * (reducedMotion ? t.reducedSlide : 1);
  const ideal = Math.max(0, t.maxDist * (o.reach ?? 1) * o.power * k);
  const roll = rng(o.seed ?? 0);
  const spread = () => o.seed === void 0 ? 0 : roll() * 2 - 1;
  const p = skimPower(o.power, size, t.skimSizeWeighting);
  const base = t.skimsMin + (t.skimsMax - t.skimsMin) * p;
  const n = reducedMotion ? 0 : Math.max(1, Math.round(base + spread() * 0.75 * Math.min(1, 2 * p)));
  const m = n === 0 ? 0 : Math.round((t.runOut + (spread() > 0 ? 1 : 0)) * p ** 2);
  const weights = [];
  for (let i = 0; i < n; i++) weights.push(t.hopDecay ** i * (1 + t.hopJitter * spread()));
  for (let j = 0; j < m; j++)
    weights.push(
      t.hopDecay ** (n - 1) * t.runOutDecay ** (j + 1) * (1 + t.hopJitter * spread())
    );
  for (let i = 1; i < weights.length; i++)
    weights[i] = Math.min(weights[i], weights[i - 1] * 0.95);
  const kLargest = slideScale(o.amount, SIZE_MAX, t.sizeWeighting) * (reducedMotion ? t.reducedSlide : 1);
  const shrink = Math.min(1, size / SIZE_MAX);
  const minHop = MIN_HOP_SHARE * fullShotLastHop(t, kLargest) * shrink;
  const firstHopFloor = Math.max(minHop, JUMP_HOP * JUMP_FLOOR * shrink);
  const fit = (kept2) => {
    let sumK = 0;
    for (let i = 0; i < kept2; i++) sumK += weights[i];
    const total2 = ideal / (1 + t.lastSlide * weights[kept2 - 1] / sumK);
    return (i) => total2 * weights[i] / sumK;
  };
  let kept = weights.length;
  for (; kept > 0; kept--) {
    const hop = fit(kept);
    if (hop(0) >= firstHopFloor && (kept === 1 || hop(kept - 1) >= minHop)) break;
  }
  const bounds = [];
  if (kept > 0) {
    const hop = fit(kept);
    let acc = 0;
    for (let i = 0; i < kept; i++) bounds.push(acc += hop(i));
  }
  const main = Math.min(n, bounds.length);
  let x = o.start.x;
  let y = o.start.y;
  let ux = o.dir.x;
  let uy = o.dir.y;
  let u = 0;
  let s = 0;
  let scale = 1;
  let held = false;
  const pts = [{ x, y, s: 0 }];
  const banks = [];
  const skimAt2 = [];
  let b = 0;
  let stopped = null;
  while (u < ideal - 1e-9 && pts.length < 2e4) {
    const stepIdeal = Math.min(MARCH_STEP / scale, ideal - u);
    const step = stepIdeal * scale;
    if (world.area) {
      const a = world.area;
      const cx2 = x + size / 2;
      const cy2 = y + size / 2;
      held = cx2 >= a.x && cx2 <= a.x + a.width && cy2 >= a.y && cy2 <= a.y + a.height;
    }
    let hit = null;
    for (const axis of ["x", "y"]) {
      const d = (axis === "x" ? ux : uy) * step;
      if (d === 0) continue;
      const w = wallAhead({ x, y }, axis, d, size, world, held);
      let next = (axis === "x" ? x : y) + d;
      if (w) {
        const over = Math.min(w.over, Math.abs(d));
        if (reducedMotion) {
          next = w.after - Math.sign(d) * over;
          stopped = "wall";
        } else {
          next = w.after - Math.sign(d) * over * 2;
          if (axis === "x") ux = -ux;
          else uy = -uy;
        }
        hit ??= { kind: w.kind, nx: 0, ny: 0, wx: 0, wy: 0 };
        hit.kind = w.kind;
        if (axis === "x") [hit.nx, hit.wx] = [Math.sign(d), w.wall];
        else [hit.ny, hit.wy] = [Math.sign(d), w.wall];
      }
      if (axis === "x") x = next;
      else y = next;
    }
    const cx = x + size / 2;
    const cy = y + size / 2;
    const disp = nearestDisplay(world.displays, cx, cy);
    if (disp) {
      const inX = clamp2(cx, disp.x, disp.x + disp.width);
      const inY = clamp2(cy, disp.y, disp.y + disp.height);
      if (inX !== cx || inY !== cy) {
        x += inX - cx;
        y += inY - cy;
        stopped = "edge";
      }
    }
    u += stepIdeal;
    s += step;
    while (b < bounds.length && bounds[b] <= u + 1e-9) {
      skimAt2.push(s - (u - bounds[b]) * scale);
      b++;
    }
    pts.push({ x, y, s });
    if (hit && !reducedMotion) {
      banks.push({ x, y, s, ...hit });
      scale *= t.bankKeep;
    }
    if (stopped) break;
  }
  const total = s;
  const phases = [];
  let t0 = 0;
  let from = 0;
  let lastSpeed = 0;
  for (const at of skimAt2) {
    const len = at - from;
    if (len <= 0.01) continue;
    const dur = t.tempo * Math.sqrt(len / 400);
    phases.push({ kind: "hop", s0: from, s1: at, t0, t1: t0 + dur });
    lastSpeed = len / dur;
    t0 += dur;
    from = at;
  }
  const slide = total - from;
  if (slide > 0.01) {
    const v0 = lastSpeed || slide / (t.tempo * Math.sqrt(slide / 400)) * 1.4;
    const dur = 2 * slide / v0;
    phases.push({ kind: "slide", s0: from, s1: total, t0, t1: t0 + dur, v0 });
    t0 += dur;
  }
  const end = pts[pts.length - 1];
  const runOutAt = main > 0 && skimAt2.length >= main ? skimAt2[main - 1] : 0;
  return {
    curve: curveFor(Math.min(runOutAt, total), total, t0, reducedMotion ? 0 : t.stopKeep),
    pts,
    banks,
    skims: skimAt2.filter((a) => a < total + 1e-6),
    total,
    phases,
    duration: t0,
    rest: { x: end.x, y: end.y },
    size,
    stopped
  };
}
function fullShotLastHop(t, k) {
  let sum = 0;
  for (let i = 0; i < t.skimsMax; i++) sum += t.hopDecay ** i;
  const top = t.hopDecay ** (t.skimsMax - 1);
  let last = top;
  for (let j = 0; j < t.runOut; j++) {
    last = top * t.runOutDecay ** (j + 1);
    sum += last;
  }
  return t.maxDist * k * last / (sum + t.lastSlide * last);
}
function pointAt(plan, s) {
  const pts = plan.pts;
  if (s <= 0) return { x: pts[0].x, y: pts[0].y };
  if (s >= plan.total) return { x: plan.rest.x, y: plan.rest.y };
  let lo = 0;
  let hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = lo + hi >> 1;
    if (pts[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const f = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}
function curveFor(h, total, duration, keep) {
  const slide = total - h;
  if (!(duration > 0) || !(total > 0) || h <= 0.01 || slide <= 0.01 || !(keep > 0 && keep < 1)) {
    const v02 = duration > 0 ? 2 * total / duration : 0;
    return { h: total, th: duration, v0: v02, v1: 0, a1: duration > 0 ? v02 / duration : 0, a2: 0 };
  }
  const v0 = (2 * h / (1 + keep) + 2 * slide / keep) / duration;
  const v1 = keep * v0;
  const th = 2 * h / (v0 + v1);
  return { h, th, v0, v1, a1: (v0 - v1) / th, a2: v1 / (duration - th) };
}
function distanceAt(plan, time) {
  const c = plan.curve;
  if (time <= c.th) return Math.min(c.h, c.v0 * time - 0.5 * c.a1 * time * time);
  const tau = Math.min(time, plan.duration) - c.th;
  return Math.min(plan.total, c.h + c.v1 * tau - 0.5 * c.a2 * tau * tau);
}
function brake(v, a, d) {
  if (a <= 1e-9) return v > 0 ? d / v : 0;
  return (v - Math.sqrt(Math.max(0, v * v - 2 * a * d))) / a;
}
function skimAt(plan, time, reducedMotion = false) {
  if (!(time < plan.duration)) return { ...plan.rest, s: plan.total, lift: 0, done: true };
  const s = clamp2(distanceAt(plan, Math.max(0, time)), 0, plan.total);
  let lift = 0;
  if (!reducedMotion) {
    const hop = plan.phases.find((p) => p.kind === "hop" && s >= p.s0 && s <= p.s1);
    if (hop) {
      const q = (s - hop.s0) / Math.max(1e-6, hop.s1 - hop.s0);
      const peak = JUMP * clamp2((hop.s1 - hop.s0) / JUMP_HOP, JUMP_FLOOR, 1);
      lift = peak * 4 * q * (1 - q);
    }
  }
  return { ...pointAt(plan, s), s, lift, done: false };
}
function timeAt(plan, s) {
  if (!(plan.total > 0)) return 0;
  const c = plan.curve;
  const d = clamp2(s, 0, plan.total);
  if (d <= c.h) return Math.min(c.th, brake(c.v0, c.a1, d));
  return Math.min(plan.duration, c.th + brake(c.v1, c.a2, d - c.h));
}
var CAPSULE_MAX = 160;
function stoneMarks(plan) {
  const half = plan.size / 2;
  return [half * 0.9, ...plan.skims.filter((s) => s < plan.total - half), plan.total - half];
}
var LEAN_DEPTH = 1.5;
function bankLean(plan, s) {
  const half = plan.size / 2;
  const out = { x: 0, y: 0 };
  if (!(half > 0) || !plan.banks.length) return out;
  const p = pointAt(plan, s);
  const r = stoneRadius(plan, s);
  const X = LEAN_DEPTH * half;
  const walls = /* @__PURE__ */ new Map();
  for (const b of plan.banks) {
    const room = half - stoneRadius(plan, b.s);
    for (const [axis, n, at] of [
      ["x", b.nx, b.wx],
      ["y", b.ny, b.wy]
    ]) {
      if (!n) continue;
      const key = `${axis}${n}${at}`;
      const had = walls.get(key);
      if (!had || room > had.room) walls.set(key, { axis, n, at, room });
    }
  }
  for (const { axis, n, at, room } of walls.values()) {
    const x = Math.max(0, (at - (p[axis] + half)) * n - half);
    if (x >= X || !(room > 0)) continue;
    const k = Math.min(room * (1 - x / X) ** 2, x + half - r);
    out[axis] += Math.max(0, k) * n;
  }
  return out;
}
function lens(size, len, t) {
  const fat = size * Math.min(0.24, 0.07 + len / size * 0.08);
  return fat / 2 * Math.sin(Math.PI * clamp2(t, 0, 1)) ** 0.7;
}
function stoneRadius(plan, s) {
  const marks = stoneMarks(plan);
  for (let i = 1; i < marks.length; i++) {
    const [a, b] = [marks[i - 1], marks[i]];
    if (s >= a && s <= b) return lens(plan.size, b - a, (s - a) / Math.max(1, b - a));
  }
  return 0;
}
function stoneCapsules(plan, s0 = 0, from = 1, to = Infinity, landing = true) {
  const size = plan.size;
  const half = size / 2;
  const marks = stoneMarks(plan);
  const out = [];
  for (let i = Math.max(1, from); i < Math.min(marks.length, to); i++) {
    const a = marks[i - 1];
    const b = marks[i];
    const start = Math.max(s0, a);
    if (start >= b) continue;
    const rad = (s) => lens(size, b - a, (s - a) / Math.max(1, b - a));
    const n = clamp2(Math.ceil((b - start) / 8), 2, 16);
    const at = [];
    for (let j = 0; j <= n; j++) at.push(start + (b - start) * j / n);
    for (const k of plan.banks)
      for (const d of [-1.2, -0.4, 0, 0.4, 1.2]) {
        const s = k.s + d * half;
        if (s > start && s < b) at.push(s);
      }
    at.sort((p, q) => p - q);
    let prev = null;
    for (const s of at) {
      const p = pointAt(plan, s);
      const r = rad(s);
      const lean = bankLean(plan, s);
      const cur = { x: p.x + half + lean.x, y: p.y + half + lean.y, r };
      if (prev)
        out.push({
          ax: prev.x,
          ay: prev.y,
          bx: cur.x,
          by: cur.y,
          ra: prev.r,
          rb: cur.r,
          group: i
        });
      prev = cur;
    }
  }
  const kept = out.slice(0, landing ? CAPSULE_MAX - 1 : CAPSULE_MAX);
  if (landing) {
    const cx = plan.rest.x + half;
    const cy = plan.rest.y + half;
    kept.push({ ax: cx, ay: cy, bx: cx, by: cy, ra: half - 2, rb: half - 2, group: 0 });
  }
  return kept;
}
function skimLanding(plan) {
  const half = plan.size / 2;
  return { x: plan.rest.x + half, y: plan.rest.y + half, half: half - 2 };
}
function skimCornerK(cornerRadius) {
  return Math.min(1, Math.max(0, cornerRadius / 50));
}

// src/renderer/shared/skim-sdf.ts
var GOO_S = 7;
var SOFT_S = 3;
var HALO_S = 6;
var PAD = 3 * GOO_S + 3 * HALO_S + 4;
var ALPHA = 0.18;
var HALO_A = 0.28;
var VERT2 = `#version 300 es
  in vec2 aPos;
  void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;
var COMMON = `#version 300 es
  precision highp float;
  // The normal CDF, by the logistic approximation (within 0.01).
  float phi(float x) { return 1.0 / (1.0 + exp(-1.702 * x)); }
`;
var FIELD = `${COMMON}
  uniform float uH;
  uniform vec2 uOrigin;
  uniform int uN;
  uniform vec4 uSeg[${CAPSULE_MAX}];
  uniform vec3 uRad[${CAPSULE_MAX}];
  uniform int uRings;
  uniform vec4 uRing[8];
  uniform vec4 uLanding;       // centre, half-size; z <= 0 for none
  uniform float uCornerK;      // the bubble's corner radius over its half-size: 1 a circle, 0 a square
  uniform float uS;
  uniform sampler2D uCache;
  uniform int uUseCache;
  uniform int uCacheOut;
  out vec4 o;
  float band(float x, float h) { return phi((h - x) / uS) - phi((-h - x) / uS); }
  // A rounded square of half-size h, its corners in the bubble's own proportion,
  // so the landing marker and the rings take the bubble's shape (Pip: a circle
  // "doesn't match the bubble if the bubble changes shape").
  float sdShape(vec2 p, float h) {
    float r = h * uCornerK;
    vec2 q = abs(p) - h + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
  void main() {
    vec2 p = vec2(gl_FragCoord.x, uH - gl_FragCoord.y) + uOrigin;
    float F = 0.0;
    float gmax = 0.0;
    float group = -1.0;
    for (int i = 0; i < ${CAPSULE_MAX}; i++) {
      if (i >= uN) break;
      vec3 r = uRad[i];
      if (r.z != group) {
        F += gmax;
        gmax = 0.0;
        group = r.z;
      }
      vec2 a = uSeg[i].xy;
      vec2 ba = uSeg[i].zw - a;
      float L = dot(ba, ba);
      float t = L > 0.0 ? clamp(dot(p - a, ba) / L, 0.0, 1.0) : 0.0;
      gmax = max(gmax, band(length(p - (a + t * ba)), mix(r.x, r.y, t)));
    }
    F += gmax;
    for (int i = 0; i < 8; i++) {
      if (i >= uRings) break;
      vec4 g = uRing[i];
      F += band(abs(sdShape(p - g.xy, g.z)), g.w * 0.5);
    }
    if (uLanding.z > 0.0) F += phi(-sdShape(p - uLanding.xy, uLanding.z) / uS);
    if (uUseCache == 1) {
      vec2 c = texelFetch(uCache, ivec2(gl_FragCoord.xy), 0).rg;
      F += c.r + c.g / 255.0;
    }
    if (uCacheOut == 1) {
      // Packed into two 8-bit channels: the threshold's \xD722 would band 8 bits.
      float v = clamp(F, 0.0, 0.9999) * 255.0;
      o = vec4(floor(v) / 255.0, fract(v), 0.0, 1.0);
      return;
    }
    o = vec4(clamp(22.0 * F - 9.0, 0.0, 1.0), 0.0, 0.0, 1.0);
  }`;
var gauss = (s) => `exp(-float(i * i) / (2.0 * ${s.toFixed(2)} * ${s.toFixed(2)}))`;
var BLUR_H = `${COMMON}
  uniform sampler2D uTex;
  out vec4 o;
  void main() {
    ivec2 c = ivec2(gl_FragCoord.xy);
    ivec2 size = textureSize(uTex, 0);
    float a = 0.0, b = 0.0, wa = 0.0, wb = 0.0;
    for (int i = -18; i <= 18; i++) {
      float v = texelFetch(uTex, ivec2(clamp(c.x + i, 0, size.x - 1), c.y), 0).r;
      float fa = ${gauss(SOFT_S)};
      float fb = ${gauss(HALO_S)};
      a += v * fa; wa += fa;
      b += v * fb; wb += fb;
    }
    o = vec4(a / wa, b / wb, 0.0, 1.0);
  }`;
var BLUR_V = `${COMMON}
  uniform sampler2D uTex;
  uniform float uScale;
  uniform float uH;
  uniform float uAlpha;
  out vec4 o;
  void main() {
    vec2 size = vec2(textureSize(uTex, 0));
    vec2 q = vec2(gl_FragCoord.x, gl_FragCoord.y - (uH - size.y * uScale)) / uScale;
    float a = 0.0, b = 0.0, wa = 0.0, wb = 0.0;
    for (int i = -18; i <= 18; i++) {
      vec2 s = texture(uTex, (q + vec2(0.0, float(i))) / size).rg;
      float fa = ${gauss(SOFT_S)};
      float fb = ${gauss(HALO_S)};
      a += s.r * fa; wa += fa;
      b += s.g * fb; wb += fb;
    }
    float cov = a / wa;
    // uAlpha fades the whole mark (a landing marker going out); the halo fades with it.
    float fade = uAlpha / ${ALPHA.toFixed(2)};
    float halo = ${HALO_A.toFixed(2)} * (b / wb) * (1.0 - cov) * fade;
    o = vec4(vec3(242.0, 241.0, 236.0) / 255.0 * cov * uAlpha, cov * uAlpha + halo);
  }`;
var SkimSdf = class {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", {
      premultipliedAlpha: true,
      antialias: false,
      preserveDrawingBuffer: true
    });
    this.gl = gl;
    this.ok = !!gl;
    if (!gl) return;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const shader = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      return s;
    };
    const program = (src, names) => {
      const prog = gl.createProgram();
      gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT2));
      gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, src));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
        throw new Error(gl.getProgramInfoLog(prog) ?? "link");
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const loc = gl.getAttribLocation(prog, "aPos");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      return {
        prog,
        vao,
        u: Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(prog, n)]))
      };
    };
    const target = () => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return { tex, fb: gl.createFramebuffer(), w: 0, h: 0 };
    };
    this.field = program(FIELD, [
      "uH",
      "uOrigin",
      "uN",
      "uSeg",
      "uRad",
      "uRings",
      "uRing",
      "uLanding",
      "uCornerK",
      "uS",
      "uCache",
      "uUseCache",
      "uCacheOut"
    ]);
    this.blurH = program(BLUR_H, ["uTex"]);
    this.blurV = program(BLUR_V, ["uTex", "uScale", "uH", "uAlpha"]);
    this.goo = target();
    this.soft = target();
    this.cache = target();
  }
  ok;
  gl;
  field;
  blurH;
  blurV;
  goo;
  soft;
  cache;
  cacheBox = null;
  seg = new Float32Array(CAPSULE_MAX * 4);
  rad = new Float32Array(CAPSULE_MAX * 3);
  ring = new Float32Array(32);
  size(t, w, h) {
    const gl = this.gl;
    if (t.w === w && t.h === h) return;
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
    t.w = w;
    t.h = h;
    if (t === this.cache) this.cacheBox = null;
  }
  /** Clear the canvas to nothing. */
  clear() {
    const gl = this.gl;
    if (!gl) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  /** Drop the cached stones (a new shot, or a resize). */
  dropCache() {
    this.cacheBox = null;
  }
  /**
   * Draw capsules and rings at the global DIP coordinates they carry. With
   * `useCache`, the cached stones are added in first; with `toCache`, the shapes'
   * raw field is written to the cache instead and nothing is drawn.
   */
  draw(view, capsules, rings, opts = {}) {
    const gl = this.gl;
    if (!gl) return;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const cw = Math.max(1, Math.round(view.width));
    const ch = Math.max(1, Math.round(view.height));
    if (!opts.toCache) this.clear();
    const list = capsules.slice(0, CAPSULE_MAX);
    const live = rings.slice(0, 8);
    const cached = opts.useCache ? this.cacheBox : null;
    const landing = opts.landing ?? null;
    if (!list.length && !live.length && !cached && !landing) {
      if (opts.toCache) this.cacheBox = null;
      return;
    }
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const grow = (x, y, r) => {
      x0 = Math.min(x0, x - r - view.x);
      y0 = Math.min(y0, y - r - view.y);
      x1 = Math.max(x1, x + r - view.x);
      y1 = Math.max(y1, y + r - view.y);
    };
    list.forEach((c, i) => {
      this.seg.set([c.ax, c.ay, c.bx, c.by], i * 4);
      this.rad.set([c.ra, c.rb, c.group], i * 3);
      grow(c.ax, c.ay, c.ra);
      grow(c.bx, c.by, c.rb);
    });
    live.forEach((g, i) => {
      this.ring.set([g.x, g.y, g.r, g.w], i * 4);
      grow(g.x, g.y, (g.r + g.w) * Math.SQRT2);
    });
    if (landing) grow(landing.x, landing.y, landing.half * Math.SQRT2);
    if (cached) {
      x0 = Math.min(x0, cached.x0);
      y0 = Math.min(y0, cached.y0);
      x1 = Math.max(x1, cached.x1);
      y1 = Math.max(y1, cached.y1);
    }
    const bx = Math.max(0, Math.floor(x0 - PAD));
    const bw = Math.min(cw, Math.ceil(x1 + PAD)) - bx;
    const by = Math.max(0, Math.floor(ch - (y1 + PAD)));
    const bh = Math.min(ch, Math.ceil(ch - (y0 - PAD))) - by;
    if (bw <= 0 || bh <= 0) return;
    this.size(this.goo, cw, ch);
    this.size(this.soft, cw, ch);
    this.size(this.cache, cw, ch);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, opts.toCache ? this.cache.fb : this.goo.fb);
    gl.viewport(0, 0, cw, ch);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(bx, by, bw, bh);
    const f = this.field;
    gl.useProgram(f.prog);
    gl.bindVertexArray(f.vao);
    gl.uniform1f(f.u.uH, ch);
    gl.uniform2f(f.u.uOrigin, view.x, view.y);
    gl.uniform1i(f.u.uN, list.length);
    gl.uniform4fv(f.u.uSeg, this.seg);
    gl.uniform3fv(f.u.uRad, this.rad);
    gl.uniform1i(f.u.uRings, live.length);
    gl.uniform4fv(f.u.uRing, this.ring);
    gl.uniform4f(f.u.uLanding, landing?.x ?? 0, landing?.y ?? 0, landing?.half ?? 0, 0);
    gl.uniform1f(f.u.uCornerK, Math.min(1, Math.max(0, opts.corner ?? 1)));
    gl.uniform1f(f.u.uS, GOO_S);
    gl.uniform1i(f.u.uCacheOut, opts.toCache ? 1 : 0);
    gl.uniform1i(f.u.uUseCache, cached ? 1 : 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, opts.toCache ? this.goo.tex : this.cache.tex);
    gl.uniform1i(f.u.uCache, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (opts.toCache) {
      this.cacheBox = { x0, y0, x1, y1 };
      gl.disable(gl.SCISSOR_TEST);
      return;
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.soft.fb);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(bx, by, bw, bh);
    gl.useProgram(this.blurH.prog);
    gl.bindVertexArray(this.blurH.vao);
    gl.bindTexture(gl.TEXTURE_2D, this.goo.tex);
    gl.uniform1i(this.blurH.u.uTex, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const s = view.scale;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.scissor(Math.floor(bx * s), Math.floor(by * s), Math.ceil(bw * s), Math.ceil(bh * s));
    gl.useProgram(this.blurV.prog);
    gl.bindVertexArray(this.blurV.vao);
    gl.bindTexture(gl.TEXTURE_2D, this.soft.tex);
    gl.uniform1i(this.blurV.u.uTex, 0);
    gl.uniform1f(this.blurV.u.uScale, s);
    gl.uniform1f(this.blurV.u.uH, H);
    gl.uniform1f(this.blurV.u.uAlpha, opts.alpha ?? ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
  }
};
function skimTouches(plan, t0, caughtAt = Infinity) {
  const half = plan.size / 2;
  const out = [];
  for (const s of plan.skims) {
    const at = t0 + timeAt(plan, s) * 1e3;
    if (at > caughtAt) break;
    const p = pointAt(plan, s);
    out.push({ x: p.x + half, y: p.y + half, at });
  }
  return out;
}
function skimRings(touches, size, now, ringMs) {
  const half = size / 2;
  const out = [];
  for (const t of touches) {
    const k = (now - t.at) / Math.max(1, ringMs);
    if (k < 0 || k >= 1) continue;
    const e = easeStandard(k);
    const w = size * 0.16 * Math.sqrt(1 - e);
    if (w > 0.5) out.push({ x: t.x, y: t.y, r: half * (1.02 + 0.55 * e), w });
  }
  return out;
}
function flightStones(plan, time) {
  const f = skimAt(plan, time);
  const s0 = f.s + plan.size / 2;
  const marks = stoneMarks(plan);
  let first = marks.length;
  for (let i = 1; i < marks.length; i++) {
    if (marks[i - 1] >= s0) {
      first = i;
      break;
    }
  }
  return {
    live: stoneCapsules(plan, s0, 1, first, false),
    ahead: () => stoneCapsules(plan, 0, first, Infinity, false),
    first
  };
}

// src/main/bubble-barnacle.ts
var BARNACLE_LEASH = 40;
function outlineDistance(disc, p) {
  const half = disc.size / 2;
  const r = Math.min(half, Math.max(0, disc.size * disc.cornerRadius / 100));
  const dx = p.x - (disc.x + half);
  const dy = p.y - (disc.y + half);
  const sx = dx < 0 ? -1 : 1;
  const sy = dy < 0 ? -1 : 1;
  const qx = Math.abs(dx) - (half - r);
  const qy = Math.abs(dy) - (half - r);
  if (qx > 0 && qy > 0) {
    const len = Math.hypot(qx, qy);
    return { d: len - r, nx: sx * qx / len, ny: sy * qy / len };
  }
  if (qx > qy) return { d: Math.max(qx, qy) - r, nx: sx, ny: 0 };
  return { d: Math.max(qx, qy) - r, nx: 0, ny: sy };
}
function leashDisc(disc, cursor, leash = BARNACLE_LEASH) {
  const { d, nx, ny } = outlineDistance(disc, cursor);
  const pull = d - leash;
  if (!(pull > 0)) return null;
  return { x: disc.x + nx * pull, y: disc.y + ny * pull };
}

// design/site-homepage/bubble-play.ts
var SKIM_SCREEN = 1440;
var TOW_REST_MS = 120;
function configFor(size) {
  return {
    enabled: true,
    cornerRadius: 50,
    background: { ...NO_BACKGROUND },
    crops: {},
    size,
    feather: 0,
    shadow: { enabled: true, blur: 24, opacity: 0.45, offsetX: 0, offsetY: 6 },
    stretch: { enabled: true, amount: 0.7 },
    throw: { enabled: true, mode: "cannonball", amount: SLIDE_AMOUNT_DEFAULT }
  };
}
function playBubble(o) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const skimCanvas = document.createElement("canvas");
  skimCanvas.className = "play-canvas play-skim";
  skimCanvas.setAttribute("aria-hidden", "true");
  o.stage.append(skimCanvas);
  const sdf = new SkimSdf(skimCanvas);
  const canvas = document.createElement("canvas");
  canvas.className = "play-canvas";
  canvas.setAttribute("aria-hidden", "true");
  o.stage.append(canvas);
  const grip = document.createElement("button");
  grip.type = "button";
  grip.className = "play-grip";
  grip.setAttribute("aria-label", "Camera bubble: drag it and let go to throw it. Arrow keys nudge it.");
  o.stage.append(grip);
  const gl = new DiscGl(canvas);
  const jelly = new Jellyfish();
  const vel = new VelocityEstimator();
  const config = configFor(o.size);
  const disc = centreDisc(config, o.size);
  const frameSize = bubbleWindowSize(config);
  let W = 0;
  let H = 0;
  let scale = 1;
  let x = 0;
  let y = 0;
  let placed = false;
  let drag = null;
  let coast = null;
  let deform = IDENTITY_DEFORM;
  let last = performance.now();
  let raf = 0;
  let thrown = false;
  const mode = () => config.throw.mode;
  let aim = null;
  let flight = null;
  let touches = [];
  let grow = 1;
  let towing = false;
  let towMoved = 0;
  const fit = () => {
    const r = o.stage.getBoundingClientRect();
    W = r.width;
    H = r.height;
    scale = Math.min(2, devicePixelRatio || 1);
    canvas.width = skimCanvas.width = Math.round(W * scale);
    canvas.height = skimCanvas.height = Math.round(H * scale);
    if (!placed) {
      x = o.at.x * W - o.size / 2;
      y = o.at.y * H - o.size / 2;
      placed = true;
    }
    x = Math.min(Math.max(x, 0), W - o.size);
    y = Math.min(Math.max(y, 0), H - o.size);
  };
  const ro = new ResizeObserver(() => {
    fit();
    draw();
  });
  ro.observe(o.stage);
  fit();
  const maxStretch = () => reduced.matches || !config.stretch.enabled ? 0 : stretchForSize(config.stretch.amount, config.size);
  function draw() {
    gl.render({
      config,
      deform,
      size: o.size,
      cx: x + o.size / 2,
      cy: y + o.size / 2,
      scale,
      // A canvas is drawn already square and unmirrored; a video is cropped and mirrored by DiscGl, as the camera is.
      source: { image: o.source, cropped: o.cropped ?? !(o.source instanceof HTMLVideoElement) }
    });
    grip.style.transform = `translate(${x}px, ${y}px)`;
    grip.style.width = grip.style.height = `${o.size}px`;
  }
  const world = () => ({ displays: [{ x: 0, y: 0, width: W, height: H }], area: null });
  function tick(now) {
    raf = 0;
    const dt = now - last;
    last = now;
    if (flight) {
      const f = skimAt(flight.plan, (now - flight.t0) / 1e3, reduced.matches);
      x = f.x * k();
      y = f.y * k();
      vel.push(now, x, y);
      jelly.onVelocity(vel.velocity(now), now);
      grow = 1 + f.lift;
      if (f.done) {
        flight = null;
        grow = 1;
        jelly.onVelocity({ vx: 0, vy: 0 }, now);
      }
    } else if (towing) {
      vel.push(now, x, y);
      jelly.onVelocity(vel.velocity(now), now);
      if (now - towMoved > TOW_REST_MS) {
        towing = false;
        jelly.onVelocity({ vx: 0, vy: 0 }, now);
      }
    } else if (coast) {
      const s = coast.step(dt, world());
      x = s.x;
      y = s.y;
      jelly.onVelocity(coast.velocity, now);
      if (s.done) {
        coast = null;
        jelly.setCoasting(false);
        jelly.onVelocity({ vx: 0, vy: 0 }, now);
      }
    } else if (drag) {
      vel.push(now, x, y);
      jelly.onVelocity(vel.velocity(now), now);
    }
    const next = jelly.frame(now, { maxStretch: maxStretch(), settleMs: 150, config, disc, frameSize });
    deform = grow > 1 ? quantizeDeform({ ...next, grow }) : next;
    draw();
    const ringing = drawSkim(now);
    if (drag || coast || aim || flight || towing || ringing || jelly.settling || o.source instanceof HTMLVideoElement) wake();
  }
  const wake = () => {
    if (!raf) raf = requestAnimationFrame(tick);
  };
  const k = () => W / SKIM_SCREEN;
  function skimPlan(press, pointer, seed) {
    const pull = pullFrom({ x: press.x / k(), y: press.y / k() }, { x: pointer.x / k(), y: pointer.y / k() });
    if (!pull.live) return null;
    return planSkim({
      start: { x: x / k(), y: y / k() },
      dir: pull.dir,
      power: pull.power,
      size: o.size / k(),
      world: { displays: [{ x: 0, y: 0, width: W / k(), height: H / k() }], area: null },
      amount: config.throw.amount,
      reducedMotion: reduced.matches,
      seed
    });
  }
  const aimFrom = (px, py, id) => {
    coast = null;
    flight = null;
    grow = 1;
    aim = { press: { x: px, y: py }, seed: skimSeed(), plan: null, id };
    grip.classList.add("held");
    wake();
  };
  const aimAt = (px, py) => {
    if (!aim) return;
    aim.plan = skimPlan(aim.press, { x: px, y: py }, aim.seed);
    wake();
  };
  const loose = (px, py) => {
    if (!aim) return;
    const plan = skimPlan(aim.press, { x: px, y: py }, aim.seed);
    aim = null;
    grip.classList.remove("held");
    if (plan && plan.total >= 1) {
      const now = performance.now();
      flight = { plan, t0: now };
      touches.push({ list: skimTouches(plan, now), size: plan.size });
      vel.reset();
      if (!thrown) {
        thrown = true;
        o.onFirstThrow?.();
      }
    }
    wake();
  };
  function drawSkim(now) {
    if (!sdf.ok) return false;
    const ringMs = 3 * (tokenMs("--dur-slow") || 320);
    touches = touches.filter((t) => t.list.some((x2) => now - x2.at < ringMs));
    const rings = touches.flatMap((t) => skimRings(t.list, t.size, now, ringMs));
    let stones = aim?.plan ? stoneCapsules(aim.plan, 0, 1, Infinity, false) : [];
    let landing = aim?.plan ? skimLanding(aim.plan) : null;
    if (flight) {
      const st = flightStones(flight.plan, (now - flight.t0) / 1e3);
      stones = [...st.live, ...st.ahead()];
      landing = skimLanding(flight.plan);
    }
    if (!stones.length && !rings.length && !landing) sdf.clear();
    else
      sdf.draw({ x: 0, y: 0, width: W / k(), height: H / k(), scale: k() * scale }, stones, rings, {
        landing,
        corner: skimCornerK(config.cornerRadius)
      });
    return rings.length > 0;
  }
  const tow = (px, py) => {
    const next = leashDisc({ x, y, size: o.size, cornerRadius: config.cornerRadius }, { x: px, y: py });
    if (!next) return;
    if (!towing) vel.reset();
    x = Math.min(Math.max(next.x, 0), W - o.size);
    y = Math.min(Math.max(next.y, 0), H - o.size);
    towing = true;
    towMoved = performance.now();
    wake();
  };
  const onStageMove = (e) => {
    if (mode() !== "barnacle" || drag) return;
    const { px, py } = local(e);
    tow(px, py);
  };
  o.stage.addEventListener("pointermove", onStageMove);
  const local = (e) => {
    const r = o.stage.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  };
  const grab = (px, py, id) => {
    coast = null;
    flight = null;
    grow = 1;
    jelly.setCoasting(false);
    drag = { dx: px - x, dy: py - y, id };
    vel.reset();
    last = performance.now();
    jelly.wake(last);
    grip.classList.add("held");
    wake();
  };
  const moveTo = (px, py) => {
    if (!drag) return;
    x = Math.min(Math.max(px - drag.dx, 0), W - o.size);
    y = Math.min(Math.max(py - drag.dy, 0), H - o.size);
    vel.push(performance.now(), x, y);
    wake();
  };
  const letGo = () => {
    if (!drag) return;
    drag = null;
    grip.classList.remove("held");
    const now = performance.now();
    vel.push(now, x, y);
    const v = vel.velocity(now);
    if (config.throw.mode === "cannonball" && shouldThrow(v, COAST_TUNING)) {
      coast = new Coast({ x, y }, v, {
        amount: config.throw.amount,
        size: o.size,
        reducedMotion: reduced.matches
      });
      jelly.onVelocity(v, now);
      jelly.setCoasting(true);
      if (!thrown) {
        thrown = true;
        o.onFirstThrow?.();
      }
    } else {
      jelly.onVelocity({ vx: 0, vy: 0 }, now);
    }
    wake();
  };
  const HAND = -1;
  grip.addEventListener("pointerdown", (e) => {
    if (mode() === "barnacle") return;
    const { px, py } = local(e);
    grip.setPointerCapture(e.pointerId);
    if (mode() === "skimming") aimFrom(px, py, e.pointerId);
    else grab(px, py, e.pointerId);
  });
  grip.addEventListener("pointermove", (e) => {
    const { px, py } = local(e);
    if (aim && e.pointerId === aim.id) aimAt(px, py);
    else if (drag && e.pointerId === drag.id) moveTo(px, py);
  });
  const release = (e) => {
    if (aim && e.pointerId === aim.id) {
      const { px, py } = local(e);
      loose(px, py);
    } else if (drag && e.pointerId === drag.id) letGo();
  };
  grip.addEventListener("pointerup", release);
  grip.addEventListener("pointercancel", release);
  grip.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 60 : 16;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    x = Math.min(Math.max(x + d[0], 0), W - o.size);
    y = Math.min(Math.max(y + d[1], 0), H - o.size);
    draw();
  });
  if (o.source instanceof HTMLVideoElement) o.source.addEventListener("playing", wake);
  wake();
  return {
    hand: {
      centre: () => ({ x: x + o.size / 2, y: y + o.size / 2 }),
      get flying() {
        return coast !== null || flight !== null || towing;
      },
      grab: (px, py) => {
        if (drag || aim || mode() === "barnacle") return;
        if (mode() === "skimming") aimFrom(px, py, HAND);
        else grab(px, py, HAND);
      },
      // With the Barnacle, a move is the pointer passing by: it tows.
      move: (px, py) => {
        if (mode() === "barnacle") tow(px, py);
        else if (aim?.id === HAND) aimAt(px, py);
        else if (drag?.id === HAND) moveTo(px, py);
      },
      release: (px, py) => {
        if (aim?.id === HAND) loose(px ?? aim.press.x, py ?? aim.press.y);
        else if (drag?.id === HAND) letGo();
      }
    },
    cast(c) {
      config.stretch.enabled = c.stretch;
      if (c.helm !== mode()) {
        aim = null;
        towing = false;
        grip.classList.remove("held");
      }
      config.throw.mode = c.helm;
      grip.dataset.helm = c.helm;
      grip.setAttribute(
        "aria-label",
        c.helm === "barnacle" ? "Camera bubble: it follows your pointer." : c.helm === "skimming" ? "Camera bubble: pull it back and let go to skim it. Arrow keys nudge it." : "Camera bubble: drag it and let go to throw it. Arrow keys nudge it."
      );
    },
    destroy() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      gl.release();
      canvas.remove();
      skimCanvas.remove();
      grip.remove();
      o.stage.removeEventListener("pointermove", onStageMove);
    }
  };
}
export {
  playBubble
};
