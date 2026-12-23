/** AN ARENA MATCH IS NOT PLAYED OUT ON A DEAD BOARD.
 *
 *  Story fights got the two opt-in stall rules in October (STORY_DEADLOCK_ROUNDS,
 *  STORY_ROUND_CAP); every Arena match still ran to MAX_ROUNDS (50). Simulated on
 *  the premade shelf, 348 AI matches over three skills (2026-12-23): 20 of 285
 *  (4x4, 5x5 and four-seat Domination) went the full 50 rounds, some of them on a
 *  board where nothing had happened for thirty.
 *
 *    - 4 unchanged rounds ends it. Ended 10 of them early and changed the winner
 *      of none.
 *    - The cap is 40, not the story's 30. Deciding at 30 gave a different winner
 *      than playing on in 8 of 51 long matches, at 35 in 6 of 38, at 40 in 2 of 29.
 *
 *  Either way it is decided on the usual ladder (Home slots captured, or Points in
 *  Domination, then cards standing, then HP). The engine ignores both in a Void
 *  Tower fight, whose clock is the boss's win condition. */
import type { GameState } from "../engine";

export const ARENA_DEADLOCK_ROUNDS = 4;
export const ARENA_ROUND_CAP = 40;

/** Stamp both on a freshly dealt Arena match, local or online. Online they travel
 *  in the state the host deals, so both sides end the match on the same round. */
export function limitStall(fresh: GameState): GameState {
  fresh.deadlockRounds = ARENA_DEADLOCK_ROUNDS;
  fresh.roundCap = ARENA_ROUND_CAP;
  return fresh;
}
