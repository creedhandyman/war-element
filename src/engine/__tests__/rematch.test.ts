// A REMATCH IS THE SAME MATCH AGAIN: the same seats, the same decks, the same
// mode. On the 7x7 it used to come back as a plain two-player duel on an
// oversized board, with no Points to hold and the third and fourth players gone.
import { describe, expect, it } from "vitest";
import { CORES } from "../../data/cards";
import { dealFromSetup, type MatchSetup } from "../../data/rematch";
import { advance, needsInput } from "../phases";
import { seatsOf } from "../types";

const deck = (i: number) => [...CORES[i].cards];
const dom = (over: Partial<MatchSetup> = {}): MatchSetup => ({
  p1: deck(0), p2: deck(1), board: 7, humans: ["P1"],
  extra: [{ id: "P3", deck: deck(2) }, { id: "P4", deck: deck(3) }], ...over,
});

describe("dealing a rematch", () => {
  it("a duel is dealt exactly as it always was", () => {
    const g = dealFromSetup({ p1: deck(0), p2: deck(1), board: 4, humans: ["P1", "P2"] }, 7);
    expect(seatsOf(g)).toEqual(["P1", "P2"]);
    expect(g.domination).toBeUndefined();
    expect(g.humans).toEqual(["P1", "P2"]);
  });

  it("Domination comes back as Domination, with everybody in it", () => {
    const g = dealFromSetup(dom(), 7);
    expect(seatsOf(g)).toEqual(["P1", "P2", "P3", "P4"]);
    expect(g.domination).toBeTruthy();
    // Each in the seat, and with the deck, they had.
    const cards = (p: "P3" | "P4") => [...g.players[p].deck, ...g.players[p].hand.map((h) => h.defId)].sort();
    expect(cards("P3")).toEqual(deck(2).sort());
    expect(cards("P4")).toEqual(deck(3).sort());
  });

  it("two players on the 7x7 are still playing Domination", () => {
    const g = dealFromSetup(dom({ extra: undefined }), 7);
    expect(seatsOf(g)).toEqual(["P1", "P2"]);
    expect(g.domination).toBeTruthy();
  });

  it("four people online are all dealt back in, and the match can start", () => {
    let g = dealFromSetup(dom({ humans: ["P1", "P2", "P3", "P4"] }), 7);
    for (const p of g.humans) expect(g.players[p], p).toBeTruthy();
    for (const p of g.humans) g.players[p].mulliganDone = true;
    for (let i = 0; i < 50 && needsInput(g) === null; i++) g = advance(g);
    expect(needsInput(g)).not.toBeNull();
  });

  it("a save from before the extra seats were kept deals the seats it knows", () => {
    // net/resume.ts writes the setup down; an older one names four people and
    // two decks. Nobody may be asked to act from a seat that was not dealt.
    const g = dealFromSetup(dom({ extra: undefined, humans: ["P1", "P2", "P3", "P4"] }), 7);
    expect(g.humans).toEqual(["P1", "P2"]);
  });
});
