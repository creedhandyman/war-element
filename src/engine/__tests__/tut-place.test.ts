import { describe, expect, it } from "vitest";
import { overlap, placeBanner, type Box, type Keep } from "../../ui/tut-place";

// A 375x812 phone, measured off the first tutorial battle (2026-12-11):
// ribbon 2-37, board 84-535 (four rows of squares), queue 540-558, battle log
// 565-589, hand 640-724, controls 730-800.
const VIEW_H = 812;
const X = 12;
const W = 351;
const row = (r: number): Box[] => [0, 1, 2, 3].map((c) => ({ x: 21 + c * 84, y: 89 + r * 111, w: 81, h: 108 }));
const LOG: Box = { x: 4, y: 565, w: 367, h: 24 };
const HAND: Box = { x: 8, y: 640, w: 352, h: 84 };
const phone = (cards: Box[] = []): Keep[] => [
  { box: { x: 4, y: 2, w: 367, h: 35 }, weight: 1 },
  ...[0, 1, 2, 3].flatMap((r) => row(r).map((box) => ({ box, weight: 1.5 }))),
  ...row(0).map((box) => ({ box, weight: 3 })),
  ...cards.map((box) => ({ box, weight: 6 })),
  { box: { x: 4, y: 540, w: 367, h: 18 }, weight: 2 },
  { box: LOG, weight: 5 },
  { box: HAND, weight: 5 },
  { box: { x: 4, y: 730, w: 367, h: 70 }, weight: 3 },
];
const at = (top: number, h: number): Box => ({ x: X, y: top, w: W, h });

describe("the tutorial line goes where it covers least (tester, 2026-12-11)", () => {
  it("never sits on the battle log or the hand when the target is a hand card", () => {
    // "Tap Birch." — the regression: placed above its target, the line landed
    // in the band between board and hand, on the battle log.
    const target: Box = { x: 150, y: 634, w: 70, h: 96 };
    const top = placeBanner({ x: X, w: W, h: 56, viewH: VIEW_H, keep: phone(), target, anchorY: 682 });
    const box = at(top, 56);
    expect(overlap(box, target)).toBe(0);
    expect(overlap(box, LOG)).toBe(0);
    expect(overlap(box, HAND)).toBe(0);
  });

  it("does not cover the enemy Home row when it can sit above the board", () => {
    const target: Box = { x: 100, y: 417, w: 93, h: 120 }; // a square on your Home row
    const top = placeBanner({ x: X, w: W, h: 56, viewH: VIEW_H, keep: phone(), target, anchorY: 477 });
    for (const sq of row(0)) expect(overlap(at(top, 56), sq)).toBe(0);
  });

  it("never covers the target, even when that means covering something else", () => {
    // The target is the enemy Home row and the line is too tall for the strip
    // above the board: it must go elsewhere, never onto the square.
    const target: Box = { x: 21, y: 83, w: 93, h: 120 };
    const top = placeBanner({ x: X, w: W, h: 110, viewH: VIEW_H, keep: phone(), target, anchorY: 143 });
    expect(overlap(at(top, 110), target)).toBe(0);
  });

  it("steps off a card on the board rather than an empty square", () => {
    // A tall line with only the board's middle to sit on: a card in row 1 sends
    // it to row 2.
    const keep = phone([row(1)[2]]);
    const target: Box = { x: 189, y: 89, w: 81, h: 108 };
    const top = placeBanner({ x: X, w: W, h: 100, viewH: VIEW_H, keep, target, anchorY: 143 });
    expect(overlap(at(top, 100), row(1)[2])).toBe(0);
    expect(overlap(at(top, 100), target)).toBe(0);
  });

  it("stays on screen", () => {
    const top = placeBanner({ x: X, w: W, h: 90, viewH: VIEW_H, keep: [], target: null, anchorY: 5000 });
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top + 90).toBeLessThanOrEqual(VIEW_H);
  });

  it("stays near its anchor when nothing is in the way", () => {
    const top = placeBanner({ x: X, w: W, h: 60, viewH: VIEW_H, keep: [], target: null, anchorY: 400 });
    expect(Math.abs(top + 30 - 400)).toBeLessThanOrEqual(4);
  });
});
