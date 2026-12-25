/** THE KIT the epics' Specials and the rares' Talents are drawn from.
 *
 *  A mythic or a legendary has a module of its own, every shape in it drawn for
 *  that card. There are 151 epics and Talents, so they share their pieces
 *  instead: a `Painter` knows the moment (who acted, what it reached, which way
 *  is ahead) and draws the motions that recur — a thrown thing, a cut, a cage
 *  closing, light rising. Each card (`<element>/epics.ts`) is the few lines
 *  that say WHICH of them, in what order, with what shapes and colours, and a
 *  piece drawn by hand (`paint`) where nothing shared is it.
 *
 *  Three rules hold for all of them:
 *   - every length is in SQUARES (`s` px each), so a phone's 55px square and a
 *     desktop's 140px one get the same picture;
 *   - light, not cartoons: thin tapering ribbons and soft halos over the card's
 *     own art, which already shows the creature. `dim` puts a soft shadow
 *     behind light that must read over a bright card, never a blackout;
 *   - a step below a legendary: an epic lands inside 0.95s, a Talent inside
 *     0.8s and drawn a sixth smaller, and both thin out as targets multiply. */
import { rand } from "../looks/base";
import type { Graphics } from "pixi.js";
import type { FxTools, Pt, SparkStyle } from "../looks/types";
import type { Signature, SigMoment } from "./types";

type Box = SigMoment["from"];

export const TAU = Math.PI * 2;
export const UP = -Math.PI / 2;
export { rand };
export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const easeOut = (x: number) => 1 - (1 - x) * (1 - x);
export const easeIn = (x: number) => x * x;
export const smooth = (x: number) => x * x * (3 - 2 * x);
/** 0 -> 1 as `u` runs from `a` to `b`. */
export const span = (u: number, a: number, b: number) => clamp01((u - a) / (b - a));
/** In over `a`, held, out over the last `b` of 0..1. */
export const env = (u: number, a: number, b: number) => clamp01(Math.min(u / a, (1 - u) / b));
export const polar = (c: Pt, a: number, d: number): Pt => ({ x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d });
export const mix = (a: Pt, b: Pt, f: number): Pt => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
export const angleTo = (a: Pt, b: Pt) => Math.atan2(b.y - a.y, b.x - a.x);
export const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);

/** A colour as light wears it: white-hot, light, body, deep. */
export type Tone = readonly [number, number, number, number];

// ── Ribbons ─────────────────────────────────────────────────────────────────

/** How a ribbon's width runs along it, 0..1 of its length. */
export type Taper = (u: number) => number;
export const BOTH: Taper = (u) => Math.sin(Math.PI * u);
/** Thin tail, full head. */
export const HEAD: Taper = (u) => Math.pow(u, 0.8);
export const TAIL: Taper = (u) => Math.pow(1 - u, 0.8);
export const EVEN: Taper = (u) => Math.min(1, Math.min(u, 1 - u) * 8);

/** One tapering band along a run of points. */
export function band(g: Graphics, pts: number[], w: number, color: number, a: number, taper: Taper = BOTH) {
  const n = pts.length / 2;
  if (n < 2 || w < 0.2 || a <= 0.01) return;
  const out: number[] = new Array(n * 4);
  for (let i = 0; i < n; i++) {
    const p = Math.max(0, i - 1) * 2, q = Math.min(n - 1, i + 1) * 2;
    const dx = pts[q] - pts[p], dy = pts[q + 1] - pts[p + 1], l = Math.hypot(dx, dy) || 1;
    const h = (w / 2) * Math.max(0.04, taper(i / (n - 1))), nx = (-dy / l) * h, ny = (dx / l) * h;
    const j = (2 * n - 1 - i) * 2;
    out[i * 2] = pts[i * 2] + nx; out[i * 2 + 1] = pts[i * 2 + 1] + ny;
    out[j] = pts[i * 2] - nx; out[j + 1] = pts[i * 2 + 1] - ny;
  }
  g.poly(out, true).fill({ color, alpha: a });
}

/** A ribbon of light: a soft halo, a coloured body, a white-hot core. */
export function ribbon(g: Graphics, pts: number[], w: number, tone: Tone, a = 1, taper: Taper = BOTH) {
  band(g, pts, w * 2.6, tone[2], 0.24 * a, taper);
  band(g, pts, w, tone[1], 0.75 * a, taper);
  band(g, pts, Math.max(1, w * 0.36), tone[0], a, taper);
}

/** Points along a quadratic curve from `a` to `b`, bowed sideways by `bow` of
 *  its length, over the stretch `f0`..`f1` of it. */
export function curve(a: Pt, b: Pt, bow: number, f0 = 0, f1 = 1, n = 14): number[] {
  const cx = (a.x + b.x) / 2 - (b.y - a.y) * bow * 2, cy = (a.y + b.y) / 2 + (b.x - a.x) * bow * 2, out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const u = f0 + ((f1 - f0) * i) / n, v = 1 - u;
    out.push(v * v * a.x + 2 * v * u * cx + u * u * b.x, v * v * a.y + 2 * v * u * cy + u * u * b.y);
  }
  return out;
}

/** Points round an arc of an ellipse. */
export function arc(c: Pt, rx: number, ry: number, a0: number, a1: number, n = Math.max(4, Math.ceil(Math.abs(a1 - a0) / 0.22))): number[] {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push(c.x + Math.cos(a) * rx, c.y + Math.sin(a) * ry);
  }
  return out;
}

/** A jagged run of points from `a` to `b`: lightning, a crack. */
export function jag(a: Pt, b: Pt, wild: number, n = 7): number[] {
  const l = dist(a, b) || 1, nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l, out = [a.x, a.y];
  for (let i = 1; i < n; i++) {
    const f = i / n, j = rand(-1, 1) * l * wild;
    out.push(a.x + (b.x - a.x) * f + nx * j, a.y + (b.y - a.y) * f + ny * j);
  }
  out.push(b.x, b.y);
  return out;
}

// ── Glyphs: the small drawn shapes that fly, rise, fall and orbit ────────────

/** A shape at (x, y), pointing along `ang`, `r` px from middle to tip. `ph` is
 *  its own clock (radians): a leaf tumbles on it, a wing beats. */
export type Glyph = (g: Graphics, x: number, y: number, ang: number, r: number, tone: Tone, a: number, ph: number) => void;

/** Put unit points (x forward) at a place, an angle and a size. */
export function put(pts: readonly number[], x: number, y: number, ang: number, rx: number, ry = rx): number[] {
  const c = Math.cos(ang), s = Math.sin(ang), out: number[] = new Array(pts.length);
  for (let i = 0; i < pts.length; i += 2) {
    const px = pts[i] * rx, py = pts[i + 1] * ry;
    out[i] = x + px * c - py * s;
    out[i + 1] = y + px * s + py * c;
  }
  return out;
}
/** A filled glyph off an outline: body, then a hot heart. `tumble`: it turns
 *  over in the air, thinning to a sliver and back. */
const solid = (pts: readonly number[], tumble = false, heart = 0.5): Glyph => (g, x, y, ang, r, tone, a, ph) => {
  const w = tumble ? r * (0.25 + 0.75 * Math.abs(Math.cos(ph))) : r;
  g.poly(put(pts, x, y, ang, r * 1.35, w * 1.35), true).fill({ color: tone[2], alpha: 0.28 * a });
  g.poly(put(pts, x, y, ang, r, w), true).fill({ color: tone[1], alpha: 0.85 * a });
  if (heart) g.poly(put(pts, x, y, ang, r * heart, w * heart), true).fill({ color: tone[0], alpha: 0.9 * a });
};
const starPts = (n: number, inner: number): number[] => Array.from({ length: n * 2 }, (_, i) => {
  const a = (i / (n * 2)) * TAU, r = i % 2 ? inner : 1;
  return [Math.cos(a) * r, Math.sin(a) * r];
}).flat();
/** A regular outline with `n` corners. */
export const ngon = (n: number, turn = 0): number[] => Array.from({ length: n }, (_, i) => [Math.cos(turn + (i / n) * TAU), Math.sin(turn + (i / n) * TAU)]).flat();

export const STAR = solid(starPts(4, 0.22));
export const SUN = solid(starPts(8, 0.45));
export const SHARD = solid([1, 0, 0.1, 0.26, -0.8, 0, 0.1, -0.26]);
export const GEM = solid([1, 0, 0.35, 0.6, -0.55, 0.5, -0.9, 0, -0.55, -0.5, 0.35, -0.6]);
export const LEAF = solid([1, 0, 0.45, 0.34, -0.25, 0.42, -0.8, 0.1, -1.15, 0, -0.8, -0.1, -0.25, -0.42, 0.45, -0.34], true);
/** A maple's five points: Autumnal, Rubyscale. */
export const MAPLE = solid([1, 0, 0.42, 0.2, 0.5, 0.72, 0.02, 0.42, -0.5, 0.75, -0.42, 0.2, -1.1, 0, -0.42, -0.2, -0.5, -0.75, 0.02, -0.42, 0.5, -0.72, 0.42, -0.2], true);
export const PETAL = solid([0.9, 0.12, 0.72, 0, 0.9, -0.12, 0.5, -0.5, -0.2, -0.42, -0.9, 0, -0.2, 0.42, 0.5, 0.5], true);
export const FEATHER = solid([1, 0, 0.55, 0.24, -0.15, 0.3, -0.3, 0.12, -0.55, 0.22, -1.2, 0, -0.55, -0.14, 0.3, -0.22], true, 0);
export const ARROW = solid([1, 0, 0.5, 0.22, 0.56, 0.06, -0.7, 0.06, -1, 0.2, -0.88, 0, -1, -0.2, -0.7, -0.06, 0.56, -0.06, 0.5, -0.22], false, 0.6);
export const SPEAR = solid([1, 0, 0.45, 0.2, 0.3, 0.05, -1.3, 0.035, -1.3, -0.035, 0.3, -0.05, 0.45, -0.2]);
export const DROP = solid([1, 0, 0.1, 0.4, -0.45, 0.42, -0.8, 0, -0.45, -0.42, 0.1, -0.4]);
/** Two swept wings and nothing else, beating: a bat, a crow, a gull far off. */
export const WINGS: Glyph = (g, x, y, ang, r, tone, a, ph) => {
  const f = 0.35 + 0.65 * Math.abs(Math.sin(ph));
  const pts = put([0.45, 0, 0.05, 0.35, 0.2, 0.75, -0.35, 1.1, -0.15, 0.55, -0.4, 0.3, -0.35, 0, -0.4, -0.3, -0.15, -0.55, -0.35, -1.1, 0.2, -0.75, 0.05, -0.35], x, y, ang, r, r * f);
  g.poly(pts, true).fill({ color: tone[2], alpha: 0.8 * a }).poly(pts, true).stroke({ width: 1, color: tone[0], alpha: 0.75 * a });
};
export const ORB: Glyph = (g, x, y, _ang, r, tone, a) => {
  g.circle(x, y, r * 1.7).fill({ color: tone[2], alpha: 0.2 * a }).circle(x, y, r).fill({ color: tone[1], alpha: 0.6 * a })
    .circle(x, y, r * 0.5).fill({ color: tone[0], alpha: 0.95 * a });
};
export const BUBBLE: Glyph = (g, x, y, _ang, r, tone, a) => {
  g.circle(x, y, r).fill({ color: tone[2], alpha: 0.16 * a }).circle(x, y, r).stroke({ width: Math.max(1, r * 0.13), color: tone[1], alpha: 0.85 * a })
    .circle(x - r * 0.34, y - r * 0.36, r * 0.18).fill({ color: tone[0], alpha: 0.9 * a });
};
export const FLAKE: Glyph = (g, x, y, ang, r, tone, a) => {
  for (let i = 0; i < 6; i++) {
    const p = polar({ x, y }, ang + (i / 6) * TAU, r), q = polar({ x, y }, ang + (i / 6) * TAU, r * 0.6);
    g.moveTo(x, y).lineTo(p.x, p.y);
    for (const o of [-0.8, 0.8]) { const e = polar(q, ang + (i / 6) * TAU + o, r * 0.32); g.moveTo(q.x, q.y).lineTo(e.x, e.y); }
  }
  g.stroke({ width: Math.max(1, r * 0.13), color: tone[1], alpha: 0.95 * a });
  g.circle(x, y, r * 0.85).fill({ color: tone[2], alpha: 0.14 * a });
};
/** Stone: a dark facetted lump with a lit edge, for BORE and thrown weights. */
export const ROCK: Glyph = (g, x, y, ang, r, tone, a) => {
  const pts = put([1, 0.1, 0.55, 0.8, -0.25, 0.95, -0.95, 0.35, -0.8, -0.55, -0.1, -0.95, 0.75, -0.65], x, y, ang, r);
  g.poly(pts, true).fill({ color: tone[3], alpha: 0.95 * a }).poly(put([1, 0.1, 0.75, -0.65, -0.1, -0.95, 0.1, -0.1], x, y, ang, r), true).fill({ color: tone[2], alpha: 0.9 * a })
    .poly(pts, true).stroke({ width: Math.max(1, r * 0.12), color: tone[1], alpha: 0.8 * a });
};
/** A thin outline of any shape: a playing card, a plate, a cog. */
export const outline = (pts: readonly number[], fill = 0.3): Glyph => (g, x, y, ang, r, tone, a, ph) => {
  const q = put(pts, x, y, ang, r, r * (0.2 + 0.8 * Math.abs(Math.cos(ph))));
  g.poly(q, true).fill({ color: tone[2], alpha: fill * a }).poly(q, true).stroke({ width: Math.max(1, r * 0.13), color: tone[0], alpha: 0.95 * a });
};
export const CARD = outline([-0.95, -0.62, 0.95, -0.62, 0.95, 0.62, -0.95, 0.62]);
export const HEX = outline(ngon(6));
/** A cross of light, for a mending. */
export const PLUS = solid([1, 0.3, 0.3, 0.3, 0.3, 1, -0.3, 1, -0.3, 0.3, -1, 0.3, -1, -0.3, -0.3, -0.3, -0.3, -1, 0.3, -1, 0.3, -0.3, 1, -0.3], false, 0.55);
/** A cog's toothed ring. */
export const COG = outline(Array.from({ length: 32 }, (_, i) => {
  const a = (i / 32) * TAU, r = i % 4 < 2 ? 1 : 0.74;
  return [Math.cos(a) * r, Math.sin(a) * r];
}).flat(), 0.12);
/** A crescent, horns forward: a thrown wind-blade, a scythe's edge. */
export const CRESCENT = solid([0.55, 1, 0.95, 0.5, 1.05, 0, 0.95, -0.5, 0.55, -1, 0.72, -0.45, 0.76, 0, 0.72, 0.45], false, 0);

/** Shield outlines (unit, pointing up the screen), for `plate`. */
export const KITE = [0, -1, 0.8, -0.72, 0.78, 0.15, 0, 1.05, -0.78, 0.15, -0.8, -0.72];
export const ROUND = ngon(20);
export const SLAB = [-0.85, -0.95, 0.85, -0.95, 0.85, 0.95, -0.85, 0.95];
export const HEXPLATE = ngon(6, Math.PI / 6);

// ── The painter ─────────────────────────────────────────────────────────────

/** A point worth drawing at: a card's middle, its square, and for one it
 *  reached, how hard (`k`) and whether that killed it. */
export interface Spot extends Pt { r: Box; k: number; dead: boolean;
  /** Where it stands once the step is over: shoved cards end up elsewhere. */
  to: Pt }

const stylesOf = new WeakMap<Tone, Map<string, SparkStyle>>();
/** Spark styles are cached on the layer by object, so each is made once. */
function sparkStyle(tone: Tone, g: number, size: number, streak: boolean, swirl: number): SparkStyle {
  let m = stylesOf.get(tone);
  if (!m) stylesOf.set(tone, (m = new Map()));
  const key = `${g}|${size}|${streak}|${swirl}`;
  let st = m.get(key);
  if (!st) m.set(key, (st = { palette: [...tone], gravity: g, drag: 0.35, size: [size, size * 0.3], streak, ...(swirl ? { swirl } : {}) }));
  return st;
}

interface When { secs?: number; delay?: number }

export class Painter {
  readonly t: FxTools;
  readonly m: SigMoment;
  /** A square, px — and a sixth less for a Talent. Every length is times this. */
  readonly s: number;
  readonly me: Spot;
  /** Where it ends the step. */
  readonly end: Spot;
  readonly foes: Spot[];
  readonly aided: Spot[];
  readonly allies: Spot[];
  readonly spawned: Spot[];
  readonly ahead: number;
  /** Detail: the layer's own, less as targets multiply. */
  readonly q: number;

  constructor(t: FxTools, m: SigMoment, scale: number) {
    const spot = (r: Box, k = 1, dead = false, e = r): Spot => ({ x: r.x + r.w / 2, y: r.y + r.h / 2, r, to: { x: e.x + e.w / 2, y: e.y + e.h / 2 }, k: Math.max(0.7, Math.min(1.35, k)), dead });
    this.t = t;
    this.m = m;
    this.s = m.size * scale;
    this.me = spot(m.from);
    this.end = spot(m.to);
    this.foes = m.targets.map((r, i) => spot(r, m.power[i], m.killed[i], m.ends[i]));
    this.aided = m.aided.map((r) => spot(r));
    this.allies = m.allies.map((r) => spot(r));
    this.spawned = m.spawned.map((r) => spot(r));
    this.ahead = Math.atan2(m.ahead.y, m.ahead.x);
    const crowd = Math.max(this.foes.length, this.aided.length);
    this.q = t.quality * (crowd <= 3 ? 1 : crowd <= 6 ? 0.75 : 0.5);
  }

  /** How many of `n` to draw at this detail: at least one. */
  n(n: number) { return Math.max(1, Math.round(n * this.q)); }
  /** The middle of what it reached — or a square ahead, when it reached none. */
  get mid(): Pt {
    if (!this.foes.length) return polar(this.me, this.ahead, this.s);
    return { x: this.foes.reduce((x, f) => x + f.x, 0) / this.foes.length, y: this.foes.reduce((y, f) => y + f.y, 0) / this.foes.length };
  }
  /** Its side's cards the move helped, but the caster. */
  get friends(): Spot[] { return this.aided.filter((a) => dist(a, this.end) > 2); }
  /** Each in turn, `step` s apart — closer together the more there are, so the
   *  last starts within 0.24s of the first. */
  each(spots: Spot[], step: number, fn: (f: Spot, delay: number, i: number) => void) {
    const d = Math.min(step, 0.24 / Math.max(1, spots.length - 1));
    spots.forEach((f, i) => fn(f, i * d, i));
  }
  later(secs: number, fn: () => void) { this.t.later(secs, fn); }

  /** Drawn by hand: `fn(g, u, time, dt)` each frame, `u` 0..1 of `secs`. */
  paint(secs: number, fn: (g: Graphics, u: number, time: number, dt: number) => void, delay = 0, dark = false) {
    this.t.draw(secs, (g, u, dt) => fn(g, u, u * secs, dt), { delay, dark });
  }

  // ── light and shade ──

  /** A soft glow, `r` squares across. */
  glow(c: Pt, r: number, color: number, peak = 0.5, secs = 0.5, delay = 0) {
    const d = r * this.s, go = () => this.t.glow({ x: c.x - d / 2, y: c.y - d / 2, w: d, h: d }, color, peak, secs, 1);
    if (delay > 0) this.t.later(delay, go); else go();
  }
  /** A soft shadow under the light, so it reads over a bright card. */
  dim(c: Pt, o: When & { r?: number; a?: number } = {}) {
    const { r = 0.5, a = 0.3, secs = 0.6, delay = 0 } = o;
    this.paint(secs, (g, u) => {
      const k = env(u, 0.2, 0.5) * Math.min(0.42, a) * 0.42;
      for (const f of [1, 0.78, 0.54]) g.circle(c.x, c.y, r * f * this.s).fill({ color: 0x05030a, alpha: k });
    }, delay, true);
  }
  /** Sparks off a point. `v` in squares a second; `fan` radians either side of `dir`. */
  spray(c: Pt, tone: Tone, o: { n?: number; v?: number; dir?: number; fan?: number; g?: number; life?: number; size?: number; streak?: boolean; swirl?: number; r?: number; delay?: number } = {}) {
    const { n = 12, v = 2.4, dir = 0, fan = Math.PI, g = 0, life = 0.4, size = 5, streak = true, swirl = 0, r = 0.04, delay = 0 } = o;
    const go = () => {
      const st = sparkStyle(tone, Math.round(g * 90), size, streak, swirl);
      for (let i = this.n(n); i > 0; i--) {
        const a = dir + rand(-fan, fan), sp = v * rand(0.45, 1.1) * this.s, p = polar(c, rand(0, TAU), rand(0, r) * this.s);
        this.t.spark(p.x, p.y, Math.cos(a) * sp, Math.sin(a) * sp, life * rand(0.6, 1.1), st, c);
      }
    };
    if (delay > 0) this.t.later(delay, go); else go();
  }
  /** A blow landing: a flare, short spikes of light round it, sparks. */
  burst(c: Pt, tone: Tone, o: { k?: number; n?: number; spikes?: number; dir?: number; fan?: number; delay?: number; g?: number } = {}) {
    const { k = 1, n = 12, spikes = 7, dir = 0, fan = Math.PI, delay = 0, g = 0 } = o;
    this.glow(c, 1.05 * k, tone[2], 0.6, 0.34, delay);
    this.glow(c, 0.5 * k, tone[0], 0.75, 0.22, delay);
    this.spray(c, tone, { n, v: 2.6 * k, dir, fan, delay, g });
    if (!spikes) return;
    const rays = Array.from({ length: spikes }, (_, i) => ({ a: dir + (fan >= 3 ? (i / spikes) * TAU + rand(-0.25, 0.25) : rand(-fan, fan)), l: rand(0.3, 0.5) * k }));
    this.paint(0.24, (g2, u) => {
      for (const y of rays) {
        const p = polar(c, y.a, this.s * y.l * easeOut(u) * 0.5), e = polar(c, y.a, this.s * y.l * (0.35 + 0.65 * easeOut(u)));
        band(g2, [p.x, p.y, (p.x + e.x) / 2, (p.y + e.y) / 2, e.x, e.y], this.s * 0.05 * (1 - u), tone[0], 1 - u, TAIL);
      }
    }, delay);
  }
  /** A ring opening (or closing). `sq` < 1 lays it on the ground. */
  ring(c: Pt, tone: Tone, o: When & { r0?: number; r1?: number; w?: number; sq?: number } = {}) {
    const { r0 = 0.1, r1 = 0.6, w = 0.05, sq = 1, secs = 0.4, delay = 0 } = o;
    this.paint(secs, (g, u) => {
      const r = (r0 + (r1 - r0) * easeOut(u)) * this.s, a = r1 < r0 ? env(u, 0.2, 0.25) : 1 - u;
      g.ellipse(c.x, c.y, r, r * sq).stroke({ width: w * this.s * 2.4, color: tone[2], alpha: 0.25 * a });
      g.ellipse(c.x, c.y, r, r * sq).stroke({ width: Math.max(1, w * this.s * (1 - 0.6 * u)), color: tone[1], alpha: 0.9 * a });
    }, delay);
  }

  /** A glint: a long-armed star of light opening and shutting on a point. */
  glint(c: Pt, tone: Tone, o: When & { r?: number; ang?: number; thin?: number } = {}) {
    const { r = 0.6, ang = 0, thin = 0.07, secs = 0.4, delay = 0 } = o;
    this.paint(secs, (g, u) => {
      const k = u < 0.25 ? easeOut(u / 0.25) : 1 - easeIn((u - 0.25) / 0.75), R = r * this.s * (0.35 + 0.65 * k);
      for (const [f, i, a] of [[1, 2, 0.4], [0.8, 0, 0.95]] as const)
        for (const [turn, l] of [[0, 1], [Math.PI / 4, 0.42]] as const) {
          const w = thin * f, x = R * l * f;
          g.poly(put([1, 0, w, w, 0, 1, -w, w, -1, 0, -w, -w, 0, -1, w, -w], c.x, c.y, ang + turn, x), true).fill({ color: tone[i], alpha: a * k });
        }
    }, delay);
  }

  // ── deliveries ──

  /** Gathering before a move: glyphs (or motes) spiralling in to a point that
   *  brightens. */
  gather(c: Pt, tone: Tone, o: When & { n?: number; r?: number; glyph?: Glyph; size?: number; turn?: number; glow?: number } = {}) {
    const { n = 7, r = 0.6, glyph = ORB, size = 0.05, turn = 1.6, secs = 0.3, delay = 0, glow = 0.7 } = o;
    const set = Array.from({ length: this.n(n) }, (_, i) => ({ a: (i / this.n(n)) * TAU + rand(-0.2, 0.2), at: rand(0, 0.35), d: r * rand(0.8, 1.15), ph: rand(0, TAU) }));
    if (glow > 0) this.later(delay, () => this.t.charge(c, this.s * glow, tone[2], 0.45, secs));
    this.paint(secs, (g, u) => {
      for (const p of set) {
        const q = span(u, p.at, 1);
        if (q <= 0 || q >= 1) continue;
        const a = p.a + turn * easeIn(q), d = p.d * this.s * (1 - easeIn(q)), at = polar(c, a, d);
        glyph(g, at.x, at.y, a + Math.PI, this.s * size * (1 - 0.4 * q), tone, Math.min(1, q * 5), p.ph + u * 9);
      }
    }, delay);
  }
  /** Something thrown from `a` to `b`, arriving `delay + secs` in. `bow` bends
   *  its path sideways (of its length), `lob` throws it up the screen (squares). */
  fly(a: Pt, b: Pt, tone: Tone, o: When & { glyph?: Glyph; size?: number; bow?: number; lob?: number; spin?: number; tail?: number; tailW?: number; ease?: (x: number) => number; sparks?: number; done?: () => void } = {}) {
    const { glyph = SHARD, size = 0.16, bow = 0, lob = 0, spin = 0, tail = 0.3, tailW = size * 0.8, secs = 0.25, delay = 0, ease = easeIn, sparks = 14, done } = o;
    const cx = (a.x + b.x) / 2 - (b.y - a.y) * bow * 2, cy = (a.y + b.y) / 2 + (b.x - a.x) * bow * 2, ph = rand(0, TAU);
    const at = (u: number): Pt => {
      const v = 1 - u;
      return { x: v * v * a.x + 2 * v * u * cx + u * u * b.x, y: v * v * a.y + 2 * v * u * cy + u * u * b.y - 4 * lob * this.s * u * v };
    };
    let acc = 0;
    this.paint(secs, (g, u, time, dt) => {
      const f = ease(u), p = at(f), back = at(Math.max(0, f - 0.04)), ang = angleTo(back, f > 0.04 ? p : at(0.05));
      if (tail > 0 && f > 0.02) {
        const pts: number[] = [];
        for (let i = 0; i <= 8; i++) { const c = at(Math.max(0, f - tail * (1 - i / 8))); pts.push(c.x, c.y); }
        ribbon(g, pts, tailW * this.s, tone, 0.6, HEAD);
      }
      glyph(g, p.x, p.y, ang + spin * time, size * this.s * Math.min(1, 0.5 + u * 3), tone, Math.min(1, u * 8), ph + time * 14);
      acc += sparks * dt * 2 * this.q;
      for (; acc >= 1; acc--) this.spray(p, tone, { n: 1, v: 0.5, size: 4, life: 0.3, streak: false });
    }, delay);
    if (done) this.later(delay + secs, done);
  }
  /** A straight lance of light from `a` to `b`: shot out, held, fading. */
  beam(a: Pt, b: Pt, tone: Tone, o: When & { w?: number; draw?: number; taper?: Taper } = {}) {
    const { w = 0.1, secs = 0.3, delay = 0, draw = 0.25, taper = EVEN } = o;
    this.paint(secs, (g, u) => {
      const h = easeOut(clamp01(u / draw)), k = 1 - span(u, draw, 1), pts: number[] = [];
      for (let i = 0; i <= 6; i++) { const p = mix(a, b, (h * i) / 6); pts.push(p.x, p.y); }
      ribbon(g, pts, w * this.s * (0.35 + 0.65 * k), tone, Math.min(1, k * 1.6), taper);
    }, delay);
  }
  /** A whip, a tendril, a thread: out from `a` to `b` on a bow that snaps
   *  straight, then let go. */
  lash(a: Pt, b: Pt, tone: Tone, o: When & { w?: number; bow?: number; out?: number; wave?: number; taper?: Taper } = {}) {
    const { w = 0.06, bow = 0.25, secs = 0.4, delay = 0, out = 0.5, wave = 0, taper = TAIL } = o;
    const l = dist(a, b) || 1, nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l, ph = rand(0, TAU);
    this.paint(secs, (g, u) => {
      const h = easeOut(clamp01(u / out)), pts = curve(a, b, bow * (1 - h), 0, h, 16), fade = 1 - span(u, Math.max(out, 0.6), 1);
      if (wave) for (let i = 0; i < pts.length; i += 2) {
        const f = i / (pts.length - 2), off = Math.sin(f * 9 + ph - u * 10) * wave * this.s * Math.sin(Math.PI * f);
        pts[i] += nx * off; pts[i + 1] += ny * off;
      }
      ribbon(g, pts, w * this.s, tone, fade, taper);
    }, delay);
  }
  /** Lightning from `a` to `b`, re-rolled as it burns. */
  zap(a: Pt, b: Pt, tone: Tone, o: When & { w?: number; wild?: number; forks?: number } = {}) {
    const { w = 0.05, wild = 0.09, secs = 0.24, delay = 0, forks = 1 } = o;
    let pts: number[] = [], twigs: number[][] = [], f = 0;
    this.paint(secs, (g, u) => {
      if (f++ % 2 === 0) {
        pts = jag(a, b, wild, 8);
        twigs = Array.from({ length: forks }, () => {
          const i = 2 * (1 + Math.floor(Math.random() * 6)), p = { x: pts[i], y: pts[i + 1] };
          return jag(p, polar(p, angleTo(a, b) + rand(-1, 1), dist(a, b) * rand(0.12, 0.28)), 0.15, 4);
        });
      }
      const k = 1 - u * u;
      g.poly(pts, false).stroke({ width: w * this.s * 4, color: tone[2], alpha: 0.28 * k, join: "round" });
      g.poly(pts, false).stroke({ width: Math.max(1.2, w * this.s), color: tone[0], alpha: k, join: "round" });
      for (const q of twigs) g.poly(q, false).stroke({ width: Math.max(1, w * this.s * 0.6), color: tone[1], alpha: 0.85 * k });
    }, delay);
  }
  /** Little lightnings crawling round a card. */
  crackle(c: Pt, tone: Tone, o: When & { n?: number; r?: number; w?: number } = {}) {
    const { n = 4, r = 0.42, secs = 0.4, delay = 0, w = 0.028 } = o, m = this.n(n);
    let f = 0, set: number[][] = [];
    this.paint(secs, (g, u) => {
      if (f++ % 3 === 0) set = Array.from({ length: m }, () => {
        const a = rand(0, TAU), p = polar(c, a, r * this.s * rand(0.5, 1)), e = polar(c, a + rand(0.6, 1.5), r * this.s * rand(0.6, 1.1));
        return jag(p, e, 0.2, 5);
      });
      const k = 1 - u * u;
      for (const p of set) {
        g.poly(p, false).stroke({ width: w * this.s * 3.4, color: tone[2], alpha: 0.3 * k });
        g.poly(p, false).stroke({ width: Math.max(1, w * this.s), color: tone[0], alpha: 0.95 * k });
      }
    }, delay);
  }
  /** A charge along the board: speed streaks laid from `a` to `b`, the front
   *  bright, the tail catching up. */
  dash(a: Pt, b: Pt, tone: Tone, o: When & { n?: number; w?: number; wide?: number } = {}) {
    const { n = 5, w = 0.07, wide = 0.55, secs = 0.32, delay = 0 } = o, l = dist(a, b);
    if (l < 2) return;
    const nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l, m = Math.max(2, this.n(n));
    const set = Array.from({ length: m }, (_, i) => ({ off: ((i + 0.5) / m - 0.5) * wide * this.s, at: rand(0, 0.18), w: rand(0.6, 1.2) }));
    this.paint(secs, (g, u) => {
      for (const p of set) {
        const h = easeOut(span(u, p.at, 0.75)), q = smooth(span(u, 0.3 + p.at, 1));
        if (h - q < 0.02) continue;
        const f = mix(a, b, q), e = mix(a, b, h), x = nx * p.off, y = ny * p.off;
        ribbon(g, [f.x + x, f.y + y, (f.x + e.x) / 2 + x, (f.y + e.y) / 2 + y, e.x + x, e.y + y], w * p.w * this.s, tone, 0.85, HEAD);
      }
    }, delay);
  }

  // ── landings ──

  /** One cut: a tapering crescent swept across a card and thinning away. */
  slash(c: Pt, tone: Tone, o: When & { ang?: number; len?: number; w?: number; bow?: number } = {}) {
    const { ang = -0.7, len = 0.9, w = 0.13, bow = 0.2, secs = 0.36, delay = 0 } = o;
    const a = polar(c, ang + Math.PI, (len / 2) * this.s), b = polar(c, ang, (len / 2) * this.s);
    this.paint(secs, (g, u) => {
      const h = easeOut(clamp01(u / 0.28)), k = 1 - span(u, 0.35, 1);
      ribbon(g, curve(a, b, bow, 0.0 + 0.35 * span(u, 0.4, 1), h), w * this.s * (0.25 + 0.75 * k), tone, k);
    }, delay);
  }
  /** Claw marks: `n` cuts side by side, a breath apart. */
  claws(c: Pt, tone: Tone, o: When & { ang?: number; n?: number; len?: number; w?: number; gap?: number; bow?: number } = {}) {
    const { ang = 0.95, n = 3, len = 0.85, w = 0.075, gap = 0.17, bow = 0.12, secs = 0.4, delay = 0 } = o;
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * gap * this.s, mid = Math.abs(i - (n - 1) / 2) / Math.max(1, n - 1);
      this.slash({ x: c.x - Math.sin(ang) * off, y: c.y + Math.cos(ang) * off }, tone, { ang, len: len * (1 - 0.35 * mid), w, bow, secs, delay: delay + i * 0.022 });
    }
  }
  /** Drawn shapes thrown outward from a point. */
  scatter(c: Pt, tone: Tone, o: When & { glyph?: Glyph; n?: number; r?: number; size?: number; spin?: number; g?: number; dir?: number; fan?: number; r0?: number } = {}) {
    const { glyph = SHARD, n = 8, r = 0.7, r0 = 0.08, size = 0.1, spin = 3, g: fall = 0, dir = 0, fan = Math.PI, secs = 0.5, delay = 0 } = o, m = this.n(n);
    const set = Array.from({ length: m }, (_, i) => ({ a: fan >= 3 ? dir + (i / m) * TAU + rand(-0.3, 0.3) : dir + rand(-fan, fan), d: rand(0.6, 1.05), z: rand(0.7, 1.2), sp: rand(-spin, spin), ph: rand(0, TAU) }));
    this.paint(secs, (g, u, time) => {
      const e = easeOut(u);
      for (const p of set) {
        const q = polar(c, p.a, (r0 + (r - r0) * p.d * e) * this.s);
        glyph(g, q.x, q.y + fall * this.s * u * u, p.a + p.sp * time, size * p.z * this.s * (1 - 0.35 * u), tone, 1 - easeIn(u), p.ph + time * 10);
      }
    }, delay);
  }
  /** Shapes lifting off a card: a mending, a blessing, a haunting. */
  rise(c: Pt, tone: Tone, o: When & { glyph?: Glyph; n?: number; h?: number; size?: number; wide?: number; sway?: number; ang?: number } = {}) {
    const { glyph = ORB, n = 6, h = 0.8, size = 0.07, wide = 0.7, sway = 0.06, ang = UP, secs = 0.75, delay = 0 } = o, m = this.n(n);
    const set = Array.from({ length: m }, (_, i) => ({ x: ((i + 0.5) / m - 0.5) * wide + rand(-0.05, 0.05), at: rand(0, 0.35), z: rand(0.7, 1.2), ph: rand(0, TAU) }));
    this.paint(secs, (g, u, time) => {
      for (const p of set) {
        const q = span(u, p.at, p.at + 0.65);
        if (q <= 0 || q >= 1) continue;
        glyph(g, c.x + (p.x + sway * Math.sin(time * 7 + p.ph)) * this.s, c.y + (0.38 - h * easeOut(q)) * this.s, ang, size * p.z * this.s, tone, Math.sin(Math.PI * q), p.ph + time * 6);
      }
    }, delay);
  }
  /** Shapes coming down onto a card, each striking with a glint. `slant`: how
   *  far to one side they start, squares. */
  fall(c: Pt, tone: Tone, o: When & { glyph?: Glyph; n?: number; h?: number; size?: number; wide?: number; slant?: number; every?: number; hit?: boolean; tail?: number } = {}) {
    const { glyph = SHARD, n = 4, h = 1.2, size = 0.13, wide = 0.5, slant = 0.25, every = 0.06, secs = 0.2, delay = 0, hit = true, tail = 0.45 } = o, m = this.n(n);
    for (let i = 0; i < m; i++) {
      const to = { x: c.x + (((i * 0.618) % 1) - 0.5) * wide * this.s, y: c.y + rand(-0.22, 0.25) * this.s };
      this.fly({ x: to.x + slant * this.s, y: to.y - h * this.s }, to, tone, { glyph, size, tail, sparks: 0, secs, delay: delay + i * every,
        done: hit ? () => this.burst(to, tone, { k: 0.45, n: 5, spikes: 4 }) : undefined });
    }
  }
  /** Shapes circling a card. `sq` tilts the orbit; the far side goes dim. */
  orbit(c: Pt, tone: Tone, o: When & { glyph?: Glyph; n?: number; r?: number; r1?: number; size?: number; turns?: number; sq?: number; trail?: number; face?: number } = {}) {
    const { glyph = ORB, n = 4, r = 0.5, r1 = r, size = 0.08, turns = 0.8, sq = 0.4, secs = 0.8, delay = 0, trail = 0.7, face = Math.PI / 2 } = o, a0 = rand(0, TAU);
    this.paint(secs, (g, u, time) => {
      const a = env(u, 0.15, 0.3), R = (r + (r1 - r) * smooth(u)) * this.s, turn = a0 + turns * TAU * easeOut(u);
      for (let i = 0; i < n; i++) {
        const b = turn + (i / n) * TAU, near = 0.55 + 0.45 * Math.sin(b), x = c.x + Math.cos(b) * R, y = c.y + Math.sin(b) * R * sq;
        if (trail) ribbon(g, arc(c, R, R * sq, b - trail * Math.sign(turns), b, 7), size * 0.7 * this.s, tone, 0.5 * a * near, HEAD);
        glyph(g, x, y, b + face * Math.sign(turns), size * this.s * (0.75 + 0.25 * near), tone, a * near, time * 8 + i);
      }
    }, delay);
  }
  /** A drawn figure of light turning on a card or the ground: rings, a polygon,
   *  spokes. */
  sigil(c: Pt, tone: Tone, o: When & { r?: number; sides?: number; skip?: number; rings?: number; spokes?: number; spin?: number; sq?: number; w?: number } = {}) {
    const { r = 0.5, sides = 6, skip = 1, rings = 1, spokes = 0, spin = 1, sq = 1, w = 0.03, secs = 0.7, delay = 0 } = o, a0 = rand(0, TAU);
    this.paint(secs, (g, u) => {
      const k = env(u, 0.2, 0.35), R = r * this.s * (0.6 + 0.4 * easeOut(clamp01(u * 3))), rot = a0 + spin * u, wd = Math.max(1, w * this.s);
      const at = (i: number, d: number): [number, number] => [c.x + Math.cos(rot + (i / sides) * TAU) * R * d, c.y + Math.sin(rot + (i / sides) * TAU) * R * d * sq];
      for (let i = 0; i < rings; i++) g.ellipse(c.x, c.y, R * (1 - i * 0.24), R * (1 - i * 0.24) * sq);
      if (rings) g.stroke({ width: wd, color: tone[1], alpha: 0.85 * k });
      if (sides > 2) for (let i = 0; i < sides; i++) g.moveTo(...at(i, 0.98)).lineTo(...at(i + skip, 0.98));
      for (let i = 0; i < spokes; i++) g.moveTo(...at((i * sides) / spokes, 1.02)).lineTo(...at((i * sides) / spokes, 1.22));
      if (sides > 2 || spokes) g.stroke({ width: wd, color: tone[0], alpha: 0.9 * k });
      g.ellipse(c.x, c.y, R, R * sq).fill({ color: tone[2], alpha: 0.12 * k });
    }, delay);
  }
  /** Bands closing round a card and biting in: rope, vine, chain, silk. The far
   *  side of each is dim, behind it. */
  coils(c: Pt, tone: Tone, o: When & { n?: number; r?: number; w?: number; tilt?: number; thorns?: number } = {}) {
    const { n = 3, r = 0.44, w = 0.06, tilt = 0.18, thorns = 0, secs = 0.75, delay = 0 } = o;
    this.paint(secs, (g, u) => {
      const k = 1 - span(u, 0.7, 1);
      for (let i = 0; i < n; i++) {
        const q = easeOut(span(u, i * 0.07, 0.28 + i * 0.07));
        if (q <= 0) continue;
        const y = c.y + ((i + 0.5) / n - 0.5) * 0.72 * this.s, R = r * this.s * (1.5 - 0.5 * q), side = i % 2 ? -1 : 1, to = Math.PI * q;
        const front = arc({ x: c.x, y }, R * side, R * 0.3, Math.PI, Math.PI - to, 12);
        for (let j = 0; j < front.length; j += 2) front[j + 1] += (front[j] - c.x) * tilt * side;
        band(g, arc({ x: c.x, y }, R * side, R * 0.3, Math.PI, Math.PI + to, 8), w * 0.7 * this.s, tone[2], 0.4 * k, EVEN);
        ribbon(g, front, w * this.s, tone, k, EVEN);
        for (let j = 1; j <= thorns; j++) {
          const f = Math.floor((j / (thorns + 1)) * 12) * 2;
          if (q > 0.9) g.poly(put([0, -1, 0.35, 0.2, -0.35, 0.2], front[f], front[f + 1], 0.3 * side * (j % 2 ? 1 : -1), w * 1.7 * this.s), true).fill({ color: tone[1], alpha: 0.9 * k });
        }
      }
    }, delay);
  }
  /** A plate of light standing up on a card. */
  plate(c: Pt, tone: Tone, o: When & { shape?: readonly number[]; r?: number; mark?: Glyph; from?: number } = {}) {
    const { shape = KITE, r = 0.42, mark, secs = 0.7, delay = 0, from = 0.25 } = o;
    this.paint(secs, (g, u) => {
      const q = easeOut(clamp01(u / 0.28)), k = env(u, 0.12, 0.4), R = r * this.s * (1.25 - 0.25 * q), y = c.y + from * (1 - q) * this.s;
      const pts = put(shape, c.x, y, 0, R);
      g.poly(pts, true).fill({ color: tone[2], alpha: 0.26 * k }).poly(pts, true).stroke({ width: Math.max(3, this.s * 0.1), color: tone[2], alpha: 0.28 * k, join: "round" });
      g.poly(pts, true).stroke({ width: Math.max(1.3, this.s * 0.032), color: tone[0], alpha: 0.95 * k, join: "round" });
      g.poly(put(shape, c.x, y, 0, R * 0.8), true).stroke({ width: 1, color: tone[1], alpha: 0.55 * k, join: "round" });
      if (mark) mark(g, c.x, y, UP, R * 0.42, tone, k, 0);
      // A sheen running up it as it sets.
      const f = span(u, 0.25, 0.6);
      if (f > 0 && f < 1) band(g, [c.x - R * 0.6, y + R * (0.9 - 1.7 * f), c.x, y + R * (0.75 - 1.7 * f), c.x + R * 0.6, y + R * (0.6 - 1.7 * f)], this.s * 0.09, tone[0], 0.6 * Math.sin(Math.PI * f));
    }, delay);
  }
  /** A bubble of light round a card. */
  dome(c: Pt, tone: Tone, o: When & { r?: number; bands?: number } = {}) {
    const { r = 0.55, bands = 0, secs = 0.8, delay = 0 } = o;
    this.paint(secs, (g, u, time) => {
      const k = env(u, 0.15, 0.35), R = r * this.s * (0.75 + 0.25 * easeOut(clamp01(u * 3.5)));
      g.circle(c.x, c.y, R).fill({ color: tone[2], alpha: 0.13 * k }).circle(c.x, c.y, R).stroke({ width: this.s * 0.09, color: tone[2], alpha: 0.24 * k });
      g.circle(c.x, c.y, R).stroke({ width: Math.max(1.2, this.s * 0.025), color: tone[1], alpha: 0.9 * k });
      ribbon(g, arc(c, R * 0.84, R * 0.84, 3.5, 4.5), this.s * 0.05, tone, 0.8 * k);
      for (let i = 0; i < bands; i++) ribbon(g, arc(c, R, R * (0.2 + 0.25 * i), time * 5 + i * 2, time * 5 + i * 2 + 2.2), this.s * 0.04, tone, 0.75 * k, HEAD);
    }, delay);
  }
  /** Cracks running out from a point: dark for real, lit along their lips. */
  cracks(c: Pt, tone: Tone, o: When & { n?: number; r?: number; dir?: number; fan?: number; w?: number } = {}) {
    const { n = 6, r = 0.55, dir = 0, fan = Math.PI, w = 0.05, secs = 0.7, delay = 0 } = o;
    const set = Array.from({ length: n }, (_, i) => {
      const a = fan >= 3 ? (i / n) * TAU + rand(-0.3, 0.3) : dir + ((i + 0.5) / n - 0.5) * 2 * fan;
      return jag(c, polar(c, a, r * this.s * rand(0.7, 1.05)), 0.12, 5);
    });
    const cut = (p: number[], q: number) => p.slice(0, Math.max(4, 2 * Math.ceil((p.length / 2) * q)));
    this.paint(secs, (g, u) => {
      const q = easeOut(clamp01(u / 0.2)), k = 1 - span(u, 0.5, 1);
      for (const p of set) band(g, cut(p, q), w * 1.9 * this.s, 0x070403, 0.75 * k, TAIL);
    }, delay, true);
    this.paint(secs, (g, u) => {
      const q = easeOut(clamp01(u / 0.2)), k = 1 - span(u, 0.3, 1);
      for (const p of set) { band(g, cut(p, q), w * 1.6 * this.s, tone[2], 0.45 * k, TAIL); band(g, cut(p, q), Math.max(1, w * 0.5 * this.s), tone[0], 0.9 * k, TAIL); }
    }, delay);
  }
  /** Wind or force turning about a point: `arms` ribbons wound `turns` round,
   *  opening from r0 to r1 (or drawing in, when r1 < r0). */
  swirl(c: Pt, tone: Tone, o: When & { arms?: number; turns?: number; r0?: number; r1?: number; w?: number; sq?: number; way?: number } = {}) {
    const { arms = 3, turns = 0.7, r0 = 0.12, r1 = 0.6, w = 0.06, sq = 1, way = 1, secs = 0.5, delay = 0 } = o, a0 = rand(0, TAU);
    this.paint(secs, (g, u) => {
      const k = env(u, 0.15, 0.45), h = easeOut(u);
      for (let i = 0; i < arms; i++) {
        const pts: number[] = [];
        for (let j = 0; j <= 12; j++) {
          const f = j / 12, q = clamp01(h - 0.35 * (1 - f)), a = a0 + way * ((i / arms) * TAU + q * turns * TAU + f * 0.7), d = (r0 + (r1 - r0) * q) * this.s;
          pts.push(c.x + Math.cos(a) * d, c.y + Math.sin(a) * d * sq);
        }
        ribbon(g, pts, w * this.s, tone, 0.85 * k, BOTH);
      }
    }, delay);
  }
  /** Tongues of fire standing on a card. */
  flames(c: Pt, tone: Tone, o: When & { n?: number; h?: number; wide?: number; base?: number } = {}) {
    const { n = 5, h = 0.7, wide = 0.8, base = 0.42, secs = 0.6, delay = 0 } = o, m = Math.max(3, this.n(n));
    const set = Array.from({ length: m }, (_, i) => ({ x: ((i + 0.5) / m - 0.5) * wide, h: h * rand(0.65, 1.1), w: rand(0.16, 0.26) * (wide / 0.8), ph: rand(0, TAU), at: rand(0, 0.15) }));
    this.paint(secs, (g, u, time) => {
      const k = env(u, 0.12, 0.55);
      for (const [scale, i, a] of [[1, 2, 0.42], [0.68, 1, 0.55], [0.34, 0, 0.7]] as const)
        for (const p of set) {
          const q = easeOut(span(u, p.at, p.at + 0.25)) * (1 - 0.6 * span(u, 0.55, 1)), w = p.w * scale * this.s;
          const H = p.h * scale * q * this.s * (0.85 + 0.15 * Math.sin(time * 26 + p.ph)), lean = Math.sin(time * 13 + p.ph) * w * 0.55;
          const x = c.x + p.x * this.s, y = c.y + base * this.s;
          if (H < 1) continue;
          g.moveTo(x - w / 2, y).quadraticCurveTo(x - w * 0.6, y - H * 0.45, x + lean, y - H).quadraticCurveTo(x + w * 0.65, y - H * 0.4, x + w / 2, y)
            .quadraticCurveTo(x, y + w * 0.35, x - w / 2, y).fill({ color: tone[i], alpha: a * k });
        }
    }, delay);
  }
  /** Soft puffs: mist, smoke, dust, steam. `dark` draws them as real smoke. */
  puffs(c: Pt, tone: Tone, o: When & { n?: number; r?: number; size?: number; dx?: number; dy?: number; a?: number; dark?: boolean } = {}) {
    const { n = 6, r = 0.4, size = 0.2, dx = 0, dy = -0.2, a = 0.3, dark = false, secs = 0.7, delay = 0 } = o, m = this.n(n);
    const set = Array.from({ length: m }, (_, i) => ({ p: polar({ x: 0, y: 0 }, (i / m) * TAU + rand(-0.4, 0.4), r * rand(0.25, 1)), z: rand(0.7, 1.25), at: rand(0, 0.2) }));
    this.paint(secs, (g, u) => {
      for (const p of set) {
        const q = span(u, p.at, 1), x = c.x + (p.p.x * (0.6 + 0.5 * easeOut(q)) + dx * q) * this.s, y = c.y + (p.p.y * (0.6 + 0.5 * easeOut(q)) + dy * q) * this.s;
        const k = Math.sin(Math.PI * Math.sqrt(q)) * a, z = size * p.z * (0.6 + 0.7 * q) * this.s;
        // Soft-edged: many faint skins, never a disc with a rim.
        for (const [f, h] of [[1.5, 0], [1.2, 0], [0.92, 0], [0.64, 1], [0.38, 1]] as const) g.circle(x, y, z * f).fill({ color: dark ? tone[3 - h] : tone[2 - h], alpha: k * 0.24 });
      }
    }, delay, dark);
  }
  /** A front rolling from `a` along `ang`, `wide` across, `reach` far: a wave,
   *  a gust, a shock through the ground. `curl` bends its wings back. */
  front(a: Pt, ang: number, tone: Tone, o: When & { wide?: number; reach?: number; w?: number; curl?: number; lines?: number; foam?: number } = {}) {
    const { wide = 1, reach = 1.2, w = 0.14, curl = 0.25, lines = 2, foam = 0, secs = 0.45, delay = 0 } = o, ux = Math.cos(ang), uy = Math.sin(ang);
    let acc = 0;
    this.paint(secs, (g, u, time, dt) => {
      const k = env(u, 0.12, 0.45);
      for (let i = lines - 1; i >= 0; i--) {
        const d = reach * easeOut(clamp01(u * 1.05 - i * 0.09)) * this.s, pts: number[] = [];
        if (d < 1) continue;
        for (let j = 0; j <= 12; j++) {
          const f = (j / 12) * 2 - 1, side = (f * wide * this.s) / 2, fwd = d - f * f * curl * this.s + Math.sin(f * 7 + time * 16 + i) * 0.025 * this.s;
          pts.push(a.x + ux * fwd - uy * side, a.y + uy * fwd + ux * side);
        }
        ribbon(g, pts, w * (1 - i * 0.3) * this.s, tone, k * (1 - i * 0.35), BOTH);
        if (i === 0 && foam) for (acc += foam * 60 * dt * this.q; acc >= 1; acc--) {
          const j = 2 * Math.floor(Math.random() * 13);
          this.spray({ x: pts[j], y: pts[j + 1] }, tone, { n: 1, v: 1.5, dir: ang, fan: 0.9, size: 5, life: 0.35, streak: false, g: 5 });
        }
      }
    }, delay);
  }
  /** A shaft of light standing on a card. */
  pillar(c: Pt, tone: Tone, o: When & { w?: number; h?: number; from?: "sky" | "ground" } = {}) {
    const { w = 0.4, h = 1.5, from = "sky", secs = 0.5, delay = 0 } = o;
    this.paint(secs, (g, u) => {
      const q = easeOut(clamp01(u / 0.25)), k = env(u, 0.1, 0.6), base = c.y + 0.36 * this.s, top = base - h * this.s;
      const y0 = from === "sky" ? top : base - h * q * this.s, y1 = from === "sky" ? top + h * q * this.s : base, W = w * this.s * (0.5 + 0.5 * k);
      for (const [f, i, a] of [[1, 2, 0.2], [0.6, 1, 0.3], [0.22, 0, 0.75]] as const)
        g.poly([c.x - W * f * 0.34, y0, c.x + W * f * 0.34, y0, c.x + (W * f) / 2, y1, c.x - (W * f) / 2, y1], true).fill({ color: tone[i], alpha: a * k });
      g.ellipse(c.x, base, W * 0.9 * q, W * 0.24 * q).fill({ color: tone[1], alpha: 0.3 * k });
    }, delay);
  }
  /** Life (or force) drawn along a curve from `a` to `b`. */
  drain(a: Pt, b: Pt, tone: Tone, o: When & { n?: number; w?: number; glyph?: Glyph; size?: number } = {}) {
    const { n = 3, w = 0.05, glyph = ORB, size = 0.055, secs = 0.45, delay = 0 } = o;
    for (let i = 0; i < n; i++)
      this.fly(a, b, tone, { glyph, size, tailW: w, tail: 0.35, bow: (i - (n - 1) / 2) * 0.16 + rand(-0.04, 0.04), secs: secs * 0.8, delay: delay + (i * secs * 0.2) / n, ease: smooth, sparks: 5 });
  }
  /** Arrow-heads stacked and climbing: something made faster or stronger.
   *  `ang` is the way they point. */
  chevrons(c: Pt, tone: Tone, o: When & { n?: number; ang?: number; r?: number; w?: number; run?: number } = {}) {
    const { n = 3, ang = UP, r = 0.22, w = 0.055, run = 0.6, secs = 0.6, delay = 0 } = o;
    this.paint(secs, (g, u) => {
      for (let i = 0; i < n; i++) {
        const q = span(u, i * 0.12, 0.62 + i * 0.12);
        if (q <= 0 || q >= 1) continue;
        const p = polar(c, ang, (easeOut(q) - 0.5) * run * this.s), l = polar(p, ang + 2.45, r * this.s), e = polar(p, ang - 2.45, r * this.s);
        ribbon(g, [l.x, l.y, (l.x + p.x) / 2, (l.y + p.y) / 2, p.x, p.y, (e.x + p.x) / 2, (e.y + p.y) / 2, e.x, e.y], w * this.s, tone, Math.sin(Math.PI * q), EVEN);
      }
    }, delay);
  }
  /** Cross-hairs closing on a card. */
  aim(c: Pt, tone: Tone, o: When & { r?: number } = {}) {
    const { r = 0.42, secs = 0.4, delay = 0 } = o;
    this.paint(secs, (g, u) => {
      const k = env(u, 0.15, 0.25), R = r * this.s * (1.7 - 0.7 * easeOut(clamp01(u * 1.8)));
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + 0.8 * (1 - easeOut(clamp01(u * 1.8)));
        g.poly(arc(c, R, R, a + 0.35, a + 1.22, 5), false).stroke({ width: Math.max(1.2, 0.035 * this.s), color: tone[1], alpha: 0.95 * k });
        const p = polar(c, a, R * 1.2), e = polar(c, a, R * 0.62);
        g.moveTo(p.x, p.y).lineTo(e.x, e.y).stroke({ width: Math.max(1.2, 0.03 * this.s), color: tone[0], alpha: 0.95 * k });
      }
    }, delay);
  }
  /** A web strung over a card from its middle: silk, wire. */
  web(c: Pt, tone: Tone, o: When & { r?: number; spokes?: number; rings?: number } = {}) {
    const { r = 0.5, spokes = 7, rings = 3, secs = 0.75, delay = 0 } = o, a0 = rand(0, TAU);
    const sp = Array.from({ length: spokes }, (_, i) => ({ a: a0 + (i / spokes) * TAU + rand(-0.15, 0.15), d: rand(0.85, 1.12) }));
    this.paint(secs, (g, u) => {
      const q = easeOut(clamp01(u / 0.25)), k = 1 - span(u, 0.6, 1), R = r * this.s * q;
      for (const p of sp) { const e = polar(c, p.a, R * p.d); g.moveTo(c.x, c.y).lineTo(e.x, e.y); }
      g.stroke({ width: Math.max(1, 0.022 * this.s), color: tone[0], alpha: 0.9 * k });
      for (let j = 1; j <= rings; j++) for (let i = 0; i < spokes; i++) {
        const f = (j / (rings + 0.3)) * R, p = sp[i], e = sp[(i + 1) % spokes], A = polar(c, p.a, f * p.d), B = polar(c, e.a, f * e.d), M = polar(c, (p.a + e.a + (i === spokes - 1 ? TAU : 0)) / 2, f * 0.8);
        g.moveTo(A.x, A.y).quadraticCurveTo(M.x, M.y, B.x, B.y);
      }
      g.stroke({ width: Math.max(1, 0.018 * this.s), color: tone[1], alpha: 0.75 * k });
      g.circle(c.x, c.y, R).fill({ color: tone[2], alpha: 0.1 * k });
    }, delay);
  }
}

// ── Making a signature ──────────────────────────────────────────────────────

export interface Move {
  /** The delivery: arrives exactly `T` seconds in. */
  deliver?(p: Painter, T: number): void;
  land(p: Painter): void;
  shake?: number;
  lunge?: boolean;
}

/** An epic's Special. */
export const epic = (mv: Move): Signature => made(mv, 1, 0.9);
/** A rare's Talent: smaller, and over sooner. */
export const talent = (mv: Move): Signature => made(mv, 0.86, 0.75);

function made(mv: Move, scale: number, settle: number): Signature {
  const { deliver } = mv;
  return {
    ...(deliver ? { deliver: (t: FxTools, m: SigMoment, T: number) => deliver(new Painter(t, m, scale), T) } : {}),
    land: (t, m) => mv.land(new Painter(t, m, scale)),
    shake: mv.shake ?? 0.8,
    lunge: mv.lunge ?? true,
    settle,
  };
}
