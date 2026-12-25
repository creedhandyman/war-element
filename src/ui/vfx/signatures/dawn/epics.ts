/** DAWN's epics' Specials and rares' Talents (see ../kit.ts). Gold and ivory
 *  light, told apart by what the light IS: a star, a blade, a gunshot, a rope,
 *  a sun coming up. */
import type { Signature } from "../types";
import {
  arc, ARROW, BOTH, clamp01, CRESCENT, curve, dist, easeIn, easeOut, env, epic, EVEN, FEATHER, HEAD, KITE, mix, ORB, Painter, PLUS, polar, rand,
  ribbon, smooth, span, SPEAR, STAR, SUN, talent, TAU, UP, type Tone,
} from "../kit";
import type { Pt } from "../../looks/types";

const GOLD: Tone = [0xffffff, 0xfff0b0, 0xffc840, 0xc8841c];
const IVORY: Tone = [0xffffff, 0xfffbea, 0xffe6a8, 0xc8a258];
/** The blue of the DAWN banners and Solstice's staff. */
const AZURE: Tone = [0xffffff, 0xbfe0ff, 0x4a92ff, 0x1f46b8];
const EMBER: Tone = [0xfff2d8, 0xffc060, 0xff6a24, 0xb42a10];
/** Fire and water deep enough to stay two colours where they cross. */
const FALLS: readonly [Tone, Tone] = [[0xffb46a, 0xff6a1c, 0xd83a08, 0x8a1c04], [0xa8dcff, 0x2f86ff, 0x1048d8, 0x0a2a80]];
const ROSE: Tone = [0xffffff, 0xffe4d4, 0xffb08a, 0xd8764a];

/** A sun's disc: a rim and a bright heart, `up` 0..1 of it above the line at
 *  `y0`, its rays turning. */
function sunrise(p: Painter, c: Pt, r: number, tone: Tone, secs: number) {
  p.paint(secs, (g, u, time) => {
    const up = easeOut(clamp01(u / 0.45)), k = env(u, 0.12, 0.35), R = r * p.s, y0 = c.y + 0.34 * p.s, cy = y0 - up * R * 0.75;
    // Rays above the horizon only.
    for (let i = 0; i < 9; i++) {
      const a = Math.PI + ((i + 0.5) / 9) * Math.PI + 0.06 * Math.sin(time * 5 + i), f = R * 1.15, e = R * (1.5 + 0.5 * up * (i % 2 ? 0.7 : 1));
      const s = polar({ x: c.x, y: cy }, a, f), q = polar({ x: c.x, y: cy }, a, e);
      if (s.y < y0) ribbon(g, [s.x, s.y, (s.x + q.x) / 2, (s.y + q.y) / 2, q.x, q.y], 0.07 * p.s, tone, 0.8 * k * up, BOTH);
    }
    const dome: number[] = arc({ x: c.x, y: cy }, R, R, Math.PI - 0.32 * up, TAU + 0.32 * up, 22).map((v, i) => (i % 2 ? Math.min(v, y0) : v));
    g.poly(dome, true).fill({ color: tone[2], alpha: 0.34 * k }).poly(dome, false).stroke({ width: Math.max(1.5, 0.045 * p.s), color: tone[0], alpha: 0.95 * k });
    ribbon(g, [c.x - 0.85 * p.s, y0, c.x, y0, c.x + 0.85 * p.s, y0], 0.05 * p.s, tone, k, BOTH);
  });
}

/** An eclipse: a black disc, dark for real, in a burning ring. */
function eclipse(p: Painter, c: Pt, r: number, tone: Tone, secs: number, delay = 0) {
  p.paint(secs, (g, u) => {
    g.circle(c.x, c.y, r * p.s * easeOut(clamp01(u * 5))).fill({ color: 0x050308, alpha: 0.72 * env(u, 0.15, 0.4) });
  }, delay, true);
  p.paint(secs, (g, u, time) => {
    const k = env(u, 0.15, 0.4), R = r * p.s * easeOut(clamp01(u * 5));
    g.circle(c.x, c.y, R * 1.06).stroke({ width: 0.12 * p.s, color: tone[2], alpha: 0.3 * k }).circle(c.x, c.y, R).stroke({ width: Math.max(1.5, 0.03 * p.s), color: tone[0], alpha: 0.95 * k });
    for (let i = 0; i < 6; i++) ribbon(g, arc(c, R * (1.12 + 0.05 * (i % 2)), R * (1.12 + 0.05 * (i % 2)), time * 2 + i * 1.05, time * 2 + i * 1.05 + 0.7, 6), 0.05 * p.s, tone, 0.8 * k);
  }, delay);
}

export const DAWN_EPICS: Record<string, Signature> = {
  // STAR SHOWER: her hand gathers starlight, and a star comes down out of the
  // sky on every opponent in range — then a second — and flares in its eyes.
  dawn_star: epic({
    deliver(p, T) {
      p.gather(p.me, IVORY, { glyph: STAR, secs: T * 0.6, size: 0.09, n: 8 });
      p.each(p.foes, 0.03, (f, d) => p.fly({ x: f.x + 0.7 * p.s, y: f.y - 2 * p.s }, f, IVORY, { glyph: STAR, size: 0.2, tail: 0.6, spin: 7, delay: T * 0.55 - d, secs: T * 0.45 + d }));
    },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.26 });
        p.burst(f, IVORY, { k: 0.8 * f.k, delay: d, spikes: 0, n: 8 });
        p.fall(f, GOLD, { glyph: STAR, n: 2, size: 0.13, h: 1.3, slant: 0.45, delay: d + 0.04, every: 0.08 });
        p.glint(f, IVORY, { r: 0.75, delay: d + 0.22, secs: 0.45 });
      });
    },
  }),
  // DAYBREAK: the sun comes up over his square, and its light reaches every
  // ally in turn: warmth lifting off each, and the round's new speed.
  dawn_solstice: epic({
    shake: 0.2,
    land(p) {
      p.dim(p.me, { r: 0.62, a: 0.3, secs: 0.9 });
      sunrise(p, p.me, 0.36, GOLD, 0.9);
      p.glint({ x: p.me.x, y: p.me.y - 0.06 * p.s }, AZURE, { r: 0.4, delay: 0.3 });
      p.each(p.aided, 0.05, (f, d) => {
        p.glow(f, 1, GOLD[2], 0.3, 0.6, 0.18 + d);
        p.rise(f, GOLD, { n: 5, size: 0.055, delay: 0.18 + d, secs: 0.65 });
        p.chevrons(f, AZURE, { n: 2, delay: 0.26 + d, secs: 0.5 });
      });
    },
  }),
  // BATTLE MAIDEN: wings of light open at her back; a feather goes to each
  // ally she lifts, mends it, and leaves a raised blade of light over it.
  dawn_amble: epic({
    shake: 0.2,
    land(p) {
      wings(p, p.me, IVORY, 0.8);
      p.each(p.friends.length ? p.friends : [p.me], 0.05, (f, d) => {
        if (dist(f, p.me) > 2) p.fly(p.me, f, IVORY, { glyph: FEATHER, size: 0.17, bow: 0.18, delay: 0.1 + d, secs: 0.24, ease: smooth, tailW: 0.05 });
        p.glow(f, 0.9, IVORY[2], 0.35, 0.45, 0.32 + d);
        p.rise(f, IVORY, { glyph: PLUS, n: 3, size: 0.08, delay: 0.32 + d, secs: 0.5 });
        p.paint(0.5, (g, u) => SPEAR(g, f.x, f.y + (0.3 - 0.35 * easeOut(clamp01(u * 2.5))) * p.s, UP, 0.38 * p.s, GOLD, env(u, 0.15, 0.4), 0), 0.38 + d);
      });
    },
  }),
  // LIGHT SHIELD: one great sun-bossed shield, set down in front of an ally.
  dawn_veil: epic({
    shake: 0.4,
    land(p) {
      const f = p.friends[0] ?? p.aided[0] ?? p.me;
      p.dim(f, { a: 0.3 });
      p.beam(p.me, f, GOLD, { w: 0.05, secs: 0.3 });
      p.plate(f, GOLD, { shape: KITE, r: 0.46, mark: SUN, secs: 0.85, delay: 0.08 });
      p.ring(f, GOLD, { r0: 0.3, r1: 0.62, sq: 0.3, delay: 0.3 });
      p.spray({ x: f.x, y: f.y + 0.42 * p.s }, GOLD, { n: 10, dir: UP, fan: 1.2, v: 1.4, delay: 0.28, g: 4 });
    },
  }),
  // FLASH RAY STRIKE: the sabre is a hair of light, and then it is a ray
  // through the target and out the other side.
  dawn_lazor: epic({
    lunge: false,
    deliver(p, T) {
      const a = p.ahead + 0.5;
      p.paint(T * 0.8, (g, u) => ribbon(g, [p.me.x, p.me.y, ...Object.values(polar(p.me, a - 1.1 * u, 0.5 * p.s * u)), ...Object.values(polar(p.me, a - 1.1 * u, 0.95 * p.s * u))], 0.07 * p.s, IVORY, 0.9, EVEN));
      p.foes.forEach((f) => p.beam(p.me, f, IVORY, { w: 0.05, delay: T * 0.8, secs: T * 0.2 + 0.05, draw: 0.75 }));
    },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        const a = Math.atan2(f.y - p.me.y, f.x - p.me.x), out = polar(f, a, 0.75 * p.s);
        p.dim(f, { a: 0.3 });
        p.beam(p.me, out, IVORY, { w: 0.17 * f.k, secs: 0.42, draw: 0.05, delay: d });
        p.spray(f, GOLD, { n: 18, dir: a, fan: 0.45, v: 4, delay: d });
        p.glint(f, IVORY, { r: 0.8, ang: a, secs: 0.45, delay: d });
        p.slash(f, GOLD, { ang: a + Math.PI / 2, len: 0.75, w: 0.09, bow: 0, delay: d + 0.08 });
      });
    },
  }),
  // HIGH NOON REVOLVER: the sun goes black behind the gunfighter, every
  // opponent is in the sights, and seven rounds go into each.
  dawn_clipsey: epic({
    deliver(p, T) {
      eclipse(p, p.me, 0.3, GOLD, T + 0.3);
      p.each(p.foes, 0.04, (f, d) => p.aim(f, GOLD, { secs: T - d, delay: d }));
    },
    land(p) {
      p.each(p.foes, 0.03, (f, d) => {
        p.dim(f, { a: 0.24 });
        const a = Math.atan2(f.y - p.me.y, f.x - p.me.x), shots = p.foes.length > 4 ? 4 : 7;
        for (let i = 0; i < shots; i++) {
          const at = d + i * (0.42 / shots), to = { x: f.x + rand(-0.26, 0.26) * p.s, y: f.y + rand(-0.26, 0.26) * p.s };
          p.fly(polar(p.me, a + (i % 2 ? 0.7 : -0.7), 0.25 * p.s), to, GOLD, { size: 0.09, tail: 0.35, tailW: 0.045, secs: 0.07, delay: at, sparks: 0 });
          p.burst(to, GOLD, { k: 0.38, n: 3, spikes: 4, delay: at + 0.07 });
        }
      });
    },
  }),
  // SUNLIGHT STRIKE: a dragon-slayer's blade of light stands the height of the
  // sky over the target, and comes straight down.
  dawn_drakonbane: epic({
    shake: 1.3,
    deliver(p, T) {
      p.gather(p.me, GOLD, { secs: T * 0.6, glyph: ORB, n: 8 });
      p.each(p.foes, 0, (f) => p.paint(T, (g, u) => {
        const y = f.y - (1.25 - 0.85 * easeIn(span(u, 0.7, 1))) * p.s;
        sword(g, { x: f.x, y }, Math.PI / 2, 0.75 * p.s * easeOut(clamp01(u * 2)), GOLD, Math.min(1, u * 3));
      }));
    },
    land(p) {
      p.each(p.foes, 0.03, (f, d) => {
        p.dim(f, { a: 0.36, r: 0.55 });
        p.beam({ x: f.x, y: f.y - 1.5 * p.s }, { x: f.x, y: f.y + 0.42 * p.s }, GOLD, { w: 0.24, secs: 0.45, draw: 0.08, delay: d });
        p.cracks({ x: f.x, y: f.y + 0.35 * p.s }, GOLD, { n: 5, r: 0.6, delay: d + 0.03 });
        p.burst(f, GOLD, { k: 1.2 * f.k, dir: UP, fan: 1.3, n: 16, delay: d, g: 6 });
      });
      if (p.foes.some((f) => f.dead)) p.plate(p.end, GOLD, { r: 0.36, delay: 0.25, secs: 0.6, mark: SUN });
    },
  }),
  // SUNSWORD BLASTING STRIKE: a sweep of the sword throws its whole arc of
  // light across the board. It costs him: a mote of his own burns off.
  dawn_radiance: epic({
    shake: 1.1,
    lunge: false,
    deliver(p, T) {
      p.slash(p.me, EMBER, { ang: p.ahead + 1.9, len: 1.05, w: 0.14, secs: T * 0.75, bow: -0.3 });
      p.each(p.foes, 0, (f) => p.fly(p.me, f, GOLD, { glyph: CRESCENT, size: 0.4, tail: 0.22, tailW: 0.4, delay: T * 0.35, secs: T * 0.65, sparks: 24 }));
    },
    land(p) {
      p.rise(p.me, EMBER, { n: 3, size: 0.05, secs: 0.5 });
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.32 });
        p.slash(f, GOLD, { ang: -0.6, len: 1.15, w: 0.22, bow: 0.22, delay: d, secs: 0.42 });
        p.burst(f, GOLD, { k: 1.1 * f.k, delay: d + 0.03 });
        p.scatter(f, EMBER, { glyph: SUN, n: 6, size: 0.06, r: 0.75, delay: d + 0.05 });
      });
    },
  }),
  // SHIMMERING FEATHERROWS (Talent): three golden quills on three curves; and
  // the eagle is only a shimmer where it was.
  dawn_goldeneagle: talent({
    deliver(p, T) {
      p.foes.forEach((f, i) => p.fly(p.me, f, GOLD, { glyph: FEATHER, size: 0.24, bow: i % 2 ? 0.24 : -0.24, delay: T * 0.3, secs: T * 0.7, tailW: 0.06, ease: smooth }));
    },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.burst(f, GOLD, { k: 0.75 * f.k, n: 7, delay: d });
        p.scatter(f, GOLD, { glyph: FEATHER, n: 4, size: 0.13, r: 0.55, g: 0.35, secs: 0.6, delay: d });
      });
      p.puffs(p.end, IVORY, { n: 5, dy: -0.1, a: 0.24, secs: 0.6 });
      p.orbit(p.end, GOLD, { glyph: FEATHER, n: 3, size: 0.1, r: 0.35, r1: 0.6, secs: 0.6, trail: 0 });
    },
  }),
  // BATTLE CHARGE: two tusks of light and everything behind them, down the
  // column, through the first and into whoever was sheltering behind.
  dawn_warphant: epic({
    shake: 1.6,
    lunge: false,
    deliver(p, T) {
      const to = p.foes[0] ?? p.end;
      p.dash(p.me, mix(p.me, to, 0.8), GOLD, { n: 6, wide: 0.8, delay: T * 0.4, secs: T * 0.6 });
      p.paint(T, (g, u) => tusks(g, mix(p.me, to, 0.75 * easeIn(u)), p.ahead, 0.5 * p.s, IVORY, Math.min(1, u * 4)));
      p.puffs(p.me, GOLD, { n: 5, a: 0.2, dy: 0, secs: T });
    },
    land(p) {
      p.each(p.foes, 0.09, (f, d, i) => {
        const k = i ? 0.7 : 1.15;
        p.dim(f, { a: 0.3, delay: d });
        p.paint(0.35, (g, u) => tusks(g, polar(f, p.ahead, (0.05 + 0.3 * easeOut(u)) * p.s), p.ahead, 0.55 * k * p.s, IVORY, 1 - easeIn(u)), d);
        p.front(polar(f, p.ahead + Math.PI, 0.2 * p.s), p.ahead, GOLD, { wide: 1.05 * k, reach: 0.75, w: 0.16, delay: d, lines: i ? 1 : 2 });
        p.burst(f, GOLD, { k, dir: p.ahead, fan: 1, delay: d, n: 12 });
        if (!i) p.cracks(f, GOLD, { n: 6, r: 0.6, delay: d });
      });
    },
  }),
  // WAR CRY: a standard of light goes up, the shout rolls out in rings, and
  // each of the team takes heart from it.
  dawn_golde: epic({
    shake: 0.5,
    land(p) {
      p.dim(p.me, { a: 0.3, secs: 0.9 });
      p.paint(0.9, (g, u, time) => banner(g, p.me, p.s, easeOut(clamp01(u * 3)), time, env(u, 0.1, 0.3)));
      for (let i = 0; i < 3; i++) p.ring(p.me, GOLD, { r0: 0.35, r1: 1.5, secs: 0.6, delay: 0.1 + i * 0.1, w: 0.035 });
      p.plate(p.me, GOLD, { r: 0.4, secs: 0.6, delay: 0.25 });
      p.each(p.friends, 0.05, (f, d) => {
        p.chevrons(f, EMBER, { n: 2, r: 0.2, delay: 0.28 + d, secs: 0.5 });
        p.glow(f, 0.8, GOLD[2], 0.35, 0.4, 0.28 + d);
      });
    },
  }),
  // LACING KNOTS: golden cord from her hands to every bound opponent; the
  // loops go tight, and she pulls.
  dawn_ty: epic({
    deliver(p, T) {
      p.gather(p.me, GOLD, { secs: T * 0.4, n: 5 });
      p.foes.forEach((f) => { for (const o of [-1, 1]) p.lash(polar(p.me, p.ahead + o * 1.2, 0.25 * p.s), f, GOLD, { w: 0.04, bow: o * 0.22, wave: 0.05, delay: T * 0.25, secs: T * 0.75 + 0.12, out: 0.8, taper: EVEN }); });
    },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.32 });
        p.coils(f, GOLD, { n: 4, w: 0.05, r: 0.42, delay: d, secs: 0.72 });
        p.beam(f, p.me, GOLD, { w: 0.04, secs: 0.4, draw: 0.02, delay: d });
        // The pull: every loop bites at once.
        p.burst(f, IVORY, { k: f.k, n: 12, spikes: 8, delay: d + 0.3 });
        p.ring(f, GOLD, { r0: 0.6, r1: 0.25, secs: 0.25, delay: d + 0.16 });
      });
    },
  }),
  // ORBITAL SHOT: the arrow goes UP. A circle of stars is drawn over the
  // target, and closes; the arrow is still coming, next round.
  dawn_raya: epic({
    shake: 0.1,
    deliver(p, T) {
      p.gather(p.me, AZURE, { glyph: STAR, secs: T * 0.5, size: 0.07 });
      p.fly(p.me, { x: p.me.x, y: p.me.y - 3 * p.s }, IVORY, { glyph: ARROW, size: 0.32, tail: 0.5, delay: T * 0.45, secs: T * 0.55, tailW: 0.09 });
    },
    land(p) {
      p.glint({ x: p.mid.x, y: p.mid.y - 1.15 * p.s }, IVORY, { r: 0.35, secs: 0.8 });
      p.each(p.foes, 0.04, (f) => {
        p.dim(f, { a: 0.3, secs: 0.85 });
        p.sigil(f, AZURE, { r: 0.52, sides: 8, skip: 3, rings: 2, spokes: 8, spin: 0.8, secs: 0.85 });
        p.aim(f, GOLD, { r: 0.3, secs: 0.75, delay: 0.1 });
        p.paint(0.6, (g, u) => { for (let i = 0; i < 4; i++) { const y = f.y - (1.1 - ((i / 4 + u) % 1) * 0.8) * p.s; ribbon(g, [f.x, y, f.x, y + 0.06 * p.s, f.x, y + 0.14 * p.s], 0.03 * p.s, IVORY, 0.7 * env(u, 0.2, 0.3)); } }, 0.15);
      });
    },
  }),
  // BLINDING SUNRISE: her crown flares until nobody can look at it, and out of
  // the glare steps a guardian with its shield up.
  dawn_solara: epic({
    shake: 0.3,
    deliver(p, T) { p.gather(p.me, ROSE, { glyph: SUN, secs: T, n: 9, size: 0.07, r: 0.75, glow: 1 }); },
    land(p) {
      p.sigil(p.me, ROSE, { r: 0.4, sides: 0, rings: 2, spokes: 0, secs: 0.7 });
      p.glint(p.me, ROSE, { r: 1.15, secs: 0.6, thin: 0.05 });
      p.ring(p.me, GOLD, { r0: 0.3, r1: 1.9, secs: 0.55, w: 0.05 });
      p.each(p.foes, 0.03, (f, d) => p.paint(0.5, (g, u) => {
        // A bar of glare straight across its eyes.
        const k = env(u, 0.12, 0.6), y = f.y - 0.12 * p.s, w = 0.62 * p.s * easeOut(clamp01(u * 4));
        ribbon(g, [f.x - w, y, f.x - w / 2, y, f.x, y, f.x + w / 2, y, f.x + w, y], 0.2 * p.s * k, IVORY, k, BOTH);
      }, 0.1 + d));
      p.each(p.spawned, 0.05, (f, d) => {
        p.pillar(f, GOLD, { delay: 0.12 + d, secs: 0.6, w: 0.5 });
        p.plate(f, GOLD, { delay: 0.25 + d, secs: 0.65, r: 0.42, mark: SUN });
      });
    },
  }),
  // 100,000 DEGREES: nothing leaves her blade yet. It goes from gold to white
  // while the heat round her is drawn into it.
  dawn_ariel: epic({
    shake: 0.2,
    land(p) {
      const a = -0.65, hilt = polar(p.end, a + Math.PI, 0.5 * p.s);
      p.dim(p.end, { a: 0.34, r: 0.6, secs: 0.9 });
      for (let i = 0; i < 3; i++) p.ring(p.end, i ? EMBER : GOLD, { r0: 0.85, r1: 0.15, secs: 0.34, delay: i * 0.12, w: 0.03 });
      p.spray(p.end, EMBER, { n: 10, v: 0.8, g: -2, life: 0.6, size: 4, streak: false, r: 0.4 });
      p.paint(0.9, (g, u) => {
        const k = env(u, 0.1, 0.25), hot = span(u, 0.1, 0.6), l = p.s * (0.45 + 0.65 * easeOut(hot)), e = polar(hilt, a, l), w = (0.05 + 0.1 * hot) * p.s;
        ribbon(g, [hilt.x, hilt.y, (hilt.x + e.x) / 2, (hilt.y + e.y) / 2, e.x, e.y], w, hot > 0.6 ? IVORY : hot > 0.3 ? GOLD : EMBER, k, EVEN);
      });
      p.glint(polar(hilt, a, 1.08 * p.s), IVORY, { r: 0.55, delay: 0.5, secs: 0.4, ang: a });
    },
  }),
  // BURNING WATERFALL: two falls come down on each, one fire, one water
  // boiling, and wind round each other as they hit.
  dawn_sircrest: epic({
    deliver(p, T) {
      p.gather(polar(p.me, Math.PI, 0.32 * p.s), EMBER, { secs: T, n: 5, r: 0.4 });
      p.gather(polar(p.me, 0, 0.32 * p.s), AZURE, { secs: T, n: 5, r: 0.4, turn: -1.6 });
    },
    land(p) {
      p.each(p.foes, 0.035, (f, d) => {
        p.dim(f, { a: 0.3, delay: d });
        p.paint(0.62, (g, u, time) => {
          const h = easeOut(clamp01(u / 0.3)), k = env(u, 0.08, 0.4);
          for (const [side, tone] of [[-1, FALLS[0]], [1, FALLS[1]]] as const) {
            const pts: number[] = [];
            for (let i = 0; i <= 12; i++) { const v = (i / 12) * h; pts.push(f.x + side * Math.cos(v * 6 - time * 9) * 0.17 * p.s, f.y + (-1.15 + 1.5 * v) * p.s); }
            ribbon(g, pts, 0.15 * p.s, tone, 0.9 * k, EVEN);
          }
        }, d);
        p.spray({ x: f.x, y: f.y + 0.3 * p.s }, EMBER, { n: 7, dir: Math.PI + 0.6, fan: 0.6, v: 1.8, g: 4, delay: d + 0.16 });
        p.spray({ x: f.x, y: f.y + 0.3 * p.s }, AZURE, { n: 7, dir: -0.6, fan: 0.6, v: 1.8, g: 5, delay: d + 0.16, streak: false });
        p.puffs({ x: f.x, y: f.y + 0.2 * p.s }, IVORY, { n: 4, r: 0.3, size: 0.16, dy: -0.5, a: 0.24, delay: d + 0.2, secs: 0.6 });
      });
    },
  }),
  // MENDING HORN: one spiralled note off the horn, and a halo comes down over
  // every ally, head to foot, and takes the bad with it.
  dawn_halo: epic({
    shake: 0,
    land(p) {
      p.swirl(p.me, IVORY, { arms: 2, turns: 1.2, r0: 0.05, r1: 0.7, w: 0.07, secs: 0.6 });
      p.each(p.aided.length ? p.aided : [p.me], 0.05, (f, d) => {
        p.glow(f, 1, IVORY[2], 0.3, 0.6, 0.2 + d);
        p.paint(0.6, (g, u) => {
          const y = f.y + (-0.62 + 1.0 * smooth(u)) * p.s, k = env(u, 0.15, 0.2), R = (0.3 + 0.14 * Math.sin(Math.PI * u)) * p.s;
          ribbon(g, arc({ x: f.x, y }, R, R * 0.32, 0, TAU, 20), 0.07 * p.s, GOLD, k, () => 1);
          // The light it has passed through, left standing above it.
          g.poly([f.x - R, y, f.x + R, y, f.x + R * 0.8, f.y - 0.62 * p.s, f.x - R * 0.8, f.y - 0.62 * p.s], true).fill({ color: IVORY[2], alpha: 0.14 * k });
        }, 0.15 + d);
        p.rise(f, IVORY, { glyph: PLUS, n: 3, size: 0.075, delay: 0.4 + d, secs: 0.45 });
      });
    },
  }),
  // TOTAL ECLIPSE: the light goes out over the two nearest, and the only thing
  // left to see is the edge of the blade.
  dawn_sunspot: epic({
    shake: 1,
    deliver(p, T) { p.each(p.foes, 0.04, (f, d) => { p.dash(p.me, f, GOLD, { n: 3, wide: 0.25, w: 0.04, delay: T * 0.5, secs: T * 0.5 }); eclipse(p, f, 0.34, GOLD, T + 0.25 - d, d); }); },
    land(p) {
      p.each(p.foes, 0.07, (f, d, i) => {
        p.slash(f, GOLD, { ang: i % 2 ? 0.7 : -0.7, len: 1.25, w: 0.12, bow: 0.1, delay: d, secs: 0.4 });
        p.ring(f, GOLD, { r0: 0.34, r1: 0.75, secs: 0.4, delay: d + 0.05, w: 0.06 });
        // The diamond ring as the light comes back.
        p.glint(polar(f, i % 2 ? 2.4 : -0.75, 0.34 * p.s), IVORY, { r: 0.55, delay: d + 0.12, secs: 0.42 });
        p.spray(f, GOLD, { n: 12, v: 3, delay: d + 0.05 });
      });
    },
  }),
  // STARFALL (Talent): one far star, dropped; where it lands it throws two
  // jets, the way a quasar does.
  dawn_quasar: talent({
    lunge: false,
    deliver(p, T) { p.each(p.foes, 0, (f) => p.fly({ x: f.x - 1.1 * p.s, y: f.y - 2.8 * p.s }, f, IVORY, { glyph: STAR, size: 0.26, tail: 0.75, tailW: 0.14, delay: T * 0.3, secs: T * 0.7, spin: 5, sparks: 26 })); },
    land(p) {
      p.each(p.foes, 0.04, (f, d) => {
        p.dim(f, { a: 0.36 });
        p.burst(f, IVORY, { k: 0.95, delay: d, spikes: 0 });
        for (const o of [0, Math.PI]) p.beam(f, polar(f, -0.9 + o, 0.95 * p.s), AZURE, { w: 0.13, secs: 0.5, delay: d + 0.04, taper: (u) => 1 - 0.8 * u });
        p.paint(0.55, (g, u) => ribbon(g, arc(f, 0.42 * p.s, 0.14 * p.s, 0.68 + 4 * u, 0.68 + 4 * u + TAU * 0.85, 18), 0.07 * p.s, GOLD, env(u, 0.1, 0.5), HEAD), d + 0.04);
      });
    },
  }),
  // SOLAR POUNCE: out of the sun onto one, claws first — and off it, without
  // touching the ground, onto the next.
  dawn_meridian: epic({
    shake: 1.2,
    lunge: false,
    deliver(p, T) {
      const f = p.foes[0] ?? p.end;
      p.paint(T, (g, u) => { const h = easeIn(span(u, 0.25, 1)); if (h > 0.02) ribbon(g, curve(p.me, f, 0.2, Math.max(0, h - 0.45), h), 0.3 * p.s, GOLD, 0.85, HEAD); });
      p.glow(p.me, 0.9, GOLD[2], 0.4, T);
    },
    land(p) {
      const a = p.foes[0], b = p.foes[1] ?? a;
      if (!a) return;
      p.dim(a, { a: 0.3 });
      p.claws(a, GOLD, { n: 4, ang: 1.05, len: 0.95 });
      p.burst(a, GOLD, { k: a.k, n: 10 });
      if (b !== a) p.paint(0.2, (g, u) => ribbon(g, curve(a, b, -0.22, Math.max(0, easeOut(u) - 0.5), easeOut(u)), 0.22 * p.s, GOLD, 1 - 0.5 * u, HEAD), 0.16);
      p.dim(b, { a: 0.3, delay: 0.3 });
      p.claws(b, GOLD, { n: 4, ang: 2.1, len: 0.95, delay: 0.32 });
      p.burst(b, GOLD, { k: b.k, n: 10, delay: 0.33 });
      if (p.foes.some((f) => f.dead)) p.rise(p.end, IVORY, { glyph: PLUS, n: 3, delay: 0.4, secs: 0.5 });
    },
  }),
};

/** A pair of wings opening: long feathers of light fanned from the shoulders. */
function wings(p: Painter, c: Pt, tone: Tone, secs: number) {
  p.paint(secs, (g, u) => {
    const open = easeOut(clamp01(u / 0.4)), k = env(u, 0.12, 0.35);
    for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
      const a = UP + side * (0.25 + open * (0.35 + i * 0.27)), l = (0.85 - i * 0.085) * p.s, root = { x: c.x + side * 0.08 * p.s, y: c.y + 0.05 * p.s };
      ribbon(g, curve(root, polar(root, a, l), side * 0.12, 0, 1, 8), 0.1 * p.s, tone, 0.7 * k, (v) => Math.sin(Math.PI * Math.min(1, v * 0.85 + 0.12)));
    }
  });
}
/** A great-sword of light, point along `ang`, its guard behind. */
function sword(g: Parameters<typeof ribbon>[0], c: Pt, ang: number, l: number, tone: Tone, a: number) {
  const tip = polar(c, ang, l * 0.6), hilt = polar(c, ang + Math.PI, l * 0.4), gd = polar(c, ang + Math.PI, l * 0.25);
  ribbon(g, [hilt.x, hilt.y, c.x, c.y, tip.x, tip.y], l * 0.13, tone, a, (u) => (u < 0.85 ? 1 : (1 - u) / 0.15));
  const e = polar(gd, ang + Math.PI / 2, l * 0.18), f = polar(gd, ang - Math.PI / 2, l * 0.18);
  ribbon(g, [e.x, e.y, gd.x, gd.y, f.x, f.y], l * 0.07, tone, a, EVEN);
}
/** Two tusks of light, sweeping in ahead of a charge. */
function tusks(g: Parameters<typeof ribbon>[0], c: Pt, ang: number, l: number, tone: Tone, a: number) {
  for (const side of [-1, 1]) {
    const root = polar(polar(c, ang + (side * Math.PI) / 2, l * 0.62), ang + Math.PI, l * 0.35), tip = polar(polar(c, ang + (side * Math.PI) / 2, l * 0.2), ang, l * 0.75);
    ribbon(g, curve(root, tip, side * -0.2), l * 0.24, tone, a, (u) => 1 - 0.92 * u);
  }
}
/** A standard: its pole, and its cloth streaming. */
function banner(g: Parameters<typeof ribbon>[0], c: Pt, s: number, up: number, time: number, a: number) {
  const x = c.x - 0.28 * s, foot = c.y + 0.42 * s, top = foot - 1.15 * s * up, n = 8, hi: number[] = [], lo: number[] = [];
  ribbon(g, [x, foot, x, (foot + top) / 2, x, top], 0.05 * s, GOLD, a, EVEN);
  for (let i = 0; i <= n; i++) {
    const f = i / n, w = Math.sin(f * 5 - time * 11) * 0.05 * s * f;
    hi.push(x + f * 0.72 * s * up, top + 0.04 * s + w);
    lo.unshift(x + f * 0.72 * s * up, top + (0.46 - 0.1 * f) * s * up + w);
  }
  const cloth: number[] = [...hi];
  for (let i = 0; i < lo.length; i += 2) cloth.push(lo[i], lo[i + 1]);
  g.poly(cloth, true).fill({ color: AZURE[2], alpha: 0.4 * a }).poly(cloth, true).stroke({ width: Math.max(1.2, 0.03 * s), color: GOLD[1], alpha: 0.95 * a });
  SUN(g, x + 0.34 * s * up, top + 0.24 * s * up, time, 0.13 * s, GOLD, a, 0);
}
