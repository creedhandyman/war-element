/** WHEN MAY THE FLOW CHANGE MENU COVER THE BOARD?
 *
 *  An AQUA card opens its Flow pick in the very step that summons it, and that
 *  same step carries everything else the summon did: the hits it lands on
 *  arrival, the shoves, the freezes, a trap it set off. The menu's scrim is
 *  nearly opaque, so opening it at once hid all of it (owner, 2026-12-22: "flow
 *  change gets in the way of some actions, so you can't see what happens. It
 *  should wait for those summon actions to go off first").
 *
 *  Pure, so a test can ask it about any step. `use-flow-hold.ts` runs the
 *  clock, and also waits out the flashes and the effects layer. */
import type { CardInstance, GameState } from "../engine";

/** Nothing happened but the landing: long enough to see the card come down. */
export const LANDING_MS = 450;
/** Something else on the board changed: its number rises for ~0.8s. */
const ACTION_MS = 1000;
/** Each further hit of a volley starts its number a beat later (Token.tsx). */
const PER_HIT_MS = 130;
/** ...and never longer than this: it is a pause, not a cutscene. */
export const MAX_HOLD_MS = 2000;

/** Which prompt is up: one per summoned card, one per Downpour round. */
export function flowPromptKey(game: GameState): string | null {
  if (!game.pendingFlow || !game.cards[game.pendingFlow]) return null;
  return game.pendingFlowAll ? `all:${game.round}:${game.pendingFlow}` : game.pendingFlow;
}

const onBoard = (s: GameState) => Object.values(s.cards).filter((c) => c.pos);
const same = (a: CardInstance, b: CardInstance) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** How long the step that opened the prompt needs to be seen for. */
export function flowHoldMs(before: GameState, after: GameState): number {
  const own = after.pendingFlowAll ? null : after.pendingFlow;
  const now = onBoard(after).filter((c) => c.instanceId !== own);
  let acted = before.traps.length > after.traps.length
    // Someone left the board: killed, or taken back to hand.
    || onBoard(before).some((c) => !after.cards[c.instanceId]?.pos);
  let hits = 1;
  for (const c of now) {
    const was = before.cards[c.instanceId];
    if (was && same(was, c)) continue;
    acted = true;
    if (c.fxDmgSeq !== was?.fxDmgSeq) hits = Math.max(hits, c.fxDmgHits?.length ?? 1);
  }
  return acted ? Math.min(MAX_HOLD_MS, ACTION_MS + PER_HIT_MS * (hits - 1)) : LANDING_MS;
}
