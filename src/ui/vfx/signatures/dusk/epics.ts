/** DUSK's epics' Specials and rares' Talents (see ../kit.ts). Shade first: a
 *  soft real darkness goes down, and the light on it is what the dead have —
 *  violet, a pale mint, old blood, a pumpkin's orange. */
import type { Signature } from "../types";
import {
  angleTo, arc, ARROW, band, BOTH, CARD, clamp01, curve, dist, easeIn, easeOut, env, epic, EVEN, FEATHER, HEAD, HEXPLATE, jag, mix, ORB, Painter, PETAL,
  polar, put, rand, ribbon, SHARD, smooth, span, TAIL, talent, TAU, UP, type Glyph, type Spot, type Tone,
} from "../kit";
import type { Pt } from "../../looks/types";

const SHADE: Tone = [0xf6ecff, 0xc9a0ff, 0x7c38e0, 0x24094e];
const SILK: Tone = [0xffffff, 0xe6dcf6, 0xa88fd0, 0x4a3a70];
const MINT: Tone = [0xffffff, 0xcffbe8, 0x6cd8b4, 0x1d6a58];
const BLOOD: Tone = [0xffe2da, 0xff6656, 0xcc1024, 0x54040f];
const JACK: Tone = [0xfff4d4, 0xffb248, 0xf2640c, 0x7a2604];
const ACID: Tone = [0xfbffd8, 0xcdf25a, 0x74b81c, 0x2c5208];
const MAGENTA: Tone = [0xfff0fc, 0xff9ae8, 0xd62cae, 0x5c0a4c];
const BRIDE: Tone = [0xffffff, 0xeaf0ff, 0xaebbe0, 0x4c5880];

/** Darkness opened over a card, and really dark: under the light. */
function pall(p: Painter, c: Pt, r = 0.55, secs = 0.8, delay = 0, a = 0.17) {
  p.paint(secs, (g, u) => { const k = env(u, 0.2, 0.4) * a; for (const f of [1.15, 0.95, 0.75, 0.52]) g.circle(c.x, c.y, r * f * p.s).fill({ color: 0x07020f, alpha: k }); }, delay, true);
}
/** SEALed: a hoop shuts on the card and two bars go across it. */
function seal(p: Painter, c: Pt, tone: Tone, delay: number) {
  p.paint(0.5, (g, u) => {
    const q = easeOut(clamp01(u * 3)), k = env(u, 0.12, 0.4), R = (0.66 - 0.28 * q) * p.s;
    ribbon(g, arc(c, R, R, 0.4 + 2 * q, 0.4 + 2 * q + TAU * 0.94, 24), 0.05 * p.s, tone, k, EVEN);
    for (const o of [0.785, 2.356]) { const l = R * span(u, 0.25, 0.45), s = polar(c, o + Math.PI, l), e = polar(c, o, l); if (l > 1) ribbon(g, [s.x, s.y, c.x, c.y, e.x, e.y], 0.045 * p.s, tone, k, BOTH); }
  }, delay);
}
/** A wisp: a torn length of light, three threads of it, wavering as it goes. */
function wisp(p: Painter, a: Pt, b: Pt, tone: Tone, o: { secs?: number; delay?: number; bow?: number; w?: number } = {}) {
  const { secs = 0.45, delay = 0, bow = 0.2, w = 0.2 } = o, l = dist(a, b) || 1, nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l, ph = rand(0, TAU);
  p.paint(secs, (g, u) => {
    const f1 = smooth(u), f0 = Math.max(0, f1 - 0.5), pts = curve(a, b, bow, f0, f1, 14), k = env(u, 0.12, 0.18);
    for (let i = 0; i < pts.length; i += 2) { const f = i / (pts.length - 2), off = Math.sin(f * 8 + ph - u * 14) * 0.08 * p.s * (1 - f); pts[i] += nx * off; pts[i + 1] += ny * off; }
    for (const [o, f] of [[0, 0.5], [0.16, 0.22], [-0.16, 0.22]] as const) {
      const q = pts.map((v, i) => v + (i % 2 ? ny : nx) * o * p.s * (1 - i / pts.length));
      ribbon(g, q, w * f * p.s, tone, 0.75 * k, BOTH);
    }
  }, delay);
}
/** A bat or a crow: two bent strokes of light, beating as it goes. */
const BIRD: Glyph = (g, x, y, ang, r, tone, a) => {
  const c = { x, y }, up = 0.5 + 0.5 * Math.sin((x + y) * 0.16);
  for (const s of [-1, 1]) { // shoulder, up over the wrist, and down to the tip
    const w = polar(c, ang + s * (0.75 + 0.35 * up), r * 0.8), t = polar(c, ang + s * (1.75 + 0.35 * up), r), pts: number[] = [];
    for (let i = 0; i <= 8; i++) { const v = i / 8, q = mix(mix(c, w, v), mix(w, t, v), v); pts.push(q.x, q.y); }
    ribbon(g, pts, r * 0.5, tone, a, TAIL);
  }
};
/** A scythe, drawn as its edge and a thread of haft. */
const SCYTHE: Glyph = (g, x, y, ang, r, tone, a) => {
  const c = { x, y }, haft0 = polar(c, ang + Math.PI, r), haft1 = polar(c, ang, r * 0.8), tip = polar(polar(c, ang, r * 0.55), ang + Math.PI / 2, r * 1.35);
  band(g, [haft0.x, haft0.y, x, y, haft1.x, haft1.y], r * 0.08, tone[2], 0.9 * a, EVEN);
  ribbon(g, curve(haft1, tip, 0.2, 0, 1, 10), r * 0.32, tone, a, TAIL);
};
/** Something small and many-legged going over fast: only the light of it. */
function skitter(p: Painter, a: Pt, b: Pt, tone: Tone, delay: number, secs = 0.24) {
  const path = jag(a, b, 0.11, 7);
  p.paint(secs, (g, u) => {
    const n = path.length / 2 - 1, at = (f: number): Pt => { const x = clamp01(f) * n, i = Math.min(n - 1, Math.floor(x)); return mix({ x: path[i * 2], y: path[i * 2 + 1] }, { x: path[i * 2 + 2], y: path[i * 2 + 3] }, x - i); }, pts: number[] = [];
    for (let i = 0; i <= 8; i++) { const q = at(u - 0.4 * (1 - i / 8)); pts.push(q.x, q.y); }
    ribbon(g, pts, 0.05 * p.s, tone, 0.9, HEAD);
    const h = at(u), t = angleTo(at(u - 0.05), h);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const e = polar(h, t + s * (0.7 + i * 0.6 + 0.25 * Math.sin(u * 60 + i)), 0.12 * p.s); g.moveTo(h.x, h.y).lineTo(e.x, e.y); }
    g.stroke({ width: Math.max(1, 0.018 * p.s), color: tone[1], alpha: 0.9 });
  }, delay);
}

export const DUSK_EPICS: Record<string, Signature> = {
  // WEB SNARE: a long pull of silk across the board; two hooked cuts; and the
  // web shuts over the eyes and stays there.
  dusk_silkstalker: epic({
    deliver(p, T) { p.foes.forEach((f) => { for (const o of [-0.2, 0, 0.2]) p.lash(p.me, polar(f, angleTo(p.me, f) + Math.PI / 2, o * p.s), SILK, { w: 0.035, bow: o, secs: T + 0.15, out: 0.8, delay: 0, taper: EVEN }); }); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        pall(p, f, 0.55, 0.85, d);
        p.slash(f, SHADE, { ang: 0.85, len: 1, w: 0.13, bow: 0.3, delay: d });
        p.slash(f, SHADE, { ang: Math.PI - 0.85, len: 1, w: 0.13, bow: -0.3, delay: d + 0.06 });
        p.burst(f, SHADE, { k: f.k, n: 9, delay: d + 0.04 });
        p.web({ x: f.x, y: f.y - 0.12 * p.s }, SILK, { r: 0.52, spokes: 9, rings: 4, delay: d + 0.16, secs: 0.75 });
        p.paint(0.6, (g, u) => { const y = f.y - 0.14 * p.s, k = env(u, 0.15, 0.4); for (const o of [-0.07, 0, 0.07]) ribbon(g, curve({ x: f.x - 0.5 * p.s, y: y + o * p.s }, { x: f.x + 0.5 * p.s, y: y - o * p.s }, 0.03, 0, easeOut(clamp01(u * 4)), 8), 0.06 * p.s, SILK, k, EVEN); }, d + 0.22);
      });
    },
  }),
  // PHANTOM GOUGE: one endless pale stroke, level, through both of them; rose
  // petals turning in the air behind it.
  dusk_ghastly: epic({
    lunge: false,
    deliver(p, T) { p.paint(T, (g, u) => { for (let i = 0; i < 2; i++) ribbon(g, arc(p.me, (0.45 + 0.13 * i) * p.s, (0.4 + 0.1 * i) * p.s, p.ahead + 2.7 - 1.1 * u, p.ahead + 2.7 - 1.1 * u - 2.2 * u, 12), 0.08 * p.s, MINT, Math.min(1, u * 3), BOTH); }); },
    land(p) {
      if (!p.foes.length) return;
      const [a, b] = [p.foes[0], p.foes[1] ?? p.foes[0]], ang = b === a ? -0.35 : angleTo(a, b), s = polar(a, ang + Math.PI, 1.05 * p.s), e = polar(b, ang, 1.05 * p.s);
      for (const f of p.foes) pall(p, f);
      p.paint(0.6, (g, u) => { const h = easeOut(clamp01(u / 0.35)), k = 1 - span(u, 0.4, 1); for (const [bow, w] of [[0.1, 0.2], [0.17, 0.06], [0.03, 0.05]] as const) ribbon(g, curve(s, e, bow, 0.6 * span(u, 0.35, 1), h, 20), w * p.s, MINT, k, BOTH); });
      p.each(p.foes, 0.08, (f, d) => {
        p.burst(f, MINT, { k: f.k, dir: ang, fan: 0.6, n: 11, delay: d + 0.05 });
        p.scatter(f, BLOOD, { glyph: PETAL, n: 6, size: 0.085, r: 0.75, g: 0.45, delay: d + 0.08, secs: 0.7 });
        seal(p, f, MINT, d + 0.3);
      });
    },
  }),
  // JACKED: a hand closes on nothing in front of the target, and what it was
  // living on comes out through the front of it.
  dusk_haunt: epic({
    shake: 0.7,
    lunge: false,
    deliver(p, T) { p.foes.forEach((f) => { for (let i = 0; i < 4; i++) p.lash(p.me, polar(f, i * 1.57 + 0.4, 0.38 * p.s), SHADE, { w: 0.05, bow: (i - 1.5) * 0.16, wave: 0.08, secs: T + 0.15, out: 0.8, taper: EVEN }); }); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        pall(p, f, 0.6, 0.95, d, 0.24);
        p.ring(f, SHADE, { r0: 0.68, r1: 0.12, secs: 0.3, delay: d, w: 0.07 });
        wisp(p, f, p.end, SHADE, { delay: d + 0.12, secs: 0.55, bow: 0.22, w: 0.26 });
        wisp(p, f, p.end, SILK, { delay: d + 0.2, secs: 0.55, bow: -0.2, w: 0.2 });
        p.drain(f, p.end, SHADE, { n: 4, delay: d + 0.12, secs: 0.55 });
      });
      // The grin lights as it swallows.
      p.glow(p.end, 0.9, JACK[2], 0.7, 0.4, 0.55);
      p.plate(p.end, SHADE, { shape: HEXPLATE, r: 0.42, delay: 0.45, secs: 0.6 });
    },
  }),
  // DEATH'S APPROACH: the scythe itself, end over end across any distance;
  // through; and it comes back to his hand.
  dusk_reaper: epic({
    shake: 1.2,
    lunge: false,
    deliver(p, T) { p.foes.forEach((f) => { p.fly(p.me, f, BLOOD, { glyph: SCYTHE, size: 0.4, spin: 22, bow: 0.16, tail: 0.4, tailW: 0.16, secs: T, sparks: 14 }); }); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        pall(p, f, 0.6, 0.9, d, 0.24);
        p.slash(f, BLOOD, { ang: angleTo(p.me, f) + 1.2, len: 1.4, w: 0.19, bow: 0.3, delay: d, secs: 0.5 });
        p.burst(f, BLOOD, { k: 1.1 * f.k, n: 13, delay: d });
        p.fly(f, p.end, BLOOD, { glyph: SCYTHE, size: 0.4, spin: -22, bow: 0.18, tail: 0.35, tailW: 0.12, delay: d + 0.12, secs: 0.42, ease: smooth, sparks: 8 });
        seal(p, f, BLOOD, d + 0.35);
      });
    },
  }),
  // BAT SWARM (Talent): the cloak opens and it was never cloth. They go over
  // everything, and each comes home with a drop.
  dusk_scarlett: talent({
    lunge: false,
    deliver(p, T) { p.gather(p.me, BLOOD, { glyph: BIRD, n: 12, r: 0.8, size: 0.18, secs: T * 0.7, turn: 3, glow: 0.6 }); p.foes.forEach((f, i) => { for (let j = 0; j < 2; j++) p.fly(p.me, polar(f, j * 3, 0.15 * p.s), BLOOD, { glyph: BIRD, size: 0.24, bow: rand(0.1, 0.35) * ((i + j) % 2 ? 1 : -1), tail: 0.12, tailW: 0.04, delay: T * (0.45 + 0.1 * j), secs: T * (0.55 - 0.1 * j), ease: smooth, sparks: 0 }); }); },
    land(p) {
      p.each(p.foes, 0.03, (f, d) => {
        pall(p, f, 0.5, 0.7, d);
        p.orbit(f, BLOOD, { glyph: BIRD, n: 3, r: 0.25, r1: 0.6, size: 0.22, turns: 0.9, sq: 0.7, trail: 0, delay: d, secs: 0.5, face: Math.PI / 2 });
        p.claws(f, BLOOD, { n: 2, ang: 1.3, len: 0.55, w: 0.06, gap: 0.22, delay: d + 0.05 });
        p.drain(f, p.end, BLOOD, { n: 1, w: 0.05, delay: d + 0.2, secs: 0.5 });
      });
    },
  }),
  // SHADOW SUMMON: her veil lifts in three long folds, each settles on an empty
  // square, and is standing there.
  dusk_wedded_wraith: epic({
    shake: 0.3,
    land(p) {
      p.paint(0.7, (g, u, time) => { const k = env(u, 0.15, 0.4); for (let i = 0; i < 6; i++) { const x = p.me.x + (i - 2.5) * 0.17 * p.s, pts: number[] = []; for (let j = 0; j <= 8; j++) pts.push(x + Math.sin(j * 0.8 + time * 7 + i) * 0.05 * p.s + (i - 2.5) * 0.02 * j * p.s, p.me.y + (0.45 - j * 0.15 * easeOut(clamp01(u * 2))) * p.s); ribbon(g, pts, 0.07 * p.s, BRIDE, 0.6 * k, BOTH); } });
      p.each(p.spawned, 0.08, (f, d, i) => {
        pall(p, f, 0.5, 0.9, d + 0.1);
        wisp(p, p.me, f, BRIDE, { delay: d, secs: 0.42, bow: i % 2 ? 0.25 : -0.25, w: 0.28 });
        p.paint(0.6, (g, u, time) => { // it stands up out of the ground: a figure only by its drape
          const k = env(u, 0.18, 0.35), h = easeOut(clamp01(u * 2.4));
          for (let j = 0; j < 4; j++) {
            const o = (j - 1.5) * 0.17, top = (0.95 - 0.2 * ((j * 7 + i * 3) % 4)) * h, pts: number[] = [];
            for (let n = 0; n <= 9; n++) pts.push(f.x + (o + Math.sin(n * 0.75 + j * 2 + i - time * 7) * 0.055) * p.s, f.y + (0.46 - (top * n) / 9) * p.s);
            ribbon(g, pts, 0.09 * p.s, BRIDE, 0.5 * k, TAIL);
          }
        }, d + 0.32);
        p.puffs({ x: f.x, y: f.y + 0.38 * p.s }, BRIDE, { n: 5, size: 0.18, dy: -0.1, a: 0.16, delay: d + 0.32, secs: 0.55 });
      });
    },
  }),
  // HORDE: the hands go round to the hour. What it tears off itself goes into
  // the ground, and the ground gives two of them back.
  dusk_rip: epic({
    shake: 1,
    land(p) {
      pall(p, p.me, 0.6, 0.95, 0, 0.2);
      p.paint(0.85, (g, u) => {
        const k = env(u, 0.08, 0.3), R = 0.42 * p.s, c = { x: p.me.x, y: p.me.y - 0.06 * p.s };
        g.circle(c.x, c.y, R).fill({ color: ACID[2], alpha: 0.2 * k }).circle(c.x, c.y, R).stroke({ width: 0.1 * p.s, color: ACID[2], alpha: 0.25 * k }).circle(c.x, c.y, R).stroke({ width: Math.max(1.3, 0.03 * p.s), color: ACID[1], alpha: 0.95 * k });
        for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, s = polar(c, a, R * 0.82), e = polar(c, a, R * (i % 3 ? 0.92 : 0.7)); g.moveTo(s.x, s.y).lineTo(e.x, e.y); }
        g.stroke({ width: Math.max(1, 0.022 * p.s), color: ACID[0], alpha: 0.9 * k });
        const turn = easeOut(clamp01(u * 1.8)); // to midnight, both hands
        for (const [n, l, w] of [[3, 0.8, 0.05], [1, 0.52, 0.075]] as const) { const e = polar(c, UP - (1 - turn) * n * TAU * 0.9, R * l); ribbon(g, [c.x, c.y, (c.x + e.x) / 2, (c.y + e.y) / 2, e.x, e.y], w * p.s, ACID, k, TAIL); }
      });
      p.spray(p.me, BLOOD, { n: 8, v: 1.6, g: 5, delay: 0.05 });
      p.each(p.spawned, 0.1, (f, d) => {
        const foot = { x: f.x, y: f.y + 0.36 * p.s };
        p.dash(p.me, f, ACID, { n: 3, wide: 0.25, w: 0.05, delay: 0.12 + d, secs: 0.3 });
        p.cracks(foot, ACID, { n: 6, r: 0.6, delay: 0.28 + d, secs: 0.6 });
        p.paint(0.55, (g, u) => { const k = 1 - span(u, 0.6, 1); for (let i = -2; i <= 2; i++) { const h = easeOut(span(u, 0.05 * Math.abs(i), 0.3 + 0.05 * Math.abs(i))); if (h > 0.05) ribbon(g, curve({ x: foot.x + i * 0.09 * p.s, y: foot.y }, { x: foot.x + (i * 0.2 + 0.05) * p.s, y: foot.y - (0.7 - 0.13 * Math.abs(i - 0.4)) * p.s }, -0.14, 0, h, 8), 0.075 * p.s, ACID, 0.8 * k, TAIL); } }, 0.3 + d);
        p.puffs(foot, ACID, { n: 6, r: 0.45, size: 0.2, dy: -0.35, a: 0.17, delay: 0.3 + d, secs: 0.55 });
      });
    },
  }),
  // SILK CHASE: they come from everywhere she has them, over each other, and
  // whatever they reach is bitten; the nest behind her fills again.
  dusk_sarachnid: epic({
    shake: 1.1,
    lunge: false,
    deliver(p, T) { p.gather(p.me, MAGENTA, { n: 10, r: 0.8, secs: T * 0.6, size: 0.045 }); p.foes.forEach((f) => { for (let i = 0; i < 3; i++) skitter(p, polar(p.me, rand(0, TAU), 0.4 * p.s), polar(f, i * 2.1, 0.12 * p.s), MAGENTA, T * (0.3 + 0.1 * i), T * (0.7 - 0.1 * i)); }); },
    land(p) {
      p.each(p.foes, 0.05, (f, d) => {
        pall(p, f, 0.55, 0.8, d);
        for (let i = 0; i < 3; i++) { const q = polar(f, i * 2.1 + 0.4, 0.2 * p.s); for (const o of [-0.05, 0.05]) p.slash({ x: q.x + o * p.s, y: q.y }, MAGENTA, { ang: 1.5 + o * 6, len: 0.3, w: 0.06, bow: o * 3, delay: d + i * 0.08, secs: 0.3 }); }
        p.burst(f, MAGENTA, { k: f.k, n: 10, delay: d });
        p.ring(f, SHADE, { r0: 0.2, r1: 0.7, delay: d + 0.2, w: 0.04 });
        p.drain(f, p.end, MAGENTA, { n: 2, delay: d + 0.22, secs: 0.45 });
      });
      p.each(p.spawned, 0.06, (f, d) => { p.web(f, SILK, { r: 0.5, spokes: 8, delay: 0.3 + d, secs: 0.65 }); for (let i = 0; i < 3; i++) skitter(p, f, polar(f, i * 2.1, 0.5 * p.s), MAGENTA, 0.42 + d, 0.3); });
    },
  }),
  // OPAQUE REALM: a curtain of falling light is drawn in front of the two of
  // them, and what is behind it is only a shape.
  dusk_spectra: epic({
    shake: 0,
    land(p) {
      p.each(p.aided.length ? p.aided : [p.me], 0.07, (f, d) => {
        pall(p, f, 0.6, 1, d, 0.2);
        p.paint(0.95, (g, u, time) => {
          const k = env(u, 0.1, 0.3), n = 11, draw = easeOut(clamp01(u * 2.4)), top = f.y - 0.56 * p.s;
          ribbon(g, curve({ x: f.x - 0.58 * p.s, y: top }, { x: f.x + 0.58 * p.s, y: top }, -0.05, 0, draw, 12), 0.07 * p.s, SHADE, k, EVEN);
          for (let i = 0; i < n; i++) {
            const fx = i / (n - 1); if (fx > draw) break;
            const x = f.x + (fx * 2 - 1) * 0.55 * p.s, l = (0.85 + 0.22 * Math.sin(i * 2.3)) * p.s * easeOut(span(u, fx * 0.35, fx * 0.35 + 0.3)), pts: number[] = [];
            for (let j = 0; j <= 7; j++) pts.push(x + Math.sin(j * 0.7 + time * 6 + i * 0.8) * 0.03 * p.s, top + (l * j) / 7);
            ribbon(g, pts, 0.055 * p.s, SHADE, k * (0.45 + 0.4 * Math.sin(time * 9 - i * 1.3) ** 2), TAIL);
          }
        }, d);
      });
    },
  }),
  // SWEEP: the axe goes all the way round, once, at the height of a neck.
  dusk_brute: epic({
    shake: 1.6,
    deliver(p, T) { p.paint(T, (g, u) => ribbon(g, arc(p.me, 0.7 * p.s, 0.7 * p.s, p.ahead - 1.7 - 1.2 * easeOut(u), p.ahead - 1.4, 12), 0.12 * p.s, SHADE, 0.7 * Math.min(1, u * 3), TAIL)); },
    land(p) {
      const r = Math.max(1.05, ...p.foes.map((f) => dist(p.me, f) / p.s));
      p.paint(0.5, (g, u) => { const h = easeOut(clamp01(u / 0.55)), k = 1 - span(u, 0.5, 1), a0 = p.ahead - 1.7; for (const [f, w] of [[1, 0.26], [0.8, 0.09]] as const) ribbon(g, arc(p.me, r * f * p.s, r * f * p.s, a0 + 4 * span(u, 0.3, 1), a0 + 0.2 + 5.4 * h, 34), w * p.s, SHADE, k, (v) => Math.pow(v, 0.8) * Math.min(1, (1 - v) * 7)); });
      const row = [...p.foes].sort((a, b) => wrap(angleTo(p.me, a) - p.ahead + 1.7) - wrap(angleTo(p.me, b) - p.ahead + 1.7));
      p.each(row, 0.06, (f, d) => {
        pall(p, f, 0.5, 0.7, d);
        p.slash(f, SHADE, { ang: angleTo(p.me, f) + Math.PI / 2, len: 1.1, w: 0.15, bow: -0.1, delay: d + 0.03 });
        p.burst(f, SHADE, { k: f.k, n: 9, dir: angleTo(p.me, f) + 1, fan: 0.9, delay: d + 0.03 });
        p.scatter(f, SILK, { glyph: SHARD, n: 5, size: 0.09, r: 0.75, g: 0.7, spin: 10, delay: d + 0.05 });
      });
      if (p.foes.some((f) => f.dead)) p.plate(p.end, SHADE, { shape: HEXPLATE, delay: 0.32, secs: 0.55 });
    },
  }),
  // MIASMA BURST: the censer swings out and breaks; it is green where you
  // breathe it and violet where it burns.
  dusk_plaguecrow: epic({
    lunge: false,
    deliver(p, T) {
      p.paint(T * 0.55, (g, u) => { const a = p.ahead + 2.4 * Math.cos(u * 5), q = polar(p.me, a, 0.5 * p.s); band(g, [p.me.x, p.me.y, (p.me.x + q.x) / 2, (p.me.y + q.y) / 2, q.x, q.y], 0.025 * p.s, SHADE[1], 0.9, EVEN); ORB(g, q.x, q.y, 0, 0.1 * p.s, SHADE, 1, 0); });
      p.foes.forEach((f, i) => p.fly(p.me, f, SHADE, { glyph: ORB, size: 0.11, lob: 0.45, bow: i % 2 ? 0.08 : -0.08, delay: T * 0.45, secs: T * 0.55, ease: smooth, tail: 0.3, tailW: 0.08, sparks: 16 }));
    },
    land(p) {
      p.each(p.foes, 0.035, (f, d) => {
        pall(p, f, 0.55, 0.9, d, 0.2);
        p.burst(f, SHADE, { k: 1.05 * f.k, n: 10, spikes: 6, delay: d });
        p.puffs(f, ACID, { n: 9, r: 0.55, size: 0.27, dy: -0.25, a: 0.24, delay: d + 0.03, secs: 0.85 });
        p.puffs({ x: f.x, y: f.y - 0.15 * p.s }, SHADE, { n: 5, r: 0.4, size: 0.2, dy: -0.4, a: 0.24, delay: d + 0.12, secs: 0.75 });
        p.scatter(f, SHADE, { glyph: FEATHER, n: 4, size: 0.12, r: 0.7, g: 0.35, delay: d + 0.04, secs: 0.6 });
        p.glint(f, ACID, { r: 0.6, ang: 0.4, delay: d + 0.02, secs: 0.35 });
      });
    },
  }),
  // DARK WARP: two holes, one under each of them. They have changed places
  // before the arrow that was between them lands.
  dusk_ender: epic({
    shake: 1.1,
    lunge: false,
    deliver(p, T) { hole(p, p.me, T + 0.2, 0); p.foes.forEach((f) => hole(p, f, T + 0.2, 0.03)); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        // `f.to` is where it stands now: his old square.
        const a = angleTo(p.end, f.to), at = f.dead ? f : f.to;
        for (const o of [0.22, -0.22]) p.paint(0.4, (g, u) => ribbon(g, curve(f, p.me, o, Math.max(0, easeOut(u) - 0.5), easeOut(u), 14), 0.13 * p.s, SHADE, 1 - easeIn(u), BOTH), d);
        hole(p, at, 0.5, d);
        p.fly(p.end, at, SHADE, { glyph: ARROW, size: 0.34, tail: 0.5, tailW: 0.09, delay: d + 0.12, secs: 0.13 });
        p.burst(at, SHADE, { k: 1.2 * f.k, n: 14, dir: a, fan: 1.2, delay: d + 0.25 });
        p.glint(at, SHADE, { r: 0.8, ang: a, delay: d + 0.25, secs: 0.4 });
      });
      p.puffs(p.end, SHADE, { n: 6, r: 0.5, size: 0.22, a: 0.22, dy: -0.2, delay: 0.05 });
    },
  }),
  // BLOODY EXCHANGE: a thread out of every card on the board, friend and foe,
  // all winding on to her.
  dusk_violet: epic({
    shake: 0.6,
    lunge: false,
    deliver(p, T) { p.gather(p.me, BLOOD, { n: 10, r: 0.9, size: 0.045, secs: T, turn: 2 }); p.foes.forEach((f) => p.ring(f, BLOOD, { r0: 0.75, r1: 0.42, secs: T, w: 0.03 })); },
    land(p) {
      pall(p, p.me, 0.62, 1, 0, 0.18);
      const all: Spot[] = [...p.foes, ...p.allies];
      all.forEach((f, i) => {
        const d = (0.16 * i) / Math.max(1, all.length);
        p.ring(f, BLOOD, { r0: 0.42, r1: 0.12, secs: 0.26, delay: d, w: 0.04 });
        p.lash(f, p.me, BLOOD, { w: 0.045, bow: i % 2 ? 0.2 : -0.2, wave: 0.07, delay: d + 0.06, secs: 0.55, out: 0.6, taper: EVEN });
        p.fly(f, p.me, BLOOD, { glyph: ORB, size: 0.05, bow: i % 2 ? 0.1 : -0.1, delay: d + 0.12, secs: 0.35, tail: 0.25, tailW: 0.05, sparks: 4, ease: smooth });
      });
      p.paint(0.75, (g, u, time) => { const k = env(u, 0.15, 0.3), h = easeOut(clamp01(u * 1.8)), pts: number[] = []; for (let i = 0; i <= 34; i++) { const f = (i / 34) * h; pts.push(p.me.x + Math.cos(f * 13 - time * 5) * (0.5 - 0.16 * f) * p.s, p.me.y + (0.46 - 1.05 * f) * p.s + Math.sin(f * 13 - time * 5) * 0.1 * p.s); } ribbon(g, pts, 0.09 * p.s, BLOOD, k, BOTH); }, 0.18);
      p.glow(p.me, 1.2, BLOOD[2], 0.5, 0.4, 0.5);
    },
  }),
  // MURDER: his straw catches, and what flies off it has wings.
  dusk_skrow: epic({
    shake: 0.4,
    land(p) {
      pall(p, p.me, 0.55, 0.8);
      p.flames({ x: p.me.x, y: p.me.y }, JACK, { n: 5, h: 0.6, secs: 0.5 });
      for (let i = p.n(7); i > 0; i--) p.fly(p.me, polar(p.me, rand(0, TAU), rand(1, 1.7) * p.s), JACK, { glyph: BIRD, size: rand(0.15, 0.24), bow: rand(-0.3, 0.3), tail: 0.15, tailW: 0.04, secs: rand(0.45, 0.65), delay: rand(0, 0.12), ease: easeOut, sparks: 6 });
      p.each(p.spawned, 0.08, (f, d, i) => {
        p.fly(p.me, f, JACK, { glyph: BIRD, size: 0.3, bow: i % 2 ? 0.3 : -0.3, tail: 0.3, tailW: 0.08, delay: d + 0.05, secs: 0.38, ease: smooth, sparks: 20 });
        pall(p, f, 0.5, 0.6, d + 0.35);
        p.scatter(f, JACK, { glyph: FEATHER, n: 7, size: 0.13, r: 0.7, g: 0.4, delay: d + 0.42, secs: 0.5 });
        p.ring({ x: f.x, y: f.y + 0.36 * p.s }, JACK, { r0: 0.15, r1: 0.55, sq: 0.3, delay: d + 0.42, secs: 0.35 });
      });
    },
  }),
  // PARTNER DANCE: two ribbons, his and theirs, turning about each other as
  // they cross the floor; and where they stop, guard and blade.
  dusk_duet: epic({
    shake: 0.1,
    land(p) {
      const f = p.friends[0] ?? p.aided[0] ?? p.me;
      p.dim(f, { a: 0.34, r: 0.6, secs: 0.95 });
      p.paint(0.9, (g, u) => {
        const c = mix(p.me, f, smooth(clamp01(u * 1.9))), k = env(u, 0.1, 0.3);
        for (const [o, tone] of [[0, SHADE], [Math.PI, MAGENTA]] as const) { const pts: number[] = []; for (let i = 0; i <= 16; i++) { const v = i / 16, a = o + 11 * easeOut(u) - (1 - v) * 3.4, r = (0.6 - 0.12 * v) * p.s, q = mix(p.me, c, dist(p.me, f) < 2 ? 1 : 0.6 + 0.4 * v); pts.push(q.x + Math.cos(a) * r, q.y + Math.sin(a) * r * 0.55); } ribbon(g, pts, 0.1 * p.s, tone, k, HEAD); }
      });
      p.scatter(f, MAGENTA, { glyph: PETAL, n: 7, size: 0.075, r: 0.85, g: 0.3, delay: 0.3, secs: 0.6 });
      p.plate(f, SHADE, { r: 0.42, delay: 0.34, secs: 0.6 });
      p.chevrons(f, MAGENTA, { n: 2, delay: 0.42, secs: 0.5 });
    },
  }),
  // SLEIGHT OF HAND: pick a card. The card is over their mouth. He has gone.
  dusk_prestige: epic({
    shake: 0.5,
    lunge: false,
    deliver(p, T) { p.foes.forEach((f, i) => p.fly(p.me, f, BLOOD, { glyph: CARD, size: 0.2, spin: 14, bow: i % 2 ? 0.28 : -0.28, tail: 0.3, tailW: 0.05, delay: T * 0.25, secs: T * 0.75, ease: smooth, sparks: 6 })); p.gather(p.me, SHADE, { glyph: CARD, n: 6, size: 0.09, r: 0.6, secs: T * 0.5, turn: 3 }); },
    land(p) {
      p.each(p.foes, 0.06, (f, d) => {
        pall(p, f, 0.55, 0.85, d, 0.2);
        // Turns once over the card's middle, and is turned face down.
        p.paint(0.65, (g, u) => { const k = env(u, 0.08, 0.35), t = clamp01(u * 1.8), w = Math.cos(t * Math.PI * 3), q = put([-0.31, -0.45, 0.31, -0.45, 0.31, 0.45, -0.31, 0.45], f.x, f.y, 0, w * p.s, p.s); g.poly(q, true).fill({ color: BLOOD[3], alpha: 0.6 * k }).poly(q, true).stroke({ width: Math.max(1.3, 0.035 * p.s), color: BLOOD[1], alpha: k }); if (t >= 1) for (const o of [0.785, 2.356]) { const s = polar(f, o + Math.PI, 0.17 * p.s), e = polar(f, o, 0.17 * p.s); ribbon(g, [s.x, s.y, f.x, f.y, e.x, e.y], 0.045 * p.s, SHADE, k, BOTH); } }, d);
        p.crackle(f, SHADE, { n: 3, delay: d + 0.2, secs: 0.4 });
        p.rise(f, SHADE, { n: 4, size: 0.04, h: -0.6, delay: d + 0.3, secs: 0.45 });
      });
      p.puffs(p.end, SHADE, { n: 9, r: 0.5, size: 0.26, dy: -0.25, a: 0.36, delay: 0.1, secs: 0.8 });
      p.puffs(p.end, SHADE, { n: 6, r: 0.4, size: 0.26, dy: -0.2, a: 0.7, dark: true, delay: 0.1, secs: 0.8 });
      p.glint(p.end, BLOOD, { r: 0.55, delay: 0.1, secs: 0.3 });
    },
  }),
  // WRAPPING WEB (Talent): ropes of it, thick as a wrist, one to each; they
  // are wound where they stand.
  dusk_monstrous_spider_tok: talent({
    lunge: false,
    deliver(p, T) { p.foes.forEach((f, i) => p.lash(p.me, f, MAGENTA, { w: 0.13, bow: i % 2 ? 0.18 : -0.18, wave: 0.04, secs: T + 0.15, out: 0.8, taper: EVEN })); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        pall(p, f, 0.55, 0.75, d);
        p.beam(p.me, f, MAGENTA, { w: 0.1, secs: 0.3, draw: 0.02, delay: d });
        p.coils(f, MAGENTA, { n: 4, w: 0.09, r: 0.43, delay: d, secs: 0.75, tilt: 0.28 });
        p.web(f, SILK, { r: 0.56, spokes: 6, rings: 2, delay: d + 0.12, secs: 0.6 });
        p.burst(f, MAGENTA, { k: 0.6, n: 6, spikes: 0, delay: d });
      });
    },
  }),
};

/** An angle as a turn from 0, always positive. */
const wrap = (a: number) => ((a % TAU) + TAU) % TAU;
/** A hole in the board: black for real, a rim of violet fire turning. */
function hole(p: Painter, c: Pt, secs: number, delay: number) {
  p.paint(secs, (g, u) => { const r = 0.5 * p.s * easeOut(clamp01(u * 4)) * (1 - easeIn(span(u, 0.7, 1))); g.ellipse(c.x, c.y, r, r).fill({ color: 0x05010c, alpha: 0.7 }); }, delay, true);
  p.paint(secs, (g, u, time) => { const r = 0.5 * p.s * easeOut(clamp01(u * 4)) * (1 - easeIn(span(u, 0.7, 1))); if (r < 2) return; for (let i = 0; i < 5; i++) ribbon(g, arc(c, r * (1 + 0.07 * (i % 2)), r * (1 + 0.07 * (i % 2)), time * 9 + i * 1.26, time * 9 + i * 1.26 + 1.3, 9), 0.1 * p.s, SHADE, 0.85, HEAD); }, delay);
}
