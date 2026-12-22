// Every ability on the cards added this pass must actually DO something when
// fired. Static checks catch a dead param or a missing handler; they cannot
// catch an ability that dispatches and then affects nothing — which is exactly
// how Storm Conduit shipped inert (talents only dispatched two handlers) and how
// Fallow's aura sat behind a crit roll it could almost never win.

import { describe, expect, it } from "vitest";
import { applyStatus, basicAttack, defeatCard, effectiveBasicHits } from "../combat";
import { getDef } from "../../data/cards";
import { advance, applyIntent } from "../phases";
import { canFireSpecial, canFireTalent, canMove, legalMoves, talentTargets } from "../rules";
import { boardCards, effectiveDmg, effectiveSp } from "../state";
import { atCleanup, giveHand, place, prepState, statusOf } from "./helpers";
import type { GameState } from "../types";

/** Park the battle so `active` is the card awaiting P1's input. */
function battleFor(s: GameState, active: string): GameState {
  s.phase = "battle";
  s.prep = null;
  s.battle = { queue: [active], index: 0, awaitingInput: active };
  return s;
}

describe("added cards: every ability fires", () => {
  it("Piranha's Chomp bites the two nearest enemies on arrival, wherever they stand, with BLEED", () => {
    // It used to bite what was in MELEE reach of the square it landed on — its
    // Home row — which is almost never anyone: 0.9 damage a game in the pre-beta
    // audit. Now the shoal finds the two nearest enemies on the whole board.
    const s = prepState();
    s.players.P1.gold = 6;
    const near = place(s, "dusk_gool", "P2", 2, 0, { curHp: 20, maxHp: 20, curShields: 0 });
    const next2 = place(s, "dusk_gool", "P2", 1, 1, { curHp: 20, maxHp: 20, curShields: 0 });
    const far = place(s, "dusk_vamp", "P2", 0, 3, { curHp: 20, maxHp: 20, curShields: 0 });
    const handId = giveHand(s, "P1", "aqua_piranha");
    const next = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 0 });
    expect(next.cards[near.instanceId].curHp).toBe(18); // two 1-DMG bites
    expect(statusOf(next.cards[near.instanceId], "BLEED")?.power).toBe(2);
    expect(next.cards[next2.instanceId].curHp, "out of melee reach, and bitten anyway").toBe(18);
    expect(next.cards[far.instanceId].curHp, "only the two nearest").toBe(20);
  });

  it("Jellyfish's Storm Conduit talent lands damage AND the PARALYZE", () => {
    const s = prepState();
    s.players.P1.magicPool = 0; // a Talent is free — this must not block it
    const jelly = place(s, "bolt_jellyfish", "P1", 2, 0);
    const foe = place(s, "dusk_gool", "P2", 1, 0, { curHp: 30, maxHp: 30, curShields: 0 });
    const next = applyIntent(battleFor(s, jelly.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "talent", targetId: foe.instanceId,
    });
    expect(next.cards[foe.instanceId].curHp).toBeLessThan(30);
    expect(statusOf(next.cards[foe.instanceId], "PARALYZE")?.duration).toBe(3);
  });

  it("Soaring Sun and Dragon's Blade actually tick their stacking buffs", () => {
    // Both ride roundTick.buffDmgEveryN, which only fires on a round divisible
    // by n — a card parked on the wrong round would look broken.
    const s = prepState();
    const eagle = place(s, "dawn_goldeneagle", "P1", 3, 0); // every 3 rounds: +1 DMG
    const sseerr = place(s, "pyro_sseerr", "P1", 3, 1); // every 2: +1 DMG, +1 SP
    place(s, "dusk_gool", "P2", 0, 0);
    const eDmg = effectiveDmg(s, s.cards[eagle.instanceId]);
    const sDmg = effectiveDmg(s, s.cards[sseerr.instanceId]);
    const sSp = effectiveSp(s, s.cards[sseerr.instanceId]);
    let g = s;
    for (let i = 0; i < 6; i++) g = advance(atCleanup(g)); // six rounds of ticks
    // 6 rounds → eagle gains on rounds divisible by 3, Emberclaw on even rounds.
    expect(effectiveDmg(g, g.cards[eagle.instanceId])).toBeGreaterThan(eDmg);
    expect(effectiveDmg(g, g.cards[sseerr.instanceId])).toBeGreaterThan(sDmg);
    expect(effectiveSp(g, g.cards[sseerr.instanceId])).toBeGreaterThan(sSp);
  });

  it("Vernal's Root Spring damages, ROOTs, and waters LEAF allies in one cast", () => {
    const s = prepState();
    s.players.P1.magicPool = 2;
    const sprinu = place(s, "leaf_sprinu", "P1", 2, 0);
    const hurtLeaf = place(s, "leaf_greegon", "P1", 2, 1, { curHp: 5, maxHp: 20 });
    const notLeaf = place(s, "bore_armadillo", "P1", 3, 0, { curHp: 5, maxHp: 20 });
    const foe = place(s, "dusk_gool", "P2", 1, 0, { curHp: 30, maxHp: 30, curShields: 0 });
    const next = applyIntent(battleFor(s, sprinu.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: foe.instanceId,
    });
    expect(next.cards[foe.instanceId].curHp).toBe(28); // 2 DMG (cut from 3x2 — see the card)
    expect(statusOf(next.cards[foe.instanceId], "ROOT")?.duration).toBe(2);
    expect(next.cards[hurtLeaf.instanceId].curHp).toBe(9); // +4, LEAF only
    expect(next.cards[notLeaf.instanceId].curHp).toBe(5); // BORE ally untouched
  });

  it("Wedded Wraith's Shadow Summon actually raises three Specters", () => {
    const s = prepState();
    s.players.P1.magicPool = 3;
    const wraith = place(s, "dusk_wedded_wraith", "P1", 2, 1);
    place(s, "dusk_gool", "P2", 0, 0);
    const next = applyIntent(battleFor(s, wraith.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: wraith.instanceId,
    });
    const risen = Object.values(next.cards).filter((c) => c.defId === "dusk_specter_tok");
    expect(risen).toHaveLength(3);
    for (const r of risen) expect(r.owner).toBe("P1");
  });

  it("Star's Raising Star blinds the board once, not every round", () => {
    const s = prepState();
    place(s, "dawn_star", "P1", 3, 0);
    const foe = place(s, "dusk_gool", "P2", 0, 0, { curHp: 40, maxHp: 40 });
    // First Cleanup: it fires.
    let g = advance(atCleanup(s));
    expect(statusOf(g.cards[foe.instanceId], "BLIND")?.duration).toBe(1);
    // Second: BLIND ticks off and is NOT reapplied. Before firstRoundOnly this
    // renewed every round, so the enemy board never saw a clear turn.
    g = advance(atCleanup(g));
    expect(statusOf(g.cards[foe.instanceId], "BLIND")).toBeUndefined();
    g = advance(atCleanup(g));
    expect(statusOf(g.cards[foe.instanceId], "BLIND")).toBeUndefined();
  });

  it("Tumbleweed's Roll Through crosses two spaces to reach its target", () => {
    // The point of the rewrite (owner, 2026-10-27): the roll is how it ARRIVES.
    // The old version struck whatever was already touching it and rolled on
    // afterwards, so the talent could never reach anything two spaces out —
    // which is the only range at which "roll at it" means anything.
    const s = prepState();
    const tw = place(s, "gale_tumbleweed", "P1", 3, 0, { autoMode: "manual" });
    const foe = place(s, "dusk_gool", "P2", 1, 0, { curHp: 40, maxHp: 40, curShields: 0 });
    const next = applyIntent(battleFor(s, tw.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "talent", targetId: foe.instanceId,
    });
    // It closed the gap, hit for 4, and the collision shoved the target back a
    // space — away from the tumbleweed, so toward its own home row.
    expect(next.cards[tw.instanceId].pos?.row, "it rode in").toBe(2);
    expect(next.cards[foe.instanceId].curHp).toBe(36);
    expect(next.cards[foe.instanceId].pos?.row, "blown back").toBe(0);
  });

  it("...and it is the charge that sets the reach, so three spaces is too far", () => {
    // `validSpecialTargets` reads `chargeFirst` + `charge` as melee reach. That
    // is what makes "an opponent within two spaces" the printed rule rather
    // than a comment, so it is pinned from the targeting side too.
    const s = prepState();
    const tw = place(s, "gale_tumbleweed", "P1", 3, 0, { autoMode: "manual" });
    const near = place(s, "dusk_gool", "P2", 1, 0, { curHp: 40, maxHp: 40, curShields: 0 });
    const far = place(s, "dusk_crow", "P2", 1, 3, { curHp: 40, maxHp: 40, curShields: 0 });
    const aimable = talentTargets(s, tw.instanceId).map((c) => c.instanceId);
    expect(aimable, "two spaces away").toContain(near.instanceId);
    expect(aimable, "further than it can roll").not.toContain(far.instanceId);
  });

  it("Roll Through needs something to roll AT now", () => {
    // It used to be exempt from the aim gate, because it printed "roll even
    // with nothing to hit" and `rollThrough` carried it forward regardless.
    // The charge replaced that: there is nothing to charge at on an empty
    // board, so the talent refuses instead of spending itself on nothing.
    const s = prepState();
    const tw = place(s, "gale_tumbleweed", "P1", 2, 0, { autoMode: "manual" });
    expect(canFireTalent(s, tw.instanceId).ok).toBe(false);
  });

  it("Tumbleweed's EVASION is real — a volley into it whiffs some hits", () => {
    const s = prepState();
    const weed = place(s, "gale_tumbleweed", "P1", 2, 0, { curHp: 99, maxHp: 99, curShields: 0 });
    const shooter = place(s, "dusk_gool", "P2", 1, 0);
    let dodged = 0;
    for (let i = 0; i < 40; i++) {
      const r = basicAttack(s, shooter.instanceId, weed.instanceId);
      dodged += r?.dodgedHits ?? 0;
      s.cards[weed.instanceId].curHp = 99; // keep it alive for the sample
    }
    expect(dodged).toBeGreaterThan(0); // ~50% expected; any dodge proves it's wired
  });
});

describe("wave 1: Crystal Sabor, Dynamo, Lumberjack, Bootlegger", () => {
  it("Crystal Sabor's War Mount arrives armoured and mauls at melee range", () => {
    const s = prepState();
    s.players.P1.gold = 9;
    const near = place(s, "dusk_gool", "P2", 2, 0, { curHp: 60, maxHp: 60, curShields: 0 });
    const handId = giveHand(s, "P1", "bore_rohojohn");
    const next = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 0 });
    const roho = boardCards(next, "P1").find((c) => c.defId === "bore_rohojohn")!;
    expect(roho.curShields).toBe(6); // War Mount +3, plus BORE's Exostone aura +3
    basicAttack(next, roho.instanceId, near.instanceId);
    // 7 printed + 4 War Mount, because the target is adjacent.
    expect(60 - next.cards[near.instanceId].curHp).toBe(11);
  });

  it("...but the mount bonus needs the target BESIDE it, not just in range", () => {
    const s = prepState();
    const roho = place(s, "bore_rohojohn", "P1", 3, 0, { autoMode: "manual" });
    const far = place(s, "dusk_gool", "P2", 1, 0, { curHp: 60, maxHp: 60, curShields: 0 });
    basicAttack(s, roho.instanceId, far.instanceId);
    expect(60 - s.cards[far.instanceId].curHp).toBe(7); // printed only
  });

  it("Sabor Pounce lands 10, STUNS, and leaves BLEED 3 behind", () => {
    const s = prepState();
    s.players.P1.magicPool = 6;
    const roho = place(s, "bore_rohojohn", "P1", 2, 1, { autoMode: "manual" });
    const prey = place(s, "dusk_gool", "P2", 1, 1, { curHp: 60, maxHp: 60, curShields: 0 });
    const next = applyIntent(battleFor(s, roho.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: prey.instanceId,
    });
    expect(60 - next.cards[prey.instanceId].curHp).toBe(10);
    // BOTH, and the BLEED with its size on it — a DOT whose power did not
    // survive the swap would look identical to one that did from the duration
    // alone, which is the half the rider slot cannot carry (see the card).
    const bleed = statusOf(next.cards[prey.instanceId], "BLEED");
    expect(bleed?.power, "BLEED must land at 3, not at 0").toBe(3);
    expect(bleed?.duration).toBe(2);
    expect(statusOf(next.cards[prey.instanceId], "STUN")?.duration).toBe(2);
    // ...and the SLEEP it replaced is gone, not merely joined.
    expect(statusOf(next.cards[prey.instanceId], "SLEEP")).toBeUndefined();
  });

  it("Dynamo fires its Special on summon: marks the clean, deepens the held", () => {
    const s = prepState();
    s.players.P1.gold = 9;
    const held = place(s, "dusk_gool", "P2", 2, 0, { curHp: 60, maxHp: 60 });
    const clean = place(s, "dusk_vamp", "P2", 2, 1, { curHp: 60, maxHp: 60 });
    applyStatus(s, held, "PARALYZE", 1, 0, "BOLT");
    const handId = giveHand(s, "P1", "bolt_shoksa");
    const next = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 0 });
    expect(statusOf(next.cards[held.instanceId], "PARALYZE")?.duration).toBe(2); // 1 -> 2
    expect(statusOf(next.cards[clean.instanceId], "ELECTRIFIED")).toBeDefined();
    expect(statusOf(next.cards[clean.instanceId], "PARALYZE")).toBeUndefined();
  });

  it("Dynamo discharges into what it marked at end of round", () => {
    const s = prepState();
    const shoksa = place(s, "bolt_shoksa", "P1", 2, 1, { autoMode: "manual" });
    const marked = place(s, "dusk_gool", "P2", 1, 1, { curHp: 60, maxHp: 60, curShields: 0 });
    const clean = place(s, "dusk_vamp", "P2", 1, 0, { curHp: 60, maxHp: 60, curShields: 0 });
    applyStatus(s, marked, "ELECTRIFIED", 3, 0, "BOLT");
    void shoksa;
    const next = advance(atCleanup(s));
    // Dynamo's own 2, and nothing else. Shoksa is ARC but an EPIC, and Discharge
    // is now the mythic/legendary half of the tribe only — so this measures
    // Dynamo cleanly instead of Dynamo plus a tribe hum, which is what it was
    // written to measure in the first place.
    expect(60 - next.cards[marked.instanceId].curHp).toBe(2);
    expect(next.cards[clean.instanceId].curHp, "unmarked — untouched").toBe(60);
  });

  it("Lumberjack fells straight down its OWN column, 3 slots deep", () => {
    // The tree used to fall sideways across the row directly ahead. It now drops
    // down the lane in front of it — and a forwardDepth corridor projects past
    // melee reach AND the Home-Slot rule, so it reaches from its own home row
    // all the way into the enemy summoning row.
    const s = prepState();
    s.players.P1.magicPool = 6;
    const jack = place(s, "leaf_lumberjack", "P1", 3, 1, { autoMode: "manual", curShields: 0 });
    const near = place(s, "dusk_gool", "P2", 2, 1, { curHp: 60, maxHp: 60, curShields: 9 });
    const mid = place(s, "dusk_vamp", "P2", 1, 1, { curHp: 60, maxHp: 60, curShields: 9 });
    const summonRow = place(s, "dusk_crow", "P2", 0, 1, { curHp: 60, maxHp: 60, curShields: 0 });
    const beside = place(s, "dusk_gool", "P2", 1, 0, { curHp: 60, maxHp: 60, curShields: 0 });
    const next = applyIntent(battleFor(s, jack.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: near.instanceId,
    });
    // All three slots in the lane, PEN straight through the 9 shields (Timberer 8).
    expect(60 - next.cards[near.instanceId].curHp).toBe(8);
    expect(60 - next.cards[mid.instanceId].curHp).toBe(8);
    expect(60 - next.cards[summonRow.instanceId].curHp).toBe(8); // landed in their home row
    expect(next.cards[beside.instanceId].curHp).toBe(60); // a lane over — untouched
    expect(next.cards[jack.instanceId].curShields).toBe(3);
  });

  it("...and the ROOT pins EVERY body in the lane, near and far alike", () => {
    // The trunk lands across the whole corridor, so everything it falls on is
    // pinned — this used to root only the nearest body (firstOnlyStatus).
    const s = prepState();
    s.players.P1.magicPool = 6;
    const jack = place(s, "leaf_lumberjack", "P1", 3, 1, { autoMode: "manual", curShields: 0 });
    const far = place(s, "dusk_crow", "P2", 0, 1, { curHp: 60, maxHp: 60 });
    const near = place(s, "dusk_gool", "P2", 2, 1, { curHp: 60, maxHp: 60 }); // placed LAST
    const next = applyIntent(battleFor(s, jack.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: near.instanceId,
    });
    expect(statusOf(next.cards[near.instanceId], "ROOT")?.duration).toBe(2);
    expect(statusOf(next.cards[far.instanceId], "ROOT")?.duration).toBe(2);
  });

  it("Bootlegger stomps on the crossing into enemy ground — once", () => {
    const s = prepState();
    s.prep = { priority: "P1", consecutivePasses: 0, movedThisTurn: false };
    const boot = place(s, "aqua_bootlegger", "P1", 2, 0); // own half (P1 home = 3)
    const foe = place(s, "dusk_gool", "P2", 0, 0, { curHp: 60, maxHp: 60, curShields: 0 });
    let n = applyIntent(s, { type: "MOVE", player: "P1", instanceId: boot.instanceId, to: { row: 1, col: 0 } });
    expect(60 - n.cards[foe.instanceId].curHp).toBe(3); // crossed → stomped
    // Shuffling around once already there must NOT stomp again.
    n.prep = { priority: "P1", consecutivePasses: 0, movedThisTurn: false };
    n = applyIntent(n, { type: "MOVE", player: "P1", instanceId: boot.instanceId, to: { row: 1, col: 1 } });
    expect(60 - n.cards[foe.instanceId].curHp).toBe(3); // still 3, not 6
  });
});

describe("wave 2: Zephyra, WarPhant, RIP, Scorch", () => {
  it("Zephyra's spiral ricochets through a cluster and shoves each one", () => {
    const s = prepState();
    s.players.P1.magicPool = 6;
    const wista = place(s, "gale_wista", "P1", 3, 1, { autoMode: "manual" });
    // A chain: each within 1 slot of the previous.
    const a = place(s, "dusk_gool", "P2", 2, 1, { curHp: 60, maxHp: 60, curShields: 0 });
    const b = place(s, "dusk_vamp", "P2", 1, 1, { curHp: 60, maxHp: 60, curShields: 0 });
    const lone = place(s, "dusk_crow", "P2", 0, 3, { curHp: 60, maxHp: 60, curShields: 0 });
    const next = applyIntent(battleFor(s, wista.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: a.instanceId,
    });
    expect(60 - next.cards[a.instanceId].curHp).toBe(4);
    expect(60 - next.cards[b.instanceId].curHp).toBe(4); // it leapt across
    expect(next.cards[lone.instanceId].curHp).toBe(60); // nothing within a slot of the chain
  });

  it("Wind Wake shoves on a plain basic too", () => {
    const s = prepState();
    const wista = place(s, "gale_wista", "P1", 2, 1, { autoMode: "manual" });
    const foe = place(s, "dusk_gool", "P2", 1, 1, { curHp: 60, maxHp: 60, curShields: 0 });
    basicAttack(s, wista.instanceId, foe.instanceId);
    expect(s.cards[foe.instanceId].pos!.row).toBe(0); // blown back toward its own home
  });

  it("Zephyra's basic is three hits of 2 (owner's call, from 2x4)", () => {
    const def = getDef("gale_wista");
    expect({ dmg: def.dmg, hits: def.hits }).toEqual({ dmg: 2, hits: 3 });
    // On its Home row, where no King-of-the-Hill hit is added on top.
    const s = prepState();
    const wista = place(s, "gale_wista", "P1", 3, 1);
    expect(effectiveBasicHits(s.cards[wista.instanceId], s)).toBe(3);
  });

  it("Liquark's Bloody Waters waits 3 rounds between casts, and says so", () => {
    const s = prepState();
    s.players.P1.magicPool = 6;
    const liq = place(s, "aqua_liquark", "P1", 2, 1, { autoMode: "manual" });
    const foe = place(s, "dusk_gool", "P2", 1, 1, { curHp: 60, maxHp: 60, curShields: 0 });
    const next = applyIntent(battleFor(s, liq.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: foe.instanceId,
    });
    expect(60 - next.cards[foe.instanceId].curHp, "it did cast").toBe(8);
    expect(next.cards[liq.instanceId].specialCooldown, "3, +1 for this round's Cleanup").toBe(4);
    expect(getDef("aqua_liquark").special!.text).toContain("3-round cooldown");
  });

  it("WarPhant arrives armoured, plates up crossing into the middle, once", () => {
    const s = prepState();
    s.players.P1.gold = 9;
    const handId = giveHand(s, "P1", "dawn_warphant");
    let n = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 1 });
    const phant = boardCards(n, "P1").find((c) => c.defId === "dawn_warphant")!;
    expect(phant.curShields).toBe(4); // War Ready on arrival
    n.prep = { priority: "P1", consecutivePasses: 0, movedThisTurn: false };
    n = applyIntent(n, { type: "MOVE", player: "P1", instanceId: phant.instanceId, to: { row: 2, col: 1 } });
    expect(n.cards[phant.instanceId].curShields).toBe(6); // crossed into a mid row
    // Shuffling WITHIN the middle must not farm it.
    n.prep = { priority: "P1", consecutivePasses: 0, movedThisTurn: false };
    n = applyIntent(n, { type: "MOVE", player: "P1", instanceId: phant.instanceId, to: { row: 2, col: 2 } });
    expect(n.cards[phant.instanceId].curShields).toBe(6);
  });

  it("WarPhant leaves a WarRider behind when it falls", () => {
    const s = prepState();
    const phant = place(s, "dawn_warphant", "P1", 2, 1, { curHp: 1, maxHp: 29, curShields: 0 });
    const killer = place(s, "dusk_gool", "P2", 1, 1);
    basicAttack(s, killer.instanceId, phant.instanceId);
    expect(s.cards[phant.instanceId]).toBeUndefined();
    const rider = Object.values(s.cards).filter((c) => c.defId === "dawn_warrider_tok");
    expect(rider).toHaveLength(1);
    expect(rider[0].owner).toBe("P1");
  });

  it("RIP winds the Dead Clock: a body a round, paid in HP", () => {
    const s = prepState();
    const rip = place(s, "dusk_rip", "P1", 3, 1, { curHp: 33, maxHp: 33 });
    place(s, "dusk_gool", "P2", 0, 0); // keep both sides alive
    const next = advance(atCleanup(s));
    expect(next.cards[rip.instanceId].curHp).toBe(30); // −3
    expect(Object.values(next.cards).filter((c) => c.defId === "dusk_zombie_husk").length).toBeGreaterThan(0);
  });

  it("the clock raises exactly ONE a round — not two", () => {
    // roundTick.spawn had a pre-existing generic handler as well as the
    // HP-charging one; both ran, and the clock quietly raised double.
    const s = prepState();
    s.players.P1.gold = 9;
    const handId = giveHand(s, "P1", "dusk_rip");
    let n = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 1 });
    place(n, "dusk_gool", "P2", 0, 0);
    const rip = boardCards(n, "P1").find((c) => c.defId === "dusk_rip")!.instanceId;
    const husks = (g: GameState) =>
      boardCards(g, "P1").filter((c) => c.defId === "dusk_zombie_husk").length;
    expect(husks(n)).toBe(1); // on summon
    n = advance(atCleanup(n));
    expect(husks(n)).toBe(2); // +1
    n = advance(atCleanup(n));
    expect(husks(n)).toBe(3); // +1
    // ...and now the leash bites. Three bodies stand, so the clock jams: no fourth
    // husk, and RIP stops paying HP for the privilege.
    const hpAtCap = n.cards[rip].curHp;
    n = advance(atCleanup(n));
    expect(husks(n)).toBe(3);
    expect(n.cards[rip].curHp).toBe(hpAtCap); // jammed clocks are free
    n = advance(atCleanup(n));
    expect(husks(n)).toBe(3); // and it stays there indefinitely
  });

  it("clearing husks is what restarts the clock", () => {
    // The whole point of the leash: the horde is a fixed-size problem you can
    // fight through, and RIP only raises more as you cut bodies down. Horde
    // shares the cap, so nothing overshoots it.
    const s = prepState();
    const rip = place(s, "dusk_rip", "P1", 3, 1, { curHp: 33, maxHp: 33 });
    place(s, "dusk_gool", "P2", 0, 0);
    const husks = (g: GameState) =>
      boardCards(g, "P1").filter((c) => c.defId === "dusk_zombie_husk");
    let n: GameState = s;
    for (let i = 0; i < 8; i++) n = advance(atCleanup(n));
    const capped = husks(n).length;
    expect(capped).toBe(3);
    const hpJammed = n.cards[rip.instanceId].curHp;
    n = advance(atCleanup(n));
    expect(husks(n).length).toBe(capped); // jammed: no new body...
    expect(n.cards[rip.instanceId].curHp).toBe(hpJammed); // ...and no HP spent
    // Cut the horde back under the leash — Reanimation means two kills a husk.
    while (husks(n).length >= 3) {
      const victim = husks(n)[0].instanceId;
      defeatCard(n, n.cards[victim], "test");
      if (n.cards[victim]) defeatCard(n, n.cards[victim], "test");
    }
    const room = husks(n).length;
    n = advance(atCleanup(n));
    expect(husks(n).length).toBeGreaterThan(room); // the clock winds again
    expect(n.cards[rip.instanceId].curHp).toBeLessThan(hpJammed); // and pays for it
  });

  it("every body it raises lands within 2 spaces of the grave", () => {
    // The horde is tethered to RIP: husks used to be placed anywhere open on the
    // board once the ring beside it filled, which scattered a free army.
    const s = prepState();
    const rip = place(s, "dusk_rip", "P1", 3, 1, { curHp: 33, maxHp: 33 });
    place(s, "dusk_gool", "P2", 0, 0);
    let n: GameState = s;
    for (let i = 0; i < 6; i++) n = advance(atCleanup(n));
    const husks = boardCards(n, "P1").filter((c) => c.defId === "dusk_zombie_husk");
    expect(husks.length).toBeGreaterThan(0);
    const home = n.cards[rip.instanceId].pos!;
    for (const h of husks) {
      const d = Math.max(Math.abs(h.pos!.row - home.row), Math.abs(h.pos!.col - home.col));
      expect(d, `husk at ${h.pos!.row},${h.pos!.col} is ${d} from RIP`).toBeLessThanOrEqual(2);
    }
  });

  it("Scorch sets the enemy home row alight on arrival", () => {
    const s = prepState();
    s.players.P1.gold = 6;
    const home = place(s, "dusk_gool", "P2", 0, 0, { curHp: 40, maxHp: 40 });
    const forward = place(s, "dusk_vamp", "P2", 1, 0, { curHp: 40, maxHp: 40 });
    const handId = giveHand(s, "P1", "pyro_scorch");
    const next = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 0 });
    expect(statusOf(next.cards[home.instanceId], "BURN")?.power).toBe(1);
    expect(statusOf(next.cards[forward.instanceId], "BURN")).toBeUndefined(); // home row only
  });

  it("Wildfire keeps that BURN alive while Scorch stands, and it doubles under Accelerator", () => {
    const s = prepState();
    s.players.P1.magicPool = 6;
    const scorch = place(s, "pyro_scorch", "P1", 3, 1, { autoMode: "manual" });
    const foe = place(s, "dusk_gool", "P2", 0, 0, { curHp: 60, maxHp: 60, curShields: 0 });
    applyStatus(s, foe, "BURN", 1, 2, "PYRO"); // 1 round left, 2 power
    let n = applyIntent(battleFor(s, scorch.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: scorch.instanceId,
    });
    n = advance(atCleanup(n));
    // Accelerator doubles it: 2 power -> 4 damage.
    expect(60 - n.cards[foe.instanceId].curHp).toBe(4);
    // Wildfire: the 1-round BURN expires, but the row is re-lit the same cleanup
    // while Scorch stands, so the target is still burning.
    expect(statusOf(n.cards[foe.instanceId], "BURN")).toBeDefined();
  });
});

describe("Scorch — Wildfire is a standing zone, not a one-shot", () => {
  it("lights the row even when it was EMPTY on arrival", () => {
    // The reported bug: enemies advance off their home row, so at the moment
    // Scorch lands there is often nobody standing in it — and the card did
    // nothing at all, then or ever.
    const s = prepState();
    s.players.P1.gold = 9;
    place(s, "dusk_gool", "P2", 1, 0, { curHp: 40, maxHp: 40 }); // forward, not home
    const handId = giveHand(s, "P1", "pyro_scorch");
    let n = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 0 });
    // Someone retreats into the burning row.
    const late = place(n, "dusk_vamp", "P2", 0, 2, { curHp: 40, maxHp: 40 });
    n = advance(atCleanup(n));
    expect(statusOf(n.cards[late.instanceId], "BURN")?.power).toBe(1);
  });

  it("catches a card SUMMONED into the row afterwards", () => {
    const s = prepState();
    s.players.P1.gold = 9;
    place(s, "dusk_gool", "P2", 1, 0, { curHp: 40, maxHp: 40 });
    const handId = giveHand(s, "P1", "pyro_scorch");
    let n = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 0 });
    n.prep = { priority: "P2", consecutivePasses: 0, movedThisTurn: false };
    n.players.P2.gold = 9;
    const h2 = giveHand(n, "P2", "dusk_vamp");
    n = applyIntent(n, { type: "SUMMON", player: "P2", handId: h2, col: 2 });
    const newcomer = boardCards(n, "P2").find((c) => c.defId === "dusk_vamp")!;
    n = advance(atCleanup(n));
    expect(statusOf(n.cards[newcomer.instanceId], "BURN")).toBeDefined();
  });

  it("only THEIR home row burns — the rest of the board is untouched", () => {
    const s = prepState();
    s.players.P1.gold = 9;
    const home = place(s, "dusk_gool", "P2", 0, 0, { curHp: 40, maxHp: 40 });
    const forward = place(s, "dusk_vamp", "P2", 1, 0, { curHp: 40, maxHp: 40 });
    const handId = giveHand(s, "P1", "pyro_scorch");
    let n = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 0 });
    n = advance(atCleanup(n));
    expect(statusOf(n.cards[home.instanceId], "BURN")).toBeDefined();
    expect(statusOf(n.cards[forward.instanceId], "BURN")).toBeUndefined();
  });

  it("the burn runs 3 rounds and then goes out — it is not permanent", () => {
    // Wildfire re-lights the row each round while Scorch stands, so anything
    // parked there is topped back up to 3. Kill Scorch and the ground stops
    // burning: the last application ticks down and expires.
    const s = prepState();
    const scorch = place(s, "pyro_scorch", "P1", 3, 1);
    const foe = place(s, "dusk_gool", "P2", 0, 0, { curHp: 400, maxHp: 400 });
    let n = advance(atCleanup(s));
    expect(statusOf(n.cards[foe.instanceId], "BURN")?.duration).toBe(3); // freshly lit
    n = advance(atCleanup(n));
    expect(statusOf(n.cards[foe.instanceId], "BURN")?.duration).toBe(3); // topped back up
    delete n.cards[scorch.instanceId]; // Scorch falls — the ground goes cold
    n = advance(atCleanup(n));
    expect(statusOf(n.cards[foe.instanceId], "BURN")?.duration).toBe(2); // now it ticks
    n = advance(atCleanup(n));
    n = advance(atCleanup(n));
    expect(statusOf(n.cards[foe.instanceId], "BURN")).toBeUndefined(); // burnt out
  });

  it("a card that LEAVES the row burns for the rest of its 3 rounds", () => {
    // The point of a real duration: walking out of the fire no longer clears it
    // instantly, but it does stop being topped up.
    const s = prepState();
    place(s, "pyro_scorch", "P1", 3, 1);
    const foe = place(s, "dusk_gool", "P2", 0, 0, { curHp: 400, maxHp: 400 });
    let n = advance(atCleanup(s));
    expect(statusOf(n.cards[foe.instanceId], "BURN")?.duration).toBe(3);
    n.cards[foe.instanceId].pos = { row: 2, col: 0 }; // steps off the burning row
    n = advance(atCleanup(n));
    expect(statusOf(n.cards[foe.instanceId], "BURN")?.duration).toBe(2); // ticking, not topped
  });
});

describe("RIP — Horde is free from the clock, paid for by hand", () => {
  /** Park the battle so RIP is awaiting input, then fire its Special. */
  function forceHorde(s: GameState, ripId: string) {
    return applyIntent(battleFor(s, ripId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: ripId,
    });
  }

  it("a MANUAL cast tears off 6 HP", () => {
    const s = prepState();
    const rip = place(s, "dusk_rip", "P1", 3, 1, { curHp: 33, maxHp: 33, autoMode: "manual" });
    place(s, "dusk_gool", "P2", 0, 0);
    const husks = (g: GameState) =>
      boardCards(g, "P1").filter((c) => c.defId === "dusk_zombie_husk").length;
    const before = husks(s);
    const n = forceHorde(s, rip.instanceId);
    expect(n.cards[rip.instanceId].curHp).toBe(27); // 33 − 6
    expect(husks(n)).toBe(before + 2); // and it still raised the bodies
  });

  it("...but the Dead Clock's own auto-fire stays free", () => {
    // The whole point of putting the cost on the manual path: the clock invokes
    // the handler directly, so its payout is not taxed. RIP pays only the 3 HP
    // per wind it always did — 4 winds = 12, never 12 + 6.
    const s = prepState();
    const rip = place(s, "dusk_rip", "P1", 3, 1, { curHp: 33, maxHp: 33 });
    place(s, "dusk_gool", "P2", 0, 0);
    let n: GameState = s;
    // The clock jams at 3 standing, so the fourth raise needs the board cleared
    // first — taken off directly, so Reanimation does not muddy the count.
    for (let i = 0; i < 3; i++) n = advance(atCleanup(n));
    for (const h of boardCards(n, "P1").filter((c) => c.defId === "dusk_zombie_husk")) delete n.cards[h.instanceId];
    n = advance(atCleanup(n)); // the fourth raise crosses the tally-4 trigger
    const husks = boardCards(n, "P1").filter((c) => c.defId === "dusk_zombie_husk").length;
    expect(husks).toBe(3); // the clock's 1 + Horde's 2
    expect(n.cards[rip.instanceId].curHp).toBe(33 - 4 * 3); // ONLY the 3-per-wind
  });

  it("Horde tops the husks up to 3, and is refused with 3 already standing", () => {
    // Owner, 2026-12-20: "rip is broken needs to be nerfed". Horde had no
    // ceiling, so it stacked on top of the clock's.
    const s = prepState();
    const rip = place(s, "dusk_rip", "P1", 3, 1, { curHp: 33, maxHp: 33, autoMode: "manual" });
    place(s, "dusk_gool", "P2", 0, 0);
    const husks = (g: GameState) =>
      boardCards(g, "P1").filter((c) => c.defId === "dusk_zombie_husk").length;
    place(s, "dusk_zombie_husk", "P1", 3, 0);
    place(s, "dusk_zombie_husk", "P1", 3, 2);
    expect(canFireSpecial(s, rip.instanceId).ok).toBe(true);
    expect(husks(forceHorde(s, rip.instanceId))).toBe(3); // 2 + 1, not 2 + 2
    place(s, "dusk_zombie_husk", "P1", 3, 3);
    expect(canFireSpecial(s, rip.instanceId)).toEqual({ ok: false, reason: "Horde is at full strength" });
  });

  it("RIP may spend its LAST 6 HP — and the husks land before it falls", () => {
    // The suicide play. Order is the whole point: pay, resolve, THEN die. If the
    // death settled first, spawnTokens would have no spawner position to place
    // bodies around and the trade would buy nothing.
    const s = prepState();
    const rip = place(s, "dusk_rip", "P1", 3, 1, { curHp: 4, maxHp: 33, autoMode: "manual" });
    place(s, "dusk_gool", "P2", 0, 0);
    const husks = (g: GameState) =>
      boardCards(g, "P1").filter((c) => c.defId === "dusk_zombie_husk").length;
    const before = husks(s);
    expect(canFireSpecial(s, rip.instanceId).ok).toBe(true); // allowed at lethal cost
    const n = forceHorde(s, rip.instanceId);
    expect(n.cards[rip.instanceId]).toBeUndefined(); // RIP is gone...
    expect(husks(n)).toBe(before + 2); // ...and its last two bodies are standing
  });

  it("The Deepest refuses the same trade — it does not opt in", () => {
    // selfHpLethal is per-Special on purpose: Drilling Quake costs 5 HP but a
    // 10-cost mythic deleting itself is a misclick, not a closing play.
    const s = prepState();
    s.players.P1.magicPool = 9;
    const deep = place(s, "bore_deepest", "P1", 3, 1, { curHp: 5, maxHp: 37, autoMode: "manual" });
    const foe = place(s, "dusk_gool", "P2", 1, 1, { curHp: 40, maxHp: 40 });
    expect(canFireSpecial(s, deep.instanceId).ok).toBe(false);
    // A point above the cost and it fires, surfacing at 1 HP.
    s.cards[deep.instanceId].curHp = 6;
    expect(canFireSpecial(s, deep.instanceId).ok).toBe(true);
    const n = applyIntent(battleFor(s, deep.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: foe.instanceId,
    });
    expect(n.cards[deep.instanceId].curHp).toBe(1);
  });

  it("The Deepest's quake still lands its full sinkhole after paying", () => {
    const s = prepState();
    s.players.P1.magicPool = 9;
    const deep = place(s, "bore_deepest", "P1", 3, 1, { curHp: 37, maxHp: 37, autoMode: "manual" });
    const foe = place(s, "dusk_gool", "P2", 1, 1, { curHp: 40, maxHp: 40, curShields: 0 });
    const n = applyIntent(battleFor(s, deep.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: foe.instanceId,
    });
    expect(n.cards[deep.instanceId].curHp).toBe(32); // 37 − 5
    expect(40 - n.cards[foe.instanceId].curHp).toBe(3); // the quake connected
    expect(statusOf(n.cards[foe.instanceId], "DOT")?.power).toBe(3);
    expect(statusOf(n.cards[deep.instanceId], "STEALTH")).toBeDefined(); // slipped under
  });
});

describe("WarPhant — Trample Through (Prep) and the reworked Battle Charge", () => {
  function armPrep(s: GameState) {
    s.prep = { priority: "P1", consecutivePasses: 0, movedThisTurn: false };
    return s;
  }
  function battleFor2(s: GameState, id: string) {
    s.phase = "battle"; s.prep = null;
    s.battle = { queue: [id], index: 0, awaitingInput: id };
    return s;
  }

  it("shoves a weaker adjacent enemy back and takes its slot", () => {
    const s = armPrep(prepState());
    const wp = place(s, "dawn_warphant", "P1", 2, 1);
    const weak = place(s, "dusk_gool", "P2", 1, 1, { curHp: 13, maxHp: 13 });
    const n = applyIntent(s, {
      type: "MOVE", player: "P1", instanceId: wp.instanceId, to: { row: 1, col: 1 },
    });
    expect(n.cards[wp.instanceId].pos).toEqual({ row: 1, col: 1 }); // took the square
    expect(n.cards[weak.instanceId].pos).toEqual({ row: 0, col: 1 }); // driven straight back
  });

  it("will not shove something with equal or greater max HP", () => {
    const s = armPrep(prepState());
    const wp = place(s, "dawn_warphant", "P1", 2, 1);
    const tough = place(s, "dusk_gool", "P2", 1, 1, { curHp: 99, maxHp: 99 });
    expect(canMove(s, "P1", wp.instanceId, { row: 1, col: 1 }).ok).toBe(false);
    void tough;
  });

  it("shoves ASIDE when the slot beyond is blocked or off the board", () => {
    // Was "will not shove". A victim with its back to a body — or to the wall —
    // is no longer safe: the straight square being unavailable now knocks it
    // sideways into any free square instead, preferring the one furthest from
    // the trampler. It refuses only when the victim is boxed in entirely.
    const s = armPrep(prepState());
    const wp = place(s, "dawn_warphant", "P1", 2, 1);
    place(s, "dusk_gool", "P2", 1, 1, { curHp: 13, maxHp: 13 });
    place(s, "dusk_vamp", "P2", 0, 1, { curHp: 13, maxHp: 13 }); // blocks the STRAIGHT shove
    expect(canMove(s, "P1", wp.instanceId, { row: 1, col: 1 }).ok).toBe(true);

    const edge = armPrep(prepState());
    const wp2 = place(edge, "dawn_warphant", "P1", 1, 1);
    place(edge, "dusk_gool", "P2", 0, 1, { curHp: 13, maxHp: 13 }); // its back is the wall
    expect(canMove(edge, "P1", wp2.instanceId, { row: 0, col: 1 }).ok).toBe(true);
  });

  it("only WarPhant does it — an ordinary card still cannot enter an occupied slot", () => {
    const s = armPrep(prepState());
    const grunt = place(s, "bore_clubber", "P1", 2, 1);
    place(s, "dusk_gool", "P2", 1, 1, { curHp: 13, maxHp: 13 });
    expect(canMove(s, "P1", grunt.instanceId, { row: 1, col: 1 }).ok).toBe(false);
  });

  it("Battle Charge: 10 to the first in the lane, 7 to those packed behind", () => {
    const s = prepState();
    s.players.P1.magicPool = 9;
    const wp = place(s, "dawn_warphant", "P1", 3, 1, { autoMode: "manual" });
    const first = place(s, "dusk_gool", "P2", 1, 1, { curHp: 99, maxHp: 99, curShields: 0 });
    const behind = place(s, "dusk_vamp", "P2", 0, 1, { curHp: 99, maxHp: 99, curShields: 0 });
    const n = applyIntent(battleFor2(s, wp.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: first.instanceId,
    });
    // 10 and 7, each +25% DAWN->DUSK.
    expect(99 - n.cards[first.instanceId].curHp).toBe(12);
    expect(99 - n.cards[behind.instanceId].curHp).toBe(8);
    expect(n.cards[wp.instanceId].pos).toEqual({ row: 2, col: 1 }); // rumbled forward
  });

  it("...and shoves the first one back when there is room behind it", () => {
    const s = prepState();
    s.players.P1.magicPool = 9;
    const wp = place(s, "dawn_warphant", "P1", 3, 1, { autoMode: "manual" });
    const first = place(s, "dusk_gool", "P2", 1, 1, { curHp: 99, maxHp: 99, curShields: 0 });
    const n = applyIntent(battleFor2(s, wp.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: first.instanceId,
    });
    expect(99 - n.cards[first.instanceId].curHp).toBe(12); // 10, +25% DAWN->DUSK
    expect(n.cards[first.instanceId].pos).toEqual({ row: 0, col: 1 }); // driven back
  });

  it("the chain stops at a GAP — it shunts a stack, not the whole column", () => {
    const s = prepState();
    s.players.P1.magicPool = 9;
    const wp = place(s, "dawn_warphant", "P1", 3, 1, { autoMode: "manual" });
    const first = place(s, "dusk_gool", "P2", 2, 1, { curHp: 99, maxHp: 99, curShields: 0 });
    const gapped = place(s, "dusk_vamp", "P2", 0, 1, { curHp: 99, maxHp: 99, curShields: 0 });
    const n = applyIntent(battleFor2(s, wp.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: first.instanceId,
    });
    expect(99 - n.cards[first.instanceId].curHp).toBe(12); // 10, +25% DAWN->DUSK
    expect(n.cards[gapped.instanceId].curHp).toBe(99); // a row 1 gap shields it
  });

  it("cards in OTHER columns are untouched", () => {
    const s = prepState();
    s.players.P1.magicPool = 9;
    const wp = place(s, "dawn_warphant", "P1", 3, 1, { autoMode: "manual" });
    const first = place(s, "dusk_gool", "P2", 1, 1, { curHp: 99, maxHp: 99, curShields: 0 });
    const aside = place(s, "dusk_vamp", "P2", 1, 2, { curHp: 99, maxHp: 99, curShields: 0 });
    const n = applyIntent(battleFor2(s, wp.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: first.instanceId,
    });
    expect(n.cards[aside.instanceId].curHp).toBe(99);
  });
});

describe("Trample Through is reachable through the normal move flow", () => {
  it("the victim's slot is a LEGAL MOVE, not a special action", () => {
    // The UI drives movement off legalMoves + canMove. If a shove did not appear
    // there it would be unreachable by hand however the click handler behaved —
    // which is the half of the bug the engine is responsible for.
    const s = prepState();
    s.prep = { priority: "P1", consecutivePasses: 0, movedThisTurn: false };
    const wp = place(s, "dawn_warphant", "P1", 2, 1);
    const weak = place(s, "dusk_gool", "P2", 1, 1, { curHp: 13, maxHp: 13 });
    const moves = legalMoves(s, "P1", wp.instanceId);
    expect(moves.some((p) => p.row === 1 && p.col === 1), "shove target not offered").toBe(true);
    // ...and a slot it CANNOT shove into stays absent.
    const tough = place(s, "dusk_vamp", "P2", 2, 2, { curHp: 99, maxHp: 99 });
    expect(legalMoves(s, "P1", wp.instanceId).some((p) => p.row === 2 && p.col === 2)).toBe(false);
    void weak; void tough;
  });

  it("an ordinary card offers no occupied slot at all", () => {
    const s = prepState();
    s.prep = { priority: "P1", consecutivePasses: 0, movedThisTurn: false };
    const grunt = place(s, "bore_clubber", "P1", 2, 1);
    place(s, "dusk_gool", "P2", 1, 1, { curHp: 13, maxHp: 13 });
    expect(legalMoves(s, "P1", grunt.instanceId).some((p) => p.row === 1 && p.col === 1)).toBe(false);
  });
});

describe("Reaper's Death's Approach — ranged 7 DMG PEN", () => {
  it("hurls across the board and pierces shields for 7", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const reaper = place(s, "dusk_reaper", "P1", 3, 0, { autoMode: "manual" }); // back row
    const far = place(s, "dusk_gool", "P2", 1, 3, { curHp: 40, maxHp: 40, curShields: 5 }); // far + shielded
    const next = applyIntent(battleFor(s, reaper.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: far.instanceId,
    });
    expect(next.cards[far.instanceId].curHp).toBe(33); // 7 straight to HP…
    expect(next.cards[far.instanceId].curShields).toBe(5); // …PEN, so the shields are untouched
  });
});

describe("Vamp — two draining bites (1×2)", () => {
  it("lands 2 hits of 1 and DRAINs on both", () => {
    const s = prepState();
    const vamp = place(s, "dusk_vamp", "P1", 3, 0, { curHp: 3, maxHp: 6, curShields: 0 }); // home row, no mid bonus
    const prey = place(s, "gale_guan", "P2", 2, 0, { curHp: 40, maxHp: 40, curShields: 0 });
    basicAttack(s, vamp.instanceId, prey.instanceId);
    expect(40 - s.cards[prey.instanceId].curHp).toBe(2); // two 1-damage bites
    expect(s.cards[prey.instanceId].maxHp).toBeLessThan(40); // DRAIN rode both hits
  });
});
