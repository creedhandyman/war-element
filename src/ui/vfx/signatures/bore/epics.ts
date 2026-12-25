/** BORE's epics' Specials and rares' Talents (see ../kit.ts). Stone has weight:
 *  its boulders and rubble are drawn solid, not as light, with dust where they
 *  come down; the light belongs to the blue crystal grown through it. */
import type { Signature } from "../types";
import {
  angleTo, arc, band, BOTH, clamp01, curve, dist, easeIn, easeOut, env, epic, EVEN, GEM, HEAD, HEXPLATE, jag, mix, Painter, polar, put, rand,
  ribbon, SHARD, smooth, span, TAIL, talent, TAU, UP, type Spot, type Tone,
} from "../kit";
import type { Pt } from "../../looks/types";

const CRYSTAL: Tone = [0xf0f8ff, 0x86c4ff, 0x2a66f2, 0x0e2070];
const DUST: Tone = [0xf4e2c0, 0xcfae7c, 0x8e6c42, 0x3e2c18];
const SAND: Tone = [0xfff0cc, 0xf2c070, 0xc07c2c, 0x54300e];
const GOLD: Tone = [0xfffbe2, 0xffdc7c, 0xd89a26, 0x5e3c0c];
const MAGMA: Tone = [0xfff0c0, 0xffa03c, 0xee4408, 0x661202];
const IRON: Tone = [0xf4f0f6, 0xb4aebc, 0x6c6474, 0x26222c];
const BLOOD: Tone = [0xffdcd2, 0xff5c4a, 0xc01220, 0x4a040a];

type Stuff = readonly [dark: number, face: number, lit: number];
const ROCKY: Stuff = [0x2c231b, 0x6a5743, 0xb99f7c];
const BASALT: Stuff = [0x17120f, 0x3f332b, 0xff8a3a];
const SLATE: Stuff = [0x1c1d24, 0x4a4c58, 0x8ec4ff];
const IRONY: Stuff = [0x2a2832, 0x85809a, 0xf0ecfa];

/** An uneven stone's outline, unit size. */
const lump = () => Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * TAU + rand(-0.22, 0.22), r = rand(0.78, 1.08); return [Math.cos(a) * r, Math.sin(a) * r]; }).flat();
/** One solid stone: dark body, a face that has the light, a lit edge. */
function stone(g: Parameters<Parameters<Painter["paint"]>[1]>[0], shape: number[], c: Pt, ang: number, r: number, of: Stuff, a = 1) {
  const o = put(shape, c.x, c.y, ang, r), hub = { x: c.x + r * 0.18, y: c.y + r * 0.2 };
  g.poly(o, true).fill({ color: of[0], alpha: a });
  const n = shape.length / 2;
  for (let i = 0; i < n; i++) { // the faces turned up and to the left
    const x = o[i * 2], y = o[i * 2 + 1], x2 = o[((i + 1) % n) * 2], y2 = o[((i + 1) % n) * 2 + 1], up = -((x + x2) / 2 - c.x) * 0.5 - ((y + y2) / 2 - c.y);
    if (up > r * 0.1) g.poly([hub.x, hub.y, x, y, x2, y2], true).fill({ color: up > r * 0.72 ? of[2] : of[1], alpha: a * (up > r * 0.72 ? 0.75 : 0.95) });
  }
}
/** Dust that hangs where something heavy came down. */
const dust = (p: Painter, c: Pt, delay: number, o: { n?: number; r?: number; size?: number; a?: number; tone?: Tone; secs?: number } = {}) =>
  p.puffs({ x: c.x, y: c.y + 0.22 * p.s }, o.tone ?? DUST, { n: o.n ?? 6, r: o.r ?? 0.5, size: o.size ?? 0.2, dy: -0.14, a: o.a ?? 0.3, delay, secs: o.secs ?? 0.55 });
/** Broken stone thrown out and falling. */
function rubble(p: Painter, c: Pt, o: { n?: number; r?: number; size?: number; delay?: number; of?: Stuff; dir?: number; fan?: number; secs?: number } = {}) {
  const { n = 8, r = 0.8, size = 0.07, delay = 0, of = ROCKY, dir = UP, fan = 2, secs = 0.5 } = o;
  const set = Array.from({ length: p.n(n) }, () => ({ s: lump(), a: dir + rand(-fan, fan), d: rand(0.45, 1.05) * r, z: rand(0.6, 1.3) * size, sp: rand(-14, 14) }));
  p.paint(secs, (g, u, time) => { for (const x of set) { const q = polar(c, x.a, x.d * easeOut(u) * p.s); stone(g, x.s, { x: q.x, y: q.y + 0.75 * u * u * p.s }, x.sp * time, x.z * p.s, of, 1 - span(u, 0.7, 1)); } }, delay, true);
}
/** A boulder thrown from `a` to `b`, solid and turning, breaking where it lands. */
function hurl(p: Painter, a: Pt, b: Pt, o: { size?: number; lob?: number; delay?: number; secs?: number; of?: Stuff; tone?: Tone; hit?: number; ease?: (x: number) => number } = {}) {
  const { size = 0.2, lob = 0.4, delay = 0, secs = 0.25, of = ROCKY, tone = DUST, hit = 1, ease = smooth } = o, s = lump(), sp = rand(8, 14) * (Math.random() < 0.5 ? -1 : 1);
  const at = (f: number): Pt => { const q = mix(a, b, f); return { x: q.x, y: q.y - 4 * lob * f * (1 - f) * p.s }; };
  p.paint(secs, (g, u) => { const f = ease(u), pts: number[] = []; for (let i = 0; i <= 7; i++) { const q = at(Math.max(0, f - 0.3 * (1 - i / 7))); pts.push(q.x, q.y); } ribbon(g, pts, size * 1.3 * p.s, tone, 0.35, HEAD); }, delay);
  p.paint(secs, (g, u, time) => stone(g, s, at(ease(u)), sp * time, size * p.s * Math.min(1, 0.5 + 2 * u), of), delay, true);
  if (!hit) return;
  p.burst(b, tone, { k: 0.75 * hit, n: 7, spikes: 6, delay: delay + secs });
  rubble(p, b, { n: 6, r: 0.7 * hit, size: size * 0.36, of, delay: delay + secs });
  dust(p, b, delay + secs, { n: 4, r: 0.35 * hit });
}
/** The ground breaking along a line and heaving. */
function rift(p: Painter, a: Pt, b: Pt, tone: Tone, o: { delay?: number; secs?: number; w?: number } = {}) {
  const { delay = 0, secs = 0.6, w = 0.09 } = o, main = jag(a, b, 0.05, 9), twigs = Array.from({ length: 6 }, (_, i) => { const j = 2 + i, q = { x: main[j * 2], y: main[j * 2 + 1] }; return { at: j / 9, pts: jag(q, polar(q, angleTo(a, b) + (i % 2 ? 1 : -1) * rand(0.6, 1.1), rand(0.2, 0.42) * p.s), 0.14, 4) }; });
  const cut = (pts: number[], f: number) => pts.slice(0, Math.max(4, 2 * Math.ceil((pts.length / 2) * f)));
  for (const dark of [true, false]) p.paint(secs, (g, u) => {
    const h = easeOut(clamp01(u / 0.35)), k = 1 - span(u, 0.5, 1);
    const line = (pts: number[], z: number) => { if (dark) band(g, pts, z * 2.2 * p.s, 0x060302, 0.85 * k, BOTH); else { band(g, pts, z * 1.5 * p.s, tone[2], 0.6 * k, BOTH); band(g, pts, z * 0.5 * p.s, tone[0], 0.95 * k, BOTH); } };
    line(cut(main, h), w);
    for (const t of twigs) if (h > t.at) line(t.pts, w * 0.6);
  }, delay, dark);
}
/** Crystals driven up out of the ground: long clear blades, one side lit. */
function spires(p: Painter, c: Pt, tone: Tone, o: { n?: number; h?: number; wide?: number; delay?: number; secs?: number } = {}) {
  const { n = 5, h = 0.8, wide = 0.7, delay = 0, secs = 0.6 } = o;
  const set = Array.from({ length: n }, (_, i) => { const f = n > 1 ? (i / (n - 1)) * 2 - 1 : 0; return { x: (f * wide) / 2, l: h * (1 - 0.45 * f * f) * rand(0.8, 1.1), a: UP + f * 0.5 + rand(-0.08, 0.08), w: rand(0.075, 0.12), at: rand(0, 0.1) }; });
  p.paint(secs, (g, u) => {
    const k = 1 - span(u, 0.6, 1);
    for (const s of set) {
      const q = easeOut(span(u, s.at, s.at + 0.16)); if (q <= 0.03) continue;
      const root = { x: c.x + s.x * p.s, y: c.y + 0.38 * p.s }, tip = polar(root, s.a, s.l * q * p.s), sh = polar(root, s.a, s.l * q * 0.72 * p.s), l = polar(sh, s.a - 1.57, s.w * p.s), r = polar(sh, s.a + 1.57, s.w * p.s), bl = polar(root, s.a - 1.57, s.w * 0.6 * p.s), br = polar(root, s.a + 1.57, s.w * 0.6 * p.s);
      g.poly([bl.x, bl.y, l.x, l.y, tip.x, tip.y, r.x, r.y, br.x, br.y], true).fill({ color: tone[2], alpha: 0.5 * k });
      g.poly([bl.x, bl.y, l.x, l.y, tip.x, tip.y, root.x, root.y], true).fill({ color: tone[1], alpha: 0.4 * k });
      band(g, [root.x, root.y, sh.x, sh.y, tip.x, tip.y], 0.03 * p.s, tone[0], 0.95 * k, EVEN);
    }
  }, delay);
}
/** SLEEP settling on a card: slow rings sinking over it, dimmer each time. */
function lull(p: Painter, c: Pt, tone: Tone, delay: number) {
  p.paint(0.6, (g, u) => { for (let i = 0; i < 3; i++) { const q = span(u, i * 0.18, 0.62 + i * 0.18); if (q > 0 && q < 1) ribbon(g, arc({ x: c.x, y: c.y + (0.7 * q - 0.42) * p.s }, (0.46 - 0.1 * q) * p.s, 0.13 * p.s, 0, TAU, 20), 0.045 * p.s, tone, 0.75 * Math.sin(Math.PI * q), EVEN); } }, delay);
}

export const BORE_EPICS: Record<string, Signature> = {
  // KRYSTAL RAIN: she looses one arrow straight up. The roof of the cave comes
  // down as blue glass, on every one of them.
  bore_krysteel: epic({
    shake: 1.3,
    lunge: false,
    deliver(p, T) { p.gather(p.me, CRYSTAL, { glyph: SHARD, n: 7, r: 0.75, size: 0.1, secs: T * 0.45 }); p.fly(p.me, { x: p.me.x, y: p.me.y - 2.6 * p.s }, CRYSTAL, { glyph: SHARD, size: 0.26, tail: 0.5, tailW: 0.1, delay: T * 0.4, secs: T * 0.6, sparks: 24 }); },
    land(p) {
      p.each(p.foes, 0.03, (f, d) => {
        p.dim(f, { a: 0.34 });
        p.fall(f, CRYSTAL, { glyph: SHARD, n: 5, size: 0.25, h: 1.5, slant: 0.12, wide: 0.75, every: 0.05, secs: 0.17, delay: d, tail: 0.4 });
        p.glint(f, CRYSTAL, { r: 0.75, delay: d + 0.2, secs: 0.35 });
        p.scatter(f, CRYSTAL, { glyph: SHARD, n: 7, size: 0.09, r: 0.8, g: 0.8, spin: 9, delay: d + 0.22, secs: 0.45 });
      });
    },
  }),
  // RIGID SMASH: a standing slab, taller than they are, heeled over onto them.
  bore_rhe: epic({
    shake: 2,
    lunge: false,
    deliver(p, T) { p.foes.forEach((f) => { slab(p, f, 0, T, 0.0, 0.12); p.ring({ x: f.x, y: f.y + 0.3 * p.s }, GOLD, { r0: 0.75, r1: 0.35, sq: 0.4, secs: T, w: 0.04 }); }); p.gather(p.me, GOLD, { n: 7, secs: T * 0.8 }); },
    land(p) {
      p.each(p.foes, 0.09, (f, d) => {
        slab(p, f, d, 0.17, 0.12, 1);
        const hit = d + 0.15;
        p.dim(f, { a: 0.4, r: 0.65, delay: hit });
        p.burst(f, GOLD, { k: 1.2 * f.k, n: 12, delay: hit });
        p.ring({ x: f.x, y: f.y + 0.15 * p.s }, GOLD, { r0: 0.2, r1: 1, sq: 0.45, w: 0.08, delay: hit });
        p.cracks(f, GOLD, { n: 8, r: 0.72, delay: hit, secs: 0.55 });
        rubble(p, f, { n: 10, r: 0.95, size: 0.1, delay: hit });
        dust(p, f, hit, { n: 7, r: 0.65, size: 0.25 });
        lull(p, f, GOLD, hit + 0.18);
      });
    },
  }),
  // QUAKING COMET: it comes in low over the board and the ground jumps twice.
  bore_shift: epic({
    shake: 2.2,
    lunge: false,
    deliver(p, T) { const c = p.mid, from = polar(c, p.ahead + Math.PI + 0.75, 3.2 * p.s); p.cracks(p.me, CRYSTAL, { n: 6, r: 0.5, secs: T + 0.2 }); hurl(p, { x: from.x, y: Math.min(from.y, c.y - 2.4 * p.s) }, c, { size: 0.34, lob: 0, delay: T * 0.3, secs: T * 0.7, of: BASALT, tone: MAGMA, hit: 0, ease: easeIn }); },
    land(p) {
      const c = p.mid;
      p.burst(c, MAGMA, { k: 1.5, n: 18 });
      rubble(p, c, { n: 12, r: 1.3, size: 0.12, of: BASALT, fan: 3.1 });
      for (let i = 0; i < 2; i++) p.ring(c, i ? CRYSTAL : MAGMA, { r0: 0.2, r1: 2.6, sq: 0.7, w: 0.11, secs: 0.5, delay: i * 0.18 });
      p.each(p.foes, 0.03, (f, d) => { for (let i = 0; i < 2; i++) { const t = d + 0.05 + i * 0.18, at = i ? f.to : f; p.cracks(at, i ? CRYSTAL : MAGMA, { n: 6, r: 0.6, delay: t, secs: 0.5 }); p.burst(at, i ? CRYSTAL : MAGMA, { k: 0.6 * f.k, n: 6, spikes: 4, dir: UP, fan: 1.2, delay: t }); } dust(p, f.to, d + 0.1); });
    },
  }),
  // ROLLING BASH: the whole of him, end over end up the board; three blows as
  // he goes over them.
  bore_rollo: epic({
    shake: 1.7,
    lunge: false,
    deliver(p, T) { const to = p.foes[0] ? mix(p.end, p.foes[0], 0.45) : p.end, s = lump(), l = dist(p.me, to) / p.s; p.paint(T, (g, u) => { const q = mix(p.me, to, easeIn(u)); stone(g, s, { x: q.x, y: q.y - Math.abs(Math.sin(u * 9)) * 0.08 * p.s }, easeIn(u) * l * 3.4, 0.4 * p.s, ROCKY, Math.min(1, u * 5)); }, 0, true); for (let i = 0; i < 4; i++) dust(p, mix(p.me, to, (i + 0.5) / 4), T * (0.35 + 0.16 * i), { n: 4, r: 0.25 }); p.dash(p.me, to, DUST, { n: 4, wide: 0.6, delay: T * 0.5, secs: T * 0.6 }); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.36, r: 0.6 });
        const side = p.ahead + Math.PI / 2;
        for (let i = 0; i < 3; i++) {
          const at = polar(polar(f, side, (i - 1) * 0.2 * p.s), p.ahead, (i - 1) * 0.14 * p.s), t = d + i * 0.11;
          p.burst(at, i === 2 ? CRYSTAL : DUST, { k: (0.75 + 0.2 * i) * f.k, n: 7, dir: p.ahead, fan: 1.2, delay: t });
          p.ring(at, DUST, { r0: 0.15, r1: 0.5 + 0.12 * i, delay: t, secs: 0.3, w: 0.06 });
          rubble(p, at, { n: 5, r: 0.7, dir: p.ahead, fan: 1.2, delay: t });
        }
        dust(p, f, d + 0.1, { n: 7 });
      });
      dust(p, p.end, 0.1, { n: 4 });
    },
  }),
  // ROCK SLIDE: five of them, and he is no marksman. The ones that go by break
  // up and come back to him as wall.
  bore_monger: epic({
    shake: 2,
    lunge: false,
    deliver(p, T) { p.foes.slice(0, 1).forEach((f) => hurl(p, { x: p.me.x, y: p.me.y - 0.4 * p.s }, f, { size: 0.24, lob: 0.55, delay: T * 0.4, secs: T * 0.6, hit: 0 })); const s = Array.from({ length: 4 }, lump); p.paint(T, (g, u, time) => s.forEach((x, i) => stone(g, x, { x: p.me.x + (i - 1.5) * 0.3 * p.s, y: p.me.y - (0.65 * easeOut(clamp01(u * 2.5 - i * 0.2)) - 0.2 - 0.03 * Math.sin(time * 14 + i)) * p.s }, i + time, 0.14 * p.s, ROCKY, clamp01(u * 5 - i * 0.4))), 0, true); },
    land(p) {
      const f = p.foes[0] ?? { ...p.mid, k: 1 };
      p.dim(f, { a: 0.36, r: 0.65 });
      p.burst(f, DUST, { k: 1.1, n: 10 }); rubble(p, f, { n: 8 }); dust(p, f, 0);
      for (let i = 1; i < 5; i++) { const wide = i % 2, at = wide ? polar(f, i * 1.9, rand(0.6, 0.8) * p.s) : polar(f, i * 1.7, 0.16 * p.s); hurl(p, { x: p.me.x + (i - 2) * 0.25 * p.s, y: p.me.y - 0.4 * p.s }, at, { size: 0.2, lob: 0.5, delay: i * 0.07, secs: 0.16, hit: wide ? 0.6 : 0.95 }); }
      p.plate(p.end, SAND, { shape: HEXPLATE, delay: 0.42, secs: 0.5 });
    },
  }),
  // DIRT DRILLER: nose down, a spiral, a hump of earth moving off, and nobody
  // there.
  bore_obsidi: epic({
    shake: 0.8,
    land(p) {
      const c = { x: p.end.x, y: p.end.y + 0.12 * p.s };
      p.paint(0.6, (g, u) => { const k = env(u, 0.1, 0.4); for (const f of [1, 0.78, 0.55]) g.ellipse(c.x, c.y, 0.52 * f * p.s, 0.36 * f * p.s).fill({ color: 0x080503, alpha: 0.32 * k }); }, 0, true);
      p.paint(0.6, (g, u, time) => { const k = env(u, 0.08, 0.4); for (let i = 0; i < 3; i++) { const pts: number[] = []; for (let j = 0; j <= 18; j++) { const f = j / 18, a = f * 7 + i * 2.1 - time * 22, r = (0.55 - 0.48 * f) * p.s; pts.push(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r * 0.62 - (0.35 - 0.35 * f) * (1 - u) * p.s); } ribbon(g, pts, 0.075 * p.s, i ? DUST : CRYSTAL, k, TAIL); } });
      for (let i = 0; i < 3; i++) rubble(p, c, { n: 6, r: 0.95, size: 0.09, of: SLATE, delay: i * 0.1, fan: 1.3 });
      dust(p, c, 0.05, { n: 9, r: 0.6, size: 0.24, a: 0.34 });
      rift(p, c, polar(c, p.ahead, 1.05 * p.s), CRYSTAL, { delay: 0.32, secs: 0.55, w: 0.06 });
    },
  }),
  // SABOR POUNCE: up, over, and two long sabres go in together.
  bore_rohojohn: epic({
    shake: 1.6,
    lunge: false,
    deliver(p, T) { p.foes.slice(0, 1).forEach((f) => { p.fly(p.me, f, CRYSTAL, { glyph: GEM, size: 0.16, lob: 0.7, tail: 0.65, tailW: 0.24, delay: T * 0.25, secs: T * 0.75, sparks: 20 }); }); dust(p, p.me, 0, { n: 6 }); p.spray(p.me, DUST, { n: 9, dir: p.ahead + Math.PI, fan: 0.8, g: 3 }); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.4, r: 0.65 });
        for (const s of [-1, 1]) p.paint(0.5, (g, u) => { const h = easeIn(clamp01(u / 0.16)), k = 1 - span(u, 0.45, 1), a = { x: f.x + s * 0.24 * p.s, y: f.y - 0.72 * p.s }, b = { x: f.x + s * 0.15 * p.s, y: f.y + 0.4 * p.s }; ribbon(g, curve(a, b, s * 0.12, 0, h, 10), 0.17 * p.s, CRYSTAL, k, (v) => 0.4 + 0.6 * (1 - v)); }, d);
        p.burst(f, CRYSTAL, { k: 1.15 * f.k, n: 12, delay: d + 0.07 });
        p.claws({ x: f.x, y: f.y + 0.1 * p.s }, CRYSTAL, { n: 3, ang: 0.5, len: 0.9, delay: d + 0.14 });
        p.spray(f, BLOOD, { n: 10, v: 2.2, g: 5, size: 6, delay: d + 0.1 });
        p.orbit({ x: f.x, y: f.y - 0.3 * p.s }, GOLD, { n: 3, r: 0.32, size: 0.05, sq: 0.35, turns: 1.1, delay: d + 0.3, secs: 0.55 });
        dust(p, f, d + 0.06);
      });
    },
  }),
  // ROLL OUT COMBO KILLER (Talent): one. Two. Three. FOUR.
  bore_rock: talent({
    shake: 2.1,
    deliver(p, T) { p.foes.forEach((f) => p.dash(p.me, f, DUST, { n: 4, wide: 0.5, delay: T * 0.55, secs: T * 0.45 })); p.gather(p.me, CRYSTAL, { n: 6, r: 0.5, secs: T * 0.6 }); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.4, r: 0.65 });
        for (let i = 0; i < 4; i++) {
          const last = i === 3, at = last ? f : polar(f, p.ahead + (i % 2 ? 1.6 : -1.6), 0.22 * p.s), t = d + [0, 0.1, 0.2, 0.36][i], k = 0.45 + 0.27 * i, a = p.ahead + (last ? 0 : i % 2 ? -0.7 : 0.7), from = polar(at, a + Math.PI, (0.35 + 0.1 * i) * p.s);
          p.paint(0.16, (g, u) => ribbon(g, curve(from, at, 0.1, Math.max(0, easeOut(u) - 0.7), easeOut(u), 6), (0.1 + 0.05 * i) * p.s, last ? CRYSTAL : DUST, 1 - u, HEAD), Math.max(0, t - 0.05));
          p.burst(at, last ? CRYSTAL : DUST, { k, n: 5 + 3 * i, delay: t, dir: a, fan: last ? Math.PI : 1 });
          p.ring(at, last ? CRYSTAL : DUST, { r0: 0.08, r1: 0.26 + 0.2 * i, w: 0.04 + 0.014 * i, delay: t, secs: 0.24 + 0.03 * i });
          rubble(p, at, { n: 2 + 3 * i, r: 0.4 + 0.2 * i, size: 0.05 + 0.01 * i, delay: t });
        }
        p.cracks(f, CRYSTAL, { n: 8, r: 0.75, delay: d + 0.36, secs: 0.45 });
      });
    },
  }),
  // SEARCH AND RESCUE (Talent): two paths of old stone, out and back, and the
  // two of them step off the other's end.
  bore_stone: talent({
    shake: 0.4,
    land(p) {
      const to = p.friends[0] ?? p.aided[0] ?? p.end, b = dist(p.me, p.end) > 2 ? p.end : to;
      for (const [a, c] of [[p.me, b], [b, p.me]] as const) {
        p.paint(0.6, (g, u) => { const f = smooth(clamp01(u * 1.5)); ribbon(g, curve(a, c, 0.2, Math.max(0, f - 0.45), f, 16), 0.11 * p.s, CRYSTAL, 1 - span(u, 0.7, 1), HEAD); });
        const steps = Array.from({ length: 5 }, (_, i) => { const q = curve(a, c, 0.2, (i + 0.5) / 5, (i + 0.5) / 5, 1); return { x: q[0], y: q[1], s: lump(), a: rand(0, TAU) }; });
        p.paint(0.65, (g, u) => steps.forEach((s, i) => { const k = env(clamp01((u - i * 0.09) / 0.55), 0.2, 0.35); if (k > 0) stone(g, s.s, { x: s.x, y: s.y + (1 - k) * 0.12 * p.s }, s.a, 0.1 * p.s, SLATE, k); }), 0, true);
      }
      for (const c of [p.me, b]) { p.sigil({ x: c.x, y: c.y + 0.28 * p.s }, CRYSTAL, { r: 0.5, sides: 4, rings: 2, sq: 0.42, delay: 0.24, secs: 0.5 }); p.rise(c, CRYSTAL, { glyph: SHARD, n: 5, size: 0.07, delay: 0.3, secs: 0.45 }); dust(p, c, 0.32, { n: 4 }); }
    },
  }),
  // VENGEANCE: everything that hit him this round is still in him, red in the
  // cracks. He gives it back through the floor.
  bore_bolder: epic({
    shake: 2.1,
    lunge: false,
    deliver(p, T) { p.cracks(p.me, BLOOD, { n: 8, r: 0.55, secs: T + 0.15 }); p.gather(p.me, BLOOD, { n: 9, r: 0.8, secs: T * 0.7 }); p.foes.forEach((f) => rift(p, p.me, f, BLOOD, { delay: T * 0.5, secs: T * 0.5 + 0.45 })); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.42, r: 0.65 });
        const s = Array.from({ length: 5 }, lump); // a fist's worth of ground, straight up
        p.paint(0.5, (g, u) => s.forEach((x, i) => { const h = easeOut(clamp01(u * 3)) - easeIn(span(u, 0.45, 1)) * 1.2; stone(g, x, { x: f.x + (i - 2) * 0.17 * p.s, y: f.y + (0.42 - (0.75 - 0.13 * Math.abs(i - 2)) * h) * p.s }, i * 1.3, 0.16 * p.s, ROCKY, 1 - span(u, 0.75, 1)); }), d, true);
        p.burst(f, BLOOD, { k: 1.3 * f.k, n: 14, dir: UP, fan: 1.4, delay: d });
        p.cracks({ x: f.x, y: f.y + 0.3 * p.s }, BLOOD, { n: 8, r: 0.8, delay: d, secs: 0.6 });
        rubble(p, f, { n: 9, r: 1.05, size: 0.09, delay: d + 0.03 });
        dust(p, f, d + 0.05, { n: 7 });
        lull(p, f, IRON, d + 0.34);
      });
    },
  }),
  // DIAMOND ASSAULT: two blades, crossed, on each. What shatters off them, he
  // is wearing.
  bore_sheish: epic({
    shake: 1.1,
    deliver(p, T) { for (const s of [-1, 1]) p.glint(polar(p.me, p.ahead + s * 0.9, 0.35 * p.s), CRYSTAL, { r: 0.6, secs: T * 0.7, ang: s * 0.5 }); p.foes.forEach((f) => p.dash(p.me, f, CRYSTAL, { n: 2, wide: 0.3, w: 0.05, delay: T * 0.6, secs: T * 0.4 })); },
    land(p) {
      p.each(p.foes, 0.14, (f, d) => {
        p.dim(f, { a: 0.4, delay: d });
        for (const s of [-1, 1]) p.slash(f, CRYSTAL, { ang: UP + s * 0.72, len: 1.35, w: 0.1, bow: 0, delay: d + (s > 0 ? 0.05 : 0), secs: 0.42 });
        p.glint(f, CRYSTAL, { r: 0.7, ang: 0.785, delay: d + 0.06, secs: 0.36 });
        p.burst(f, CRYSTAL, { k: 0.8 * f.k, n: 10, spikes: 0, delay: d + 0.05 });
        for (let i = 0; i < p.n(5); i++) { const o = polar(f, rand(0, TAU), 0.55 * p.s); p.fly(o, p.end, CRYSTAL, { glyph: SHARD, size: 0.09, bow: rand(-0.2, 0.2), tail: 0.25, tailW: 0.03, delay: d + 0.14 + i * 0.02, secs: 0.3, ease: smooth, sparks: 0 }); }
        p.scatter(f, CRYSTAL, { glyph: GEM, n: 5, size: 0.07, r: 0.6, g: 0.4, delay: d + 0.05, secs: 0.3 });
      });
      p.plate(p.end, CRYSTAL, { shape: DIAMOND, r: 0.5, delay: 0.42, secs: 0.5 });
    },
  }),
  // EARTH SHATTER: the staff comes down once. The crack has blue light in it,
  // and it goes looking.
  bore_lithara: epic({
    shake: 1.7,
    lunge: false,
    deliver(p, T) { p.ring({ x: p.me.x, y: p.me.y + 0.3 * p.s }, CRYSTAL, { r0: 0.1, r1: 0.7, sq: 0.42, secs: T * 0.6 }); p.burst({ x: p.me.x, y: p.me.y + 0.3 * p.s }, CRYSTAL, { k: 0.6, n: 6, dir: UP, fan: 1 }); p.foes.forEach((f) => rift(p, { x: p.me.x, y: p.me.y + 0.2 * p.s }, { x: f.x, y: f.y + 0.2 * p.s }, CRYSTAL, { delay: T * 0.15, secs: T * 0.85 + 0.5, w: 0.08 })); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.4, r: 0.65 });
        p.cracks({ x: f.x, y: f.y + 0.15 * p.s }, CRYSTAL, { n: 9, r: 0.78, w: 0.065, delay: d, secs: 0.75 });
        spires(p, f, CRYSTAL, { n: 5, h: 0.85, delay: d + 0.04, secs: 0.6 });
        p.burst({ x: f.x, y: f.y + 0.2 * p.s }, CRYSTAL, { k: f.k, n: 10, dir: UP, fan: 1.1, delay: d + 0.03 });
        rubble(p, f, { n: 6, of: SLATE, delay: d + 0.04 });
        lull(p, f, CRYSTAL, d + 0.32);
      });
    },
  }),
  // MAGNETIC SHIELD: every loose scrap on the field comes off the ground and
  // goes round somebody.
  bore_gemaga: epic({
    shake: 0.5,
    land(p) {
      p.paint(0.6, (g, u) => { const k = env(u, 0.12, 0.45); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const r = (0.32 + 0.2 * i) * (0.6 + 0.4 * easeOut(u)) * p.s; ribbon(g, arc({ x: p.me.x + s * r * 0.75, y: p.me.y }, r * 0.75, r, s > 0 ? Math.PI : 0, (s > 0 ? Math.PI : 0) + TAU * easeOut(clamp01(u * 1.6)), 20), 0.035 * p.s, CRYSTAL, 0.8 * k, BOTH); } });
      p.each(p.aided.length ? p.aided : [p.me], 0.05, (f, d) => {
        const bits = Array.from({ length: 9 }, (_, i) => ({ s: lump(), a: (i / 9) * TAU + rand(-0.2, 0.2), z: rand(0.07, 0.125), h: rand(-0.24, 0.24), at: rand(0, 0.15) }));
        for (const back of [true, false]) p.paint(0.8, (g, u, time) => { for (const b of bits) { const q = easeOut(span(u, b.at, b.at + 0.3)), a = b.a + time * 7, near = Math.sin(a) > 0; if (near === back) continue; const R = (1.1 - 0.56 * q) * p.s; stone(g, b.s, { x: f.x + Math.cos(a) * R, y: f.y + (b.h + 0.4 * (1 - q)) * p.s + Math.sin(a) * R * 0.34 }, a * 2, b.z * p.s * (near ? 1 : 0.75), IRONY, q * (1 - span(u, 0.8, 1)) * (near ? 1 : 0.6)); } }, d + 0.1, true);
        p.dome(f, CRYSTAL, { r: 0.55, bands: 2, delay: 0.32 + d, secs: 0.55 });
      });
    },
  }),
  // MAGMA ROCK BURST: the staff points, and a small volcano happens under one
  // of them. The rest get what comes down.
  bore_valcana: epic({
    shake: 1.8,
    lunge: false,
    deliver(p, T) { p.gather({ x: p.me.x, y: p.me.y - 0.35 * p.s }, CRYSTAL, { n: 7, r: 0.6, secs: T * 0.6 }); p.foes.slice(0, 1).forEach((f) => p.cracks({ x: f.x, y: f.y + 0.2 * p.s }, MAGMA, { n: 7, r: 0.6, delay: T * 0.35, secs: T * 0.65 + 0.35 })); },
    land(p) {
      const hit = p.foes[0]; if (!hit) return;
      const vent = { x: hit.x, y: hit.y + 0.25 * p.s };
      p.dim(hit, { a: 0.4, r: 0.65 });
      const jets = Array.from({ length: p.n(14) }, () => ({ v: rand(-0.75, 0.75), h: rand(0.6, 1.5), at: rand(0, 0.3), w: rand(0.07, 0.14) }));
      p.paint(0.68, (g, u) => { // gouts of it, thrown up and coming down again
        for (const j of jets) {
          const f1 = span(u, j.at, j.at + 0.65), f0 = Math.max(0, f1 - 0.36); if (f1 - f0 < 0.02 || f1 >= 1) continue;
          const pts: number[] = []; for (let i = 0; i <= 8; i++) { const f = f0 + ((f1 - f0) * i) / 8; pts.push(vent.x + j.v * f * p.s, vent.y - 4 * j.h * (1 - 0.45 * Math.abs(j.v)) * f * (1 - f) * p.s); }
          ribbon(g, pts, j.w * p.s, MAGMA, 0.9 * env(f1, 0.08, 0.2), HEAD);
        }
      });
      p.glow(vent, 1.3, MAGMA[2], 0.7, 0.6);
      p.burst(hit, MAGMA, { k: 1.2 * hit.k, n: 16, dir: UP, fan: 1 });
      rubble(p, vent, { n: 8, r: 1.1, size: 0.09, of: BASALT, fan: 1 });
      p.each(p.foes.slice(1), 0.03, (f, d) => hurl(p, { x: vent.x, y: vent.y - 0.7 * p.s }, f, { size: 0.12, lob: 0.5, delay: 0.08 + d, secs: 0.24, of: BASALT, tone: MAGMA, hit: 0.65 }));
      p.flames(hit, MAGMA, { n: 4, h: 0.4, delay: 0.35, secs: 0.5 });
    },
  }),
  // FULL CHARGE: up the column, horn first, everything behind the front rank
  // packed together and burst.
  bore_rhino: epic({
    shake: 2.3,
    lunge: false,
    deliver(p, T) { const to = p.foes[0] ?? p.end; ram(p, p.me, to, T * 0.25, T * 0.75); for (let i = 0; i < 4; i++) dust(p, mix(p.me, to, i / 4), T * (0.3 + 0.15 * i), { n: 4, r: 0.35 }); },
    land(p) {
      const far = [...p.foes].sort((a, b) => dist(p.me, b) - dist(p.me, a))[0] ?? p.end;
      if (dist(p.me, far) > 2) rift(p, p.me, far, CRYSTAL, { secs: 0.55, w: 0.07 });
      p.each([...p.foes].sort((a, b) => dist(p.me, a) - dist(p.me, b)), 0.08, (f, d, i) => {
        p.dim(f, { a: 0.38, r: 0.6 });
        if (!i) p.paint(0.45, (g, u) => { const h = easeOut(clamp01(u / 0.2)), k = 1 - span(u, 0.4, 1), a = polar(f, p.ahead + Math.PI - 0.5, 0.6 * p.s), b = polar(f, p.ahead + 0.25, 0.65 * p.s); ribbon(g, curve(a, b, 0.22, 0, h, 14), 0.27 * p.s, CRYSTAL, k, (v) => Math.min(1, v * 5) * Math.pow(1 - v, 0.7)); });
        p.burst(f, i ? DUST : CRYSTAL, { k: (i ? 0.85 : 1.25) * f.k, n: 11, dir: p.ahead, fan: 1.2, delay: d + 0.03 });
        rubble(p, f, { n: 7, r: 0.95, dir: p.ahead, fan: 1.2, delay: d + 0.03 });
        if (dist(f, f.to) > 2) p.dash(f, f.to, DUST, { n: 4, wide: 0.6, delay: d + 0.04, secs: 0.35 });
        dust(p, f.to, d + 0.12, { n: 6 });
      });
    },
  }),
  // REDLINE (Talent): the needle goes round, the back end digs in, and it is
  // two squares away with the dust still standing.
  bore_dunebuggy: talent({
    shake: 0.9,
    lunge: false,
    land(p) {
      const back = polar(p.me, p.ahead + Math.PI, 0.32 * p.s), far = dist(p.me, p.end) > 2 ? p.end : polar(p.me, p.ahead, 0.6 * p.s), side = p.ahead + Math.PI / 2;
      p.paint(0.6, (g, u, time) => { const k = env(u, 0.1, 0.35), q = easeOut(clamp01(u * 1.8)), a1 = 2.4 + 4.6 * q + 0.08 * Math.sin(time * 60); ribbon(g, arc(p.end, 0.48 * p.s, 0.48 * p.s, 2.4, a1, 20), 0.07 * p.s, q > 0.8 ? MAGMA : SAND, k, HEAD); const e = polar(p.end, a1, 0.42 * p.s); ribbon(g, [p.end.x, p.end.y, (p.end.x + e.x) / 2, (p.end.y + e.y) / 2, e.x, e.y], 0.045 * p.s, CRYSTAL, k, TAIL); }, 0.12);
      for (const s of [-1, 1]) { const o = polar(back, side, s * 0.2 * p.s); p.spray(o, SAND, { n: 14, v: 3, dir: p.ahead + Math.PI, fan: 0.4, g: 3, life: 0.45 }); p.lash(o, polar(far, side, s * 0.2 * p.s), SAND, { w: 0.07, bow: 0, delay: 0.1, secs: 0.45, taper: HEAD }); }
      p.dash(back, polar(far, p.ahead, 0.3 * p.s), CRYSTAL, { n: 4, wide: 0.75, w: 0.04, delay: 0.12, secs: 0.42 });
      p.puffs(back, SAND, { n: 10, r: 0.45, size: 0.28, dx: -0.6 * p.m.ahead.x, dy: -0.6 * p.m.ahead.y - 0.1, a: 0.32, secs: 0.75 });
    },
  }),
  // DUST DEVIL: three of them, three columns of grit, walking.
  bore_badlands_bandits: epic({
    shake: 0.9,
    lunge: false,
    deliver(p, T) { p.swirl(p.me, SAND, { arms: 5, turns: 1, r0: 0.75, r1: 0.25, w: 0.07, sq: 0.6, secs: T * 0.7 }); p.foes.forEach((f, i) => devil(p, p.me, f, T * 0.25, T * 0.75, 0.75, i)); },
    land(p) {
      p.each(p.foes, 0.05, (f, d, i) => {
        p.dim(f, { a: 0.36, r: 0.6 });
        devil(p, f, f, d, 0.7, 1, i);
        p.puffs(f, SAND, { n: 8, r: 0.5, size: 0.26, dy: -0.15, a: 0.3, delay: d + 0.06, secs: 0.75 });
        rubble(p, f, { n: 5, r: 0.8, size: 0.05, delay: d + 0.05, fan: 3 });
        for (const s of [-1, 1]) p.slash({ x: f.x, y: f.y - 0.1 * p.s }, SAND, { ang: s * 0.25, len: 1.1, w: 0.08, bow: s * 0.14, delay: d + 0.12 + (s > 0 ? 0.07 : 0) });
      });
    },
  }),
  // HOOD FLARE (Talent): it rears, it opens, it sways; and the other one's
  // eyes close.
  bore_kingcobra_tok: talent({
    shake: 0.3,
    lunge: false,
    deliver(p, T) { hood(p, p.me, T + 0.1); p.foes.forEach((f) => p.lash(p.me, f, GOLD, { w: 0.05, wave: 0.14, bow: 0.05, delay: T * 0.45, secs: T * 0.55 + 0.15, out: 0.8, taper: EVEN })); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.42, r: 0.65, secs: 0.8 });
        p.paint(0.6, (g, u) => { const k = env(u, 0.15, 0.35); for (let i = 0; i < 4; i++) { const r = ((0.62 - i * 0.14 + 0.14 * ((u * 3) % 1)) % 0.62) * p.s; ribbon(g, arc(f, r, r, u * 5 + i, u * 5 + i + 4.6, 18), 0.05 * p.s, GOLD, 0.85 * k * clamp01(r / (0.2 * p.s)), BOTH); } }, d);
        lull(p, f, GOLD, d + 0.18);
      });
    },
  }),
};

const DIAMOND = [0, -1, 0.72, 0, 0, 1, -0.72, 0];
/** Rhyolite's slab: standing over `f` (`lean` 0) and coming down on it (1). A
 *  rough thing: its edges are split, not cut. */
function slab(p: Painter, f: Spot, delay: number, secs: number, l0: number, l1: number) {
  const foot = { x: f.x - 0.42 * p.s, y: f.y + 0.44 * p.s };
  const L = [[0, -0.2], [0.24, -0.24], [0.5, -0.17], [0.78, -0.2], [0.93, -0.1]], R = [[1.08, 0.02], [0.96, 0.14], [0.7, 0.2], [0.42, 0.25], [0.2, 0.2], [0, 0.23]], mid = [[0, -0.04], [0.3, -0.08], [0.55, 0.01], [0.8, -0.04]];
  p.paint(secs, (g, u) => {
    const q = l0 + (l1 - l0) * easeIn(u), rise = l0 ? 1 : easeOut(clamp01(u * 1.6)), a = UP + 1.2 * q, h = 1.45 * rise * p.s;
    const at = (v: readonly number[][]) => v.flatMap(([x, y]) => { const c = polar(foot, a, x * h); return [c.x + Math.cos(a + 1.57) * y * p.s, c.y + Math.sin(a + 1.57) * y * p.s]; });
    g.poly([...at(L), ...at(R)], true).fill({ color: ROCKY[0], alpha: 0.97 });
    g.poly([...at(L), ...at([R[0]]), ...at([...mid].reverse())], true).fill({ color: ROCKY[1], alpha: 1 });
    band(g, at(L), 0.05 * p.s, ROCKY[2], 0.9, EVEN);
    band(g, at([...mid, R[0]]), 0.03 * p.s, GOLD[1], 0.8, BOTH);
  }, delay, true);
}
/** The rhino's horn: a long blue crystal driven up the board, dust to each side. */
function ram(p: Painter, a: Pt, b: Pt, delay: number, secs: number) {
  p.paint(secs, (g, u) => {
    const c = mix(a, b, easeIn(u)), k = Math.min(1, u * 5), tip = polar(c, p.ahead, 0.35 * p.s);
    ribbon(g, curve(polar(c, p.ahead + Math.PI, 0.35 * p.s), tip, 0.14, 0, 1, 10), 0.22 * p.s, CRYSTAL, k, TAIL);
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) ribbon(g, curve(tip, polar(c, p.ahead + s * (2.45 + 0.25 * i), (0.6 + 0.22 * i) * p.s), s * 0.16, 0, 1, 9), 0.08 * p.s, i ? DUST : CRYSTAL, 0.8 * k, TAIL);
  }, delay);
  p.dash(a, b, DUST, { n: 5, wide: 0.75, w: 0.07, delay, secs });
}
/** A column of grit turning, narrow at the foot, from `a` to `b`. */
function devil(p: Painter, a: Pt, b: Pt, delay: number, secs: number, z: number, i: number) {
  p.paint(secs, (g, u, time) => {
    const k = env(u, 0.15, 0.3), c = mix(a, b, smooth(u));
    for (let j = 0; j < 7; j++) { const f = j / 6, r = (0.1 + 0.36 * f * f + 0.08 * f) * z * p.s, x = c.x + Math.sin(time * 9 + f * 3 + i) * 0.08 * p.s, y = c.y + (0.42 - 1.05 * f) * z * p.s, t = time * (19 - 6 * f) + j * 1.3; ribbon(g, arc({ x, y }, r, r * 0.3, t, t + 3.6, 12), (0.05 + 0.03 * f) * p.s, SAND, 0.8 * k, HEAD); }
  }, delay);
}
/** A hood of gold opening on a card: a slim neck rising, and the flare of it
 *  below the head, drawn by its two edges. */
function hood(p: Painter, c: Pt, secs: number) {
  p.paint(secs, (g, u, time) => {
    const h = easeOut(clamp01(u * 1.7)), open = easeOut(span(u, 0.25, 0.6)), k = env(u, 0.15, 0.3);
    const wide = (v: number) => 0.05 * (1 - 0.6 * v) + 0.34 * open * Math.pow(Math.sin(Math.PI * Math.pow(span(v, 0.3, 1), 1.35)), 1.3), sway = (v: number) => Math.sin(v * 4 - time * 7) * 0.09 * v;
    for (const s of [-1, 0, 1]) {
      const pts: number[] = [];
      for (let i = 0; i <= 18; i++) { const v = (i / 18) * h; pts.push(c.x + (sway(v) + s * wide(v)) * p.s, c.y + (0.52 - 1.15 * v) * p.s); }
      ribbon(g, pts, (s ? 0.065 : 0.05) * p.s, GOLD, (s ? 0.95 : 0.4) * k, s ? EVEN : BOTH);
    }
  });
}
