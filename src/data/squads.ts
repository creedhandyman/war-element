/** Squads — one saved lineup, used everywhere.
 *
 *  ── WHY THIS EXISTS ───────────────────────────────────────────────────────
 *  There used to be two of these. The Arena had `CustomDeck {id, name, cards,
 *  spells}` in localStorage; the campaign had `Loadout {id, name, cards, spells,
 *  element}` inside the story save. They differ by one optional tag, and they
 *  were saved by different functions, listed by different panels, and called by
 *  different names ("deck" / "team") — so one builder had to be two builders,
 *  branching on which mode it was in nearly fifty times, and a lineup built in
 *  the Arena could not be taken into the campaign at all. You built the same
 *  thing twice.
 *
 *  A squad is a squad. Where you can USE it is a question about your collection
 *  and the battlefield, not about which screen saved it — so that question is
 *  answered by `squadUsableIn`, at the point of use, instead of by keeping two
 *  libraries.
 */
import { CARD_INDEX, getDef } from "./cards";
import { isBuildable, sanitizeSpells } from "./custom-decks";
import { keepUnreadable, mayWrite, saveWasReadable } from "./save-rescue";
import { squadElements } from "./squad-check";

export interface Squad {
  id: string;
  name: string;
  cards: string[];
  /** Hand-picked spellbook. Absent = derive one from the squad's elements. */
  spells?: string[];
  /** Element this squad answers, carried over from a campaign team. Cosmetic —
   *  it sorts the campaign's quick-select, and nothing enforces it. */
  element?: string;
  /** Battlefield it was built for (4 or 5), so the builder opens at the right
   *  size and the deck code can carry it. */
  boardSize?: number;
}

const STORAGE_KEY = "we_squads_v1";

/** Same lineup by any other name: identical cards, order ignored. Used to
 *  collapse the duplicates the two-library era inevitably produced — the same
 *  deck saved once in each place. */
function sameCards(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const x = [...a].sort();
  const y = [...b].sort();
  return x.every((id, i) => id === y[i]);
}

const isSquad = (s: Squad | null | undefined): s is Squad =>
  !!s && typeof s.id === "string" && typeof s.name === "string" && Array.isArray(s.cards);

/** Drop anything the build no longer has, so a renamed or retired card cannot
 *  wedge a squad. Mirrors what loadCustomDecks always did. */
function clean(s: Squad): Squad {
  // `suit` was a squad's hero pin. Heroes are gone, so an old save's pin is
  // dropped here rather than carried forward.
  const { suit: _retired, ...rest } = s as Squad & { suit?: unknown };
  // AN EMPTY BOOK IS AN ABSENT ONE. `sanitizeSpells` turns a missing book into
  // `[]`, and the engine reads `[]` as "chose none" — so every squad saved
  // without opening the Spells panel walked into the Arena with NO spellbook,
  // five casts down on an opponent holding five, under a builder line that
  // promised the book would be "auto-filled from your deck's elements at match
  // start". The type above already says what absent means. Nothing a player
  // can do in the builder chooses an empty book on purpose.
  const spells = sanitizeSpells(s.spells, s.boardSize ?? 5);
  return {
    ...rest,
    cards: s.cards.filter((id) => CARD_INDEX[id] && isBuildable(id)),
    spells: spells.length ? spells : undefined,
  };
}

export function loadSquads(): Squad[] {
  let raw: string | null;
  try { raw = localStorage.getItem(STORAGE_KEY); } catch { return []; }
  if (!raw) { saveWasReadable("squads"); return []; }
  try {
    const parsed = JSON.parse(raw) as { squads?: Squad[] };
    if (!Array.isArray(parsed?.squads)) throw new Error("not a squad list");
    const read = parsed.squads.filter(isSquad);
    const out = read.map(clean);
    // A squad dropped here, or left with none of its cards, is gone for good at
    // the next save: every one of those writes this list back. One retired card
    // out of a squad is what `clean` is for and is not a loss.
    if (read.length < parsed.squads.length || out.some((s, i) => !s.cards.length && read[i].cards.length)) {
      keepUnreadable(raw, "squads");
    } else saveWasReadable("squads");
    return out;
  } catch {
    keepUnreadable(raw, "squads");
    return [];
  }
}

export function persistSquads(squads: Squad[]): void {
  // Unreadable squads are on disk and there was no room for a copy of them.
  if (!mayWrite("squads")) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, squads }));
  } catch {
    /* storage full or blocked — the in-memory list still works this session */
  }
}

/** Save or update. Matching by NAME is deliberate: re-tuning "Anti-PYRO" after a
 *  loss should replace it, not leave you scrolling past four of them. Pass an id
 *  to rename an existing squad instead. */
export function saveSquad(input: Omit<Squad, "id"> & { id?: string }): Squad[] {
  const list = loadSquads();
  const name = input.name.trim() || "Untitled squad";
  const existing = input.id
    ? list.find((s) => s.id === input.id)
    : list.find((s) => s.name.toLowerCase() === name.toLowerCase());
  const entry: Squad = clean({
    id: existing?.id ?? `sq_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`,
    name,
    cards: [...input.cards],
    spells: input.spells,
    element: input.element,
    boardSize: input.boardSize,
  });
  const next = existing ? list.map((s) => (s.id === entry.id ? entry : s)) : [...list, entry];
  persistSquads(next);
  return next;
}

export function deleteSquad(id: string): Squad[] {
  const next = loadSquads().filter((s) => s.id !== id);
  persistSquads(next);
  return next;
}

/** A finished draft, as much of it as a squad needs. */
export interface DraftedTeam {
  board: number;
  picks: readonly string[];
  spells?: readonly string[];
}

/** The squad a drafted team is already saved as, if it is. By its cards, so a
 *  rename or a new spellbook does not offer the same team again. */
export const savedDraft = (squads: readonly Squad[], draft: DraftedTeam): Squad | undefined =>
  squads.find((s) => sameCards(s.cards, draft.picks));

/** KEEP A DRAFTED TEAM (owner, 2026-12-24): the lineup and its book join the
 *  squad library, named after the elements it leans on.
 *
 *  THE LINEUP, NOT THE CARDS. A draft deals cards the player does not own, and
 *  saving it earns none of them: the squad is listed with what is missing and
 *  refused until those are earned or swapped, like any other (`squadUsableIn`).
 *
 *  Always a NEW squad. `saveSquad` replaces by name, which is right for a squad
 *  being re-tuned and would throw away the last Pyro + Gale draft here. */
export function saveDraft(draft: DraftedTeam): Squad[] {
  const list = loadSquads();
  if (savedDraft(list, draft)) return list;
  const base = `${squadElements(draft.picks).slice(0, 2).map((e) => e[0] + e.slice(1).toLowerCase()).join(" + ")} draft`;
  let name = base;
  for (let n = 2; squadNamed(list, name); n++) name = `${base} ${n}`;
  return saveSquad({
    name,
    cards: [...draft.picks],
    spells: draft.spells && [...draft.spells],
    // Domination plays the large board's squads, and a squad knows only 4 and 5.
    boardSize: draft.board >= 5 ? 5 : 4,
  });
}

/** Can this squad be fielded right now?
 *
 *  The question the two-library split was really encoding. A campaign fight can
 *  only use cards you have earned, and a battlefield has a size — so instead of
 *  keeping campaign squads in their own store, ask here, at the point of use.
 *
 *  `owned` absent means no collection limit (the Arena), where every card is
 *  available and only the size matters.
 */
export function squadUsableIn(
  squad: Squad,
  opts: { owned?: readonly string[]; cap?: number } = {},
): { ok: boolean; missing: string[]; reason?: string } {
  const owned = opts.owned ? new Set(opts.owned) : null;
  const missing = owned ? squad.cards.filter((id) => !owned.has(id)) : [];
  if (missing.length)
    return {
      ok: false,
      missing,
      reason: `${missing.length} card${missing.length === 1 ? "" : "s"} not in your collection`,
    };
  if (squad.cards.length === 0) return { ok: false, missing, reason: "Empty squad" };
  if (opts.cap != null && squad.cards.length > opts.cap)
    return { ok: false, missing, reason: `${squad.cards.length} cards — the cap is ${opts.cap}` };
  return { ok: true, missing };
}

/** WHY THIS SEAT CANNOT START, in the player's words — or null when it can.
 *
 *  Your side fields the cards you own (owner, 2026-10-22). Three refusals, in
 *  the order they are worth hearing: a premade is the opposition's deck and no
 *  amount of collection makes it yours; a squad holding cards you have not
 *  earned names them; an empty seat asks for a squad.
 *
 *  `exempt` is the draft and the designed encounter — a draft deals you cards
 *  you do not own, which is the whole mode, and an event brings its own deck.
 *
 *  `loaner` is a premade LENT for a casual match while the player has no legal
 *  squad of their own (owner, 2026-12-10). A brand-new save owns six cards and
 *  a squad is eighteen, so without it the Arena was shut to every new player.
 *  It lifts only the premade refusal, and the match it starts pays nothing.
 *  Pure so the gate, the picker and any future seat ask the same question. */
export function seatRefusal(opts: {
  cards: readonly string[];
  owned: readonly string[];
  /** This seat holds a premade (the AI's decks). */
  premade?: boolean;
  /** Draft / event seats are not asked. */
  exempt?: boolean;
  /** A premade lent for a casual match — see above. */
  loaner?: boolean;
  /** Names for the cards, for the sentence. Falls back to ids. */
  nameOf?: (id: string) => string;
}): string | null {
  if (opts.exempt) return null;
  if (opts.premade) return opts.loaner ? null : "That is a premade — field a squad of your own";
  if (opts.cards.length === 0) return "Pick a squad of your own to play";
  const owned = new Set(opts.owned);
  const strangers = [...new Set(opts.cards)].filter((id) => !owned.has(id));
  if (strangers.length === 0) return null;
  const name = opts.nameOf ?? ((id: string) => id);
  const shown = strangers.slice(0, 2).map(name).join(", ");
  return strangers.length === opts.cards.length
    ? "Pick a squad of your own to play"
    : `${strangers.length} card${strangers.length === 1 ? "" : "s"} in this squad ${strangers.length === 1 ? "is" : "are"} not yours — ${shown}${strangers.length > 2 ? "…" : ""}`;
}

/** IS A LOANER ON OFFER? Only in a casual fight, and only until the player has
 *  a squad of their own that is fieldable (every card owned) AND legal for the
 *  board — the moment they could earn with their own cards, the loan ends. */
export function loanerOffered(opts: {
  casual: boolean;
  squads: readonly { cards: readonly string[]; fieldable: boolean }[];
  legal: (cards: readonly string[]) => boolean;
}): boolean {
  return opts.casual && !opts.squads.some((q) => q.fieldable && q.cards.length > 0 && opts.legal(q.cards));
}

/** Squads most likely to be wanted against `element`, best first. One tagged
 *  for this element leads; everything else keeps its own order. */
export function squadsFor(squads: readonly Squad[], element?: string): Squad[] {
  if (!element) return [...squads];
  return [...squads].sort((a, b) => Number(b.element === element) - Number(a.element === element));
}

/** The squad to offer on arrival at a node, or undefined for "keep what you
 *  are holding".
 *
 *  Order: the one last saved or fought with, then the MOST RECENT squad tagged
 *  for this element. Newest-first is the whole point — squads are appended, so
 *  searching forwards returned the oldest match, and a freshly saved squad was
 *  never the one you got back. `legal` is applied to both, so one that has
 *  outgrown the node's cap is skipped rather than offered and then refused. */
export function preferredSquad(
  squads: readonly Squad[],
  element: string | undefined,
  lastId: string | undefined,
  legal: (s: Squad) => boolean,
): Squad | undefined {
  const last = squads.find((s) => s.id === lastId);
  if (last && legal(last)) return last;
  for (let i = squads.length - 1; i >= 0; i--)
    if (squads[i].element === element && legal(squads[i])) return squads[i];
  return undefined;
}

/** The squad a `saveSquad` call just wrote, out of the list it returned. That
 *  call matches by name, so this does too — a caller needs the id back to point
 *  at what it saved, and re-deriving it any other way risks naming a different
 *  squad than the one actually written. */
export function squadNamed(squads: readonly Squad[], name: string): Squad | undefined {
  const key = name.trim().toLowerCase();
  return squads.find((s) => s.name.toLowerCase() === key);
}

/** What a saved squad would actually carry into a region.
 *
 *  The campaign asks you to choose twice: once in the builder, and again at the
 *  border deciding which of those cards travel. This is the second choice
 *  answered from the first — hand it a squad and the region's packable pool and
 *  it returns exactly the cards that can go.
 *
 *  Two silent subtractions, and the caller is expected to SHOW both rather than
 *  let a squad quietly under-deliver:
 *    - the region's own element is not packable at all (local cards fight free),
 *      so a LEAF squad walking into LEAF contributes nothing to the pack and is
 *      not being ignored;
 *    - cards you do not own are not in the pool either.
 *
 *  Over the limit it keeps the DEAREST, which is the same instinct as the
 *  screen's own "Best" button — a trimmed pack should lose the filler. */
export function packFromSquad(
  squad: readonly string[],
  packable: readonly string[],
  limit: number,
): string[] {
  const can = new Set(packable);
  return [...new Set(squad.filter((id) => can.has(id)))]
    .sort((a, b) => getDef(b).cost - getDef(a).cost)
    .slice(0, Math.max(0, limit));
}

/** Readable names for the cards a squad is missing, for the greyed-out tooltip. */
export function missingNames(missing: readonly string[]): string[] {
  return missing.map((id) => (CARD_INDEX[id] ? getDef(id).name : id));
}

/** Has the one-time merge below still to happen? Asked before the old libraries
 *  are read at all: once merged they are history, and one that has gone bad
 *  since is nothing to alarm the player with. */
export function legacyPending(): boolean {
  try { return !localStorage.getItem(STORAGE_KEY); } catch { return false; }
}

/** Fold the two old libraries into this one, once.
 *
 *  Called on boot with whatever the legacy stores hold. Everything survives —
 *  losing a lineup somebody built is not an acceptable cost for tidier storage —
 *  and identical duplicates (the same deck saved once in each library, which the
 *  split made likely) collapse into one.
 *
 *  Returns null when there is nothing to do, so the caller can skip the write.
 */
export function absorbLegacy(
  legacyDecks: readonly { id: string; name: string; cards: string[]; spells?: string[] }[],
  legacyTeams: readonly { id: string; name: string; cards: string[]; spells?: string[]; element?: string }[],
): Squad[] | null {
  if (!legacyPending()) return null; // already migrated
  if (!legacyDecks.length && !legacyTeams.length) {
    persistSquads([]); // stamp it so this never runs again
    return [];
  }
  const out: Squad[] = [];
  const add = (s: Omit<Squad, "id"> & { id: string }) => {
    if (!s.cards.length) return;
    const twin = out.find((e) => e.name.toLowerCase() === s.name.toLowerCase() && sameCards(e.cards, s.cards));
    if (twin) {
      // Same lineup under the same name in both libraries. Keep the one that
      // carries more: a spellbook or an element tag is information, not noise.
      twin.spells = twin.spells?.length ? twin.spells : s.spells;
      twin.element = twin.element ?? s.element;
      return;
    }
    out.push(clean({ ...s }));
  };
  for (const d of legacyDecks) add({ ...d, id: d.id });
  for (const t of legacyTeams) add({ ...t, id: t.id });
  persistSquads(out);
  return out;
}
