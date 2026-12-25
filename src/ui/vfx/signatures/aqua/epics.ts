/** AQUA's epics' Specials and rares' Talents (see ../kit.ts). The element is
 *  three materials, and a card is told first by which of them it uses: ICE
 *  (facets that grow and stay), WATER (sheets, crests, falling drops), STEAM
 *  (soft and white, and it rises). */
import type { Signature } from "../types";
import {
  angleTo, arc, band, BOTH, BUBBLE, clamp01, curve, dist, DROP, easeIn, easeOut, env, epic, EVEN, FEATHER, FLAKE, HEAD, KITE, mix, ORB, Painter, PLUS,
  polar, put, rand, ribbon, ROCK, SHARD, smooth, span, SPEAR, TAIL, talent, TAU, UP, type Glyph, type Tone,
} from "../kit";
import type { Pt } from "../../looks/types";

const WATER: Tone = [0xeafcff, 0x86e0ff, 0x1f9ae6, 0x0a3f8c];
const DEEP: Tone = [0xbfeaff, 0x3fa4f0, 0x0f55c0, 0x062458];
const FOAM: Tone = [0xffffff, 0xe2f9ff, 0x8fd6f0, 0x3c86b4];
const ICE: Tone = [0xf2fcff, 0xa4e0ff, 0x3f9cf2, 0x173f9c];
const STEAM: Tone = [0xffffff, 0xeaf4f8, 0xa9c4d2, 0x5c7484];
const VIOLET: Tone = [0xf6e4ff, 0xc79af2, 0x7a3cc4, 0x34146c];
const BLOOD: Tone = [0xffdad2, 0xff5a52, 0xc80c24, 0x5a0412];
const SAND: Tone = [0xfffbe8, 0xffe2a0, 0xe0a85a, 0x8a5a24];
const PINK: Tone = [0xffffff, 0xffc8f4, 0xe070e0, 0x7a2c90];
const EMERALD: Tone = [0xffffff, 0xb4ffe4, 0x3cd8b0, 0x127a64];

/** Ice shutting over a card the way it takes a window: long ragged blades from
 *  each edge of the square, inward, and staying. */
function encase(p: Painter, c: Pt, delay = 0, secs = 0.7, n = 6) {
  const set: { at: number; a: Pt; b: Pt; tip: Pt }[] = [];
  for (let side = 0; side < 4; side++) for (let i = 0; i < n; i++) {
    const o = ((i + rand(0.2, 0.8)) / n) * 2 - 1, w = rand(0.05, 0.13), l = rand(0.1, 0.34) * (1.25 - 0.6 * Math.abs(o)), lean = rand(-0.16, 0.16);
    const on = (u: number, v: number): Pt => { const x = u * 0.5, y = v - 0.5, r = side * (Math.PI / 2); return { x: c.x + (x * Math.cos(r) - y * Math.sin(r)) * p.s, y: c.y + (x * Math.sin(r) + y * Math.cos(r)) * p.s }; };
    set.push({ at: rand(0, 0.12), a: on(o - w * 2, 0), b: on(o + w * 2, 0), tip: on(o + lean, l) });
  }
  p.paint(secs, (g, u) => {
    const k = 1 - span(u, 0.65, 1), h = 0.5 * p.s;
    g.rect(c.x - h, c.y - h, 2 * h, 2 * h).fill({ color: ICE[2], alpha: 0.2 * k * easeOut(clamp01(u * 4)) });
    for (const f of set) {
      const q = easeOut(span(u, f.at, f.at + 0.2));
      if (q <= 0.02) continue;
      const root = mix(f.a, f.b, 0.5), tip = mix(root, f.tip, q);
      g.poly([f.a.x, f.a.y, tip.x, tip.y, f.b.x, f.b.y], true).fill({ color: ICE[2], alpha: 0.45 * k });
      band(g, [f.a.x, f.a.y, (f.a.x + tip.x) / 2, (f.a.y + tip.y) / 2, tip.x, tip.y], 0.03 * p.s, ICE[1], 0.9 * k, EVEN);
    }
  }, delay);
}
/** Water thrown up where something came down: thin jets that arch and fall. */
function crown(p: Painter, c: Pt, tone: Tone, o: { n?: number; h?: number; wide?: number; delay?: number; secs?: number } = {}) {
  const { n = 7, h = 0.8, wide = 0.7, delay = 0, secs = 0.5 } = o, m = Math.max(3, p.n(n));
  const jets = Array.from({ length: m }, (_, i) => ({ x: ((i + 0.5) / m - 0.5) * 2, h: h * rand(0.6, 1.1) }));
  p.paint(secs, (g, u) => {
    for (const j of jets) {
      const at = (f: number): Pt => ({ x: c.x + j.x * wide * f * p.s, y: c.y + 0.25 * p.s - (4 * f * (1 - f)) * j.h * (1.1 - 0.4 * Math.abs(j.x)) * p.s });
      const f1 = easeOut(u), f0 = Math.max(0, f1 - 0.4), pts: number[] = [];
      for (let i = 0; i <= 8; i++) { const q = at(f0 + ((f1 - f0) * i) / 8); pts.push(q.x, q.y); }
      ribbon(g, pts, 0.07 * p.s, tone, 1 - easeIn(u), HEAD);
    }
  }, delay);
  p.spray({ x: c.x, y: c.y + 0.1 * p.s }, tone, { n: 8, dir: UP, fan: 1, v: 2.6, g: 8, delay, streak: false, life: 0.5 });
}
/** A breaker: a sheet of water behind a crest that curls over as it goes. */
function breaker(p: Painter, a: Pt, ang: number, o: { wide: number; reach: number; from?: number; tone?: Tone; thick?: number; secs?: number; delay?: number; curls?: number }) {
  const { wide, reach, from = 0, tone = WATER, thick = 0.7, secs = 0.7, delay = 0, curls = 6 } = o, ux = Math.cos(ang), uy = Math.sin(ang), ph = rand(0, TAU);
  let acc = 0;
  p.paint(secs, (g, u, time, dt) => {
    const k = env(u, 0.12, 0.35), d = (from + (reach - from) * smooth(u)) * p.s;
    const at = (f: number, back: number): Pt => { const sd = (f * wide * p.s) / 2, fw = d - back * p.s - f * f * 0.16 * p.s + Math.sin(f * 5 + time * 5 + ph) * 0.04 * p.s; return { x: a.x + ux * fw - uy * sd, y: a.y + uy * fw + ux * sd }; };
    const line = (back: number) => { const pts: number[] = []; for (let i = 0; i <= 16; i++) { const q = at((i / 16) * 2 - 1, back); pts.push(q.x, q.y); } return pts; };
    const crest = line(0), sheet = [...crest];
    for (let b = line(thick * (0.6 + 0.4 * u)), i = b.length - 2; i >= 0; i -= 2) sheet.push(b[i], b[i + 1]);
    g.poly(sheet, true).fill({ color: tone[2], alpha: 0.3 * k });
    for (const [b, w, al] of [[0.16, 0.12, 0.5], [0.33, 0.08, 0.36], [0.52, 0.05, 0.24]] as const) if (b < thick) band(g, line(b), w * p.s, tone[1], al * k, BOTH);
    ribbon(g, crest, 0.17 * p.s, FOAM, k, (v) => Math.pow(Math.sin(Math.PI * v), 0.4));
    for (let i = 0; i < curls; i++) { // the lip, hooking over
      const f = ((i + 0.5) / curls) * 1.8 - 0.9, q = at(f, -0.02), t = ang + (i % 2 ? 0.5 : -0.5) + 0.3 * Math.sin(time * 8 + i);
      ribbon(g, curve(q, polar(q, t, (0.13 + 0.06 * Math.sin(i * 2.4)) * p.s), 0.35, 0, 1, 7), 0.04 * p.s, FOAM, 0.6 * k, TAIL);
    }
    for (acc += 34 * dt * p.q; acc >= 1; acc--) p.spray(at(rand(-0.95, 0.95), 0), FOAM, { n: 1, v: 1.7, dir: ang, fan: 0.9, g: 4, size: 5, streak: false, life: 0.4 });
  }, delay);
}
/** A bite: long thin fangs of light meeting from above and below, `shut` 0
 *  (wide) to 1 (closed). No mouth: only where the teeth are. */
function bite(g: Parameters<Glyph>[0], c: Pt, r: number, shut: number, tone: Tone, a: number) {
  for (const side of [-1, 1]) for (let i = 0; i < 5; i++) {
    const f = ((i + (side > 0 ? 0.3 : 0)) / 4.3) * 2 - 1, l = r * (i % 2 ? 1.15 : 0.62) * (1.1 - 0.4 * Math.abs(f)), root = { x: c.x + f * r * 1.02, y: c.y + side * r * (1.5 - 0.62 * shut - 0.28 * f * f) }, tip = { x: c.x + f * r * 0.8 + (side > 0 ? r * 0.12 : 0), y: root.y - side * l };
    ribbon(g, curve(root, tip, 0.1 * f * side, 0, 1, 6), r * 0.15, tone, a, TAIL);
  }
}

export const AQUA_EPICS: Record<string, Signature> = {
  // ICE CRASH CLAW: one paw, then the other. Four furrows each, and the
  // furrows are ice.
  aqua_polarbear: epic({
    shake: 1.5,
    deliver(p, T) {
      p.gather(p.me, ICE, { glyph: SHARD, n: 9, r: 0.85, size: 0.1, secs: T * 0.8 });
      p.foes.forEach((f) => p.dash(p.me, f, ICE, { n: 3, wide: 0.45, delay: T * 0.55, secs: T * 0.45 }));
    },
    land(p) {
      if (!p.foes.length) return;
      for (let i = 0; i < 2; i++) {
        const f = p.foes[i % p.foes.length], at = i * 0.2, a = i ? 2.15 : 1;
        p.dim(f, { a: 0.34, delay: at });
        p.claws(f, ICE, { n: 4, ang: a, len: 1.15, w: 0.12, gap: 0.2, delay: at, secs: 0.5 });
        p.burst(f, ICE, { k: 1.1 * f.k, dir: a, fan: 0.9, n: 9, delay: at });
        p.scatter(f, ICE, { glyph: SHARD, n: 7, size: 0.13, r: 0.85, g: 0.5, delay: at + 0.03 });
        encase(p, f, at + 0.16, 0.65);
      }
    },
  }),
  // OWL HAIL: one downbeat of white wings, and the cold it moves arrives as a
  // slant of ice.
  aqua_owlette: epic({
    deliver(p, T) {
      p.paint(T, (g, u) => { const beat = Math.cos(u * 5.2), out = p.ahead + Math.PI / 2; for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { const tip = polar(polar(p.me, out, s * (0.85 - i * 0.1) * p.s), p.ahead + Math.PI, (0.1 + 0.13 * i - 0.32 * beat) * p.s); ribbon(g, curve(p.me, tip, s * 0.16 * beat, 0, 1, 8), 0.075 * p.s, ICE, 0.8 * env(u, 0.15, 0.2), BOTH); } });
      p.gather(p.me, FOAM, { glyph: FLAKE, n: 7, size: 0.08, secs: T });
    },
    land(p) {
      p.each(p.foes, 0.05, (f, d) => {
        p.dim(f, { a: 0.3 });
        p.fall(f, ICE, { glyph: SHARD, n: 6, size: 0.17, h: 1.25, slant: 0.6, wide: 0.7, every: 0.04, delay: d, secs: 0.15 });
        p.scatter(f, FOAM, { glyph: FEATHER, n: 3, size: 0.1, r: 0.6, g: 0.3, delay: d + 0.1 });
        encase(p, f, d + 0.26, 0.58, 7);
      });
    },
  }),
  // VAPOR SHARK CANNON: a broadside: three heavy jets that swim wide before
  // they turn in, and burst scalding where they hit.
  aqua_blackbeard: epic({
    shake: 1.5,
    lunge: false,
    deliver(p, T) {
      const muzzle = polar(p.me, p.ahead, 0.4 * p.s);
      p.puffs(muzzle, STEAM, { n: 7, r: 0.45, size: 0.2, dx: 0.5 * Math.cos(p.ahead), dy: 0.5 * Math.sin(p.ahead), a: 0.2, delay: T * 0.4, secs: 0.6 });
      p.burst(muzzle, SAND, { k: 1, dir: p.ahead, fan: 0.7, n: 12, delay: T * 0.4 });
      p.foes.forEach((f, i) => p.fly(muzzle, f, WATER, { glyph: DROP, size: 0.17, bow: (i - 1) * 0.16, tail: 0.75, tailW: 0.24, delay: T * 0.4, secs: T * 0.6, sparks: 30 }));
    },
    land(p) {
      p.each(p.foes, 0.05, (f, d) => {
        p.dim(f, { a: 0.32 });
        p.burst(f, WATER, { k: 1.1 * f.k, n: 11, spikes: 8, delay: d });
        crown(p, f, WATER, { n: 6, h: 0.65, delay: d });
        p.puffs(f, STEAM, { n: 6, r: 0.4, size: 0.24, dy: -0.6, a: 0.36, delay: d + 0.12, secs: 0.75 });
      });
    },
  }),
  // GEYSER GASH: two cuts low down, and the ground opens along each: a column
  // of boiling water straight up through it.
  aqua_sapphire: epic({
    shake: 1.2,
    deliver(p, T) { p.each(p.foes, 0, (f) => p.dash(p.me, f, DEEP, { n: 3, wide: 0.3, delay: T * 0.5, secs: T * 0.5 })); },
    land(p) {
      p.each(p.foes, 0.08, (f, d) => {
        const foot = { x: f.x, y: f.y + 0.34 * p.s };
        p.dim(f, { a: 0.34 });
        p.claws(f, DEEP, { n: 3, ang: 0.4, len: 1, w: 0.09, delay: d });
        p.paint(0.6, (g, u, time) => {
          const h = easeOut(clamp01(u / 0.3)) * (1 - 0.35 * span(u, 0.6, 1)), k = env(u, 0.06, 0.45);
          // A sheaf of jets, no two the same height, opening as they go up.
          for (let j = 0; j < 7; j++) {
            const o = (j - 3) / 3, tall = (1.4 - 0.5 * o * o - 0.16 * (j % 3)) * h, pts: number[] = [];
            for (let i = 0; i <= 9; i++) { const v = i / 9; pts.push(foot.x + (o * (0.1 + 0.2 * v * v) + Math.sin(v * 9 - time * 30 + j) * 0.025) * p.s, foot.y - tall * v * p.s); }
            ribbon(g, pts, 0.13 * p.s, j % 2 ? WATER : DEEP, 0.8 * k, (v) => (0.6 + 0.4 * v) * Math.min(1, (1 - v) * 2.2));
          }
        }, d + 0.12);
        crown(p, { x: f.x, y: f.y - 0.7 * p.s }, FOAM, { n: 6, h: 0.3, wide: 0.6, delay: d + 0.24, secs: 0.5 });
        p.puffs({ x: f.x, y: f.y - 0.3 * p.s }, STEAM, { n: 6, r: 0.35, size: 0.22, dy: -0.5, a: 0.3, delay: d + 0.25, secs: 0.65 });
      });
    },
  }),
  // DROWNING MIST: five thin jets of vapour out of it, five pulses down each,
  // and the mist they leave does not lift.
  aqua_vaporem: epic({
    shake: 0.5,
    lunge: false,
    deliver(p, T) { p.puffs(p.me, STEAM, { n: 8, r: 0.5, size: 0.24, a: 0.34, dy: -0.1, secs: T + 0.2 }); p.gather(p.me, WATER, { secs: T, n: 6 }); },
    land(p) {
      p.each(p.foes, 0.03, (f, d) => {
        const a = angleTo(p.me, f), l = dist(p.me, f);
        p.paint(0.72, (g, u) => {
          const k = env(u, 0.08, 0.3), h = easeOut(clamp01(u * 6));
          const end = polar(p.me, a, l * h);
          for (const [w, al, i] of [[0.5, 0.1, 2], [0.32, 0.14, 1], [0.12, 0.3, 0]] as const) band(g, [p.me.x, p.me.y, (p.me.x + end.x) / 2, (p.me.y + end.y) / 2, end.x, end.y], w * p.s, STEAM[i], al * k, HEAD);
        }, d);
        for (let i = 0; i < 5; i++) {
          p.fly(p.me, f, STEAM, { glyph: ORB, size: 0.07, tail: 0.2, tailW: 0.14, secs: 0.13, delay: d + i * 0.11, sparks: 0 });
          p.ring({ x: f.x + rand(-0.15, 0.15) * p.s, y: f.y + rand(-0.15, 0.15) * p.s }, FOAM, { r0: 0.08, r1: 0.4, secs: 0.24, delay: d + 0.12 + i * 0.11, w: 0.035 });
        }
        p.puffs(f, STEAM, { n: 8, r: 0.5, size: 0.28, dy: -0.05, a: 0.4, delay: d + 0.12, secs: 0.85 });
      });
    },
  }),
  // WAVE CRASH: the sea comes over the rail, and there are arms in it: one for
  // each of the three in front.
  aqua_octoirate: epic({
    shake: 1.4,
    lunge: false,
    deliver(p, T) { breaker(p, p.me, p.ahead, { wide: 2.2, from: -0.2, reach: 0.75, thick: 0.6, secs: T + 0.12, curls: 4 }); },
    land(p) {
      const back = polar(p.me, p.ahead, 0.35 * p.s), side = p.ahead + Math.PI / 2;
      breaker(p, p.me, p.ahead, { wide: 3.2, from: 0.7, reach: 1.45, thick: 0.75, secs: 0.6 });
      p.each(p.foes, 0.05, (f, d, i) => {
        p.dim(f, { a: 0.34 });
        const o = i % 2 ? -1 : 1, root = polar(back, side, (f.x - p.me.x) * 0.25 * Math.sign(Math.cos(side) || 1));
        p.paint(0.62, (g, u) => { // up out of it, over, and down
          const h = easeOut(clamp01(u / 0.35)), k = 1 - span(u, 0.6, 1), tip = mix(root, f, h), top = polar(mix(root, tip, 0.55), side, o * 0.55 * (1 - 0.7 * span(u, 0.2, 0.5)) * p.s), pts: number[] = [];
          for (let j = 0; j <= 14; j++) { const v = j / 14, q = mix(mix(root, top, v), mix(top, tip, v), v); pts.push(q.x, q.y); }
          const eye = polar(tip, angleTo(root, f) + o * 1.57, 0.13 * p.s * h); for (let j = 1; j <= 9; j++) { const q = polar(eye, angleTo(root, f) - o * (1.57 - j * 0.5), 0.13 * p.s * h * (1 - j * 0.07)); pts.push(q.x, q.y); } // the curl
          ribbon(g, pts, 0.2 * p.s, VIOLET, k, (v) => 1 - 0.8 * v);
        }, d);
        p.burst(f, VIOLET, { k: 0.8 * f.k, n: 7, delay: d + 0.16 });
        crown(p, f, WATER, { n: 6, h: 0.6, delay: d + 0.16 });
      });
    },
  }),
  // TSUNAMI: from one side of the board to the other, her back row to theirs.
  aqua_bahari: epic({
    shake: 1.9,
    lunge: false,
    deliver(p, T) { p.swirl(p.me, WATER, { arms: 3, turns: 0.9, r0: 0.95, r1: 0.35, w: 0.09, secs: T }); p.gather(p.me, FOAM, { glyph: DROP, n: 9, r: 0.9, secs: T, size: 0.07 }); },
    land(p) {
      const b = p.m.board, across = Math.abs(p.m.ahead.y) > 0.5 ? b.w : b.h, along = Math.abs(p.m.ahead.y) > 0.5 ? b.h : b.w, mid = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
      const from = polar(mid, p.ahead + Math.PI, along * 0.36), wide = (across * 1.02) / p.s, reach = (along * 0.8) / p.s;
      breaker(p, from, p.ahead, { wide, reach, thick: 1.5, secs: 0.85, curls: 11 });
      breaker(p, polar(from, p.ahead + Math.PI, 0.7 * p.s), p.ahead, { wide: wide * 0.94, reach: reach * 0.92, thick: 0.9, secs: 0.85, curls: 8, tone: DEEP, delay: 0.04 });
      p.foes.forEach((f) => { // as the crest reaches it
        const d = 0.08 + 0.5 * clamp01(((f.x - from.x) * p.m.ahead.x + (f.y - from.y) * p.m.ahead.y) / (reach * p.s));
        p.dim(f, { a: 0.28, delay: d - 0.05 });
        p.burst(f, FOAM, { k: 0.85 * f.k, n: 7, spikes: 5, dir: p.ahead, fan: 1.1, delay: d });
        crown(p, f, WATER, { n: 5, h: 0.5, delay: d, secs: 0.42 });
      });
    },
  }),
  // SHELL TUCK (Talent): the spiral on its shell lights from the rim to the
  // middle, and it is in there.
  aqua_tide: talent({
    shake: 0.3,
    land(p) {
      p.dim(p.me, { a: 0.4, r: 0.6, secs: 0.85 });
      p.paint(0.85, (g, u) => {
        const h = easeOut(clamp01(u * 2.2)), k = env(u, 0.06, 0.3), pts: number[] = [];
        for (let i = 0; i <= 44 * h; i++) { const f = i / 44, q = polar(p.me, UP + f * TAU * 2.4, 0.5 * p.s * Math.pow(1 - f, 0.8)); pts.push(q.x, q.y); }
        if (pts.length > 4) ribbon(g, pts, 0.1 * p.s, SAND, k, (v) => 1 - 0.6 * v);
        for (let i = 0; i < 10; i++) { const a = UP + (i / 10) * TAU * 0.98, q = span(h, i / 12, i / 12 + 0.3); if (q > 0) { const s = polar(p.me, a, 0.5 * p.s), e = polar(p.me, a, (0.5 + 0.13 * q) * p.s); ribbon(g, [s.x, s.y, (s.x + e.x) / 2, (s.y + e.y) / 2, e.x, e.y], 0.06 * p.s, SAND, 0.8 * k, TAIL); } }
      });
      p.ring({ x: p.me.x, y: p.me.y + 0.36 * p.s }, EMERALD, { r0: 0.3, r1: 0.85, sq: 0.3, delay: 0.3, w: 0.06 });
      p.rise(p.me, EMERALD, { glyph: BUBBLE, n: 5, size: 0.055, delay: 0.2, secs: 0.6 });
    },
  }),
  // MIND BUBBLE CHANNELING: a sphere closes, still; three ripples; and small
  // ones go up inside it.
  aqua_anos: epic({
    shake: 0,
    land(p) {
      p.dim(p.me, { a: 0.3, r: 0.6, secs: 0.95 });
      p.dome(p.me, WATER, { r: 0.62, bands: 2, secs: 0.95 });
      for (let i = 0; i < 3; i++) p.ring({ x: p.me.x, y: p.me.y + 0.42 * p.s }, FOAM, { r0: 0.15, r1: 0.95, sq: 0.28, secs: 0.6, delay: i * 0.15, w: 0.035 });
      p.rise(p.me, FOAM, { glyph: BUBBLE, n: 8, h: 1.1, size: 0.085, wide: 0.85, secs: 0.95 });
      p.glint({ x: p.me.x, y: p.me.y - 0.26 * p.s }, FOAM, { r: 0.4, delay: 0.3, secs: 0.55 });
    },
  }),
  // MEGA ICICLE: thrown like a javelin and as long as a square and a half; it
  // breaks over four of them.
  aqua_cryo: epic({
    shake: 1.7,
    lunge: false,
    deliver(p, T) {
      const to = p.mid, a = angleTo(p.me, to);
      p.gather(p.me, ICE, { glyph: FLAKE, n: 8, size: 0.09, secs: T * 0.45 });
      p.paint(T * 0.45, (g, u) => icicle(g, polar(p.me, a, 0.1 * p.s), a, 0.75 * p.s * easeOut(u), Math.min(1, u * 3)));
      p.paint(T * 0.55, (g, u) => { const q = mix(p.me, polar(to, a + Math.PI, 0.4 * p.s), easeIn(u)); icicle(g, q, a, 0.78 * p.s, 1); }, T * 0.45);
      p.dash(p.me, to, ICE, { n: 4, wide: 0.4, delay: T * 0.5, secs: T * 0.5 });
    },
    land(p) {
      const c = p.mid;
      p.burst(c, ICE, { k: 1.5, n: 18, spikes: 10 });
      p.cracks(c, ICE, { n: 8, r: 1.05, w: 0.06 });
      p.scatter(c, ICE, { glyph: SHARD, n: 13, size: 0.2, r: 1.35, g: 0.4, secs: 0.6 });
      p.each(p.foes, 0.03, (f, d) => {
        p.dim(f, { a: 0.34 });
        // Spikes up out of the ground under each.
        p.paint(0.65, (g, u) => { const k = 1 - span(u, 0.6, 1); for (let i = -2; i <= 2; i++) { const q = easeOut(span(u, 0.04 * Math.abs(i), 0.2 + 0.04 * Math.abs(i))); if (q > 0.05) icicle(g, { x: f.x + i * 0.17 * p.s, y: f.y + 0.42 * p.s }, UP + i * 0.22, (0.75 - 0.15 * Math.abs(i)) * q * p.s, 0.85 * k); } }, 0.05 + d);
        p.burst(f, ICE, { k: 0.7 * f.k, n: 5, spikes: 0, delay: 0.05 + d });
      });
    },
  }),
  // ICY STORM: his two blades are two serpents of cold light; one strikes each
  // of two, and he is mist.
  aqua_icynin: epic({
    deliver(p, T) { p.foes.forEach((f, i) => p.lash(polar(p.me, p.ahead + (i ? 1.3 : -1.3), 0.3 * p.s), f, ICE, { w: 0.13, bow: i ? 0.35 : -0.35, wave: 0.13, secs: T + 0.12, out: 0.88, taper: (u) => 0.25 + 0.75 * u })); },
    land(p) {
      p.each(p.foes, 0.08, (f, d, i) => {
        const o = i ? -1 : 1;
        p.dim(f, { a: 0.36 });
        p.slash(f, ICE, { ang: 0.7 * o, len: 1.2, w: 0.12, bow: 0.3 * o, delay: d });
        p.slash(f, DEEP, { ang: 0.7 * o, len: 1.2, w: 0.12, bow: -0.3 * o, delay: d + 0.07 });
        p.glint(f, ICE, { r: 0.75, ang: 0.4, delay: d + 0.08 });
        p.scatter(f, ICE, { glyph: SHARD, n: 6, size: 0.1, r: 0.75, delay: d + 0.06, g: 0.3 });
      });
      p.puffs(p.end, STEAM, { n: 7, r: 0.5, size: 0.24, dy: -0.15, a: 0.2, delay: 0.28, secs: 0.7 });
      p.swirl(p.end, ICE, { arms: 2, turns: 0.9, r0: 0.6, r1: 0.12, w: 0.045, delay: 0.28, secs: 0.5 });
    },
  }),
  // BLOODY WATERS: dark water spreads under the weakest of them. Then the
  // teeth.
  aqua_liquark: epic({
    shake: 1.7,
    lunge: false,
    deliver(p, T) {
      p.each(p.foes, 0, (f) => {
        p.paint(T + 0.3, (g, u) => { const k = env(u, 0.25, 0.3), r = 0.62 * p.s * easeOut(clamp01(u * 1.6)); for (const q of [1, 0.75, 0.5]) g.ellipse(f.x, f.y + 0.1 * p.s, r * q, r * 0.75 * q).fill({ color: 0x02101e, alpha: 0.24 * k }); }, 0, true);
        for (let i = 0; i < 2; i++) p.ring({ x: f.x, y: f.y + 0.1 * p.s }, DEEP, { r0: 0.15, r1: 0.7, sq: 0.7, secs: T * 0.7, delay: i * T * 0.3, w: 0.04 });
        // Something goes round it once.
        p.paint(T, (g, u) => { const a = 2.4 + 5.2 * u, q = { x: f.x + Math.cos(a) * 0.62 * p.s, y: f.y + 0.1 * p.s + Math.sin(a) * 0.42 * p.s }; ribbon(g, arc({ x: f.x, y: f.y + 0.1 * p.s }, 0.62 * p.s, 0.42 * p.s, a - 1.1, a, 8), 0.06 * p.s, FOAM, env(u, 0.1, 0.1), HEAD); ORB(g, q.x, q.y, 0, 0.05 * p.s, FOAM, env(u, 0.1, 0.1), 0); });
      });
    },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.42, r: 0.6 });
        p.paint(0.55, (g, u) => bite(g, f, 0.5 * p.s, easeIn(clamp01(u / 0.2)), FOAM, 1 - span(u, 0.45, 1)), d);
        p.burst(f, BLOOD, { k: 1.2 * f.k, n: 18, delay: d + 0.1, g: 5 });
        p.scatter(f, BLOOD, { glyph: DROP, n: 8, size: 0.1, r: 0.8, g: 0.7, delay: d + 0.1, secs: 0.6 });
        crown(p, f, DEEP, { n: 7, h: 0.7, delay: d + 0.1 });
      });
      if (p.foes.some((f) => f.dead)) { p.drain(p.foes[0], p.end, BLOOD, { delay: 0.3, secs: 0.45 }); p.rise(p.end, WATER, { glyph: PLUS, n: 3, delay: 0.5, secs: 0.45 }); }
    },
  }),
  // AVALANCHE: the slope above their front row lets go. His own side stands
  // behind the ice it brought down.
  aqua_blackice: epic({
    shake: 1.8,
    lunge: false,
    deliver(p, T) { p.each(p.foes, 0, (f) => p.puffs({ x: f.x, y: f.y - 0.9 * p.s }, FOAM, { n: 5, r: 0.45, size: 0.22, dy: 0.25, a: 0.3, secs: T + 0.1 })); p.burst(p.me, ICE, { k: 0.8, dir: p.ahead, fan: 0.8 }); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.32 });
        p.fall(f, ICE, { glyph: SHARD, n: 7, size: 0.24, h: 1.35, slant: -0.35, wide: 0.9, every: 0.045, secs: 0.2, delay: d, tail: 0.25 });
        p.puffs({ x: f.x, y: f.y + 0.3 * p.s }, FOAM, { n: 8, r: 0.6, size: 0.26, dy: -0.15, a: 0.42, delay: d + 0.18, secs: 0.7 });
        p.scatter({ x: f.x, y: f.y + 0.2 * p.s }, ICE, { glyph: SHARD, n: 5, size: 0.12, r: 0.75, dir: UP, fan: 1.3, g: 0.9, spin: 9, delay: d + 0.2 });
      });
      p.each(p.aided, 0.04, (f, d) => p.plate(f, ICE, { shape: KITE, r: 0.44, mark: SHARD, delay: 0.32 + d, secs: 0.6 }));
    },
  }),
  // CYCLONE (Talent): an iridescent hoop of water, thrown flat along the row;
  // a second, small one, settles over each friend and lifts the dirt off.
  aqua_siphon: talent({
    deliver(p, T) { p.paint(T, (g, u, time) => { for (const [i, tone] of [PINK, WATER, EMERALD].entries()) ribbon(g, arc(p.me, (0.35 + 0.35 * u) * p.s, (0.2 + 0.14 * u) * p.s, time * 11 + i * 2.1, time * 11 + i * 2.1 + 2.3, 12), 0.08 * p.s, tone, Math.min(1, u * 4), HEAD); }); },
    land(p) {
      p.swirl(p.me, WATER, { arms: 3, turns: 0.9, r0: 0.2, r1: 0.75, w: 0.06, sq: 0.55, secs: 0.55 });
      p.each(p.foes, 0.06, (f, d) => {
        p.dim(f, { a: 0.32 });
        p.paint(0.6, (g, u, time) => {
          const k = env(u, 0.12, 0.4);
          for (let j = 0; j < 4; j++) { const y = f.y + (0.36 - j * 0.27) * p.s, r = (0.26 + 0.1 * j) * p.s; for (const [i, tone] of [PINK, WATER, EMERALD].entries()) ribbon(g, arc({ x: f.x + Math.sin(time * 9 + j) * 0.05 * p.s, y }, r, r * 0.34, time * 15 + i * 2.1 + j * 0.7, time * 15 + i * 2.1 + j * 0.7 + 1.7, 9), 0.055 * p.s, tone, 0.9 * k, HEAD); }
        }, d);
        crown(p, { x: f.x, y: f.y + 0.2 * p.s }, WATER, { n: 5, h: 0.45, delay: d + 0.08 });
        p.burst(f, WATER, { k: 0.7 * f.k, n: 6, spikes: 5, delay: d + 0.05 });
      });
      p.each(p.aided, 0.04, (f, d) => { p.ring(f, PINK, { r0: 0.6, r1: 0.32, sq: 0.35, secs: 0.4, delay: 0.25 + d }); p.rise(f, EMERALD, { glyph: BUBBLE, n: 4, size: 0.06, delay: 0.3 + d, secs: 0.45 }); });
    },
  }),
  // RAPID SHOT: three slabs of the wall itself, one after another, out of the
  // turret of its hand.
  aqua_icewall: epic({
    shake: 1.4,
    lunge: false,
    deliver(p, T) { const hand = polar(p.me, p.ahead, 0.35 * p.s); p.sigil(hand, ICE, { r: 0.3, sides: 6, rings: 2, spin: 5, secs: T + 0.1 }); p.gather(hand, FOAM, { glyph: SHARD, n: 6, r: 0.45, size: 0.08, secs: T }); },
    land(p) {
      if (!p.foes.length) return;
      const hand = polar(p.me, p.ahead, 0.35 * p.s);
      for (let i = 0; i < Math.max(3, p.foes.length); i++) {
        const f = p.foes[i % p.foes.length], at = i * 0.13;
        p.fly(hand, f, ICE, { glyph: ROCK, size: 0.2, spin: 8, tail: 0.45, tailW: 0.17, secs: 0.13, delay: at, sparks: 10 });
        p.ring(hand, FOAM, { r0: 0.1, r1: 0.42, secs: 0.2, delay: at, w: 0.05 });
        p.dim(f, { a: 0.28, delay: at });
        p.burst(f, ICE, { k: f.k, n: 9, delay: at + 0.13 });
        p.paint(0.5, (g, u) => { const k = 1 - easeIn(u); for (let j = 0; j < 6; j++) { const a = (j / 6) * TAU + i, q = polar(f, a, 0.12 * p.s); icicle(g, q, a, 0.42 * easeOut(clamp01(u * 5)) * p.s, 0.8 * k); } }, at + 0.13);
      }
    },
  }),
  // SPEARPOINT DIVE (Talent): up out of the picture, and then one blue line,
  // straight down, through whatever was holding it up.
  aqua_divebill: talent({
    shake: 1.5,
    lunge: false,
    deliver(p, T) {
      p.fly(p.me, { x: p.me.x, y: p.me.y - 2.6 * p.s }, DEEP, { glyph: SPEAR, size: 0.4, tail: 0.5, tailW: 0.12, secs: T * 0.45, ease: easeOut });
      p.foes.forEach((f) => p.fly({ x: f.x, y: f.y - 3.2 * p.s }, f, WATER, { glyph: SPEAR, size: 0.5, tail: 0.7, tailW: 0.14, delay: T * 0.55, secs: T * 0.45 }));
    },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.4 });
        p.beam({ x: f.x, y: f.y - 1.4 * p.s }, { x: f.x, y: f.y + 0.6 * p.s }, WATER, { w: 0.13, secs: 0.4, draw: 0.04, delay: d, taper: HEAD });
        p.burst(f, FOAM, { k: 1.15 * f.k, n: 11, delay: d });
        crown(p, { x: f.x, y: f.y + 0.2 * p.s }, WATER, { n: 9, h: 1.05, wide: 0.85, delay: d, secs: 0.6 });
        p.puffs(f, STEAM, { n: 5, size: 0.22, dy: -0.6, a: 0.34, delay: d + 0.2, secs: 0.6 });
      });
    },
  }),
  // KNOCK DOWN: the hose opens, swings along her own line, and it rains on
  // every one of them: burns out, dirt off.
  aqua_firefighter: epic({
    shake: 0.3,
    land(p) {
      const crew = p.aided.length ? p.aided : [p.me], row = [...crew].sort((a, b) => a.x - b.x), nozzle = { x: p.me.x, y: p.me.y - 0.1 * p.s };
      p.paint(0.62, (g, u, time) => { // one jet, sweeping
        const q = smooth(clamp01(u * 1.25)) * (row.length - 1), i = Math.min(row.length - 1, Math.floor(q)), to = mix(row[i], row[Math.min(row.length - 1, i + 1)], q - i), k = env(u, 0.08, 0.25);
        const top = { x: (nozzle.x + to.x) / 2, y: Math.min(nozzle.y, to.y) - 1.15 * p.s };
        for (const [w, tone, o] of [[0.2, WATER, 0], [0.09, FOAM, 0.05]] as const) { const pts: number[] = []; for (let j = 0; j <= 14; j++) { const v = j / 14, z = mix(mix(nozzle, top, v), mix(top, to, v), v); pts.push(z.x + Math.sin(v * 14 - time * 34) * o * p.s, z.y); } ribbon(g, pts, w * p.s, tone, 0.8 * k, (v) => 0.35 + 0.65 * v); }
      });
      row.forEach((f, i) => {
        const d = 0.06 + (0.4 * i) / Math.max(1, row.length - 1);
        p.fall(f, WATER, { glyph: DROP, n: 6, size: 0.055, h: 0.7, slant: 0.1, wide: 0.9, every: 0.035, secs: 0.2, tail: 0.5, hit: false, delay: d });
        p.ring({ x: f.x, y: f.y + 0.34 * p.s }, FOAM, { r0: 0.12, r1: 0.55, sq: 0.3, delay: d + 0.12, w: 0.04 });
        p.puffs(f, STEAM, { n: 4, size: 0.2, dy: -0.5, a: 0.26, delay: d + 0.14, secs: 0.5 });
        p.rise(f, WATER, { glyph: PLUS, n: 3, size: 0.075, delay: d + 0.14, secs: 0.45 });
      });
    },
  }),
  // SURFS UP: a clean green-blue barrel along the row ahead; it picks them up
  // and carries them back, and sets his own crew down lighter.
  aqua_surferdude: epic({
    shake: 1.2,
    lunge: false,
    deliver(p, T) { breaker(p, polar(p.me, p.ahead + Math.PI, 0.6 * p.s), p.ahead, { wide: 2.4, from: 0, reach: 0.95, thick: 0.5, secs: T + 0.1, tone: EMERALD, curls: 5 }); },
    land(p) {
      const far = Math.max(2.2, ...p.foes.map((f) => dist(p.me, f.to) / p.s));
      breaker(p, p.me, p.ahead, { wide: 3.3, from: 0.35, reach: far + 0.35, thick: 0.95, secs: 0.72, tone: EMERALD, curls: 8 });
      p.each(p.foes, 0.04, (f, d) => {
        p.burst(f, FOAM, { k: 0.85 * f.k, dir: p.ahead, fan: 0.9, n: 7, delay: d + 0.06 });
        // Carried: a wake from where it stood to where it is put down.
        if (dist(f, f.to) > 2) p.dash(f, f.to, WATER, { n: 4, wide: 0.6, delay: d + 0.1, secs: 0.42 });
        crown(p, f.to, WATER, { n: 6, h: 0.55, delay: d + 0.36, secs: 0.5 });
      });
      p.each(p.aided, 0.03, (f, d) => {
        p.paint(0.6, (g, u) => { const y = f.y + (0.42 - 0.12 * Math.sin(Math.PI * u)) * p.s, pts: number[] = []; for (let i = 0; i <= 10; i++) pts.push(f.x + ((i / 10) * 2 - 1) * 0.5 * p.s, y + Math.sin(i * 0.9 + u * 9) * 0.045 * p.s); ribbon(g, pts, 0.09 * p.s, EMERALD, env(u, 0.2, 0.4), BOTH); }, 0.2 + d);
        p.rise(f, EMERALD, { glyph: BUBBLE, n: 4, size: 0.06, delay: 0.25 + d, secs: 0.5 });
      });
    },
  }),
};

/** A spike of ice from its root at `c`, `l` px long along `ang`: a clear body
 *  with one lit edge. */
function icicle(g: Parameters<Glyph>[0], c: Pt, ang: number, l: number, a: number) {
  const pts = put([1, 0, 0.3, 0.17, 0, 0.11, 0, -0.11, 0.3, -0.17], c.x, c.y, ang, l), tip = polar(c, ang, l), m = polar(c, ang, l * 0.3);
  g.poly(put([1.06, 0, 0.3, 0.26, -0.05, 0.16, -0.05, -0.16, 0.3, -0.26], c.x, c.y, ang, l), true).fill({ color: ICE[2], alpha: 0.22 * a });
  g.poly(pts, true).fill({ color: ICE[2], alpha: 0.5 * a }).poly(pts, true).stroke({ width: Math.max(1, l * 0.022), color: ICE[1], alpha: 0.95 * a });
  band(g, [c.x, c.y, m.x, m.y, tip.x, tip.y], l * 0.06, ICE[0], 0.9 * a, EVEN);
}
