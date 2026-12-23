/** WHO A BASIC ATTACK HITS — one rule for the AI and for the player's auto-attack.
 *
 *  Owner, 2026-12-18: "It always attacks the lowest health card instead of
 *  taking out the highest value card … it will deal 13 damage to something that
 *  has 1 HP instead of saving that for a card that has more HP". Every picker
 *  in the game used to read one number, current HP: the AI killed the LOWEST-HP
 *  card it could finish, the auto-attack button did the same, and a multi-hit
 *  volley sent each hit to the lowest-HP body in reach. Killing a 1-HP token
 *  with a 13-DMG swing is a kill, so it always won.
 *
 *  This prices the choice instead:
 *
 *  - WORTH is what taking a card off the board is worth: the damage it deals
 *    every round it lives, plus its gold cost (which is where its Special and
 *    passives were paid for), plus a premium if it stands on our Home row
 *    about to capture.
 *  - A KILL is worth the whole card. DAMAGE THAT DOES NOT KILL is worth its
 *    share of the card's HP, at a discount (`CHIP`), because the card keeps
 *    acting and may heal. Damage past a kill is worth nothing — that is the
 *    overkill the owner saw.
 *  - A kill a TEAMMATE later in this round's queue would make anyway is worth
 *    less to this attacker (`COVERED`): its hit belongs on the body the
 *    teammate cannot finish.
 *
 *  A multi-hit volley is planned the same way: which bodies to finish, with how
 *  many hits each, and where the rest go. Hits on one card do not change
 *  another, so the plan is a small knapsack over the targets in reach.
 *
 *  Pure engine code: no React, no randomness, reads only the state. */
import { getDef } from "../data/cards";
import { effectiveBasicHits, hasEvasion } from "./combat";
import { isActionBlocked, validTargets } from "./rules";
import { effectiveDmg, effectiveMaxHp } from "./state";
import type { CardInstance, GameState } from "./types";
import { homeRow } from "./types";

/** Share of a card's worth that damage short of a kill is credited with. */
export const CHIP = 0.6;
/** Share of a kill's worth left when a later teammate would finish it anyway. */
export const COVERED = 0.4;
/** Worth per gold of a card's cost. */
export const COST_WORTH = 1.5;
/** Worth added to a card standing on our own Home row (a capture in waiting). */
export const INVADER_WORTH = 12;

/** What taking `t` off the board is worth to `attacker`'s side. */
export function targetWorth(state: GameState, attacker: CardInstance, t: CardInstance): number {
  const out = effectiveDmg(state, t) * effectiveBasicHits(t, state);
  let w = out + COST_WORTH * getDef(t.defId).cost;
  if (!state.domination && t.pos && t.pos.row === homeRow(attacker.owner, state.boardSize))
    w += INVADER_WORTH;
  return w;
}

/** What a healer's basic (`basicHealsAllies`) is worth aimed at its hurt FRIEND
 *  `t`: the HP it puts back, as a share of what the friend has left, at the same
 *  discount as damage short of a kill. Never a kill and never an invader. Priced
 *  as an enemy, a friend on our own Home row was worth +12 and "finishing" it
 *  was worth the whole card. */
function healWorth(state: GameState, attacker: CardInstance, t: CardInstance): number {
  const def = getDef(t.defId);
  const worth = effectiveDmg(state, t) * effectiveBasicHits(t, state) + COST_WORTH * def.cost;
  const healed = Math.min(effectiveDmg(state, attacker), Math.max(0, effectiveMaxHp(state, t) - t.curHp));
  return CHIP * worth * Math.min(1, healed / Math.max(1, t.curHp));
}

function isEvasive(t: CardInstance, boardSize: number): boolean {
  return hasEvasion(t, boardSize) || t.statuses.some((s) => s.kind === "EVASION");
}

/** HP that `n` hits of `dmg` take off `t` (shields and BLOCK gate each hit; no
 *  dodge, no crit). */
export function damageFromHits(dmg: number, n: number, pen: boolean, t: CardInstance): number {
  const block = Number(getDef(t.defId).keywords.BLOCK ?? 0);
  let sh = pen ? 0 : t.curShields;
  let total = 0;
  for (let i = 0; i < n; i++) {
    total += Math.max(0, Math.max(0, dmg - block) - sh);
    if (sh > 0) sh--;
  }
  return total;
}

/** Hits of `dmg` it takes to finish `t`, or null if `max` hits cannot. An
 *  evasive target needs double the HP, the same allowance `willKill` makes,
 *  since about half the swings miss. */
function hitsToKill(dmg: number, pen: boolean, t: CardInstance, max: number, boardSize: number): number | null {
  const need = t.curHp * (isEvasive(t, boardSize) ? 2 : 1);
  for (let n = 1; n <= max; n++) if (damageFromHits(dmg, n, pen, t) >= need) return n;
  return null;
}

/** Targets a teammate acting LATER this round can reach and finish with its own
 *  basic. Empty outside the battle phase. One asleep or stunned is about to be
 *  skipped, so it covers nothing. */
function coveredKills(state: GameState, attacker: CardInstance, targets: CardInstance[]): Set<string> {
  const out = new Set<string>();
  const b = state.battle;
  if (!b || targets.length < 2) return out;
  const at = b.queue.indexOf(attacker.instanceId);
  if (at < 0) return out;
  for (const id of b.queue.slice(at + 1)) {
    const ally = state.cards[id];
    if (!ally || ally.owner !== attacker.owner || ally.curHp <= 0 || !ally.pos) continue;
    if (isActionBlocked(ally)) continue;
    const reach = new Set(validTargets(state, id).map((t) => t.instanceId));
    const d = effectiveDmg(state, ally);
    const hits = effectiveBasicHits(ally, state);
    const pen = Boolean(getDef(ally.defId).keywords.PEN);
    for (const t of targets) {
      if (out.has(t.instanceId) || !reach.has(t.instanceId)) continue;
      if (hitsToKill(d, pen, t, hits, state.boardSize) !== null) out.add(t.instanceId);
    }
  }
  return out;
}

export interface BasicPlan {
  /** One target id per hit, in order. */
  hits: string[];
  /** The plan's value in worth points (for tests and tie-reading). */
  value: number;
}

/** Plan a basic attack of `hits` swings of `dmg` across `targets`.
 *
 *  `bonus(t)` adds worth on top of `targetWorth` — Domination's Point holders
 *  come in that way. Ties keep the earlier target in `targets`. ENEMIES only: a
 *  healer's hurt friends share its target list, and a volley spread onto one is
 *  an attack on it. */
export function planBasicAttack(
  state: GameState,
  attacker: CardInstance,
  targets: CardInstance[],
  opts: { dmg?: number; hits?: number; bonus?: (t: CardInstance) => number } = {},
): BasicPlan {
  const live = targets.filter((t) => t.curHp > 0 && t.owner !== attacker.owner);
  if (live.length === 0) return { hits: [], value: 0 };
  const dmg = opts.dmg ?? effectiveDmg(state, attacker);
  const hits = Math.max(1, opts.hits ?? effectiveBasicHits(attacker, state));
  const pen = Boolean(getDef(attacker.defId).keywords.PEN);
  const covered = coveredKills(state, attacker, live);

  const rows = live.map((t) => {
    const worth = targetWorth(state, attacker, t) + (opts.bonus?.(t) ?? 0);
    const evasive = isEvasive(t, state.boardSize);
    return {
      t,
      worth,
      kill: hitsToKill(dmg, pen, t, hits, state.boardSize),
      killValue: worth * (covered.has(t.instanceId) ? COVERED : 1),
      // What n hits are worth if they do not finish it.
      chip: (n: number) =>
        CHIP * worth * Math.min(1, (damageFromHits(dmg, n, pen, t) * (evasive ? 0.5 : 1)) / Math.max(1, t.curHp)),
    };
  });

  // Knapsack over the targets: finish some (each costs its `kill` hits), then
  // spend whatever is left on one more body. Order between bodies is free —
  // hits on one card never change another — so only subsets are searched.
  let best: { value: number; plan: number[][] } = { value: -1, plan: [] };
  const walk = (from: number, left: number, value: number, plan: number[][]) => {
    // Stop here: put the remaining hits on the single best other body.
    let tail = 0;
    let tailIdx = -1;
    if (left > 0) {
      const taken = new Set(plan.map((p) => p[0]));
      rows.forEach((r, i) => {
        if (taken.has(i)) return;
        const v = r.kill !== null && r.kill <= left ? r.killValue : r.chip(left);
        if (v > tail) { tail = v; tailIdx = i; }
      });
    }
    const total = value + tail;
    if (total > best.value + 1e-9) {
      const full = tailIdx >= 0 ? [...plan, [tailIdx, left]] : plan;
      best = { value: total, plan: full };
    }
    for (let i = from; i < rows.length; i++) {
      const k = rows[i].kill;
      if (k === null || k > left) continue;
      walk(i + 1, left - k, value + rows[i].killValue, [...plan, [i, k]]);
    }
  };
  walk(0, hits, 0, []);

  const out: string[] = [];
  for (const [i, n] of best.plan) for (let h = 0; h < n; h++) out.push(rows[i].t.instanceId);
  // Hits nothing can use (every body in reach already finished): leave them on
  // the last body so they stay one volley. They are lost either way —
  // resolveHit stops at the kill.
  while (out.length < hits) out.push(out.length ? out[out.length - 1] : rows[0].t.instanceId);
  return { hits: out, value: best.value };
}

/** The single best body for a one-target basic: an enemy to hit, or for a healer
 *  a hurt friend to mend (`healWorth`). */
export function bestBasicTarget(
  state: GameState,
  attacker: CardInstance,
  targets: CardInstance[],
  opts: { bonus?: (t: CardInstance) => number } = {},
): CardInstance {
  const live = targets.filter((t) => t.curHp > 0);
  if (live.length <= 1) return live[0] ?? targets[0];
  // A one-target basic lands the whole volley on one body: plan it as ONE big
  // hit of the volley's raw total, so the choice weighs kill-or-not on it.
  const pen = Boolean(getDef(attacker.defId).keywords.PEN);
  const d = effectiveDmg(state, attacker);
  const n = effectiveBasicHits(attacker, state);
  const covered = coveredKills(state, attacker, live);
  let pick = live[0];
  let pickV = -1;
  for (const t of live) {
    const worth = targetWorth(state, attacker, t) + (opts.bonus?.(t) ?? 0);
    const kill = hitsToKill(d, pen, t, n, state.boardSize) !== null;
    const v = t.owner === attacker.owner
      ? healWorth(state, attacker, t)
      : kill
      ? worth * (covered.has(t.instanceId) ? COVERED : 1)
      : CHIP * worth * Math.min(1, (damageFromHits(d, n, pen, t) * (isEvasive(t, state.boardSize) ? 0.5 : 1)) / Math.max(1, t.curHp));
    if (v > pickV + 1e-9) { pick = t; pickV = v; }
  }
  return pick;
}
