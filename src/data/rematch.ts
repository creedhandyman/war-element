/** WHAT A REMATCH DEALS. The App remembers how the last match was set up
 *  (`setupRef`, and `net/resume.ts` for a host whose app closed) and this deals
 *  the same match again with a new seed.
 *
 *  Kept out of App.tsx so it can be tested: the rematch used to rebuild the match
 *  from the first two decks and the board size alone, and on the 7x7 that is a
 *  different game. The third and fourth seats were dropped, Domination was never
 *  switched on, and online the people in those seats were left looking at a match
 *  they were not in. */
import { createInitialState, type GameState, type PlayerId } from "../engine";
import type { AiSkill } from "../engine/types";
import { DOMINATION_7X7, newDomination } from "./domination";

export interface MatchSetup {
  p1: string[];
  p1s?: string[];
  p2: string[];
  p2s?: string[];
  /** The third and fourth seats, Domination only. */
  extra?: { id: "P3" | "P4"; deck: string[]; spells?: string[] }[];
  board: number;
  humans: PlayerId[];
  /** The AI skill it was dealt under, so a rematch faces the same opponent. */
  skill?: AiSkill;
}

export function dealFromSetup(s: MatchSetup, seed: number): GameState {
  const extra = s.extra?.length ? s.extra : undefined;
  // Only people who are being dealt in: a setup saved before `extra` existed can
  // name four humans and two decks.
  const seated: PlayerId[] = ["P1", "P2", ...(extra ?? []).map((e) => e.id)];
  const g = createInitialState(
    seed, s.p1, s.p2, s.humans.filter((p) => seated.includes(p)), s.p1s, s.p2s, s.board,
    undefined, undefined, undefined, extra,
  );
  if (s.board === DOMINATION_7X7.boardSize) g.domination = newDomination(DOMINATION_7X7);
  return g;
}
