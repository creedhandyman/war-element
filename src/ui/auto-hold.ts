/** AUTO, ONLINE: when a player's change may go out.
 *
 *  An auto mode lives in the shared match, so changing one online sends the whole
 *  board. The buttons work at any time, and that was the trouble: tapped while the
 *  opponent was moving, or while the host was stepping the battle, it sent the
 *  board as it was BEFORE their move. The two sides then held different matches
 *  under one clock, or the tap's older board took the move back.
 *
 *  So a tap out of turn is HELD, and goes out at the first moment nobody else can
 *  be writing: this player's own turn, or, for the host, a step only the host
 *  takes. Offline there is one writer and nothing waits. */
import { applyIntent, needsInput, type GameState, type PlayerId } from "../engine";
import type { AutoMode } from "../engine/types";

export type OnlineSeat = { role: "host" | "guest"; myId: PlayerId } | null;

export function autoAllowedNow(game: GameState, online: OnlineSeat): boolean {
  if (!online) return true;
  if (game.phase === "gameover") return false;
  const actor = needsInput(game);
  return actor === online.myId || (actor === null && online.role === "host");
}

/** Every one of `seat`'s cards on the board, set to `mode`; or only the ones
 *  `modes` names. The same object back when nothing changed. */
export function withAuto(
  game: GameState, seat: PlayerId, modes: AutoMode | Readonly<Record<string, AutoMode>>,
  apply: typeof applyIntent = applyIntent,
): GameState {
  let next = game;
  for (const c of Object.values(game.cards)) {
    const mode = typeof modes === "string" ? modes : modes[c.instanceId];
    if (!mode || c.owner !== seat || !c.pos || c.autoMode === mode) continue;
    next = apply(next, { type: "SET_AUTO", player: seat, instanceId: c.instanceId, mode });
  }
  return next;
}
