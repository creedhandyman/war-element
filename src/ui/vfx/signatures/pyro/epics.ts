/** PYRO's epics' Specials and rares' Talents (see ../kit.ts). Fire is never one
 *  flat orange here: white where it is made, gold, red, and black smoke after;
 *  Sarra's alone is blue. */
import type { Signature } from "../types";
import {
  angleTo, arc, ARROW, band, BOTH, clamp01, curve, dist, easeIn, easeOut, env, epic, EVEN, FEATHER, HEAD, mix, ORB, Painter, polar, rand, ribbon, SHARD,
  smooth, span, TAIL, talent, TAU, UP, type Glyph, type Tone,
} from "../kit";
import type { Pt } from "../../looks/types";

const FIRE: Tone = [0xfff2c8, 0xffb03a, 0xf4500a, 0x6e1602];
const EMBER: Tone = [0xffd9a0, 0xff7a26, 0xc92c06, 0x4a0e02];
const BLUE: Tone = [0xe8f6ff, 0x62b4ff, 0x1652f0, 0x08185e];
const GOLD: Tone = [0xfffbe0, 0xffd860, 0xf09a10, 0x6a3602];
const BLOOD: Tone = [0xffd8cc, 0xff4a36, 0xbc0c12, 0x480408];
const WAX: Tone = [0xfffaea, 0xffe6b4, 0xdca860, 0x5e3c16];
const SMOKE: Tone = [0x6a5a50, 0x40342c, 0x241c18, 0x0c0908];

/** Smoke that really darkens what is behind it, going up. */
const smoke = (p: Painter, c: Pt, delay: number, o: { n?: number; size?: number; r?: number; a?: number; secs?: number } = {}) =>
  p.puffs(c, SMOKE, { n: o.n ?? 6, r: o.r ?? 0.35, size: o.size ?? 0.22, dy: -0.55, a: o.a ?? 0.42, dark: true, delay, secs: o.secs ?? 0.65 });
/** An explosion: a white heart, billows of fire rolling out of it and coming
 *  apart, splinters of light ahead of them, and the smoke. */
function boom(p: Painter, c: Pt, r: number, o: { delay?: number; secs?: number; tone?: Tone } = {}) {
  const { delay = 0, secs = 0.5, tone = FIRE } = o;
  const roll = Array.from({ length: p.n(13) }, (_, i) => ({ a: i * 2.4 + rand(-0.3, 0.3), d: rand(0.25, 0.85), z: rand(0.26, 0.5), at: rand(0, 0.18) }));
  const rays = Array.from({ length: p.n(15) }, () => ({ a: rand(0, TAU), l: rand(0.55, 1.35), w: rand(0.05, 0.13) }));
  p.glow(c, r * 2.6, tone[2], 0.75, 0.4, delay);
  p.glow(c, r * 1.1, tone[0], 0.8, 0.2, delay);
  p.paint(secs, (g, u) => {
    for (const w of rays) { const h = easeOut(clamp01(u * 2.2)), s = polar(c, w.a, r * w.l * (0.25 * h + 0.75 * span(u, 0.1, 0.6)) * p.s), e = polar(c, w.a, r * w.l * (0.4 + 0.75 * h) * p.s); ribbon(g, [s.x, s.y, (s.x + e.x) / 2, (s.y + e.y) / 2, e.x, e.y], w.w * r * p.s, tone, 1 - span(u, 0.25, 0.6), BOTH); }
    for (const b of roll) {
      const q = span(u, b.at, 1); if (q <= 0) continue;
      const x = c.x + Math.cos(b.a) * b.d * r * easeOut(q) * p.s, y = c.y + (Math.sin(b.a) * b.d * r * easeOut(q) - 0.18 * q) * p.s, z = b.z * r * (0.5 + 0.8 * easeOut(q)) * p.s, k = (1 - q) * (1 - q * 0.4);
      for (const [f, i, a] of [[1.25, 3, 0.2], [1, 2, 0.24], [0.74, 2, 0.24], [0.46, 1, 0.3], [0.24, 0, 0.34]] as const) g.circle(x, y, z * f).fill({ color: tone[i], alpha: a * k });
    }
  }, delay);
  p.spray(c, tone, { n: Math.round(16 * r), v: 3 * r + 1, g: 2.5, life: 0.5, delay });
  smoke(p, c, delay + 0.14, { r: r * 0.9, size: 0.26 * r + 0.08, a: 0.26 });
}
/** BURN takes: tongues of it standing on the card. */
const burn = (p: Painter, c: Pt, tone: Tone, delay: number, h = 0.6, n = 5) => p.flames(c, tone, { n, h, delay, secs: 0.6 });
/** A ribbon of fire along a run of points: torn along its edge, not smooth. */
function firecut(p: Painter, pts: number[], tone: Tone, w: number, secs: number, delay = 0) {
  const n = pts.length / 2, tongues = Array.from({ length: p.n(Math.round(n * 0.9)) }, () => ({ i: Math.floor(rand(1, n - 2)), l: rand(0.14, 0.34), s: Math.random() < 0.75 ? -1 : 1, ph: rand(0, TAU) }));
  p.paint(secs, (g, u, time) => {
    const h = easeOut(clamp01(u / 0.35)), k = 1 - span(u, 0.45, 1), m = Math.max(2, Math.ceil(n * h)), run = pts.slice(0, m * 2);
    ribbon(g, run, w * p.s, tone, k, (v) => Math.min(1, v * 3) * Math.min(1, (1 - v) * 5) * (0.55 + 0.45 * v));
    for (const t of tongues) {
      if (t.i >= m - 1) continue;
      const a = { x: pts[t.i * 2], y: pts[t.i * 2 + 1] }, along = angleTo(a, { x: pts[t.i * 2 + 2], y: pts[t.i * 2 + 3] }), b = polar(a, along + t.s * (2.72 + 0.16 * Math.sin(time * 20 + t.ph)), t.l * 1.25 * p.s * (0.7 + 0.5 * u));
      ribbon(g, curve(a, b, 0.1 * t.s, 0, 1, 5), w * 0.8 * p.s, tone, 0.5 * k, TAIL);
    }
  }, delay);
}
/** A thing alight, by its light: a white seed in a tongue of flame. */
const COMET: Glyph = (g, x, y, ang, r, tone, a, ph) => {
  const c = { x, y };
  for (const o of [-0.4, 0, 0.4]) ribbon(g, curve(polar(c, ang + o, r * 0.3), polar(c, ang + Math.PI + o * 0.8 + 0.2 * Math.sin(ph + o * 5), r * (o ? 1.6 : 2.3)), o * 0.3, 0, 1, 6), r * 0.75, tone, 0.8 * a, TAIL);
  ORB(g, x, y, ang, r * 0.55, tone, a, ph);
};
/** Two fire wings opening behind a card. */
function wings(p: Painter, c: Pt, tone: Tone, secs: number, o: { r?: number; delay?: number } = {}) {
  const { r = 0.95, delay = 0 } = o;
  p.paint(secs, (g, u, time) => {
    const h = easeOut(clamp01(u * 2)), k = env(u, 0.15, 0.4);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
      const a = UP + s * (0.35 + i * 0.27 + 0.05 * Math.sin(time * 14 + i)) * h, l = r * (1 - 0.1 * i) * h * p.s;
      ribbon(g, curve({ x: c.x + s * 0.08 * p.s, y: c.y }, polar(c, a, l), s * 0.16, 0, 1, 8), 0.085 * p.s, tone, 0.7 * k, BOTH);
    }
  }, delay);
}

export const PYRO_EPICS: Record<string, Signature> = {
  // FLAME CHARGE: two hooked sickles of fire, crossed; blood and flame out of
  // the same cut.
  pyro_firebird: epic({
    shake: 1.2,
    deliver(p, T) { p.foes.forEach((f) => { p.dash(p.me, f, FIRE, { n: 5, wide: 0.7, delay: T * 0.45, secs: T * 0.55 }); }); p.gather(p.me, FIRE, { glyph: FEATHER, n: 8, r: 0.8, size: 0.12, secs: T * 0.6 }); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.36, r: 0.6 });
        firecut(p, arc(polar(f, p.ahead + 2.4, 0.32 * p.s), 0.62 * p.s, 0.62 * p.s, p.ahead - 2.3, p.ahead + 0.7, 16), FIRE, 0.16, 0.5, d);
        firecut(p, arc(polar(f, p.ahead - 2.4, 0.32 * p.s), 0.62 * p.s, 0.62 * p.s, p.ahead + 2.3, p.ahead - 0.7, 16), FIRE, 0.16, 0.5, d + 0.1);
        p.burst(f, FIRE, { k: 1.1 * f.k, n: 13, delay: d + 0.1 });
        p.spray(f, BLOOD, { n: 9, v: 2, g: 5, dir: p.ahead, fan: 1.1, delay: d + 0.1, size: 6 });
        burn(p, f, EMBER, d + 0.24, 0.5, 4);
      });
    },
  }),
  // INFERNO POUNCE: the weight of it comes down on one, and the fire goes out
  // sideways over the ground to whoever stood next to that one.
  pyro_fenrir: epic({
    shake: 1.8,
    deliver(p, T) { p.foes.slice(0, 1).forEach((f) => p.fly(p.me, f, FIRE, { glyph: COMET, size: 0.2, lob: 0.8, tail: 0.4, tailW: 0.22, delay: T * 0.35, secs: T * 0.65, sparks: 26 })); p.flames(p.me, EMBER, { n: 4, h: 0.4, secs: T * 0.7 }); },
    land(p) {
      const hit = p.foes[0]; if (!hit) return;
      p.dim(hit, { a: 0.36, r: 0.6 });
      p.claws(hit, FIRE, { n: 4, ang: 1.45, len: 1.05, w: 0.1, gap: 0.19 });
      p.burst(hit, FIRE, { k: 1.25 * hit.k, n: 14 });
      p.cracks({ x: hit.x, y: hit.y + 0.25 * p.s }, FIRE, { n: 7, r: 0.75, secs: 0.75 });
      p.paint(0.5, (g, u, time) => { // a skirt of fire running outward along the ground
        const R = (0.25 + 1.15 * easeOut(u)) * p.s, k = 1 - easeIn(u);
        for (let i = 0; i < 26; i++) { const a = (i / 26) * TAU, b = { x: hit.x + Math.cos(a) * R, y: hit.y + 0.25 * p.s + Math.sin(a) * R * 0.5 }; ribbon(g, curve(b, { x: b.x + Math.cos(a) * 0.12 * p.s, y: b.y - (0.3 + 0.14 * Math.sin(time * 30 + i * 2)) * p.s }, 0.08, 0, 1, 5), 0.24 * p.s, FIRE, 0.6 * k, TAIL); }
      }, 0.05);
      p.each(p.foes, 0.05, (f, d, i) => { if (i) p.burst(f, EMBER, { k: 0.6, n: 7, delay: 0.16 + d }); burn(p, f, FIRE, i ? 0.18 + d : 0.2, i ? 0.55 : 0.75, 5); });
    },
  }),
  // AXE SPIN: round and round him, a wheel of fire that throws a piece of
  // itself at each of them.
  pyro_tiki: epic({
    shake: 1,
    lunge: false,
    deliver(p, T) { p.paint(T, (g, u, time) => { const k = Math.min(1, u * 3); for (let i = 0; i < 3; i++) ribbon(g, arc(p.me, (0.5 + 0.12 * i) * p.s, (0.5 + 0.12 * i) * p.s, time * (15 + 9 * u) + i * 2.1 - 1.9, time * (15 + 9 * u) + i * 2.1, 14), (0.14 - 0.02 * i) * p.s, i === 1 ? GOLD : FIRE, 0.9 * k, HEAD); }); },
    land(p) {
      p.swirl(p.me, FIRE, { arms: 5, turns: 0.6, r0: 0.55, r1: 1.35, w: 0.1, secs: 0.5 });
      p.each(p.foes, 0.045, (f, d) => {
        const a = angleTo(p.me, f);
        firecut(p, curve(polar(p.me, a - 0.9, 0.7 * p.s), f, -0.3, 0, 1, 12), FIRE, 0.12, 0.38, d);
        p.dim(f, { a: 0.34, delay: d + 0.06 });
        p.slash(f, GOLD, { ang: a + 1.3, len: 0.75, w: 0.1, bow: 0.28, delay: d + 0.08 });
        p.burst(f, FIRE, { k: 0.6, n: 7, spikes: 4, delay: d + 0.08 });
        burn(p, f, FIRE, d + 0.12, 0.65);
      });
    },
  }),
  // BLUFLAME SLASHING: one long level draw of blue fire across the row ahead;
  // it closes over each wound it leaves, so nothing will mend there.
  pyro_sarra: epic({
    shake: 1.1,
    lunge: false,
    deliver(p, T) { p.paint(T, (g, u) => { const a = p.ahead + 2.4 - 0.5 * easeOut(u); ribbon(g, arc(p.me, 0.62 * p.s, 0.62 * p.s, a, a + 1.1 * u, 10), 0.13 * p.s, BLUE, Math.min(1, u * 4), BOTH); }); p.gather(p.me, BLUE, { n: 8, r: 0.8, secs: T * 0.8, size: 0.05 }); },
    land(p) {
      const c = p.mid, side = p.ahead + Math.PI / 2, half = Math.max(0.9, ...p.foes.map((f) => dist(f, c) / p.s + 0.75)) * p.s;
      firecut(p, curve(polar(c, side + Math.PI, half), polar(c, side, half), 0.12, 0, 1, 22), BLUE, 0.24, 0.62);
      firecut(p, curve(polar(polar(c, p.ahead + Math.PI, 0.16 * p.s), side, half * 0.9), polar(polar(c, p.ahead + Math.PI, 0.16 * p.s), side + Math.PI, half * 0.9), 0.1, 0, 1, 20), BLUE, 0.13, 0.5, 0.12);
      p.each(p.foes, 0.06, (f, d) => {
        p.dim(f, { a: 0.38, r: 0.6 });
        p.burst(f, BLUE, { k: 0.75, n: 8, delay: d + 0.05 });
        burn(p, f, BLUE, d + 0.12, 0.72, 5);
        p.ring(f, BLUE, { r0: 0.72, r1: 0.38, secs: 0.45, delay: d + 0.3, w: 0.05 });
      });
    },
  }),
  // DOUBLE TROUBLE: a left, and then the other one's right. They grow on it.
  pyro_twins: epic({
    shake: 1.7,
    deliver(p, T) { for (const s of [-1, 1]) p.gather(polar(p.me, p.ahead + s * 1.3, 0.35 * p.s), FIRE, { n: 6, r: 0.45, secs: T * 0.55 }); p.foes.forEach((f) => p.fly(polar(p.me, p.ahead - 1.3, 0.4 * p.s), f, FIRE, { glyph: COMET, size: 0.2, bow: -0.18, tail: 0.3, tailW: 0.16, delay: T * 0.55, secs: T * 0.45 })); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.36, r: 0.6 });
        const side = p.ahead + Math.PI / 2;
        for (const [i, s] of [-1, 1].entries()) {
          const at = polar(f, side, s * 0.15 * p.s), t = d + i * 0.2;
          if (i) p.fly(polar(p.end, p.ahead + 1.3, 0.4 * p.s), at, FIRE, { glyph: COMET, size: 0.22, bow: 0.18, tail: 0.3, tailW: 0.16, delay: t - 0.12, secs: 0.12 });
          p.burst(at, FIRE, { k: (0.95 + 0.25 * i) * f.k, n: 11, dir: p.ahead - s * 0.5, fan: 1.1, delay: t });
          p.ring(at, GOLD, { r0: 0.12, r1: 0.6 + 0.15 * i, w: 0.075, secs: 0.32, delay: t });
          p.cracks(at, FIRE, { n: 5, r: 0.42, w: 0.04, delay: t, secs: 0.45 });
        }
      });
      p.ring(p.end, EMBER, { r0: 0.35, r1: 0.72, w: 0.05, delay: 0.38 });
      p.flames(p.end, FIRE, { n: 5, h: 0.75, delay: 0.34, secs: 0.55 });
    },
  }),
  // PHOENIX BLAST: the arrow has wings by the time it gets there, and they open
  // over everyone near.
  pyro_fenix: epic({
    shake: 1.2,
    lunge: false,
    deliver(p, T) {
      p.paint(T * 0.5, (g, u) => { const a = p.ahead, b = polar(p.me, a, 0.12 * p.s); ribbon(g, arc(b, 0.42 * p.s, 0.42 * p.s, a - 1.25, a + 1.25, 14), 0.06 * p.s, GOLD, Math.min(1, u * 4), BOTH); const pull = polar(b, a + Math.PI, 0.3 * easeOut(u) * p.s); for (const s of [-1, 1]) { const e = polar(b, a + s * 1.25, 0.42 * p.s); band(g, [e.x, e.y, (e.x + pull.x) / 2, (e.y + pull.y) / 2, pull.x, pull.y], 0.02 * p.s, GOLD[1], 0.9, EVEN); } });
      p.foes.slice(0, 1).forEach((f) => { p.fly(p.me, f, FIRE, { glyph: ARROW, size: 0.32, tail: 0.6, tailW: 0.16, delay: T * 0.5, secs: T * 0.5, sparks: 24 }); for (const s of [-1, 1]) p.fly(p.me, f, FIRE, { glyph: FEATHER, size: 0.2, bow: s * 0.14, tail: 0.55, tailW: 0.11, delay: T * 0.52, secs: T * 0.48, sparks: 8 }); });
    },
    land(p) {
      const hit = p.foes[0]; if (!hit) return;
      p.dim(hit, { a: 0.36, r: 0.6 });
      p.burst(hit, FIRE, { k: 1.2 * hit.k, n: 14 });
      wings(p, { x: hit.x, y: hit.y + 0.2 * p.s }, FIRE, 0.65, { r: 1.15, delay: 0.04 });
      p.scatter(hit, FIRE, { glyph: FEATHER, n: 8, size: 0.13, r: 1, g: 0.35, delay: 0.1, secs: 0.65 });
      p.each(p.foes, 0.05, (f, d, i) => burn(p, f, i ? EMBER : FIRE, 0.16 + d, i ? 0.5 : 0.65, 5));
    },
  }),
  // FLAMING SLASHER: four long blades of fire through all of them in one pass.
  pyro_sseerr: epic({
    shake: 1.4,
    deliver(p, T) { p.paint(T, (g, u) => { for (let i = 0; i < 4; i++) { const r = (0.42 + 0.1 * i) * p.s; ribbon(g, arc(p.me, r, r, p.ahead - 2.6, p.ahead - 2.6 + 1.3 * u, 9), 0.045 * p.s, FIRE, Math.min(1, u * 3), HEAD); } }); },
    land(p) {
      const r0 = Math.max(0.9, ...p.foes.map((f) => dist(p.me, f) / p.s)) * p.s;
      p.paint(0.42, (g, u) => { const h = easeOut(clamp01(u / 0.5)), k = 1 - span(u, 0.45, 1); for (let i = 0; i < 4; i++) { const r = r0 * (0.72 + 0.16 * i), a = p.ahead - 1.5; ribbon(g, arc(p.me, r, r, a + 1.6 * span(u, 0.3, 1), a + 0.15 + 3 * h, 20), 0.07 * p.s, i % 2 ? GOLD : FIRE, 0.9 * k, HEAD); } });
      p.each([...p.foes].sort((a, b) => turnTo(p, a) - turnTo(p, b)), 0.055, (f, d) => {
        p.dim(f, { a: 0.36, delay: d });
        p.claws(f, FIRE, { n: 4, ang: angleTo(p.me, f) + Math.PI / 2 + 0.25, len: 1, w: 0.075, gap: 0.16, bow: 0.16, delay: d + 0.03, secs: 0.45 });
        p.burst(f, FIRE, { k: 0.85 * f.k, n: 8, spikes: 5, delay: d + 0.04 });
        burn(p, f, FIRE, d + 0.2, 0.7, 5);
      });
    },
  }),
  // ACCELERATOR: two flames wind up him, faster; everyone of his fire is sped,
  // and every fire they have set flares.
  pyro_scorch: epic({
    shake: 0.3,
    land(p) {
      p.dim(p.me, { a: 0.34, r: 0.6, secs: 0.85 });
      p.paint(0.85, (g, u, time) => { const k = env(u, 0.12, 0.3), h = easeOut(clamp01(u * 1.7)); for (const o of [0, Math.PI]) { const pts: number[] = []; for (let i = 0; i <= 26; i++) { const f = (i / 26) * h, a = f * 11 + o - time * (6 + 16 * u); pts.push(p.me.x + Math.cos(a) * (0.44 - 0.2 * f) * p.s, p.me.y + (0.46 - 1.25 * f) * p.s + Math.sin(a) * 0.09 * p.s); } ribbon(g, pts, 0.11 * p.s, o ? GOLD : FIRE, k, BOTH); } });
      p.each(p.aided, 0.05, (f, d) => {
        if (dist(f, p.me) > 2) p.lash(p.me, f, FIRE, { w: 0.05, bow: 0.2, delay: 0.14 + d, secs: 0.4, taper: EVEN });
        p.chevrons(f, GOLD, { n: 3, ang: p.ahead, delay: 0.26 + d, secs: 0.6 });
        p.dash(polar(f, p.ahead + Math.PI, 0.6 * p.s), polar(f, p.ahead, 0.4 * p.s), FIRE, { n: 4, wide: 0.7, w: 0.05, delay: 0.26 + d, secs: 0.45 });
      });
    },
  }),
  // 5 WICKED FRAG (Talent): one ball of burning wax, lobbed; it bursts, and the
  // spatter reaches every one of them.
  pyro_wick: talent({
    shake: 1.2,
    lunge: false,
    deliver(p, T) { p.foes.slice(0, 1).forEach((f) => p.fly(p.me, f, WAX, { glyph: COMET, size: 0.18, lob: 0.7, tail: 0.35, tailW: 0.13, delay: T * 0.15, secs: T * 0.85, ease: smooth, sparks: 20 })); },
    land(p) {
      const hit = p.foes[0]; if (!hit) return;
      p.dim(hit, { a: 0.34, r: 0.6 });
      boom(p, hit, 0.6, { secs: 0.42 });
      p.scatter(hit, WAX, { glyph: ORB, n: 9, size: 0.055, r: 0.85, g: 0.7, delay: 0.02 });
      p.each(p.foes.slice(1), 0.03, (f, d) => {
        p.fly(hit, f, WAX, { glyph: COMET, size: 0.09, lob: 0.35, tail: 0.45, tailW: 0.06, delay: 0.06 + d, secs: 0.2, ease: smooth, sparks: 6 });
        p.burst(f, FIRE, { k: 0.55, n: 6, spikes: 4, delay: 0.26 + d });
        drips(p, f, WAX, 0.26 + d);
      });
      drips(p, hit, WAX, 0.12);
    },
  }),
  // FLYING FLAME STRIKE: nine shots, two guns, left right left; whoever they
  // find. She does it on the move.
  pyro_firefly: epic({
    shake: 1,
    lunge: false,
    deliver(p, T) { if (p.foes.length) for (let i = 0; i < 5; i++) tracer(p, polar(p.me, p.ahead + (i % 2 ? 1 : -1) * 1.1, 0.26 * p.s), p.foes[i % p.foes.length], T * (0.2 + 0.14 * i), T * 0.24); },
    land(p) {
      if (p.foes.length) for (let i = 0; i < 9; i++) {
        const f = p.foes[i % p.foes.length], q = { x: f.x + rand(-0.26, 0.26) * p.s, y: f.y + rand(-0.26, 0.26) * p.s }, d = i * 0.045;
        if (i > 3) tracer(p, polar(p.end, p.ahead + (i % 2 ? 1 : -1) * 1.1, 0.26 * p.s), q, d - 0.08, 0.08);
        p.burst(q, FIRE, { k: 0.5, n: 5, spikes: 5, delay: d });
      }
      p.each(p.foes, 0.05, (f, d) => { p.dim(f, { a: 0.3 }); smoke(p, f, d + 0.3, { n: 4, size: 0.16, a: 0.32, secs: 0.5 }); });
      if (dist(p.me, p.end) > 2) p.dash(p.me, p.end, GOLD, { n: 5, wide: 0.6, delay: 0.02, secs: 0.4 });
      p.glint(p.end, GOLD, { r: 0.45, delay: 0.46, secs: 0.35 });
    },
  }),
  // HEAT CRUNCH: a breath, and then the bite. The heat stays in the marks.
  pyro_woof: epic({
    shake: 1.4,
    deliver(p, T) { p.foes.forEach((f) => breath(p, p.me, f, FIRE, T * 0.35, T * 0.65 + 0.12)); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.4, r: 0.6 });
        fangs(p, f, FIRE, d, 0.5);
        p.burst(f, FIRE, { k: f.k, n: 11, delay: d + 0.08 });
        burn(p, f, FIRE, d + 0.18, 0.75, 6);
        smoke(p, { x: f.x, y: f.y - 0.2 * p.s }, d + 0.3, { a: 0.35 });
      });
    },
  }),
  // POWDER KEG. What he laid and where is his business: all anyone sees is a
  // fuse, lit, hissing round him, and pinched out of sight.
  pyro_scully: epic({
    shake: 0.2,
    land(p) {
      const c = p.me, fuse = Array.from({ length: 41 }, (_, i) => { const f = i / 40, a = -2.2 + f * 7.6, r = (0.5 - 0.26 * f) * p.s; return [c.x + Math.cos(a) * r, c.y + Math.sin(a) * r * 0.85 + 0.03 * Math.sin(f * 26) * p.s]; });
      p.dim(c, { a: 0.4, r: 0.62, secs: 0.95 });
      let acc = 0;
      p.paint(0.8, (g, u, _t, dt) => {
        const i = Math.min(39, Math.floor(u * 40)), rest = fuse.slice(i).flat(), at = { x: fuse[i][0], y: fuse[i][1] };
        band(g, rest, 0.045 * p.s, WAX[2], 0.8, EVEN);
        band(g, fuse.slice(Math.max(0, i - 9), i + 1).flat(), 0.05 * p.s, EMBER[1], 0.8, HEAD);
        ORB(g, at.x, at.y, 0, 0.07 * p.s * (0.8 + 0.4 * Math.random()), GOLD, 1, 0);
        for (let j = 0; j < 5; j++) { const e = polar(at, rand(0, TAU), rand(0.1, 0.24) * p.s); band(g, [at.x, at.y, (at.x + e.x) / 2, (at.y + e.y) / 2, e.x, e.y], 0.022 * p.s, GOLD[0], 0.9, TAIL); }
        for (acc += 50 * dt * p.q; acc >= 1; acc--) p.spray(at, GOLD, { n: 1, v: 1.3, g: 3, size: 4, life: 0.3 });
      });
      smoke(p, { x: c.x, y: c.y - 0.1 * p.s }, 0.15, { n: 7, r: 0.4, a: 0.4, secs: 0.75 });
    },
  }),
  // DEMOLITION CHARGE (Talent): it lands; it sits there a moment; and then the
  // size of the target decides the size of the hole.
  pyro_dyna: talent({
    shake: 2,
    lunge: false,
    deliver(p, T) { p.foes.forEach((f) => { p.fly(p.me, f, EMBER, { glyph: COMET, size: 0.13, lob: 0.75, tail: 0.3, tailW: 0.05, delay: 0, secs: T * 0.72, ease: smooth, sparks: 22 }); p.paint(T * 0.28, (g, u) => { const r = (0.32 - 0.24 * u) * p.s; g.circle(f.x, f.y, r).stroke({ width: Math.max(1.3, 0.035 * p.s), color: GOLD[0], alpha: 0.9 }); ORB(g, f.x, f.y, 0, (0.07 + 0.06 * u) * p.s, GOLD, 1, 0); }, T * 0.72); }); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.4, r: 0.8 });
        boom(p, f, 0.95 * Math.max(0.9, f.k), { delay: d, secs: 0.55 });
        p.ring(f, GOLD, { r0: 0.2, r1: 1.15, w: 0.07, secs: 0.35, delay: d });
        p.scatter(f, EMBER, { glyph: SHARD, n: 9, size: 0.12, r: 1.15, g: 0.9, spin: 12, delay: d + 0.02, secs: 0.6 });
        p.cracks(f, FIRE, { n: 7, r: 0.65, delay: d, secs: 0.65 });
      });
    },
  }),
  // IGNITER: a ribbon of fire off her fingers finds each thing already burning
  // there, and turns it up.
  pyro_liza: epic({
    shake: 0.9,
    lunge: false,
    deliver(p, T) { p.foes.forEach((f, i) => p.lash(p.me, f, FIRE, { w: 0.075, bow: i % 2 ? 0.4 : -0.4, wave: 0.12, delay: T * 0.15, secs: T * 0.85 + 0.2, out: 0.8, taper: EVEN })); p.swirl(p.me, FIRE, { arms: 2, turns: 1, r0: 0.7, r1: 0.4, w: 0.07, secs: T }); },
    land(p) {
      p.each(p.foes, 0.07, (f, d) => {
        p.dim(f, { a: 0.36, r: 0.6 });
        p.flames(f, EMBER, { n: 4, h: 0.35, delay: d, secs: 0.35 }); // as it was
        p.ring(f, GOLD, { r0: 0.5, r1: 0.1, secs: 0.2, delay: d + 0.04 });
        p.flames(f, FIRE, { n: 6, h: 1.15, wide: 0.95, delay: d + 0.2, secs: 0.62 }); // and twice that
        p.burst(f, FIRE, { k: 0.85, n: 9, dir: UP, fan: 1.1, delay: d + 0.2 });
        p.rise(f, GOLD, { n: 5, size: 0.035, h: 1.1, delay: d + 0.22, secs: 0.55 });
      });
    },
  }),
  // DETONATE (Talent): it is not there any more, and nor is anything beside it.
  pyro_canister: talent({
    shake: 2.4,
    lunge: false,
    deliver(p, T) { p.gather(p.me, FIRE, { n: 12, r: 0.9, secs: T, size: 0.05, glow: 1 }); p.paint(T, (g, u, time) => { const k = 0.4 + 0.6 * Math.abs(Math.sin(time * (14 + 22 * u))); g.circle(p.me.x, p.me.y, (0.3 + 0.12 * u) * p.s).fill({ color: FIRE[2], alpha: 0.4 * k }).circle(p.me.x, p.me.y, (0.14 + 0.1 * u) * p.s).fill({ color: GOLD[0], alpha: 0.5 * k * u }); }); },
    land(p) {
      p.dim(p.me, { a: 0.42, r: 1.2, secs: 0.75 });
      boom(p, p.me, 1.5, { secs: 0.6 });
      p.ring(p.me, GOLD, { r0: 0.3, r1: 2, w: 0.09, secs: 0.42 });
      p.scatter(p.me, EMBER, { glyph: SHARD, n: 12, size: 0.15, r: 1.7, g: 0.8, spin: 12, secs: 0.65 });
      p.each(p.foes, 0.02, (f, d) => { p.burst(f, FIRE, { k: 0.8 * f.k, n: 8, dir: angleTo(p.me, f), fan: 0.9, delay: 0.07 + d }); });
      smoke(p, p.me, 0.2, { n: 10, r: 0.8, size: 0.42, a: 0.5, secs: 0.6 });
    },
  }),
  // DEATH ROLL (Talent): it takes hold, and turns over.
  pyro_komodo: talent({
    shake: 1.6,
    deliver(p, T) { p.foes.forEach((f) => p.dash(p.me, f, EMBER, { n: 5, wide: 0.6, delay: T * 0.55, secs: T * 0.45 })); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.42, r: 0.65 });
        fangs(p, f, BLOOD, d, 0.32);
        p.paint(0.5, (g, u) => { const k = env(u, 0.1, 0.35), a = 9 * easeOut(u); for (let i = 0; i < 4; i++) { const r = (0.62 - 0.11 * i) * p.s; ribbon(g, arc(f, r, r * 0.86, a + i * 1.7, a + i * 1.7 + 2.1, 12), 0.1 * p.s, i % 2 ? EMBER : BLOOD, 0.85 * k, HEAD); } }, d + 0.12);
        for (let i = 0; i < 3; i++) p.spray(f, BLOOD, { n: 6, v: 2.3, g: 5, dir: i * 2.1, fan: 0.7, size: 6, delay: d + 0.12 + i * 0.11 });
        p.burst(f, BLOOD, { k: f.k, n: 7, delay: d + 0.02 });
        drips(p, f, BLOOD, d + 0.3);
      });
    },
  }),
  // PEEL OUT (Talent): the wheel spins where it stands; then a burning line two
  // squares long, and he is at the end of it.
  pyro_chopper: talent({
    shake: 1.5,
    lunge: false,
    deliver(p, T) { const b = polar(p.me, p.ahead + Math.PI, 0.3 * p.s); p.paint(T, (g, u, time) => { for (let i = 0; i < 4; i++) ribbon(g, arc(b, 0.3 * p.s, 0.3 * p.s, time * 26 + i * 1.57, time * 26 + i * 1.57 + 1, 7), 0.08 * p.s, FIRE, 0.8 * Math.min(1, u * 4), HEAD); }); p.puffs(b, SMOKE, { n: 8, r: 0.35, size: 0.26, dx: -0.7 * p.m.ahead.x, dy: -0.7 * p.m.ahead.y, a: 0.5, dark: true, secs: T + 0.2 }); p.spray(b, GOLD, { n: 16, v: 2.8, dir: p.ahead + Math.PI, fan: 0.5, life: 0.4, delay: T * 0.3 }); },
    land(p) {
      const far = polar(p.me, p.ahead, Math.max(dist(p.me, p.end), 2 * p.s) + 0.3 * p.s), side = p.ahead + Math.PI / 2;
      for (const o of [-0.13, 0.13]) firecut(p, curve(polar(p.me, side, o * p.s), polar(far, side, o * p.s), 0, 0, 1, 18), FIRE, 0.13, 0.65);
      p.paint(0.65, (g, u, time) => { // what the road does behind him
        const k = 1 - span(u, 0.5, 1);
        for (let i = 0; i < 9; i++) { const f = i / 8, q = span(u, f * 0.3, f * 0.3 + 0.2); if (!q) continue; const b = mix(p.me, far, f); ribbon(g, curve(b, { x: b.x + Math.sin(time * 17 + i) * 0.07 * p.s, y: b.y - (0.32 + 0.14 * Math.sin(time * 23 + i * 2)) * q * p.s }, 0.12, 0, 1, 6), 0.17 * p.s, i % 2 ? FIRE : EMBER, 0.7 * k, TAIL); }
      });
      p.each(p.foes, 0.07, (f, d) => { p.dim(f, { a: 0.36 }); p.burst(f, FIRE, { k: f.k, n: 11, dir: p.ahead, fan: 1, delay: d + 0.05 }); burn(p, f, FIRE, d + 0.14, 0.7, 5); });
      smoke(p, far, 0.25, { n: 5 });
    },
  }),
  // AIRBURST SHELL: up, out of sight; a whistle; and it goes off ABOVE them,
  // a flat white crack over the four squares and iron coming down out of it.
  pyro_mortar: epic({
    shake: 2,
    lunge: false,
    deliver(p, T) {
      const c = p.mid, over = { x: c.x, y: c.y - 0.55 * p.s };
      p.burst(p.me, FIRE, { k: 0.9, dir: UP, fan: 0.5, n: 9 });
      smoke(p, p.me, 0.05, { n: 5, a: 0.4 });
      p.fly(p.me, over, EMBER, { glyph: COMET, size: 0.16, lob: 1.5, tail: 0.3, tailW: 0.12, secs: T, ease: smooth, sparks: 26 });
      p.paint(T, (g, u) => { const r = (1.25 - 0.35 * u) * p.s; for (let i = 0; i < 4; i++) ribbon(g, arc(c, r, r, u * 1.2 + i * 1.57, u * 1.2 + i * 1.57 + 0.55, 6), 0.035 * p.s, EMBER, 0.75 * Math.min(1, u * 4), EVEN); });
    },
    land(p) {
      const c = p.mid, over = { x: c.x, y: c.y - 0.55 * p.s };
      boom(p, over, 0.85, { secs: 0.45 });
      p.ring(over, GOLD, { r0: 0.2, r1: 1.6, sq: 0.55, w: 0.09, secs: 0.4 });
      const iron = Array.from({ length: p.n(20) }, () => ({ x: rand(-0.95, 0.95), y: rand(0.35, 1.45), at: rand(0, 0.45) })); // iron, coming down out of it
      p.paint(0.4, (g, u) => { for (const i of iron) { const q = span(u, i.at, i.at + 0.4); if (q <= 0 || q >= 1) continue; const e = { x: over.x + i.x * p.s, y: over.y + i.y * p.s }, s = mix(over, e, Math.max(0, q - 0.35)), t = mix(over, e, q); ribbon(g, [s.x, s.y, (s.x + t.x) / 2, (s.y + t.y) / 2, t.x, t.y], 0.05 * p.s, GOLD, 0.95, HEAD); } }, 0.03);
      p.each(p.foes, 0.03, (f, d) => {
        p.dim(f, { a: 0.36 });
        for (let i = 0; i < 3; i++) p.burst({ x: f.x + rand(-0.25, 0.25) * p.s, y: f.y + rand(-0.2, 0.25) * p.s }, FIRE, { k: 0.5, n: 4, spikes: 5, delay: 0.13 + d + i * 0.05 });
        p.orbit({ x: f.x, y: f.y - 0.28 * p.s }, GOLD, { n: 3, r: 0.32, size: 0.05, sq: 0.35, turns: 1.1, delay: 0.32 + d, secs: 0.55 }); // STUNNED
      });
    },
  }),
  // FIRESTORM PASS: it comes over from behind him and is gone past them; the
  // line it flew falls out of the air alight.
  pyro_pyrodactyl: epic({
    shake: 1.4,
    lunge: false,
    deliver(p, T) { const run = path(p); p.paint(T * 0.7, (g, u) => { const c = p.me; for (const s of [-1, 1]) ribbon(g, curve(c, polar(c, p.ahead + Math.PI + s * (1.35 - 0.5 * Math.sin(u * 6)), 0.95 * p.s), s * 0.22, 0, Math.min(1, u * 3), 9), 0.13 * p.s, FIRE, 0.9 * env(u, 0.2, 0.3), TAIL); }); p.fly(p.me, run.a, FIRE, { glyph: COMET, size: 0.2, tail: 0.6, tailW: 0.24, delay: T * 0.5, secs: T * 0.5, sparks: 30 }); },
    land(p) {
      const { a, b } = path(p);
      firecut(p, curve(a, b, 0.06, 0, 1, 24), FIRE, 0.22, 0.6);
      for (const s of [-1, 1]) p.lash(polar(a, angleTo(a, b) + s * 1.57, 0.32 * p.s), polar(b, angleTo(a, b) + s * 1.57, 0.32 * p.s), FIRE, { w: 0.035, bow: 0.06, secs: 0.45, out: 0.4 });
      const l = dist(a, b) || 1;
      p.each(p.foes, 0, (f) => {
        const d = 0.03 + 0.16 * clamp01(dist(a, f) / l);
        p.dim(f, { a: 0.36, delay: d });
        p.fall(f, FIRE, { glyph: COMET, n: 3, size: 0.09, h: 0.9, slant: 0.2, every: 0.05, secs: 0.14, delay: d, tail: 0.5 });
        p.burst(f, FIRE, { k: 0.8 * f.k, n: 8, delay: d + 0.14 });
        burn(p, f, FIRE, d + 0.22, 0.65, 5);
      });
    },
  }),
};

/** How far round the sweep, from its start on the left, a foe stands. */
const turnTo = (p: Painter, f: Pt) => (((angleTo(p.me, f) - p.ahead + 1.5) % TAU) + TAU) % TAU;
/** The line of a pass: in over one end of them, out past the other. */
function path(p: Painter): { a: Pt; b: Pt } {
  let f: Pt = p.foes[0] ?? p.mid, l: Pt = f;
  for (const x of p.foes) for (const y of p.foes) if (dist(x, y) > dist(f, l) + 1) { f = x; l = y; } // the two furthest apart
  const ang = dist(f, l) < 2 ? p.ahead : angleTo(f, l);
  return { a: polar(f, ang + Math.PI, 0.75 * p.s), b: polar(l, ang, 0.85 * p.s) };
}
/** One round: a short bright streak and the flash of the gun. */
function tracer(p: Painter, a: Pt, b: Pt, delay: number, secs: number) {
  p.glow(a, 0.4, GOLD[1], 0.7, 0.09, Math.max(0, delay));
  p.paint(secs, (g, u) => { const f = Math.min(1, u * 1.1), s = mix(a, b, Math.max(0, f - 0.35)), e = mix(a, b, f); ribbon(g, [s.x, s.y, (s.x + e.x) / 2, (s.y + e.y) / 2, e.x, e.y], 0.06 * p.s, GOLD, 1, HEAD); }, Math.max(0, delay));
}
/** What is hot and thick running down a card. */
function drips(p: Painter, c: Pt, tone: Tone, delay: number) {
  const set = Array.from({ length: p.n(5) }, (_, i) => ({ x: (i - 2) * 0.17 + rand(-0.05, 0.05), y: rand(-0.3, 0), l: rand(0.3, 0.6) }));
  p.paint(0.5, (g, u) => { const k = env(u, 0.1, 0.4); for (const d of set) { const y1 = d.y + d.l * easeOut(u), x = c.x + d.x * p.s; ribbon(g, [x, c.y + d.y * p.s, x, c.y + ((d.y + y1) / 2) * p.s, x, c.y + y1 * p.s], 0.085 * p.s, tone, 0.8 * k, HEAD); } }, delay);
}
/** A breath of fire along a line: narrow at the mouth, broad and torn at the end. */
function breath(p: Painter, a: Pt, b: Pt, tone: Tone, delay: number, secs: number) {
  const ang = angleTo(a, b), l = dist(a, b), mouth = polar(a, ang, 0.25 * p.s);
  const jets = Array.from({ length: p.n(9) }, (_, i) => ({ o: (i / 8 - 0.5) * 0.75, at: rand(0, 0.3), b: rand(-0.12, 0.12), z: rand(0.8, 1.2) }));
  p.paint(secs, (g, u, time) => {
    const k = env(u, 0.15, 0.25);
    for (const j of jets) { const h = easeOut(span(u, j.at, j.at + 0.4)); if (h <= 0.05) continue; ribbon(g, curve(mouth, polar(mouth, ang + j.o + 0.05 * Math.sin(time * 25 + j.b * 40), l * h * j.z), j.b, 0.15 * u, 1, 9), 0.22 * p.s, tone, 0.45 * k, (v) => (0.25 + 0.75 * v) * Math.min(1, (1 - v) * 3)); }
  }, delay);
}
/** A bite: four long fangs and the small ones between, bent, meeting. */
function fangs(p: Painter, c: Pt, tone: Tone, delay: number, hold: number) {
  const set = [[-0.7, -1, 0.72], [-0.2, -1, 0.34], [0.25, -1, 0.3], [0.72, -1, 0.68], [-0.45, 1, 0.56], [0.05, 1, 0.28], [0.5, 1, 0.6]] as const;
  p.paint(hold, (g, u) => {
    const shut = easeIn(clamp01(u / (0.09 / hold))), k = 1 - span(u, 0.45, 1);
    for (const [f, up, l] of set) { const root = { x: c.x + f * 0.5 * p.s, y: c.y + up * (0.74 - 0.28 * shut - 0.12 * f * f) * p.s }, tip = { x: c.x + f * 0.24 * p.s, y: root.y - up * l * p.s }; ribbon(g, curve(root, tip, -0.16 * f * up, 0, 1, 7), 0.13 * p.s, tone, k, TAIL); }
  }, delay);
}
