/** WHAT A PLAYER IS SHOWN, AND WHEN — the progressive unlock.
 *
 *  A new-player play-test (2026-12-10): "Too much on day one: shards, essence,
 *  events, Tower, Draft and Domination all show at once." The owner re-tested:
 *  "the daily reward, events and 5 tiles still all show up at once." So the
 *  extras wait for the player to get somewhere, at three story milestones:
 *
 *    first win  (any node, in practice L1) — the shard and essence purses, the
 *               daily reward, Achievements, the Shop's Crafter and Market.
 *    L4         (Evergreen Plains, the ladder's "Starting deck" rung) — the
 *               Gallery and Draft.
 *    a Throne   (L14, The Spirit Tree Rises) — the Void Tower, the events,
 *               Domination.
 *
 *  Streak and Gauntlet wait for something else: enough cards for a squad of
 *  your own. The Start button refuses both without one (the loaner is casual
 *  only), so the door now says so instead of the last button.
 *
 *  DERIVED, NEVER STORED — the same posture as `onboardingStep`. Everything is
 *  recomputed from the save, so there is no cursor to desync and no migration.
 *  The story milestones read `everCleared`, so a Hard run (which empties
 *  `cleared`) keeps every door its first campaign opened.
 *
 *  VETERANS SEE EVERYTHING. A save that already shows play past day one — a
 *  scored Arena win, an event or boss beaten, a draft, a streak, a gauntlet —
 *  or one that said "I've played before. Skip the tutorial." (`TUT_SKIP`)
 *  opens every door. Online play is deliberately NOT on that list: Play a
 *  friend is open from the start, so a new player can play online on day one.
 *
 *  NO POPUPS. A door that opens simply appears (or stops being dimmed).
 *
 *  Pure, so a test can hand it any save. */
import { everCleared, type StorySave } from "../data/story";
import { deckSizeFor, isBuildable } from "../data/custom-decks";
import { TUT_SKIP } from "./tutorial";
import type { HubEntryId } from "./arena-nav";

export type Feature =
  // first story win
  | "purses" | "daily" | "achievements" | "shopExtras"
  // L4
  | "gallery" | "draft"
  // a Throne
  | "tower" | "events" | "domination"
  // a squad of your own
  | "streak" | "gauntlet";

/** The node each milestone waits for, and its name for the locked line. */
export const STARTER_NODE = { id: "L4", name: "Evergreen Plains" } as const;
export const THRONE_NODE = { id: "L14", name: "The Spirit Tree Rises" } as const;
/** The fewest clears that reach THRONE_NODE (L1 L2 L3 L4 L5 L8 L11 L12 L14).
 *  A player who has cleared this many nodes anywhere is as far along as the
 *  milestone asks, whichever roads they took. */
export const THRONE_CLEARS = 9;

/** A save that already shows play past day one. See the header. */
export function veteran(save: StorySave): boolean {
  const t = save.tally ?? {};
  return (save.taught ?? []).includes(TUT_SKIP)
    || (t.arenaWins ?? 0) > 0
    || (t.domWins ?? 0) > 0
    || (t.draftBest ?? 0) > 0
    || (save.eventsDone ?? []).length > 0
    // A tamed boss: earned in the Tower, or the `tame-continental-1` gift,
    // which only saves that existed when it shipped received (a new save is
    // born with every gift id marked, so `loadStory` never applies it).
    || Object.keys(save.tamed ?? {}).length > 0
    || !!save.draft
    || (save.ladder?.best ?? 0) > 0
    || !!save.gauntlet?.run
    || (save.gauntlet?.cleared ?? []).length > 0;
}

/** Cards owned that a squad can hold — what a squad of your own is built from. */
export function ownedBuildable(save: StorySave): number {
  return new Set(save.collection.filter(isBuildable)).size;
}

const firstWin = (done: string[]) => done.length > 0;
const starter = (done: string[]) => done.includes(STARTER_NODE.id);
const throne = (done: string[]) => done.includes(THRONE_NODE.id) || done.length >= THRONE_CLEARS;

/** Is this feature shown (or, for a dimmed door, playable)? */
export function unlocked(save: StorySave, f: Feature): boolean {
  if (veteran(save)) return true;
  const done = everCleared(save);
  switch (f) {
    case "purses": case "daily": case "achievements": case "shopExtras":
      return firstWin(done);
    case "gallery": case "draft":
      return starter(done) || throne(done);
    case "tower": case "events": case "domination":
      return throne(done);
    case "streak": case "gauntlet":
      return ownedBuildable(save) >= deckSizeFor(4);
  }
}

/** The one line a DIMMED door shows: what opens it. Only the doors that stay
 *  in place while locked have one (an Arena row, the Tower tab); the rest are
 *  simply not drawn until they open. Null when the feature is open. */
export function unlockNote(save: StorySave, f: Feature): string | null {
  if (unlocked(save, f)) return null;
  switch (f) {
    case "streak": case "gauntlet": {
      const need = deckSizeFor(4);
      return `Needs a squad of your own — ${need} cards. You own ${ownedBuildable(save)}.`;
    }
    case "gallery": case "draft":
      return `Opens after ${STARTER_NODE.name}`;
    case "tower": case "events": case "domination":
      return `Opens after ${THRONE_NODE.name}`;
    default:
      return "Opens after your first story win";
  }
}

/** THE ARENA LIST'S LOCKS, as `HubStatus` carries them (arena-nav.ts). Streak,
 *  Gauntlet and Draft stay in the list, dimmed, with what opens them — each is
 *  a goal with a number on it. Domination is not drawn until it opens: a
 *  four-army free-for-all on the 7x7 is the last thing a new list needs. Quick
 *  match and Play a friend are always open. */
export function arenaLocks(save: StorySave): {
  locked: Partial<Record<HubEntryId, string>>;
  hidden: HubEntryId[];
} {
  const locked: Partial<Record<HubEntryId, string>> = {};
  for (const f of ["streak", "gauntlet", "draft"] as const) {
    const note = unlockNote(save, f);
    if (note) locked[f] = note;
  }
  return { locked, hidden: unlocked(save, "domination") ? [] : ["domination"] };
}
