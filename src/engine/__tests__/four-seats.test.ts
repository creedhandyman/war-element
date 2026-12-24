// FOUR SEATS, NOT TWO AND SOME SPARES. `enemyOf` answers "who is my opponent"
// for a duel only: it says P1 for everybody but P1. Every effect that asked it
// in a four-player match landed on one seat, or on the wrong one. Each case here
// is written for a caster in seat 1 AND a later seat, because the two went wrong
// differently: seat 1 reached only seat 2, and seats 2-4 reached only seat 1.

import { describe, expect, it } from "vitest";
import { DOMINATION_7X7, newDomination } from "../../data/domination";
import { advance, applyIntent, createInitialState, plannedAction } from "../index";
import { opponentsOf, type GameState, type PlayerId } from "../types";
import { atCleanup, place, statusOf } from "./helpers";

const SEATS: PlayerId[] = ["P1", "P2", "P3", "P4"];
const DECK = ["leaf_oak", "leaf_python", "leaf_birch", "leaf_stickers", "leaf_nettle", "leaf_weeds",
  "leaf_sticks", "leaf_cactus", "leaf_leaf", "leaf_stickviper", "leaf_hunter", "leaf_walking_tree"];

function table(seed = 7, decks: string[][] = [DECK, DECK, DECK, DECK]): GameState {
  const s = createInitialState(seed, decks[0], decks[1], [...SEATS], [], [], DOMINATION_7X7.boardSize,
    undefined, undefined, undefined, [{ id: "P3", deck: decks[2] }, { id: "P4", deck: decks[3] }]);
  s.domination = newDomination(DOMINATION_7X7);
  return s;
}
const armSpell = (s: GameState, defId: string, magic: number, p: PlayerId) => {
  s.players[p].spellbook = [{ defId, used: false }];
  s.players[p].magicPool = magic;
};
/** Prep, `priority` to move, one sturdy body per seat on its own corner. */
function prep(priority: PlayerId): GameState {
  const s = table();
  for (const p of SEATS) s.players[p].mulliganDone = true;
  s.round = 5; s.phase = "prep";
  s.prep = { priority, consecutivePasses: 0, movedThisTurn: false };
  place(s, "bore_crock", "P1", 6, 0); place(s, "bore_crock", "P2", 0, 0);
  place(s, "bore_crock", "P3", 0, 6); place(s, "bore_crock", "P4", 6, 6);
  return s;
}
const bodyOf = (s: GameState, p: PlayerId) => Object.values(s.cards).find((c) => c.owner === p && c.pos)!;

describe("the speed queue's tag", () => {
  it("says YOU for a second human's manual card, and AUTO for the AI's", () => {
    const s = prep("P1");
    place(s, "bore_crock", "P1", 0, 1);
    s.phase = "battle";
    const p2 = bodyOf(s, "P2");
    p2.autoMode = "manual";
    expect(plannedAction(s, p2.instanceId)).toBe("YOU");
    s.humans = ["P1"];
    expect(plannedAction(s, p2.instanceId)).toBe("AUTO");
  });
});

describe("a four-seat deal", () => {
  it("shuffles every deck, not the first two", () => {
    // Seats 3 and 4 drew the top of the list as written, the same hand and the
    // same draws in the same order, every match.
    for (const seat of SEATS) {
      const orders = new Set([1, 2, 3, 4, 5].map((seed) => {
        const pl = table(seed).players[seat];
        return [...pl.hand.map((h) => h.defId), ...pl.deck].join();
      }));
      expect(orders.size, `${seat} over five deals`).toBeGreaterThan(1);
    }
  });

  it("lets any seat prep first", () => {
    const first = new Set(Array.from({ length: 60 }, (_, i) => table(i + 1).firstPlayer));
    expect([...first].sort()).toEqual(SEATS);
  });

  it("leaves a duel's deal exactly as it was", () => {
    const s = createInitialState(42);
    expect(s.rngState).toBe(221);
    expect(s.firstPlayer).toBe("P2");
  });
});

for (const caster of ["P1", "P2", "P4"] as PlayerId[]) {
  describe(`cast by ${caster}, against three opponents`, () => {
    const foes = opponentsOf({ seats: SEATS }, caster);

    it("Recon Ping exposes every opposing hand, and not the caster's", () => {
      const s = prep(caster);
      armSpell(s, "bolt_recon_ping", 12, caster);
      const n = applyIntent(s, { type: "CAST_SPELL", player: caster, spellId: "bolt_recon_ping" } as never);
      expect(SEATS.filter((p) => n.players[p].handRevealedUntilRound === n.round)).toEqual(foes);
    });

    it("Total Network Control locks out every opponent, and not the caster", () => {
      const s = prep(caster);
      armSpell(s, "bolt_total_network_control", 12, caster);
      const n = applyIntent(s, { type: "CAST_SPELL", player: caster, spellId: "bolt_total_network_control" } as never);
      expect(SEATS.filter((p) => (n.players[p].networkLockUntilRound ?? -1) >= n.round)).toEqual(foes);
    });

    it("Wake of the Dead raises what the caster killed, whoever owned it", () => {
      const s = prep(caster);
      for (const p of foes) { const b = bodyOf(s, p); b.curHp = 1; b.curShields = 0; }
      armSpell(s, "dusk_wake_of_the_dead", 12, caster);
      const n = applyIntent(s, { type: "CAST_SPELL", player: caster, spellId: "dusk_wake_of_the_dead" } as never);
      expect(foes.map((p) => n.stats.byPlayer[p].deaths)).toEqual([1, 1, 1]);
      const next = advance(atCleanup(n));
      expect(Object.values(next.cards).filter((c) => c.owner === caster && c.defId === "dusk_skeleton_tok")).toHaveLength(3);
    });

    it("...and nothing that somebody else killed", () => {
      const s = prep(caster);
      armSpell(s, "dusk_wake_of_the_dead", 12, caster);
      const n = applyIntent(s, { type: "CAST_SPELL", player: caster, spellId: "dusk_wake_of_the_dead" } as never);
      n.stats.byPlayer[foes[0]].kills += 1; n.stats.byPlayer[foes[1]].deaths += 1;
      const next = advance(atCleanup(n));
      expect(Object.values(next.cards).filter((c) => c.defId === "dusk_skeleton_tok")).toHaveLength(0);
    });

    it("Heatwave keeps BURN going on every opponent, and not on the caster's own", () => {
      const s = prep(caster);
      for (const p of SEATS) bodyOf(s, p).statuses = [{ kind: "BURN", duration: 2, power: 1, source: "PYRO" }];
      s.fields.push({ owner: caster, spellId: "pyro_heatwave", element: "PYRO", roundsLeft: 3, burnPersists: true });
      const n = advance(atCleanup(s));
      expect(SEATS.filter((p) => statusOf(bodyOf(n, p), "BURN")!.duration === 2)).toEqual(foes);
    });

    it("Accelerator doubles BURN on every opponent, and not on the caster's own", () => {
      const s = prep(caster);
      for (const p of SEATS) { const b = bodyOf(s, p); b.maxHp = b.curHp = 40; b.statuses = [{ kind: "BURN", duration: 2, power: 2, source: "PYRO" }]; }
      s.players[caster].burnBoostRounds = 2;
      const n = advance(atCleanup(s));
      const burned = (st: GameState) => SEATS.filter((p) => st.log.some((l) =>
        l.includes("(accelerated)") && l.includes(`(${p})`)));
      expect(burned(n)).toEqual(foes);
    });

    it("Thorn drinks from every opponent's BLEED, and not from its own side's", () => {
      const s = prep(caster);
      const thorn = Object.values(s.cards).find((c) => c.owner === caster)!;
      delete s.cards[thorn.instanceId];
      const t = place(s, "leaf_thorn", caster, 3, 1);
      t.maxHp = 60; t.curHp = 10;
      for (const p of foes) { const b = bodyOf(s, p); b.maxHp = b.curHp = 40; b.statuses = [{ kind: "BLEED", duration: 2, power: 2, source: "LEAF" }]; }
      const n = advance(atCleanup(s));
      expect(n.log.some((l) => l.includes("drains 6 HP from BLEED"))).toBe(true);
    });
  });
}
