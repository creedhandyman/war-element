// The Flow Change menu covers the board, so it waits for the summon's own
// actions to be seen first (ui/flow-hold.ts). These hold the wait to what the
// step really did, through the real reducer.
import { describe, expect, it } from "vitest";
import { applyIntent } from "../phases";
import type { GameState } from "../types";
import { LANDING_MS, MAX_HOLD_MS, flowHoldMs, flowPromptKey } from "../../ui/flow-hold";
import { giveHand, place, prepState } from "./helpers";

function summon(defId: string, setup?: (s: GameState) => void): { before: GameState; after: GameState } {
  const s = prepState();
  s.humans = ["P1"];
  s.players.P1.gold = 30;
  setup?.(s);
  const handId = giveHand(s, "P1", defId);
  const after = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 1 });
  expect(after.pendingFlow, `${defId} opens the Flow prompt`).toBeTruthy();
  return { before: s, after };
}

describe("the Flow Change menu waits for the summon to be seen", () => {
  it("a card that only lands gets a short beat, whoever else is on the board", () => {
    const { before, after } = summon("aqua_vaporem", (s) => { place(s, "dusk_gool", "P2", 0, 3); });
    expect(flowHoldMs(before, after)).toBe(LANDING_MS);
  });

  it("a card that brings others with it lets them be seen", () => {
    // Kinguin arrives with two Guins.
    const { before, after } = summon("aqua_kinguin");
    expect(flowHoldMs(before, after)).toBeGreaterThan(LANDING_MS * 2);
  });

  it("a card that shoves the board as it lands gets longer", () => {
    // Firefighter's Hose Down: the action the menu used to hide.
    const { before, after } = summon("aqua_firefighter", (s) => {
      place(s, "leaf_oak", "P2", 2, 1, { curHp: 30, maxHp: 30 });
    });
    const moved = Object.values(before.cards).some((c) =>
      c.owner === "P2" && after.cards[c.instanceId]?.pos?.row !== c.pos?.row);
    expect(moved, "the summon really did shove it").toBe(true);
    expect(flowHoldMs(before, after)).toBeGreaterThan(LANDING_MS * 2);
  });

  it("waits longer for a volley, a kill counts, and it is always capped", () => {
    const { before, after } = summon("aqua_vaporem", (s) => { place(s, "dusk_gool", "P2", 0, 3); });
    const foe = Object.values(after.cards).find((c) => c.owner === "P2")!.instanceId;
    const hit = (n: number) => {
      const s = structuredClone(after);
      s.cards[foe].curHp -= 1;
      s.cards[foe].fxDmgSeq = (s.cards[foe].fxDmgSeq ?? 0) + 1;
      s.cards[foe].fxDmgHits = Array(n).fill(1);
      return flowHoldMs(before, s);
    };
    expect(hit(4)).toBeGreaterThan(hit(1));
    expect(hit(50)).toBe(MAX_HOLD_MS);
    const killed = structuredClone(after);
    delete killed.cards[foe];
    expect(flowHoldMs(before, killed)).toBeGreaterThan(LANDING_MS);
  });

  it("names each prompt once, and each Downpour round separately", () => {
    const { after } = summon("aqua_kinguin");
    expect(flowPromptKey(after)).toBe(after.pendingFlow);
    const r1 = { ...after, pendingFlowAll: true, round: 3 };
    const r2 = { ...after, pendingFlowAll: true, round: 4 };
    expect(flowPromptKey(r1)).not.toBe(flowPromptKey(r2));
    expect(flowPromptKey({ ...after, pendingFlow: null })).toBeNull();
  });
});
