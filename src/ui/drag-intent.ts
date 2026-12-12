/** WHAT A DROP DOES — the rule half of dragging a board card (ui/board-drag.ts
 *  is the gesture half). Pure, so it is tested against real game states.
 *
 *  Prep: a drop on a square your card can move to is that MOVE. Battle: a drop
 *  of the acting card on one of its basic-attack targets is a basic attack
 *  with every hit on that target. That is what the engine does with a single
 *  pick (`performBattleAction`), the same as tapping one target and then
 *  Fire. Anything else is refused with the reason a tap would give.
 */
import type { GameState, Intent, PlayerId, Pos } from "../engine";
import { canMove, cardAt, validTargets } from "../engine";
import { allyShieldTargets } from "../engine/rules";

export type DropResult =
  | { intent: Intent }
  | { reason: string }
  /** Let go where it started, or off the board: nothing happened. */
  | { back: true };

export function dragDropIntent(
  game: GameState,
  me: PlayerId,
  from: [number, number],
  to: [number, number] | null,
): DropResult {
  const card = cardAt(game, from[0], from[1]);
  if (!card || card.owner !== me) return { reason: "That is not your card." };
  if (!to || (to[0] === from[0] && to[1] === from[1])) return { back: true };
  const dest = { row: to[0], col: to[1] } as Pos;
  if (game.phase === "prep") {
    if (game.prep?.priority !== me) return { reason: "Not your turn." };
    const check = canMove(game, me, card.instanceId, dest);
    return check.ok
      ? { intent: { type: "MOVE", player: me, instanceId: card.instanceId, to: dest } }
      : { reason: check.reason ?? "Can't move there." };
  }
  if (game.phase === "battle" && game.battle?.awaitingInput === card.instanceId) {
    const t = cardAt(game, to[0], to[1]);
    const legal = !!t && (
      validTargets(game, card.instanceId).some((v) => v.instanceId === t.instanceId) ||
      allyShieldTargets(game, card.instanceId).some((a) => a.instanceId === t.instanceId));
    return legal
      ? { intent: { type: "BATTLE_ACTION", player: me, action: "basic", targetIds: [t!.instanceId] } }
      : { reason: "Not a legal target — glowing cards only." };
  }
  return { reason: "That card can't act right now." };
}
