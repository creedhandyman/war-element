// Milestone 7: specials registry, pool spend, summon-turn lockout, statuses.

import { describe, expect, it } from "vitest";
import { applyIntent } from "../phases";
import { applyStatus, basicAttack, effectiveBasicHits, SPECIAL_HANDLERS } from "../combat";
import {
  aoeRowsHit, areaBlastCells, blastArea, canBasicAttack, canFireSpecial, farRowCells,
  hasFarRow, isActionBlocked, previewOnSummonArea, previewSpecialArea, previewSpecialFarRow, specialIsZone,
  specialAreaShape, specialTargets, splashCells, previewSpecialZoneAhead,
} from "../rules";
import { getSpell } from "../spells";
import { boardCards, effectiveDmg, effectiveSp } from "../state";
import { DUSK_DRAIN } from "../auras";
import { CARDS, getDef } from "../../data/cards";
import { atCleanup, bigPrepState, giveHand, place, prepState, seedForCoins, statusOf } from "./helpers";
import { advance } from "../phases";
import type { GameState } from "../types";

/** Park the battle so `active` is the next card to act, awaiting P1 input. */
function battleWith(s: GameState, activeId: string): GameState {
  s.phase = "battle";
  s.prep = null;
  s.battle = { queue: [activeId], index: 0, awaitingInput: activeId };
  return s;
}

describe("firing specials", () => {
  it("strike: damage + status + self-heal, and the pool is spent", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const a = place(s, "leaf_sumerose", "P1", 2, 0, { curHp: 8, maxHp: 13 }); // Siphoning Slash cost 1
    // Ice Wall, not Armadillo: both BLOCK 2, but LEAF beats BORE on the element wheel.
    const t = place(s, "aqua_icewall", "P2", 1, 0, { curHp: 15, curShields: 4 });
    const next = applyIntent(battleWith(s, a.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetId: t.instanceId,
    });
    // 10 dmg PEN − BLOCK 2 = 8 straight to HP; shields untouched; BLEED 3 applied
    const target = next.cards[t.instanceId];
    expect(target.curHp).toBe(7); // 15 - 8
    expect(target.curShields).toBe(4);
    expect(target.statuses[0]?.kind).toBe("BLEED");
    expect(next.cards[a.instanceId].curHp).toBe(13); // lifesteal 8, capped at maxHp 13 (was 8)
    expect(next.players.P1.magicPool).toBe(4);
  });

  it("strike lifesteal: Nightbriar's Dark Hunting heals for the damage dealt + ROOT 2r", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const a = place(s, "leaf_darth", "P1", 2, 0, { curHp: 5, maxHp: 16 }); // Dark Hunting cost 3
    const t = place(s, "dusk_gool", "P2", 1, 0, { curHp: 20, curShields: 0 });
    const next = applyIntent(battleWith(s, a.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetId: t.instanceId,
    });
    const target = next.cards[t.instanceId];
    expect(target.curHp).toBe(13); // 7 DMG to HP
    expect(target.statuses.find((x) => x.kind === "ROOT")?.duration).toBe(2);
    expect(next.cards[a.instanceId].curHp).toBe(12); // 5 + 7 lifesteal
    expect(next.players.P1.magicPool).toBe(2);
  });

  it("Squanch's Bushwhacker ROOTs every adjacent opponent for 3 rounds", () => {
    const s = prepState();
    s.players.P1.magicPool = 3;
    const sq = place(s, "leaf_squanch", "P1", 2, 1); // Bushwhacker cost 2
    const primary = place(s, "dusk_gool", "P2", 1, 1, { curHp: 20, curShields: 0 });
    const beside = place(s, "bore_armadillo", "P2", 1, 0); // diagonal → still adjacent
    const far = place(s, "dusk_vamp", "P2", 0, 3); // two rows off → out of the thicket
    const next = applyIntent(battleWith(s, sq.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetId: primary.instanceId,
    });
    const root = (id: string) => next.cards[id].statuses.find((x) => x.kind === "ROOT");
    expect(next.cards[primary.instanceId].curHp).toBe(14); // 6 DMG
    expect(root(primary.instanceId)?.duration).toBe(3);
    expect(root(beside.instanceId)?.duration).toBe(3);
    expect(root(far.instanceId)).toBeUndefined();
    expect(next.players.P1.magicPool).toBe(1);
  });

  it("Alpha's Takedown is a repeatable Special again — costs magic, reusable", () => {
    // Alpha is back to Epic, so Takedown is a normal paid Special rather than
    // the one-shot free Talent it carried while the card was demoted to Rare.
    // Numbers derived from the def. This read a flat 14 (20 - 6) and a flat 3
    // magic, so it broke on a re-cost while testing neither the cost nor the
    // damage — what it is actually for is "repeatable, paid, not a Talent".
    const sp = getDef("leaf_alpha").special!;
    const s = prepState();
    s.players.P1.magicPool = sp.cost;
    const a = place(s, "leaf_alpha", "P1", 2, 0);
    const t = place(s, "dusk_gool", "P2", 1, 0, { curHp: 20, curShields: 0 });
    const next = applyIntent(battleWith(s, a.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetId: t.instanceId,
    });
    expect(next.cards[t.instanceId].curHp).toBe(20 - Number(sp.params!.dmg));
    expect(next.cards[t.instanceId].statuses.find((x) => x.kind === "ROOT")?.duration).toBe(3);
    expect(next.players.P1.magicPool).toBe(0);
    expect(next.cards[a.instanceId].talentUsed).toBeFalsy(); // not a one-shot
  });

  it("Takedown tackles: it reaches 2 spaces and closes before it hits", () => {
    // A MELEE card targeting something two squares away. The reach comes from
    // chargeFirst — validSpecialTargets lets a Special that charges before it
    // strikes aim as far as it can travel — NOT from `ranged`, which would have
    // given it the whole board instead of the two spaces the card prints.
    const sp = getDef("leaf_alpha").special!;
    const s = prepState();
    s.players.P1.magicPool = sp.cost;
    const a = place(s, "leaf_alpha", "P1", 3, 0);
    // Two king-steps away and off Alpha's column, so a straight-ahead charge
    // would not reach it — chargeLateral is what tracks it across.
    const far = place(s, "dusk_gool", "P2", 1, 1, { curHp: 30, maxHp: 30, curShields: 0 });
    const next = applyIntent(battleWith(s, a.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: far.instanceId,
    });
    expect(30 - next.cards[far.instanceId].curHp, "the tackle landed").toBe(Number(sp.params!.dmg));
    const moved = next.cards[a.instanceId].pos!;
    expect(moved.row !== 3 || moved.col !== 0, "and Alpha closed to reach it").toBe(true);
  });

  it("barrage: hits every target (Leaf Storm = 3×1 to all)", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const a = place(s, "leaf_fallona", "P1", 2, 0); // Leaf Storm: 1 dmg × 3, all targets
    const t1 = place(s, "dusk_gool", "P2", 1, 0, { curHp: 13 });
    const t2 = place(s, "dusk_ghastly", "P2", 1, 1, { curHp: 19 });
    const t3 = place(s, "bore_smith", "P2", 1, 2, { curHp: 11, curShields: 0 });
    const next = applyIntent(battleWith(s, a.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetId: t1.instanceId,
    });
    expect(next.cards[t1.instanceId].curHp).toBe(10); // 13 − 3
    expect(next.cards[t2.instanceId].curHp).toBe(16); // 19 − 3
    expect(next.cards[t3.instanceId].curHp).toBe(8); // 11 − 3
  });

  it("Sentry's Static Blaster only hits PARALYZED opponents", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const sen = place(s, "bolt_sentry", "P1", 2, 0); // Static Blaster: 5 to all PARALYZED
    const par = place(s, "dusk_gool", "P2", 1, 0, {
      curHp: 20, curShields: 0,
      status: { kind: "PARALYZE", duration: 2, power: 0, source: "BOLT" },
    });
    const free = place(s, "dusk_vamp", "P2", 1, 1, { curHp: 6, curShields: 0 }); // not paralyzed
    const next = applyIntent(battleWith(s, sen.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetId: par.instanceId,
    });
    expect(next.cards[par.instanceId].curHp).toBe(15); // paralyzed → 5 dmg
    expect(next.cards[free.instanceId].curHp).toBe(6); // not paralyzed → untouched
  });

  it("Squall's Extinguisher only fires at foes under 9 HP (execute)", () => {
    // A healthy foe directly ahead is NOT a legal Extinguisher target.
    const s1 = prepState();
    s1.players.P1.magicPool = 5;
    const v1 = place(s1, "gale_vaga", "P1", 2, 0);
    place(s1, "dusk_gool", "P2", 1, 0, { curHp: 20 });
    expect(canFireSpecial(s1, v1.instanceId).ok).toBe(false);

    // A <9-HP foe in the same slot IS a target — and gets executed.
    const s2 = prepState();
    s2.players.P1.magicPool = 5;
    const v2 = place(s2, "gale_vaga", "P1", 2, 0);
    const weak = place(s2, "dusk_vamp", "P2", 1, 0, { curHp: 5, curShields: 0 }); // ground, <9 HP
    expect(canFireSpecial(s2, v2.instanceId).ok).toBe(true);
    const next = applyIntent(battleWith(s2, v2.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetId: weak.instanceId,
    });
    expect(next.cards[weak.instanceId]).toBeUndefined(); // 8 PEN executes the 5-HP foe
  });

  it("Fenix's Phoenix Blast spreads BURN to the target's neighbors", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const f = place(s, "pyro_fenix", "P1", 2, 0); // Ranged; Phoenix Blast 8 + BURN 2 splash
    const target = place(s, "dusk_gool", "P2", 1, 1, { curHp: 20, curShields: 0 });
    const neighbor = place(s, "dusk_vamp", "P2", 1, 0, { curHp: 10, curShields: 0 }); // adjacent
    const far = place(s, "dusk_crow", "P2", 0, 3, { curHp: 5 }); // not adjacent
    const next = applyIntent(battleWith(s, f.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetId: target.instanceId,
    });
    expect(next.cards[target.instanceId].statuses.find((x) => x.kind === "BURN")).toBeTruthy();
    expect(next.cards[neighbor.instanceId].statuses.find((x) => x.kind === "BURN")).toBeTruthy(); // splash
    expect(next.cards[far.instanceId].statuses.find((x) => x.kind === "BURN")).toBeFalsy();
  });

  it("barrage multi-selection: strikes exactly the picked targets, stacking repeats", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    // Star Shower (4 DMG, targets 99). Deliberately NOT Sol — Sol is a
    // single-target 4-hit volley now, and its Incinerate would ramp the numbers.
    const star = place(s, "dawn_star", "P1", 2, 0);
    const t1 = place(s, "dusk_gool", "P2", 1, 0, { curHp: 20, maxHp: 20, curShields: 0 });
    const t2 = place(s, "dusk_ghastly", "P2", 1, 1, { curHp: 20, maxHp: 20, curShields: 0 });
    place(s, "bore_smith", "P2", 1, 2, { curHp: 11 }); // NOT picked — must be untouched
    const next = applyIntent(battleWith(s, star.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetIds: [t1.instanceId, t1.instanceId, t1.instanceId, t2.instanceId], // stack 3 on t1
    });
    expect(next.cards[t1.instanceId].curHp).toBe(5); // 3 strikes × 5 (4, +25% DAWN→DUSK)
    expect(next.cards[t2.instanceId].curHp).toBe(15); // 1 strike
    expect(next.cards[star.instanceId]).toBeTruthy();
    expect(next.log.filter((l) => l.includes("Smith")).length).toBe(0);
  });

  it("Sol's Pyro Ball Barrage is 4 hits on ONE target, and Incinerate ramps them", () => {
    const s = prepState();
    s.players.P1.magicPool = 3;
    const sol = place(s, "pyro_sol", "P1", 2, 0);
    const foe = place(s, "dusk_gool", "P2", 1, 0, { curHp: 40, maxHp: 40, curShields: 0 });
    const bystander = place(s, "dusk_vamp", "P2", 1, 1, { curHp: 20, maxHp: 20 });
    const next = applyIntent(battleWith(s, sol.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetId: foe.instanceId,
    });
    // 3 + 4 + 5 + 6 = 18. Flat it would be 12 — the ramp is the point, and it
    // only exists because the volley stays on one target.
    expect(next.cards[foe.instanceId].curHp).toBe(22);
    expect(next.cards[bystander.instanceId].curHp).toBe(20); // single-target now
  });

  it("barrage rejects more picks than the special allows", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const sol = place(s, "pyro_sol", "P1", 2, 0); // Pyro Ball Barrage: up to 4 targets
    const t = place(s, "dusk_gool", "P2", 1, 0, { curHp: 13 });
    expect(() =>
      applyIntent(battleWith(s, sol.instanceId), {
        type: "BATTLE_ACTION",
        player: "P1",
        action: "special",
        targetIds: [t.instanceId, t.instanceId, t.instanceId, t.instanceId, t.instanceId],
      }),
    ).toThrow(/Too many targets/);
  });

  it("multi-hit basic can split hits across targets (and still gate per target)", () => {
    const s = prepState();
    // home row: printed damage (a mid-row attacker would get the +1 hill bonus)
    // Shift rather than Krysteel: this is about the split mechanic, not a card,
    // and Shift is a keyword-free 2×3 — no CRIT to suppress, so the arithmetic
    // stands on its own instead of on a seeded coin.
    // Both targets sit on a ray one space out (straight ahead and diagonal), so
    // the ranged queen-line reach isn't what's under test here.
    const shift = place(s, "bore_shift", "P1", 3, 1, { autoMode: "manual" }); // 3 dmg × 3
    const t1 = place(s, "dusk_gool", "P2", 2, 1, { curHp: 13 });
    const t2 = place(s, "dusk_ghastly", "P2", 2, 2, { curHp: 19, curShields: 1 });
    s.rngState = seedForCoins(false, false, false); // no CRITs muddying the math
    const next = applyIntent(battleWith(s, shift.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "basic",
      targetIds: [t1.instanceId, t1.instanceId, t2.instanceId], // 2 hits + 1 hit
    });
    expect(next.cards[t1.instanceId].curHp).toBe(7); // 13 − 3 − 3
    // t2: 3 − 1 shield = 2 to HP, shield stripped
    expect(next.cards[t2.instanceId].curHp).toBe(17);
    expect(next.cards[t2.instanceId].curShields).toBe(0);
  });

  it("Krysteel's basic is 4 shards of 2 — and strips a shield per shard", () => {
    // The point of the spray is hit COUNT: four separate shield strips off one
    // basic. Also pins the profile itself — a 5th pick must be rejected.
    const s = prepState();
    const krysteel = place(s, "bore_krysteel", "P1", 3, 0, { autoMode: "manual" });
    const bare = place(s, "dusk_gool", "P2", 1, 0, { curHp: 20, curShields: 0 });
    s.rngState = seedForCoins(false, false, false, false, false); // no CRITs muddying the math
    expect(() =>
      applyIntent(battleWith(s, krysteel.instanceId), {
        type: "BATTLE_ACTION",
        player: "P1",
        action: "basic",
        targetIds: Array(5).fill(bare.instanceId), // one too many
      }),
    ).toThrow(/Too many targets/);
    const next = applyIntent(battleWith(s, krysteel.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "basic",
      targetIds: Array(4).fill(bare.instanceId),
    });
    expect(next.cards[bare.instanceId].curHp).toBe(12); // 20 − 4×2

    // Against 3 shields: each shard is eaten by the stack but strips one, so the
    // 4th lands. Three hits' worth of damage buys the opening — that trade is
    // the card's job now.
    const s2 = prepState();
    const k2 = place(s2, "bore_krysteel", "P1", 3, 0, { autoMode: "manual" });
    const w2 = place(s2, "dusk_ghastly", "P2", 1, 0, { curHp: 20, maxHp: 20, curShields: 3 });
    s2.rngState = seedForCoins(false, false, false, false, false);
    const n2 = applyIntent(battleWith(s2, k2.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "basic",
      targetIds: Array(4).fill(w2.instanceId),
    });
    // Shards 1–2 are fully eaten, shard 3 leaks 1 past the last shield, shard 4
    // lands clean for 2 — 3 total. Each still strips one, which is the point.
    expect(n2.cards[w2.instanceId].curShields).toBe(0); // all three stripped
    expect(n2.cards[w2.instanceId].curHp).toBe(17);
  });

  it("at 4 hits Krysteel takes King of the Hill as +1 HIT, not +1 DMG", () => {
    // The threshold nobody would see coming from the stat line: hits < 4 gets
    // +1 DMG in a mid row, 4+ gets +1 HIT instead (MULTI_HIT_BONUS_MIN). The
    // 3×3 → 2×4 swap crossed it, so the mid-row profile went 4×3=12 raw to
    // 2×5=10 — most of the nerf actually lives here, not in the printed 9→8.
    const s = prepState();
    const home = place(s, "bore_krysteel", "P1", 3, 0); // own back row
    const mid = place(s, "bore_krysteel", "P1", 2, 0); // the aggressive slot
    expect(effectiveDmg(s, s.cards[home.instanceId])).toBe(2);
    expect(effectiveBasicHits(s.cards[home.instanceId], s)).toBe(4); // 8 raw
    expect(effectiveDmg(s, s.cards[mid.instanceId])).toBe(2); // NOT 3 — no per-shard bump
    expect(effectiveBasicHits(s.cards[mid.instanceId], s)).toBe(5); // 10 raw
  });

  it("BLOCK 2 zeroes Krysteel's basic outright — the spray's hard counter", () => {
    // The flip side of shard-spray, and sharp enough to be worth pinning down.
    // BLOCK is flat and charged PER SHARD, and it lands BEFORE CRIT doubles —
    // so 2-damage shards into BLOCK 2 is 0, four times over, crits included.
    // A card that shreds shields is blanked by armour instead.
    const s = prepState();
    const krysteel = place(s, "bore_krysteel", "P1", 3, 0, { autoMode: "manual" }); // 2×4
    const armour = place(s, "bore_armadillo", "P2", 1, 0, {
      curHp: 40, maxHp: 40, curShields: 0, // shields off: BLOCK alone is under test
    }); // BLOCK 2
    s.rngState = seedForCoins(true, true, true, true, true); // every CRIT succeeds
    const n = applyIntent(battleWith(s, krysteel.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "basic",
      targetIds: Array(4).fill(armour.instanceId),
    });
    expect(n.cards[armour.instanceId].curHp).toBe(40); // (2−2)×2 crit ×4 = nothing
  });

  it("basic rejects more picks than the card has hits", () => {
    const s = prepState();
    const single = place(s, "leaf_greegon", "P1", 2, 0); // 1 hit
    const t = place(s, "dusk_gool", "P2", 1, 0);
    expect(() =>
      applyIntent(battleWith(s, single.instanceId), {
        type: "BATTLE_ACTION",
        player: "P1",
        action: "basic",
        targetIds: [t.instanceId, t.instanceId],
      }),
    ).toThrow(/Too many targets/);
  });

  it("a single pick still takes the full volley (AI / one-click path)", () => {
    const s = prepState();
    const sol = place(s, "pyro_sol", "P1", 3, 0); // 3 dmg × 3 hits, home row (no hill bonus)
    const t = place(s, "dusk_gool", "P2", 1, 0, { curHp: 20 });
    const next = applyIntent(battleWith(s, sol.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "basic",
      targetId: t.instanceId,
    });
    // all three hits landed; Incinerate ramps each: 3 + 4 + 5 = 12 dealt
    expect(next.cards[t.instanceId].curHp).toBe(8);
  });

  it("statusNova: SLEEPs up to 2 targets; sleepers skip their turns", () => {
    const s = prepState();
    s.players.P2.magicPool = 9;
    const sandman = place(s, "bore_sandman", "P2", 1, 0); // Nightmare cost 4
    const v1 = place(s, "leaf_alpha", "P1", 2, 0);
    const v2 = place(s, "leaf_greegon", "P1", 2, 1);
    s.phase = "battle";
    s.battle = { queue: [sandman.instanceId, v1.instanceId], index: 0, awaitingInput: null };
    let next = advance(s); // AI acts: Nightmare is its best opener vs 2 fresh targets
    expect(next.cards[v1.instanceId].statuses[0]?.kind).toBe("SLEEP");
    expect(next.cards[v2.instanceId].statuses[0]?.kind).toBe("SLEEP");
    // the sleeper's turn: full skip, no wake coin — SLEEP persists
    next = advance(next);
    expect(next.battle?.index).toBe(2);
    expect(next.cards[v1.instanceId].statuses[0]?.kind).toBe("SLEEP");
  });

  it("any hit jolts a sleeper awake (SLEEP removed)", () => {
    const s = prepState();
    const sleeper = place(s, "leaf_greegon", "P1", 2, 0, {
      curHp: 17,
      status: { kind: "SLEEP", duration: 2, power: 0, source: "BORE" },
    });
    const striker = place(s, "dusk_vamp", "P2", 1, 0);
    s.phase = "battle";
    s.battle = { queue: [striker.instanceId], index: 0, awaitingInput: null };
    const next = advance(s); // vamp attacks the sleeping Greegon
    expect(next.cards[sleeper.instanceId].curHp).toBeLessThan(17);
    expect(next.cards[sleeper.instanceId].statuses).toHaveLength(0);
    expect(next.log.some((l) => l.includes("jolted awake"))).toBe(true);
  });

  it("drainMax: Haunt permanently steals max HP and gains shields", () => {
    const s = prepState();
    s.players.P2.magicPool = 4;
    const haunt = place(s, "dusk_haunt", "P2", 1, 0); // Jacked: drain 5, +3 shields
    const fat = place(s, "leaf_greegon", "P1", 2, 0, { curHp: 15, maxHp: 17 });
    place(s, "leaf_nettle", "P1", 2, 1, { curHp: 7, maxHp: 7 }); // skinnier bystander
    s.phase = "battle";
    s.battle = { queue: [haunt.instanceId], index: 0, awaitingInput: null };
    const next = advance(s); // the AI drains the highest-max-HP target
    const target = next.cards[fat.instanceId];
    expect(target.maxHp).toBe(12);
    expect(target.curHp).toBe(12); // clamped down to the new max
    expect(next.cards[haunt.instanceId].maxHp).toBe(18); // 13 + 5 stolen
    expect(next.cards[haunt.instanceId].curShields).toBe(3);
    expect(next.players.P2.magicPool).toBe(2);
  });

  it("onSummon ally buff: Smith reinforces the row directly ahead on summon", () => {
    const s = prepState();
    s.players.P1.gold = 5;
    const ally = place(s, "leaf_greegon", "P1", 2, 0, { curShields: 0 }); // row ahead
    const handId = giveHand(s, "P1", "bore_smith");
    const next = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 0 });
    // Reforged fires on summon and shields allies in the row ahead (Greegon).
    expect(next.cards[ally.instanceId].curShields).toBe(2);
  });

  // Polar Storm, owner 2026-12-16: "give nearby allies 3 shields and deal 5
  // DMG to any nearby opponents" — both halves read the 8 squares around it.
  it("PolarBear's Polar Storm shields touching allies +3 even with no opponent near", () => {
    const s = prepState();
    s.players.P1.gold = 5;
    const ahead = place(s, "leaf_greegon", "P1", 2, 0, { curShields: 0 });
    const beside = place(s, "leaf_greegon", "P1", 3, 1, { curShields: 0 });
    const far = place(s, "leaf_greegon", "P1", 3, 3, { curShields: 0 });
    const handId = giveHand(s, "P1", "aqua_polarbear");
    const next = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 0 });
    expect(next.cards[ahead.instanceId].curShields, "ally ahead").toBe(3);
    expect(next.cards[beside.instanceId].curShields, "ally beside").toBe(3);
    expect(next.cards[far.instanceId].curShields, "ally out of touch").toBe(0);
    const bear = boardCards(next, "P1").find((c) => c.defId === "aqua_polarbear")!;
    expect(bear.curShields, "not itself").toBe(0);
  });

  it("PolarBear's Polar Storm deals 5 to every touching opponent, none further", () => {
    const s = prepState();
    s.players.P1.gold = 5;
    const near = place(s, "dusk_gool", "P2", 2, 1, { curHp: 20, curShields: 0 });
    const away = place(s, "dusk_gool", "P2", 1, 0, { curHp: 20, curShields: 0 });
    const handId = giveHand(s, "P1", "aqua_polarbear");
    const next = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 0 });
    expect(next.cards[near.instanceId].curHp, "diagonal neighbour").toBe(15);
    expect(next.cards[away.instanceId].curHp, "two rows off").toBe(20);
  });
});

describe("ranged specials on melee cards", () => {
  it("WolfBane's Whirlwind Slasher (melee Warrior) hits a far target his basic can't", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const wolf = place(s, "gale_wolfbane", "P1", 2, 0); // Melee, ranged AOE special
    // Both FASTER than WolfBane (spBonus), so Hastened Assault, which rides this
    // Special now, cannot crit them and the reach is all this measures.
    const near = place(s, "dusk_gool", "P2", 1, 0, { curHp: 13, spBonus: 10 }); // melee-reachable
    const far = place(s, "dusk_vamp", "P2", 1, 3, { curHp: 6, spBonus: 10 }); // 3 cols away — melee can't reach
    const next = applyIntent(battleWith(s, wolf.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetIds: [near.instanceId, far.instanceId],
    });
    expect(next.cards[near.instanceId].curHp).toBe(8); // 13 − 5
    expect(next.cards[far.instanceId].curHp).toBe(1); // 6 − 5, reached despite distance
  });

  it("ThunderCat's Claw Surge pounces TOWARD its target, cutting corners", () => {
    // It rides like Shadow Horsemen now: chargeLateral tracks the victim across
    // columns and chargeDiagonal cuts the corner. It used to charge straight
    // forward to (1,0) — two rows closer and still three columns away, which is
    // not how a cat closes a gap.
    const s = prepState();
    s.players.P1.magicPool = 5;
    const tc = place(s, "bolt_thundercat", "P1", 3, 0); // melee, ranged charge-2 special
    const far = place(s, "dusk_gool", "P2", 1, 3, { curHp: 13 }); // far + off-column
    expect(canBasicAttack(s, tc.instanceId)).toBe(false); // melee can't reach it
    const next = applyIntent(battleWith(s, tc.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetIds: [far.instanceId],
    });
    expect(next.cards[far.instanceId].curHp).toBe(5); // 13 − 8 (reached via ranged)
    // Two diagonal steps: (3,0) → (2,1) → (1,2), i.e. adjacent to the target
    // rather than parked in its old column.
    expect(next.cards[tc.instanceId].pos).toEqual({ row: 1, col: 2 });
    const d = (p: { row: number; col: number }) =>
      Math.max(Math.abs(p.row - 1), Math.abs(p.col - 3));
    expect(d(next.cards[tc.instanceId].pos!), "ends up next to its prey").toBe(1);
    expect(d({ row: 3, col: 0 }), "started three away").toBe(3);
  });

  // BlackBeard is a RANGED Warrior now, so he no longer demonstrates the
  // "melee card with a ranged Special" case (WolfBane and ThunderCat above still
  // do). What's worth pinning instead is his new Scalding Shot: the basic itself
  // sears, on top of the Cannon's heavier SCALD.
  it("BlackBeard's basic sears at range — Scalding Shot leaves SCALD", () => {
    const s = prepState();
    const bb = place(s, "aqua_blackbeard", "P1", 2, 0); // a Mid row: +1 King of the Hill
    const far = place(s, "dusk_gool", "P2", 1, 1, { curHp: 30, maxHp: 30, curShields: 0 });
    // Derived, not typed. This read a flat 6 (printed 5 + 1 hill) and broke when
    // BlackBeard gained the Pirate aura — which is +1 DMG to Pirates, and he is
    // one, so it applies to himself. The test is about SCALD and reach; pinning
    // his damage total made it a test of every buff he might ever carry.
    const expected = effectiveDmg(s, s.cards[bb.instanceId]);
    expect(expected, "hill and crew both counted").toBeGreaterThan(getDef("aqua_blackbeard").dmg);
    basicAttack(s, bb.instanceId, far.instanceId);
    expect(30 - s.cards[far.instanceId].curHp).toBe(expected);
    expect(statusOf(s.cards[far.instanceId], "SCALD")?.power).toBe(1);
  });
});

describe("card-text audit fixes", () => {
  it("Krysteel's Krystal Rain CRITs every unshielded target (barrage crit)", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    s.rngState = seedForCoins(true, true, true); // all crits land
    const krysteel = place(s, "bore_krysteel", "P1", 2, 0); // 3 dmg CRIT, all targets
    const t1 = place(s, "dusk_gool", "P2", 1, 0, { curHp: 13, curShields: 0 });
    const t2 = place(s, "dusk_vamp", "P2", 1, 1, { curHp: 13, curShields: 0 });
    const next = applyIntent(battleWith(s, krysteel.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
    });
    expect(next.cards[t1.instanceId].curHp).toBe(7); // 3 → doubled to 6
    expect(next.cards[t2.instanceId].curHp).toBe(7);
  });

  it("Gool's Spook FRIGHTENs on a basic hit (passive rider, no Special)", () => {
    const s = prepState();
    const gool = place(s, "dusk_gool", "P1", 2, 0);
    const foe = place(s, "bore_smith", "P2", 1, 1, { curHp: 11 }); // beside → gets pushed back
    basicAttack(s, gool.instanceId, foe.instanceId);
    expect(foe.statuses.some((x) => x.kind === "FRIGHTEN")).toBe(true);
  });
});

describe("GALE / BOLT lockdown & disruption", () => {
  it("Klipso's Tranq Feather Blade STUNs (full skip) the target", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const klipso = place(s, "gale_klipso", "P1", 2, 0);
    const foe = place(s, "dusk_gool", "P2", 1, 0, { curHp: 13, curShields: 4 });
    const next = applyIntent(battleWith(s, klipso.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
    });
    expect(next.cards[foe.instanceId].curHp).toBe(3); // 10 PEN ignores shields
    expect(next.cards[foe.instanceId].curShields).toBe(4);
    expect(isActionBlocked(next.cards[foe.instanceId])).toBe(true); // STUN = can't act
  });

  it("Dreadgaze's Vision of Fear WEAKENs every reachable opponent", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const guan = place(s, "gale_guan", "P1", 2, 0);
    const f1 = place(s, "dusk_gool", "P2", 1, 0); // adjacent to Dreadgaze (melee reach)
    const f2 = place(s, "dusk_vamp", "P2", 1, 1); // adjacent (diagonal)
    const next = applyIntent(battleWith(s, guan.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
    });
    expect(next.cards[f1.instanceId].statuses[0]?.kind).toBe("WEAKEN");
    expect(next.cards[f2.instanceId].statuses[0]?.kind).toBe("WEAKEN");
    // (WEAKEN's −25% damage math is covered in statuses.test.ts)
  });

  it("Ricochet's Static Toss PARALYZEs; a paralyzed card coin-flips to act", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const zagphu = place(s, "bolt_zagphu", "P1", 2, 0);
    const foe = place(s, "dusk_gool", "P2", 1, 0, { curHp: 13 });
    const next = applyIntent(battleWith(s, zagphu.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
    });
    expect(next.cards[foe.instanceId].curHp).toBe(5); // 13 − 8
    expect(next.cards[foe.instanceId].statuses[0]?.kind).toBe("PARALYZE");
  });

  it("Webster's basic MUTES the target (no Specials)", () => {
    const s = prepState();
    const webster = place(s, "bolt_webster", "P1", 2, 0); // MUTED on hit
    const foe = place(s, "dusk_gool", "P2", 1, 0, { curHp: 13 });
    basicAttack(s, webster.instanceId, foe.instanceId);
    expect(foe.statuses.some((x) => x.kind === "MUTED")).toBe(true);
  });
});

describe("AQUA / DAWN handlers", () => {
  it("barrage applies a status to each target (Owl Hail freezes the row)", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const owlette = place(s, "aqua_owlette", "P1", 2, 0); // 4 dmg, FREEZE 1, 3 targets
    const a = place(s, "dusk_gool", "P2", 1, 0, { curHp: 13 });
    const b = place(s, "dusk_vamp", "P2", 1, 1, { curHp: 6 });
    const next = applyIntent(battleWith(s, owlette.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
    });
    expect(next.cards[a.instanceId].curHp).toBe(9);
    expect(next.cards[b.instanceId].curHp).toBe(2);
    expect(next.cards[a.instanceId].statuses[0]?.kind).toBe("FREEZE");
    expect(next.cards[b.instanceId].statuses[0]?.kind).toBe("FREEZE");
  });

  it("a targets:99 AOE special hits every reachable target at once (Star Shower)", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const star = place(s, "dawn_star", "P1", 2, 0); // Star Shower: 4 dmg, BLIND, targets 99
    const t1 = place(s, "dusk_gool", "P2", 1, 0, { curHp: 13 });
    const t2 = place(s, "dusk_vamp", "P2", 1, 1, { curHp: 6 });
    const t3 = place(s, "dusk_ghastly", "P2", 1, 2, { curHp: 19 });
    // The UI fires an AOE special with the full target list in one action.
    const next = applyIntent(battleWith(s, star.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetIds: [t1.instanceId, t2.instanceId, t3.instanceId],
    });
    // 4 DMG, +25% DAWN→DUSK = 5 to each.
    expect(next.cards[t1.instanceId].curHp).toBe(8);
    expect(next.cards[t2.instanceId].curHp).toBe(1);
    expect(next.cards[t3.instanceId].curHp).toBe(14);
    for (const t of [t1, t2, t3])
      expect(next.cards[t.instanceId].statuses[0]?.kind).toBe("BLIND");
    expect(next.players.P1.magicPool).toBe(3); // fired exactly once (cost 2)
  });

  it("Eclipse's High Noon Revolver is a 7×1 volley on every target (shreds shields)", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const clipsey = place(s, "dawn_clipsey", "P1", 2, 0); // 1 dmg × 7, targets 99
    const t1 = place(s, "dusk_gool", "P2", 1, 0, { curHp: 13, curShields: 3 });
    const t2 = place(s, "dusk_vamp", "P2", 1, 1, { curHp: 6 });
    const next = applyIntent(battleWith(s, clipsey.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetIds: [t1.instanceId, t2.instanceId],
    });
    // t1: 3 shields eat the first 3 hits (0 to HP each, stripped), then 4 hits × 1 = 4
    expect(next.cards[t1.instanceId].curShields).toBe(0);
    expect(next.cards[t1.instanceId].curHp).toBe(9); // 13 − 4
    // t2: no shields, 7 × 1 = 7 to a 6-HP body → dies
    expect(next.cards[t2.instanceId]).toBeUndefined();
  });

  it("heal restores allies (Solstice's Daybreak heals the team)", () => {
    const s = prepState();
    s.players.P1.magicPool = 4;
    const solstice = place(s, "dawn_solstice", "P1", 2, 0);
    const hurt1 = place(s, "leaf_greegon", "P1", 3, 0, { curHp: 5, maxHp: 17 });
    const hurt2 = place(s, "pyro_tiki", "P1", 3, 1, { curHp: 3, maxHp: 16 });
    place(s, "dusk_gool", "P2", 0, 0);
    const next = applyIntent(battleWith(s, solstice.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
    });
    expect(next.cards[hurt1.instanceId].curHp).toBe(10); // +5
    expect(next.cards[hurt2.instanceId].curHp).toBe(8); // +5
  });

  it("Empyrean's Golden Courage heals AND cleanses the team", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const dawn = place(s, "dawn_dawn", "P1", 2, 0);
    const ally = place(s, "leaf_greegon", "P1", 3, 0, {
      curHp: 10,
      maxHp: 17,
      status: { kind: "FREEZE", duration: 2, power: 0, source: "AQUA" },
    });
    place(s, "dusk_gool", "P2", 0, 0);
    const next = applyIntent(battleWith(s, dawn.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
    });
    expect(next.cards[ally.instanceId].curHp).toBe(15); // +5
    expect(next.cards[ally.instanceId].statuses).toHaveLength(0); // cleansed
  });

  it("Polar King's nova FREEZEs reachable opponents", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const polarKing = place(s, "aqua_polarking", "P1", 2, 0);
    const foe = place(s, "pyro_ember_scorpion", "P2", 1, 0, { curHp: 8 });
    const next = applyIntent(battleWith(s, polarKing.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
    });
    expect(next.cards[foe.instanceId].statuses[0]?.kind).toBe("FREEZE");
  });

  it("FREEZE halves damage (round down) and pins SP", () => {
    const s = prepState();
    // home row: isolate FREEZE from the Mid-row King-of-the-Hill +1
    const foe = place(s, "pyro_ember_scorpion", "P2", 0, 0, { curHp: 8 }); // 9 dmg base
    applyStatus(s, foe, "FREEZE", 2, 0, "AQUA");
    expect(effectiveSp(s, foe)).toBe(0);
    expect(effectiveDmg(s, foe)).toBe(4); // floor(9 × 0.5)
  });
});

describe("legendaries", () => {
  it("Volcanon's Eruption is a 5-hit shred that strips a full shield stack", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const volcanon = place(s, "pyro_volcanon", "P1", 2, 0);
    const t = place(s, "dusk_vamp", "P2", 1, 0, { curHp: 15, maxHp: 15, curShields: 4 });
    const next = applyIntent(battleWith(s, volcanon.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
    });
    // 5 hits of 3 vs 4 shields: hits 1-2 gated to 0, hit 3 lands 1, hit 4 lands 2,
    // hit 5 lands 3; all 4 shields stripped. 6 total to HP.
    expect(next.cards[t.instanceId].curShields).toBe(0);
    expect(next.cards[t.instanceId].curHp).toBe(9);
    expect(next.players.P1.magicPool).toBe(2);
  });

  it("Skelider's Piercing Charge is a 15 PEN nuke (ignores shields)", () => {
    const s = prepState();
    s.players.P2.magicPool = 6;
    const skelider = place(s, "dusk_skelider", "P2", 1, 0);
    const t = place(s, "leaf_greegon", "P1", 2, 0, { curHp: 17, maxHp: 17, curShields: 5 });
    const next = applyIntent(battleWith(s, skelider.instanceId), {
      type: "BATTLE_ACTION",
      player: "P2",
      action: "special",
    });
    expect(next.cards[t.instanceId].curHp).toBe(2); // 17 − 15, shields untouched
    expect(next.cards[t.instanceId].curShields).toBe(5);
  });

  it("Bearocks' Hibernation makes every negative status fizzle", () => {
    const s = prepState();
    const bearocks = place(s, "bore_bearocks", "P2", 1, 0);
    applyStatus(s, bearocks, "ROOT", 3, 0, "LEAF");
    applyStatus(s, bearocks, "BURN", 2, 3, "PYRO");
    expect(bearocks.statuses).toHaveLength(0);
    expect(s.log.some((l) => l.includes("immune to status"))).toBe(true);
  });

  it("Bearocks' Blunt Bash still SLEEPs a normal target", () => {
    const s = prepState();
    s.players.P2.magicPool = 6;
    const bearocks = place(s, "bore_bearocks", "P2", 1, 0);
    const t = place(s, "leaf_greegon", "P1", 2, 0, { curHp: 17, maxHp: 17 });
    const next = applyIntent(battleWith(s, bearocks.instanceId), {
      type: "BATTLE_ACTION",
      player: "P2",
      action: "special",
    });
    expect(next.cards[t.instanceId].curHp).toBe(9); // 17 − 8 (Blunt Bash 5 -> 8)
    expect(next.cards[t.instanceId].statuses[0]?.kind).toBe("SLEEP");
  });
});

describe("on-summon passives (forward-area projection)", () => {
  it("Flamehound's blast catches everything in range, and lights each of them", () => {
    const s = prepState();
    s.players.P1.gold = 5;
    s.players.P1.magicPool = 4;
    // No corridor any more: it is "every enemy in normal range", which for a
    // Ranged card is the 5x5 box it can see. Column no longer matters; distance
    // does.
    const leftMid = place(s, "dusk_gool", "P2", 2, 0, { curHp: 13 });
    const rightMid = place(s, "dusk_ghastly", "P2", 2, 2, { curHp: 19 });
    const deep = place(s, "dusk_vamp", "P2", 1, 1, { curHp: 6 });
    const wide = place(s, "dusk_silkstalker", "P2", 2, 3, { curHp: 7 }); // furthest of the four
    const handId = giveHand(s, "P1", "pyro_flamehound");
    const next = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 1 });
    // Capped at the NEAREST three. The first three sit two steps from the summon
    // slot and the wide one sits three, so the cap costs it reach rather than
    // picking arbitrarily.
    for (const [c, before] of [[leftMid, 13], [rightMid, 19], [deep, 6]] as const) {
      expect(next.cards[c.instanceId].curHp, `${c.instanceId} took the blast`).toBe(before - 2);
      expect(statusOf(next.cards[c.instanceId], "BURN")?.power, "and caught").toBe(1);
    }
    expect(next.cards[wide.instanceId].curHp, "the furthest is spared by the cap").toBe(7);
    expect(statusOf(next.cards[wide.instanceId], "BURN")).toBeUndefined();
    expect(next.players.P1.magicPool).toBe(4); // free — a passive, not a Special
  });

  it("the Home-Slot rule still gates the enemy home row from your own home", () => {
    const s = prepState();
    s.players.P1.gold = 5;
    const homeSitter = place(s, "dusk_gool", "P2", 0, 1, { curHp: 13 }); // enemy home, col 1
    const handId = giveHand(s, "P1", "pyro_flamehound");
    const next = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 1 });
    expect(next.cards[homeSitter.instanceId].curHp).toBe(13); // can't reach enemy home from home
    expect(next.log.some((l) => l.includes("on-summon"))).toBe(false);
  });

  it("Spitfire's Spit Shot (on summon) hits up to 3 opponents anywhere in range", () => {
    const s = prepState();
    s.players.P1.gold = 5;
    const a = place(s, "dusk_gool", "P2", 2, 1, { curHp: 13 }); // row ahead, same col
    const b = place(s, "dusk_gool", "P2", 2, 2, { curHp: 13 }); // row ahead, far col
    const c = place(s, "dusk_vamp", "P2", 1, 0, { curHp: 6 }); // two rows ahead, side col
    const handId = giveHand(s, "P1", "pyro_spitfire");
    const next = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 1 });
    // 3 separate opponents (no shape constraint), 3 DMG each — all hit.
    expect(next.cards[a.instanceId].curHp).toBe(10);
    expect(next.cards[b.instanceId].curHp).toBe(10);
    expect(next.cards[c.instanceId].curHp).toBe(3);
  });

  it("Krakler's Abyssal Grasp (on summon) applies BOTH SCALD 3 and FREEZE 2r", () => {
    const s = prepState();
    s.players.P1.gold = 5;
    const foe = place(s, "dusk_gool", "P2", 2, 1, { curHp: 20 }); // king-adjacent to the home slot
    const handId = giveHand(s, "P1", "aqua_krakler");
    const next = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 1 });
    const f = next.cards[foe.instanceId];
    const scald = f.statuses.find((x) => x.kind === "SCALD");
    const freeze = f.statuses.find((x) => x.kind === "FREEZE");
    expect(scald?.power).toBe(3);
    expect(scald?.duration).toBe(2);
    expect(freeze?.duration).toBe(2);
  });

  it("a melee on-summon (Fenrir) reaches only one row ahead, but 3 wide", () => {
    const s = prepState();
    s.players.P1.gold = 5;
    const near = place(s, "dusk_gool", "P2", 2, 1, { curHp: 13 }); // adjacent row, side col
    const deep = place(s, "dusk_vamp", "P2", 1, 0, { curHp: 6 }); // two rows ahead — melee can't reach
    const handId = giveHand(s, "P1", "pyro_fenrir");
    const next = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 0 });
    expect(next.cards[near.instanceId].curHp).toBe(9); // hit for 4 (row ahead, within spread)
    expect(next.cards[deep.instanceId].curHp).toBe(6); // melee depth 1 — not reached
  });
});

describe("special legality", () => {
  it("multiple cards may each fire a Special in the same round if the pool affords it", () => {
    const s = prepState();
    s.players.P1.magicPool = 3; // Web Snare (1) + Leaf Storm (2) = exactly affordable
    const silk = place(s, "dusk_silkstalker", "P1", 2, 0); // Web Snare, cost 1
    const fallona = place(s, "leaf_fallona", "P1", 2, 1); // Leaf Storm, cost 2
    const t = place(s, "bore_smith", "P2", 1, 0, { curHp: 11, curShields: 0 });
    s.phase = "battle";
    s.battle = {
      queue: [silk.instanceId, fallona.instanceId],
      index: 0,
      awaitingInput: silk.instanceId,
    };
    let g = applyIntent(s, {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetId: t.instanceId,
    });
    expect(g.players.P1.magicPool).toBe(2);
    // second card, same round: its own Special is fresh — only the pool gates it
    g.battle!.awaitingInput = fallona.instanceId;
    expect(canFireSpecial(g, fallona.instanceId).ok).toBe(true);
    g = applyIntent(g, {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetId: t.instanceId,
    });
    expect(g.players.P1.magicPool).toBe(0);
    expect(g.cards[t.instanceId].curHp).toBe(1); // 11 − 7 (Web Snare) − 3 (Leaf Storm 3×1)
    // and both cards are now individually recharging. 3 = the default 2-round
    // cooldown plus the +1 that this same round's Cleanup will tick off.
    expect(g.cards[silk.instanceId].specialCooldown).toBe(3);
    expect(g.cards[fallona.instanceId].specialCooldown).toBe(3);
  });

  it("default cooldown: fire -> blocked for TWO rounds -> available again", () => {
    const s = prepState();
    s.players.P1.magicPool = 9;
    const a = place(s, "leaf_fallona", "P1", 2, 0); // Leaf Storm cost 2
    place(s, "dusk_gool", "P2", 1, 0, { curHp: 13 });
    place(s, "leaf_alpha", "P1", 3, 0); // keeps P1 alive on board
    let g = applyIntent(battleWith(s, a.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
    });
    // DEFAULT_SPECIAL_COOLDOWN (2) + 1, because this same round's Cleanup ticks
    // it once. A Special the card does not print a cooldown for now sits out two
    // full rounds rather than one.
    expect(g.cards[a.instanceId].specialCooldown).toBe(3);
    // Cleanup of the round it fired.
    g = advance(atCleanup(g));
    expect(g.cards[a.instanceId].specialCooldown).toBe(2);
    expect(canFireSpecial(g, a.instanceId).ok).toBe(false);
    // Round one of the wait.
    g = advance(atCleanup(g));
    expect(g.cards[a.instanceId].specialCooldown).toBe(1);
    expect(canFireSpecial(g, a.instanceId).ok).toBe(false);
    expect(canFireSpecial(g, a.instanceId).reason).toMatch(/recharging/i);
    // Round two of the wait: expires, available again.
    g = advance(atCleanup(g));
    expect(g.cards[a.instanceId].specialCooldown).toBe(0);
    expect(canFireSpecial(g, a.instanceId).ok).toBe(true);
  });

  it("summon-turn lockout: no Special the round a card lands", () => {
    const s = prepState();
    s.players.P1.magicPool = 9;
    const a = place(s, "leaf_fallona", "P1", 3, 0, { summonedThisRound: true });
    place(s, "dusk_gool", "P2", 1, 0);
    expect(canFireSpecial(s, a.instanceId).ok).toBe(false);
    // ...and the lockout clears at Cleanup
    place(s, "leaf_alpha", "P1", 3, 1);
    const next = advance(atCleanup(s));
    expect(canFireSpecial(next, a.instanceId).ok).toBe(true);
  });

  it("rejects when the pool can't cover the cost", () => {
    const s = prepState();
    s.players.P1.magicPool = 1;
    const a = place(s, "leaf_fallona", "P1", 3, 0); // Leaf Storm cost 2
    place(s, "dusk_gool", "P2", 1, 0);
    expect(canFireSpecial(s, a.instanceId).ok).toBe(false);
  });

  it("rejects when MUTED and when no valid target exists", () => {
    const s = prepState();
    s.players.P1.magicPool = 9;
    const muted = place(s, "leaf_fallona", "P1", 3, 0, {
      status: { kind: "MUTED", duration: 1, power: 0, source: "BOLT" },
    });
    place(s, "dusk_gool", "P2", 1, 0);
    expect(canFireSpecial(s, muted.instanceId).ok).toBe(false);

    const s2 = prepState();
    s2.players.P1.magicPool = 9;
    const alone = place(s2, "leaf_fallona", "P1", 3, 0);
    place(s2, "dusk_gool", "P2", 0, 0); // enemy home camper — unreachable from own home
    expect(canFireSpecial(s2, alone.instanceId).ok).toBe(false);
  });

  it("STUN blocks acting entirely (attack, Special — and movement in prep)", () => {
    const s = prepState();
    s.players.P1.magicPool = 9;
    const stunned = place(s, "leaf_fallona", "P1", 2, 0, {
      status: { kind: "STUN", duration: 1, power: 0, source: "GALE" },
    });
    place(s, "dusk_gool", "P2", 1, 0);
    expect(canFireSpecial(s, stunned.instanceId).ok).toBe(false);
    s.phase = "battle";
    s.battle = { queue: [stunned.instanceId], index: 0, awaitingInput: null };
    const next = advance(s); // auto-skips, never awaits input
    expect(next.battle?.index).toBe(1);
    expect(next.log.some((l) => l.includes("can't act"))).toBe(true);
  });
});

describe("Ghastly — Ethereal Trade (on attack: +3 DMG, −2 HP)", () => {
  it("basic attack deals +3 and Ghastly pays 2 HP", () => {
    const s = prepState();
    const g = place(s, "dusk_ghastly", "P1", 3, 0, { curHp: 19, maxHp: 19 }); // home row (no mid +1)
    const t = place(s, "dusk_gool", "P2", 1, 0, { curHp: 20, maxHp: 20, curShields: 0 });
    const next = applyIntent(battleWith(s, g.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "basic",
      targetId: t.instanceId,
    });
    expect(next.cards[t.instanceId].curHp).toBe(10); // 20 − (7 + 3)
    expect(next.cards[g.instanceId].curHp).toBe(17); // paid 2
  });

  it("Phantom Gouge also gets +3 to every target, and pays 2 HP once", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const g = place(s, "dusk_ghastly", "P1", 3, 0, { curHp: 19, maxHp: 19 });
    const t1 = place(s, "dusk_gool", "P2", 1, 0, { curHp: 20, maxHp: 20, curShields: 3 });
    const t2 = place(s, "dusk_gool", "P2", 1, 1, { curHp: 20, maxHp: 20, curShields: 0 });
    const next = applyIntent(battleWith(s, g.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetId: t1.instanceId,
    });
    expect(next.cards[t1.instanceId].curHp).toBe(12); // 20 − 8 (PEN ignores shields)
    expect(next.cards[t1.instanceId].curShields).toBe(3); // PEN strips nothing
    expect(next.cards[t2.instanceId].curHp).toBe(12); // 20 − 8
    expect(next.cards[g.instanceId].curHp).toBe(17); // paid 2 once, not per target
    expect(next.players.P1.magicPool).toBe(3); // 5 − 2 Special cost
  });

  it("the self-cost can be lethal — the attack still lands first", () => {
    const s = prepState();
    const g = place(s, "dusk_ghastly", "P1", 3, 0, { curHp: 2, maxHp: 19 });
    const t = place(s, "dusk_gool", "P2", 1, 0, { curHp: 20, maxHp: 20, curShields: 0 });
    const next = applyIntent(battleWith(s, g.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "basic",
      targetId: t.instanceId,
    });
    expect(next.cards[t.instanceId].curHp).toBe(10); // the hit resolves before the cost
    expect(next.cards[g.instanceId]).toBeUndefined(); // Ghastly paid 2 and died
  });
});

describe("Volcanon — Bad Temper + Eruption riders", () => {
  it("Bad Temper: a landed basic attack grants +1 permanent DMG", () => {
    const s = prepState();
    const v = place(s, "pyro_volcanon", "P1", 2, 0); // dmg 11, adjacent to foe
    const t = place(s, "dusk_gool", "P2", 1, 0, { curHp: 40, maxHp: 40, curShields: 0 });
    const next = applyIntent(battleWith(s, v.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "basic",
      targetId: t.instanceId,
    });
    const vc = next.cards[v.instanceId];
    expect(vc.dmgBonus).toBe(1); // temper flared on hit (permanent +1 DMG)
  });

  it("Eruption: costs 2 HP and grants +1 permanent DMG per use", () => {
    const s = prepState();
    s.players.P1.magicPool = 3;
    const v = place(s, "pyro_volcanon", "P1", 2, 0, { curHp: 21, maxHp: 21 });
    const t = place(s, "dusk_gool", "P2", 1, 0, { curHp: 40, maxHp: 40, curShields: 0 });
    const next = applyIntent(battleWith(s, v.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetId: t.instanceId,
    });
    const vc = next.cards[v.instanceId];
    expect(vc.curHp).toBe(19); // paid 2 HP (was 1 — the brake on free recasts)
    expect(vc.dmgBonus).toBe(1); // Bad Temper's per-use growth
    expect(next.cards[t.instanceId].curHp).toBe(25); // 3×5 = 15 dealt
  });

  it("On Kill: Eruption grants a free recast (ignores cost + cooldown)", () => {
    const s = prepState();
    s.players.P1.magicPool = 3;
    const v = place(s, "pyro_volcanon", "P1", 2, 0);
    const t = place(s, "dusk_gool", "P2", 1, 0, { curHp: 6, maxHp: 20, curShields: 0 });
    const next = applyIntent(battleWith(s, v.instanceId), {
      type: "BATTLE_ACTION",
      player: "P1",
      action: "special",
      targetId: t.instanceId,
    });
    const vc = next.cards[v.instanceId];
    expect(next.cards[t.instanceId]).toBeUndefined(); // 15 dmg killed the 6-HP foe
    expect(vc.freeSpecial).toBe(true);
    expect(next.players.P1.magicPool).toBe(0); // first use paid its 3
    // A fresh foe: even with 0 magic AND on cooldown, the free recast can fire.
    place(next, "dusk_gool", "P2", 1, 1, { curHp: 40, maxHp: 40, curShields: 0 });
    expect(vc.specialCooldown).toBeGreaterThan(0);
    expect(canFireSpecial(battleWith(next, vc.instanceId), vc.instanceId).ok).toBe(true);
  });
});

describe("accuracy per hit", () => {
  it("BLIND is rolled PER HIT — a multi-hit attack lands some and misses some", () => {
    const s = prepState();
    const atk = place(s, "pyro_spitfire", "P1", 3, 0, {
      status: { kind: "BLIND", duration: 2, power: 0, source: "DAWN" },
    }); // 2-hit basic (3 DMG each), home row → no mid-row bonus
    const foe = place(s, "dusk_gool", "P2", 1, 0, { curHp: 40, maxHp: 40, curShields: 0 });
    s.rngState = seedForCoins(true, false); // hit 1 lands, hit 2 whiffs
    basicAttack(s, atk.instanceId, foe.instanceId);
    expect(s.cards[foe.instanceId].curHp).toBe(40 - 3); // exactly one hit landed
  });
});

describe("Vernal — Root Spring stays control, not a board wipe", () => {
  it("roots the whole board and heals, but the damage is no longer the point", () => {
    // Measured at 12 damage per magic before the cut — double the next LEAF
    // special and 4x the cost-9 mythic, on a cost-3 Support. Only the damage
    // was reduced; the board-wide ROOT and the team heal are the identity.
    const s = prepState();
    s.players.P1.magicPool = 20;
    const sprinu = place(s, "leaf_sprinu", "P1", 2, 1, { autoMode: "manual" });
    const hurt = place(s, "leaf_cactus", "P1", 3, 0, { curHp: 1, maxHp: 20 });
    const foes = [0, 1, 2, 3].map((c) =>
      place(s, "dusk_gool", "P2", 1, c, { curHp: 400, maxHp: 400, curShields: 0 }),
    );
    const next = applyIntent(battleWith(s, sprinu.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: foes[0].instanceId,
    });
    const dealt = foes.reduce((t, f) => t + (400 - next.cards[f.instanceId].curHp), 0);
    expect(dealt).toBe(8); // 2 x 4 targets, for 2 magic
    for (const f of foes)
      expect(next.cards[f.instanceId].statuses.find((x) => x.kind === "ROOT")?.duration).toBe(2);
    expect(next.cards[hurt.instanceId].curHp).toBe(5); // 1 + 4 team heal
  });
});

describe("outlier cuts and the Thorn sweep", () => {
  /** Four fat dummies in reach; returns damage dealt and how many were touched. */
  function sweep(defId: string, magic = 30) {
    const s = prepState();
    s.players.P1.magicPool = magic;
    const me = place(s, defId, "P1", 2, 1, { autoMode: "manual" });
    const foes = [0, 1, 2, 3].map((c) =>
      place(s, "dusk_gool", "P2", 1, c, { curHp: 900, maxHp: 900, curShields: 0 }),
    );
    const next = applyIntent(battleWith(s, me.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: foes[0].instanceId,
    });
    const dealt = foes.reduce((t, f) => t + (900 - next.cards[f.instanceId].curHp), 0);
    const touched = foes.filter((f) => next.cards[f.instanceId].curHp < 900).length;
    return { next, foes, dealt, touched };
  }

  it("Thorn sweeps 2 opponents for 7 PEN each and leaves BLEED 3", () => {
    // Cut from 3. It measured 19.5 damage/round (21 burst + 18 BLEED) — the
    // highest sustained output of any legendary, above every mythic.
    const { next, foes, dealt, touched } = sweep("leaf_thorn");
    expect(touched).toBe(2); // up to 2, not the whole board
    expect(dealt).toBe(14); // 7 x 2
    for (const f of foes.slice(0, 2))
      expect(next.cards[f.instanceId].statuses.find((x) => x.kind === "BLEED")?.power).toBe(3);
  });

  it("Thorn's sweep still PENetrates — shields don't blunt it", () => {
    const s = prepState();
    s.players.P1.magicPool = 30;
    const thorn = place(s, "leaf_thorn", "P1", 2, 1, { autoMode: "manual" });
    const walled = place(s, "dusk_gool", "P2", 1, 1, { curHp: 900, maxHp: 900, curShields: 6 });
    const next = applyIntent(battleWith(s, thorn.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: walled.instanceId,
    });
    expect(next.cards[walled.instanceId].curHp).toBe(893); // full 7 through 6 shields
    expect(next.cards[walled.instanceId].curShields).toBe(6); // PEN leaves them standing
  });

  it("Ghastly's Phantom Gouge is capped at 2 targets, not the board", () => {
    // The cap is what pays for the damage: it hit the whole board at 12.0
    // dmg/magic before the cut. The printed 5 lands as 8 because attackTrade
    // adds its +3 to the Special as well.
    const { dealt, touched } = sweep("dusk_ghastly");
    expect(touched).toBe(2);
    expect(dealt).toBe(16); // 8 x 2, for 2 magic
  });

  it("Lytning still paralyzes the whole board — only the damage halved", () => {
    const { next, foes, dealt, touched } = sweep("bolt_lytning");
    expect(touched).toBe(4); // reach kept
    expect(dealt).toBe(12); // 3 x 4, down from 6 x 4
    for (const f of foes)
      expect(next.cards[f.instanceId].statuses.find((x) => x.kind === "PARALYZE")?.duration).toBe(2);
  });

  it("Lytning's Static Discharge actually fires — the combo was dead at PARALYZE 1", () => {
    // Cleanup ticks statuses down at step 3 but runs roundTick at 4b, so a
    // 1-round PARALYZE expired before its own tick looked for it: measured 0
    // damage from the combo, every round. Duration 2 is what closes the loop.
    const { next, foes, dealt } = sweep("bolt_lytning");
    const after = advance(atCleanup(next));
    const total = foes.reduce((t, f) => t + (900 - after.cards[f.instanceId].curHp), 0);
    // 2 DMG on each of the 4 still-PARALYZED foes, less CREEPING DARK: the
    // foes are DUSK cards and three of the four (cols 0-2) stand in contact
    // with the caster at (2,1), so each drains one off it and keeps it. The
    // fourth, at col 3, is two squares away and drinks nothing — which is why
    // the correction is three and not four.
    expect(total).toBe(dealt + 8 - DUSK_DRAIN * 3);
  });
});

describe("repriced board specials", () => {
  // Both were cheap enough to fire every single round, which is what made them
  // board-deleters. The casts are unchanged - only the price is.
  it("Krystal Rain and Whip Strike each cost 3 magic", () => {
    for (const [id, cost] of [["bore_krysteel", 3], ["bolt_lytning", 3]] as const) {
      const s = prepState();
      s.players.P1.magicPool = 9;
      const me = place(s, id, "P1", 2, 1, { autoMode: "manual" });
      const foes = [0, 1].map((c) => place(s, "dusk_gool", "P2", 1, c, { curHp: 900, maxHp: 900, curShields: 0 }));
      const next = applyIntent(battleWith(s, me.instanceId), {
        type: "BATTLE_ACTION", player: "P1", action: "special", targetId: foes[0].instanceId,
      });
      expect(9 - next.players.P1.magicPool, id).toBe(cost);
    }
  });

  it("2 magic no longer buys either one", () => {
    for (const id of ["bore_krysteel", "bolt_lytning"]) {
      const s = prepState();
      s.players.P1.magicPool = 2; // was exactly enough before
      const me = place(s, id, "P1", 2, 1, { autoMode: "manual" });
      place(s, "dusk_gool", "P2", 1, 0, { curHp: 900, maxHp: 900, curShields: 0 });
      expect(canFireSpecial(s, me.instanceId).ok, id).toBe(false);
    }
  });
});

describe("King of the Hill — which half of the bonus a mid row pays", () => {
  const mid = (id: string) => {
    const s = prepState();
    const c = place(s, id, "P1", 2, 1, { autoMode: "manual" });
    return effectiveDmg(s, s.cards[c.instanceId]) * effectiveBasicHits(s.cards[c.instanceId], s);
  };

  it("a 4th printed hit no longer makes a card WEAKER in a mid row", () => {
    // The inversion this fixed: a 1x4 card (4 raw) and a 1x3 card (3 raw), yet
    // the +1 HIT branch left the 1x4 on 5 in a mid row while the 1x3 got +1 DMG
    // and reached 6 — more printed damage, less delivered. (The 1x4 exemplar has
    // moved twice as cards were retuned: DrShock became a single 3-DMG hit, then
    // Electricel became a single 5. Stickers is the 1x4 now. Nettle is the 1x3,
    // and its LEAF aura is an end-of-round heal, not a DMG buff, so a lone card
    // still reads a clean 6.)
    // The ORDERING is the whole point, and the absolute numbers move whenever
    // these cards are retuned — a mid row grants +1 DMG or +1 HIT depending on
    // the card's shape, and both exemplars have crossed that branch since.
    // Deliver more printed hits, deliver at least as much damage.
    const printed = (id: string) => { const d = getDef(id); return d.dmg * d.hits; };
    expect(printed("leaf_stickers")).toBeGreaterThanOrEqual(printed("leaf_nettle"));
    expect(mid("leaf_stickers")).toBeGreaterThan(mid("leaf_nettle"));
    expect(mid("dawn_goldeneagle")).toBe(10); // 1x5, same branch
  });

  it("heavy shredders keep the +1 HIT branch — no ballooning", () => {
    // Eclipse on a flat +1 DMG would be 2x7 = 14, which is the whole reason the
    // HIT branch exists. 6+ hits stay on it.
    expect(mid("dawn_clipsey")).toBe(8); // 1x7 -> 1x8
  });

  it("cards above 1 base damage are untouched by the carve-out", () => {
    // Guards the balance work: these were tuned against the +1 HIT branch and
    // must not quietly gain a point of damage from this rule.
    expect(mid("bore_krysteel")).toBe(10); // 2x4 -> 2x5
    expect(mid("dawn_kosmos")).toBe(10);
    expect(mid("aqua_vaporem")).toBe(12); // 2x5 -> 2x6
  });

  it("the two halves are exact complements — never both, never neither", () => {
    // effectiveDmg and effectiveBasicHits read hillGivesHit() from opposite
    // sides. If they ever drift, a card gets a double bonus or none at all.
    //
    // Baselined on the same card standing on its HOME row rather than on its
    // printed stats, so this measures the hill and only the hill. A card whose
    // own aura matches itself — Aurora is tribe Stars and buffs Stars — reads
    // as "+DMG" against its printed line no matter where it stands, which made
    // this fail for a reason that has nothing to do with King of the Hill.
    for (const d of CARDS) {
      const home = prepState();
      const h = place(home, d.id, "P1", 3, 0, { autoMode: "manual" });
      const baseHits = effectiveBasicHits(home.cards[h.instanceId], home);
      const baseDmg = effectiveDmg(home, home.cards[h.instanceId]);

      const s = prepState();
      const c = place(s, d.id, "P1", 2, 1, { autoMode: "manual" });
      const gotHit = effectiveBasicHits(s.cards[c.instanceId], s) > baseHits;
      const gotDmg = effectiveDmg(s, s.cards[c.instanceId]) > baseDmg;
      expect(gotHit && gotDmg, `${d.id} got BOTH halves`).toBe(false);
    }
  });
});

describe("lateral charge — riders track their victim across columns", () => {
  /** Fire `casterId`'s special at `targetId`; hand back the caster's landing slot. */
  function chargeAt(s: GameState, casterId: string, targetId: string) {
    const n = applyIntent(battleWith(s, casterId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId,
    });
    return { state: n, pos: n.cards[casterId]?.pos };
  }
  const gap = (a: { row: number; col: number }, b: { row: number; col: number }) =>
    Math.max(Math.abs(a.row - b.row), Math.abs(a.col - b.col));

  it("Skelider rides sideways to reach a target in another column", () => {
    // The old charge only stepped up its OWN column, so a victim one column
    // over meant the rider struck from where it stood and never moved a slot.
    const s = prepState();
    s.players.P1.magicPool = 9;
    const skel = place(s, "dusk_skelider", "P1", 2, 0, { autoMode: "manual" });
    const foe = place(s, "dusk_gool", "P2", 1, 2, { curHp: 999, maxHp: 999 });
    const { pos } = chargeAt(s, skel.instanceId, foe.instanceId);
    expect(pos).toBeDefined();
    expect(pos!.col).not.toBe(0); // it actually moved horizontally
    expect(gap(pos!, { row: 1, col: 2 })).toBe(1); // and closed to melee
  });

  it("a body parked directly ahead is stepped AROUND, not treated as a wall", () => {
    const s = prepState();
    s.players.P1.magicPool = 9;
    const horse = place(s, "dusk_shadowhorsemen", "P1", 3, 1, { autoMode: "manual" });
    place(s, "dusk_gool", "P2", 2, 1, { curHp: 999, maxHp: 999 }); // sat in the lane
    const foe = place(s, "dusk_vamp", "P2", 1, 1, { curHp: 999, maxHp: 999 });
    const { pos } = chargeAt(s, horse.instanceId, foe.instanceId);
    expect(pos).toBeDefined();
    expect(pos).not.toEqual({ row: 3, col: 1 }); // the old charge stalled here
    expect(gap(pos!, { row: 1, col: 1 })).toBe(1);
  });

  it("it pulls up BESIDE a living target rather than trampling onto it", () => {
    const s = prepState();
    s.players.P1.magicPool = 9;
    const horse = place(s, "dusk_shadowhorsemen", "P1", 2, 0, { autoMode: "manual" });
    const foe = place(s, "dusk_gool", "P2", 0, 0, { curHp: 999, maxHp: 999 });
    const { state, pos } = chargeAt(s, horse.instanceId, foe.instanceId);
    expect(state.cards[foe.instanceId]).toBeDefined(); // it survived the hit
    expect(pos).not.toEqual({ row: 0, col: 0 });
    expect(gap(pos!, { row: 0, col: 0 })).toBe(1);
  });

  it("Skyrend's Dive Bomb now actually dives", () => {
    const s = prepState();
    s.players.P1.magicPool = 9;
    const grif = place(s, "gale_griffith", "P1", 2, 0, { autoMode: "manual" });
    const foe = place(s, "dusk_gool", "P2", 1, 2, { curHp: 999, maxHp: 999 });
    const { pos } = chargeAt(s, grif.instanceId, foe.instanceId);
    expect(pos).toBeDefined();
    expect(pos).not.toEqual({ row: 2, col: 0 });
    expect(gap(pos!, { row: 1, col: 2 })).toBe(1);
  });

  it("Crystal Sabor's Battle Charge still ploughs STRAIGHT ahead and stalls when blocked", () => {
    // Its text promises "every opponent straight ahead" — the lateral charge is
    // opt-in precisely so this one keeps its lane and its stopping behaviour.
    const s = prepState();
    s.players.P1.magicPool = 9;
    const roho = place(s, "bore_rohojohn", "P1", 2, 1, { autoMode: "manual" });
    const foe = place(s, "dusk_gool", "P2", 1, 1, { curHp: 999, maxHp: 999 });
    const { pos } = chargeAt(s, roho.instanceId, foe.instanceId);
    expect(pos).toEqual({ row: 2, col: 1 }); // blocked lane = no movement at all
  });
});

describe("a charge obeys the same geometry as a normal move", () => {
  it("a ground rider spends TWO steps to cut a corner; a flyer spends one", () => {
    // Prep movement is Manhattan for everyone except FLYING (chess king). If the
    // charge used king steps for everyone, a ground card would out-manoeuvre its
    // own move rule.
    const setup = (id: string) => {
      const s = prepState();
      s.players.P1.magicPool = 9;
      const c = place(s, id, "P1", 2, 0, { autoMode: "manual" });
      const foe = place(s, "dusk_gool", "P2", 1, 3, { curHp: 999, maxHp: 999 });
      const n = applyIntent(battleWith(s, c.instanceId), {
        type: "BATTLE_ACTION", player: "P1", action: "special", targetId: foe.instanceId,
      });
      return n.cards[c.instanceId].pos!;
    };
    // Both close to melee on (1,3), but the flyer takes the diagonal.
    const flyer = setup("gale_griffith"); // FLYING, charge 3
    const ground = setup("dusk_shadowhorsemen"); // charge 4
    expect(Math.max(Math.abs(flyer.row - 1), Math.abs(flyer.col - 3))).toBe(1);
    expect(Math.max(Math.abs(ground.row - 1), Math.abs(ground.col - 3))).toBe(1);
    // The ground rider never moves diagonally: every step it took was straight,
    // so its total path length is the Manhattan distance it covered.
    const manhattan = Math.abs(ground.row - 2) + Math.abs(ground.col - 0);
    expect(manhattan).toBeLessThanOrEqual(4); // within its charge budget
  });
});

describe("Rumbler — Rover rolls in FIRST, then bashes", () => {
  it("closes a 2-slot gap and lands the full 3x3", () => {
    // Before this, Rolling Bash was melee-reach with an unmodeled Rover: it
    // could only hit a card already adjacent, so it reached exactly as far as
    // its own basic attack for 2 magic, and never moved.
    const s = prepState();
    s.players.P1.magicPool = 9;
    const rollo = place(s, "bore_rollo", "P1", 3, 0, { autoMode: "manual" });
    const foe = place(s, "dusk_gool", "P2", 1, 0, { curHp: 99, maxHp: 99, curShields: 0 });
    const n = applyIntent(battleWith(s, rollo.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: foe.instanceId,
    });
    expect(99 - n.cards[foe.instanceId].curHp).toBe(9); // 3 hits of 3
    // It rolled in rather than striking from home — and pulls up BESIDE the
    // target, never onto it.
    const p = n.cards[rollo.instanceId].pos!;
    expect(p).not.toEqual({ row: 3, col: 0 });
    expect(Math.max(Math.abs(p.row - 1), Math.abs(p.col - 0))).toBe(1);
  });

  it("the roll lands BEFORE the hit — proven by a kill", () => {
    // Position alone cannot separate the two orderings: a charge either side of
    // the strike ends up beside a LIVING target. The tell is a target that DIES.
    // Rolling first, Rumbler pulls up beside a body that is still standing and so
    // stops short of its slot. Rolling after, the slot is already vacated and
    // chargeToward would walk straight onto it.
    const s = prepState();
    s.players.P1.magicPool = 9;
    const rollo = place(s, "bore_rollo", "P1", 3, 1, { autoMode: "manual" });
    const doomed = place(s, "dusk_gool", "P2", 1, 1, { curHp: 2, maxHp: 2, curShields: 0 });
    const n = applyIntent(battleWith(s, rollo.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: doomed.instanceId,
    });
    expect(n.cards[doomed.instanceId]).toBeUndefined(); // it died to the bash
    // Since 2026-10-07 every charge-first strike takes the ground it cleared
    // (owner), so the tell is ON the slot, never PAST it: a roll that ran after
    // the bash would find the square empty and keep going up the column.
    expect(n.cards[rollo.instanceId].pos).toEqual({ row: 1, col: 1 });
  });

  it("every rider now closes BEFORE it strikes, not after", () => {
    // Same kill tell, applied across the roster: a rider that moved first pulls
    // up beside a body still standing; one that moved after would take the slot
    // its victim just vacated. All of these read as move-then-hit in their card
    // text ("Ride up to 4 slots ... and deal", "Dive ... onto your target"), and
    // the implementation used to do the opposite.
    // THE TELL SPLITS BY `takeSpotOnKill`, and it is read off the def rather
    // than listed here, so a rider that gains the rider does not quietly fall
    // through to an assertion that no longer means anything. Tempest did
    // exactly that: it was in this list, gained the rider, and "not on the
    // corpse" went from proving the ordering to contradicting the card.
    //
    //   WITHOUT it — the rider pulls up BESIDE a body still standing and stays
    //   there, because `chargeForward` stops at a living blocker.
    //   WITH it — landing on the slot IS the design, so the tell becomes
    //   whether it stopped ON that slot or walked PAST it: a charge that ran
    //   after the strike would find the square already empty and keep going.
    for (const id of ["dusk_skelider", "dusk_shadowhorsemen", "bolt_thundercat", "gale_tempest"]) {
      const s = prepState();
      s.players.P1.magicPool = 9;
      const rider = place(s, id, "P1", 3, 1, { autoMode: "manual" });
      const doomed = place(s, "dusk_gool", "P2", 1, 1, { curHp: 2, maxHp: 2, curShields: 0 });
      const n = applyIntent(battleWith(s, rider.instanceId), {
        type: "BATTLE_ACTION", player: "P1", action: "special", targetId: doomed.instanceId,
      });
      expect(n.cards[doomed.instanceId], `${id} failed to kill`).toBeUndefined();
      // Every charge-first rider takes the ground it cleared now (owner,
      // 2026-10-07), so all of them must end ON the slot and none past it.
      expect(n.cards[rider.instanceId].pos, `${id} did not end on the slot it cleared`)
        .toEqual({ row: 1, col: 1 });
    }
  });

  it("...but the card whose text says otherwise still hits FIRST", () => {
    // Peel Out reads "4 DMG and BURN to everything ahead, THEN roll two spaces
    // forward" — the roll is the exit, not the approach — so it deliberately
    // skips `chargeFirst` and rides `rollThrough` instead. It is the LAST card
    // on that primitive: Tumbleweed shared it until 2026-10-27, when Roll
    // Through became a charge AT a target (see added-cards-fire).
    //
    // Pinned so the divergence stays a choice rather than an oversight, and so
    // the next person to tidy `rollThrough` away finds out that something
    // still needs it.
    const s = prepState();
    const bike = place(s, "pyro_chopper", "P1", 3, 1, { autoMode: "manual" });
    const doomed = place(s, "dusk_gool", "P2", 2, 1, { curHp: 2, maxHp: 2, curShields: 0 });
    const n = applyIntent(battleWith(s, bike.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "talent", targetId: doomed.instanceId,
    });
    expect(n.cards[doomed.instanceId], "the volley killed it").toBeUndefined();
    // TWO spaces, so it rolls PAST the square it just emptied rather than
    // settling into it — `rollThrough` is a minimum step count.
    expect(n.cards[bike.instanceId].pos).toEqual({ row: 1, col: 1 });
  });
});

describe("Wedded Wraith — Shadow Summon is on a 3-round lockout", () => {
  it("blocks for three rounds, not one", () => {
    // It was on the DEFAULT cooldown (specialCooldown 2 = a single blocked
    // round), so three Specters a cast could land every other round.
    const s = prepState();
    s.players.P1.magicPool = 20;
    const wraith = place(s, "dusk_wedded_wraith", "P1", 2, 1, { autoMode: "manual" });
    place(s, "dusk_gool", "P2", 0, 0);
    let g = applyIntent(battleWith(s, wraith.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: wraith.instanceId,
    });
    expect(g.cards[wraith.instanceId].specialCooldown).toBe(4); // (3 printed) + 1
    // Three Cleanups still blocked; the fourth frees it. The +1 exists because
    // the round it fired ticks once itself.
    for (const expected of [3, 2, 1]) {
      g = advance(atCleanup(g));
      expect(g.cards[wraith.instanceId].specialCooldown).toBe(expected);
      expect(canFireSpecial(g, wraith.instanceId).ok).toBe(false);
    }
    g = advance(atCleanup(g));
    expect(g.cards[wraith.instanceId].specialCooldown).toBe(0);
    expect(canFireSpecial(g, wraith.instanceId).ok).toBe(true);
  });
});

describe("epic audit — Thunder's Arcing Strike", () => {
  it("hits the target 7 and arcs 4 to each neighbour, not another full 7", () => {
    // It arced the FULL hit, so a target in a cluster ate 28 for 2 magic —
    // 14.0 damage per magic, the most efficient card in the game, ahead of every
    // legendary and mythic. An arc should be a graze, not a second strike.
    //
    // The graze is 4 now, up from the 3 the audit cut it to. What this test is
    // really guarding is the SHAPE — that the arc is smaller than the hit and
    // reaches adjacency only — so the number moving does not weaken it.
    const s = prepState();
    s.players.P1.magicPool = 9;
    const thunder = place(s, "bolt_thunder", "P1", 2, 1, { autoMode: "manual" });
    const main = place(s, "dusk_gool", "P2", 1, 1, { curHp: 99, maxHp: 99, curShields: 0 });
    const beside = place(s, "dusk_gool", "P2", 1, 2, { curHp: 99, maxHp: 99, curShields: 0 });
    const far = place(s, "dusk_gool", "P2", 0, 3, { curHp: 99, maxHp: 99, curShields: 0 });
    const n = applyIntent(battleWith(s, thunder.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: main.instanceId,
    });
    expect(99 - n.cards[main.instanceId].curHp).toBe(7); // the hit is untouched
    expect(99 - n.cards[beside.instanceId].curHp).toBe(4); // arc, still well under the 7
    expect(99 - n.cards[beside.instanceId].curHp, "the graze must stay smaller than the hit")
      .toBeLessThan(99 - n.cards[main.instanceId].curHp);
    expect(n.cards[far.instanceId].curHp).toBe(99); // splash is adjacency-only
  });
});

describe("Dark Wind Wave drags the far row toward the near one", () => {
  it("Eagon pulls its targets off the enemy home row", () => {
    const s = prepState();
    s.players.P1.magicPool = 20;
    const a = place(s, "gale_eagon", "P1", 2, 0);
    // P2's home is row 0. A push would shove them TOWARD row 0 — into the edge
    // they are already standing on — which is why nothing ever moved.
    const foe = place(s, "bore_armadillo", "P2", 0, 1, { curHp: 40, maxHp: 40, curShields: 0 });
    const next = applyIntent(battleWith(s, a.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: foe.instanceId,
    });
    expect(next.cards[foe.instanceId].pos).toEqual({ row: 1, col: 1 });
    expect(next.cards[foe.instanceId].curHp).toBe(37); // 5 DMG - Armadillo BLOCK 2
  });

  it("and cannot drag one through a body standing behind it", () => {
    const s = prepState();
    s.players.P1.magicPool = 20;
    const a = place(s, "gale_eagon", "P1", 2, 0);
    const foe = place(s, "bore_armadillo", "P2", 0, 1, { curHp: 40, maxHp: 40 });
    place(s, "dusk_gool", "P2", 1, 1, { curHp: 20, maxHp: 20 }); // the slot it would be dragged into
    const next = applyIntent(battleWith(s, a.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: foe.instanceId,
    });
    expect(next.cards[foe.instanceId].pos).toEqual({ row: 0, col: 1 });
  });
});

describe("Ice Crash Claw is two claws, aimed separately", () => {
  function bear() {
    const s = prepState();
    s.players.P1.magicPool = 20;
    const a = place(s, "aqua_polarbear", "P1", 2, 1);
    const x = place(s, "dusk_gool", "P2", 1, 0, { curHp: 40, maxHp: 40, curShields: 0 });
    const y = place(s, "dusk_gool", "P2", 1, 2, { curHp: 40, maxHp: 40, curShields: 0 });
    return { s, a, x, y };
  }

  it("one claw each freezes both opponents for 2", () => {
    const { s, a, x, y } = bear();
    const next = applyIntent(battleWith(s, a.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special",
      targetIds: [x.instanceId, y.instanceId],
    });
    expect(statusOf(next.cards[x.instanceId], "FREEZE")?.duration).toBe(2);
    expect(statusOf(next.cards[y.instanceId], "FREEZE")?.duration).toBe(2);
    expect(next.cards[x.instanceId].curHp).toBe(37);
    expect(next.cards[y.instanceId].curHp).toBe(37);
  });

  it("both claws on one opponent freeze it for 4 and hit it twice", () => {
    const { s, a, x, y } = bear();
    const next = applyIntent(battleWith(s, a.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special",
      targetIds: [x.instanceId, x.instanceId],
    });
    expect(statusOf(next.cards[x.instanceId], "FREEZE")?.duration).toBe(4);
    expect(next.cards[x.instanceId].curHp).toBe(34); // 3 DMG twice
    expect(statusOf(next.cards[y.instanceId], "FREEZE"), "the other one is untouched").toBeUndefined();
  });

  it("and cannot be stacked past 4 by casting it again", () => {
    const { s, a, x } = bear();
    const once = applyIntent(battleWith(s, a.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special",
      targetIds: [x.instanceId, x.instanceId],
    });
    // Clear the cooldown rather than playing two more rounds — the point here is
    // the cap, not the recharge.
    once.cards[a.instanceId].specialCooldown = 0;
    once.players.P1.magicPool = 20;
    const twice = applyIntent(battleWith(once, a.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special",
      targetIds: [x.instanceId, x.instanceId],
    });
    expect(statusOf(twice.cards[x.instanceId], "FREEZE")?.duration).toBe(4);
  });

  it("refuses a third pick — it only has two claws", () => {
    const { s, a, x, y } = bear();
    expect(() =>
      applyIntent(battleWith(s, a.instanceId), {
        type: "BATTLE_ACTION", player: "P1", action: "special",
        targetIds: [x.instanceId, y.instanceId, x.instanceId],
      }),
    ).toThrow(/Too many targets/);
  });
});

// THE AREA YOU AIM WITH. Airburst Shell is a 4x4 and the player could not see
// it before firing — worse, `targets: 99` made the board treat it as a fixed
// zone with only a Confirm, so the engine anchored the square on whatever was
// first in its list. The fix is one pick that names the corner, and a footprint
// drawn under that pick from the SAME function the engine filters with. These
// pin the shapes, and that the preview and the engine cannot disagree.
describe("an area Special shows its footprint before it fires", () => {
  const at = (row: number, col: number) => ({ row, col });
  const key = (p: { row: number; col: number }) => `${p.row},${p.col}`;
  const set = (ps: { row: number; col: number }[]) => new Set(ps.map(key));

  it("blastArea grows AWAY from the caster, anchored on the pick", () => {
    // P1 casts from the bottom (row 3); the anchor is up and to the right, so
    // the square runs upward and rightward from it.
    const cells = blastArea(4, at(3, 0), at(2, 1), 2);
    expect(set(cells)).toEqual(set([at(2, 1), at(2, 2), at(1, 1), at(1, 2)]));
    // A caster level with the anchor on an axis grows positively — the same
    // `|| 1` the engine uses, so the preview shows the real, if arbitrary, side.
    const level = blastArea(4, at(2, 0), at(2, 1), 2);
    expect(set(level)).toEqual(set([at(2, 1), at(2, 2), at(3, 1), at(3, 2)]));
  });

  it("blastArea slides back onto the board instead of clipping to a sliver", () => {
    // With room behind the anchor, the square is exactly the grown one.
    const cells = blastArea(7, at(6, 6), at(3, 3), 4);
    expect(set(cells)).toEqual(set(
      [0, 1, 2, 3].flatMap((r) => [0, 1, 2, 3].map((c) => at(r, c)))));
    // Near an edge on a 7x7 it would spill off the top — it slides down to
    // rows 0..3 instead, still a full sixteen, still covering the pick.
    const slid = blastArea(7, at(6, 3), at(1, 3), 4);
    expect(slid).toHaveLength(16);
    expect(set(slid)).toEqual(set(
      [0, 1, 2, 3].flatMap((r) => [0, 1, 2, 3].map((c) => at(r, 3 + c)))));
    // On a board no bigger than the burst, it is the whole board.
    expect(blastArea(4, at(3, 3), at(1, 1), 4)).toHaveLength(16);
    // Every cell stays on the board, and the pick is always inside.
    for (const [cr, cc, ar, ac] of [[6, 0, 0, 6], [0, 6, 6, 0], [3, 3, 6, 6], [6, 6, 0, 0]]) {
      const sq = blastArea(7, at(cr, cc), at(ar, ac), 4);
      expect(sq).toHaveLength(16);
      expect(sq.every((p) => p.row >= 0 && p.col >= 0 && p.row < 7 && p.col < 7)).toBe(true);
      expect(set(sq).has(key(at(ar, ac)))).toBe(true);
    }
  });

  it("Mega Icicle's 2x2 falls away from the thrower, on every board", () => {
    // Owner report 2026-09-29: on a standard board it was a fixed down-and-right
    // quadrant, so the top seat's icicle reached a row past its target and the
    // bottom seat's fell back toward itself.
    // The bottom seat throwing up the board: the block carries on up.
    expect(set(areaBlastCells(4, at(3, 1), at(1, 1), -1)))
      .toEqual(set([at(1, 1), at(1, 2), at(0, 1), at(0, 2)]));
    // The top seat throwing down it: the mirror image.
    expect(set(areaBlastCells(4, at(0, 1), at(2, 1), 1)))
      .toEqual(set([at(2, 1), at(2, 2), at(3, 1), at(3, 2)]));
    // Domination, as before: away from the caster on both axes.
    expect(set(areaBlastCells(7, at(6, 6), at(3, 3))))
      .toEqual(set([at(3, 3), at(3, 2), at(2, 3), at(2, 2)]));
  });

  it("a same-row icicle falls toward the enemy home, for either seat", () => {
    const s = prepState();
    const mine = place(s, "aqua_cryo", "P1", 2, 0);
    const theirs = place(s, "aqua_cryo", "P2", 1, 3);
    expect(set(previewSpecialArea(s, mine.instanceId, at(2, 2))!))
      .toEqual(set([at(2, 2), at(2, 3), at(1, 2), at(1, 3)]));
    expect(set(previewSpecialArea(s, theirs.instanceId, at(1, 1))!))
      .toEqual(set([at(1, 1), at(1, 0), at(2, 1), at(2, 0)]));
  });

  it("splashCells is the pick and its chess-king ring, clipped", () => {
    expect(splashCells(4, at(1, 1))).toHaveLength(9);
    expect(splashCells(4, at(0, 0))).toHaveLength(4);
  });

  it("names the three shapes, and nothing else", () => {
    // Mortar's shell is an aimed 2x2 `blastSize` square again (owner, 2026-12-13).
    expect(specialAreaShape(getDef("pyro_mortar").special), "Mortar's shell is aimed").toBe("blast");
    expect(specialAreaShape(getDef("aqua_cryo").special)).toBe("areaBlast");
    const splasher = CARDS.find((c) => c.special?.handler === "strike" && Number(c.special.params?.splash ?? 0) > 0);
    expect(splasher, "no strike-with-splash card in the set").toBeTruthy();
    expect(specialAreaShape(splasher!.special)).toBe("splash");
    // An ordinary single-target Special has no footprint to draw.
    const plain = CARDS.find((c) => c.special && !specialAreaShape(c.special));
    expect(plain).toBeTruthy();
    expect(specialAreaShape(plain!.special)).toBeNull();
    expect(specialAreaShape(undefined)).toBeNull();
  });

  // MORTAR'S SHELL (owner, 2026-12-13): a 2x2 square where it lands. It was a
  // fixed 4x4 zone directly ahead (2026-10-06), which from the home row is the
  // whole 4x4 board and nearly all of a 5x5 — a two-round board-wide STUN.
  it("Airburst is aimed: a 2x2 on the pick, grown away from the mortar", () => {
    const s = prepState();
    const mortar = place(s, "pyro_mortar", "P1", 3, 0);
    expect(specialIsZone(getDef("pyro_mortar").special), "no longer a fixed zone").toBe(false);
    expect(set(previewSpecialArea(s, mortar.instanceId, at(1, 1))!)).toEqual(
      set([at(0, 1), at(0, 2), at(1, 1), at(1, 2)]));
  });

  it("the engine hits exactly the lit square, never the rest of the board", () => {
    const s = bigPrepState();
    const mortar = place(s, "pyro_mortar", "P1", 4, 2);
    const foe = { curHp: 99, maxHp: 99, curShields: 0 };
    const picked = place(s, "leaf_stickviper", "P2", 2, 2, foe);
    const inSquare = place(s, "leaf_stickviper", "P2", 1, 3, foe);
    const beside = place(s, "leaf_stickviper", "P2", 2, 1, foe);
    const beyond = place(s, "leaf_stickviper", "P2", 0, 2, foe);
    SPECIAL_HANDLERS.barrage(s, s.cards[mortar.instanceId], [s.cards[picked.instanceId]],
      getDef("pyro_mortar").special!.params as Record<string, number>);
    for (const c of [picked, inSquare])
      expect(s.cards[c.instanceId].curHp, `${c.pos!.row},${c.pos!.col} is in the square`).toBeLessThan(99);
    for (const c of [beside, beyond])
      expect(s.cards[c.instanceId].curHp, `${c.pos!.row},${c.pos!.col} is outside it`).toBe(99);
  });

  it("a pick in the corner slides the square back onto the board, not a clipped sliver", () => {
    const s = prepState();
    const mortar = place(s, "pyro_mortar", "P1", 3, 0);
    const foe = { curHp: 99, maxHp: 99, curShields: 0 };
    const picked = place(s, "leaf_stickviper", "P2", 0, 3, foe);
    const others = [place(s, "leaf_stickviper", "P2", 0, 2, foe), place(s, "leaf_stickviper", "P2", 1, 2, foe),
      place(s, "leaf_stickviper", "P2", 1, 3, foe)];
    SPECIAL_HANDLERS.barrage(s, s.cards[mortar.instanceId], [s.cards[picked.instanceId]],
      getDef("pyro_mortar").special!.params as Record<string, number>);
    for (const c of [picked, ...others])
      expect(s.cards[c.instanceId].curHp, `${c.pos!.row},${c.pos!.col} was hit`).toBeLessThan(99);
  });

  it("previewSpecialArea is null for a Special with no area", () => {
    const s = prepState();
    const plainDef = CARDS.find((c) => c.special && !specialAreaShape(c.special) && !c.boss)!;
    const c = place(s, plainDef.id, "P1", 3, 0);
    expect(previewSpecialArea(s, c.instanceId, at(1, 1))).toBeNull();
  });
});


/* -- THE THREE SHAPES THAT STILL COMMITTED BLIND -----------------------------
   The aim-then-fire footprint above covered the Specials anchored on a pick.
   A survey turned up three more places where the board hits squares it never
   drew - and one of them, `smite`, was the failure telegraph.ts names as the
   only one that must never happen: the lit set was a strict SUBSET of the hit
   set. Each is pinned here against the ENGINE's own behaviour rather than
   against a second copy of the geometry, because a preview checked against a
   copy of itself proves nothing. */
describe("a two-row sweep shows BOTH rows before it lands", () => {
  it("aoeRowsHit names the spill row, and the resolver hits exactly those two", () => {
    const s = prepState();
    s.players.P1.spellbook = [{ defId: "aqua_glacial_wave", used: false }];
    s.players.P1.magicPool = 8;
    const spell = getSpell("aqua_glacial_wave");
    // The pick is row 1; the sweep also takes row 2. THIS is the pair the aim
    // draws, and the pair the click used to commit to without ever showing.
    expect(aoeRowsHit(spell, 1)).toEqual([1, 2]);
    const picked = place(s, "leaf_alpha", "P2", 1, 0, { curHp: 14, maxHp: 14 });
    const spill = place(s, "leaf_greegon", "P2", 2, 1, { curHp: 14, maxHp: 14 });
    const outside = place(s, "bore_armadillo", "P2", 0, 2, { curHp: 15, maxHp: 15 });
    const next = applyIntent(s, {
      type: "CAST_SPELL", player: "P1", spellId: "aqua_glacial_wave", row: 1,
    });
    expect(statusOf(next.cards[picked.instanceId], "FREEZE")).toBeTruthy();
    // The row the player was never shown. Frozen all the same.
    expect(statusOf(next.cards[spill.instanceId], "FREEZE")).toBeTruthy();
    expect(statusOf(next.cards[outside.instanceId], "FREEZE")).toBeFalsy();
  });

  it("and the invisible row decided the caster's OWN shields too", () => {
    // `allyShieldInArea` reads the same two rows (phases.ts), so the half that
    // was never drawn was picking friendly targets as well as enemy ones.
    const s = prepState();
    s.players.P1.spellbook = [{ defId: "aqua_glacial_wave", used: false }];
    s.players.P1.magicPool = 8;
    const inSpill = place(s, "aqua_cryo", "P1", 2, 0, { curShields: 0 });
    const outside = place(s, "aqua_cryo", "P1", 3, 1, { curShields: 0 });
    const next = applyIntent(s, {
      type: "CAST_SPELL", player: "P1", spellId: "aqua_glacial_wave", row: 1,
    });
    expect(next.cards[inSpill.instanceId].curShields).toBe(2);
    expect(next.cards[outside.instanceId].curShields).toBe(0);
  });

  it("every two-row spell in the set spills the same way", () => {
    // The asymmetry is documented at the rule (the spill always runs toward
    // +1), so it is worth pinning that no card quietly does it the other way.
    for (const id of ["aqua_glacial_wave", "gale_gale_force", "bore_landslide"]) {
      const spell = getSpell(id);
      expect(spell.area, id).toBe("tworows");
      expect(aoeRowsHit(spell, 1), id).toEqual([1, 2]);
    }
  });
});

describe("the far row is drawn, not just hit", () => {
  const key = (p: { row: number; col: number }) => `${p.row},${p.col}`;

  it("hasFarRow answers for the three riders that reach it, and nothing else", () => {
    expect(hasFarRow(getDef("pyro_aftermath").onSummon?.params)).toBe(true);   // farRowDmg
    expect(hasFarRow(getDef("leaf_season").special?.params)).toBe(true);       // farRowRootNext
    expect(hasFarRow({ farRowStatus: 1, statusKind: "ROOT" })).toBe(true);
    // A status with no kind to apply reaches nobody - the same gate the
    // handler keeps, so the preview must not draw a row it will not touch.
    expect(hasFarRow({ farRowStatus: 1 })).toBe(false);
    expect(hasFarRow({ dmg: 5, rowAhead: 1 })).toBe(false);
    expect(hasFarRow(undefined)).toBe(false);
  });

  it("farRowCells is the whole row TWO ahead, and empty off the board", () => {
    // P1 fires toward row 0, so from row 3 the far row is row 1.
    const cells = farRowCells(4, "P1", { row: 3, col: 0 } as never, { farRowDmg: 3 });
    expect(cells.map(key).sort()).toEqual(["1,0", "1,1", "1,2", "1,3"]);
    // P2 fires the other way: from row 0 the far row is row 2.
    expect(farRowCells(4, "P2", { row: 0, col: 1 } as never, { farRowDmg: 3 }).map(key).sort())
      .toEqual(["2,0", "2,1", "2,2", "2,3"]);
    // Already up against the enemy line - nothing behind it to reach.
    expect(farRowCells(4, "P1", { row: 1, col: 0 } as never, { farRowDmg: 3 })).toEqual([]);
    expect(farRowCells(4, "P1", { row: 3, col: 0 } as never, { dmg: 5 })).toEqual([]);
  });

  it("Aftermath's on-summon preview covers the back line its Explosion burns", () => {
    const s = prepState();
    s.players.P1.gold = 8;
    const near = place(s, "leaf_alpha", "P2", 2, 0, { curHp: 14, maxHp: 14, curShields: 0 });
    const far = place(s, "leaf_greegon", "P2", 1, 1, { curHp: 14, maxHp: 14, curShields: 0 });
    // What the board would have drawn under the staged summon...
    const drawn = new Set(
      previewOnSummonArea(s, getDef("pyro_aftermath"), "P1", { row: 3, col: 0 } as never).map(key),
    );
    expect(drawn.has("2,0")).toBe(true); // the adjacent row it always showed
    expect(drawn.has("1,1")).toBe(true); // ...and the row beyond, which it did not
    // ...against what the summon actually does.
    const handId = giveHand(s, "P1", "pyro_aftermath");
    const next = applyIntent(s, { type: "SUMMON", player: "P1", handId, col: 0 });
    expect(next.cards[near.instanceId].curHp).toBeLessThan(14);
    expect(next.cards[far.instanceId].curHp).toBeLessThan(14);
    // NOTHING was damaged outside the drawn cells - the rule the whole
    // footprint idea rests on, checked the only way that means anything.
    for (const c of Object.values(next.cards)) {
      if (c.owner === "P1" || !c.pos) continue;
      const before = s.cards[c.instanceId];
      if (before && c.curHp < before.curHp) expect(drawn.has(key(c.pos)), key(c.pos)).toBe(true);
    }
  });

  it("previewSpecialFarRow lights Evera's far row the moment the Special is armed", () => {
    const s = prepState();
    const evera = place(s, "leaf_season", "P1", 3, 0);
    // No pick needed: the row is fixed by where the CASTER stands, which is why
    // it is not part of the anchored footprint.
    expect(previewSpecialFarRow(s, evera.instanceId).map(key).sort())
      .toEqual(["1,0", "1,1", "1,2", "1,3"]);
    // A Special with no far-row rider draws none.
    const plain = place(s, "leaf_sumerose", "P1", 3, 1);
    expect(previewSpecialFarRow(s, plain.instanceId)).toEqual([]);
  });
});

describe("a smite's glow covers everything the sky hits", () => {
  it("Thunder Strike reaches the enemy home row the Home-Slot rule hid", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    // Storm alone in its own home row: nothing committed forward, so the
    // Home-Slot rule refuses the enemy home row to ordinary targeting.
    const storm = place(s, "bolt_storm", "P1", 3, 0);
    const zapped = place(s, "leaf_alpha", "P2", 0, 1, {
      curHp: 14, maxHp: 14, curShields: 0,
      status: { kind: "ELECTRIFIED", duration: 2, power: 0, source: "BOLT" },
    });
    // It was invisible to the picker and hit by the Special - the one direction
    // a preview must never be wrong in.
    expect(specialTargets(s, storm.instanceId).map((t) => t.instanceId)).toContain(zapped.instanceId);
    const next = applyIntent(battleWith(s, storm.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetId: zapped.instanceId,
    });
    expect(next.cards[zapped.instanceId].curHp).toBeLessThan(14);
  });

  it("...and passes over an opponent without the status", () => {
    const s = prepState();
    s.players.P1.magicPool = 5;
    const storm = place(s, "bolt_storm", "P1", 3, 0);
    const clean = place(s, "leaf_alpha", "P2", 0, 1, { curHp: 14, maxHp: 14, curShields: 0 });
    // requireStatus is the one filter `smite` DOES keep, so the glow keeps it too.
    expect(specialTargets(s, storm.instanceId)).toHaveLength(0);
    expect(canFireSpecial(s, storm.instanceId).ok).toBe(false);
    expect(clean.curHp).toBe(14);
  });

  it("the lit set IS the struck set, for a smite with no status gate at all", () => {
    // Meteor Fall names no status: every living opponent, wherever it stands.
    const s = prepState();
    const boss = place(s, "boss_umbranova", "P2", 0, 0);
    const a = place(s, "leaf_alpha", "P1", 3, 0);
    const b = place(s, "leaf_greegon", "P1", 3, 3);
    const lit = specialTargets(s, boss.instanceId).map((t) => t.instanceId).sort();
    expect(lit).toEqual([a.instanceId, b.instanceId].sort());
  });
});

describe("owner's 2026-12-16 upgrades: Havoc and Volta", () => {
  it("Havoc's ThunderShot hits every opponent in the 3 squares ahead in its column, through them", () => {
    const s = bigPrepState(5);
    s.players.P1.magicPool = 5;
    const havoc = place(s, "bolt_havoc", "P1", 4, 2);
    const a = place(s, "dusk_gool", "P2", 3, 2, { curHp: 30, curShields: 0 });
    const b = place(s, "dusk_gool", "P2", 2, 2, { curHp: 30, curShields: 0 });
    const c = place(s, "dusk_gool", "P2", 1, 2, { curHp: 30, curShields: 0 });
    const beyond = place(s, "dusk_gool", "P2", 0, 2, { curHp: 30, curShields: 0 }); // 4 ahead
    const side = place(s, "dusk_gool", "P2", 3, 3, { curHp: 30, curShields: 0 }); // next lane
    expect(specialIsZone(getDef("bolt_havoc").special)).toBe(true);
    expect(previewSpecialZoneAhead(s, havoc.instanceId).map((p) => `${p.row},${p.col}`).sort())
      .toEqual(["1,2", "2,2", "3,2"]);
    const ids = specialTargets(s, havoc.instanceId).map((t) => t.instanceId).sort();
    expect(ids).toEqual([a.instanceId, b.instanceId, c.instanceId].sort());
    const next = applyIntent(battleWith(s, havoc.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetIds: ids,
    });
    for (const t of [a, b, c]) {
      expect(next.cards[t.instanceId].curHp, "in the lane").toBe(23);
      expect(statusOf(next.cards[t.instanceId], "PARALYZE")).toBeTruthy();
    }
    expect(next.cards[beyond.instanceId].curHp, "4th square").toBe(30);
    expect(next.cards[side.instanceId].curHp, "next lane").toBe(30);
  });

  it("ThunderShot MUTES only a target that already carried a status", () => {
    const s = bigPrepState(5);
    s.players.P1.magicPool = 5;
    const havoc = place(s, "bolt_havoc", "P1", 4, 2);
    const clean = place(s, "dusk_gool", "P2", 3, 2, { curHp: 30, curShields: 0 });
    const marked = place(s, "dusk_gool", "P2", 2, 2, { curHp: 30, curShields: 0 });
    applyStatus(s, s.cards[marked.instanceId], "BURN", 2, 1, "PYRO");
    const next = applyIntent(battleWith(s, havoc.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special",
      targetIds: [clean.instanceId, marked.instanceId],
    });
    expect(statusOf(next.cards[clean.instanceId], "MUTED")).toBeFalsy();
    expect(statusOf(next.cards[marked.instanceId], "MUTED")).toBeTruthy();
  });

  it("Volta's Rodds arrive upgraded (+3 shields) and Grid Deployment costs 1", () => {
    expect(getDef("bolt_volta").special?.cost).toBe(1);
    const stock = getDef("bolt_rodd").shields;
    const s = prepState();
    s.players.P1.gold = 20;
    const h = giveHand(s, "P1", "bolt_volta");
    const n = applyIntent(s, { type: "SUMMON", player: "P1", handId: h, col: 1 });
    const rodd = boardCards(n, "P1").find((c) => c.defId === "bolt_rodd")!;
    expect(rodd.curShields, "Relay Network's Rodd").toBe(stock + 3);
    const volta = boardCards(n, "P1").find((c) => c.defId === "bolt_volta")!;
    SPECIAL_HANDLERS.spawn(n, n.cards[volta.instanceId], [], getDef("bolt_volta").special!.params!);
    const two = boardCards(n, "P1").filter((c) => c.defId === "bolt_rodd");
    expect(two.length).toBe(2);
    for (const r of two) expect(r.curShields, "Grid Deployment's Rodd").toBe(stock + 3);
  });
});

describe("Totem's Spirit Howl (owner, 2026-12-16)", () => {
  it("WEAKENs opponents in its reach and gives allies in it +1 DMG for 2 rounds", () => {
    const s = bigPrepState(5);
    s.players.P1.magicPool = 5;
    const totem = place(s, "gale_totem", "P1", 4, 2);
    const near = place(s, "dusk_gool", "P2", 3, 3, { curHp: 30 });
    const far = place(s, "dusk_gool", "P2", 0, 0, { curHp: 30 });
    const ally = place(s, "gale_fano", "P1", 4, 1);
    const allyFar = place(s, "gale_fano", "P1", 0, 4);
    const before = effectiveDmg(s, s.cards[ally.instanceId]);
    const farBefore = effectiveDmg(s, s.cards[allyFar.instanceId]);
    const next = applyIntent(battleWith(s, totem.instanceId), {
      type: "BATTLE_ACTION", player: "P1", action: "special", targetIds: [],
    });
    expect(statusOf(next.cards[near.instanceId], "WEAKEN"), "opponent in reach").toBeTruthy();
    expect(statusOf(next.cards[far.instanceId], "WEAKEN"), "opponent out of reach").toBeFalsy();
    expect(effectiveDmg(next, next.cards[ally.instanceId]), "ally in reach").toBe(before + 1);
    expect(effectiveDmg(next, next.cards[allyFar.instanceId]), "ally out of reach").toBe(farBefore);
  });
});
