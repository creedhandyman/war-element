// THE BATTLE LOG IN THE PLAYER'S WORDS (ui/log-words.ts): seat names become
// you / the enemy for a two-seat match with a known viewer, and nothing else.
import { describe, expect, it } from "vitest";
import { friendlyLine } from "../../ui/log-words";

const TWO = ["P1", "P2"] as const;

describe("friendlyLine", () => {
  it("names the cards' sides as you and the enemy", () => {
    expect(friendlyLine("Dart Frog (P1) waits.", "P1", TWO)).toBe("Dart Frog (you) waits.");
    expect(friendlyLine("Weeds (P2) hits Stingray (P1) for 2 (1 hit).", "P1", TWO))
      .toBe("Weeds (enemy) hits Stingray (you) for 2 (1 hit).");
  });

  it("follows the viewer's seat, not P1", () => {
    expect(friendlyLine("Weeds (P2) waits.", "P2", TWO)).toBe("Weeds (you) waits.");
    expect(friendlyLine("P1 passes.", "P2", TWO)).toBe("The enemy passes.");
  });

  it("says Gold, not summon, on the round's income line", () => {
    expect(friendlyLine("— Round 7: summon P1 +6 / P2 +4, magic +2. —", "P1", TWO))
      .toBe("— Round 7: Gold you +6, enemy +4 · Magic +2 —");
    expect(friendlyLine("— Round 7: summon P1 +6 / P2 +4, magic +2. —", "P2", TWO))
      .toBe("— Round 7: Gold you +4, enemy +6 · Magic +2 —");
  });

  it("rewrites the whole-seat sentences", () => {
    expect(friendlyLine("P1 passes.", "P1", TWO)).toBe("You pass.");
    expect(friendlyLine("P1 casts Pebble Toss.", "P1", TWO)).toBe("You cast Pebble Toss.");
    expect(friendlyLine("P2 WINS by capture!", "P1", TWO)).toBe("The enemy wins by capture!");
    expect(friendlyLine("Birch (P1) survives on P2's home slot 0 — permanently captured!", "P1", TWO))
      .toBe("Birch (you) survives on the enemy's home slot 0 — permanently captured!");
  });

  it("leaves hot seat and four-seat matches in seat names", () => {
    expect(friendlyLine("Dart Frog (P1) waits.", null, TWO)).toBe("Dart Frog (P1) waits.");
    expect(friendlyLine("Dart Frog (P1) waits.", "P1", ["P1", "P2", "P3", "P4"])).toBe("Dart Frog (P1) waits.");
  });

  it("does not touch a line with no seat in it", () => {
    expect(friendlyLine("— Deployment complete. —", "P1", TWO)).toBe("— Deployment complete. —");
  });
});
