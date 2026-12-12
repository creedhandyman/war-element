/** WHERE THE TUTORIAL'S LINE SITS — a pure function, so it can be tested
 *  without a DOM (`TutorialRail.tsx` measures, this decides).
 *
 *  Two fixed spots have both been wrong on a phone. Pinned to the top it
 *  covered the enemy's Home row, the row the first lesson is about (tester,
 *  2026-12-10). Placed beside its target it landed in the band between board
 *  and hand, over the battle log and sometimes the hand (tester, 2026-12-11).
 *  A 375px phone has no empty strip tall enough for the line, so no fixed rule
 *  can be right: the line goes wherever it covers the LEAST of what matters,
 *  weighted — the target itself never, cards on the board and the hand and log
 *  nearly never, an empty square or the phase ribbon if it must.
 */
export type Box = { x: number; y: number; w: number; h: number };
export type Keep = { box: Box; weight: number };

/** Covering the thing to tap is never worth it. */
export const TARGET_WEIGHT = 1000;
/** Per pixel of distance from the anchor, per pixel of the line's width: the
 *  tie-break that keeps the line near what it is talking about. Small on
 *  purpose — it must never outweigh covering something. */
const NEAR = 0.02;
const STEP = 4;
const MARGIN = 4;

export function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The `top` (px) for a line `w` x `h` at `x`, in a viewport `viewH` tall.
 *  `anchorY` is what it should stay near: the target's centre, or where it
 *  sat last while there is no target (so it does not wander between beats). */
export function placeBanner(o: {
  x: number;
  w: number;
  h: number;
  viewH: number;
  keep: readonly Keep[];
  target: Box | null;
  anchorY: number;
}): number {
  const lo = MARGIN;
  const hi = Math.max(lo, o.viewH - MARGIN - o.h);
  let best = lo;
  let bestCost = Infinity;
  for (let top = lo; top <= hi + STEP - 1; top += STEP) {
    const y = Math.min(top, hi);
    const box = { x: o.x, y, w: o.w, h: o.h };
    let cost = o.target ? overlap(box, o.target) * TARGET_WEIGHT : 0;
    for (const k of o.keep) cost += overlap(box, k.box) * k.weight;
    cost += Math.abs(y + o.h / 2 - o.anchorY) * o.w * NEAR;
    if (cost < bestCost) { bestCost = cost; best = y; }
  }
  return Math.round(best);
}
