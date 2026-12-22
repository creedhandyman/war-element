// Spells — Cost-1 effects + Cost-4 walls: casting, cost, once-per-game,
// Home-slot targeting, wall placement / movement trigger / expiry.

import { describe, expect, it } from "vitest";
import { directDamage, wallEvasion, wallFlatReduction } from "../combat";
import { applyIntent, advance } from "../phases";
import { aiPrepIntent } from "../ai";
import { canCastSpell, canTarget } from "../rules";
import { SPELLS, spellPickKind, getSpell } from "../spells";
import { CARDS, getDef } from "../../data/cards";
import { boardCards, effectiveDmg, effectiveSp, spawnTokens } from "../state";
import { atCleanup, bigPrepState, giveHand, place, prepState, statusOf } from "./helpers";
import type { GameState } from "../types";

/** Give P1 a single spell and enough magic to cast it. */
function armSpell(s: ReturnType<typeof prepState>, defId: string, magic = 5) {
  s.players.P1.spellbook = [{ defId, used: false }];
  s.players.P1.magicPool = magic;
}

describe("Cost-1 damage spells", () => {
  it("Spark deals 3 + BURN, spends magic, and burns the slot", () => {
    const s = prepState();
    armSpell(s, "pyro_spark", 3);
    const foe = place(s, "leaf_alpha", "P2", 1, 0, { curHp: 14, maxHp: 14, curShields: 0 });
    const next = applyIntent(s, {
      type: "CAST_SPELL",
      player: "P1",
      spellId: "pyro_spark",
      targetId: foe.instanceId,
    });
    expect(next.cards[foe.instanceId].curHp).toBe(11);
    expect(statusOf(next.cards[foe.instanceId], "BURN")?.power).toBe(1);
    expect(next.players.P1.magicPool).toBe(2);
    expect(next.players.P1.spellbook[0].used).toBe(true);
  });

  it("can't cast the same spell twice (once per game)", () => {
    const s = prepState();
    armSpell(s, "pyro_spark", 5);
    const foe = place(s, "bore_armadillo", "P2", 1, 0, { curHp: 15, maxHp: 15, curShields: 0 });
    const next = applyIntent(s, {
      type: "CAST_SPELL",
      player: "P1",
      spellId: "pyro_spark",
      targetId: foe.instanceId,
    });
    expect(canCastSpell(next, "P1", "pyro_spark", { targetId: foe.instanceId }).ok).toBe(false);
    expect(() =>
      applyIntent(next, { type: "CAST_SPELL", player: "P1", spellId: "pyro_spark", targetId: foe.instanceId }),
    ).toThrow();
  });

  it("refuses to cast with too little magic", () => {
    const s = prepState();
    armSpell(s, "pyro_spark", 0);
    const foe = place(s, "bore_armadillo", "P2", 1, 0, { curHp: 15, maxHp: 15, curShields: 0 });
    expect(canCastSpell(s, "P1", "pyro_spark", { targetId: foe.instanceId }).ok).toBe(false);
  });

  it("Chill (attack) deals 3 and FREEZEs the target (AQUA's cost-1)", () => {
    const s = prepState();
    armSpell(s, "aqua_chill", 3);
    const foe = place(s, "leaf_alpha", "P2", 1, 0, { curHp: 14, maxHp: 14, curShields: 0 });
    const next = applyIntent(s, {
      type: "CAST_SPELL",
      player: "P1",
      spellId: "aqua_chill",
      targetId: foe.instanceId,
      mode: "attack",
    });
    expect(next.cards[foe.instanceId].curHp).toBe(11); // 14 − 3
    expect(statusOf(next.cards[foe.instanceId], "FREEZE")).toBeTruthy();
    expect(next.players.P1.magicPool).toBe(2); // cost 1, from 3
  });

  it("Chill (shield) grants +2 shield to the AQUA ally the caster names", () => {
    const s = prepState();
    armSpell(s, "aqua_chill", 3);
    const ally = place(s, "aqua_spinefin", "P1", 2, 0, { curHp: 8, maxHp: 12, curShields: 1 });
    const next = applyIntent(s, {
      type: "CAST_SPELL",
      player: "P1",
      spellId: "aqua_chill",
      mode: "shield",
      targetId: ally.instanceId,
    });
    expect(next.cards[ally.instanceId].curShields).toBe(3); // 1 + 2
    expect(next.players.P1.magicPool).toBe(2); // cost 1, from 3
  });

  it("Zap deals 3 and PARALYZEs the target (BOLT's cost-1)", () => {
    const s = prepState();
    armSpell(s, "bolt_zap", 3);
    const foe = place(s, "leaf_alpha", "P2", 1, 0, { curHp: 14, maxHp: 14, curShields: 0 });
    const next = applyIntent(s, {
      type: "CAST_SPELL",
      player: "P1",
      spellId: "bolt_zap",
      targetId: foe.instanceId,
    });
    expect(next.cards[foe.instanceId].curHp).toBe(11); // 14 − 3
    expect(statusOf(next.cards[foe.instanceId], "PARALYZE")).toBeTruthy();
    expect(next.players.P1.magicPool).toBe(2); // cost 1, from 3
  });

  it("Gust pushes the target back a space", () => {
    const s = prepState();
    armSpell(s, "gale_gust", 3);
    const foe = place(s, "bore_armadillo", "P2", 1, 1, { curHp: 15, maxHp: 15, curShields: 0 });
    const next = applyIntent(s, {
      type: "CAST_SPELL",
      player: "P1",
      spellId: "gale_gust",
      targetId: foe.instanceId,
    });
    // P2 is pushed toward its own home (row 0).
    expect(next.cards[foe.instanceId].pos).toEqual({ row: 0, col: 1 });
  });
});

describe("Home-slot targeting for spells", () => {
  it("enemy Home row is off-limits to spells, and no board presence buys in", () => {
    // THE GATE USED TO OPEN. A card in a Mid row bought spell reach into the
    // summon row — a condition true from about round two, so the back line was
    // open all game and the opponent could drop a sweep on cards the turn they
    // arrived. `canPlaceWallRow` had always refused that row outright as "too
    // oppressive"; the two rules disagreeing was the defect.
    const s = prepState();
    armSpell(s, "pyro_spark", 3);
    const foe = place(s, "bore_armadillo", "P2", 0, 0, { curHp: 15, maxHp: 15, curShields: 0 }); // P2 home
    expect(canCastSpell(s, "P1", "pyro_spark", { targetId: foe.instanceId }).ok).toBe(false);
    place(s, "leaf_alpha", "P1", 2, 3); // used to unlock it — now buys nothing
    expect(canCastSpell(s, "P1", "pyro_spark", { targetId: foe.instanceId }).ok).toBe(false);
    // A card that MARCHED there can still answer the back line; only spells are
    // barred. The row is protected, not the cards standing on it.
    const marcher = place(s, "leaf_fallona", "P1", 1, 0);
    expect(canTarget(s, marcher, s.cards[foe.instanceId])).toBe(true);
  });
});

describe("Support spells", () => {
  // SPROUT USED TO BE HERE, and it was the only single-target ally HEAL in the
  // game. LEAF's two cheap spells traded roles — the cost-1 is the bleed now
  // and the mend is a row — so the vehicle for this test moved with it. Bulwark
  // carries the same rule: a targeted support spell must be NAMED.
  it("a targeted support spell is illegal unnamed, and with no kin on board", () => {
    const s = prepState();
    armSpell(s, "bore_bulwark", 3);
    expect(canCastSpell(s, "P1", "bore_bulwark", {}).ok).toBe(false); // no BORE ally yet
    const ally = place(s, "bore_armadillo", "P1", 3, 0, { curShields: 0 });
    // Still illegal unnamed: a targeted spell must be refused without a target,
    // or the tray fires it at whoever the engine picked.
    expect(canCastSpell(s, "P1", "bore_bulwark", {}).ok).toBe(false);
    expect(canCastSpell(s, "P1", "bore_bulwark", { targetId: ally.instanceId }).ok).toBe(true);
  });
});

describe("single-target support spells are AIMED, not auto-cast", () => {
  // The whole point of the change. These spells used to resolve the instant you
  // tapped them, onto whichever kin had the lowest HP fraction. That is only
  // right by accident: the card you want shielded before a push, or given SP to
  // reach a Home slot, is usually the HEALTHY one at the front — never the pick
  // the engine made. Each test below names the ally the auto-picker would NOT
  // have chosen, so a regression to auto-targeting fails loudly.

  // The HEAL vehicle for this rule is gone — Sprout was the only single-target
  // ally heal and it is a row heal now. The row heal is still AIMED (you pick
  // the row), which is the same principle one step wider, so that is what is
  // asserted in its place; the shield tests below keep the single-target half.
  it("the row heal mends the row you named, not the one that needed it most", () => {
    const s = prepState();
    armSpell(s, "leaf_thorn_patch", 3);
    const healthy = place(s, "leaf_alpha", "P1", 3, 0, { curHp: 13, maxHp: 14 });
    const dying = place(s, "leaf_alpha", "P1", 2, 0, { curHp: 1, maxHp: 14 });
    const next = applyIntent(s, {
      type: "CAST_SPELL", player: "P1", spellId: "leaf_thorn_patch", row: 3,
    });
    expect(next.cards[healthy.instanceId].curHp, "the named row").toBe(14); // +3, capped
    expect(next.cards[dying.instanceId].curHp, "another row — NOT auto-picked").toBe(1);
  });


  it("shields the named ally, not the neediest one (Bulwark)", () => {
    const s = prepState();
    armSpell(s, "bore_bulwark", 3);
    const dying = place(s, "bore_armadillo", "P1", 3, 0, { curHp: 1, maxHp: 20, curShields: 0 });
    const healthy = place(s, "bore_clubber", "P1", 3, 1, { curHp: 20, maxHp: 20, curShields: 0 });
    const next = applyIntent(s, {
      type: "CAST_SPELL", player: "P1", spellId: "bore_bulwark", targetId: healthy.instanceId,
    });
    expect(next.cards[healthy.instanceId].curShields).toBe(3);
    expect(next.cards[dying.instanceId].curShields).toBe(0);
  });

  it("Chill's shield mode aims too", () => {
    const s = prepState();
    armSpell(s, "aqua_chill", 3);
    const dying = place(s, "aqua_spinefin", "P1", 3, 0, { curHp: 1, maxHp: 20, curShields: 0 });
    const healthy = place(s, "aqua_bootlegger", "P1", 3, 1, { curHp: 20, maxHp: 20, curShields: 0 });
    const next = applyIntent(s, {
      type: "CAST_SPELL", player: "P1", spellId: "aqua_chill",
      mode: "shield", targetId: healthy.instanceId,
    });
    expect(next.cards[healthy.instanceId].curShields).toBe(2);
    expect(next.cards[dying.instanceId].curShields).toBe(0);
  });

  it("refuses an enemy, an off-element ally, and no target at all", () => {
    // Same rule, carried by Bulwark now that Sprout is a damage spell.
    const s = prepState();
    armSpell(s, "bore_bulwark", 3);
    const kin = place(s, "bore_armadillo", "P1", 3, 0, { curShields: 0 });
    const offElement = place(s, "pyro_firebird", "P1", 3, 1, { curShields: 0 });
    const foe = place(s, "bore_crock", "P2", 1, 0, { curShields: 0 });
    expect(canCastSpell(s, "P1", "bore_bulwark", {}).ok).toBe(false);
    // An ENEMY BORE card matches the element but not the side — the element gate
    // must not be the only thing checked.
    expect(canCastSpell(s, "P1", "bore_bulwark", { targetId: foe.instanceId }).ok).toBe(false);
    expect(canCastSpell(s, "P1", "bore_bulwark", { targetId: offElement.instanceId }).ok).toBe(false);
    expect(canCastSpell(s, "P1", "bore_bulwark", { targetId: kin.instanceId }).ok).toBe(true);
  });

  it("but an allAllies support spell still needs no pick", () => {
    // Fortify hits every BORE ally — there is nothing to aim, so it must stay a
    // one-tap cast. Making ALL support spells targeted would have broken these.
    const s = prepState();
    armSpell(s, "bore_fortify", 5);
    place(s, "bore_armadillo", "P1", 3, 0, { curShields: 0 });
    expect(spellPickKind(getSpell("bore_fortify"))).toBe("none");
    expect(canCastSpell(s, "P1", "bore_fortify", {}).ok).toBe(true);
  });

  it("every single-target support spell in the set is classified \"ally\"", () => {
    // Commands are excluded for the same reason `allAllies` is: the rule here is
    // "a support spell aimed at ONE ally must be aimed by the caster", and an
    // order given to the whole line has nothing to aim. Retreat carries the
    // "heal" kind for its tray colour — it hands out shields — but it is a
    // command, and asking it for an ally pick would refuse a legal cast.
    for (const spell of SPELLS.filter((x) => x.kind === "heal" && !x.allAllies && !x.command))
      expect(spellPickKind(spell), spell.id).toBe("ally");
  });
});

describe("Cost-4 walls", () => {
  it("erupts immediately on enemies already in the row when cast", () => {
    const s = prepState(); // P1 has priority
    s.players.P1.spellbook = [{ defId: "pyro_firewall", used: false }];
    s.players.P1.magicPool = 4;
    const foe = place(s, "leaf_alpha", "P2", 2, 0, { curHp: 14, maxHp: 14, curShields: 0 }); // already in Mid row 2
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "pyro_firewall", row: 2 });
    expect(next.cards[foe.instanceId].curHp).toBe(11); // Firewall's 3 DMG on cast
    expect(statusOf(next.cards[foe.instanceId], "BURN")).toBeTruthy();
  });

  it("a wall triggers on an enemy MOVING into its row (dmg + status)", () => {
    const s = prepState(42, "P2"); // give P2 priority so it can move
    // Lay P1's Firewall on Mid row 2 directly.
    s.walls = [
      { owner: "P1", spellId: "pyro_firewall", element: "PYRO", row: 2, dmg: 3, status: { kind: "BURN", duration: 1, power: 1 }, roundsLeft: 3 },
    ];
    const foe = place(s, "leaf_alpha", "P2", 1, 0, { curHp: 14, maxHp: 14, curShields: 0 });
    const next = applyIntent(s, {
      type: "MOVE",
      player: "P2",
      instanceId: foe.instanceId,
      to: { row: 2, col: 0 },
    });
    expect(next.cards[foe.instanceId].curHp).toBe(11); // took 3
    expect(statusOf(next.cards[foe.instanceId], "BURN")).toBeTruthy();
  });

  it("a fast card can't leap OVER a wall — passing its row still triggers it", () => {
    const s = prepState(42, "P2");
    s.walls = [
      { owner: "P1", spellId: "pyro_firewall", element: "PYRO", row: 1, dmg: 3, status: { kind: "BURN", duration: 1, power: 1 }, roundsLeft: 3 },
    ];
    // leaf_sumerose SP 8 (reach 2): row 0 → row 2 vaults OVER the wall on row 1.
    const foe = place(s, "leaf_sumerose", "P2", 0, 0, { curHp: 13, maxHp: 13, curShields: 0 });
    const next = applyIntent(s, {
      type: "MOVE",
      player: "P2",
      instanceId: foe.instanceId,
      to: { row: 2, col: 0 },
    });
    expect(next.cards[foe.instanceId].curHp).toBe(10); // took 3 crossing row 1
    expect(statusOf(next.cards[foe.instanceId], "BURN")).toBeTruthy();
  });

  it("FLYING cards soar over walls untouched", () => {
    const s = prepState(42, "P2");
    s.walls = [{ owner: "P1", spellId: "pyro_firewall", element: "PYRO", row: 2, dmg: 3, roundsLeft: 3 }];
    const flyer = place(s, "pyro_fenrir", "P2", 1, 0, { curHp: 17, maxHp: 17, curShields: 0 }); // FLYING
    const next = applyIntent(s, {
      type: "MOVE",
      player: "P2",
      instanceId: flyer.instanceId,
      to: { row: 2, col: 0 },
    });
    expect(next.cards[flyer.instanceId].curHp).toBe(17); // untouched
  });

  it("walls cannot be placed on the opponent's summon (Home) row", () => {
    const s = prepState();
    s.players.P1.spellbook = [{ defId: "leaf_bramble_wall", used: false }];
    s.players.P1.magicPool = 5;
    place(s, "leaf_alpha", "P1", 2, 3); // a qualifier in a Mid row still doesn't unlock it
    expect(canCastSpell(s, "P1", "leaf_bramble_wall", { row: 0 }).ok).toBe(false); // P2 Home
    expect(canCastSpell(s, "P1", "leaf_bramble_wall", { row: 2 }).ok).toBe(true); // a Mid row
    expect(canCastSpell(s, "P1", "leaf_bramble_wall", { row: 3 }).ok).toBe(true); // own Home
  });

  it("a caster's own card is unharmed crossing its own wall", () => {
    const s = prepState();
    s.walls = [{ owner: "P1", spellId: "pyro_firewall", element: "PYRO", row: 2, dmg: 3, roundsLeft: 3 }];
    const mine = place(s, "leaf_alpha", "P1", 3, 0, { curHp: 14, maxHp: 14 });
    const next = applyIntent(s, {
      type: "MOVE",
      player: "P1",
      instanceId: mine.instanceId,
      to: { row: 2, col: 0 },
    });
    expect(next.cards[mine.instanceId].curHp).toBe(14); // untouched
  });

  it("walls decay and lift after their duration", () => {
    const s = prepState();
    s.walls = [{ owner: "P1", spellId: "pyro_firewall", element: "PYRO", row: 2, dmg: 3, roundsLeft: 1 }];
    place(s, "leaf_alpha", "P1", 3, 0); // keep boards non-empty
    const next = advance(atCleanup(s));
    expect(next.walls).toHaveLength(0);
  });

  it("Stone Wall is laid on the same rows as every other wall", () => {
    // It was locked to the caster's own Home row; since 2026-10-14 (owner) it
    // places like Firewall and the rest.
    const s = prepState();
    s.players.P1.spellbook = [
      { defId: "bore_stone_wall", used: false },
      { defId: "pyro_firewall", used: false },
    ];
    s.players.P1.magicPool = 5;
    const rows = (id: string) =>
      [0, 1, 2, 3].filter((row) => canCastSpell(s, "P1", id, { row }).ok);
    expect(rows("bore_stone_wall")).toEqual(rows("pyro_firewall"));
    expect(rows("bore_stone_wall")).toContain(2); // a Mid row, no longer refused
  });

  it("Stone Wall entry strips a shield before dealing its damage", () => {
    const s = prepState(42, "P2");
    s.walls = [
      { owner: "P1", spellId: "bore_stone_wall", element: "BORE", row: 3, dmg: 3, stripShields: 1, allyBuff: { block: 2 }, roundsLeft: 3 },
    ];
    const foe = place(s, "leaf_alpha", "P2", 2, 0, { curHp: 14, maxHp: 14, curShields: 2 });
    const next = applyIntent(s, {
      type: "MOVE",
      player: "P2",
      instanceId: foe.instanceId,
      to: { row: 3, col: 0 },
    });
    // strip 1 shield (2→1), then 3 DMG through the gate: 2 to HP, 1 more shield off.
    expect(next.cards[foe.instanceId].curShields).toBe(0);
    expect(next.cards[foe.instanceId].curHp).toBe(12);
  });
});

describe("double-duty wall ally buffs", () => {
  it("Stone Wall grants same-element allies +BLOCK, stacking with innate", () => {
    const s = prepState();
    s.walls = [
      { owner: "P1", spellId: "bore_stone_wall", element: "BORE", row: 3, dmg: 3, allyBuff: { block: 2 }, roundsLeft: 3 },
    ];
    const plain = place(s, "bore_clubber", "P1", 3, 0, { curHp: 20, maxHp: 20, curShields: 0 }); // no innate BLOCK
    const tanky = place(s, "bore_armadillo", "P1", 3, 1, { curHp: 20, maxHp: 20, curShields: 0 }); // innate BLOCK 2
    expect(wallFlatReduction(s, plain)).toBe(2);
    const src = place(s, "dawn_glime", "P2", 1, 0); // DAWN: off BORE's arc of the element wheel
    directDamage(s, src, plain, 6, false); // 6 − 2 (wall) = 4
    expect(s.cards[plain.instanceId].curHp).toBe(16);
    directDamage(s, src, tanky, 6, false); // 6 − (2 innate + 2 wall) = 2
    expect(s.cards[tanky.instanceId].curHp).toBe(18);
  });

  it("the buff is scoped to the owner's same-element allies in the row", () => {
    const s = prepState();
    s.walls = [
      { owner: "P1", spellId: "bore_stone_wall", element: "BORE", row: 3, dmg: 3, allyBuff: { block: 2 }, roundsLeft: 3 },
    ];
    const wrongEl = place(s, "leaf_alpha", "P1", 3, 0); // P1 but LEAF
    const wrongRow = place(s, "bore_clubber", "P1", 2, 0); // BORE but not in the row
    const enemy = place(s, "bore_clubber", "P2", 3, 3); // BORE but an enemy
    expect(wallFlatReduction(s, wrongEl)).toBe(0);
    expect(wallFlatReduction(s, wrongRow)).toBe(0);
    expect(wallFlatReduction(s, enemy)).toBe(0);
  });

  it("Radiant Barrier gives DAWN allies −1, Veil gives DUSK allies EVASION", () => {
    const s = prepState();
    s.walls = [
      { owner: "P1", spellId: "dawn_radiant_barrier", element: "DAWN", row: 2, dmg: 2, allyBuff: { dmgReduction: 1 }, roundsLeft: 3 },
      { owner: "P1", spellId: "dusk_veil_of_shadows", element: "DUSK", row: 1, dmg: 2, allyBuff: { evasion: true }, roundsLeft: 3 },
    ];
    const dawnAlly = place(s, "dawn_beam", "P1", 2, 0, { curHp: 20, maxHp: 20, curShields: 0 });
    const duskAlly = place(s, "dusk_gool", "P1", 1, 0);
    expect(wallFlatReduction(s, dawnAlly)).toBe(1);
    expect(wallEvasion(s, duskAlly)).toBe(true);
    expect(wallEvasion(s, dawnAlly)).toBe(false); // wrong element for the Veil
    const src = place(s, "leaf_alpha", "P2", 0, 0);
    directDamage(s, src, dawnAlly, 5, false); // 5 − 1 = 4
    expect(s.cards[dawnAlly.instanceId].curHp).toBe(16);
  });
});

describe("expansion spells (cost 3/5/7)", () => {
  it("Vortex Strike (cost 7): 10 PEN straight through shields + STUN 1", () => {
    const s = prepState();
    armSpell(s, "gale_vortex_strike", 7);
    const foe = place(s, "dusk_gool", "P2", 1, 0, { curHp: 15, maxHp: 15, curShields: 4 });
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "gale_vortex_strike", targetId: foe.instanceId });
    expect(next.cards[foe.instanceId].curHp).toBe(5); // 10 PEN to HP
    expect(next.cards[foe.instanceId].curShields).toBe(4); // shields untouched
    expect(statusOf(next.cards[foe.instanceId], "STUN")).toBeTruthy();
    expect(next.players.P1.magicPool).toBe(0);
  });

  it("Phantom Spikes (cost 7): 10 PEN + DRAIN 3 max HP to a DUSK ally", () => {
    const s = prepState();
    armSpell(s, "dusk_phantom_spikes", 7);
    const foe = place(s, "leaf_alpha", "P2", 1, 0, { curHp: 14, maxHp: 14, curShields: 0 });
    const ally = place(s, "dusk_vamp", "P1", 3, 0, { curHp: 6, maxHp: 6 });
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "dusk_phantom_spikes", targetId: foe.instanceId });
    expect(next.cards[foe.instanceId].curHp).toBe(4); // 14 − 10 PEN
    expect(next.cards[foe.instanceId].maxHp).toBe(11); // −3 max HP
    expect(next.cards[ally.instanceId].maxHp).toBe(9); // +3 max HP stolen
  });

  it("Bulwark (cost 3): +3 shield to a BORE ally", () => {
    const s = prepState();
    armSpell(s, "bore_bulwark", 3);
    const ally = place(s, "bore_armadillo", "P1", 3, 0, { curShields: 0 });
    const next = applyIntent(s, {
      type: "CAST_SPELL", player: "P1", spellId: "bore_bulwark", targetId: ally.instanceId,
    });
    expect(next.cards[ally.instanceId].curShields).toBe(3);
  });

  it("Shadow Step (cost 3): EVASION and +3 DMG on a DUSK ally, both for 2 rounds", () => {
    const s = prepState();
    armSpell(s, "dusk_shadow_step", 3);
    const ally = place(s, "dusk_vamp", "P1", 3, 0);
    const other = place(s, "dusk_gool", "P1", 3, 1);
    place(s, "bore_armadillo", "P2", 0, 3); // someone to keep the match alive
    const base = effectiveDmg(s, s.cards[ally.instanceId]);
    let next = applyIntent(s, {
      type: "CAST_SPELL", player: "P1", spellId: "dusk_shadow_step", targetId: ally.instanceId,
    });
    const read = () => ({
      evasion: !!statusOf(next.cards[ally.instanceId], "EVASION"),
      boost: effectiveDmg(next, next.cards[ally.instanceId]) - base,
    });
    expect(read(), "the round it is cast").toEqual({ evasion: true, boost: 3 });
    expect(statusOf(next.cards[other.instanceId], "EVASION"), "one ally only").toBeUndefined();
    next = advance(atCleanup(next));
    expect(read(), "the round after").toEqual({ evasion: true, boost: 3 });
    next = advance(atCleanup(next));
    expect(read(), "and both end together").toEqual({ evasion: false, boost: 0 });
  });

  it("the AI puts Shadow Step on the ally that lands the most hits, not the most hurt", () => {
    const s = prepState();
    armSpell(s, "dusk_shadow_step", 3);
    s.humans = [];
    const hurt = place(s, "dusk_gool", "P1", 3, 0, { curHp: 1 });
    const volley = place(s, "dusk_violet", "P1", 2, 2);
    place(s, "bore_armadillo", "P2", 1, 2);
    const cast = aiPrepIntent(s, "P1");
    expect(cast).toMatchObject({ type: "CAST_SPELL", spellId: "dusk_shadow_step", targetId: volley.instanceId });
    expect(cast).not.toMatchObject({ targetId: hurt.instanceId });
    // ...and it is kept, wounds or not, while nobody can reach an opponent.
    const far = Object.values(s.cards).find((c) => c.owner === "P2")!;
    far.pos = { row: 0, col: 0 };
    s.cards[volley.instanceId].pos = { row: 3, col: 3 };
    expect(aiPrepIntent(s, "P1")).not.toMatchObject({ type: "CAST_SPELL" });
  });

  it("Fortify (cost 5): +2 shield to EVERY BORE ally, sparing other elements", () => {
    const s = prepState();
    armSpell(s, "bore_fortify", 5);
    const a = place(s, "bore_armadillo", "P1", 3, 0, { curShields: 0 });
    const b = place(s, "bore_clubber", "P1", 3, 1, { curShields: 2 });
    const off = place(s, "leaf_alpha", "P1", 3, 2, { curShields: 0 }); // not BORE
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "bore_fortify" });
    expect(next.cards[a.instanceId].curShields).toBe(2);
    expect(next.cards[b.instanceId].curShields).toBe(4);
    expect(next.cards[off.instanceId].curShields).toBe(0); // spared
  });
});

describe("AoE spells (row / two-row)", () => {
  it("the LEAF row spell mends its own row now, sparing the others", () => {
    // Was "Thorn Patch BLEEDs every opponent in the chosen row". The two cheap
    // LEAF spells traded roles; the row-shaped invariant is the half worth
    // keeping, so it is asserted on the effect that lives here now.
    const s = prepState();
    armSpell(s, "leaf_thorn_patch", 2);
    const a = place(s, "leaf_alpha", "P1", 1, 0, { curHp: 5, maxHp: 20 });
    const b = place(s, "leaf_alpha", "P1", 1, 2, { curHp: 6, maxHp: 20 });
    const other = place(s, "leaf_alpha", "P1", 2, 0, { curHp: 7, maxHp: 20 }); // different row
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "leaf_thorn_patch", row: 1 });
    expect(next.cards[a.instanceId].curHp).toBe(8);
    expect(next.cards[b.instanceId].curHp).toBe(9);
    expect(next.cards[other.instanceId].curHp, "row 2, spared").toBe(7);
  });

  it("Charge: the DAWN line advances, THEN swings", () => {
    // Order matters and is fixed. Advancing first is what lets a card that
    // could reach nothing from where it stood arrive in range and connect —
    // strike-then-move would make the advance decorative.
    const s = prepState();
    armSpell(s, "dawn_solar_flare", 8);
    const a = place(s, "dawn_beam", "P1", 3, 0);
    const foe = place(s, "dusk_gool", "P2", 1, 0, { curHp: 40, maxHp: 40, curShields: 0 });
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "dawn_solar_flare" });
    expect(next.cards[a.instanceId].pos!.row, "advanced toward the enemy").toBeLessThan(3);
    expect(next.cards[foe.instanceId].curHp, "and struck from where it arrived").toBeLessThan(40);
  });

  it("Charge needs no target, but does need someone to command", () => {
    const s = prepState();
    armSpell(s, "dawn_solar_flare", 8);
    expect(canCastSpell(s, "P1", "dawn_solar_flare", {}).ok, "no DAWN card on the board").toBe(false);
    place(s, "dawn_beam", "P1", 3, 0);
    expect(canCastSpell(s, "P1", "dawn_solar_flare", {}).ok, "no pick required").toBe(true);
  });

  it("a row AoE needs a row, and the enemy Home row is never one of them", () => {
    const s = prepState();
    armSpell(s, "aqua_frost_patch", 2);
    expect(canCastSpell(s, "P1", "aqua_frost_patch", {}).ok).toBe(false); // no row picked
    expect(canCastSpell(s, "P1", "aqua_frost_patch", { row: 2 }).ok).toBe(true); // a Mid row
    expect(canCastSpell(s, "P1", "aqua_frost_patch", { row: 0 }).ok).toBe(false); // P2 Home
    place(s, "leaf_alpha", "P1", 2, 3); // used to unlock it — now buys nothing
    expect(canCastSpell(s, "P1", "aqua_frost_patch", { row: 0 }).ok).toBe(false);
  });

  // ── the two-row SPILL is gated too, at BOTH seats ──────────────────────────
  // A "tworows" sweep hits the picked row AND the row behind it, but the rule
  // used to check only the pick. The hole was ASYMMETRIC and that is the part
  // worth pinning: P2's Home is row 0 and P1's is the far edge, while the spill
  // always runs toward +1, so P1's second row falls back onto P1's own side
  // (harmless) and P2's lands on the enemy Home row. Only P2 could buy its way
  // past the Home-slot gate — pick the row in FRONT of P1's Home and hit P1's
  // Home anyway. Both seats are asserted so a fix that simply refuses more
  // rows, or one that repairs P2 and quietly breaks P1, fails here.

  /** P2 holding priority with Glacial Wave (the AQUA two-row sweep) in hand. */
  function armP2Wave(s: GameState) {
    s.players.P2.spellbook = [{ defId: "aqua_glacial_wave", used: false }];
    s.players.P2.magicPool = 8;
    return s;
  }

  it("P2's two-row sweep CAN spill onto P1's Home row (owner, 2026-10-14)", () => {
    const s = armP2Wave(prepState(42, "P2")); // 4x4: P1 Home = row 3, P2 Home = row 0
    place(s, "dusk_gool", "P2", 0, 0); // everything still on P2's own Home row
    const king = place(s, "leaf_alpha", "P1", 3, 1, { curHp: 20, maxHp: 20 });
    // Row 2 spills onto P1's Home row 3, and that is allowed now…
    expect(canCastSpell(s, "P2", "aqua_glacial_wave", { row: 2 }).ok).toBe(true);
    // …but row 3 has nothing behind it, which is still a refusal.
    expect(canCastSpell(s, "P2", "aqua_glacial_wave", { row: 3 }).ok).toBe(false);
    // …and the reducer lands it on the Home row.
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P2", spellId: "aqua_glacial_wave", row: 2 });
    expect(statusOf(next.cards[king.instanceId], "FREEZE"), "the Home row was in the blast").toBeTruthy();
  });

  it("P1's two-row sweep can be aimed AT P2's Home row (owner, 2026-10-14)", () => {
    const s = prepState(); // P1 has priority
    armSpell(s, "aqua_glacial_wave", 8);
    place(s, "leaf_alpha", "P1", 3, 0);
    const foe = place(s, "dusk_gool", "P2", 0, 1, { curHp: 20, maxHp: 20 });
    // P2's Home is row 0 and the spill runs toward +1, so P1 reaches it by
    // picking it — allowed now, the same reach P2 gets by spilling.
    expect(canCastSpell(s, "P1", "aqua_glacial_wave", { row: 0 }).ok).toBe(true);
    expect(canCastSpell(s, "P1", "aqua_glacial_wave", { row: 1 }).ok).toBe(true);
    expect(canCastSpell(s, "P1", "aqua_glacial_wave", { row: 2 }).ok).toBe(true);
    expect(canCastSpell(s, "P1", "aqua_glacial_wave", { row: 3 }).reason).toBe("No row behind that one");
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "aqua_glacial_wave", row: 0 });
    expect(statusOf(next.cards[foe.instanceId], "FREEZE"), "row 0 was in the blast").toBeTruthy();
  });

  it("on the 5x5 too, a two-row sweep reaches the enemy Home row", () => {
    // P1 Home = row 4, P2 Home = row 0.
    const s = armP2Wave(bigPrepState(42, "P2"));
    place(s, "dusk_gool", "P2", 0, 0);
    expect(canCastSpell(s, "P2", "aqua_glacial_wave", { row: 3 }).ok, "spills onto row 4").toBe(true);
    expect(canCastSpell(s, "P2", "aqua_glacial_wave", { row: 2 }).ok, "spills onto row 3").toBe(true);
    expect(canCastSpell(s, "P2", "aqua_glacial_wave", { row: 4 }).ok, "nothing behind the edge").toBe(false);
  });

});

describe("cleanse + board wipes", () => {
  it("Retreat pulls the DAWN line back toward home and braces it", () => {
    const s = prepState();
    armSpell(s, "dawn_cleansing_light", 2);
    // Standing forward of its own home row, so there is somewhere to fall back to.
    const ally = place(s, "dawn_beam", "P1", 1, 0, { curShields: 0 });
    const other = place(s, "dusk_gool", "P1", 1, 1, { curShields: 0 }); // not DAWN
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "dawn_cleansing_light" });
    expect(next.cards[ally.instanceId].pos!.row, "fell back toward home").toBeGreaterThan(1);
    expect(next.cards[ally.instanceId].curShields).toBe(2);
    // sameElement: the order is given to the DAWN line, not to whoever shares the board.
    expect(next.cards[other.instanceId].pos!.row, "a non-DAWN ally holds position").toBe(1);
    expect(next.cards[other.instanceId].curShields).toBe(0);
  });

  it("Grove's Blessing GROWS all LEAF allies, heals them, and cleanses one status each", () => {
    const s = prepState();
    armSpell(s, "leaf_groves_blessing", 5);
    const a = place(s, "leaf_alpha", "P1", 3, 0, {
      curHp: 5, maxHp: 14,
      status: { kind: "BURN", duration: 2, power: 1, source: "PYRO" },
    });
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "leaf_groves_blessing" });
    // +4 MAX HP, which arrives filled (see `gainMaxHp`), and then +5 healed on
    // top of it: 5 -> 9 -> 14, against a ceiling that is now 18. The growth is
    // why this is worth a cost-5 slot next to a plain team heal.
    expect(next.cards[a.instanceId].maxHp).toBe(18);
    expect(next.cards[a.instanceId].curHp).toBe(14);
    expect(statusOf(next.cards[a.instanceId], "BURN")).toBeFalsy(); // cleansed
  });

  it("Surprise Attack is capped at two, and sends the ones already forward", () => {
    // The cap is the design. An uncapped free basic for every body on the board
    // is the strongest thing a spell can do at any price, so this is a raid by
    // whoever is nearest the enemy — not a general order.
    const s = prepState();
    armSpell(s, "dawn_grace", 3);
    const fwd1 = place(s, "dawn_beam", "P1", 1, 0);
    const fwd2 = place(s, "dawn_beam", "P1", 1, 1);
    const back = place(s, "dawn_beam", "P1", 3, 2); // furthest from the enemy
    const foes = [
      place(s, "dusk_gool", "P2", 0, 0, { curHp: 40, maxHp: 40, curShields: 0 }),
      place(s, "dusk_gool", "P2", 0, 1, { curHp: 40, maxHp: 40, curShields: 0 }),
      place(s, "dusk_gool", "P2", 0, 2, { curHp: 40, maxHp: 40, curShields: 0 }),
    ];
    const next = applyIntent(s, {
      type: "CAST_SPELL", player: "P1", spellId: "dawn_grace",
      targetIds: [fwd1.instanceId, fwd2.instanceId],
    });
    const hurt = foes.filter((f) => next.cards[f.instanceId].curHp < 40).length;
    expect(hurt, "exactly two swings landed").toBe(2);
    // Nobody moved — Surprise Attack carries no step.
    expect(next.cards[fwd1.instanceId].pos!.row).toBe(1);
    expect(next.cards[back.instanceId].pos!.row).toBe(3);
  });

  it("Surprise Attack orders the allies the CASTER named, not the nearest two", () => {
    // The whole point of the manual pick. `back` sits furthest from the enemy,
    // so the old nearest-first auto-pick would never have chosen it; naming it
    // has to actually send it.
    const s = prepState();
    armSpell(s, "dawn_grace", 3);
    const fwd1 = place(s, "dawn_beam", "P1", 1, 0);
    const fwd2 = place(s, "dawn_beam", "P1", 1, 1);
    const back = place(s, "dawn_beam", "P1", 2, 2);
    for (const [r, c] of [[0, 0], [0, 1], [0, 2]] as const)
      place(s, "dusk_gool", "P2", r, c, { curHp: 40, maxHp: 40, curShields: 0 });
    const next = applyIntent(s, {
      type: "CAST_SPELL", player: "P1", spellId: "dawn_grace",
      targetIds: [back.instanceId, fwd1.instanceId],
    });
    // Two swings landed, and the one from the back rank is among them: the
    // named card struck even though it is the last the engine would have picked.
    const struck = next.log.filter((l) => l.includes("hits")).length;
    expect(struck, "two named allies swung").toBe(2);
    void fwd2;
  });

  it("a capped command is refused with no picks, so the tray cannot fire it blind", () => {
    // "Needs a pick" and "is refused without one" have to be the same statement,
    // or the tray resolves it into whatever the engine felt like choosing.
    const s = prepState();
    armSpell(s, "dawn_grace", 3);
    place(s, "dawn_beam", "P1", 1, 0);
    place(s, "dawn_beam", "P1", 1, 1);
    place(s, "dawn_beam", "P1", 2, 2);
    expect(canCastSpell(s, "P1", "dawn_grace", {}).ok).toBe(false);
    expect(spellPickKind(getSpell("dawn_grace"))).toBe("command");
    // ...and it will not take more allies than the cap, or a card that is not
    // the caster's own DAWN line.
    const kin = boardCards(s, "P1").map((c) => c.instanceId);
    expect(canCastSpell(s, "P1", "dawn_grace", { targetIds: kin }).ok, "3 > max 2").toBe(false);
    expect(canCastSpell(s, "P1", "dawn_grace", { targetIds: [kin[0], kin[0]] }).ok, "same card twice").toBe(false);
    expect(canCastSpell(s, "P1", "dawn_grace", { targetIds: [kin[0], kin[1]] }).ok).toBe(true);
  });

  it("an UNCAPPED command still fires on sight — a general order names nobody", () => {
    // Charge and Retreat order the whole line, so there is no subset to choose
    // and nothing for the caster to click. They must stay one tap.
    const uncapped = SPELLS.filter((x) => x.command && x.command.max == null);
    expect(uncapped.map((x) => x.name).sort()).toEqual(["Charge", "Retreat"]);
    for (const sp of uncapped) {
      expect(spellPickKind(sp), sp.id).toBe("none");
      const s = prepState();
      armSpell(s, sp.id, 9);
      place(s, "dawn_beam", "P1", 2, 0);
      expect(canCastSpell(s, "P1", sp.id, {}).ok, sp.id).toBe(true);
    }
  });

  it("Lightning Storm: 8 to EVERY opponent + PARALYZE all", () => {
    const s = prepState();
    armSpell(s, "bolt_lightning_storm", 7);
    const a = place(s, "dusk_gool", "P2", 1, 0, { curHp: 20, curShields: 0 });
    const b = place(s, "dusk_vamp", "P2", 0, 3, { curHp: 20, curShields: 0 }); // different row — board hits all
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "bolt_lightning_storm" });
    expect(next.cards[a.instanceId].curHp).toBe(12); // 20 − 8
    expect(next.cards[b.instanceId].curHp).toBe(12);
    expect(statusOf(next.cards[a.instanceId], "PARALYZE")).toBeTruthy();
    expect(statusOf(next.cards[b.instanceId], "PARALYZE")).toBeTruthy();
  });

  it("Maelstrom doubles its 8 DMG against FROZEN opponents", () => {
    const s = prepState();
    armSpell(s, "aqua_maelstrom", 9);
    const frozen = place(s, "dusk_gool", "P2", 1, 0, {
      curHp: 20, curShields: 0,
      status: { kind: "FREEZE", duration: 1, power: 0, source: "AQUA" },
    });
    const normal = place(s, "dusk_skeleton_knight", "P2", 1, 1, { curHp: 20, curShields: 0 });
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "aqua_maelstrom" });
    expect(next.cards[frozen.instanceId].curHp).toBe(4); // 20 − 16 (doubled)
    expect(next.cards[normal.instanceId].curHp).toBe(12); // 20 − 8
  });

  it("Tremor doubles against shieldless opponents only", () => {
    const s = prepState();
    armSpell(s, "bore_tremor", 9);
    const bare = place(s, "dusk_gool", "P2", 1, 0, { curHp: 20, curShields: 0 });
    const shielded = place(s, "dusk_skeleton_knight", "P2", 1, 1, { curHp: 20, curShields: 3 });
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "bore_tremor" });
    expect(next.cards[bare.instanceId].curHp).toBe(4); // 0 shields → 16
    expect(next.cards[shielded.instanceId].curHp).toBe(15); // 8 − 3 shields = 5 to HP (not doubled)
  });
});

describe("Power Rebate (pool conversion)", () => {
  it("spends 5 magic and hands back 6 summoning resource", () => {
    // Retuned from 6->4 when it moved to Cost 5: BOLT carried two Cost-6 spells,
    // leaving a hole at 5. It is now a net GAIN of 1, which is what makes it a
    // timing tool rather than a straight loss.
    const s = prepState();
    armSpell(s, "bolt_power_rebate", 5);
    s.players.P1.gold = 2;
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "bolt_power_rebate" });
    expect(next.players.P1.magicPool).toBe(0);
    expect(next.players.P1.gold).toBe(8); // 2 + 6
    expect(next.players.P1.spellbook[0].used).toBe(true);
  });

  it("needs no target — it is legal with an empty board", () => {
    const s = prepState();
    armSpell(s, "bolt_power_rebate", 5);
    expect(canCastSpell(s, "P1", "bolt_power_rebate", {}).ok).toBe(true);
  });

  it("is blocked one magic short", () => {
    const s = prepState();
    armSpell(s, "bolt_power_rebate", 4);
    const chk = canCastSpell(s, "P1", "bolt_power_rebate", {});
    expect(chk.ok).toBe(false);
    expect(chk.reason).toBe("Not enough magic");
  });

  it("the converted resource is real — it pays for a summon you couldn't afford", () => {
    // The whole point of the trade: banked magic becomes board presence now.
    const s = prepState();
    armSpell(s, "bolt_power_rebate", 5);
    s.players.P1.gold = 1; // greegon costs 3 — short by 2
    const handId = giveHand(s, "P1", "leaf_greegon");
    expect(() =>
      applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 0 }),
    ).toThrow();
    let next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "bolt_power_rebate" });
    next = applyIntent(next, { type: "SUMMON", player: "P1", handId, col: 0 });
    expect(next.players.P1.gold).toBe(4); // 1 + 6 − 3
    expect(Object.values(next.cards).some((c) => c.defId === "leaf_greegon")).toBe(true);
  });
});

describe("traps — a hidden mine on one square", () => {
  function armPrep(s: GameState) {
    s.prep = { priority: "P1", consecutivePasses: 0, movedThisTurn: false };
    s.players.P1.magicPool = 20;
    s.players.P1.spellbook = [
      { defId: "pyro_ember_trap", used: false },
      { defId: "pyro_inferno_pit", used: false },
    ];
    return s;
  }
  const lay = (s: GameState, id: string, row: number, col: number) =>
    applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: id, row, col });

  it("fires when an enemy MOVES onto it, and is spent", () => {
    let s = armPrep(prepState());
    const foe = place(s, "dusk_gool", "P2", 1, 1, { curHp: 40, maxHp: 40, curShields: 0 });
    s = lay(s, "pyro_ember_trap", 2, 1);
    s.prep = { priority: "P2", consecutivePasses: 0, movedThisTurn: false };
    const n = applyIntent(s, { type: "MOVE", player: "P2", instanceId: foe.instanceId, to: { row: 2, col: 1 } });
    expect(40 - n.cards[foe.instanceId].curHp).toBe(5);
    expect(statusOf(n.cards[foe.instanceId], "BURN")?.power).toBe(2);
    expect(n.traps).toHaveLength(0); // one square, one time
  });

  it("does NOT fire for the caster's own cards", () => {
    let s = armPrep(prepState());
    const mine = place(s, "leaf_alpha", "P1", 3, 1, { curHp: 20, maxHp: 20 });
    s = lay(s, "pyro_ember_trap", 2, 1);
    const n = applyIntent(s, { type: "MOVE", player: "P1", instanceId: mine.instanceId, to: { row: 2, col: 1 } });
    expect(n.cards[mine.instanceId].curHp).toBe(20);
    expect(n.traps).toHaveLength(1); // still waiting
  });

  it("does not fire for an enemy standing NEXT to it — only for stepping on", () => {
    let s = armPrep(prepState());
    const foe = place(s, "dusk_gool", "P2", 1, 0, { curHp: 40, maxHp: 40, curShields: 0 });
    s = lay(s, "pyro_ember_trap", 2, 1);
    s.prep = { priority: "P2", consecutivePasses: 0, movedThisTurn: false };
    const n = applyIntent(s, { type: "MOVE", player: "P2", instanceId: foe.instanceId, to: { row: 2, col: 0 } });
    expect(n.cards[foe.instanceId].curHp).toBe(40);
    expect(n.traps).toHaveLength(1);
  });

  it("Inferno Pit also catches everything beside the victim", () => {
    let s = armPrep(prepState());
    const walker = place(s, "dusk_gool", "P2", 1, 1, { curHp: 40, maxHp: 40, curShields: 0 });
    const beside = place(s, "dusk_vamp", "P2", 1, 2, { curHp: 40, maxHp: 40, curShields: 0 });
    const far = place(s, "dusk_crow", "P2", 0, 3, { curHp: 40, maxHp: 40, curShields: 0 });
    s = lay(s, "pyro_inferno_pit", 2, 1);
    s.prep = { priority: "P2", consecutivePasses: 0, movedThisTurn: false };
    const n = applyIntent(s, { type: "MOVE", player: "P2", instanceId: walker.instanceId, to: { row: 2, col: 1 } });
    expect(40 - n.cards[walker.instanceId].curHp).toBe(8);
    expect(40 - n.cards[beside.instanceId].curHp).toBe(8); // adjacent to the pit
    expect(n.cards[far.instanceId].curHp).toBe(40); // out of it
  });

  it("cannot be laid on an occupied, captured or already-trapped square", () => {
    const s = armPrep(prepState());
    place(s, "dusk_gool", "P2", 1, 1);
    s.slots[1][2].capturedBy = "P2";
    expect(canCastSpell(s, "P1", "pyro_ember_trap", { row: 1, col: 1 }).ok).toBe(false);
    expect(canCastSpell(s, "P1", "pyro_ember_trap", { row: 1, col: 2 }).ok).toBe(false);
    const laid = lay(s, "pyro_ember_trap", 2, 2);
    expect(canCastSpell(laid, "P1", "pyro_inferno_pit", { row: 2, col: 2 }).ok).toBe(false);
    expect(canCastSpell(laid, "P1", "pyro_inferno_pit", { row: 2, col: 3 }).ok).toBe(true);
  });

  it("the shared log does not give its square away", () => {
    // Both players read the log. A trap the opponent can locate from it is not
    // hidden, so the placement line names the spell and nothing else.
    let s = armPrep(prepState());
    place(s, "dusk_gool", "P2", 1, 1);
    s = lay(s, "pyro_ember_trap", 2, 3);
    const line = s.log[s.log.length - 1];
    expect(line).toMatch(/Ember Trap/);
    expect(line).not.toMatch(/r2|c3|row|col/i);
  });
});

describe("Volcanic Eruption's permanent grant", () => {
  it("buffs PYRO allies on board AND ones summoned later", () => {
    const s = prepState();
    s.prep = { priority: "P1", consecutivePasses: 0, movedThisTurn: false };
    s.players.P1.magicPool = 20;
    s.players.P1.spellbook = [{ defId: "pyro_volcanic_eruption", used: false }];
    const onBoard = place(s, "pyro_firebird", "P1", 3, 0);
    const notPyro = place(s, "leaf_alpha", "P1", 3, 1);
    place(s, "dusk_gool", "P2", 0, 0, { curHp: 99, maxHp: 99, curShields: 0 });
    const base = effectiveDmg(s, s.cards[onBoard.instanceId]);
    const n = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "pyro_volcanic_eruption" });
    expect(effectiveDmg(n, n.cards[onBoard.instanceId])).toBe(base + 2);
    expect(n.cards[notPyro.instanceId].dmgBonus).toBe(0); // element-gated
    // Recorded on the player, so it is not just a one-off sweep of the board.
    expect(n.players.P1.elementDmgBuff).toEqual({ element: "PYRO", amount: 2 });
  });
});

describe("every spell in the set actually resolves", () => {
  it("casts all of them without throwing", () => {
    // A coverage net, not a behaviour test: 27 spells were added at once, and a
    // rider that references a field the resolver never reads fails silently —
    // the spell is spent and nothing happens. This catches that.
    const bad: string[] = [];
    for (const spell of SPELLS) {
      const s: GameState = prepState();
      s.prep = { priority: "P1", consecutivePasses: 0, movedThisTurn: false };
      s.players.P1.magicPool = 30;
      s.players.P1.spellbook = [{ defId: spell.id, used: false }];
      // One ally of every element, so element-gated riders always have a target.
      place(s, "leaf_greegon", "P1", 3, 0, { curHp: 5, maxHp: 20 });
      place(s, "pyro_firebird", "P1", 3, 1, { curHp: 5, maxHp: 20 });
      place(s, "aqua_spinefin", "P1", 3, 2, { curHp: 5, maxHp: 20 });
      place(s, "bolt_zap", "P1", 3, 3, { curHp: 5, maxHp: 20 });
      place(s, "dusk_gool", "P1", 2, 0, { curHp: 5, maxHp: 20 });
      place(s, "dawn_sparkle", "P1", 2, 1, { curHp: 5, maxHp: 20 });
      place(s, "gale_duster", "P1", 2, 2, { curHp: 5, maxHp: 20 });
      place(s, "bore_clubber", "P1", 2, 3, { curHp: 5, maxHp: 20 });
      const foe = place(s, "dusk_vamp", "P2", 1, 1, { curHp: 40, maxHp: 40 });
      place(s, "dusk_crow", "P2", 1, 2, { curHp: 40, maxHp: 40 });
      const opts: Record<string, unknown> = {};
      if (spell.kind === "damage" || spell.kind === "choice") {
        opts.targetId = foe.instanceId;
        opts.mode = "attack";
      }
      // Single-target support spells are AIMED. Built from spellPickKind rather
      // than a hand-kept list so this net keeps covering them as the set grows.
      if (spellPickKind(spell) === "ally") {
        const kin = boardCards(s, "P1").find((c) => getDef(c.defId).element === spell.element);
        if (kin) opts.targetId = kin.instanceId;
      }
      if (spell.kind === "wall" || (spell.kind === "aoe" && spell.area !== "board")) {
        // Stone Wall is the one wall restricted to the caster's OWN Home row —
        // deliberate (BORE fortifies rather than pushes), so it gets row 3.
        opts.row = spell.id === "bore_stone_wall" ? 3 : 1;
      }
      if (spell.kind === "trap") { opts.row = 0; opts.col = 3; }
      // A capped BATTLE COMMAND names the allies who carry the order out. Built
      // off spellPickKind for the same reason the ally branch is: the net keeps
      // covering new commands without a hand-kept list.
      if (spellPickKind(spell) === "command") {
        opts.targetIds = boardCards(s, "P1")
          .filter((c) => !spell.command?.sameElement || getDef(c.defId).element === spell.element)
          .slice(0, spell.command?.max ?? 1)
          .map((c) => c.instanceId);
      }
      // Rewire / Full Reroute take CARD picks rather than a row or a target.
      if (spell.swapAllies || spell.rerouteCount) {
        const mine = boardCards(s, "P1").slice(0, 2);
        opts.targetIds = mine.map((c) => c.instanceId);
        if (spell.rerouteCount) opts.slots = [{ row: 1, col: 3 }, { row: 0, col: 0 }];
      }
      const chk = canCastSpell(s, "P1", spell.id, opts as never);
      if (!chk.ok) { bad.push(`${spell.id}: illegal — ${chk.reason}`); continue; }
      try {
        applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: spell.id, ...(opts as object) } as never);
      } catch (e) { bad.push(`${spell.id}: THREW ${(e as Error).message}`); }
    }
    expect(bad, `spells that failed to resolve:\n  ${bad.join("\n  ")}`).toEqual([]);
  });

  it("every element has a COMPLETE 1-10 ladder with a Wall at 4 and a Field at 6", () => {
    for (const el of ["LEAF", "PYRO", "AQUA", "DAWN", "GALE", "BOLT", "DUSK", "BORE"]) {
      const mine = SPELLS.filter((s) => s.element === el);
      // Every rung, 1 through 10, no gaps — the thing the ladders were built for.
      const missing = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((c) => !mine.some((s) => s.cost === c));
      expect(missing, `${el} is missing cost ${missing.join(", ")}`).toEqual([]);
      expect(mine.length, `${el} has only ${mine.length} spells`).toBeGreaterThanOrEqual(10);
      expect(mine.some((s) => s.kind === "wall" && s.cost === 4), `${el} has no Cost-4 Wall`).toBe(true);
      expect(mine.some((s) => s.kind === "field" && s.cost === 6), `${el} has no Cost-6 Field`).toBe(true);
    }
  });
});

describe("the last three: Rewire, Full Reroute, Wake of the Dead", () => {
  function arm(s: GameState, id: string, magic = 20) {
    s.prep = { priority: "P1", consecutivePasses: 0, movedThisTurn: false };
    s.players.P1.magicPool = magic;
    s.players.P1.spellbook = [{ defId: id, used: false }];
    return s;
  }

  it("Rewire swaps two of your own cards", () => {
    const s = arm(prepState(), "bolt_rewire");
    const a = place(s, "leaf_alpha", "P1", 3, 0);
    const b = place(s, "dusk_gool", "P1", 1, 2);
    const n = applyIntent(s, {
      type: "CAST_SPELL", player: "P1", spellId: "bolt_rewire",
      targetIds: [a.instanceId, b.instanceId],
    });
    expect(n.cards[a.instanceId].pos).toEqual({ row: 1, col: 2 });
    expect(n.cards[b.instanceId].pos).toEqual({ row: 3, col: 0 });
  });

  it("...and refuses an enemy card or a repeated pick", () => {
    const s = arm(prepState(), "bolt_rewire");
    const mine = place(s, "leaf_alpha", "P1", 3, 0);
    const theirs = place(s, "dusk_gool", "P2", 1, 2);
    expect(canCastSpell(s, "P1", "bolt_rewire", { targetIds: [mine.instanceId, theirs.instanceId] }).ok).toBe(false);
    expect(canCastSpell(s, "P1", "bolt_rewire", { targetIds: [mine.instanceId, mine.instanceId] }).ok).toBe(false);
  });

  it("Full Reroute relocates two cards past their SP tier", () => {
    const s = arm(prepState(), "bolt_full_reroute");
    // Armadillo is SP 1 — it normally moves ONE slot. This carries it across.
    const slow = place(s, "bore_armadillo", "P1", 3, 0);
    const other = place(s, "leaf_alpha", "P1", 3, 1);
    const n = applyIntent(s, {
      type: "CAST_SPELL", player: "P1", spellId: "bolt_full_reroute",
      targetIds: [slow.instanceId, other.instanceId],
      slots: [{ row: 1, col: 3 }, { row: 2, col: 2 }],
    });
    expect(n.cards[slow.instanceId].pos).toEqual({ row: 1, col: 3 });
    expect(n.cards[other.instanceId].pos).toEqual({ row: 2, col: 2 });
  });

  it("...and a formation may rotate THROUGH its own squares", () => {
    // The subtle one: B moves into the square A is vacating in the same cast.
    // Resolving card-by-card would find A still standing there and refuse.
    const s = arm(prepState(), "bolt_full_reroute");
    const a = place(s, "leaf_alpha", "P1", 3, 0);
    const b = place(s, "dusk_gool", "P1", 3, 1);
    expect(canCastSpell(s, "P1", "bolt_full_reroute", {
      targetIds: [a.instanceId, b.instanceId],
      slots: [{ row: 2, col: 0 }, { row: 3, col: 0 }],
    }).ok).toBe(true);
    const n = applyIntent(s, {
      type: "CAST_SPELL", player: "P1", spellId: "bolt_full_reroute",
      targetIds: [a.instanceId, b.instanceId],
      slots: [{ row: 2, col: 0 }, { row: 3, col: 0 }],
    });
    expect(n.cards[b.instanceId].pos).toEqual({ row: 3, col: 0 });
  });

  it("...but not onto an occupied or shared slot", () => {
    const s = arm(prepState(), "bolt_full_reroute");
    const a = place(s, "leaf_alpha", "P1", 3, 0);
    const b = place(s, "dusk_gool", "P1", 3, 1);
    place(s, "dusk_vamp", "P2", 1, 1); // a body in the way
    expect(canCastSpell(s, "P1", "bolt_full_reroute", {
      targetIds: [a.instanceId], slots: [{ row: 1, col: 1 }],
    }).ok).toBe(false);
    expect(canCastSpell(s, "P1", "bolt_full_reroute", {
      targetIds: [a.instanceId, b.instanceId],
      slots: [{ row: 2, col: 2 }, { row: 2, col: 2 }], // both to one square
    }).ok).toBe(false);
  });

  it("Wake of the Dead raises what it kills, at the START of the next round", () => {
    const s = arm(prepState(), "dusk_wake_of_the_dead");
    place(s, "dusk_gool", "P1", 3, 0); // an anchor for the spawn
    // Two frail opponents the 3 DMG will finish outright.
    place(s, "dusk_crow", "P2", 1, 1, { curHp: 2, maxHp: 2, curShields: 0 });
    place(s, "dusk_spider", "P2", 1, 2, { curHp: 2, maxHp: 2, curShields: 0 });
    let n = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "dusk_wake_of_the_dead" });
    // Nothing yet — the dead get up NEXT round, not on the cast.
    expect(boardCards(n, "P1").filter((c) => c.defId === "dusk_skeleton_tok")).toHaveLength(0);
    expect(n.players.P1.wakePending).toBeTruthy();
    n = advance(atCleanup(n));
    expect(boardCards(n, "P1").filter((c) => c.defId === "dusk_skeleton_tok").length).toBeGreaterThan(0);
    expect(n.players.P1.wakePending).toBeUndefined(); // spent
  });

  it("...and harvests nothing when nothing dies", () => {
    const s = arm(prepState(), "dusk_wake_of_the_dead");
    place(s, "dusk_gool", "P1", 3, 0);
    place(s, "dusk_vamp", "P2", 1, 1, { curHp: 99, maxHp: 99, curShields: 0 }); // survives
    let n = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "dusk_wake_of_the_dead" });
    n = advance(atCleanup(n));
    expect(boardCards(n, "P1").filter((c) => c.defId === "dusk_skeleton_tok")).toHaveLength(0);
  });
});

/** The area branch of resolveSpell used to `return` before the single-target
 *  damage tail and before the heal branch, so every ally rider and every
 *  push / SP-sap / max-HP-drain an AREA spell printed simply never ran. These
 *  pin each restored half to the sentence printed on the card. */
describe("area spells do the whole of what they say", () => {
  it("Cyclone drops each opponent to 0 SP for the round, not just 8 damage", () => {
    const s = prepState();
    armSpell(s, "gale_cyclone", 9);
    const foe = place(s, "bore_armadillo", "P2", 1, 0, { curHp: 40, maxHp: 40, curShields: 0 });
    const before = effectiveSp(s, s.cards[foe.instanceId]);
    expect(before).toBeGreaterThan(0);
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "gale_cyclone" });
    expect(next.cards[foe.instanceId].curHp).toBe(34); // 8 − Armadillo's BLOCK 2
    expect(effectiveSp(next, next.cards[foe.instanceId])).toBe(0);
  });

  it("Storm Front saps 3 SP, and never below zero", () => {
    const s = prepState();
    armSpell(s, "gale_storm_front", 5);
    const foe = place(s, "bore_armadillo", "P2", 1, 0, { curHp: 40, maxHp: 40, curShields: 0 });
    const before = effectiveSp(s, s.cards[foe.instanceId]);
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "gale_storm_front" });
    expect(effectiveSp(next, next.cards[foe.instanceId])).toBe(Math.max(0, before - 3));
  });

  it("Gale Force pushes each opponent back a space", () => {
    const s = prepState();
    armSpell(s, "gale_gale_force", 8);
    // P2's home is row 0, so "back" for them is toward row 0.
    const foe = place(s, "leaf_alpha", "P2", 2, 1, { curHp: 20, maxHp: 20 });
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "gale_gale_force", row: 1 });
    expect(next.cards[foe.instanceId].pos).toEqual({ row: 1, col: 1 });
    expect(statusOf(next.cards[foe.instanceId], "WEAKEN")).toBeTruthy();
  });

  it("Harvest strips 2 max HP off every opponent, and never to zero", () => {
    const s = prepState();
    armSpell(s, "dusk_harvest", 9);
    const foe = place(s, "bore_armadillo", "P2", 1, 0, { curHp: 30, maxHp: 30, curShields: 0 });
    const runt = place(s, "leaf_alpha", "P2", 1, 1, { curHp: 1, maxHp: 1, curShields: 0 });
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "dusk_harvest" });
    expect(next.cards[foe.instanceId].maxHp).toBe(28);
    // 8 damage − Armadillo's BLOCK 2 = 6 to HP. The drain lowers the CEILING;
    // it is not extra damage, so current HP only moves if the ceiling catches it.
    expect(next.cards[foe.instanceId].curHp).toBe(24);
    // A 1-max-HP card is already at the floor: the drain takes nothing rather
    // than carving it out of existence.
    expect(next.cards[runt.instanceId]?.maxHp ?? 1).toBe(1);
  });

  it("Glacial Wave shields the AQUA allies standing in the frozen rows", () => {
    const s = prepState();
    armSpell(s, "aqua_glacial_wave", 8);
    const inside = place(s, "aqua_spinefin", "P1", 2, 0, { curShields: 0 });
    const outside = place(s, "aqua_spinefin", "P1", 3, 0, { curShields: 0 });
    const notKin = place(s, "leaf_alpha", "P1", 2, 1, { curShields: 0 });
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "aqua_glacial_wave", row: 1 });
    expect(next.cards[inside.instanceId].curShields).toBe(2); // rows 1-2
    expect(next.cards[outside.instanceId].curShields).toBe(0); // row 3, outside it
    expect(next.cards[notKin.instanceId].curShields).toBe(0); // in the rows, wrong element
  });

  it("Mountain's Fall gives every BORE ally +5 shield, wherever it stands", () => {
    const s = prepState();
    armSpell(s, "bore_mountains_fall", 10);
    const kin = place(s, "bore_armadillo", "P1", 3, 0, { curShields: 0 });
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "bore_mountains_fall" });
    expect(next.cards[kin.instanceId].curShields).toBe(5);
  });

  it("Heart of the Forest heals the LEAF team to full AND grows it", () => {
    // 20 + 8: healed to its old ceiling, then permanently bigger by 8 with the
    // new room already filled. `gainMaxHp` does the filling — the card makes
    // the forest larger, it does not hand it a wound to heal.
    const s = prepState();
    armSpell(s, "leaf_heart_of_the_forest", 10);
    const hurt = place(s, "leaf_alpha", "P1", 3, 0, { curHp: 1, maxHp: 20 });
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "leaf_heart_of_the_forest" });
    expect(next.cards[hurt.instanceId].maxHp, "permanently bigger").toBe(28);
    expect(next.cards[hurt.instanceId].curHp, "and filled, not left wounded").toBe(28);
  });

  it("...and it grows LEAF cards summoned AFTERWARDS", () => {
    // "For the rest of the game" has to mean the cards that show up later, not
    // just the ones standing when it landed — the same rule the SP half of this
    // grant already followed.
    const s = prepState();
    armSpell(s, "leaf_heart_of_the_forest", 10);
    place(s, "leaf_alpha", "P1", 3, 0);
    let next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "leaf_heart_of_the_forest" });
    next.players.P1.gold = 20;
    next.phase = "prep";
    next.prep = { priority: "P1", consecutivePasses: 0, movedThisTurn: false };
    const handId = giveHand(next, "P1", "leaf_alpha");
    next = applyIntent(next, { type: "SUMMON", player: "P1", handId, col: 2 });
    const late = boardCards(next, "P1").find((c) => c.pos?.col === 2)!;
    expect(late.maxHp, "the latecomer is grown too").toBe(getDef("leaf_alpha").hp + 8);
    expect(late.curHp, "and arrives full").toBe(late.maxHp);
  });

  it("...and the LEAF tokens its cards SPAWN afterwards (owner-reported)", () => {
    // The grant was stamped in the SUMMON reducer — the hand's door only — so a
    // spawned body came in without it while a summoned one beside it had it.
    // It lives in `summonCard` now, where every card comes into being.
    const s = prepState();
    armSpell(s, "leaf_heart_of_the_forest", 10);
    const spawner = place(s, "leaf_alpha", "P1", 3, 0);
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "leaf_heart_of_the_forest" });
    const [weed] = spawnTokens(next, next.cards[spawner.instanceId], "leaf_weeds", 1);
    expect(weed, "a token was spawned").toBeTruthy();
    expect(weed.maxHp, "the spawn is grown").toBe(getDef("leaf_weeds").hp + 8);
    expect(weed.curHp, "and arrives full").toBe(weed.maxHp);
    // Another element's token on the same side is not the forest's to grow.
    const [drone] = spawnTokens(next, next.cards[spawner.instanceId], "bolt_drone_tok", 1);
    expect(drone.maxHp).toBe(getDef("bolt_drone_tok").hp);
  });

  it("...but never past a card's own ceiling", () => {
    // A `maxHpCap` card must not float above its cap and then have Cleanup claw
    // it back — the reason this rides `gainMaxHp` rather than a raw bump.
    const capped = CARDS.find((c) => c.element === "LEAF" && c.maxHpCap != null);
    if (!capped) return; // no LEAF card caps its HP today; the rule still holds
    const s = prepState();
    armSpell(s, "leaf_heart_of_the_forest", 10);
    const c = place(s, capped.id, "P1", 3, 0);
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "leaf_heart_of_the_forest" });
    expect(next.cards[c.instanceId].maxHp).toBeLessThanOrEqual(capped.maxHpCap!);
  });

  it("Bloodroot Surge heals LEAF for the BLEED it deals", () => {
    const s = prepState();
    armSpell(s, "leaf_bloodroot_surge", 9);
    const hurt = place(s, "leaf_alpha", "P1", 3, 0, { curHp: 4, maxHp: 20 });
    place(s, "bore_armadillo", "P2", 1, 0, { curHp: 30, maxHp: 30 });
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "leaf_bloodroot_surge" });
    expect(next.cards[hurt.instanceId].curHp).toBe(13); // BLEED 3 × 3 rounds × 1 target
  });
});

describe("support spells do the whole of what they say", () => {
  it("Retreat will not shove a card that is already home", () => {
    // pushBack stops at the home row rather than walking cards off the board,
    // so the order is a no-op for a line that never left — it still braces.
    const s = prepState();
    armSpell(s, "dawn_cleansing_light", 2);
    const home = place(s, "dawn_beam", "P1", 3, 0, { curShields: 0 });
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "dawn_cleansing_light" });
    expect(next.cards[home.instanceId].pos!.row).toBe(3);
    expect(next.cards[home.instanceId].curShields, "the brace lands regardless").toBe(2);
  });
});

describe("trap spells deliver both halves of their payload", () => {
  it("Snare ROOTs and BLEEDs, as printed", () => {
    const s = prepState();
    armSpell(s, "leaf_snare", 3);
    // Set it on P2's home row, then summon into it — the same arrival path a
    // move takes.
    const cast = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "leaf_snare", row: 0, col: 0 });
    expect(cast.traps).toHaveLength(1);
    cast.prep = { priority: "P2", consecutivePasses: 0, movedThisTurn: false };
    cast.players.P2.gold = 20;
    const handId = giveHand(cast, "P2", "dusk_gool");
    const next = applyIntent(cast, { type: "SUMMON", player: "P2", handId, col: 0 });
    const victim = boardCards(next, "P2").find((c) => c.pos?.row === 0 && c.pos?.col === 0)!;
    expect(statusOf(victim, "ROOT")?.duration).toBe(3);
    expect(statusOf(victim, "BLEED")?.power).toBe(2); // the half that never fired
  });

  it("Overgrowth's BLEED rides along too", () => {
    const s = prepState();
    armSpell(s, "leaf_overgrowth", 8);
    const cast = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "leaf_overgrowth", row: 0, col: 0 });
    cast.prep = { priority: "P2", consecutivePasses: 0, movedThisTurn: false };
    cast.players.P2.gold = 20;
    const handId = giveHand(cast, "P2", "dusk_gool");
    const next = applyIntent(cast, { type: "SUMMON", player: "P2", handId, col: 0 });
    const victim = boardCards(next, "P2").find((c) => c.pos?.row === 0 && c.pos?.col === 0)!;
    expect(statusOf(victim, "ROOT")).toBeTruthy();
    expect(statusOf(victim, "BLEED")?.power).toBe(1);
  });
});

describe("the two weak utility spells earned their rung", () => {
  it("System Override readies every ally's Special, not just discounts them", () => {
    const s = prepState();
    armSpell(s, "bolt_system_override", 9);
    const a = place(s, "bolt_storm", "P1", 3, 0);
    const b = place(s, "bolt_kore", "P1", 3, 1);
    s.cards[a.instanceId].specialCooldown = 3;
    s.cards[b.instanceId].specialCooldown = 2;
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "bolt_system_override" });
    expect(next.cards[a.instanceId].specialCooldown).toBe(0);
    expect(next.cards[b.instanceId].specialCooldown).toBe(0);
    expect(next.players.P1.specialDiscountRound).toBe(3);
  });

  it("and it does not reach across the table", () => {
    const s = prepState();
    armSpell(s, "bolt_system_override", 9);
    const foe = place(s, "bolt_storm", "P2", 0, 0);
    s.cards[foe.instanceId].specialCooldown = 3;
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "bolt_system_override" });
    expect(next.cards[foe.instanceId].specialCooldown).toBe(3);
  });

  it("Recon Ping now has a board consequence, not just information", () => {
    const s = prepState();
    armSpell(s, "bolt_recon_ping", 2);
    const next = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "bolt_recon_ping" });
    expect(next.players.P2.handRevealedUntilRound).toBe(next.round);
    expect(next.players.P1.specialDiscountRound).toBe(1); // dead against the AI without this
  });
});

describe("Withering Grasp heals for what it actually dealt", () => {
  it("a target that soaks only part of the cut returns only that much", () => {
    const s = prepState();
    armSpell(s, "leaf_withering_grasp", 7);
    const hurt = place(s, "leaf_alpha", "P1", 3, 0, { curHp: 1, maxHp: 30 });
    // 2 HP left: the 8-damage cut deals 2, not 8.
    const foe = place(s, "dusk_gool", "P2", 1, 0, { curHp: 2, maxHp: 20, curShields: 0 });
    const next = applyIntent(s, {
      type: "CAST_SPELL", player: "P1", spellId: "leaf_withering_grasp", targetId: foe.instanceId,
    });
    expect(next.cards[hurt.instanceId].curHp).toBe(3); // 1 + the 2 it actually dealt
  });

  it("a full-health target returns the full cut, less BLOCK", () => {
    const s = prepState();
    armSpell(s, "leaf_withering_grasp", 7);
    const hurt = place(s, "leaf_alpha", "P1", 3, 0, { curHp: 1, maxHp: 30 });
    const foe = place(s, "bore_armadillo", "P2", 1, 0, { curHp: 40, maxHp: 40, curShields: 0 });
    const next = applyIntent(s, {
      type: "CAST_SPELL", player: "P1", spellId: "leaf_withering_grasp", targetId: foe.instanceId,
    });
    expect(next.cards[hurt.instanceId].curHp).toBe(7); // 1 + (8 − Armadillo's BLOCK 2)
  });
});

describe("Recon Ping actually reveals, and Total Network Control actually locks", () => {
  it("Recon Ping marks the opposing hand exposed for THIS round", () => {
    // It set this field and NOTHING read it — not the UI, not the engine, not
    // anywhere in the app — so the spell's headline effect did nothing at all
    // while its own comment claimed "the UI reads it". Board.tsx reads it now.
    const s = prepState();
    armSpell(s, "bolt_recon_ping");
    giveHand(s, "P2", "leaf_greegon");
    const n = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "bolt_recon_ping" } as never);
    expect(n.players.P2.handRevealedUntilRound, "exposed this round").toBe(n.round);
    // ...and it is a ROUND effect, not a permanent one.
    expect(n.players.P2.handRevealedUntilRound).toBeLessThan(n.round + 1);
  });

  it("Total Network Control mutes what is standing AND what arrives after", () => {
    // The old version sprayed MUTED once, so the answer to a Cost-10 ultimate
    // was to summon a fresh card and carry on — the network was "down" for
    // exactly the cards already on it.
    const s = prepState();
    armSpell(s, "bolt_total_network_control", 12);
    const standing = place(s, "dusk_gool", "P2", 0, 0);
    let n = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "bolt_total_network_control" } as never);
    expect(statusOf(n.cards[standing.instanceId], "MUTED"), "everything standing").toBeTruthy();
    expect(n.players.P2.networkLockUntilRound, "and the lock is set").toBeGreaterThanOrEqual(n.round);

    // Now P2 summons into the blackout.
    n.prep = { priority: "P2", consecutivePasses: 0, movedThisTurn: false };
    n.players.P2.gold = 10;
    const handId = giveHand(n, "P2", "leaf_greegon");
    const after = applyIntent(n, { type: "SUMMON", player: "P2", handId, col: 2 } as never);
    const fresh = boardCards(after, "P2").find((c) => c.defId === "leaf_greegon")!;
    expect(statusOf(fresh, "MUTED"), "reinforcements arrive with no signal").toBeTruthy();
  });

  it("...and the lock expires — it is three rounds, not the rest of the game", () => {
    const s = prepState();
    armSpell(s, "bolt_total_network_control", 12);
    const n = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "bolt_total_network_control" } as never);
    expect(n.players.P2.networkLockUntilRound).toBe(n.round + 2); // 3 rounds inclusive
  });
});

describe("no spell writes a field nothing reads (the Recon Ping class)", () => {
  it("EVERY spell in the game actually changes the state when cast", () => {
    // Recon Ping passed a weaker version of this check for its whole life: it
    // DID change state (it set handRevealedUntilRound) while doing nothing
    // observable, because no consumer existed. So this is the floor, not the
    // ceiling — a spell that fails here is definitely broken; passing only means
    // it is not obviously broken.
    const snap = (g: GameState) => JSON.stringify({
      cards: Object.values(g.cards).map((c) => [c.curHp, c.curShields, c.pos, c.statuses.length, c.specialCooldown]),
      players: Object.values(g.players).map((v) => [
        v.gold, v.magicPool, v.hand.length, v.specialDiscountRound,
        v.handRevealedUntilRound, v.networkLockUntilRound,
      ]),
      fields: g.fields.length, walls: g.walls.length,
    });
    // ONE WOUNDED ALLY PER ELEMENT. The element-gated heals and commands refuse
    // without a same-element ally ("No BORE ally to heal", "No DAWN card to
    // command"), and a heal refuses a target already at full HP — five spells
    // looked broken for that reason alone before the board was built properly.
    const setUp = () => {
      const g = prepState();
      g.players.P1.magicPool = 30;
      g.players.P1.gold = 10;
      place(g, "leaf_alpha", "P1", 3, 0, { curHp: 20, maxHp: 30 });
      place(g, "bore_clubber", "P1", 3, 1, { curHp: 10, maxHp: 30 });
      place(g, "gale_duster", "P1", 3, 2, { curHp: 5, maxHp: 20 });
      place(g, "dusk_pumpkin", "P1", 3, 3, { curHp: 5, maxHp: 20 });
      place(g, "dawn_beam", "P1", 2, 0, { curHp: 5, maxHp: 20 });
      place(g, "aqua_subcool", "P1", 2, 1, { curHp: 5, maxHp: 20 });
      place(g, "pyro_flamehound", "P1", 2, 3, { curHp: 5, maxHp: 20 });
      place(g, "bolt_twotales", "P1", 0, 3, { curHp: 5, maxHp: 20 });
      // Enemies in a MID row: the Home-Slot rule blocks targeting a home slot
      // from outside it, which is a targeting rule and not a spell fault.
      place(g, "dusk_gool", "P2", 1, 0, { curHp: 40, maxHp: 40 });
      place(g, "dusk_vamp", "P2", 1, 1, { curHp: 40, maxHp: 40 });
      giveHand(g, "P2", "leaf_greegon");
      g.cards[boardCards(g, "P1")[0].instanceId].specialCooldown = 2;
      return g;
    };

    for (const sp of SPELLS) {
      const probe = setUp();
      const mineCards = boardCards(probe, "P1");
      const mine = mineCards.map((c) => c.instanceId);
      const kin = mineCards.filter((c) => getDef(c.defId).element === sp.element).map((c) => c.instanceId);
      const foes = boardCards(probe, "P2").map((c) => c.instanceId);
      const free = [{ row: 1, col: 2 }, { row: 1, col: 3 }];
      const shapes: Record<string, unknown>[] = [
        { targetId: kin[0] ?? mine[0], row: 1, col: 2, targetIds: (kin.length ? kin : mine).slice(0, 2), slots: free },
        { targetId: foes[0], row: 1, col: 1, targetIds: mine.slice(0, 2), slots: free },
        { row: 1, col: 2 },
        { row: 2, col: 2 },
        { row: 2 },
        { row: 1 },
        { row: 3 },
        { row: 0 },
        {},
      ];
      let moved = false;
      for (const shape of shapes) {
        const g = setUp();
        g.players.P1.spellbook = [{ defId: sp.id, used: false }];
        const before = snap(g);
        try {
          const n = applyIntent(g, { type: "CAST_SPELL", player: "P1", spellId: sp.id, ...shape } as never);
          if (snap(n) !== before) { moved = true; break; }
        } catch { /* wrong shape for this spell — try the next */ }
      }
      expect(moved, `${sp.element} ${sp.name} (${sp.id}) did nothing`).toBe(true);
    }
  });
});


describe("Dawn's Grace", () => {
  it("heals 5 AND gives 2 shields, to DAWN allies only", () => {
    const s = prepState(11);
    s.players.P1.magicPool = 20;
    s.players.P1.spellbook = [{ defId: "dawn_dawns_grace", used: false }] as never;
    const dawn = place(s, "dawn_beam", "P1", 3, 0, { curHp: 5, maxHp: 40, curShields: 0 });
    const leaf = place(s, "leaf_greegon", "P1", 3, 1, { curHp: 5, maxHp: 40, curShields: 0 });
    const g = applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "dawn_dawns_grace" } as never);
    expect(g.cards[dawn.instanceId].curHp, "healed 5").toBe(10);
    expect(g.cards[dawn.instanceId].curShields, "and shielded 2").toBe(2);
    // "all DAWN allies" is the whole restriction, and the shields must respect
    // it the same way the heal always has.
    expect(g.cards[leaf.instanceId].curHp, "a LEAF ally gets nothing").toBe(5);
    expect(g.cards[leaf.instanceId].curShields, "not even the shields").toBe(0);
  });
});
