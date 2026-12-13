import { describe, expect, it } from "vitest";
import { getDef } from "../../data/cards";
import { advance, applyIntent } from "../phases";
import { getSpell } from "../spells";
import type { GameState, StatusEffect } from "../types";
import {
  cardAttack, cardAttackEffects, lookVariant, roundEndEffects, spellEffects, spellVariant, wallsCrossed, type SpellFx,
} from "../../ui/vfx/spell-fx";
import { atBattle, place, prepState } from "./helpers";
import { DUSK_DRAIN } from "../auras";

type Tick = Extract<SpellFx, { kind: "tick" }>;
const ticks = (fx: SpellFx[]) => fx.filter((f): f is Tick => f.kind === "tick");
const sq = (f: { at: { row: number; col: number } }) => `${f.at.row},${f.at.col}`;
const status = (kind: StatusEffect["kind"], duration: number, power = 0): StatusEffect =>
  ({ kind, duration, power, source: "AQUA" });

/** Stand the battle at its end: every card has acted, so the next advance()
 *  is the one step that runs Cleanup. */
function endOfRound(s: GameState): GameState {
  const b = atBattle(s);
  b.battle!.index = b.battle!.queue.length;
  return b;
}

describe("the end of the round, drawn status by status", () => {
  it("each DOT a card carries bites it, BURN melting the plating it wore; then the heal", () => {
    let s = prepState(2);
    place(s, "leaf_greegon", "P1", 2, 0, { curHp: 9, curShields: 2, status: status("BURN", 2, 2) });
    place(s, "leaf_greegon", "P2", 1, 3, { curHp: 9, status: status("DOT", 2, 2) });
    place(s, "leaf_greegon", "P2", 0, 0); // full HP, nothing on it: nothing to draw
    s = endOfRound(s);
    const fx = ticks(roundEndEffects(s, advance(s)));
    const bites = fx.filter((f) => f.tick === "bite");
    expect(bites.map((f) => `${sq(f)} ${f.status}${f.melted ? " melted" : ""}`).sort()).toEqual(["1,3 DOT", "2,0 BURN melted"]);
    // Cleanup's order, as a stagger: the bites land first...
    expect(bites.every((f) => f.delay === 0)).toBe(true);
    // ...then the heal. Greegon takes 2 BURN and REGENERATES 2 in this same
    // step, ending on the HP it started with — it still healed, and a LEAF
    // card's heal is its Photosynthesis.
    const heal = fx.find((f) => sq(f) === "2,0" && f.tick === "photosynthesis");
    expect(heal?.delay).toBeGreaterThan(0);
    expect(fx.some((f) => sq(f) === "0,0")).toBe(false);
  });

  it("a status that runs out ends — the freeze shatters — and one with rounds left does not", () => {
    let s = prepState(2);
    place(s, "aqua_misty", "P1", 2, 0, { status: status("FREEZE", 1) });
    place(s, "aqua_misty", "P1", 2, 2, { status: status("FREEZE", 2) });
    s = endOfRound(s);
    const fx = ticks(roundEndEffects(s, advance(s)));
    expect(fx.filter((f) => f.tick === "expire").map((f) => `${sq(f)} ${f.status}`)).toEqual(["2,0 FREEZE"]);
  });

  it("DAWN's light burns off the oldest affliction — a cleanse, not an ending — and the rest run out after", () => {
    let s = prepState(2);
    const ox = place(s, "dawn_musk_ox", "P1", 2, 1);
    ox.statuses = [status("WEAKEN", 3, 1), status("BLIND", 1)];
    s = endOfRound(s);
    const fx = ticks(roundEndEffects(s, advance(s))).filter((f) => sq(f) === "2,1");
    const cleanse = fx.find((f) => f.tick === "cleanse");
    const ended = fx.find((f) => f.tick === "expire");
    expect(cleanse?.status).toBe("WEAKEN");
    expect(ended?.status).toBe("BLIND");
    expect(ended!.delay).toBeGreaterThan(cleanse!.delay);
  });

  it.skipIf(DUSK_DRAIN === 0)("Creeping Dark draws from the weakest card the DUSK card touches, back to itself", () => {
    let s = prepState(2);
    place(s, "dusk_vamp", "P1", 2, 1);
    place(s, "leaf_greegon", "P2", 1, 1, { curHp: 3 });
    place(s, "leaf_greegon", "P2", 1, 2, { curHp: 6 });
    s = endOfRound(s);
    const drains = roundEndEffects(s, advance(s)).filter((f) => f.kind === "drain");
    expect(drains).toEqual([expect.objectContaining({ from: { row: 1, col: 1 }, to: { row: 2, col: 1 } })]);
  });

  it("draws nothing for any step but the round's end", () => {
    const s = prepState(2);
    const a = place(s, "aqua_misty", "P1", 2, 0, { status: status("BURN", 1, 2) });
    s.phase = "battle";
    s.battle = { queue: [a.instanceId], index: 0, awaitingInput: null };
    expect(roundEndEffects(s, structuredClone(s))).toEqual([]);
  });
});

describe("an icy AQUA card attacks in ice", () => {
  it("is read off the card: the Frozen Flow, a kit that freezes, a name for the cold", () => {
    const s = prepState(1);
    expect(lookVariant(place(s, "aqua_misty", "P1", 3, 0))).toBeUndefined();
    expect(lookVariant(place(s, "aqua_misty", "P1", 3, 1, { flowMode: "ice" }))).toBe("ice");
    expect(lookVariant(place(s, "aqua_polarking", "P1", 3, 2))).toBe("ice"); // freezes whoever strikes it
    expect(lookVariant(place(s, "aqua_icyninza", "P1", 3, 3))).toBe("ice"); // Frostveil: the name alone
    expect(lookVariant(place(s, "aqua_blackice", "P2", 0, 0))).toBe("ice"); // the cold word closing a name
    expect(lookVariant(place(s, "leaf_greegon", "P2", 0, 1, { flowMode: "ice" }))).toBeUndefined(); // AQUA's only
  });

  it("but the Blue Whale throws water, though its Breach freezes; the Frozen Flow still turns it", () => {
    const s = prepState(1);
    expect(JSON.stringify(getDef("aqua_bluewhale")), "the kit still freezes").toContain('"FREEZE"');
    expect(lookVariant(place(s, "aqua_bluewhale", "P1", 3, 0))).toBeUndefined();
    expect(lookVariant(place(s, "aqua_bluewhale", "P1", 3, 1, { flowMode: "ice" }))).toBe("ice");
  });

  it("carries it from the attack down to every hit it lands", () => {
    const s = prepState(1);
    const polar = place(s, "aqua_polarking", "P1", 2, 1);
    const foe = place(s, "leaf_greegon", "P2", 1, 1);
    s.phase = "battle";
    s.battle = { queue: [polar.instanceId], index: 0, awaitingInput: null };
    const after = structuredClone(s);
    after.battle!.index = 1;
    after.cards[foe.instanceId].curHp -= 3;
    expect(cardAttack(s, after)?.variant).toBe("ice");
    const hits = cardAttackEffects(s, after).filter((f) => f.kind === "hit");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ variant: "ice" });
  });

  it("the Blue Whale's shot and its Breach both land as water", () => {
    for (const action of ["basic", "special"] as const) {
      const s = prepState(1);
      s.players.P1.magicPool = 5;
      const whale = place(s, "aqua_bluewhale", "P1", 3, 1);
      const foe = place(s, "leaf_greegon", "P2", 1, 1, { curShields: 0 });
      s.phase = "battle";
      s.battle = { queue: [whale.instanceId], index: 0, awaitingInput: whale.instanceId };
      const after = applyIntent(s, { type: "BATTLE_ACTION", player: "P1", action, targetId: foe.instanceId });
      const atk = cardAttack(s, after);
      expect(atk, action).toMatchObject({ melee: false, special: action === "special" });
      expect(atk?.variant, action).toBeUndefined();
      const hits = cardAttackEffects(s, after).filter((f) => f.kind === "hit");
      expect(hits.length, action).toBeGreaterThan(0);
      for (const h of hits) expect(h, action).not.toHaveProperty("variant", "ice");
    }
  });
});

describe("the ice spells look like ice", () => {
  it("are ice by their NAME — Tsunami and Maelstrom freeze too, but they are water", () => {
    const ice = ["aqua_ice_wall", "aqua_frost_patch", "aqua_glacial_wave", "aqua_chill"];
    const water = ["aqua_tsunami", "aqua_maelstrom", "aqua_downpour", "aqua_steam_vent"];
    for (const id of ice) expect(spellVariant(getSpell(id)), id).toBe("ice");
    for (const id of water) expect(spellVariant(getSpell(id)), id).toBeUndefined();
  });

  it("Ice Wall goes up as ice", () => {
    const s = prepState(1, "P2");
    s.players.P2.magicPool = 9;
    s.players.P2.spellbook = [{ defId: "aqua_ice_wall", used: false }];
    const after = applyIntent(s, { type: "CAST_SPELL", player: "P2", spellId: "aqua_ice_wall", row: 2 });
    expect(after.walls).toHaveLength(1);
    expect(spellEffects(s, after, "P1").find((f) => f.kind === "wall")).toMatchObject({ row: 2, variant: "ice" });
  });

  it("Chill's strike shatters in ice; its shield mode keeps the water shield of its art", () => {
    const cast = (mode: "attack" | "shield") => {
      const s = prepState(1, "P2");
      s.players.P2.magicPool = 9;
      s.players.P2.spellbook = [{ defId: "aqua_chill", used: false }];
      const foe = place(s, "leaf_greegon", "P1", 2, 0);
      const ally = place(s, "aqua_misty", "P2", 0, 0);
      const targetId = mode === "attack" ? foe.instanceId : ally.instanceId;
      return spellEffects(s, applyIntent(s, { type: "CAST_SPELL", player: "P2", spellId: "aqua_chill", targetId, mode }), "P1");
    };
    expect(cast("attack").find((f) => f.kind === "impact")).toMatchObject({ variant: "ice" });
    const shield = cast("shield").find((f) => f.kind === "shield");
    expect(shield).toBeDefined();
    expect(shield).not.toHaveProperty("variant");
  });

  it("Glacial Wave plates its AQUA allies in ice", () => {
    const s = prepState(1, "P2");
    s.players.P2.magicPool = 9;
    s.players.P2.spellbook = [{ defId: "aqua_glacial_wave", used: false }];
    place(s, "aqua_misty", "P2", 1, 0);
    place(s, "leaf_greegon", "P1", 2, 0);
    const after = applyIntent(s, { type: "CAST_SPELL", player: "P2", spellId: "aqua_glacial_wave", row: 1 });
    expect(spellEffects(s, after, "P1").find((f) => f.kind === "shield")).toMatchObject({ variant: "ice" });
  });

  it("a card that crosses an enemy Ice Wall and pays is bitten by ice — its own side's wall never bites it", () => {
    const s = prepState(1);
    const mover = place(s, "leaf_greegon", "P1", 3, 0);
    const friend = place(s, "leaf_greegon", "P2", 0, 3);
    s.walls = [
      { owner: "P2", spellId: "aqua_ice_wall", element: "AQUA", row: 2, dmg: 2, status: status("FREEZE", 1), roundsLeft: 3 },
      { owner: "P2", spellId: "aqua_ice_wall", element: "AQUA", row: 1, dmg: 2, status: status("FREEZE", 1), roundsLeft: 3 },
    ];
    const after = structuredClone(s);
    after.cards[mover.instanceId].pos = { row: 2, col: 0 };
    after.cards[mover.instanceId].curHp -= 2;
    after.cards[mover.instanceId].statuses = [status("FREEZE", 1)];
    after.cards[friend.instanceId].pos = { row: 1, col: 3 }; // crosses its own side's wall: nothing
    expect(wallsCrossed(s, after)).toEqual([{ kind: "wallBite", at: { row: 2, col: 0 }, element: "AQUA", variant: "ice" }]);
  });
});

