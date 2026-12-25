// CASTS ONE CARD'S MOVE FOR REAL and reads the step the way the game does
// (spell-fx): the moments its signature is handed for its delivery and its
// landing. Shared by signature-draw.test.ts and anything that wants to look at
// a signature without playing up to it.
import { applyIntent } from "../phases";
import { canFireSpecial, canFireTalent, specialTargets, talentTargets } from "../rules";
import { getDef } from "../../data/cards";
import { cardAttack, cardAttackEffects, type SpellFx } from "../../ui/vfx/spell-fx";
import type { SigMoment } from "../../ui/vfx/signatures/types";
import type { CardInstance, GameState, Intent, PlayerId, StatusKind } from "../types";
import { bigPrepState, place, unmask } from "./helpers";

export type At = { row: number; col: number };
export type Sig = Extract<SpellFx, { kind: "signature" }>;
/** `crowd`: foes near and far. `kill`: a 2-HP foe in front. `open`: the way
 *  ahead is clear and the foes stand off, for a charge or a roll. */
export type Layout = "crowd" | "kill" | "open";

const FOES: Record<Layout, [number, number][]> = {
  crowd: [[2, 1], [2, 2], [2, 3], [1, 2], [0, 1], [0, 3]],
  kill: [[2, 2], [0, 0]],
  open: [[1, 1], [1, 3], [0, 2]],
};

/** The status a Special needs its targets to carry before it does anything. */
function needs(defId: string): StatusKind[] {
  const sp = getDef(defId).special ?? getDef(defId).talent;
  if (typeof sp?.params?.requireStatus === "string") return [sp.params.requireStatus as StatusKind];
  if (sp?.handler === "lacingKnots") return ["MUTED"];
  if (sp?.handler === "igniter") return ["BURN"];
  if (sp?.handler === "overload") return ["PARALYZE"];
  return sp?.params?.statusKind === "ROOT" ? [] : ["ROOT"]; // it could not be seen to root them
}

/** A 5x5 board around the caster: foes (the first three carrying a status, for
 *  the Specials that feed on one), hurt allies round it. The caster stands at
 *  the front of its side, or (`back`) one row behind it. `seat` P2 is the same
 *  board turned about. */
export function castBoard(defId: string, layout: Layout, back: boolean, seat: PlayerId = "P1") {
  const s = bigPrepState(7, seat);
  const foe: PlayerId = seat === "P1" ? "P2" : "P1", turn = (n: number) => (seat === "P1" ? n : 4 - n);
  s.players[seat].magicPool = 30;
  const def = getDef(defId);
  const at = (def.attackType === "Melee") !== back ? { row: 3, col: 2 } : { row: 4, col: 2 };
  const me = unmask(s, place(s, defId, seat, turn(at.row), at.col, { curHp: def.hp, maxHp: def.hp, dmgTakenThisRound: 6 }));
  FOES[layout].forEach(([row, col], i) => {
    const hp = layout === "kill" && row === 2 ? 2 : def.special?.params?.requireBelowHp ? 8 : 30;
    const f = place(s, "dusk_gool", foe, turn(row), col, { curHp: hp, maxHp: hp, curShields: 0 });
    if (i < 3) f.statuses = needs(defId).map((kind) => ({ kind, duration: 2, power: kind === "BURN" ? 2 : 0 } as CardInstance["statuses"][number]));
  });
  for (const [row, col] of [[3, 1], [3, 3], [4, 0], [4, 4]])
    if (row !== at.row || col !== at.col) place(s, "dusk_gool", seat, turn(row), col, { curHp: 10, maxHp: 30 });
  s.phase = "battle";
  s.prep = null;
  s.battle = { queue: [me.instanceId], index: 0, awaitingInput: me.instanceId };
  return { s, me };
}

/** Fires `defId`'s Special — or its Talent, for a card that has only that —
 *  with the first aim the engine accepts — one that reaches somebody, if any
 *  does. Returns why not, if it cannot. */
export function castMove(defId: string, layout: Layout, seat: PlayerId = "P1"): { before: GameState; after: GameState } | string {
  const def = getDef(defId), action = def.special ? "special" : "talent", move = def.special ?? def.talent;
  const why: string[] = [];
  let idle: { before: GameState; after: GameState } | null = null;
  for (const back of [false, true]) {
    const { s, me } = castBoard(defId, layout, back, seat);
    const can = action === "special" ? canFireSpecial(s, me.instanceId) : canFireTalent(s, me.instanceId);
    if (!can.ok) { why.push(can.reason ?? "cannot fire"); continue; }
    const valid = (action === "special" ? specialTargets(s, me.instanceId) : talentTargets(s, me.instanceId))
      .map((c) => c.instanceId).filter((id) => move?.handler !== "swapAlly" || id !== me.instanceId)
      .sort((a, b) => Number(a === me.instanceId) - Number(b === me.instanceId)); // a friend before itself
    const n = Math.max(1, Math.min(4, Number(move?.params?.targets ?? 1)));
    const aims: Partial<Intent & { type: "BATTLE_ACTION" }>[] = [
      ...valid.map((id) => ({ targetId: id, ...(n > 1 && valid.length > 1 ? { targetIds: valid.slice(0, n) } : {}) })),
      ...valid.map((id) => ({ targetId: id })),
      { targetId: me.instanceId },
      {},
    ];
    for (const aim of aims) {
      try {
        const after = applyIntent(structuredClone(s), {
          type: "BATTLE_ACTION", player: seat, action, ...aim, ...(defId === "bore_prism" ? { mode: "freezing" } : {}),
        } as Intent);
        if (cardAttack(s, after)?.targets.length) return { before: s, after };
        idle ??= { before: s, after };
      } catch (e) {
        why.push((e as Error).message);
      }
    }
  }
  return idle ?? [...new Set(why)].join("; ");
}

/** The board the moments are measured on: 5x5, `flip` drawn from P2's side. */
export function boardRects(size: number, gap: number, pad: number, flip = false) {
  const rect = (a: At) => {
    const row = flip ? 4 - a.row : a.row, col = flip ? 4 - a.col : a.col;
    return { x: pad + col * (size + gap), y: pad + row * (size + gap), w: size, h: size };
  };
  return { rect, board: { x: pad, y: pad, w: 5 * size + 4 * gap, h: 5 * size + 4 * gap }, size, flip };
}

/** What a step hands its signature: the delivery's moment (none when it
 *  attacks nothing), as impact-layer `attackIn` builds it, and the landing's. */
export function momentsOf(before: GameState, after: GameState, on: ReturnType<typeof boardRects>): { sig: Sig; deliver?: SigMoment; land: SigMoment } | null {
  const sig = cardAttackEffects(before, after).find((f): f is Sig => f.kind === "signature");
  if (!sig) return null;
  const { rect, board, size } = on, turn = on.flip ? -1 : 1;
  const ahead = { x: sig.dir.dc * turn, y: sig.dir.dr * turn }, from = rect(sig.actor);
  const pow = (d: number) => Math.max(0.55, Math.min(2, Math.sqrt(d / 8)));
  const atk = cardAttack(before, after);
  return {
    sig,
    ...(atk?.signature === sig.key ? { deliver: {
      from, to: rect(atk.lands ?? atk.actor), targets: atk.targets.map(rect), power: atk.damage.map(pow),
      killed: atk.targets.map(() => false), ends: atk.targets.map(rect), spawned: [], allies: [], aided: [], ahead, board, arriving: false, size,
    } } : {}),
    land: {
      from, to: rect(sig.lands), targets: sig.targets.map(rect), power: sig.damage.map(pow), killed: sig.killed, ends: sig.ends.map(rect),
      spawned: sig.spawned.map(rect), allies: sig.allies.map(rect), aided: sig.aided.map(rect), ahead, board, arriving: false, size,
    },
  };
}
