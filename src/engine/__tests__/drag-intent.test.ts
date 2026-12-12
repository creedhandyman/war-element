import { describe, expect, it } from "vitest";
import { applyIntent, legalMoves } from "..";
import { dragDropIntent } from "../../ui/drag-intent";
import { parsePos } from "../../ui/board-drag";
import { place, prepState } from "./helpers";

// Dragging a board card (owner, 2026-12-12: drag to move AND drag to attack).
// The drop must do exactly what the same tap would, and nothing a tap could not.

describe("drag to move (prep)", () => {
  it("a drop on a legal square is that MOVE, and the engine accepts it", () => {
    const s = prepState();
    const birch = place(s, "leaf_birch", "P1", 3, 1);
    const to = legalMoves(s, "P1", birch.instanceId)[0];
    const r = dragDropIntent(s, "P1", [3, 1], [to.row, to.col]);
    expect("intent" in r && r.intent).toEqual({ type: "MOVE", player: "P1", instanceId: birch.instanceId, to });
    const g = applyIntent(s, (r as { intent: Parameters<typeof applyIntent>[1] }).intent);
    expect(g.cards[birch.instanceId].pos).toEqual(to);
  });

  it("a drop on a square out of reach is refused with the move rule's reason", () => {
    const s = prepState();
    place(s, "leaf_birch", "P1", 3, 1);
    const r = dragDropIntent(s, "P1", [3, 1], [0, 3]);
    expect("reason" in r).toBe(true);
  });

  it("letting go where it started, or off the board, does nothing", () => {
    const s = prepState();
    place(s, "leaf_birch", "P1", 3, 1);
    expect(dragDropIntent(s, "P1", [3, 1], [3, 1])).toEqual({ back: true });
    expect(dragDropIntent(s, "P1", [3, 1], null)).toEqual({ back: true });
  });

  it("an enemy card cannot be dragged, and not on the opponent's turn", () => {
    const s = prepState(42, "P2");
    place(s, "leaf_birch", "P1", 3, 1);
    place(s, "leaf_birch", "P2", 0, 1);
    expect("reason" in dragDropIntent(s, "P1", [0, 1], [1, 1])).toBe(true);
    expect("reason" in dragDropIntent(s, "P1", [3, 1], [2, 1])).toBe(true);
  });
});

describe("drag to attack (battle)", () => {
  function battle() {
    const s = prepState();
    const birch = place(s, "leaf_birch", "P1", 2, 1);
    const near = place(s, "leaf_birch", "P2", 1, 1, { curHp: 30, maxHp: 30 });
    const far = place(s, "leaf_birch", "P2", 0, 3, { curHp: 30, maxHp: 30 });
    s.phase = "battle"; s.prep = null;
    s.battle = { queue: [birch.instanceId], index: 0, awaitingInput: birch.instanceId };
    return { s, birch, near, far };
  }

  it("a drop of the acting card on an enemy in reach is a basic attack on it", () => {
    const { s, near } = battle();
    const r = dragDropIntent(s, "P1", [2, 1], [1, 1]);
    expect("intent" in r && r.intent).toEqual({ type: "BATTLE_ACTION", player: "P1", action: "basic", targetIds: [near.instanceId] });
    const g = applyIntent(s, (r as { intent: Parameters<typeof applyIntent>[1] }).intent);
    expect(g.cards[near.instanceId].curHp).toBeLessThan(30);
  });

  it("a drop on an enemy out of reach, or on an empty square, is refused", () => {
    const { s } = battle();
    expect("reason" in dragDropIntent(s, "P1", [2, 1], [0, 3])).toBe(true);
    expect("reason" in dragDropIntent(s, "P1", [2, 1], [3, 3])).toBe(true);
  });

  it("a card that is not the one acting cannot attack by drag", () => {
    const { s } = battle();
    place(s, "leaf_birch", "P1", 2, 2);
    expect("reason" in dragDropIntent(s, "P1", [2, 2], [1, 1])).toBe(true);
  });
});

describe("parsePos reads a square's data-pos", () => {
  it("takes 'row,col' and nothing else", () => {
    expect(parsePos("2,3")).toEqual([2, 3]);
    expect(parsePos(undefined)).toBeNull();
    expect(parsePos("2")).toBeNull();
    expect(parsePos("a,b")).toBeNull();
  });
});
