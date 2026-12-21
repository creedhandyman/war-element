// Who a basic attack hits — value, not lowest HP (target-value.ts).
//
// Owner, 2026-12-18: "it will deal 13 damage to something that has 1 HP instead
// of saving that for a card that has more HP to get rid of". Each case below
// pairs the board that used to go wrong with the nearest board where the old
// answer is still the right one.

import { describe, expect, it } from "vitest";
import { chooseBattleAction } from "../ai";
import { effectiveBasicHits } from "../combat";
import { distributeBasicHits } from "../phases";
import { effectiveDmg } from "../state";
import { validTargets } from "../rules";
import { bestBasicTarget, planBasicAttack } from "../target-value";
import { place, prepState } from "./helpers";
import type { CardInstance, GameState } from "../types";

/** Leaf Grizzly (12 DMG x1) facing a 1-HP Armadillo (cost 1, 1 DMG) and a
 *  Skelider (cost 8, 10 DMG) on `skeliderHp`. */
function bigSwing(skeliderHp: number) {
  const s = prepState();
  const grizzly = place(s, "leaf_grizzly", "P1", 2, 1);
  const token = place(s, "bore_armadillo", "P2", 1, 1, { curHp: 1, curShields: 0 });
  const big = place(s, "dusk_skelider", "P2", 1, 2, { curHp: skeliderHp, curShields: 0 });
  return { s, grizzly, token, big };
}

function battleQueue(s: GameState, ...cards: CardInstance[]) {
  s.phase = "battle";
  s.battle = { queue: cards.map((c) => c.instanceId), index: 0, awaitingInput: null };
}

describe("a single-hit basic takes the most valuable kill, not the cheapest", () => {
  it("12 DMG goes into the 11-HP Skelider, not the 1-HP Armadillo", () => {
    const { s, grizzly, token, big } = bigSwing(11);
    expect(validTargets(s, grizzly.instanceId).map((t) => t.instanceId).sort())
      .toEqual([token.instanceId, big.instanceId].sort());
    expect(bestBasicTarget(s, grizzly, [token, big]).instanceId).toBe(big.instanceId);
  });

  it("the auto-attack button picks the same (distributeBasicHits, one hit)", () => {
    const { s, grizzly, token, big } = bigSwing(11);
    expect(distributeBasicHits(s, grizzly, [token, big])).toEqual([big.instanceId]);
  });

  it("the AI picks the same", () => {
    const { s, grizzly, big } = bigSwing(11);
    s.players.P1.magicPool = 0; // no Special: the basic is what is under test
    expect(chooseBattleAction(s, grizzly.instanceId)).toEqual({ action: "basic", targetId: big.instanceId });
  });

  it("but a kill still beats chip damage when the kill is worth more", () => {
    // Dawn Flash: cost 1, but a 4-DMG Assassin. Killing it is worth more than
    // 12 of the 30 HP a Skelider has.
    const s = prepState();
    const grizzly = place(s, "leaf_grizzly", "P1", 2, 1);
    const flash = place(s, "dawn_flash", "P2", 1, 1, { curHp: 1, curShields: 0 });
    const big = place(s, "dusk_skelider", "P2", 1, 2, { curHp: 30, curShields: 0 });
    expect(bestBasicTarget(s, grizzly, [flash, big]).instanceId).toBe(flash.instanceId);
  });

  it("an invader on our Home row comes first, other things equal", () => {
    const s = prepState();
    const grizzly = place(s, "leaf_grizzly", "P1", 2, 1);
    const out = place(s, "dusk_skelider", "P2", 1, 1, { curHp: 30 });
    const invader = place(s, "dusk_skelider", "P2", 3, 1, { curHp: 30 }); // P1's Home row
    expect(bestBasicTarget(s, grizzly, [out, invader]).instanceId).toBe(invader.instanceId);
  });
});

describe("a kill a teammate later this round can make is left to it", () => {
  function setup() {
    const s = prepState();
    const grizzly = place(s, "leaf_grizzly", "P1", 2, 1);
    const crow = place(s, "dusk_crow", "P1", 2, 0); // 2 DMG, reaches (1,1)
    const flash = place(s, "dawn_flash", "P2", 1, 1, { curHp: 1, curShields: 0 });
    const big = place(s, "dusk_skelider", "P2", 1, 2, { curHp: 30, curShields: 0 });
    return { s, grizzly, crow, flash, big };
  }

  it("the Crow acts after the Grizzly: the Grizzly hits the Skelider", () => {
    const { s, grizzly, crow, flash, big } = setup();
    expect(validTargets(s, crow.instanceId).map((t) => t.instanceId)).toContain(flash.instanceId);
    battleQueue(s, grizzly, crow);
    expect(bestBasicTarget(s, grizzly, [flash, big]).instanceId).toBe(big.instanceId);
  });

  it("the Crow has already acted: the Grizzly takes the kill itself", () => {
    const { s, grizzly, crow, flash, big } = setup();
    battleQueue(s, crow, grizzly);
    s.battle!.index = 1;
    expect(bestBasicTarget(s, grizzly, [flash, big]).instanceId).toBe(flash.instanceId);
  });
});

describe("a multi-hit volley is planned by value", () => {
  // Leaf Alpha. Its hit count and per-hit damage are read off the engine
  // rather than the printed card, so the boards stay sized to the volley.
  function alphaBoard(bigHp: number) {
    const s = prepState();
    const alpha = place(s, "leaf_alpha", "P1", 2, 1);
    const flash = place(s, "dawn_flash", "P2", 1, 1, { curHp: 1, curShields: 0 });
    const big = place(s, "dusk_skelider", "P2", 1, 2, { curHp: bigHp, curShields: 0 });
    return { s, alpha, flash, big };
  }
  const probe = alphaBoard(1);
  const n = effectiveBasicHits(probe.alpha, probe.s);
  const d = effectiveDmg(probe.s, probe.alpha);

  it("every hit finishes the Skelider instead of one going into a 1-HP Flash", () => {
    // The old spread sent the first hit to the 1-HP body (lowest HP) and left
    // the Skelider one hit short.
    expect(n).toBeGreaterThan(1);
    const { s, alpha, flash, big } = alphaBoard(n * d);
    expect(distributeBasicHits(s, alpha, [flash, big])).toEqual(Array(n).fill(big.instanceId));
  });

  it("with a hit to spare it takes both", () => {
    const { s, alpha, flash, big } = alphaBoard((n - 1) * d);
    const plan = planBasicAttack(s, alpha, [flash, big]).hits;
    expect(plan.filter((id) => id === big.instanceId).length).toBe(n - 1);
    expect(plan.filter((id) => id === flash.instanceId).length).toBe(1);
  });

  it("nothing it can finish: every hit stays on one body, as one volley", () => {
    const { s, alpha } = alphaBoard(1);
    const a = place(s, "dusk_skelider", "P2", 1, 0, { curHp: 30, curShields: 0 });
    const b = place(s, "dusk_skelider", "P2", 0, 1, { curHp: 30, curShields: 0 });
    const plan = distributeBasicHits(s, alpha, [a, b]);
    expect(new Set(plan).size).toBe(1);
    expect(plan.length).toBe(n);
  });
});
