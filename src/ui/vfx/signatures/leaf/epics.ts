/** LEAF's epics' Specials and rares' Talents (see ../kit.ts). Growing things:
 *  each season has its own light — spring blossom and gold root, crimson
 *  summer, red maple, blue frost — and a ROOT is always seen to take hold. */
import type { Signature } from "../types";
import {
  angleTo, arc, ARROW, band, BOTH, clamp01, curve, dist, easeIn, easeOut, env, epic, EVEN, FLAKE, HEAD, HEXPLATE, LEAF, MAPLE, mix, ORB, Painter, PETAL, PLUS,
  polar, rand, ribbon, ROUND, SHARD, smooth, span, SPEAR, TAIL, talent, TAU, UP, type Glyph, type Tone,
} from "../kit";
import type { Pt } from "../../looks/types";

const GREEN: Tone = [0xf4ffdc, 0xb8f06a, 0x4fae2a, 0x1c5a14];
const SAP: Tone = [0xfffbe0, 0xf2e67a, 0xa8b428, 0x55600c];
const CRIMSON: Tone = [0xffe8e4, 0xff7a72, 0xe0182c, 0x74061a];
const MAPLES: Tone = [0xfff0c8, 0xffa040, 0xe8501a, 0x8a1e08];
const BARK: Tone = [0xf2dcae, 0xb98a4c, 0x7a5226, 0x34200e];
const NIGHT: Tone = [0xf0e0ff, 0xb488ff, 0x6a30c8, 0x1c0a38];
const ACID: Tone = [0xffffd0, 0xd8ff4a, 0x86c81a, 0x3a6a08];
const CITRUS: Tone = [0xfff4c0, 0xffb02a, 0xff6410, 0x9a2c04];
const FROST: Tone = [0xffffff, 0xd4f2ff, 0x7cc4f0, 0x2c6a9c];
/** Ice laid on ice: deep enough not to burn out where it crosses. */
const RIME: Tone = [0xcdf0ff, 0x7cc0f2, 0x2f78c8, 0x143a78];
const BLOSSOM: Tone = [0xffffff, 0xffc4dc, 0xff74aa, 0xa82c62];

/** A root running under the ground from `a` to `b`: it wanders, throws off
 *  side shoots, and lights as it goes. */
function root(p: Painter, a: Pt, b: Pt, tone: Tone, o: { secs?: number; delay?: number; w?: number; out?: number; shoots?: number; wild?: number } = {}) {
  const { secs = 0.6, delay = 0, w = 0.07, out = 0.4, shoots = 3, wild = 0.09 } = o, l = dist(a, b) || 1, nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l, ph = rand(0, TAU), n = 16, pts: number[] = [];
  for (let i = 0; i <= n; i++) { const f = i / n, off = Math.sin(f * 8 + ph) * wild * p.s * Math.sin(Math.PI * f); pts.push(a.x + (b.x - a.x) * f + nx * off, a.y + (b.y - a.y) * f + ny * off); }
  const twigs = Array.from({ length: shoots }, (_, i) => { const j = Math.floor(((i + 0.8) / (shoots + 0.6)) * n), q = { x: pts[j * 2], y: pts[j * 2 + 1] }, t = angleTo(a, b) + (i % 2 ? 0.9 : -0.9); return { f: j / n, pts: curve(q, polar(q, t, rand(0.18, 0.32) * p.s), i % 2 ? 0.2 : -0.2, 0, 1, 6) }; });
  p.paint(secs, (g, u) => {
    const h = easeOut(clamp01(u / out)), k = 1 - span(u, 0.6, 1), m = Math.max(2, Math.ceil((n + 1) * h));
    ribbon(g, pts.slice(0, m * 2), w * p.s, tone, k, TAIL);
    for (const t of twigs) { const q = span(h, t.f, Math.min(1, t.f + 0.3)); if (q > 0.1) ribbon(g, t.pts.slice(0, Math.max(4, 2 * Math.ceil(7 * q))), w * 0.6 * p.s, tone, k, TAIL); }
  }, delay);
}
/** Roots breaking the ground round a card and curling in over it: ROOT. */
function grasp(p: Painter, c: Pt, tone: Tone, o: { n?: number; delay?: number; secs?: number; w?: number } = {}) {
  const { n = 5, delay = 0, secs = 0.65, w = 0.09 } = o;
  const set = Array.from({ length: n }, (_, i) => { const x = ((i + 0.5) / n - 0.5) * 1.05, side = x < 0 ? 1 : -1; return { a: { x: c.x + x * p.s, y: c.y + 0.46 * p.s }, b: { x: c.x + (x * 0.35 + side * 0.12) * p.s, y: c.y + rand(-0.22, 0.05) * p.s }, bow: side * rand(0.18, 0.3), at: rand(0, 0.12) }; });
  p.paint(secs, (g, u) => {
    const k = 1 - span(u, 0.65, 1);
    for (const r of set) { const h = easeOut(span(u, r.at, r.at + 0.32)); if (h > 0.05) ribbon(g, curve(r.a, r.b, r.bow, 0, h, 9), w * p.s, tone, k, TAIL); }
  }, delay);
}
/** A dandelion's seed: a stalk, and its crown of down. */
const SEED: Glyph = (g, x, y, ang, r, tone, a) => {
  const top = polar({ x, y }, ang, r * 0.5), foot = polar({ x, y }, ang + Math.PI, r);
  g.moveTo(foot.x, foot.y).lineTo(top.x, top.y);
  for (let i = -3; i <= 3; i++) { const e = polar(top, ang + i * 0.36, r * 0.8); g.moveTo(top.x, top.y).lineTo(e.x, e.y); }
  g.stroke({ width: Math.max(1, r * 0.1), color: tone[1], alpha: 0.95 * a });
  g.circle(top.x, top.y, r * 0.8).fill({ color: tone[2], alpha: 0.12 * a });
};
/** A flower opening: each petal two thin strokes of light, not a filled shape,
 *  round a small bright heart. `u` 0..1 open. */
function bloom(g: Parameters<Glyph>[0], c: Pt, r: number, u: number, petals: number, tone: Tone, heart: Tone, a: number) {
  for (let i = 0; i < petals; i++) { const t = (i / petals) * TAU + 0.6 * u, q = polar(c, t, r * u); for (const o of [-0.34, 0.34]) ribbon(g, curve(c, q, o, 0, 1, 7), r * 0.09, tone, a * 0.85, BOTH); }
  ORB(g, c.x, c.y, 0, r * 0.13 * u, heart, a, 0);
}

export const LEAF_EPICS: Record<string, Signature> = {
  // SIPHONING SLASH: one long crimson crescent, rose petals off its edge, and
  // what it cut comes back to her as a red thread.
  leaf_sumerose: epic({
    deliver(p, T) { p.paint(T, (g, u) => ribbon(g, arc(p.me, 0.62 * p.s, 0.62 * p.s, p.ahead - 2.6 + 1.4 * easeIn(u), p.ahead - 1.6 + 2.2 * easeIn(u), 12), 0.13 * p.s, CRIMSON, Math.min(1, u * 3), HEAD)); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.38 });
        p.slash(f, CRIMSON, { ang: 0.55, len: 1.35, w: 0.2, bow: 0.24, delay: d, secs: 0.5 });
        p.burst(f, CRIMSON, { k: f.k, n: 10, dir: 0.55, fan: 0.7, delay: d });
        p.scatter(f, CRIMSON, { glyph: PETAL, n: 9, size: 0.09, r: 0.8, g: 0.4, delay: d + 0.04, secs: 0.75 });
        p.drain(f, p.end, CRIMSON, { n: 3, w: 0.07, delay: d + 0.22, secs: 0.5 });
      });
      p.glow(p.end, 1, CRIMSON[2], 0.4, 0.35, 0.55);
    },
  }),
  // BLEED OUT (Talent): nothing fired. Three darts are dipped, one after
  // another, and laid ready in the pipe.
  leaf_dartfrog: talent({
    shake: 0,
    land(p) {
      const side = p.ahead + Math.PI / 2;
      p.dim(p.me, { a: 0.36, secs: 0.8 });
      for (let i = 0; i < 3; i++) p.paint(0.8 - i * 0.12, (g, u) => {
        const q = easeOut(clamp01(u * 3.5)), k = env(u, 0.1, 0.25), c = polar(polar(p.me, side, (i - 1) * 0.26 * p.s), p.ahead, (-0.5 + 0.55 * q) * p.s);
        ARROW(g, c.x, c.y, p.ahead, 0.38 * p.s, ACID, k, 0);
        const tip = polar(c, p.ahead, 0.38 * p.s);
        ORB(g, tip.x, tip.y, 0, 0.055 * p.s * (0.8 + 0.4 * Math.sin(u * 20)), ACID, k, 0);
      }, i * 0.12);
      for (let i = 0; i < 3; i++) p.glint(polar(polar(p.me, side, (i - 1) * 0.26 * p.s), p.ahead, 0.46 * p.s), ACID, { r: 0.28, delay: 0.16 + i * 0.12, secs: 0.3 });
      p.fall({ x: p.me.x, y: p.me.y + 0.2 * p.s }, ACID, { glyph: ORB, n: 3, size: 0.03, h: 0.3, slant: 0, delay: 0.25, secs: 0.25, hit: false, tail: 0.2 });
    },
  }),
  // TAKEDOWN: he comes low and fast in a rush of autumn leaves, hits with his
  // whole weight, and the ground closes over what he hit.
  leaf_alpha: epic({
    shake: 1.4,
    lunge: false,
    deliver(p, T) {
      const f = p.foes[0] ?? p.end;
      p.dash(p.me, f, MAPLES, { n: 6, wide: 0.7, delay: T * 0.4, secs: T * 0.6 });
      for (let i = 0; i < 5; i++) p.fly(polar(p.me, rand(0, TAU), 0.3 * p.s), polar(f, rand(0, TAU), 0.25 * p.s), MAPLES, { glyph: MAPLE, size: 0.11, spin: 8, bow: rand(-0.25, 0.25), tail: 0, delay: T * (0.35 + i * 0.05), secs: T * (0.6 - i * 0.05), sparks: 0 });
    },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        const a = angleTo(p.me, f);
        p.dim(f, { a: 0.36 });
        p.burst(f, MAPLES, { k: 1.2 * f.k, dir: a, fan: 1.1, n: 15, delay: d });
        p.claws(f, SAP, { n: 3, ang: a + 0.35, len: 0.95, delay: d, w: 0.08 });
        p.claws(f, SAP, { n: 3, ang: a - 0.35, len: 0.95, delay: d + 0.07, w: 0.08 });
        p.scatter(f, MAPLES, { glyph: MAPLE, n: 9, size: 0.12, r: 0.95, g: 0.3, delay: d + 0.03, secs: 0.75 });
        grasp(p, f, BARK, { delay: d + 0.2 });
      });
    },
  }),
  // LEAF STORM: three gusts, each one a wheel of red leaves going through the
  // whole line.
  leaf_fallona: epic({
    deliver(p, T) { p.swirl(p.me, MAPLES, { arms: 4, turns: 1.1, r0: 0.9, r1: 0.25, w: 0.05, secs: T }); p.gather(p.me, MAPLES, { glyph: MAPLE, n: 10, r: 0.85, size: 0.12, secs: T, turn: 3 }); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.3, secs: 0.75 });
        for (let i = 0; i < 3; i++) {
          p.fly(polar(p.me, p.ahead + rand(-0.8, 0.8), 0.3 * p.s), f, MAPLES, { glyph: MAPLE, size: 0.15, spin: 12, bow: i % 2 ? 0.2 : -0.2, tail: 0.3, tailW: 0.05, secs: 0.14, delay: d + i * 0.15 - 0.0, sparks: 0 });
          p.slash(f, MAPLES, { ang: -0.6 + i * 1.05, len: 0.85, w: 0.07, bow: 0.3, delay: d + 0.12 + i * 0.15, secs: 0.28 });
        }
        p.orbit(f, MAPLES, { glyph: MAPLE, n: 5, r: 0.3, r1: 0.62, size: 0.11, turns: 1.4, sq: 0.6, trail: 0.4, delay: d + 0.12, secs: 0.75 });
      });
    },
  }),
  // BUSHWHACKER: the club comes over the top. One takes it; everything beside
  // him feels the roots it shook loose.
  leaf_squanch: epic({
    shake: 1.9,
    deliver(p, T) {
      const f = p.foes[0] ?? p.end;
      p.paint(T, (g, u) => { const a = angleTo(p.me, f) + Math.PI * (1.05 - 1.05 * easeIn(u)), q = polar(p.me, a, 1.0 * p.s), b = polar(p.me, a, 0.2 * p.s); ribbon(g, [b.x, b.y, (b.x + q.x) / 2, (b.y + q.y) / 2, q.x, q.y], 0.3 * p.s, SAP, Math.min(1, u * 3) * 0.75, HEAD); });
    },
    land(p) {
      const [f, ...near] = p.foes;
      if (!f) return;
      p.dim(f, { a: 0.4 });
      p.cracks(f, SAP, { n: 8, r: 0.8, w: 0.08 });
      p.burst(f, SAP, { k: 1.3 * f.k, n: 14, spikes: 8, g: 5 });
      p.ring(f, BARK, { r0: 0.2, r1: 0.85, sq: 0.45, w: 0.09 });
      p.scatter(f, BARK, { glyph: SHARD, n: 9, size: 0.12, r: 0.9, g: 0.7, spin: 9, secs: 0.6 });
      grasp(p, f, GREEN, { delay: 0.16, w: 0.1 });
      for (const e of near) { root(p, p.me, e, GREEN, { delay: 0.05, secs: 0.6, w: 0.09 }); grasp(p, e, GREEN, { delay: 0.22, w: 0.1 }); }
    },
  }),
  // DARK HUNTING: a black arrow, only its edge lit; brambles where it lands,
  // and something carried back to the archer.
  leaf_darth: epic({
    lunge: false,
    deliver(p, T) {
      p.sigil({ x: p.me.x, y: p.me.y + 0.3 * p.s }, NIGHT, { r: 0.5, sides: 3, rings: 2, sq: 0.35, secs: T * 0.9, spin: 1.5 });
      p.foes.forEach((f) => {
        const a = angleTo(p.me, f);
        p.paint(T * 0.45, (g, u) => { for (const o of [-1, 1]) { const e = polar(p.me, a + o * 1.4, 0.42 * p.s), s = polar(p.me, a, (0.1 - 0.35 * u) * p.s); band(g, [e.x, e.y, (e.x + s.x) / 2, (e.y + s.y) / 2, s.x, s.y], 0.025 * p.s, NIGHT[1], 0.9 * u, EVEN); } }); // the draw
        p.paint(T * 0.5, (g, u) => { const q = mix(p.me, f, easeIn(u)); g.circle(q.x, q.y, 0.2 * p.s).fill({ color: NIGHT[3], alpha: 0.6 }); }, T * 0.5, true);
        p.fly(p.me, f, NIGHT, { glyph: ARROW, size: 0.36, tail: 0.5, tailW: 0.12, delay: T * 0.5, secs: T * 0.5, sparks: 22 });
      });
    },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        const a = angleTo(p.me, f);
        p.dim(f, { a: 0.42, r: 0.55, secs: 0.8 });
        p.beam(polar(f, a + Math.PI, 0.5 * p.s), polar(f, a, 0.6 * p.s), NIGHT, { w: 0.09, secs: 0.35, draw: 0.1, delay: d });
        p.burst(f, NIGHT, { k: f.k, n: 12, dir: a, fan: 0.8, delay: d });
        p.coils(f, NIGHT, { n: 3, w: 0.06, thorns: 4, delay: d + 0.12, secs: 0.7 });
        p.drain(f, p.end, NIGHT, { n: 3, delay: d + 0.25, secs: 0.5 });
      });
    },
  }),
  // ACIDIC BLOOM: fruit lobbed over, and where each comes down a flower opens
  // that eats.
  leaf_citra: epic({
    lunge: false,
    deliver(p, T) { p.foes.forEach((f, i) => p.fly(p.me, f, CITRUS, { glyph: ORB, size: 0.14, lob: 0.55, bow: i % 2 ? 0.06 : -0.06, tail: 0.25, tailW: 0.1, delay: T * 0.15, secs: T * 0.85, ease: smooth, sparks: 18 })); },
    land(p) {
      p.each(p.foes, 0.05, (f, d) => {
        p.dim(f, { a: 0.36, secs: 0.85 });
        p.burst(f, ACID, { k: 0.9, n: 12, spikes: 0, g: 5, delay: d });
        p.paint(0.8, (g, u) => bloom(g, f, 0.56 * p.s, easeOut(clamp01(u * 3)), 9, CITRUS, ACID, env(u, 0.08, 0.35)), d);
        // It runs.
        for (let i = -1; i <= 1; i++) p.paint(0.55, (g, u) => { const x = f.x + i * 0.2 * p.s, y0 = f.y + 0.12 * p.s, y = y0 + (0.42 + 0.1 * i * i) * p.s * easeIn(u); ribbon(g, [x, y0, x, (y0 + y) / 2, x, y], 0.06 * p.s, ACID, env(u, 0.15, 0.3), HEAD); }, d + 0.2 + 0.05 * Math.abs(i));
      });
    },
  }),
  // ROOT SPRING: gold roots run out from under her to every opponent, and the
  // same ground flowers under her own.
  leaf_sprinu: epic({
    deliver(p, T) { p.gather({ x: p.me.x, y: p.me.y + 0.25 * p.s }, SAP, { secs: T * 0.5, n: 6 }); p.foes.forEach((f) => root(p, { x: p.me.x, y: p.me.y + 0.2 * p.s }, { x: f.x, y: f.y + 0.3 * p.s }, SAP, { delay: T * 0.3, secs: T * 0.7 + 0.35, out: 0.5, w: 0.06 })); },
    land(p) {
      p.each(p.foes, 0.03, (f, d) => { p.dim(f, { a: 0.3 }); p.burst({ x: f.x, y: f.y + 0.3 * p.s }, SAP, { k: 0.7, dir: UP, fan: 1.2, n: 7, g: 5, delay: d }); grasp(p, f, SAP, { delay: d, n: 6 }); });
      p.each(p.friends, 0.04, (f, d) => {
        p.glow(f, 0.9, BLOSSOM[2], 0.3, 0.5, 0.25 + d);
        p.paint(0.55, (g, u) => bloom(g, f, 0.32 * p.s, easeOut(clamp01(u * 2.5)), 5, BLOSSOM, SAP, 0.85 * env(u, 0.1, 0.4)), 0.25 + d);
        p.rise(f, BLOSSOM, { glyph: PETAL, n: 4, size: 0.07, delay: 0.32 + d, secs: 0.6 });
      });
    },
  }),
  // TIMBERER: a whole trunk goes over, away from him, down his column; it lands
  // along all of it at once.
  leaf_lumberjack: epic({
    shake: 2,
    deliver(p, T) {
      p.slash(polar(p.me, p.ahead, 0.35 * p.s), FROST, { ang: p.ahead + 1.2, len: 0.8, w: 0.1, secs: T * 0.55 });
      // Upright at first (foreshortened), then down its length.
      p.paint(T * 0.6, (g, u) => trunk(g, p, 0.5 + 2.7 * easeIn(u), 0.42 - 0.08 * u, Math.min(1, u * 4)), T * 0.4);
    },
    land(p) {
      const foot = polar(p.me, p.ahead, 0.4 * p.s);
      p.paint(0.6, (g, u) => trunk(g, p, 3.2, 0.34, 1 - easeIn(span(u, 0.35, 1))));
      for (const o of [-1, 1]) p.front(polar(foot, p.ahead, 1.5 * p.s), p.ahead + (o * Math.PI) / 2, FROST, { wide: 3, reach: 0.65, w: 0.1, curl: 0.08, lines: 1, secs: 0.4 });
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.38 });
        p.burst(f, SAP, { k: 1.05 * f.k, n: 10, delay: d, g: 5 });
        p.scatter(f, BARK, { glyph: SHARD, n: 7, size: 0.12, r: 0.8, g: 0.6, spin: 9, delay: d, secs: 0.6 });
        p.puffs(f, FROST, { n: 6, r: 0.55, size: 0.2, a: 0.32, dy: -0.15, delay: d + 0.03 });
        grasp(p, f, BARK, { delay: d + 0.22 });
      });
      p.plate(p.me, SAP, { shape: ROUND, r: 0.42, delay: 0.3, secs: 0.6 });
    },
  }),
  // REROOT (Talent): it tears itself out of the ground and wades forward, and
  // the roots go down again where it stops.
  leaf_oak: talent({
    shake: 1,
    land(p) {
      const a = { x: p.me.x, y: p.me.y + 0.3 * p.s }, b = { x: p.end.x, y: p.end.y + 0.3 * p.s };
      p.cracks(a, BARK, { n: 7, r: 0.7 });
      p.scatter(a, BARK, { glyph: SHARD, n: 7, size: 0.11, r: 0.7, g: 0.6, spin: 8 });
      for (const o of [-0.25, 0, 0.25]) { const q = (c: Pt) => polar(c, p.ahead + Math.PI / 2, o * p.s); root(p, q(a), q(b), SAP, { secs: 0.5, w: 0.1, out: 0.55, shoots: 2 }); }
      for (let i = 0; i < 7; i++) root(p, b, polar(b, (i / 7) * TAU + 0.2, 0.75 * p.s), GREEN, { delay: 0.25, secs: 0.55, w: 0.09, shoots: 1, wild: 0.06, out: 0.35 });
      p.ring(b, SAP, { r0: 0.2, r1: 0.8, sq: 0.4, delay: 0.25 });
      p.scatter(p.end, GREEN, { glyph: LEAF, n: 9, size: 0.11, r: 0.85, g: 0.45, delay: 0.25, secs: 0.55 });
    },
  }),
  // WINTER'S BUNDLE: frost runs along every root there is, and each opponent is
  // tied up in it.
  leaf_whintey: epic({
    shake: 0.7,
    deliver(p, T) { p.gather(p.me, FROST, { glyph: FLAKE, n: 9, r: 0.8, size: 0.09, secs: T * 0.8 }); p.foes.forEach((f) => root(p, { x: p.me.x, y: p.me.y + 0.3 * p.s }, { x: f.x, y: f.y + 0.35 * p.s }, FROST, { delay: T * 0.4, secs: T * 0.6 + 0.3, out: 0.55, w: 0.045, shoots: 4 })); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.36, secs: 0.85 });
        grasp(p, f, RIME, { delay: d, n: 6, secs: 0.85, w: 0.075 });
        p.coils(f, RIME, { n: 2, w: 0.05, thorns: 3, delay: d + 0.14, secs: 0.7, tilt: 0.35 });
        p.scatter(f, FROST, { glyph: FLAKE, n: 5, size: 0.1, r: 0.7, spin: 2, delay: d + 0.2, secs: 0.6 });
        p.puffs({ x: f.x, y: f.y + 0.3 * p.s }, FROST, { n: 4, a: 0.22, dy: -0.15, delay: d + 0.1 });
      });
    },
  }),
  // DRAGON'S DANCE: one, two, four: three steps of the dance, each cut wider
  // than the last — and she comes out of it faster.
  leaf_rubyo: epic({
    shake: 1.3,
    deliver(p, T) { p.paint(T, (g, u) => { for (const o of [0, Math.PI]) ribbon(g, arc(p.me, 0.55 * p.s, 0.55 * p.s, p.ahead + o + 7 * easeIn(u), p.ahead + o + 7 * easeIn(u) + 1.5, 10), 0.1 * p.s, CRIMSON, Math.min(1, u * 3), HEAD); }); },
    land(p) {
      if (!p.foes.length) return;
      for (const f of p.foes) p.dim(f, { a: 0.34, secs: 0.75 });
      for (let i = 0; i < 3; i++) {
        const f = p.foes[i % p.foes.length], k = [0.65, 0.95, 1.45][i], at = i * 0.17;
        p.slash(f, CRIMSON, { ang: [-0.75, 0.75, -0.05][i], len: k, w: 0.09 + 0.07 * i, bow: i % 2 ? -0.22 : 0.22, delay: at, secs: 0.42 });
        p.burst(f, CRIMSON, { k: 0.55 + 0.35 * i, n: 5 + 4 * i, delay: at + 0.02 });
        p.scatter(f, MAPLES, { glyph: MAPLE, n: 2 + 3 * i, size: 0.1, r: 0.5 + 0.2 * i, g: 0.35, delay: at + 0.03, secs: 0.55 });
      }
      p.chevrons(p.end, CRIMSON, { n: 3, r: 0.24, delay: 0.42, secs: 0.45 });
    },
  }),
  // LEAFY CLOAK: leaves come round her from the ground up until there is only
  // the undergrowth, and it breathes.
  leaf_splint: epic({
    shake: 0,
    land(p) {
      p.dim(p.me, { a: 0.42, r: 0.6, secs: 0.95 });
      for (let i = 0; i < 3; i++) p.orbit({ x: p.me.x, y: p.me.y + (0.32 - i * 0.3) * p.s }, GREEN, { glyph: LEAF, n: 5, r: 0.68, r1: 0.36, size: 0.14, turns: (i % 2 ? -1 : 1) * 0.9, sq: 0.34, trail: 0.5, delay: i * 0.09, secs: 0.75 });
      p.puffs(p.me, GREEN, { n: 7, r: 0.4, size: 0.26, a: 0.3, dy: -0.1, delay: 0.2, secs: 0.75 });
      p.rise(p.me, GREEN, { glyph: PLUS, n: 3, size: 0.07, delay: 0.45, secs: 0.5 });
    },
  }),
  // RAZOR GUARD: a step, a spin, and the whole clock goes: down on the wind,
  // each seed with an edge on it.
  leaf_dande: epic({
    deliver(p, T) { p.dash(p.me, p.end, GREEN, { n: 4, secs: T, wide: 0.5 }); p.gather(p.me, SAP, { glyph: SEED, n: 9, r: 0.55, size: 0.12, secs: T, turn: 2.5, glow: 0 }); },
    land(p) {
      p.scatter(p.end, SAP, { glyph: SEED, n: 13, size: 0.14, r: 1.15, spin: 1, secs: 0.8, g: -0.15 });
      p.paint(0.4, (g, u) => { for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 5 * easeOut(u); ribbon(g, arc(p.end, (0.4 + 0.35 * u) * p.s, (0.4 + 0.35 * u) * p.s, a, a + 1.3, 9), 0.08 * p.s, GREEN, 1 - easeIn(u), HEAD); } });
      p.each(p.foes, 0.05, (f, d) => {
        p.dim(f, { a: 0.32 });
        for (let i = 0; i < 3; i++) p.fly(p.end, polar(f, i * 2.1, 0.15 * p.s), SAP, { glyph: SEED, size: 0.13, bow: (i - 1) * 0.18, tail: 0.3, tailW: 0.035, secs: 0.16, delay: d + i * 0.04, sparks: 0 });
        p.claws(f, GREEN, { n: 3, ang: 0.6, len: 0.8, w: 0.06, delay: d + 0.17, gap: 0.2 });
        p.scatter(f, SAP, { glyph: SEED, n: 5, size: 0.1, r: 0.65, g: -0.3, spin: 1, delay: d + 0.2, secs: 0.6 });
      });
    },
  }),
  // NIGHT SPEAR: a white crystal head on a dark haft, straight through, and it
  // pins what it went through. Not a sound after it.
  leaf_bark_bushmen: epic({
    shake: 1.1,
    lunge: false,
    deliver(p, T) { p.glint(polar(p.me, p.ahead, 0.3 * p.s), FROST, { r: 0.4, secs: T * 0.5 }); p.foes.forEach((f) => p.fly(p.me, f, FROST, { glyph: SPEAR, size: 0.46, tail: 0.5, tailW: 0.09, delay: T * 0.45, secs: T * 0.55, sparks: 16 })); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        const a = angleTo(p.me, f);
        p.dim(f, { a: 0.4 });
        // It stays in, quivering.
        p.paint(0.7, (g, u, time) => { const q = polar(f, a, 0.12 * p.s); SPEAR(g, q.x, q.y, a + 0.07 * Math.sin(time * 60) * (1 - span(u, 0, 0.4)), 0.46 * p.s, FROST, 1 - span(u, 0.65, 1), 0); }, d);
        p.burst(polar(f, a, 0.4 * p.s), FROST, { k: f.k, dir: a, fan: 0.6, n: 14, delay: d });
        p.scatter(f, MAPLES, { glyph: MAPLE, n: 6, size: 0.1, r: 0.8, g: 0.4, delay: d + 0.03, secs: 0.65 });
        grasp(p, f, BARK, { delay: d + 0.16 });
        p.ring(f, NIGHT, { r0: 0.62, r1: 0.18, secs: 0.35, delay: d + 0.35, w: 0.06 });
      });
    },
  }),
  // PETAL STORM: one flat stroke along the whole row in front, and the row is
  // full of blossom.
  leaf_sakuroot: epic({
    deliver(p, T) { p.gather(p.me, BLOSSOM, { glyph: PETAL, n: 11, r: 0.75, size: 0.09, secs: T, turn: 2.6 }); },
    land(p) {
      const c = polar(p.me, p.ahead, 1.06 * p.s), side = p.ahead + Math.PI / 2;
      p.paint(0.5, (g, u) => { const h = easeOut(clamp01(u / 0.4)), k = 1 - span(u, 0.35, 1); ribbon(g, curve(polar(c, side, -1.7 * p.s), polar(c, side, 1.7 * p.s), -0.13 * 1, 0.5 * span(u, 0.4, 1), h, 20), 0.2 * p.s * (0.3 + 0.7 * k), BLOSSOM, k, BOTH); });
      for (let i = p.n(20); i > 0; i--) { const o = rand(-1.5, 1.5); p.fly(polar(c, side, (o - 0.9) * p.s), polar(polar(c, side, o * p.s), p.ahead, rand(-0.4, 0.5) * p.s), BLOSSOM, { glyph: PETAL, size: 0.08, tail: 0, bow: rand(-0.3, 0.3), spin: 5, secs: rand(0.45, 0.8), delay: rand(0, 0.12), ease: easeOut, sparks: 0 }); }
      p.each(p.foes, 0.05, (f, d) => { p.dim(f, { a: 0.3 }); p.burst(f, BLOSSOM, { k: 0.9 * f.k, dir: side, fan: 0.8, n: 9, delay: d + 0.05 }); grasp(p, f, BLOSSOM, { delay: d + 0.2, n: 5, w: 0.07 }); });
    },
  }),
  // CANOPY CRASH: in on a vine, a long green arc, then both fists: the three
  // nearest go under what comes down with him.
  leaf_gorilla: epic({
    shake: 1.8,
    lunge: false,
    deliver(p, T) {
      const to = dist(p.me, p.end) > 2 ? p.end : polar(p.me, p.ahead, 0.3 * p.s), hook = { x: (p.me.x + to.x) / 2, y: Math.min(p.me.y, to.y) - 1.5 * p.s };
      p.paint(T, (g, u) => { const q = mix(p.me, to, smooth(u)), y = q.y + 0.18 * p.s * Math.sin(Math.PI * u); ribbon(g, curve(hook, { x: q.x, y }, 0.08 * (1 - 2 * u)), 0.07 * p.s, GREEN, env(u, 0.15, 0.1), EVEN); ORB(g, q.x, y, 0, 0.12 * p.s, GREEN, 0.7, 0); });
    },
    land(p) {
      p.cracks(p.end, GREEN, { n: 8, r: 0.85, w: 0.07 });
      p.ring(p.end, GREEN, { r0: 0.2, r1: 1.35, sq: 0.55, w: 0.1, secs: 0.45 });
      p.each(p.foes, 0.05, (f, d) => {
        p.dim(f, { a: 0.34 });
        for (const o of [-0.22, 0.22]) p.burst({ x: f.x + o * p.s, y: f.y }, SAP, { k: 0.75 * f.k, n: 6, spikes: 6, delay: d + (o > 0 ? 0.06 : 0) });
        p.fall(f.to, GREEN, { glyph: LEAF, n: 4, size: 0.15, h: 0.9, slant: 0.3, delay: d + 0.05, every: 0.05, hit: false, secs: 0.35 });
        p.coils(f.to, GREEN, { n: 3, w: 0.08, delay: d + 0.18, secs: 0.65 });
      });
    },
  }),
  // WINTER COAT: antlers of frost branch over him, and the snow settles on
  // everyone standing close: a coat, not a cold.
  leaf_wintermoose: epic({
    shake: 0.4,
    land(p) {
      p.dim(p.me, { a: 0.34, r: 0.6, secs: 0.95 });
      p.paint(0.95, (g, u) => {
        const h = easeOut(clamp01(u * 2.6)), k = env(u, 0.08, 0.3);
        for (const side of [-1, 1]) {
          const a = { x: p.me.x + side * 0.1 * p.s, y: p.me.y - 0.12 * p.s }, b = { x: p.me.x + side * 0.78 * p.s, y: p.me.y - 0.72 * p.s };
          const beam = curve(a, b, side * 0.22, 0, h, 12);
          ribbon(g, beam, 0.1 * p.s, FROST, k, TAIL);
          for (let i = 0; i < 4; i++) { const f = 0.3 + i * 0.2, q = span(h, f, f + 0.25); if (q <= 0.05) continue; const j = Math.min(12, Math.round((f / Math.max(h, 0.01)) * 12)) * 2, s = { x: beam[j], y: beam[j + 1] }; ribbon(g, curve(s, polar(s, UP + side * (0.15 - i * 0.08), 0.34 * q * p.s), -side * 0.15, 0, 1, 5), 0.06 * p.s, FROST, k, TAIL); }
        }
      });
      p.each(p.aided.length ? p.aided : [p.me], 0.05, (f, d) => {
        p.fall(f, FROST, { glyph: FLAKE, n: 5, size: 0.09, h: 0.8, slant: 0.12, wide: 0.8, every: 0.05, secs: 0.42, tail: 0, hit: false, delay: d });
        p.plate(f, FROST, { shape: HEXPLATE, r: 0.45, delay: 0.24 + d, secs: 0.65, from: 0 });
        p.rise(f, GREEN, { glyph: PLUS, n: 3, size: 0.07, delay: 0.38 + d, secs: 0.5 });
      });
    },
  }),
};

/** Lumberjack's tree: a rough trunk `len` squares down his column, limbs along
 *  it, dark for its bulk and lit along the grain. */
function trunk(g: Parameters<Glyph>[0], p: Painter, len: number, w: number, a: number) {
  const foot = polar(p.me, p.ahead, 0.35 * p.s), top = polar(foot, p.ahead, len * p.s), side = p.ahead + Math.PI / 2, pts: number[] = [];
  for (let i = 0; i <= 10; i++) { const q = polar(mix(foot, top, i / 10), side, Math.sin(i * 1.7) * 0.02 * p.s); pts.push(q.x, q.y); }
  const taper = (u: number) => 1 - 0.6 * u;
  band(g, pts, w * 1.25 * p.s, BARK[2], 0.5 * a, taper);
  band(g, pts, w * p.s, BARK[1], 0.6 * a, taper);
  for (const o of [-0.28, 0.02, 0.3]) band(g, pts.map((v, i) => v + (i % 2 ? Math.sin(side) : Math.cos(side)) * o * w * p.s * taper(i / pts.length)), 0.025 * p.s, BARK[0], 0.7 * a, taper);
  for (let i = 0; i < 7; i++) { const f = 0.4 + i * 0.09, q = mix(foot, top, f), o = i % 2 ? 1 : -1; ribbon(g, curve(q, polar(q, p.ahead + o * 0.95, (0.6 - 0.35 * f) * p.s), o * 0.1, 0, 1, 5), 0.09 * p.s, FROST, 0.7 * a, TAIL); }
}
