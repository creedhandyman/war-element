// The first free pack deals a 1-drop (`isFirstPack`, story.ts). A play-test of
// L1 found the enemy fielding cost 1/1/2 against a player with no 1-cost card
// in hand; 29% of fresh squads held none, and `seedOpeningCurve` can only raise
// a cheap card that is in the deck. This pins the guarantee, that it stays on
// the first pack, and that the rest of the pack is untouched.

import { describe, expect, it } from "vitest";
import { CARDS, getDef } from "../../data/cards";
import {
  FIRST_PACK_CHEAP_COST, FIRST_PACK_CHEAP_SLOTS, PACK_SIZE, STARTER_DECK, applyPack, isFirstPack,
  newHero, newSave, openPack, setPackLean, type StorySave,
} from "../../data/story";
import { OPENING_CHEAP_COST } from "../state";

const EPIC_UP = ["epic", "legendary", "mythic"];
const rng = (seed: number) => {
  let n = seed;
  return () => ((n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
};
const cheap = (id: string) => getDef(id).cost <= FIRST_PACK_CHEAP_COST;

describe("the first free pack", () => {
  it("is cheap where the engine's opening guarantee is cheap", () => {
    expect(FIRST_PACK_CHEAP_COST).toBe(OPENING_CHEAP_COST);
    expect(FIRST_PACK_CHEAP_SLOTS).toBe(1);
  });

  it("opens on a 1-drop, and is still five cards with an Epic or better", () => {
    for (let seed = 0; seed < 200; seed++) {
      const { pulled } = openPack(newSave(), rng(seed));
      expect(pulled, `seed ${seed}`).toHaveLength(PACK_SIZE);
      expect(cheap(pulled[0]), `seed ${seed}: ${pulled[0]} costs ${getDef(pulled[0]).cost}`).toBe(true);
      expect(pulled.some((id) => EPIC_UP.includes(getDef(id).rarity ?? "")), `seed ${seed}`).toBe(true);
    }
  });

  it("puts a 1-drop in every first squad", () => {
    // `foldIntoSquad` walks the first pack straight into the squad, so the
    // card the fix deals is the card L1 is fought with.
    for (let seed = 0; seed < 200; seed++) {
      const save = newSave();
      const after = applyPack(save, openPack(save, rng(seed)));
      expect(after.deck.some(cheap), `seed ${seed}: ${after.deck.join(", ")}`).toBe(true);
    }
  });

  it("still deals a 1-drop when an element lean is set", () => {
    const leaned = setPackLean(newSave(), "PYRO")!;
    expect(leaned).not.toBeNull();
    for (let seed = 0; seed < 100; seed++)
      expect(cheap(openPack(leaned, rng(seed)).pulled[0]), `seed ${seed}`).toBe(true);
  });

  it("never touches the Epic guarantee: every 1-drop is a Rare", () => {
    // If a cost-1 Epic ever existed, the first slot could satisfy the guarantee
    // on its own and the comment in openPack would be wrong.
    const offenders = CARDS.filter((c) => !c.boss && cheap(c.id) && c.rarity !== "rare").map((c) => c.id);
    expect(offenders).toEqual([]);
  });
});

describe("...and only the first", () => {
  const fresh = newSave();

  it("a brand-new save is owed it", () => {
    expect(fresh.collection).toEqual(STARTER_DECK);
    expect(isFirstPack(fresh)).toBe(true);
  });

  it("not once the pack is opened", () => {
    const after = applyPack(fresh, openPack(fresh, rng(1)));
    expect(isFirstPack(after)).toBe(false);
  });

  it("not on a pack that is bought rather than owed", () => {
    const bought: StorySave = { ...fresh, hero: { ...newHero(), freePacks: 0, shards: 500 } };
    expect(isFirstPack(bought)).toBe(false);
  });

  it("not once the first fight is won", () => {
    expect(isFirstPack({ ...fresh, cleared: ["L1"] })).toBe(false);
  });

  it("not for a save that owns more than the starter", () => {
    expect(isFirstPack({ ...fresh, collection: [...STARTER_DECK, "leaf_oak"] })).toBe(false);
  });

  it("later packs roll the ordinary table: some open on a card above cost 1", () => {
    const later: StorySave = { ...fresh, collection: [...STARTER_DECK, "leaf_oak"] };
    const firsts = Array.from({ length: 60 }, (_, s) => openPack(later, rng(s)).pulled[0]);
    expect(firsts.some((id) => !cheap(id))).toBe(true);
  });
});
