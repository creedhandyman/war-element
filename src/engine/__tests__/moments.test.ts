// FIRST-TIME TIPS (ui/moments.ts): each fires on the board change it names and
// on nothing else, quotes the game's own rule text, and stays one short line.
// States are the tutorial's deal (ui/tutorial.ts), edited to the situation.
import { describe, expect, it } from "vitest";
import { advance, applyIntent, homeRow, needsInput, type GameState } from "..";
import { createTutorialState, enemyStep } from "../../ui/tutorial";
import { momentTips } from "../../ui/moments";
import { STATUS_TEXT } from "../../ui/card-text";

const clone = (s: GameState): GameState => structuredClone(s);
const MY_HOME = homeRow("P1", 4);
const THEIR_HOME = homeRow("P2", 4);
const ids = (prev: GameState, next: GameState) => momentTips(prev, next, "P1").map((m) => m.id);

function deal(): GameState {
  let s = createTutorialState();
  for (let i = 0; i < 50 && needsInput(s) !== "P1"; i++) s = needsInput(s) === "P2" ? enemyStep(s)! : advance(s);
  return s;
}
/** P1's Birch on (3,1), the opening spent; P2's Grill on their home row. */
function board(): GameState {
  const s = deal();
  const birch = s.players.P1.hand.find((h) => h.defId === "leaf_birch")!;
  const next = applyIntent(s, { type: "SUMMON", player: "P1", handId: birch.handId, col: 1 });
  next.opening = undefined;
  return next;
}
const card = (s: GameState, defId: string) => Object.values(s.cards).find((c) => c.defId === defId && c.pos)!;

describe("momentTips", () => {
  it("says nothing when nothing new happened", () => {
    const s = board();
    expect(ids(s, clone(s))).toEqual([]);
  });

  it("m:enemy-home: an enemy steps onto my Home row, before the round ends", () => {
    const prev = board();
    const next = clone(prev);
    card(next, "pyro_bbq").pos = { row: MY_HOME, col: 3 };
    expect(ids(prev, next)).toContain("m:enemy-home");
    // Already standing there last step: not news.
    expect(ids(next, clone(next))).not.toContain("m:enemy-home");
    // On a square already lost: the struggle tip "captured" has said it.
    const lost = clone(next);
    lost.slots[MY_HOME][3].capturedBy = "P2";
    expect(ids(prev, lost)).not.toContain("m:enemy-home");
  });

  it("m:my-home and m:took: mine reaches their Home row, then takes a square", () => {
    const prev = board();
    const on = clone(prev);
    card(on, "leaf_birch").pos = { row: THEIR_HOME, col: 0 };
    const tips = momentTips(prev, on, "P1");
    expect(tips.map((m) => m.id)).toContain("m:my-home");
    expect(tips.find((m) => m.id === "m:my-home")!.text).toMatch(/^Birch /);
    const took = clone(on);
    took.slots[THEIR_HOME][0].capturedBy = "P1";
    expect(ids(on, took)).toContain("m:took");
  });

  it("no Home-row lines where the rule is off (Void Tower, Domination)", () => {
    const prev = board();
    const next = clone(prev);
    card(next, "pyro_bbq").pos = { row: MY_HOME, col: 3 };
    next.voidTower = { floor: 1 } as unknown as GameState["voidTower"];
    expect(ids(prev, next)).not.toContain("m:enemy-home");
  });

  it("m:status:<KIND>: quotes the rule text, once per kind, only for my cards", () => {
    const prev = board();
    const next = clone(prev);
    card(next, "leaf_birch").statuses.push({ kind: "BLEED", duration: 2, power: 1, source: "LEAF" });
    const tip = momentTips(prev, next, "P1").find((m) => m.id === "m:status:BLEED");
    expect(tip?.text).toContain(STATUS_TEXT.BLEED);
    // The enemy's card getting one is not mine to be told about.
    const theirs = clone(prev);
    card(theirs, "pyro_bbq").statuses.push({ kind: "BLEED", duration: 2, power: 1, source: "LEAF" });
    expect(ids(prev, theirs).some((id) => id.startsWith("m:status"))).toBe(false);
    // Still bleeding next step: not news.
    expect(ids(next, clone(next)).some((id) => id.startsWith("m:status"))).toBe(false);
  });

  it("m:battle: the step from Prep into Battle", () => {
    const prev = board();
    const next = clone(prev);
    next.phase = "battle";
    expect(ids(prev, next)).toContain("m:battle");
  });

  it("m:income: a new round with a card of mine on my Home row", () => {
    const prev = board();
    const next = clone(prev);
    next.round = prev.round + 1;
    expect(ids(prev, next)).toContain("m:income");
    const away = clone(next);
    card(away, "leaf_birch").pos = { row: 2, col: 1 };
    expect(ids(prev, away)).not.toContain("m:income");
  });

  it("m:field: names a standing Field and what it gives", () => {
    const prev = board();
    const next = clone(prev);
    next.fields = [{ owner: "P1", spellId: "leaf_lushfield", element: "LEAF",
      roundsLeft: 99, permanent: true, regen: 1 }];
    const tip = momentTips(prev, next, "P1").find((m) => m.id === "m:field");
    expect(tip?.text).toMatch(/LEAF cards on both sides: heal 1 HP each round\./);
  });

  it("nothing at game over", () => {
    const prev = board();
    const next = clone(prev);
    next.phase = "gameover";
    next.round = prev.round + 1;
    expect(ids(prev, next)).toEqual([]);
  });

  it("every line stays short", () => {
    const prev = board();
    const next = clone(prev);
    next.phase = "battle";
    next.round = prev.round + 1;
    card(next, "pyro_bbq").pos = { row: MY_HOME, col: 3 };
    card(next, "leaf_birch").statuses.push({ kind: "ROOT", duration: 1, power: 0, source: "LEAF" });
    for (const m of momentTips(prev, next, "P1")) expect(m.text.length, m.id).toBeLessThanOrEqual(160);
  });
});
