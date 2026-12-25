/** GALE's epics' Specials and rares' Talents (see ../kit.ts). Air, and never
 *  water: it is drawn as long thin streams that part and close, by what it
 *  carries (feathers, leaves, grit) and by where it leaves a card standing. No
 *  rings opening on the ground, no drops. */
import type { Signature } from "../types";
import {
  angleTo, arc, BOTH, clamp01, curve, dist, easeIn, easeOut, env, epic, FEATHER, HEAD, LEAF, mix, ORB, Painter, polar, rand, ribbon, SHARD, smooth, span,
  TAIL, talent, TAU, UP, type Glyph, type Tone,
} from "../kit";
import type { Pt } from "../../looks/types";

const AIR: Tone = [0xffffff, 0xd2f0ff, 0x86cdf2, 0x2e6a92];
const SKY: Tone = [0xf2fbff, 0x9adcff, 0x3ca4e8, 0x12406e];
const PLUME: Tone = [0xffeccc, 0xffaa4a, 0xe86a14, 0x5e2408];
const PURPLE: Tone = [0xf8ecff, 0xcf9cff, 0x8a40e6, 0x2c0c56];
const GRIT: Tone = [0xfff2d8, 0xe6c48e, 0xa87a40, 0x44301a];
const CHAFF: Tone = [0xfffcf0, 0xf2e8d0, 0xc4ae84, 0x5a4a30];
const TALON: Tone = [0xf6ffe2, 0xbcf06a, 0x5cae2a, 0x1e420c];

/** Wind along a line: `n` thin streams, each on its own bow, none together. */
function stream(p: Painter, a: Pt, b: Pt, tone: Tone, o: { n?: number; wide?: number; w?: number; delay?: number; secs?: number; len?: number; curl?: number } = {}) {
  const { n = 6, wide = 0.7, w = 0.045, delay = 0, secs = 0.45, len = 0.5, curl = 0 } = o, l = dist(a, b) || 1, nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l, m = Math.max(3, p.n(n));
  const set = Array.from({ length: m }, (_, i) => ({ o: ((i + 0.5) / m - 0.5) * wide * p.s, b: rand(-0.12, 0.12), at: rand(0, 0.3), z: rand(0.6, 1.3), end: rand(0.9, 1.1), c: rand(-1, 1) * curl }));
  p.paint(secs, (g, u) => {
    for (const s of set) {
      const q = smooth(span(u, s.at, s.at + 0.7)); if (q <= 0.01 || q >= 1) continue;
      const f1 = Math.min(1, q * (1 + len)), f0 = Math.max(0, q * (1 + len) - len); if (f1 - f0 < 0.02) continue;
      const A = { x: a.x + nx * s.o * 0.7, y: a.y + ny * s.o * 0.7 }, B = mix(A, { x: b.x + nx * (s.o * 1.15 + s.c * p.s), y: b.y + ny * (s.o * 1.15 + s.c * p.s) }, s.end);
      ribbon(g, curve(A, B, s.b, f0, f1, 12), w * s.z * p.s, tone, 0.85 * env(q, 0.1, 0.3), BOTH);
    }
  }, delay);
}
/** A small cyclone standing on a card: streams climbing round it, wider as they
 *  go, open at the top. */
function twister(p: Painter, c: Pt, tone: Tone, o: { h?: number; r?: number; delay?: number; secs?: number; arms?: number; w?: number; way?: number } = {}) {
  const { h = 1.15, r = 0.45, delay = 0, secs = 0.6, arms = 4, w = 0.055, way = 1 } = o;
  p.paint(secs, (g, u, time) => {
    const k = env(u, 0.15, 0.35), up = easeOut(clamp01(u * 2.2));
    for (let i = 0; i < arms; i++) {
      const pts: number[] = [], lag = (i / arms) * TAU, s = 0.12 * ((i * 2) % arms) / arms;
      for (let j = 0; j <= 16; j++) { const v = s + (j / 16) * (0.85 - s) * up, a = way * (v * 8 - time * 13) + lag, R = r * (0.22 + 0.78 * v) * p.s; pts.push(c.x + Math.cos(a) * R, c.y + (0.42 - h * v) * p.s + Math.sin(a) * R * 0.3); }
      ribbon(g, pts, w * p.s, tone, 0.8 * k, BOTH);
    }
  }, delay);
}
/** Carried off the way the wind went: a shoved card's own wake, to where it
 *  now stands. */
function shoved(p: Painter, f: Pt & { to: Pt }, tone: Tone, delay: number) {
  if (dist(f, f.to) > 2) stream(p, f, polar(f.to, angleTo(f, f.to), 0.2 * p.s), tone, { n: 5, wide: 0.75, delay, secs: 0.42, w: 0.05 });
}
/** WEAKENed: the strength goes out of it, streams falling off its shoulders. */
function sag(p: Painter, c: Pt, tone: Tone, delay: number) {
  p.paint(0.5, (g, u) => { const k = env(u, 0.15, 0.4), q = easeOut(u); for (let i = 0; i < 4; i++) { const s = i % 2 ? 1 : -1, x = s * (0.12 + 0.13 * (i >> 1)); ribbon(g, curve({ x: c.x + x * p.s, y: c.y + (-0.3 + 0.2 * q) * p.s }, { x: c.x + (x + s * 0.12) * p.s, y: c.y + (0.0 + 0.42 * q) * p.s }, -0.12 * s, 0, 1, 7), 0.045 * p.s, tone, 0.8 * k, TAIL); } }, delay);
}
/** STUNned: three motes going round over its head. */
const stun = (p: Painter, c: Pt, tone: Tone, delay: number) => p.orbit({ x: c.x, y: c.y - 0.3 * p.s }, tone, { glyph: FEATHER, n: 3, r: 0.32, size: 0.08, sq: 0.35, turns: 1.1, trail: 0.4, delay, secs: 0.5 });
/** Feathers let go of, tumbling down the air. */
const moult = (p: Painter, c: Pt, tone: Tone, delay: number, n = 6) => p.scatter(c, tone, { glyph: FEATHER, n, size: 0.11, r: 0.75, g: 0.4, spin: 4, delay, secs: 0.65 });
/** A bird by the two strokes of its wings. */
const BIRD: Glyph = (g, x, y, ang, r, tone, a) => {
  const c = { x, y }, up = 0.5 + 0.5 * Math.sin((x + y) * 0.13);
  for (const s of [-1, 1]) {
    const w = polar(c, ang + s * (0.9 + 0.35 * up), r * 0.75), t = polar(c, ang + s * (2.0 + 0.3 * up), r * 1.15), pts: number[] = [];
    for (let i = 0; i <= 8; i++) { const v = i / 8, q = mix(mix(c, w, v), mix(w, t, v), v); pts.push(q.x, q.y); }
    ribbon(g, pts, r * 0.42, tone, a, TAIL);
  }
};
/** One long pinion of light. */
const quill = (p: Painter, c: Pt, ang: number, r0: number, r1: number, tone: Tone, o: { secs?: number; delay?: number; bow?: number; w?: number } = {}) =>
  p.paint(o.secs ?? 0.5, (g, u) => { const h = easeOut(clamp01(u * 2.4)), k = env(u, 0.1, 0.4); ribbon(g, curve(polar(c, ang, r0 * p.s), polar(c, ang, (r0 + (r1 - r0) * h) * p.s), o.bow ?? 0.1, 0, 1, 9), (o.w ?? 0.13) * p.s, tone, 0.85 * k, (v) => Math.sin(Math.PI * Math.pow(v, 0.6))); }, o.delay ?? 0);
/** A bounce: the wind's path from card to card, a spiral thrown about it. */
function carom(p: Painter, a: Pt, b: Pt, tone: Tone, delay: number, secs: number, bow: number) {
  const l = dist(a, b) || 1, nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l, line = curve(a, b, bow, 0, 1, 26);
  p.paint(secs, (g, u) => {
    const h = easeOut(clamp01(u * 2)), t = smooth(span(u, 0.4, 1)), i0 = Math.floor(t * 26), i1 = Math.ceil(h * 26); if (i1 - i0 < 2) return;
    ribbon(g, line.slice(i0 * 2, (i1 + 1) * 2), 0.08 * p.s, tone, 0.9, HEAD);
    for (const o of [0, Math.PI]) { const pts: number[] = []; for (let i = i0; i <= i1; i++) { const f = i / 26, off = Math.sin(f * 15 + o) * 0.17 * Math.sin(Math.PI * f) * p.s; pts.push(line[i * 2] + nx * off, line[i * 2 + 1] + ny * off); } ribbon(g, pts, 0.04 * p.s, tone, 0.75, HEAD); }
  }, delay);
}

export const GALE_EPICS: Record<string, Signature> = {
  // GLIDE RUSH (Talent): he leans on it and it takes him: long level streams
  // splitting round where he was about to be hit.
  gale_hawk: talent({
    shake: 0.1,
    land(p) {
      const c = p.end, back = polar(c, p.ahead + Math.PI, 0.95 * p.s), fore = polar(c, p.ahead, 0.8 * p.s);
      p.dim(c, { a: 0.28 });
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) p.paint(0.6, (g, u) => { const q = smooth(span(u, i * 0.08, 0.75 + i * 0.08)), f1 = Math.min(1, q * 1.6), f0 = Math.max(0, q * 1.6 - 0.6); if (f1 - f0 > 0.02) ribbon(g, curve(back, fore, s * (0.13 + 0.09 * i), f0, f1, 16), (0.075 - 0.015 * i) * p.s, i === 1 ? PLUME : AIR, 0.9 * env(u, 0.1, 0.3), BOTH); });
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) quill(p, c, p.ahead + s * (1.45 + 0.3 * i), 0.12, 0.72 - 0.08 * i, PLUME, { bow: s * 0.14, delay: 0.05 + i * 0.03, secs: 0.5 });
      p.chevrons(c, AIR, { n: 2, ang: p.ahead, delay: 0.2, secs: 0.5 });
    },
  }),
  // EXTINGUISHER: a flicker past, one flat cut, and the light on it goes out.
  gale_vaga: epic({
    shake: 0.9,
    deliver(p, T) { p.foes.forEach((f) => { stream(p, p.me, polar(f, p.ahead, 0.3 * p.s), AIR, { n: 5, wide: 0.5, delay: T * 0.35, secs: T * 0.65 }); p.gather(f, PLUME, { n: 5, r: 0.55, glow: 0.5, secs: T }); }); p.scatter(p.me, PLUME, { glyph: LEAF, n: 6, size: 0.09, r: 0.7, delay: T * 0.35, secs: 0.4 }); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        const a = angleTo(p.me, f) + 1.35;
        p.paint(0.5, (g, u) => { const h = easeOut(clamp01(u / 0.14)), k = 1 - span(u, 0.35, 1); ribbon(g, curve(polar(f, a + Math.PI, 0.85 * p.s), polar(f, a, 0.85 * p.s), 0.05, 0.6 * span(u, 0.3, 1), h, 16), 0.1 * p.s * k, AIR, k, BOTH); }, d);
        p.glint(f, AIR, { r: 0.7, ang: a, delay: d + 0.03, secs: 0.3 });
        // Snuffed: what glow there was closes to a point, and a thread of smoke.
        p.paint(0.4, (g, u) => { const r = (0.6 - 0.56 * easeIn(u)) * p.s; g.circle(f.x, f.y, r).fill({ color: 0x03060a, alpha: 0.34 * env(u, 0.2, 0.25) }); }, d + 0.08, true);
        p.ring(f, PLUME, { r0: 0.6, r1: 0.04, secs: 0.4, w: 0.045, delay: d + 0.08 });
        p.paint(0.42, (g, u, time) => { const pts: number[] = []; for (let i = 0; i <= 9; i++) pts.push(f.x + Math.sin(i * 0.8 - time * 8) * 0.012 * i * p.s, f.y - (0.095 * i * easeOut(u)) * p.s); ribbon(g, pts, 0.05 * p.s, AIR, 0.7 * env(u, 0.2, 0.5), TAIL); }, d + 0.42);
        p.scatter(f, PLUME, { glyph: LEAF, n: 7, size: 0.09, r: 0.8, g: 0.4, delay: d + 0.04, secs: 0.6 });
      });
    },
  }),
  // HORN TOSS: under them, and up. They hang a moment at the top of it.
  gale_buf: epic({
    shake: 1.7,
    deliver(p, T) { p.foes.forEach((f) => stream(p, p.me, f, GRIT, { n: 6, wide: 0.75, delay: T * 0.4, secs: T * 0.6 })); p.puffs({ x: p.me.x, y: p.me.y + 0.3 * p.s }, GRIT, { n: 6, size: 0.2, dy: -0.1, a: 0.26, secs: T }); },
    land(p) {
      p.each(p.foes, 0.13, (f, d) => {
        p.dim(f, { a: 0.36, r: 0.6, delay: d });
        for (const s of [-1, 1]) p.paint(0.55, (g, u) => { const h = easeOut(clamp01(u / 0.3)), k = 1 - span(u, 0.4, 1); ribbon(g, curve({ x: f.x + s * 0.12 * p.s, y: f.y + 0.5 * p.s }, { x: f.x + s * 0.2 * p.s, y: f.y - 0.72 * p.s }, s * 0.36, 0.5 * span(u, 0.4, 1), h, 14), 0.13 * p.s, GRIT, k, TAIL); }, d);
        p.burst({ x: f.x, y: f.y + 0.2 * p.s }, GRIT, { k: 1.1 * f.k, n: 11, dir: UP, fan: 0.8, delay: d + 0.02 });
        for (let i = 0; i < 5; i++) stream(p, { x: f.x + (i - 2) * 0.2 * p.s, y: f.y + 0.45 * p.s }, { x: f.x + (i - 2) * 0.26 * p.s, y: f.y - 0.85 * p.s }, AIR, { n: 1, wide: 0.05, w: 0.03, delay: d + 0.05 + i * 0.015, secs: 0.4 });
        moult(p, { x: f.x, y: f.y - 0.4 * p.s }, PLUME, d + 0.14);
        stun(p, f, PLUME, d + 0.32);
      });
    },
  }),
  // PURPLE WIND SURGE: four gusts on each other's heels, and every one moves
  // them a little further.
  gale_angale: epic({
    shake: 1.2,
    lunge: false,
    deliver(p, T) { for (const s of [-1, 1]) for (let i = 0; i < 4; i++) quill(p, p.me, p.ahead + s * (0.95 + 0.34 * i), 0.15, 0.95 - 0.1 * i, PURPLE, { secs: T, bow: s * 0.15, w: 0.11 }); p.gather(p.me, PURPLE, { n: 8, secs: T * 0.8 }); },
    land(p) {
      const reach = Math.max(1.4, ...p.foes.map((f) => dist(p.me, f) / p.s + 0.6)), side = p.ahead + Math.PI / 2, wide = Math.max(1.2, 2 * Math.max(0, ...p.foes.map((f) => Math.abs((f.x - p.me.x) * Math.cos(side) + (f.y - p.me.y) * Math.sin(side)) / p.s)) + 0.8);
      for (let i = 0; i < 4; i++) p.front(polar(p.me, p.ahead, 0.2 * p.s), p.ahead, PURPLE, { wide, reach, w: 0.09, curl: 0.35, lines: 1, delay: i * 0.1, secs: 0.42 });
      p.each(p.foes, 0.03, (f, d) => {
        p.dim(f, { a: 0.34 });
        for (let i = 0; i < 4; i++) p.slash(polar(f, side, rand(-0.2, 0.2) * p.s), PURPLE, { ang: p.ahead + rand(-0.35, 0.35), len: 0.7, w: 0.07, bow: i % 2 ? 0.16 : -0.16, delay: d + 0.06 + i * 0.1, secs: 0.26 });
        shoved(p, f, PURPLE, d + 0.3);
        sag(p, f.to, PURPLE, d + 0.42);
      });
    },
  }),
  // VISION OF FEAR: something opens behind him and looks at all of them. No
  // blow. They are smaller after it.
  gale_guan: epic({
    shake: 0.7,
    lunge: false,
    deliver(p, T) { eye(p, { x: p.me.x, y: p.me.y - 0.1 * p.s }, 0.62, PURPLE, T + 0.25, 0, p.ahead); for (let i = 0; i < 7; i++) quill(p, p.me, UP + (i - 3) * 0.36, 0.42, 0.88, PLUME, { secs: T + 0.1, w: 0.09, bow: (i - 3) * 0.03 }); },
    land(p) {
      p.each(p.foes, 0.05, (f, d) => {
        p.dim(f, { a: 0.42, r: 0.68, secs: 0.85 });
        p.paint(0.45, (g, u) => { const a = angleTo(p.me, f), k = env(u, 0.15, 0.5); for (const o of [-1, 0, 1]) { const e = polar(f, a + Math.PI / 2, o * 0.36 * p.s); ribbon(g, curve(p.me, e, o * 0.04, 0.25, 1, 8), (o ? 0.03 : 0.06) * p.s, PURPLE, 0.55 * k, HEAD); } }, d);
        eye(p, f, 0.42, PURPLE, 0.55, d + 0.08, p.ahead);
        p.ring(f, PURPLE, { r0: 0.75, r1: 0.4, secs: 0.4, delay: d + 0.12, w: 0.04 });
        sag(p, f, PURPLE, d + 0.36);
      });
      p.ring(p.end, PLUME, { r0: 0.35, r1: 0.7, delay: 0.3, w: 0.045 });
      p.rise(p.end, PLUME, { glyph: FEATHER, n: 5, size: 0.1, delay: 0.3, secs: 0.55 });
    },
  }),
  // WHIRLWIND SLASHER: he is the middle of it. White blades going round the
  // whole board, and everyone is a step further off.
  gale_wolfbane: epic({
    shake: 1.7,
    lunge: false,
    deliver(p, T) { p.paint(T, (g, u, time) => { for (let i = 0; i < 3; i++) { const r = (0.42 + 0.1 * i) * p.s, a = time * (12 + 12 * u) + i * 2.1; ribbon(g, arc(p.me, r, r, a, a + 1.9, 12), 0.075 * p.s, AIR, 0.85 * Math.min(1, u * 3), HEAD); } }); },
    land(p) {
      const R = Math.max(1.2, ...p.foes.map((f) => dist(p.me, f) / p.s)) * p.s;
      p.paint(0.72, (g, u) => { const k = env(u, 0.06, 0.5), h = easeOut(u); for (let i = 0; i < 7; i++) { const r = R * (0.3 + 0.82 * h * (0.55 + 0.075 * i)), a = p.ahead + i * 0.9 + 6.5 * h; ribbon(g, arc(p.me, r, r, a - 1.35, a, 16), (0.055 + 0.02 * (i % 3)) * p.s, i % 3 === 2 ? SKY : AIR, 0.8 * k, HEAD); } });
      p.each([...p.foes].sort((a, b) => dist(p.me, a) - dist(p.me, b)), 0.045, (f, d) => {
        p.dim(f, { a: 0.34, delay: d });
        const a = angleTo(p.me, f) + Math.PI / 2;
        p.slash(f, AIR, { ang: a, len: 1.15, w: 0.13, bow: -0.2, delay: d + 0.04 });
        p.slash(f, SKY, { ang: a + 0.5, len: 0.8, w: 0.07, bow: -0.2, delay: d + 0.1 });
        p.burst(f, AIR, { k: 0.7 * f.k, n: 8, spikes: 4, dir: a - 1.57, fan: 1, delay: d + 0.05 });
        shoved(p, f, AIR, d + 0.16);
        sag(p, f.to, SKY, d + 0.36);
      });
      p.scatter(p.me, PLUME, { glyph: LEAF, n: 9, size: 0.09, r: 1.5, spin: 8, delay: 0.05, secs: 0.7 });
    },
  }),
  // WAVE POUNCE (Talent): a howl: arcs of it, one behind another, thrown
  // outward through all of them.
  gale_whirlwolf: talent({
    shake: 0.9,
    lunge: false,
    deliver(p, T) { howl(p, p.me, p.ahead, 1.1, 0.9, 0, T + 0.1); p.gather(p.me, SKY, { n: 6, secs: T * 0.5 }); },
    land(p) {
      const R = Math.max(1.4, ...p.foes.map((f) => dist(p.me, f) / p.s + 0.3));
      howl(p, p.me, p.ahead, 1.35, R, 0, 0.6);
      p.each([...p.foes].sort((a, b) => dist(p.me, a) - dist(p.me, b)), 0.04, (f, d) => {
        const a = angleTo(p.me, f);
        p.dim(f, { a: 0.32 });
        for (let i = 0; i < 2; i++) p.paint(0.34, (g, u) => { const c = polar(f, a + Math.PI, (0.75 - 0.45 * u) * p.s), r = 0.62 * p.s; ribbon(g, arc(c, r, r, a - 0.75, a + 0.75, 10), 0.06 * p.s, i ? AIR : SKY, 0.9 * env(u, 0.15, 0.5), BOTH); }, d + 0.05 + i * 0.1);
        p.burst(f, SKY, { k: 0.55, n: 6, spikes: 0, dir: a, fan: 0.8, delay: d + 0.08 });
        sag(p, f, SKY, d + 0.26);
      });
    },
  }),
  // AMBUSH: three marks, three slivers of hard blue air, out of three
  // directions nobody was watching.
  gale_rayfen: epic({
    shake: 1.2,
    lunge: false,
    deliver(p, T) { p.foes.forEach((f, i) => { p.sigil(f, SKY, { r: 0.42, sides: 3, rings: 1, spin: 2.4, secs: T + 0.1, w: 0.026, delay: i * 0.03 }); }); p.orbit(p.me, SKY, { glyph: SHARD, n: 5, r: 0.55, r1: 0.7, size: 0.1, turns: 0.9, secs: T, trail: 0.3, sq: 0.5 }); },
    land(p) {
      p.each(p.foes, 0.08, (f, d, i) => {
        p.dim(f, { a: 0.38 });
        for (let j = 0; j < 3; j++) { const a = p.ahead + 0.9 + i * 0.8 + j * 2.09; p.fly(polar(f, a, 1.35 * p.s), polar(f, a + Math.PI, 0.32 * p.s), SKY, { glyph: SHARD, size: 0.24, tail: 0.6, tailW: 0.08, delay: d + j * 0.045, secs: 0.13, sparks: 0 }); }
        p.burst(f, SKY, { k: 1.05 * f.k, n: 12, delay: d + 0.12 });
        p.glint(f, AIR, { r: 0.7, ang: 0.5 + i, delay: d + 0.13, secs: 0.35 });
        p.scatter(f, SKY, { glyph: SHARD, n: 6, size: 0.075, r: 0.75, delay: d + 0.14, secs: 0.4 });
      });
    },
  }),
  // ROLL THROUGH (Talent): a ball of dry stems and wind, over and over, straight
  // into it and out the back.
  gale_tumbleweed: talent({
    shake: 1.1,
    lunge: false,
    deliver(p, T) { const to = p.foes[0] ? mix(p.end, p.foes[0], 0.45) : p.end; tumble(p, p.me, to, 0, T); stream(p, p.me, to, AIR, { n: 4, wide: 0.8, delay: T * 0.4, secs: T * 0.7 }); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.32 });
        p.burst(f, GRIT, { k: f.k, n: 10, dir: p.ahead, fan: 1.1, delay: d });
        p.paint(0.4, (g, u) => { for (let i = 0; i < 9; i++) { const a = i * 0.7, c = polar(f, a, 0.75 * easeOut(u) * p.s); ribbon(g, arc(c, 0.12 * p.s, 0.12 * p.s, a + u * 9, a + u * 9 + 2.2, 7), 0.03 * p.s, i % 2 ? GRIT : PLUME, 0.9 * (1 - u), BOTH); } }, d);
        shoved(p, f, AIR, d + 0.06);
        p.puffs({ x: f.x, y: f.y + 0.25 * p.s }, GRIT, { n: 6, size: 0.2, a: 0.24, dy: -0.15, delay: d, secs: 0.55 });
      });
    },
  }),
  // BLUE WIND SPIRAL: one wind, thrown at one; it goes on to the next, and the
  // next, and lets them drop.
  gale_wista: epic({
    shake: 1.1,
    lunge: false,
    deliver(p, T) { p.gather(p.me, SKY, { n: 8, r: 0.7, turn: 4, secs: T * 0.6 }); if (p.foes[0]) carom(p, p.me, p.foes[0], SKY, T * 0.35, T * 0.65 + 0.2, 0.12); },
    land(p) {
      const step = Math.min(0.13, 0.42 / Math.max(1, p.foes.length));
      p.foes.forEach((f, i) => {
        const d = i * step;
        if (i) carom(p, p.foes[i - 1], f, SKY, d - 0.1, 0.4, i % 2 ? 0.25 : -0.25);
        p.dim(f, { a: 0.34, delay: d });
        twister(p, f, SKY, { h: 0.95, r: 0.46, delay: d, secs: 0.45, arms: 3, way: i % 2 ? -1 : 1 });
        p.burst(f, SKY, { k: 0.75 * f.k, n: 8, spikes: 4, delay: d });
        shoved(p, f, AIR, d + 0.12);
        moult(p, f, PLUME, d + 0.05, 3);
      });
    },
  }),
  // FEATHER FAN: the fan opens, once, in a half circle of white plumes; the air
  // it moves gets under everybody.
  gale_fano: epic({
    shake: 0.2,
    land(p) {
      p.dim(p.me, { a: 0.3, r: 0.6 });
      for (let i = 0; i < 9; i++) quill(p, { x: p.me.x, y: p.me.y + 0.2 * p.s }, UP + (i - 4) * 0.31, 0.12, 0.95, i % 2 ? PURPLE : CHAFF, { delay: Math.abs(i - 4) * 0.025, secs: 0.6, w: 0.15, bow: (i - 4) * 0.02 });
      const all = p.friends.length ? p.friends : p.allies;
      p.each(all, 0.05, (f, d) => {
        stream(p, p.me, f, AIR, { n: 3, wide: 0.35, delay: 0.16 + d, secs: 0.4 });
        const a = p.ahead;
        stream(p, polar(f, a + Math.PI, 0.7 * p.s), polar(f, a, 0.7 * p.s), PURPLE, { n: 5, wide: 0.8, delay: 0.32 + d, secs: 0.45 });
        p.chevrons(f, CHAFF, { n: 2, ang: a, delay: 0.34 + d, secs: 0.5 });
        p.rise(f, CHAFF, { glyph: FEATHER, n: 3, size: 0.1, delay: 0.3 + d, secs: 0.55 });
      });
    },
  }),
  // SEARCH AND DESTROY: a purple line, corner to corner to its throat.
  gale_omega: epic({
    shake: 1.6,
    lunge: false,
    deliver(p, T) { p.foes.forEach((f) => { const l = dist(p.me, f), a = angleTo(p.me, f), pts = [p.me, polar(polar(p.me, a, l * 0.34), a + 1.57, 0.28 * p.s), polar(polar(p.me, a, l * 0.68), a - 1.57, 0.24 * p.s), f as Pt]; for (let i = 0; i < 3; i++) { p.beam(pts[i], pts[i + 1], PURPLE, { w: 0.15 - 0.02 * i, delay: T * (0.2 + 0.25 * i), secs: 0.32, draw: 0.35, taper: HEAD }); stream(p, pts[i], pts[i + 1], PURPLE, { n: 3, wide: 0.5, w: 0.035, delay: T * (0.2 + 0.25 * i), secs: 0.3 }); } }); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.4, r: 0.65 });
        const a = angleTo(p.me, f);
        for (const [i, s] of [-1, 1].entries()) p.claws(f, PURPLE, { n: 3, ang: a + s * 0.62, len: 1.2, w: 0.1, gap: 0.2, bow: s * 0.16, delay: d + i * 0.09, secs: 0.45 });
        p.burst(f, PURPLE, { k: 1.25 * f.k, n: 14, delay: d + 0.06 });
        stream(p, polar(f, a + Math.PI, 0.4 * p.s), polar(f, a, 1.1 * p.s), PURPLE, { n: 7, wide: 0.85, delay: d + 0.08, secs: 0.4 });
        p.scatter(f, PLUME, { glyph: LEAF, n: 7, size: 0.09, r: 0.9, g: 0.35, delay: d + 0.08, secs: 0.55 });
      });
    },
  }),
  // ROOSTING WING SHIELD: two great dark wings come round and shut. Warm inside.
  gale_vvulture: epic({
    shake: 0.4,
    land(p) {
      const c = p.end;
      p.dim(c, { a: 0.34, r: 0.62, secs: 0.9 });
      p.paint(0.9, (g, u) => {
        const shut = smooth(clamp01(u * 2.1)), k = env(u, 0.1, 0.3);
        // each wing hangs from its own shoulder and swings in, pinion by pinion
        for (const s of [-1, 1]) {
          const top = { x: c.x + s * 0.44 * p.s, y: c.y - 0.42 * p.s };
          for (let i = 0; i < 5; i++) ribbon(g, curve(top, polar(top, Math.PI / 2 + s * (0.13 * i - 0.05 - (1 - shut) * (1.5 - 0.12 * i)), (1.0 - 0.02 * i) * p.s), s * 0.1, 0, 1, 12), 0.085 * p.s, i % 2 ? GRIT : PLUME, 0.62 * k, (v) => 0.25 + 0.75 * Math.sin(Math.PI * Math.pow(v, 1.5)));
          ribbon(g, curve({ x: c.x + s * 0.06 * p.s, y: c.y - 0.5 * p.s }, polar(top, Math.PI / 2 - s * (1 - shut) * 1.5, 0.3 * p.s), -s * 0.3, 0, 1, 10), 0.1 * p.s, PLUME, 0.8 * k, BOTH);
        }
      });
      p.glow(c, 1.1, PLUME[1], 0.45, 0.55, 0.34);
      p.rise(c, PLUME, { glyph: FEATHER, n: 6, size: 0.1, delay: 0.36, secs: 0.55 });
      p.ring(c, AIR, { r0: 0.75, r1: 0.55, delay: 0.38, secs: 0.4, w: 0.04 });
    },
  }),
  // SPIRALING WINDROW (Talent): white and dry, seed-heads and chaff; it goes
  // from one to the next like a hand through a field.
  gale_klouy: talent({
    shake: 0.8,
    lunge: false,
    deliver(p, T) { if (p.foes[0]) { stream(p, p.me, p.foes[0], CHAFF, { n: 7, wide: 0.55, delay: T * 0.2, secs: T * 0.8, curl: 0.2 }); p.gather(p.me, CHAFF, { glyph: LEAF, n: 6, size: 0.07, secs: T * 0.5 }); } },
    land(p) {
      const step = Math.min(0.13, 0.36 / Math.max(1, p.foes.length));
      p.foes.forEach((f, i) => {
        const d = i * step, on = p.foes[i + 1];
        p.dim(f, { a: 0.32, delay: d });
        p.paint(0.4, (g, u) => { const k = env(u, 0.1, 0.45); for (let j = 0; j < 4; j++) { const pts: number[] = []; for (let n = 0; n <= 14; n++) { const v = n / 14, a = v * 4.4 + j * 1.57 + u * 7, r = (0.07 + 0.48 * v) * easeOut(clamp01(u * 2.5)) * p.s; pts.push(f.x + Math.cos(a) * r, f.y + Math.sin(a) * r); } ribbon(g, pts, 0.05 * p.s, CHAFF, 0.85 * k, BOTH); } }, d);
        p.scatter(f, CHAFF, { glyph: LEAF, n: 7, size: 0.065, r: 0.75, spin: 9, delay: d + 0.03, secs: 0.45 });
        if (on) stream(p, f, on, CHAFF, { n: 6, wide: 0.5, delay: d + 0.04, secs: 0.3 });
      });
    },
  }),
  // RAZOR WIND TALON: high over everyone between, onto the far row, and it
  // rakes the length of it.
  gale_masala: epic({
    shake: 1.2,
    lunge: false,
    deliver(p, T) { p.foes.forEach((f, i) => p.fly(p.me, f, TALON, { glyph: BIRD, size: 0.24, lob: 0.55, bow: i % 2 ? 0.08 : -0.08, tail: 0.35, tailW: 0.05, delay: T * 0.2, secs: T * 0.8, ease: smooth, sparks: 8 })); },
    land(p) {
      const xs = [...p.foes].sort((a, b) => a.x - b.x), a = xs[0], b = xs[xs.length - 1];
      if (!a) return;
      const ang = a === b ? 0 : angleTo(a, b), s = polar(a, ang + Math.PI, 0.7 * p.s), e = polar(b, ang, 0.7 * p.s), side = ang + Math.PI / 2;
      p.paint(0.55, (g, u) => { const h = easeOut(clamp01(u / 0.45)), t = 0.7 * span(u, 0.4, 1), k = 1 - span(u, 0.45, 1); for (let i = 0; i < 3; i++) { const o = (i - 1) * 0.2 * p.s; ribbon(g, curve(polar(s, side, o), polar(e, side, o), 0.05, t, h, 20), 0.085 * p.s, TALON, k, BOTH); } });
      p.each(xs, 0.06, (f, d) => {
        p.dim(f, { a: 0.36, delay: d });
        p.claws(f, TALON, { n: 3, ang: 1.1, len: 0.85, w: 0.07, delay: d + 0.05 });
        p.burst(f, TALON, { k: 0.65, n: 7, spikes: 4, delay: d + 0.05 });
        twister(p, f, PURPLE, { h: 0.8, r: 0.4, arms: 3, w: 0.04, delay: d + 0.22, secs: 0.5 }); // stays on it: the DOT
      });
    },
  }),
  // BIRDS OF PREY: she whistles. Three come down out of the light and take
  // their places.
  gale_sway: epic({
    shake: 0.4,
    land(p) {
      p.paint(0.4, (g, u) => { for (let i = 0; i < 3; i++) { const q = span(u, i * 0.15, 0.7 + i * 0.15); if (q > 0 && q < 1) ribbon(g, arc({ x: p.me.x, y: p.me.y }, (0.25 + 0.55 * q) * p.s, (0.25 + 0.55 * q) * p.s, UP - 0.6, UP + 0.6, 10), 0.045 * p.s, PLUME, 0.9 * (1 - q), BOTH); } });
      p.each(p.spawned, 0.08, (f, d, i) => {
        const from = { x: f.x + (i % 2 ? 1 : -1) * 1.5 * p.s, y: f.y - 1.7 * p.s };
        p.fly(from, f, PLUME, { glyph: BIRD, size: 0.36, bow: i % 2 ? -0.22 : 0.22, tail: 0, delay: 0.05 + d, secs: 0.36, ease: easeOut, sparks: 6 });
        for (const s of [-1, 1]) for (let j = 0; j < 3; j++) quill(p, f, UP + s * (0.7 + 0.35 * j), 0.1, 0.62 - 0.07 * j, j === 1 ? CHAFF : PLUME, { bow: s * 0.16, delay: 0.34 + d + j * 0.02, secs: 0.42, w: 0.09 });
        moult(p, f, PLUME, 0.36 + d, 5);
        stream(p, { x: f.x, y: f.y - 0.2 * p.s }, { x: f.x, y: f.y + 0.55 * p.s }, AIR, { n: 5, wide: 0.8, delay: 0.32 + d, secs: 0.35, w: 0.035 });
      });
    },
  }),
  // WINDBREAK: he plants himself and the wind goes round. One hollow in it, and
  // all of them inside.
  gale_leeward: epic({
    shake: 0.5,
    land(p) {
      const all = p.aided.length ? p.aided : [p.me], R = Math.max(0.72, ...all.map((f) => dist(p.me, f) / p.s + 0.62)) * p.s;
      p.paint(0.9, (g, u) => {
        const k = env(u, 0.12, 0.3), r = R * (0.6 + 0.4 * easeOut(clamp01(u * 3)));
        for (let i = 0; i < 8; i++) { const q = (u * 1.7 + i / 8) % 1, s = i % 2 ? 1 : -1, a = p.ahead + s * (0.1 + 2.7 * q), z = r * (1 + 0.035 * (i % 4)); ribbon(g, arc(p.me, z, z, a, a + s * 0.95, 12), 0.055 * p.s, i % 4 === 1 ? SKY : AIR, 0.85 * k * Math.sin(Math.PI * q), BOTH); }
      });
      for (let i = 0; i < 3; i++) for (const s of [-1, 1]) p.paint(0.5, (g, u) => { const q = smooth(u), a = polar(p.me, p.ahead, R + 0.7 * p.s), f1 = Math.min(1, q * 1.5), f0 = Math.max(0, q * 1.5 - 0.5); if (f1 - f0 > 0.02) ribbon(g, curve(a, polar(p.me, p.ahead + s * 1.9, R * 1.15), -s * (0.2 + 0.05 * i), f0, f1, 12), 0.04 * p.s, AIR, 0.8 * env(u, 0.1, 0.3), BOTH); }, i * 0.12);
      p.each(all, 0.05, (f, d) => p.plate(f, SKY, { shape: TOTEM, r: 0.44, delay: 0.24 + d, secs: 0.6 }));
    },
  }),
  // SANDBAG DROP: he lets go of three. He goes up; they do not.
  gale_aerostat: epic({
    shake: 1.8,
    lunge: false,
    deliver(p, T) { p.foes.forEach((f, i) => { p.fly({ x: f.x, y: f.y - 2.1 * p.s }, f, GRIT, { glyph: ORB, size: 0.17, tail: 0.35, tailW: 0.15, delay: T * (0.45 + 0.05 * i), secs: T * (0.55 - 0.05 * i), sparks: 18 }); p.dim({ x: f.x, y: f.y + 0.15 * p.s }, { r: 0.4, a: 0.36, secs: T + 0.1 }); }); stream(p, p.me, { x: p.me.x, y: p.me.y - 0.8 * p.s }, AIR, { n: 4, wide: 0.8, secs: T }); },
    land(p) {
      p.each(p.foes, 0.06, (f, d) => {
        p.burst(f, GRIT, { k: 1.15 * f.k, n: 10, delay: d });
        // It splits: sand goes out flat and hangs.
        const low = { x: f.x, y: f.y + 0.22 * p.s };
        for (const s of [0, Math.PI]) { p.burst(low, GRIT, { k: 0.7 * f.k, n: 7, dir: s, fan: 0.35, delay: d }); stream(p, low, polar(low, s, 0.95 * p.s), GRIT, { n: 4, wide: 0.3, delay: d, secs: 0.45, w: 0.06 }); }
        p.scatter(low, GRIT, { glyph: ORB, n: 14, size: 0.045, r: 0.8, g: 0.9, delay: d, secs: 0.55 });
        p.puffs({ x: f.x, y: f.y + 0.15 * p.s }, GRIT, { n: 8, r: 0.55, size: 0.24, dy: -0.12, a: 0.3, delay: d + 0.02, secs: 0.7 });
        shoved(p, f, GRIT, d + 0.1);
        stun(p, f.to, GRIT, d + 0.36);
      });
      p.plate(p.end, SKY, { shape: TOTEM, delay: 0.36, secs: 0.5 });
    },
  }),
  // EYE OF THE GYRE (Talent): it all goes one way, and that way is towards him.
  gale_gyre: talent({
    shake: 1.3,
    lunge: false,
    deliver(p, T) { p.swirl(p.me, SKY, { arms: 4, turns: 1.1, r0: 1.1, r1: 0.25, w: 0.06, secs: T }); p.foes.forEach((f) => stream(p, f, p.me, SKY, { n: 5, wide: 0.8, delay: T * 0.3, secs: T * 0.7 + 0.1 })); },
    land(p) {
      const c = p.mid;
      p.swirl(mix(p.me, c, 0.5), AIR, { arms: 5, turns: 0.8, r0: 1.35, r1: 0.3, w: 0.05, secs: 0.5 });
      p.each(p.foes, 0.05, (f, d) => {
        p.dim(f.to, { a: 0.36, r: 0.6 });
        const to = dist(f, f.to) > 2 ? f.to : mix(f, p.me, 0.35);
        for (const s of [-1, 1]) p.paint(0.45, (g, u) => { const q = smooth(u), f1 = Math.min(1, q * 1.5), f0 = Math.max(0, q * 1.5 - 0.5); if (f1 - f0 > 0.02) ribbon(g, curve(polar(f, angleTo(to, f), 0.4 * p.s), to, s * 0.3, f0, f1, 14), 0.09 * p.s, SKY, 0.9, HEAD); }, d);
        twister(p, f.to, SKY, { h: 0.85, r: 0.44, arms: 4, delay: d + 0.14, secs: 0.45, way: -1 });
        stun(p, f.to, AIR, d + 0.3);
      });
    },
  }),
  // FALCON PUNCH (Talent): out of the sun, wings shut, dead straight.
  gale_falcon: talent({
    shake: 1.9,
    lunge: false,
    deliver(p, T) { p.foes.forEach((f) => { const up = polar({ x: f.x, y: f.y - 2.1 * p.s }, p.ahead + Math.PI, 0.5 * p.s); p.lash(p.me, up, AIR, { w: 0.05, bow: 0.25, secs: T * 0.6, out: 0.8 }); p.fly(up, f, PLUME, { glyph: SHARD, size: 0.26, tail: 0.8, tailW: 0.2, delay: T * 0.55, secs: T * 0.45, sparks: 20 }); }); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        const a = angleTo({ x: f.x, y: f.y - 2.1 * p.s }, f);
        p.dim(f, { a: 0.4, r: 0.65 });
        p.burst(f, PLUME, { k: 1.3 * f.k, n: 14, delay: d });
        // the wings it had folded, thrown wide to stop it: two strokes, not a flower
        for (const s of [-1, 1]) for (let i = 0; i < 3; i++) p.paint(0.45, (g, u) => { const q = easeOut(clamp01(u * 1.8)), at = polar(f, a + Math.PI, 0.25 * p.s); ribbon(g, curve(at, polar(at, a + Math.PI + s * (0.35 + (0.75 + 0.22 * i) * q), (1.15 - 0.2 * i) * p.s), s * 0.16, 0.6 * span(u, 0.5, 1), 1, 10), (0.1 - 0.02 * i) * p.s, i === 1 ? AIR : PLUME, 0.8 * (1 - easeIn(u)), TAIL); }, d);
        stream(p, polar(f, a + Math.PI, 0.3 * p.s), polar(f, a, 0.9 * p.s), AIR, { n: 5, wide: 0.7, delay: d, secs: 0.4 });
        p.claws({ x: f.x, y: f.y + 0.06 * p.s }, AIR, { n: 4, ang: a, len: 0.8, gap: 0.14, w: 0.065, delay: d + 0.04 });
        p.cracks({ x: f.x, y: f.y + 0.2 * p.s }, GRIT, { n: 7, r: 0.6, delay: d, secs: 0.5 });
        moult(p, f, PLUME, d + 0.06, 8);
      });
    },
  }),
};

const TOTEM = [-0.62, -0.95, 0.62, -0.95, 0.78, -0.5, 0.7, 0.95, -0.7, 0.95, -0.78, -0.5];
/** An eye of light: two lids parting, a slit, looking `ahead`. */
function eye(p: Painter, c: Pt, r: number, tone: Tone, secs: number, delay: number, ahead: number) {
  p.paint(secs, (g, u) => {
    const open = easeOut(clamp01(u * 3)) * (1 - easeIn(span(u, 0.75, 1))), k = env(u, 0.12, 0.25), a = { x: c.x - r * p.s, y: c.y }, b = { x: c.x + r * p.s, y: c.y }, look = polar(c, ahead, 0.08 * r * p.s);
    for (const s of [-1, 1]) for (const [f, w] of [[1, 0.075], [1.45, 0.03]] as const) ribbon(g, curve(a, b, s * 0.27 * open * f, 0, 1, 16), w * p.s, tone, k, BOTH);
    const h = 0.42 * r * open * p.s;
    g.ellipse(look.x, look.y, h * 0.62, h).fill({ color: tone[2], alpha: 0.4 * k });
    ribbon(g, [look.x, look.y - h, look.x, look.y, look.x, look.y + h], 0.1 * r * p.s, tone, k, BOTH);
  }, delay);
}
/** A howl: arcs thrown out of `c` along `ang`, `fan` radians to each side. */
function howl(p: Painter, c: Pt, ang: number, fan: number, reach: number, delay: number, secs: number) {
  p.paint(secs, (g, u) => { for (let i = 0; i < 4; i++) { const q = span(u, i * 0.13, 0.6 + i * 0.13); if (q <= 0 || q >= 1) continue; const r = (0.2 + reach * easeOut(q)) * p.s, w = fan * (0.55 + 0.45 * q); ribbon(g, arc(c, r, r, ang - w, ang + w, 18), (0.075 - 0.01 * i) * p.s, i % 2 ? AIR : SKY, 0.85 * (1 - q), BOTH); } }, delay);
}
/** A tumbleweed by its stems: loops of dry light turning over as they go. */
function tumble(p: Painter, a: Pt, b: Pt, delay: number, secs: number) {
  const loops = Array.from({ length: 9 }, () => ({ a: rand(0, TAU), r: rand(0.55, 1), sq: rand(0.35, 0.95), l: rand(3, 5) })), l = dist(a, b) / p.s;
  p.paint(secs, (g, u) => { const q = easeIn(u), m = mix(a, b, q), c = { x: m.x, y: m.y - Math.abs(Math.sin(u * 8)) * 0.14 * p.s }, k = Math.min(1, u * 5), R = 0.45 * p.s, turn = q * l * 4 + u * 3; loops.forEach((o, i) => { const pts: number[] = []; for (let j = 0; j <= 14; j++) { const t = o.a + (j / 14) * o.l, x = Math.cos(t) * R * o.r, y = Math.sin(t) * R * o.r * o.sq, z = turn + o.a; pts.push(c.x + x * Math.cos(z) - y * Math.sin(z), c.y + x * Math.sin(z) + y * Math.cos(z)); } ribbon(g, pts, 0.035 * p.s, i % 3 ? GRIT : PLUME, 0.85 * k, BOTH); }); }, delay);
}
