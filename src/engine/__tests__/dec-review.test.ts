// The second look at the ten changes that went live 2026-12-20..23. Each block
// is an edge the change itself did not test: a body that cannot act, a card
// that cannot move, a friend in the target list, the board's edges, effects
// running out. The ones marked FAILED FIRST were live bugs.
import { describe, expect, it } from "vitest";
import { aiPrepIntent, chooseBattleAction } from "../ai";
import { basicAttack, effectiveBasicHits } from "../combat";
import { advance, applyIntent, distributeBasicHits } from "../phases";
import { applyOp, cloneState, stateHash } from "../replay";
import { canFireSpecial, validTargets } from "../rules";
import { boardCards, createInitialState, effectiveDmg } from "../state";
import { bestBasicTarget, planBasicAttack } from "../target-value";
import type { CardInstance, GameState, StatusKind } from "../types";
import { CORES } from "../../data/cards";
import { atCleanup, bigPrepState, place, prepState, statusOf } from "./helpers";

const status = (kind: StatusKind) => ({ status: { kind, duration: 2, power: 1, source: "LEAF" as const } });
function battle(s: GameState, ...cards: CardInstance[]): GameState {
  s.phase = "battle";
  s.prep = null;
  s.battle = { queue: cards.map((c) => c.instanceId), index: 0, awaitingInput: null };
  return s;
}
const HEALERS = ["dawn_amble", "dawn_able", "dawn_stbern", "leaf_sprinu", "dusk_soul_wisp"];

describe("targeting: a kill is only left to a teammate who can make it", () => {
  function board(over: Parameters<typeof place>[5] = {}) {
    const s = prepState();
    const grizzly = place(s, "leaf_grizzly", "P1", 2, 1);
    const crow = place(s, "dusk_crow", "P1", 2, 0, over);
    const flash = place(s, "dawn_flash", "P2", 1, 1, { curHp: 1, curShields: 0 });
    const big = place(s, "dusk_skelider", "P2", 1, 2, { curHp: 30, curShields: 0 });
    battle(s, grizzly, crow);
    return { s, grizzly, flash, big };
  }
  it("a Crow that is awake covers the kill", () => {
    const { s, grizzly, flash, big } = board();
    expect(bestBasicTarget(s, grizzly, [flash, big]).instanceId).toBe(big.instanceId);
  });
  // FAILED FIRST: the kill was left to a card whose turn was going to be skipped.
  for (const kind of ["SLEEP", "STUN"] as const)
    it(`one held by ${kind} does not`, () => {
      const { s, grizzly, flash, big } = board(status(kind));
      expect(bestBasicTarget(s, grizzly, [flash, big]).instanceId).toBe(flash.instanceId);
    });
});

describe("targeting: a healer's hurt friends are not targets to kill", () => {
  for (const id of HEALERS) {
    // FAILED FIRST, but not a live bug: a second hit was sprayed onto the hurt
    // friend as an ATTACK and could kill it. Nothing gives these five a second
    // hit today; this holds the day something does.
    it(`${id}: a second hit never lands on its own side`, () => {
      for (const hp of [1, 3, 8]) {
        const s = prepState();
        const healer = place(s, id, "P1", 2, 1, { hitsBonusRound: 1, autoMode: "basic" });
        const foe = place(s, "dusk_gool", "P2", 1, 1, { curHp: 1, curShields: 0 });
        const friend = place(s, "bore_armadillo", "P1", 3, 2, { curHp: hp, curShields: 0 });
        expect(validTargets(s, healer.instanceId).map((t) => t.instanceId))
          .toEqual(expect.arrayContaining([foe.instanceId, friend.instanceId]));
        expect(effectiveBasicHits(healer, s)).toBe(2);
        const n = advance(battle(s, healer));
        expect(n.cards[friend.instanceId]?.curHp ?? 0, `friend on ${hp} HP`).toBeGreaterThanOrEqual(hp);
      }
    });

    // FAILED FIRST: a friend on our own Home row read as an INVADER there, so
    // the AI dropped everything to mend a scratch.
    it(`${id}: the AI finishes a Skelider before it mends a scratch on the Home row`, () => {
      const s = prepState();
      const healer = place(s, id, "P1", 2, 1);
      const foe = place(s, "dusk_skelider", "P2", 1, 1, { curHp: 1, curShields: 0 });
      const friend = place(s, "bore_armadillo", "P1", 3, 2);
      friend.curHp = friend.maxHp - 1;
      s.players.P1.magicPool = 0;
      expect(chooseBattleAction(s, healer.instanceId)).toEqual({ action: "basic", targetId: foe.instanceId });
      expect(distributeBasicHits(s, healer, validTargets(s, healer.instanceId))).toEqual([foe.instanceId]);
    });
  }

  it("auto prefers a fresh Skelider to a scratch on the Home row", () => {
    const s = prepState();
    const healer = place(s, "leaf_sprinu", "P1", 2, 1);
    const foe = place(s, "dusk_skelider", "P2", 1, 1, { curShields: 0 });
    const friend = place(s, "bore_armadillo", "P1", 3, 2);
    friend.curHp = friend.maxHp - 1;
    expect(distributeBasicHits(s, healer, validTargets(s, healer.instanceId))).toEqual([foe.instanceId]);
  });

  it("with nobody to hit it still heals, once, whatever its hit count", () => {
    for (const bonus of [0, 1]) {
      const s = prepState();
      const healer = place(s, "dawn_amble", "P1", 2, 1, { hitsBonusRound: bonus });
      const friend = place(s, "dusk_skelider", "P1", 3, 2, { curHp: 5 });
      expect(chooseBattleAction(s, healer.instanceId)).toEqual({ action: "basic", targetId: friend.instanceId });
      const picks = distributeBasicHits(s, healer, validTargets(s, healer.instanceId));
      expect(picks).toEqual([friend.instanceId]);
      const heal = effectiveDmg(s, healer);
      basicAttack(s, healer.instanceId, picks);
      expect(friend.curHp).toBe(5 + heal);
    }
  });
});

describe("targeting: the same board always gives the same answer", () => {
  it("a volley plans the same after a JSON round trip, and names only targets it was given", () => {
    const s = prepState();
    const shooter = place(s, "dawn_clipsey", "P1", 2, 1);
    const foes = [[1, 0], [1, 1], [1, 2], [0, 1], [0, 2]].map(([r, c], i) =>
      place(s, "dusk_gool", "P2", r, c, { curHp: 1 + i, curShields: i % 2 }));
    const a = planBasicAttack(s, shooter, foes).hits;
    const back = cloneState(s);
    const b = planBasicAttack(back, back.cards[shooter.instanceId], foes.map((f) => back.cards[f.instanceId])).hits;
    expect(b).toEqual(a);
    expect(a).toHaveLength(effectiveBasicHits(shooter, s));
    for (const id of a) expect(foes.some((f) => f.instanceId === id)).toBe(true);
  });

  it("a whole DAWN v DUSK match replays to the same state", () => {
    const deck = (id: string) => CORES.find((c) => c.id === id)!.cards;
    const play = () => {
      let s = cloneState(createInitialState(77, deck("dawn"), deck("dusk"), []));
      for (let i = 0; i < 8000 && s.phase !== "gameover"; i++) s = applyOp(s, "advance");
      return s;
    };
    const a = play();
    expect(a.phase).toBe("gameover");
    expect(stateHash(play())).toBe(stateHash(a));
  });
});

describe("Warkiln's roll: a card that cannot move does not roll", () => {
  // FAILED FIRST: "ROOT: can't move", and it drove up the board all the same.
  for (const id of ["pyro_warkiln", "bore_rollo", "pyro_chopper", "aqua_surferdude"])
    for (const kind of ["ROOT", "FREEZE", "FRIGHTEN"] as const)
      it(`${id} held by ${kind} attacks from where it stands`, () => {
        const s = prepState();
        const roller = place(s, id, "P1", 2, 1, status(kind));
        const foe = place(s, "leaf_oak", "P2", 1, 2, { curHp: 40, maxHp: 40, curShields: 0 });
        const r = basicAttack(s, roller.instanceId, foe.instanceId);
        expect(r?.landedHits, "it still attacks").toBeGreaterThan(0);
        expect(roller.pos).toEqual({ row: 2, col: 1 });
      });
});

describe("Warkiln's roll at the edges of the board", () => {
  function roll(over: { row?: number; owner?: "P1" | "P2"; big?: boolean } = {}, setup?: (s: GameState) => void) {
    const s = over.big ? bigPrepState() : prepState();
    const owner = over.owner ?? "P1";
    const kiln = place(s, "pyro_warkiln", owner, over.row ?? 2, 1);
    const dir = owner === "P1" ? -1 : 1;
    // Struck off its column, so the slot ahead is whatever `setup` makes it.
    const foe = place(s, "leaf_oak", owner === "P1" ? "P2" : "P1", kiln.pos!.row, 2, { curHp: 40, maxHp: 40, curShields: 0 });
    setup?.(s);
    basicAttack(s, kiln.instanceId, foe.instanceId);
    return { s, kiln, foe, dir };
  }
  it("rolls DOWN the board for P2, on either size", () => {
    expect(roll({ owner: "P2", row: 1 }).kiln.pos).toEqual({ row: 2, col: 1 });
    expect(roll({ owner: "P2", row: 1, big: true }).kiln.pos).toEqual({ row: 2, col: 1 });
  });
  it("stops at the far edge", () => {
    expect(roll({ row: 0 }).kiln.pos).toEqual({ row: 0, col: 1 });
  });
  it("does not enter a captured slot", () => {
    expect(roll({ row: 1 }, (s) => { s.slots[0][1].capturedBy = "P1"; }).kiln.pos).toEqual({ row: 1, col: 1 });
  });
  it("does not run a friend over, or land on one", () => {
    const { s, kiln } = roll({}, (g) => { place(g, "dusk_gool", "P1", 1, 1); });
    expect(kiln.pos).toEqual({ row: 2, col: 1 });
    const at = boardCards(s).map((c) => `${c.pos!.row},${c.pos!.col}`);
    expect(new Set(at).size).toBe(at.length);
  });
  it("on the enemy Home row the lighter card is knocked aside, never off the board or onto another", () => {
    const { s, kiln } = roll({ row: 1 }, (g) => { place(g, "dusk_gool", "P2", 0, 1, { curHp: 5 }); });
    expect(kiln.pos).toEqual({ row: 0, col: 1 });
    const at = boardCards(s).map((c) => `${c.pos!.row},${c.pos!.col}`);
    expect(new Set(at).size).toBe(at.length);
    for (const c of boardCards(s)) expect(c.pos!.row >= 0 && c.pos!.row < 4 && c.pos!.col >= 0 && c.pos!.col < 4).toBe(true);
  });
  it("a lighter card with nowhere to go holds the slot", () => {
    const { kiln } = roll({ row: 1 }, (g) => {
      place(g, "dusk_gool", "P2", 0, 1);
      place(g, "dusk_gool", "P2", 0, 0);
      place(g, "dusk_gool", "P2", 0, 2);
      place(g, "dusk_gool", "P2", 1, 0);
    });
    expect(kiln.pos).toEqual({ row: 1, col: 1 });
  });
  it("a Warkiln its own attack killed (REFLECT) does not roll", () => {
    const s = prepState();
    const kiln = place(s, "pyro_warkiln", "P1", 2, 1, { curHp: 1, curShields: 0 });
    const foe = place(s, "leaf_oak", "P2", 2, 2, {
      curHp: 40, maxHp: 40, curShields: 0, reflectPower: 9, reflectRoundsLeft: 2,
    });
    place(s, "dusk_gool", "P1", 3, 3);
    const r = basicAttack(s, kiln.instanceId, foe.instanceId);
    expect(r?.attackerDied).toBe(true);
    expect(boardCards(s).some((c) => c.defId === "pyro_warkiln")).toBe(false);
    expect(s.cards[foe.instanceId].pos).toEqual({ row: 2, col: 2 });
  });
});

describe("RIP: the cap of 3 counts what is standing", () => {
  const husks = (g: GameState, p: "P1" | "P2" = "P1") => boardCards(g, p).filter((c) => c.defId === "dusk_zombie_husk").length;
  it("the other side's husks do not use up this side's cap", () => {
    const s = prepState();
    const rip = place(s, "dusk_rip", "P1", 3, 1);
    for (const c of [0, 1, 2]) place(s, "dusk_zombie_husk", "P2", 1, c);
    expect(canFireSpecial(s, rip.instanceId).reason).not.toBe("Horde is at full strength");
  });
  it("two RIPs on a side share one cap, from the clock and from Horde", () => {
    const s = bigPrepState();
    place(s, "dusk_rip", "P1", 4, 0);
    place(s, "dusk_rip", "P1", 4, 3);
    place(s, "dusk_gool", "P2", 0, 0);
    let n: GameState = s;
    for (let i = 0; i < 5; i++) { n = advance(atCleanup(n)); expect(husks(n)).toBeLessThanOrEqual(3); }
    expect(husks(n)).toBe(3);
  });
});

describe("Shadow Step: the edges", () => {
  function arm(s: GameState) {
    s.humans = [];
    s.players.P1.magicPool = 3;
    s.players.P1.spellbook = [{ defId: "dusk_shadow_step", used: false }] as never;
  }
  it("both halves survive the round trip a save, a replay and an online state all take", () => {
    const s = prepState();
    arm(s);
    const ally = place(s, "dusk_vamp", "P1", 3, 0);
    place(s, "bore_armadillo", "P2", 0, 3);
    const base = effectiveDmg(s, ally);
    let n = cloneState(applyIntent(s, { type: "CAST_SPELL", player: "P1", spellId: "dusk_shadow_step", targetId: ally.instanceId }));
    n = cloneState(advance(atCleanup(n)));
    expect(effectiveDmg(n, n.cards[ally.instanceId])).toBe(base + 3);
    n = advance(atCleanup(n));
    expect(effectiveDmg(n, n.cards[ally.instanceId])).toBe(base);
    expect(statusOf(n.cards[ally.instanceId], "EVASION")).toBeUndefined();
  });
  // FAILED FIRST, both: "something to hit" counted a healer's hurt friend, and
  // a sleeping card's reach.
  it("the AI keeps it when the only 'target' is a friend to heal", () => {
    const s = prepState();
    arm(s);
    place(s, "dusk_soul_wisp", "P1", 3, 0);
    place(s, "bore_armadillo", "P1", 3, 1, { curHp: 2 });
    place(s, "bore_armadillo", "P2", 0, 3);
    expect(aiPrepIntent(s, "P1")).not.toMatchObject({ type: "CAST_SPELL" });
  });
  it("the AI does not spend it on a card that is asleep", () => {
    const s = prepState();
    arm(s);
    const asleep = place(s, "dusk_violet", "P1", 2, 2, { status: { kind: "SLEEP", duration: 3, power: 0, source: "DUSK" } });
    place(s, "bore_armadillo", "P2", 1, 2);
    expect(aiPrepIntent(s, "P1")).not.toMatchObject({ type: "CAST_SPELL", targetId: asleep.instanceId });
  });
});
