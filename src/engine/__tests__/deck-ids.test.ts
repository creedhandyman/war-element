import { afterEach, describe, expect, it, vi } from "vitest";
import { CORES, DECKS, coreById, deckById, getDef, pairingCards } from "../../data/cards";
import { PREMADE_DECKS, premadeDecksFor, type CustomDeck } from "../../data/custom-decks";
import { EVENT_DECKS } from "../../data/events";
import { openingDeck } from "../../ui/arena-nav";
import { createInitialState } from "../state";
import type { GameState, PlayerId } from "../types";

// An id nobody knew used to deal DECKS[0] without a word: a measurement run on
// core ids played Leaf/Pyro against itself and reported a believable number.

const NOT_IDS = ["", "leaf_pyr", "LEAF", "constructor", "inferno_blitz", undefined as unknown as string];
const cardsOf = (s: GameState, p: PlayerId) => [...s.players[p].hand.map((h) => h.defId), ...s.players[p].deck];
const elementsOf = (ids: readonly string[]) => [...new Set(ids.map((id) => getDef(id).element))];

describe("deckById: a known id or an error", () => {
  it("knows every starter deck and every element core, and no id means two things", () => {
    for (const d of DECKS) expect(deckById(d.id)).toBe(d);
    for (const c of CORES) expect(deckById(c.id)).toBe(c);
    const ids = [...DECKS, ...CORES].map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(NOT_IDS)("throws on %j, naming the id and the ones it knows", (id) => {
    expect(() => deckById(id)).toThrow(`"${id}"`);
    expect(() => deckById(id)).toThrow(/leaf_pyro.*bore/);
  });

  it("coreById and pairingCards throw too: a starter-deck id is not a core", () => {
    for (const c of CORES) expect(coreById(c.id)).toBe(c);
    for (const id of [...NOT_IDS, "leaf_pyro"]) expect(() => coreById(id)).toThrow(`"${id}"`);
    expect(() => pairingCards("leaf", "pyr")).toThrow('"pyr"');
    expect(elementsOf(pairingCards("leaf", "pyro")).sort()).toEqual(["LEAF", "PYRO"]);
  });
});

describe("createInitialState: the deck asked for is the deck dealt", () => {
  it("deals the core an id names, in every seat", () => {
    const s = createInitialState(7, "aqua", "dusk", [], undefined, undefined, 7, undefined, undefined, undefined,
      [{ id: "P3", deck: "gale" }, { id: "P4", deck: "bolt" }]);
    expect((["P1", "P2", "P3", "P4"] as const).map((p) => elementsOf(cardsOf(s, p))))
      .toEqual([["AQUA"], ["DUSK"], ["GALE"], ["BOLT"]]);
  });

  it("refuses an unknown id in any seat", () => {
    expect(() => createInitialState(7, "nope")).toThrow('"nope"');
    expect(() => createInitialState(7, "leaf", "nope")).toThrow('"nope"');
    expect(() => createInitialState(7, "leaf", "pyro", [], undefined, undefined, 7, undefined, undefined, undefined,
      [{ id: "P3", deck: "nope" }])).toThrow('"nope"');
  });

  it("still opens with no decks named (the app's first frame), and takes a list as it is", () => {
    const s = createInitialState(7);
    expect(cardsOf(s, "P1").sort()).toEqual([...deckById("leaf_pyro").cards].sort());
    expect(cardsOf(s, "P2").sort()).toEqual([...deckById("bore_dusk").cards].sort());
    expect(cardsOf(createInitialState(7, ["leaf_weeds"], []), "P1")).toEqual(["leaf_weeds"]);
  });
});

describe("seatedDeck: a player's old id gets a real deck, and says so", () => {
  afterEach(() => vi.restoreAllMocks());
  const shelf = premadeDecksFor(4);
  const mine: CustomDeck = { id: "custom_mine", name: "Mine", cards: shelf[3].cards.slice() };
  const pool: CustomDeck[] = [...shelf, mine, ...EVENT_DECKS];
  /** A fresh page: which ids have been reported is remembered per page. */
  async function page() {
    vi.resetModules();
    const { seatedDeck } = await import("../../data/deck-lookup");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    return { seat: (id: string) => seatedDeck(id, pool, shelf[0]), warn };
  }

  it("hands back premades, your own squads and event decks untouched", async () => {
    const { seat, warn } = await page();
    for (const d of pool) expect(seat(d.id)).toBe(d);
    expect(warn).not.toHaveBeenCalled();
  });

  it("a squad deleted while seated: the first premade, logged once however often it is drawn", async () => {
    const { seat, warn } = await page();
    for (let i = 0; i < 5; i++) expect(seat("custom_deleted")).toBe(shelf[0]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('"custom_deleted"');
    expect(warn.mock.calls[0][0]).toContain(shelf[0].name);
    seat("custom_other");
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("a premade from the other board's shelf is the ordinary step between sizes, not worth a line", async () => {
    const { seat, warn } = await page();
    expect(seat(premadeDecksFor(5)[2].id)).toBe(shelf[0]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("a last deck saved by an old build opens on the default, and deals", async () => {
    const { seat, warn } = await page();
    const pickable = [...PREMADE_DECKS, mine].map((d) => d.id);
    for (const old of ["gone_premade", "leaf_pyro", "leaf"]) {
      const id = openingDeck(old, pickable, shelf[0].id);
      expect(id).toBe(shelf[0].id);
      expect(cardsOf(createInitialState(7, seat(id).cards, mine.cards), "P1").sort()).toEqual([...shelf[0].cards].sort());
    }
    expect(warn).not.toHaveBeenCalled();
  });
});
