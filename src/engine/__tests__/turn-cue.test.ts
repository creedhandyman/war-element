// THE TURN CUE (ui/turn-cue.ts): the one line on a phone between taps that says
// whose move it is and the obvious thing to do with it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { GameState } from "..";
import { diveHint, turnCue } from "../../ui/turn-cue";
import { CARDS } from "../../data/cards";
import { prepState } from "./helpers";

const clone = (s: GameState): GameState => structuredClone(s);
const ask = (game: GameState, o: Partial<{ summonable: number; handSize: number; homeRowOpen: boolean; moving: string | null }> = {}) =>
  turnCue({ game, player: "P1", summonable: 2, handSize: 3, homeRowOpen: true, ...o });

describe("turnCue", () => {
  const mine = prepState(42, "P1");

  it("says to tap a glowing card when there is one to play", () => {
    expect(ask(mine)).toEqual({ tone: "go", text: "Your move · tap a glowing card to play it" });
  });

  it("says why nothing glows, and what is still worth doing", () => {
    expect(ask(mine, { summonable: 0 })?.text).toMatch(/Not enough Gold/);
    expect(ask(mine, { summonable: 0, handSize: 0 })?.text).toMatch(/move a card, or Pass/);
  });

  it("stays quiet when the Home row is full: the hand already says so", () => {
    expect(ask(mine, { summonable: 0, homeRowOpen: false })).toBeNull();
  });

  it("names the free first card in the campaign's opening deployment", () => {
    const g = clone(mine);
    g.opening = { P1: 1 };
    expect(ask(g)?.text).toMatch(/first is free/);
    // ...but only while a card can actually be placed.
    expect(ask(g, { summonable: 0 })?.text).not.toMatch(/first is free/);
  });

  it("after the free card, says to Pass: movement is locked until round 1", () => {
    const g = clone(mine);
    g.opening = { P1: 0, P2: 1 };
    const cue = ask(g, { summonable: 0 })?.text ?? "";
    expect(cue).toMatch(/Pass to start round 1/);
    expect(cue).not.toMatch(/move a card/);
  });

  it("names the card picked up to move, instead of the hand's advice", () => {
    expect(ask(mine, { moving: "Sakuroot" })?.text).toBe("Move Sakuroot: tap a glowing square");
    // Not on the other side's turn.
    const g = clone(mine);
    g.prep!.priority = "P2";
    expect(ask(g, { moving: "Sakuroot" })?.text).toBe("Their move…");
  });

  it("waits calmly while the other side holds priority", () => {
    const g = clone(mine);
    g.prep!.priority = "P2";
    expect(ask(g)).toEqual({ tone: "wait", text: "Their move…" });
  });

  it("is silent outside Prep and once the game is over", () => {
    const battle = clone(mine);
    battle.phase = "battle";
    expect(ask(battle)).toBeNull();
    const over = clone(mine);
    over.win = { winner: "P1", by: "elimination" };
    expect(ask(over)).toBeNull();
  });
});

describe("the DIVE hint says what the taps do", () => {
  // The board sends a dive on the FIRST tap (one pick is the cap), so a hint that
  // promised a Confirm afterwards cost players the card they were still choosing.
  const app = readFileSync(join(__dirname, "../../ui/App.tsx"), "utf8").replace(/\r\n/g, "\n");

  it("never promises a Confirm after the tap", () => {
    for (const n of [1, 2, 5]) {
      expect(diveHint(n, 1), `${n} in reach`).not.toMatch(/then\s+(press\s+)?<b>Confirm/i);
      expect(diveHint(n, 1)).toMatch(/\btap\b/);
    }
    expect(diveHint(3, 1)).toContain("at once");
    expect(diveHint(3, 2)).toContain("Costs 2 HP");
  });

  it("is the line the DIVE button shows, and a dive still takes one pick", () => {
    const act = app.slice(app.indexOf("function actPlummet()"), app.indexOf("function actTalent()"));
    expect(act.length).toBeGreaterThan(200);
    expect(act).toContain("setHint(diveHint(");
    const divers = CARDS.filter((c) => c.plummet);
    expect(divers.length).toBeGreaterThan(0);
    // More than one target on a Special would raise the cap a dive shares.
    for (const c of divers) expect(c.special, c.id).toBeUndefined();
  });
});
