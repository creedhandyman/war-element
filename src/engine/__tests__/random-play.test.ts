// THE ENGINE, PLAYED BADLY. Every other match in this suite is played by the AI,
// which never tries a silly move, or walks one line a test wrote down. Here a
// random player holds every seat and tries whatever comes to hand: illegal
// squares, spent spells, targets that are not there. After every step the match
// must still be one that could exist, a refused move must have changed nothing,
// and there must always be a legal way to go on.
//
// Seeded, so a failure names its match. Kept to a few matches for the suite's
// sake; a sweep of 76 (75 spells cast, three board sizes, two to four seats) and
// 220 AI matches found nothing on 2026-12-23. Raise MATCHES to look again after a
// big engine change.
import { describe, expect, it } from "vitest";
import { PREMADE_DECKS } from "../../data/custom-decks";
import { DOMINATION_7X7, isImpassable, newDomination } from "../../data/domination";
import { advance, applyIntent, needsInput } from "../phases";
import { legalMoves, validTargets } from "../rules";
import { createInitialState } from "../state";
import { seatsOf, type GameState, type Intent, type PlayerId, type Pos } from "../types";

const MATCHES = 6;
const SEATS: PlayerId[] = ["P1", "P2", "P3", "P4"];

/** Everything about this state that cannot be true of a real match. */
function impossible(s: GameState): string[] {
  const out: string[] = [];
  const taken = new Map<string, string>();
  for (const c of Object.values(s.cards)) {
    if (!c.pos) continue;
    const { row, col } = c.pos;
    const square = `${row},${col}`;
    if (taken.has(square)) out.push(`${c.defId} and ${taken.get(square)} share a square`);
    taken.set(square, c.defId);
    if (row < 0 || col < 0 || row >= s.boardSize || col >= s.boardSize) out.push(`${c.defId} is off the board`);
    if (s.domination && isImpassable(DOMINATION_7X7, row, col)) out.push(`${c.defId} stands on closed ground`);
    if (!Number.isInteger(c.curHp)) out.push(`${c.defId} has ${c.curHp} HP`);
    if (c.curHp <= 0 && s.phase !== "gameover") out.push(`${c.defId} is dead and still standing`);
    if (!Number.isInteger(c.curShields) || c.curShields < 0) out.push(`${c.defId} has ${c.curShields} shields`);
    const kinds = c.statuses.map((x) => x.kind);
    if (new Set(kinds).size !== kinds.length) out.push(`${c.defId} carries one status twice`);
    if (c.statuses.some((x) => !(x.duration > 0))) out.push(`${c.defId} carries a spent status`);
  }
  for (const p of seatsOf(s)) {
    const { gold, magicPool } = s.players[p];
    if (!Number.isInteger(gold) || gold < 0) out.push(`${p} has ${gold} gold`);
    if (!Number.isInteger(magicPool) || magicPool < 0) out.push(`${p} has ${magicPool} magic`);
  }
  if (s.battle && new Set(s.battle.queue).size !== s.battle.queue.length) out.push("a card is queued twice");
  if (s.phase === "gameover" && !s.win) out.push("over, with no result");
  return out;
}

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Something to try. Often illegal, and meant to be. */
function whim(s: GameState, player: PlayerId, r: () => number): Intent {
  const one = <T,>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
  const square = (): Pos => ({ row: Math.floor(r() * s.boardSize), col: Math.floor(r() * s.boardSize) });
  const all = Object.values(s.cards).filter((c) => c.pos).map((c) => c.instanceId);
  const mine = all.filter((id) => s.cards[id].owner === player);
  const { hand, spellbook } = s.players[player];
  if (s.phase === "mulligan")
    return { type: "MULLIGAN", player, returnHandIds: hand.filter(() => r() < 0.4).map((h) => h.handId) };
  if (s.phase === "prep") {
    const x = r();
    if (x < 0.45 && hand.length)
      return { type: "SUMMON", player, handId: one(hand).handId, ...(r() < 0.3 ? square() : { col: square().col }) };
    if (x < 0.6 && mine.length) {
      const instanceId = one(mine);
      const legal = legalMoves(s, player, instanceId);
      return { type: "MOVE", player, instanceId, to: legal.length && r() < 0.9 ? one(legal) : square() };
    }
    if (x < 0.85 && spellbook.length)
      return {
        type: "CAST_SPELL", player, spellId: one(spellbook).defId, targetId: all.length ? one(all) : undefined,
        ...square(), mode: r() < 0.5 ? "attack" : "shield",
        targetIds: mine.filter(() => r() < 0.4).slice(0, 3), slots: [square(), square(), square()],
      };
    return { type: "PASS", player };
  }
  const legal = validTargets(s, s.battle!.awaitingInput!);
  const from = legal.length && r() < 0.85 ? legal.map((c) => c.instanceId) : all;
  return {
    type: "BATTLE_ACTION", player, action: one(["basic", "basic", "special", "special", "talent", "plummet", "skip"] as const),
    targetIds: Array.from({ length: 1 + Math.floor(r() * 3) }, () => one(from)),
  };
}
const giveUp = (s: GameState, player: PlayerId): Intent =>
  s.phase === "prep" ? { type: "PASS", player } : { type: "BATTLE_ACTION", player, action: "skip" };

function table(match: number): GameState {
  const size = [4, 5, 7][match % 3];
  const seats = size === 7 ? 3 + (Math.floor(match / 3) % 2) : 2;
  const shelf = PREMADE_DECKS.filter((d) => d.boardSize === (size === 4 ? 4 : 5));
  const deck = (i: number) => shelf[(match * 7 + i * 11) % shelf.length];
  const s = createInitialState(
    match * 97 + 5, deck(0).cards, deck(1).cards, SEATS.slice(0, seats), deck(0).spells, deck(1).spells, size,
    undefined, undefined, undefined,
    SEATS.slice(2, seats).map((id, i) => ({ id, deck: deck(i + 2).cards, spells: deck(i + 2).spells })),
  );
  if (size === 7) s.domination = newDomination(DOMINATION_7X7);
  return s;
}

describe("a random player in every seat", () => {
  for (let match = 0; match < MATCHES; match++)
    it(`match ${match}: stays possible, refuses cleanly, and finishes`, () => {
      const r = rng(match * 31 + 7);
      let s = table(match);
      for (let step = 0; s.phase !== "gameover"; step++) {
        expect(step, "the match never ends").toBeLessThan(8_000);
        const where = `match ${match}, round ${s.round}, ${s.phase}`;
        const who = needsInput(s);
        let next: GameState | null = null;
        if (who === null) next = advance(s);
        else {
          const before = JSON.stringify(s);
          for (let tries = 0; !next; tries++) {
            const intent = tries < 25 || s.phase === "mulligan" ? whim(s, who, r) : giveUp(s, who);
            try {
              next = applyIntent(s, intent);
            } catch (e) {
              // A refusal is a sentence for the player. Anything else is a crash.
              expect(e, `${where}: ${JSON.stringify(intent)}`).not.toBeInstanceOf(TypeError);
              expect(tries, `${where}: no legal way on`).toBeLessThan(25);
            }
          }
          expect(JSON.stringify(s) === before, `${where}: an intent changed the state it was given`).toBe(true);
        }
        expect(next, `${where}: stuck`).not.toBe(s);
        expect(impossible(next), where).toEqual([]);
        s = next;
      }
      // The match report adds up: all the damage dealt landed on somebody.
      const total = (k: "dmg" | "taken" | "kills" | "deaths") =>
        seatsOf(s).reduce((n, p) => n + s.stats.byPlayer[p][k], 0);
      expect(total("dmg")).toBe(total("taken"));
      expect(total("kills")).toBeLessThanOrEqual(total("deaths"));
    }, 30_000);

  it("the check itself sees a broken board", () => {
    let s = table(0);
    const r = rng(1);
    while (Object.values(s.cards).filter((c) => c.pos).length < 2) {
      const who = needsInput(s);
      if (who === null) { s = advance(s); continue; }
      try { s = applyIntent(s, whim(s, who, r)); } catch { /* refused */ }
    }
    expect(impossible(s)).toEqual([]);
    const breakIt = (f: (g: GameState, a: string, b: string) => void) => {
      const g = structuredClone(s);
      const [a, b] = Object.values(g.cards).filter((c) => c.pos).map((c) => c.instanceId);
      f(g, a, b);
      return impossible(g).length;
    };
    expect(breakIt((g, a, b) => { g.cards[a].pos = { ...g.cards[b].pos! }; })).toBeGreaterThan(0);
    expect(breakIt((g, a) => { g.cards[a].pos = { row: 9, col: 0 }; })).toBeGreaterThan(0);
    expect(breakIt((g, a) => { g.cards[a].curHp = 0; })).toBeGreaterThan(0);
    expect(breakIt((g, a) => { g.cards[a].curHp = 1.5; })).toBeGreaterThan(0);
    expect(breakIt((g, a) => { g.cards[a].curShields = -1; })).toBeGreaterThan(0);
    expect(breakIt((g) => { g.players.P1.gold = NaN; })).toBeGreaterThan(0);
    // ...and the 7x7's own rule: nothing stands on the closed squares.
    const closed = Array.from({ length: 49 }, (_, i) => ({ row: Math.floor(i / 7), col: i % 7 }))
      .find((at) => isImpassable(DOMINATION_7X7, at.row, at.col))!;
    expect(closed).toBeTruthy();
    expect(breakIt((g, a) => {
      g.boardSize = 7;
      g.domination = newDomination(DOMINATION_7X7);
      g.cards[a].pos = closed;
    })).toBeGreaterThan(0);
  });
});
