// Two grants, both onto machinery that already existed.
//
// Trample Through is the TRAMPLE keyword now, not a `shoveWeaker` boolean. The
// rule and its gates are untouched — only where the flag lives changed — so
// these tests carried over as they were, which is the point of moving it.
//
// Trample Through (`shoveWeaker`) and heal-on-basic (`basicHealsAllies`) were
// each fully implemented and each carried by a card or four already, so what is
// worth testing is not the mechanic — it is that the RIGHT cards now have it,
// that the gates hold, and that the one interaction the new carriers created
// (a Bison that both tramples and cannot be trampled) resolves the way the
// rest of the game's pushes do.
import { describe, expect, it } from "vitest";
import { applyIntent } from "../phases";
import { effectiveMaxHp } from "../state";
import { canMove, shoveTarget, validTargets } from "../rules";
import { basicAttack } from "../combat";
import { CARDS, TOKENS, getDef } from "../../data/cards";
import { describeOwnPassives } from "../../ui/card-text";
import { place, prepState } from "./helpers";
import type { GameState, Pos } from "../types";

const TRAMPLERS = [
  "leaf_oakgre", "gale_buf", "bore_bearocks",
  "bore_bastion", "dawn_musk_ox", "gale_stormhide_bison",
  "pyro_burnout",
] as const;

/** P1 has priority and may move; put `mover` at r2c1 with `victim` ahead of it. */
function facing(moverId: string, victimId: string, opts: { beyondBlocked?: boolean } = {}) {
  const s = prepState();
  const mover = place(s, moverId, "P1", 2, 1);
  const victim = place(s, victimId, "P2", 1, 1);
  if (opts.beyondBlocked) place(s, "dusk_gool", "P2", 0, 1);
  // Oakgre is rooted at SP 0 and cannot move at all until Uprooted; give it the
  // legs so this measures the trample rule rather than the root.
  mover.spBonus = 6;
  return { s, mover, victim, to: { row: 1, col: 1 } as Pos };
}

const moveTo = (s: GameState, id: string, to: Pos) =>
  applyIntent(s, { type: "MOVE", player: "P1", instanceId: id, to } as never);

describe("Trample Through", () => {
  /** THE WHOLE CLUB, pinned. The list above names seven; a card that quietly
   *  LOSES the keyword outside those seven changes nothing any test looks at,
   *  and that has already happened here — a revert taken across cards.ts while
   *  measuring something else dropped TRAMPLE from twenty-one carriers to
   *  sixteen, and it took a per-card diff of the whole file to find. This is
   *  the cheap version of that diff. Adding or removing a trampler is a
   *  deliberate one-line edit here; losing five by accident is not. */
  it("is carried by exactly these cards", () => {
    const carrying = [...CARDS, ...TOKENS]
      .filter((d) => d.keywords.TRAMPLE).map((d) => d.id).sort();
    expect(carrying).toEqual([
      "aqua_polarbear", "bore_bastion", "bore_bearocks", "bore_bolder",
      "bore_rhino", "bore_rolling_boulder_tok", "bore_spinosaur",
      "boss_continental", "boss_hoarfell", "boss_kato",
      "dawn_equestrian", "dawn_golden_bull_tok", "dawn_musk_ox", "dawn_warphant",
      "dusk_skelider", "gale_buf", "gale_stormhide_bison",
      "leaf_oakgre", "leaf_wintermoose", "pyro_burnout", "pyro_fire_giant_tok",
      "pyro_warkiln",
    ]);
  });

  it("Spinosaur tramples, and its SP is what keeps that fair", () => {
    // The keyword is a PREP move onto an adjacent lighter body, so it is worth
    // one step a turn — and at SP 4 this is a one-step body (SP_SLOW_MAX is 5).
    // It buys the slowest card in the tribe the right not to be walled off by
    // whatever cheap thing parks in front of it.
    const d = getDef("bore_spinosaur");
    expect(d.keywords.TRAMPLE).toBe(true);
    expect(d.sp, "still slow — the brake on the grant").toBe(4);
    // The fourth of the eight Mountain Beasts to carry it, and the second
    // heaviest of those four — Bearocks is 30.
    const beasts = CARDS.filter((c) => c.tribe === "Mountain Beasts" && c.keywords.TRAMPLE);
    expect(beasts.map((c) => c.id).sort())
      .toEqual(["bore_bearocks", "bore_bolder", "bore_rhino", "bore_spinosaur"]);
    expect([...beasts].sort((a, b) => b.hp - a.hp).map((c) => c.hp))
      .toEqual([30, 28, 20, 18]);
  });

  it("...and it actually shoves something lighter in Prep", () => {
    const f = facing("bore_spinosaur", "dusk_gool");
    expect(effectiveMaxHp(f.s, f.s.cards[f.victim.instanceId]))
      .toBeLessThan(effectiveMaxHp(f.s, f.s.cards[f.mover.instanceId]));
    expect(canMove(f.s, "P1", f.mover.instanceId, f.to).ok, "the shove is legal").toBe(true);
    const n = moveTo(f.s, f.mover.instanceId, f.to);
    expect(n.cards[f.mover.instanceId].pos, "took the slot").toEqual(f.to);
    expect(n.cards[f.victim.instanceId].pos, "driven back").toEqual({ row: 0, col: 1 });
  });

  it("...but not something heavier", () => {
    // The weight gate, on the card most likely to make it look absent: 28 HP
    // out-weighs 367 of the 396 non-boss cards, so the ONE case worth pinning
    // is the handful it does not.
    const f = facing("bore_spinosaur", "leaf_oakgre"); // 55 HP
    expect(canMove(f.s, "P1", f.mover.instanceId, f.to).ok, "cannot walk through a bigger body").toBe(false);
  });

  it("is a KEYWORD on every carrier, and they are the heavy ones", () => {
    // A keyword rather than a def field, so it reads as a chip on the card the
    // way FLYING and BLOCK do — the ability was always printed to the player as
    // "Trample Through" and now the data says the same thing.
    for (const id of TRAMPLERS) expect(getDef(id).keywords.TRAMPLE, id).toBe(true);
    // The gate is max HP, so a trampler has to outweigh something for the grant
    // to be worth anything. The club runs 16 (Stormhide Bison) to 55 (Oakgre)
    // and Burnout joins at 24 — comfortably mid-pack, and above the median.
    // 16 is the floor rather than a round number because that is what the
    // lightest carrier actually is; a trampler under it would be a card
    // carrying an ability it could almost never use.
    for (const id of TRAMPLERS) expect(getDef(id).hp, `${id} too light to shove anything`).toBeGreaterThanOrEqual(16);
    expect(getDef("pyro_burnout").hp).toBe(24);
  });

  it("Burnout tramples, and its own kit is what it walks into", () => {
    // Not just the flag: the reason it was given. Trample puts Burning Frame's
    // owner in contact on purpose, so the shove and the punish are one move.
    const s = prepState();
    const burn = place(s, "pyro_burnout", "P1", 2, 1);
    const victim = place(s, "dusk_gool", "P2", 1, 1);
    burn.spBonus = 6;
    const to = { row: 1, col: 1 } as Pos;
    expect(canMove(s, "P1", burn.instanceId, to).ok, "steps onto a lighter card").toBe(true);
    const n = moveTo(s, burn.instanceId, to);
    expect(n.cards[burn.instanceId].pos).toEqual({ row: 1, col: 1 });
    expect(n.cards[victim.instanceId].pos, "driven back a slot").toEqual({ row: 0, col: 1 });
    expect(getDef("pyro_burnout").onHitByMelee?.status?.kind, "and melee into it still burns").toBe("BURN");
  });

  it("does not trample something as big as it", () => {
    // 24 HP is the lower end of the club: Polar King at 22 moves, Burnout's own
    // 24 does not move a 24. The gate is strictly-less, not less-or-equal.
    const s = prepState();
    const burn = place(s, "pyro_burnout", "P1", 2, 1);
    place(s, "pyro_burnout", "P2", 1, 1);
    burn.spBonus = 6;
    expect(canMove(s, "P1", burn.instanceId, { row: 1, col: 1 } as Pos).ok).toBe(false);
  });

  it("steps onto a weaker enemy and drives it back a slot", () => {
    const { s, mover, victim, to } = facing("bore_bearocks", "dusk_gool"); // 30 HP vs less
    expect(canMove(s, "P1", mover.instanceId, to).ok).toBe(true);
    const n = moveTo(s, mover.instanceId, to);
    expect(n.cards[mover.instanceId].pos).toEqual({ row: 1, col: 1 });
    expect(n.cards[victim.instanceId].pos, "driven straight back, same line").toEqual({ row: 0, col: 1 });
  });

  it("refuses an enemy that is not weaker", () => {
    // The gate is effective MAX HP, and same-or-bigger is a wall.
    //
    // The pairing used to be Bearocks against Bastion at 30 against 31. It is
    // not that any more, and the reason is worth having here: Bearocks carries
    // Mountain Kin, a tribe aura worth +2 max HP that reaches its own holder,
    // so it walks in at 32 and Bastion's 31 no longer stops it. Skullking, also
    // 32, is the honest replacement — a body it genuinely cannot move.
    const { s, mover, to } = facing("bore_bearocks", "dusk_skullking");
    expect(canMove(s, "P1", mover.instanceId, to).ok).toBe(false);
  });

  it("...and Mountain Kin is what decides some of those matchups", () => {
    // The aura does not merely make the tribe harder to kill: TRAMPLE compares
    // max HP, so +2 widens the set of bodies a Mountain Beast can shove. A 31 HP
    // body walled Bearocks at 30 and does not wall it at 32. Pinned because it
    // is the load-bearing half of an aura that otherwise reads as a small
    // survivability bump. (The 31 HP body was Bastion until it went to 35 on
    // 2026-10-05 — now out of Bearocks' reach either way — so the victim here
    // is held at 31 rather than read off a card.)
    const { s, mover, victim, to } = facing("bore_bearocks", "bore_bastion");
    victim.maxHp = 31; victim.curHp = 31;
    expect(effectiveMaxHp(s, s.cards[mover.instanceId]), "lifted by its own aura").toBe(32);
    expect(canMove(s, "P1", mover.instanceId, to).ok, "31 is no longer a wall").toBe(true);
  });

  it("KNOCKS ASIDE when the slot behind the victim is taken", () => {
    // Was "refuses". Nothing is crushed against another body — but the victim is
    // no longer safe behind one either: with the straight square blocked it is
    // driven into a free square to the side instead, preferring whichever is
    // furthest from the trampler.
    const { s, mover, to } = facing("bore_bearocks", "dusk_gool", { beyondBlocked: true });
    const shove = shoveTarget(s, s.cards[mover.instanceId], to);
    expect(shove, "it still goes through").not.toBeNull();
    expect(shove!.dest, "and not onto the square the trampler is vacating")
      .not.toEqual(mover.pos);
    expect(canMove(s, "P1", mover.instanceId, to).ok).toBe(true);
  });

  it("...and refuses only when the victim has NOWHERE to go", () => {
    // The real limit now: boxed in on every side. This is the case that keeps
    // the shove from being unconditional.
    const s = prepState();
    const mover = place(s, "bore_bearocks", "P1", 2, 1);
    mover.spBonus = 6;
    place(s, "dusk_gool", "P2", 1, 1, { curHp: 8, maxHp: 8 });
    for (const [r, c] of [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2], [2, 0], [2, 2]])
      place(s, "dusk_gool", "P2", r, c, { curHp: 8, maxHp: 8 });
    expect(shoveTarget(s, s.cards[mover.instanceId], { row: 1, col: 1 } as Pos)).toBeNull();
  });

  it("Braced Stance stops a trample like it stops every other push", () => {
    // The interaction the new carriers created: Stormhide Bison both tramples
    // and is pushImmune. `pushBack` and `pull` already refused to move these;
    // a trample that shoved one anyway would have been the only push in the
    // game that ignores "it doesn't budge".
    const { s, mover, to } = facing("bore_bearocks", "gale_stormhide_bison");
    expect(getDef("gale_stormhide_bison").pushImmune).toBe(true);
    expect(canMove(s, "P1", mover.instanceId, to).ok).toBe(false);
  });

  it("does not trample an ALLY", () => {
    const s = prepState();
    const mover = place(s, "bore_bearocks", "P1", 2, 1);
    place(s, "dusk_gool", "P1", 1, 1);
    expect(canMove(s, "P1", mover.instanceId, { row: 1, col: 1 } as Pos).ok).toBe(false);
  });
});

describe("Warkiln rolls forward on its attacks, trampling what is in the way", () => {
  const swing = (setup?: (s: GameState) => void, victimId = "dusk_gool") => {
    const s = prepState();
    const kiln = place(s, "pyro_warkiln", "P1", 2, 1);
    // Enough CURRENT HP to survive the swing; max HP is what the weight gate reads.
    const foe = place(s, victimId, "P2", 1, 1, { curHp: 20, maxHp: 20, curShields: 0 });
    setup?.(s);
    basicAttack(s, kiln.instanceId, foe.instanceId);
    return { s, kiln: s.cards[kiln.instanceId], foe: s.cards[foe.instanceId] };
  };

  it("drives back the lighter card it just hit and takes its slot", () => {
    const { kiln, foe } = swing();
    expect(foe.curHp, "the attack landed first").toBeLessThan(20);
    expect(kiln.pos).toEqual({ row: 1, col: 1 });
    expect(foe.pos).toEqual({ row: 0, col: 1 });
  });

  it("rolls into the open slot when the target stands off its column", () => {
    const s = prepState();
    const kiln = place(s, "pyro_warkiln", "P1", 2, 1);
    const foe = place(s, "dusk_gool", "P2", 2, 2, { curHp: 20, maxHp: 20 });
    basicAttack(s, kiln.instanceId, foe.instanceId);
    expect(s.cards[kiln.instanceId].pos).toEqual({ row: 1, col: 1 });
    expect(s.cards[foe.instanceId].pos, "only what is in its way is moved").toEqual({ row: 2, col: 2 });
  });

  it("is stopped by a card as heavy as it is", () => {
    const { kiln, foe } = swing((s) => {
      for (const c of Object.values(s.cards)) if (c.owner === "P2") { c.maxHp = 32; c.curHp = 32; }
    });
    expect(kiln.pos).toEqual({ row: 2, col: 1 });
    expect(foe.pos).toEqual({ row: 1, col: 1 });
  });

  it("is stopped by a braced card, like every other push", () => {
    const { kiln, foe } = swing(undefined, "gale_stormhide_bison");
    expect(kiln.pos).toEqual({ row: 2, col: 1 });
    expect(foe.pos).toEqual({ row: 1, col: 1 });
  });

  it("says so on the card", () => {
    const text = describeOwnPassives(getDef("pyro_warkiln")).join(" ");
    expect(text).toMatch(/Grinding Tracks/);
    expect(text).toMatch(/trampling a lighter opponent/);
    // ...and a roller without TRAMPLE does not claim it.
    expect(describeOwnPassives(getDef("bore_rollo")).join(" ")).not.toMatch(/trampling/);
  });
});

describe("Amble's basic can heal", () => {
  it("carries the ability", () => {
    expect(getDef("dawn_amble").basicHealsAllies).toBe(true);
  });

  it("aimed at a hurt ally, it heals for its DMG and strikes nothing", () => {
    const s = prepState();
    const amble = place(s, "dawn_amble", "P1", 2, 1);
    const hurt = place(s, "dawn_musk_ox", "P1", 2, 2, { curHp: 4, maxHp: 18 });
    const before = s.cards[hurt.instanceId].curHp;
    const r = basicAttack(s, amble.instanceId, hurt.instanceId);
    expect(s.cards[hurt.instanceId].curHp, "healed, not hit").toBeGreaterThan(before);
    expect(r?.landedHits, "and it was not an attack").toBe(0);
    expect(s.log.some((l) => /tends/.test(l))).toBe(true);
  });

  it("still attacks enemies normally", () => {
    // The half that keeps it a card rather than a heal button.
    const s = prepState();
    const amble = place(s, "dawn_amble", "P1", 2, 1);
    const foe = place(s, "dusk_gool", "P2", 1, 1, { curHp: 40, maxHp: 40, curShields: 0 });
    basicAttack(s, amble.instanceId, foe.instanceId);
    expect(s.cards[foe.instanceId].curHp).toBeLessThan(40);
  });

  it("offers hurt allies and never itself", () => {
    // The rule lives in the TARGET LIST, not in the swing: a lone Amble must
    // not be able to top itself up every round for free, and a full-HP ally is
    // a wasted turn the AI should not be offered either.
    const s = prepState();
    const amble = place(s, "dawn_amble", "P1", 2, 1, { curHp: 3, maxHp: 10 });
    const hurt = place(s, "dawn_musk_ox", "P1", 2, 2, { curHp: 4, maxHp: 18 });
    const whole = place(s, "dawn_star", "P1", 2, 0);
    const foe = place(s, "dusk_gool", "P2", 1, 1);
    const ids = validTargets(s, amble.instanceId).map((c) => c.instanceId);
    expect(ids, "the wounded ally").toContain(hurt.instanceId);
    expect(ids, "and the enemy").toContain(foe.instanceId);
    expect(ids, "never itself, however hurt").not.toContain(amble.instanceId);
    expect(ids, "and not an ally at full HP").not.toContain(whole.instanceId);
  });
});

describe("TRAMPLE shoves in EVERY direction — it is not a forward charge", () => {
  // Asked for as "allow trample to work to the side as well", and it already
  // did: `shoveTarget` takes its direction from the MOVE (dr/dc), so any single
  // king-step qualifies and the victim is driven straight back along whichever
  // way the trampler came. Pinned here because the behaviour is invisible in
  // practice and reads as forward-only for a reason that is nothing to do with
  // direction — see the next test.
  const ram = (pr: number, pc: number, vr: number, vc: number, vhp = 8) => {
    const s = prepState();
    const t = place(s, "pyro_burnout", "P1", pr, pc, { curHp: 24, maxHp: 24 });
    place(s, "dusk_gool", "P2", vr, vc, { curHp: vhp, maxHp: vhp });
    return shoveTarget(s, s.cards[t.instanceId], { row: vr, col: vc } as Pos);
  };
  it("forward", () => expect(ram(2, 1, 1, 1)).not.toBeNull());
  it("sideways, either way", () => {
    expect(ram(1, 1, 1, 2), "right").not.toBeNull();
    expect(ram(1, 2, 1, 1), "left").not.toBeNull();
  });
  it("backward", () => expect(ram(1, 1, 2, 1)).not.toBeNull());
  it("diagonally", () => expect(ram(2, 1, 1, 2)).not.toBeNull());
});

describe("what actually stops a sideways trample is the room BEYOND", () => {
  // The real answer to "trample doesn't work to the side". Direction was never
  // the gate — the shove needs the square past the victim to be on the board,
  // empty and uncaptured, and "past the victim" is measured along the SHOVE.
  // Forward that square is deeper into the board and usually free; sideways it
  // is the next column out, which on a 4-wide board is off the edge half the
  // time. Same rule, wildly different hit rate.
  const lateral = (pc: number, vc: number, behind?: number, vhp = 8) => {
    const s = prepState();
    const t = place(s, "pyro_burnout", "P1", 2, pc, { curHp: 24, maxHp: 24 });
    place(s, "dusk_gool", "P2", 2, vc, { curHp: vhp, maxHp: vhp });
    if (behind !== undefined) place(s, "dusk_gool", "P2", 2, behind, { curHp: 8, maxHp: 8 });
    return shoveTarget(s, s.cards[t.instanceId], { row: 2, col: vc } as Pos);
  };
  it("shoves when the next column out is free", () => {
    expect(lateral(1, 2)).not.toBeNull();
  });
  it("works at the board EDGE now — the victim is knocked aside instead", () => {
    // THE CASE THIS WAS ALL FOR. Sideways into the edge column used to refuse:
    // "beyond" was off the board, so a lateral trample failed on half the
    // columns of a 4-wide board and TRAMPLE read as forward-only.
    const shove = lateral(2, 3);
    expect(shove).not.toBeNull();
    expect(shove!.dest.col, "shoved off the edge column").not.toBe(3);
  });
  it("knocks the victim aside when something is standing beyond it", () => {
    expect(lateral(1, 2, 3)).not.toBeNull();
  });
  it("refuses a victim with equal or greater max HP, sideways as anywhere", () => {
    expect(lateral(1, 2, undefined, 24)).toBeNull();
  });
});
