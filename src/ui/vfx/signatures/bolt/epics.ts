/** BOLT's epics' Specials and rares' Talents (see ../kit.ts). Violet lightning
 *  and gold sparks — and since nearly all of them stun, each is told by the
 *  SHAPE its current takes: a thrown ball, a web, a whip, a coil, a glitch. */
import type { Signature } from "../types";
import {
  angleTo, arc, band, BOTH, CARD, clamp01, COG, curve, dist, easeIn, easeOut, env, epic, EVEN, FEATHER, HEAD, HEXPLATE, jag, mix, ORB, Painter, PLUS, polar, put,
  rand, ribbon, SHARD, smooth, span, STAR, talent, TAU, UP, type Spot, type Tone,
} from "../kit";
import type { Pt } from "../../looks/types";

const VOLT: Tone = [0xffffff, 0xddc2ff, 0x9a45ff, 0x4c14b4];
const AMP: Tone = [0xffffff, 0xffe08a, 0xffa81e, 0xa85a08];
const LILAC: Tone = [0xffffff, 0xf2ddff, 0xc47dff, 0x6a2cc0];
const RED: Tone = [0xfff0ea, 0xff8a78, 0xff2a2a, 0x8a0c14];
const BLUE: Tone = [0xffffff, 0xa8c8ff, 0x2f62ff, 0x142a90];
const CLAW: Tone = [0xfff4dc, 0xffb45a, 0xff6a1a, 0xa02c08];
/** Voltcher's gold feathers and the current between them, deep enough that
 *  ten laid close stay gold. */
const WING: readonly [Tone, Tone] = [[0xffe6a0, 0xffb42a, 0xd87a08, 0x7a3c04], [0xc79aff, 0x8a35f0, 0x5a18c0, 0x2c0a70]];
/** A searchlight: no colour of its own. */
const LAMP: Tone = [0xffffff, 0xf4f0ff, 0xbcb4e0, 0x6c6490];

/** Bars of current shut across a card: it cannot act. */
function shackle(p: Painter, f: Pt, tone: Tone, delay: number, secs = 0.45) {
  let set: number[][] = [], n = 0;
  p.paint(secs, (g, u) => {
    if (n++ % 3 === 0) set = [-0.2, 0.2].map((y) => jag({ x: f.x - 0.44 * p.s, y: f.y + y * p.s }, { x: f.x + 0.44 * p.s, y: f.y + y * p.s }, 0.07, 7));
    const k = env(u, 0.08, 0.5);
    for (const q of set) g.poly(q, false).stroke({ width: 0.12 * p.s, color: tone[2], alpha: 0.3 * k }).poly(q, false).stroke({ width: Math.max(1.2, 0.035 * p.s), color: tone[0], alpha: k });
  }, delay);
}
/** Blocks of dead picture jumping about a card: a glitch. */
function glitch(p: Painter, c: Pt, tones: readonly Tone[], secs: number, delay = 0, n = 9) {
  let set: { x: number; y: number; w: number; h: number; t: Tone }[] = [], f = 0;
  p.paint(secs, (g, u) => {
    if (f++ % 4 === 0) set = Array.from({ length: p.n(n) }, () => ({ x: rand(-0.46, 0.2), y: rand(-0.46, 0.42), w: rand(0.1, 0.42), h: rand(0.03, 0.09), t: tones[Math.floor(Math.random() * tones.length)] }));
    const k = env(u, 0.08, 0.35);
    for (const b of set) g.rect(c.x + b.x * p.s, c.y + b.y * p.s, b.w * p.s, b.h * p.s).fill({ color: b.t[2], alpha: 0.75 * k }).rect(c.x + b.x * p.s, c.y + b.y * p.s, b.w * 0.4 * p.s, b.h * p.s).fill({ color: b.t[1], alpha: 0.7 * k });
  }, delay);
}
/** A run of tracer from a muzzle to a card, each round its own small strike. */
function tracer(p: Painter, f: Spot, tone: Tone, shots: number, delay: number, gap: number, w = 0.045) {
  const a = angleTo(p.me, f), muzzle = polar(p.me, a, 0.45 * p.s);
  for (let i = 0; i < shots; i++) {
    const to = { x: f.x + rand(-0.24, 0.24) * p.s, y: f.y + rand(-0.24, 0.24) * p.s }, at = delay + i * gap;
    p.fly(muzzle, to, tone, { size: 0.08, tail: 0.4, tailW: w, secs: 0.08, delay: at, sparks: 0 });
    p.burst(to, tone, { k: 0.42, n: 4, spikes: 4, delay: at + 0.08 });
  }
  p.glint(muzzle, tone, { r: 0.4, ang: a, secs: shots * gap + 0.08, delay });
}

export const BOLT_EPICS: Record<string, Signature> = {
  // STATIC TOSS: he winds a ball of gold current between his hands and puts it
  // into one target like a fastball; it bursts and holds.
  bolt_zagphu: epic({
    deliver(p, T) {
      const hand = polar(p.me, p.ahead, 0.3 * p.s);
      p.crackle(hand, AMP, { r: 0.28, secs: T * 0.5, n: 5 });
      p.paint(T * 0.5, (g, u) => ORB(g, hand.x, hand.y, 0, 0.17 * p.s * easeOut(u), AMP, 1, 0));
      p.foes.forEach((f) => p.fly(hand, f, AMP, { glyph: ORB, size: 0.19, tail: 0.4, tailW: 0.16, delay: T * 0.5, secs: T * 0.5, sparks: 26 }));
    },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.32 });
        p.burst(f, AMP, { k: 1.15 * f.k, n: 16, spikes: 9, delay: d });
        p.ring(f, AMP, { r0: 0.15, r1: 0.62, delay: d });
        for (let i = 0; i < 4; i++) p.zap(f, polar(f, rand(0, 1) + i * 1.57, 0.68 * p.s), AMP, { delay: d + 0.03, secs: 0.24, w: 0.035, forks: 0, wild: 0.16 });
        shackle(p, f, AMP, d + 0.24);
      });
    },
  }),
  // DISCHARGE: everything stored in it goes out through both hands at once,
  // three pulses, a fork to each opponent on every one.
  bolt_static: epic({
    deliver(p, T) {
      p.gather(p.me, VOLT, { secs: T, n: 10, r: 0.8, size: 0.04 });
      p.crackle(p.me, VOLT, { secs: T, n: 6 });
    },
    land(p) {
      p.dim(p.me, { r: 0.6 });
      for (let i = 0; i < 3; i++) {
        const at = i * 0.17;
        p.ring(p.me, VOLT, { r0: 0.2, r1: 0.9 + 0.25 * i, secs: 0.32, delay: at });
        p.foes.forEach((f, j) => {
          p.zap(polar(p.me, p.ahead + ((i + j) % 2 ? 1.3 : -1.3), 0.32 * p.s), f, VOLT, { delay: at, secs: 0.15, forks: i === 1 ? 1 : 0 });
          p.burst(f, VOLT, { k: 0.5, n: 4, spikes: 5, delay: at + 0.03 });
        });
      }
      p.foes.forEach((f) => shackle(p, f, VOLT, 0.46, 0.4));
    },
  }),
  // WEB SHOCK: three threads spat, three webs strung; a beat, and the current
  // comes down the threads.
  bolt_webster: epic({
    deliver(p, T) { p.foes.forEach((f, i) => p.lash(p.me, f, LILAC, { w: 0.035, bow: i % 2 ? 0.16 : -0.16, delay: T * 0.3, secs: T * 0.7 + 0.1, out: 0.85, taper: EVEN })); },
    land(p) {
      p.each(p.foes, 0.05, (f, d) => {
        p.dim(f, { a: 0.34 });
        p.web(f, LILAC, { delay: d, secs: 0.85, r: 0.52, spokes: 8 });
        p.beam(p.me, f, LILAC, { w: 0.03, secs: 0.35, draw: 0.02, delay: d });
        p.fly(p.me, f, VOLT, { glyph: ORB, size: 0.08, tail: 0.25, tailW: 0.07, delay: d + 0.1, secs: 0.16, sparks: 10 });
        p.crackle(f, VOLT, { delay: d + 0.26, secs: 0.42, n: 6, r: 0.5 });
        p.burst(f, VOLT, { k: 0.8 * f.k, n: 7, delay: d + 0.26 });
      });
    },
  }),
  // WHIP STRIKE: one long lash of light, drawn back in a loop over her head and
  // cracked across everyone it can reach in a single stroke.
  bolt_lytning: epic({
    deliver(p, T) {
      p.paint(T, (g, u) => {
        const a = p.ahead + Math.PI * 0.9 - TAU * 1.05 * smooth(u), r = (0.35 + 0.35 * u) * p.s, pts: number[] = [];
        for (let i = 0; i <= 18; i++) { const f = i / 18, q = polar(p.me, a - f * 4.2, r * (0.25 + 0.95 * f)); pts.push(q.x, q.y); }
        ribbon(g, pts, 0.09 * p.s, LILAC, Math.min(1, u * 4), TAIL_LONG);
      });
    },
    land(p) {
      const row = [...p.foes].sort((a, b) => angleTo(p.me, a) - angleTo(p.me, b));
      // The stroke: from her hand, through each in turn, and past the last.
      const run: Pt[] = [p.me, ...row], pts: number[] = [];
      for (let i = 1; i < run.length; i++) pts.push(...curve(run[i - 1], run[i], i % 2 ? 0.16 : -0.16, 0, 1, 9).slice(i > 1 ? 2 : 0));
      if (pts.length > 4) p.paint(0.5, (g, u) => {
        const n = pts.length / 2, h = Math.max(3, Math.ceil(n * easeOut(clamp01(u / 0.42)))), q = Math.floor(n * 0.75 * easeIn(span(u, 0.35, 1)));
        if (h - q > 2) ribbon(g, pts.slice(q * 2, h * 2), 0.1 * p.s, LILAC, 1 - span(u, 0.6, 1), EVEN);
      });
      p.each(row, 0.06, (f, d) => {
        p.dim(f, { a: 0.28 });
        p.slash(f, VOLT, { ang: -0.35, len: 1.05, w: 0.1, bow: 0.28, delay: d + 0.05 });
        p.glint(f, VOLT, { r: 0.55, delay: d + 0.07, secs: 0.3 });
        p.spray(f, VOLT, { n: 9, v: 2.6, dir: 0, fan: 0.8, delay: d + 0.07 });
        shackle(p, f, VOLT, d + 0.28, 0.36);
      });
    },
  }),
  // STATIC BLASTER: it locks on every shackled target and holds the trigger.
  bolt_sentry: epic({
    lunge: false,
    deliver(p, T) { p.each(p.foes, 0.05, (f, d) => p.aim(f, RED, { secs: T - d + 0.1, delay: d, r: 0.36 })); p.crackle(p.me, AMP, { secs: T, r: 0.3 }); },
    land(p) {
      p.each(p.foes, 0.05, (f, d) => {
        p.dim(f, { a: 0.24 });
        tracer(p, f, AMP, p.foes.length > 3 ? 4 : 6, d, 0.065, 0.06);
        p.crackle(f, VOLT, { delay: d + 0.35, secs: 0.35 });
      });
    },
  }),
  // CLAW SURGE: a violet streak, and four red-hot rakes down the target from
  // where the streak ended.
  bolt_thundercat: epic({
    shake: 1.1,
    lunge: false,
    deliver(p, T) {
      const f = p.foes[0] ?? p.end;
      p.crackle(p.me, VOLT, { secs: T * 0.5, r: 0.4 });
      for (const o of [-1, 0, 1]) p.paint(T * 0.6, (g, u) => ribbon(g, curve(p.me, f, 0.14 * o, Math.max(0, easeIn(u) - 0.55), easeIn(u)), 0.12 * p.s, VOLT, 0.85, HEAD), T * 0.4);
    },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.36 });
        p.claws(f, CLAW, { n: 4, ang: 1.9, len: 1.1, w: 0.1, delay: d, secs: 0.55, gap: 0.19 });
        p.burst(f, VOLT, { k: f.k, n: 8, delay: d });
        p.spray(f, CLAW, { n: 14, dir: 1.9, fan: 0.5, v: 3.2, delay: d + 0.04, g: 4 });
      });
      if (p.foes.some((f) => f.dead)) { p.crackle(p.end, VOLT, { delay: 0.25, secs: 0.4 }); p.ring(p.end, VOLT, { r0: 0.5, r1: 0.2, delay: 0.25, secs: 0.3, sq: 0.4 }); }
    },
  }),
  // ARCING STRIKE: a bolt out of the sky onto one, and from that one it jumps
  // to everybody standing next to it.
  bolt_thunder: epic({
    shake: 1.3,
    deliver(p, T) {
      const f = p.foes[0];
      p.crackle(p.me, AMP, { secs: T * 0.8, r: 0.35 });
      if (f) p.gather({ x: f.x, y: f.y - 1.1 * p.s }, VOLT, { secs: T, n: 8, r: 0.5, size: 0.04 });
    },
    land(p) {
      const [f, ...near] = p.foes;
      if (!f) return;
      p.dim(f, { a: 0.36 });
      for (const [tone, w] of [[VOLT, 0.1], [AMP, 0.045]] as const) p.zap({ x: f.x + 0.25 * p.s, y: f.y - 2 * p.s }, f, tone, { w, secs: 0.34, wild: 0.07, forks: 2 });
      p.burst(f, AMP, { k: 1.2 * f.k, n: 14, spikes: 9 });
      p.cracks({ x: f.x, y: f.y + 0.3 * p.s }, VOLT, { n: 5, r: 0.45 });
      p.each(near, 0.04, (e, d) => {
        // An arch, not a line: up off the first and down onto the next.
        p.paint(0.42, (g, u) => {
          const top: Pt = { x: (f.x + e.x) / 2, y: Math.min(f.y, e.y) - 0.55 * p.s }, h = easeOut(clamp01(u * 3)), pts: number[] = [];
          for (let i = 0; i <= 12; i++) { const v = (i / 12) * h, q = mix(mix(f, top, v), mix(top, e, v), v); pts.push(q.x + rand(-0.03, 0.03) * p.s, q.y + rand(-0.03, 0.03) * p.s); }
          ribbon(g, pts, 0.07 * p.s, AMP, 1 - easeIn(u), EVEN);
        }, 0.12 + d);
        p.burst(e, AMP, { k: 0.75 * e.k, n: 8, delay: 0.24 + d });
      });
    },
  }),
  // CORE OVERLOAD: the red core in its chest goes past the line; one hard wave
  // of it goes over everything in reach.
  bolt_kore: epic({
    shake: 1.6,
    lunge: false,
    deliver(p, T) {
      p.gather(p.me, RED, { secs: T, n: 9, r: 0.75, glow: 1 });
      p.sigil(p.me, VOLT, { r: 0.42, sides: 0, rings: 2, spokes: 0, secs: T + 0.1, w: 0.04 });
      p.paint(T, (g, u, time) => { const k = 0.5 + 0.5 * Math.sin(time * (18 + 40 * u)); g.circle(p.me.x, p.me.y, (0.1 + 0.08 * u) * p.s).fill({ color: RED[2], alpha: 0.5 + 0.4 * k }).circle(p.me.x, p.me.y, 0.06 * p.s).fill({ color: RED[0], alpha: 0.6 + 0.4 * k }); });
    },
    land(p) {
      const far = Math.max(1.2 * p.s, ...p.foes.map((f) => dist(p.me, f))) / p.s;
      p.burst(p.me, RED, { k: 1.4, n: 16, spikes: 0 });
      // The wave: a flat red disc's edge, violet lightning running round it.
      p.ring(p.me, RED, { r0: 0.2, r1: far + 0.45, secs: 0.5, w: 0.12 });
      p.ring(p.me, VOLT, { r0: 0.1, r1: far + 0.25, secs: 0.5, w: 0.06, delay: 0.05 });
      p.foes.forEach((f) => {
        const d = (0.14 * dist(p.me, f)) / p.s / Math.max(1, far);
        p.dim(f, { a: 0.3 });
        p.burst(f, RED, { k: 0.95 * f.k, dir: angleTo(p.me, f), fan: 0.9, n: 9, delay: d });
        p.zap(p.me, f, VOLT, { delay: d, secs: 0.2 });
        shackle(p, f, VOLT, d + 0.22, 0.42);
      });
    },
  }),
  // ELECTRO SURGE (Buzz's Talent): a wheel of gold current springs round it,
  // spiked outward: touch it and see.
  bolt_buzz: talent({
    shake: 0.3,
    land(p) {
      p.dim(p.end, { r: 0.6, a: 0.36, secs: 0.75 });
      let rim: number[] = [], f = 0;
      p.paint(0.75, (g, u) => {
        const k = env(u, 0.12, 0.35), R = (0.62 - 0.08 * easeOut(clamp01(u * 4))) * p.s;
        if (f++ % 3 === 0) rim = Array.from({ length: 28 }, (_, i) => { const q = polar(p.end, (i / 28) * TAU, R * (1 + (i % 2 ? rand(0.06, 0.28) : rand(-0.06, 0.03)))); return [q.x, q.y]; }).flat();
        g.poly(rim, true).stroke({ width: 0.12 * p.s, color: AMP[2], alpha: 0.3 * k, join: "round" }).poly(rim, true).stroke({ width: Math.max(1.4, 0.035 * p.s), color: AMP[0], alpha: k, join: "round" });
      });
      p.crackle(p.end, VOLT, { secs: 0.5, delay: 0.1 });
      p.plate(p.end, AMP, { shape: HEXPLATE, r: 0.34, secs: 0.6, delay: 0.1 });
    },
  }),
  // STORM CONDUIT (Talent): its tendrils drift over, wrap one, and light up.
  bolt_jellyfish: talent({
    deliver(p, T) { p.foes.forEach((f) => { for (let i = -2; i <= 2; i++) p.lash(polar(p.me, p.ahead + Math.PI / 2, i * 0.09 * p.s), polar(f, p.ahead + Math.PI / 2, i * 0.1 * p.s), AMP, { w: 0.035, bow: i * 0.09, wave: 0.1, secs: T + 0.12, out: 0.88, taper: EVEN }); }); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.34 });
        for (let i = -2; i <= 2; i++) p.lash(polar(p.me, p.ahead + Math.PI / 2, i * 0.09 * p.s), polar(f, p.ahead + Math.PI / 2, i * 0.13 * p.s), VOLT, { w: 0.045, bow: 0, wave: 0.07, secs: 0.42, out: 0.02, delay: d, taper: EVEN });
        p.coils(f, AMP, { n: 3, w: 0.045, delay: d, secs: 0.7, tilt: 0.3 });
        p.burst(f, VOLT, { k: f.k, n: 10, delay: d + 0.12 });
        p.crackle(f, VOLT, { delay: d + 0.15, secs: 0.45, n: 5 });
      });
    },
  }),
  // STATIC PRESSURE OVERLOAD: the pressure drops on the whole field. Nothing
  // strikes: the air round each opponent closes, and is live.
  bolt_shoksa: epic({
    shake: 0.4,
    deliver(p, T) { p.gather(p.me, VOLT, { secs: T, n: 10, r: 0.9, turn: -2.4, size: 0.04 }); },
    land(p) {
      p.sigil(p.me, VOLT, { r: 0.6, sides: 12, skip: 1, rings: 2, spokes: 12, spin: 1.6, secs: 0.8, sq: 0.4 });
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.32, secs: 0.85 });
        for (let i = 0; i < 3; i++) p.ring(f, i === 1 ? AMP : VOLT, { r0: 0.72, r1: 0.3, secs: 0.3, delay: d + i * 0.13, w: 0.04 });
        p.crackle(f, VOLT, { delay: d + 0.25, secs: 0.5, n: 5, r: 0.36 });
        // The charge it is left wearing: a small bolt standing over it.
        p.paint(0.5, (g, u) => { const y = f.y - 0.1 * p.s, k = env(u, 0.15, 0.35), pts = put([0.25, -1, -0.45, 0.15, -0.02, 0.15, -0.25, 1, 0.45, -0.2, 0.02, -0.2], f.x, y, 0, 0.3 * p.s); g.poly(pts, true).fill({ color: AMP[1], alpha: 0.8 * k }).poly(pts, true).stroke({ width: 0.05 * p.s, color: AMP[2], alpha: 0.5 * k, join: "round" }); }, d + 0.34);
      });
    },
  }),
  // THUNDER STRIKE: every marked opponent, at once, from straight overhead —
  // and the panther's paw behind each bolt.
  bolt_storm: epic({
    shake: 1.4,
    lunge: false,
    deliver(p, T) { p.puffs(p.me, VOLT, { n: 7, secs: T, a: 0.34, dy: -0.4 }); p.each(p.foes, 0, (f) => p.puffs({ x: f.x, y: f.y - 0.95 * p.s }, VOLT, { n: 6, r: 0.42, size: 0.2, dy: 0, secs: T + 0.3, a: 0.3 })); },
    land(p) {
      p.each(p.foes, 0.06, (f, d) => {
        p.dim(f, { a: 0.34 });
        p.zap({ x: f.x + rand(-0.2, 0.2) * p.s, y: f.y - 1.1 * p.s }, { x: f.x, y: f.y + 0.25 * p.s }, VOLT, { w: 0.07, secs: 0.3, delay: d, wild: 0.06, forks: 3 });
        p.claws(f, VOLT, { n: 3, ang: 1.75, len: 0.85, delay: d + 0.08, secs: 0.45 });
        p.burst({ x: f.x, y: f.y + 0.2 * p.s }, LILAC, { k: f.k, dir: UP, fan: 1.4, n: 9, delay: d, g: 6 });
      });
    },
  }),
  // ELECTRO SURGE (Surge): the wheels burn where they stand, a prow of current
  // comes up at the front, and the lamps open down the lane: its next attack
  // reaches.
  bolt_surge: epic({
    shake: 0.7,
    land(p) {
      const c = p.end, back = p.ahead + Math.PI, side = p.ahead + Math.PI / 2;
      p.dim(c, { a: 0.36, r: 0.6, secs: 0.85 });
      for (const o of [-1, 1]) {
        const wheel = polar(polar(c, side, o * 0.34 * p.s), back, 0.25 * p.s);
        p.dash(wheel, polar(wheel, back, 0.85 * p.s), LILAC, { n: 2, wide: 0.1, w: 0.06, secs: 0.45 });
        p.spray(wheel, VOLT, { n: 12, dir: back, fan: 0.35, v: 3, delay: 0.05 });
        const lamp = polar(polar(c, p.ahead, 0.42 * p.s), side, o * 0.2 * p.s);
        p.paint(0.6, (g, u) => {
          const k = env(u, 0.12, 0.45), l = 1.9 * p.s * easeOut(clamp01(u * 3));
          for (const w of [0.2, 0.11, 0.05]) { const a = polar(lamp, p.ahead - w + o * 0.05, l), e = polar(lamp, p.ahead + w + o * 0.05, l); g.poly([lamp.x, lamp.y, a.x, a.y, e.x, e.y], true).fill({ color: LILAC[2], alpha: 0.13 * k }); }
        }, 0.28);
        p.glint(lamp, LILAC, { r: 0.32, delay: 0.26, secs: 0.45 });
      }
      p.paint(0.8, (g, u) => {
        const k = env(u, 0.12, 0.35);
        for (let i = 0; i < 3; i++) {
          const q = easeOut(span(u, i * 0.08, 0.25 + i * 0.08)), nose = polar(c, p.ahead, (0.62 - i * 0.17) * p.s * q), l = polar(polar(c, side, 0.48 * p.s), p.ahead, (0.2 - i * 0.17) * p.s), r = polar(polar(c, side, -0.48 * p.s), p.ahead, (0.2 - i * 0.17) * p.s);
          ribbon(g, [l.x, l.y, (l.x + nose.x) / 2, (l.y + nose.y) / 2, nose.x, nose.y, (r.x + nose.x) / 2, (r.y + nose.y) / 2, r.x, r.y], 0.07 * p.s, i ? VOLT : LILAC, k * (1 - 0.25 * i), EVEN);
        }
      });
      p.crackle(c, VOLT, { secs: 0.55, delay: 0.1, n: 5 });
    },
  }),
  // THUNDERBIRD: a pair of gold wings the width of the row beats once over it,
  // and the feathers come down as lightning.
  bolt_voltcher: epic({
    shake: 1.2,
    lunge: false,
    deliver(p, T) {
      const to = p.mid;
      p.paint(T, (g, u) => span2(g, p, mix(p.me, to, easeIn(u)), 0.45 + 0.75 * u, 0.4 + 0.6 * Math.sin(u * 7), Math.min(1, u * 4)));
    },
    land(p) {
      const to = p.mid;
      p.paint(0.42, (g, u) => span2(g, p, polar(to, p.ahead, 0.25 * p.s * u), 1.2 + 0.25 * u, 1 - 1.7 * easeOut(u), 1 - easeIn(u)));
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.28 });
        p.zap({ x: f.x + rand(-0.3, 0.3) * p.s, y: f.y - 0.95 * p.s }, f, AMP, { delay: d + 0.05, secs: 0.22, w: 0.05 });
        p.burst(f, AMP, { k: 0.8 * f.k, n: 7, delay: d + 0.07 });
        p.scatter(f, AMP, { glyph: FEATHER, n: 4, size: 0.12, r: 0.6, g: 0.4, delay: d + 0.08, secs: 0.6 });
      });
    },
  }),
  // PURPLE STRIKES: four cards off the table, each one the ace. The mark they
  // leave does not come off.
  bolt_striik: epic({
    lunge: false,
    deliver(p, T) {
      p.paint(T * 0.55, (g, u) => { for (let i = 0; i < 4; i++) { const a = p.ahead + (i - 1.5) * 0.42 * easeOut(u), q = polar(p.me, a, 0.42 * p.s); CARD(g, q.x, q.y, a, 0.17 * p.s, VOLT, env(u, 0.2, 0.1), 0); } });
      p.foes.forEach((f, i) => p.fly(polar(p.me, p.ahead + (i - 1.5) * 0.42, 0.42 * p.s), f, VOLT, { glyph: CARD, size: 0.17, spin: 16, bow: (i - 1.5) * 0.1, tail: 0.35, tailW: 0.09, delay: T * 0.55, secs: T * 0.45, sparks: 8 }));
    },
    land(p) {
      p.each(p.foes, 0.07, (f, d) => {
        p.dim(f, { a: 0.3 });
        p.glint(f, LILAC, { r: 0.8, ang: 0.4, delay: d, secs: 0.36 });
        p.burst(f, VOLT, { k: f.k, n: 9, delay: d });
        p.scatter(f, VOLT, { glyph: CARD, n: 3, size: 0.1, r: 0.6, g: 0.3, spin: 8, delay: d, secs: 0.55 });
        p.sigil(f, AMP, { r: 0.34, sides: 4, rings: 1, spin: 0.6, delay: d + 0.2, secs: 0.6 });
      });
    },
  }),
  // SPRAYING THUNDER: from the hip, in one swing across the three nearest.
  bolt_general: epic({
    lunge: false,
    deliver(p, T) {
      const a = p.ahead;
      p.crackle(polar(p.me, a, 0.4 * p.s), VOLT, { r: 0.22, secs: T * 0.8 });
      p.paint(T, (g, u) => { const q = a - 0.5 + 0.5 * u; band(g, [p.me.x, p.me.y, ...xy(polar(p.me, q, 1.2 * p.s)), ...xy(polar(p.me, q, 2.4 * p.s))], 0.03 * p.s, RED[2], 0.75 * Math.min(1, u * 3), TAILISH); });
    },
    land(p) {
      const row = [...p.foes].sort((a, b) => angleTo(p.me, a) - angleTo(p.me, b));
      p.each(row, 0.12, (f, d) => { p.dim(f, { a: 0.26 }); tracer(p, f, VOLT, 5, d, 0.05, 0.07); });
      // Spent cases, off to his right.
      p.scatter(p.me, AMP, { glyph: SHARD, n: 7, size: 0.045, r: 0.7, dir: p.ahead + 1.7, fan: 0.5, g: 0.7, spin: 14, secs: 0.6 });
    },
  }),
  // GRID DEPLOYMENT: a coil winds itself up out of the ground, ring on ring,
  // and an arc closes between it and her.
  bolt_volta: epic({
    shake: 0.4,
    land(p) {
      p.crackle(p.me, VOLT, { secs: 0.4, r: 0.35 });
      p.each(p.spawned, 0.05, (f, d) => {
        p.dim(f, { a: 0.3, secs: 0.9 });
        p.paint(0.85, (g, u, time) => {
          const k = env(u, 0.08, 0.25);
          for (let i = 0; i < 6; i++) {
            const q = easeOut(span(u, i * 0.055, 0.2 + i * 0.055));
            if (q <= 0) continue;
            const y = f.y + (0.4 - i * 0.14) * p.s, R = (0.32 - 0.02 * i) * p.s * (1.5 - 0.5 * q);
            g.ellipse(f.x, y, R, R * 0.3).stroke({ width: 0.09 * p.s, color: AMP[2], alpha: 0.28 * k * q }).ellipse(f.x, y, R, R * 0.3).stroke({ width: Math.max(1.2, 0.03 * p.s), color: i === Math.floor(time * 16) % 6 ? AMP[0] : AMP[1], alpha: 0.95 * k * q });
          }
        }, d);
        const top = { x: f.x, y: f.y - 0.42 * p.s };
        for (let i = 0; i < 5; i++) p.zap(top, polar(top, rand(-3, 0), 0.45 * p.s), VOLT, { delay: d + 0.34 + i * 0.07, secs: 0.16, w: 0.035, forks: 0, wild: 0.18 });
        p.zap(p.me, top, VOLT, { delay: d + 0.36, secs: 0.4, w: 0.045 });
        p.glint(top, LILAC, { r: 0.45, delay: d + 0.34 });
      });
    },
  }),
  // KILL SWITCH (Talent): the picture tears on every opponent, and a red line
  // is drawn through what it was about to do.
  bolt_hacker: talent({
    shake: 0.2,
    deliver(p, T) { glitch(p, p.me, [VOLT, LILAC], T, 0, 8); },
    land(p) {
      glitch(p, p.me, [VOLT, LILAC], 0.3, 0, 6);
      p.each(p.foes, 0.03, (f, d) => {
        p.dim(f, { a: 0.4, secs: 0.8 });
        glitch(p, f, [VOLT, BLUE, RED], 0.42, d, 10);
        p.paint(0.55, (g, u) => {
          const k = env(u, 0.1, 0.35), R = 0.3 * p.s, h = easeOut(clamp01(u * 4));
          g.circle(f.x, f.y, R).stroke({ width: 0.11 * p.s, color: RED[2], alpha: 0.28 * k }).circle(f.x, f.y, R).stroke({ width: Math.max(1.5, 0.04 * p.s), color: RED[1], alpha: k });
          const a = polar(f, -2.36, R), b = mix(a, polar(f, 0.785, R), h);
          ribbon(g, [a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2, b.x, b.y], 0.09 * p.s, RED, k, EVEN);
        }, d + 0.2);
      });
    },
  }),
  // PATCH JOB (Talent): a weld struck on every ally: the torch, the plate it
  // leaves, a cog turning back into place.
  bolt_handyman: talent({
    shake: 0.2,
    land(p) {
      p.each(p.aided.length ? p.aided : [p.me], 0.05, (f, d) => {
        const at = { x: f.x + 0.2 * p.s, y: f.y + 0.12 * p.s };
        if (dist(f, p.me) > 2) p.zap(p.me, at, LILAC, { delay: d, secs: 0.2, w: 0.03, forks: 0 });
        p.glint(at, LILAC, { r: 0.5, delay: d + 0.08, secs: 0.42, ang: 0.3 });
        p.spray(at, AMP, { n: 16, dir: 0.4, fan: 0.9, v: 2.4, g: 7, delay: d + 0.1, life: 0.5 });
        p.plate(f, VOLT, { shape: HEXPLATE, r: 0.42, delay: d + 0.18, secs: 0.6 });
        p.paint(0.6, (g, u, time) => COG(g, f.x, f.y, time * 3, 0.24 * p.s, AMP, env(u, 0.15, 0.35), 0), d + 0.18);
        p.rise(f, AMP, { glyph: PLUS, n: 2, size: 0.07, delay: d + 0.25, secs: 0.5 });
      });
    },
  }),
  // AIRLIFT: rotors over both squares, a searchlight down on each, and a line
  // between them as they change places.
  bolt_airship: epic({
    shake: 0.3,
    lunge: false,
    land(p) {
      const two = [p.end, p.friends[0] ?? p.me];
      p.paint(0.45, (g, u) => {
        const [a, b] = two;
        for (const [f, e, o] of [[a, b, 0.2], [b, a, 0.2]] as const) ribbon(g, curve(f, e, o, Math.max(0, easeOut(u) - 0.5), easeOut(u)), 0.08 * p.s, AMP, 1 - u * u, HEAD);
      });
      p.each(two, 0.06, (f, d) => {
        const hub = { x: f.x, y: f.y - 0.72 * p.s };
        p.dim(f, { a: 0.24, secs: 0.8 });
        p.paint(0.85, (g, u, time) => {
          const k = env(u, 0.12, 0.3), sway = Math.sin(time * 6 + d * 20) * 0.08 * p.s, y = f.y + 0.38 * p.s;
          for (const [w, al] of [[0.42, 0.13], [0.28, 0.17]] as const) g.poly([hub.x - 0.04 * p.s, hub.y, hub.x + 0.04 * p.s, hub.y, f.x + sway + w * p.s, y, f.x + sway - w * p.s, y], true).fill({ color: LAMP[1], alpha: al * k });
          g.ellipse(f.x + sway, y, 0.42 * p.s, 0.12 * p.s).fill({ color: LAMP[0], alpha: 0.3 * k });
          for (let i = 0; i < 2; i++) { const a = time * 22 + i * Math.PI; ribbon(g, arc(hub, 0.55 * p.s, 0.13 * p.s, a, a + 1.6, 8), 0.05 * p.s, VOLT, 0.85 * k, HEAD); }
          g.ellipse(hub.x, hub.y, 0.55 * p.s, 0.13 * p.s).stroke({ width: 1, color: VOLT[1], alpha: 0.4 * k });
        }, d);
        p.puffs({ x: f.x, y: f.y + 0.34 * p.s }, LAMP, { n: 6, r: 0.45, size: 0.13, dy: 0, a: 0.2, delay: d + 0.05, secs: 0.6 });
      });
    },
  }),
  // ALL UNITS RESPOND: red and blue, turn about, and a pair of headlights for
  // each officer who steps out.
  bolt_policecar: epic({
    shake: 0.4,
    land(p) {
      p.dim(p.me, { a: 0.3, r: 0.6, secs: 0.85 });
      p.paint(0.9, (g, u, time) => {
        const k = env(u, 0.08, 0.3), roof = { x: p.me.x, y: p.me.y - 0.12 * p.s };
        for (const [side, tone] of [[-1, BLUE], [1, RED]] as const) {
          const on = Math.sin(time * 26) * side > 0 ? 1 : 0.22, c = { x: roof.x + side * 0.13 * p.s, y: roof.y }, a = time * 9 * side + (side > 0 ? 0 : Math.PI);
          for (const w of [0.3, 0.16]) { const l = polar(c, a - w, 1.35 * p.s), r = polar(c, a + w, 1.35 * p.s); g.poly([c.x, c.y, l.x, l.y, r.x, r.y], true).fill({ color: tone[2], alpha: 0.16 * on * k }); }
          ORB(g, c.x, c.y, 0, 0.1 * p.s, tone, on * k, 0);
        }
      });
      p.each(p.spawned, 0.08, (f, d, i) => {
        const tone = i % 2 ? RED : BLUE;
        p.dash(p.me, f, tone, { n: 3, wide: 0.3, delay: 0.1 + d, secs: 0.28 });
        p.ring(f, tone, { r0: 0.6, r1: 0.35, secs: 0.3, delay: 0.22 + d, sq: 0.35, w: 0.06 });
        p.plate(f, tone, { r: 0.36, delay: 0.28 + d, secs: 0.6, mark: STAR });
      });
    },
  }),
};

/** A whip: thick at the grip a long way, then a hair. */
const TAIL_LONG = (u: number) => 1 - 0.85 * u;
const TAILISH = (u: number) => 0.4 + 0.6 * (1 - u);
const xy = (q: Pt): [number, number] => [q.x, q.y];
/** A great pair of wings `half` squares to each side of `c`, facing ahead,
 *  `beat` 1 (up and back) to -1 (down). */
function span2(g: Parameters<typeof ribbon>[0], p: Painter, c: Pt, half: number, beat: number, a: number) {
  const out = p.ahead + Math.PI / 2;
  for (const side of [-1, 1]) for (let i = 0; i < 5; i++) {
    const f = 1 - i * 0.13, tip = polar(polar(c, out, side * half * f * p.s), p.ahead + Math.PI, (0.12 + i * 0.14 + 0.25 * beat) * p.s);
    ribbon(g, curve(c, tip, side * (0.12 + 0.1 * beat), 0, 1, 9), 0.075 * p.s, i % 2 ? WING[1] : WING[0], a * 0.85, BOTH);
  }
}
