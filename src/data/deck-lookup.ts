import { PREMADE_DECKS } from "./custom-decks";

const reported = new Set<string>();

/** THE DECK IN A SEAT, for every id a PLAYER can be holding.
 *
 *  `deckById` throws on an id it does not know, because there the id came from
 *  code. A seat's id can simply be old — a squad deleted while it was seated, a
 *  premade a later build renamed — and a player must still get a match, so this
 *  hands back `fallback` and says so on the console, once per id per page (seats
 *  are resolved on every render).
 *
 *  A premade from the other battlefield's shelf is not reported: every change
 *  of board size passes through one before the seats are re-pointed. */
export function seatedDeck<T extends { id: string; name: string }>(id: string, pool: readonly T[], fallback: T): T {
  const deck = pool.find((d) => d.id === id);
  if (deck) return deck;
  if (!reported.has(id) && !PREMADE_DECKS.some((d) => d.id === id)) {
    reported.add(id);
    console.warn(`Deck "${id}" is not on this device any more; seating "${fallback.name}" instead.`);
  }
  return fallback;
}
