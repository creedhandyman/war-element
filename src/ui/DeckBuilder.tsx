import { useEffect, useMemo, useRef, useState } from "react";
import { useBackLayer } from "./use-back-layer";
import type { CardClass, Element, Keyword } from "../engine";
import { getDef, getSpell, legalSpellIds, SPELLS, spellbookFor, spellCostCap } from "../engine";
import {
  buildableCards,
  BUILD_CEILING,
  deckLimits,
  deckSizeFor,
  premadeDecksFor,
  sizeGuide,
  sanitizeSpells,
  TIER_LABEL,
  type PremadeDeck,
} from "../data/custom-decks";
import { STANDARD_CAP, autoDeck } from "../data/story";
import {
  deleteSquad, loadSquads, saveDraft, savedDraft, saveSquad, squadNamed, squadUsableIn, type DraftedTeam, type Squad,
} from "../data/squads";
import { deckLinkFor, decodeDeck, encodeDeck } from "../data/deck-code";
import {
  CHECK_PRED, FILL_ELEMENTS_MAX, checkSquad, fillSquad, squadElements,
  type CheckId, type CheckResult, type CheckState,
} from "../data/squad-check";
import { BUILDABLE_ELEMENTS, cardThumbSrc, EL_COLOR, EL_ICON, RARITY_STYLE, spellThumbSrc } from "./shared";
import { EdgeName, EdgeRim, EdgeStats } from "./EdgeFace";
import {
  AttackRow, ClassRow, CostRow, FilterPicks, KeywordRow, RarityRow, TribeRow, cardHasTribe, tribesIn,
  cardHasKeyword, matchesCost, useFilterFold, type AttackFilter, type CostFilter, type RarityFilter, type TribeFilter,
} from "./filters";
import { CardView } from "./CardView";
import { CostCurve, DeckStats, useComposition } from "./DeckStats";

const CLASSES: CardClass[] = ["Assassin", "Warrior", "Tank", "Ranger", "Mage", "Support"];

// Card-pool sort options + rarity order (mythic first → common; unknown last).
const SORTS = [["cost", "Cost"], ["rarity", "Rarity"], ["name", "Name"]] as const;
type SortKey = (typeof SORTS)[number][0];
const RARITY_RANK: Record<string, number> = { mythic: 0, legendary: 1, epic: 2, rare: 3, common: 4 };
const rarityRank = (r?: string) => (r && r in RARITY_RANK ? RARITY_RANK[r] : 99);

/** The builder's screens. A phone shows one at a time behind tabs; a desktop
 *  keeps the squad as its rail and tabs the rest. */
type View = "cards" | "squad" | "spells" | "library" | "check";
const PHONE_QUERY = "(max-width: 720px)";

/** The check lines a "Show" button can answer by narrowing the pool. The top
 *  end is answered by taking a card OUT, and elements by choosing them in the
 *  element row, so neither has a lens. */
type FixId = "opening";
const FIXABLE: ReadonlySet<CheckId> = new Set<CheckId>(["opening"]);
/** What the lens is showing, as the strip above the grid names it. */
const FIX_LABEL: Record<FixId, string> = { opening: "1-cost cards" };

/** The squad check's words. Every claim here is one the engine or a harness
 *  backs — see squad-check.ts for where each number comes from, and for the
 *  lines that are NOT here because they measured wrong. */
const CHECK_LABEL: Record<CheckId, string> = {
  opening: "1-cost cards", topEnd: "Top end", elements: "Elements",
};
function checkWant(c: CheckResult): string {
  switch (c.id) {
    case "opening": return `${c.want}+`;
    case "topEnd": return `${c.want} or fewer at 7+`;
    case "elements": return "2+";
  }
}
const CHECK_WHY: Record<CheckId, string> = {
  opening: "Round one pays 1 Gold, which buys a 1-cost card and nothing else — and every opening hand is dealt two of them, if the squad has two.",
  topEnd: "More 7+ cards than any premade carries. They wait in hand for rounds while the other side takes squares; squads filled with the priciest cards won 3–14% of test games.",
  elements: "One element forces its weakest cards in and gives up every other element's answers. One-element squads tested weaker.",
};
/** The one-line nudge under the check bar — the first thing worth doing next. */
function checkTip(c: CheckResult, full: boolean): string {
  const n = Math.abs(c.want - c.have);
  const s = n === 1 ? "" : "s";
  switch (c.id) {
    case "opening": return `${full ? "Swap in" : "Add"} ${n} more 1-cost card${s}`;
    case "topEnd": return `Swap out ${n} card${s} costing 7+`;
    case "elements": return "Add a second element";
  }
}

/**
 * Build / edit / delete custom decks (exactly 18 on 4×4, 30 on 5×5). A sandbox for trying new
 * cards without touching the Core system. Persists to localStorage; calls
 * `onChange` so the picker can refresh its list.
 */
/** Story Mode reuses this whole screen rather than growing a second, worse deck
 *  editor beside it. What changes is only the edges: the pool is what you have
 *  actually recruited, the ceiling is the campaign's, and a save writes a named
 *  TEAM into the story save instead of a custom deck. Everything in between —
 *  filters, sorting, the cost curve, card detail — is the same tool. */
export interface StoryBuildMode {
  /** Card ids the player owns. The pool is filtered to these. */
  owned: string[];
  /** Recruited but not yet looked at — the same NEW the Collection shows. A card
   *  just pulled is exactly what you go to the builder to find, and the grid here
   *  never said which one it was. */
  unseen?: ReadonlySet<string>;
  /** The player engaged with this card (added it, or opened it): no longer NEW. */
  onSeen?: (id: string) => void;
  /** Spell ids the hero has actually UNLOCKED. The Arena offers every spell of
   *  a deck's elements; the campaign hands them out for walking a region, so
   *  offering the rest here would be showing the player a book they cannot
   *  carry. Empty = nothing unlocked yet, and the panel says so. */
  spellPool: string[];
  /** The campaign's ceiling for the fight being prepared for. */
  cap: number;
  /** Card ids held in foil. The collection grid one tap away shines these, so
   *  a copy that went plain in the builder read as a different card. */
  foils?: ReadonlySet<string>;
  /** Tag applied to a team saved from here, so prep can float it to the top. */
  element?: string;
  /** The node this build is FOR, when one is being prepped. Present only from
   *  the prep entrance, where `cap` and the board are that node's rather than
   *  the region's largest. Naming it is what keeps the shifting ceiling from
   *  reading as a bug. */
  forNode?: string;
  /** Told what was just saved, so the campaign can remember which squad it is
   *  holding. The squad is already in the shared library by then — this is a
   *  pointer, not a second write of the same data. */
  onSaved: (cards: string[], squadId?: string) => void;
  onDeleted: (id: string) => void;
}

export function DeckBuilder(props: {
  open: boolean;
  onClose: () => void;
  /** A code that arrived by shared link, to load as soon as the builder opens.
   *  Loaded, not saved — see the import handler. */
  incomingCode?: string | null;
  onIncomingConsumed?: () => void;
  onChange: (squads: Squad[]) => void;
  /** Battlefield the player is building for — decides the legal deck size,
   *  which is EXACT: 18 on the standard board, 30 on the large one. */
  boardSize?: number;
  /** Present = building a campaign team, not a custom deck. */
  story?: StoryBuildMode;
  /** THE COLLECTION. Every card the player owns — the pool, at both entrances.
   *
   *  There used to be two builders in the player's head: this one off the menu,
   *  which offered all 360 cards, and the campaign's, which offered what you
   *  had earned. Same screen, same filters, two different answers to "which
   *  cards are mine" — and a squad built in the first was unfieldable in the
   *  second without saying so. One pool now (owner, 2026-10-22), and what you
   *  build with is what you can battle with.
   *
   *  `story.owned` still wins when a campaign team is being built: away from
   *  home that pool is narrower than the collection. */
  owned?: readonly string[];
  /** Card ids the player holds in foil.
   *
   *  TOP LEVEL, not inside `story`, because a foil is a fact about the PLAYER
   *  and not about which mode the builder was opened in. It lived on
   *  `StoryBuildMode` and so reached only the campaign entrance: the squad
   *  builder off the main menu — the same tool, the same collection, the same
   *  cards — drew every one of them plain, while the story Collection one tap
   *  away shone them. `story.foils` still works and wins if both are given. */
  foils?: ReadonlySet<string>;
  /** Rerolled foil stats (data/foils.ts), so a foil's detail states the bonus
   *  this copy actually carries. */
  foilStats?: Readonly<Record<string, "dmg" | "hp" | "shield" | "sp">>;
  /** The drafted team, once its picking is done: the library offers to keep it. */
  draft?: DraftedTeam;
}) {
  const story = props.story;
  const foils = story?.foils ?? props.foils;
  // Which battlefield this deck is being built for — you can build an 18-card
  // (4×4) or a 30-card (5×5) deck regardless of the current game mode.
  // A 7x7 builds as the LARGE board. `deckLimits(7)` is `deckLimits(5)` exactly
  // — thirty cards, eight spells — and `premadeDecksFor(7)` returns the large
  // builds, so the whole game already treats 7 as "large" for deck purposes.
  // Seeding a third build size with identical rules would only create decks the
  // deck-code writer drops (it encodes 4 and 5) for no gain.
  const asBuildSize = (n: number | undefined) => (n === undefined ? 4 : n >= 5 ? 5 : 4);
  const [buildSize, setBuildSize] = useState<number>(asBuildSize(props.boardSize));
  /** FOLLOW THE PROP WHEN IT MOVES.
   *
   *  This is `useState(props.boardSize)` and nothing ever re-read it, so the
   *  board froze at whatever it was on the builder's FIRST render — and the
   *  builder is mounted for the whole session with `open` toggled, so that is
   *  the first render of the app. Standing in front of a 4x4 node it still said
   *  "5×5 · 8 spells", and offered a book two spells longer than the fight can
   *  hold.
   *
   *  Only on a CHANGE, tracked in a ref: in the Arena `buildSize` is the
   *  player's own toggle and loading a deck code re-points it, and neither may
   *  be stomped on every render by a prop that has not moved. */
  const lastPropBoard = useRef(props.boardSize);
  useEffect(() => {
    if (props.boardSize == null || props.boardSize === lastPropBoard.current) return;
    lastPropBoard.current = props.boardSize;
    setBuildSize(asBuildSize(props.boardSize));
    // The smaller board holds a shorter book, so trim rather than carry an
    // illegal one across — same rule the manual toggle applies.
    setPickedSpells((cur) => sanitizeSpells(cur, props.boardSize!) ?? []);
  }, [props.boardSize]);
  /** THE SQUAD'S CEILING, and the sizes marked along the way.
   *
   *  One builder, one ruler (owner, 2026-10-22). The format no longer walls the
   *  player in at 18: a squad is built to the biggest board and the two format
   *  sizes are MARKS on the counter — because the same squad is fielded at 18
   *  on a 4x4, at 30 on a 5x5, and under a campaign node's own cap, and a tool
   *  that refuses every count but one cannot be the tool for all three.
   *
   *  `min` stays 1 at both entrances: a short squad is a legal thing to own and
   *  to save; where it may be FIELDED is the start button's question, and it
   *  answers it in a sentence rather than by hiding the save. */
  const limits = {
    ...deckLimits(buildSize),
    min: 1,
    max: story ? story.cap : BUILD_CEILING,
    target: story ? story.cap : deckSizeFor(buildSize),
  };
  // ONE library, whichever screen opened the builder. What changes between the
  // Arena and the campaign is which squads you can FIELD, not which you can see —
  // that is `squadUsableIn`, applied per row below.
  const [squads, setSquads] = useState<Squad[]>(() => loadSquads());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  /** The squad just written, as a name plus a signature of what was in it.
   *
   *  DERIVED, not timed. The note has to disappear when it stops being true —
   *  the moment the player edits the squad it describes — and a timer would
   *  either outlive that or expire while they are still reading. Comparing the
   *  signature answers the real question ("is what is on screen still what was
   *  saved?") and needs no effect, so it also cannot fight the very save that
   *  set it. */
  const [justSaved, setJustSaved] = useState<{ name: string; sig: string } | null>(null);
  /** What the last fill, premade or code load did, held the same way as
   *  `justSaved`: shown while the squad is still exactly what it left, gone at
   *  the first edit. A fill that CHOSE the elements has to say which, or an
   *  empty-squad press reads as a random pile. */
  const [note, setNote] = useState<{ text: string; sig: string } | null>(null);
  /** The card most recently added. The list is in cost order now, so a new card
   *  lands mid-list rather than at the bottom where you last looked; its row
   *  flashes once so it can still be found. */
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  const [pickedSpells, setPickedSpells] = useState<string[]>([]);
  /** ELEMENTS, PLURAL, and always on screen. The element row was a single pick
   *  folded away behind the Filters button with five other rows, so the one
   *  question a squad is built around — which elements — was two taps deep and
   *  could only be asked one element at a time. Empty = every element. */
  const [els, setEls] = useState<Element[]>([]);
  const [classFilter, setClassFilter] = useState<CardClass | "ALL">("ALL");
  /** Keyword filter. The one axis the builder could not search on: "show me the
   *  FLYING cards" was a question you had to answer by reading every card. */
  const [kw, setKw] = useState<Keyword | "ALL">("ALL");
  /** Tribe. Free-text on the card and often plural — Klipso is a Dragon AND
   *  a Star — so `cardHasTribe` does the list handling for every grid. */
  const [tribe, setTribe] = useState<TribeFilter>("ALL");
  /** Show only the cards held in foil. A boolean rather than another pill row:
   *  there is nothing to choose between, only whether to narrow to them. */
  const [foilOnly, setFoilOnly] = useState(false);
  const isFoil = (id: string) => !!foils?.has(id);
  const [rar, setRar] = useState<RarityFilter>("ALL");
  const [cost, setCost] = useState<CostFilter>("ALL");
  const [atk, setAtk] = useState<AttackFilter>("ALL");
  /** The squad check's lens: "Show" on a check line narrows the grid to the
   *  cards that line wants. Separate from the pill rows because it is a
   *  question asked FROM the squad, and it is named in its own strip above the
   *  grid so it is never mistaken for a filter somebody forgot to clear. */
  const [focus, setFocus] = useState<FixId | null>(null);
  const [filtersOpen, toggleFilters] = useFilterFold();
  const [sortBy, setSortBy] = useState<SortKey>("cost");
  const [query, setQuery] = useState("");
  const [detailId, setDetailId] = useState<string | null>(null);
  /** Phone or not, kept LIVE. It decides the whole shape of the screen now —
   *  tabs on a phone, rail and pool on anything wider — so turning the phone
   *  has to re-render the builder, not wait for the next tap to notice. */
  const [phone, setPhone] = useState(
    () => typeof window !== "undefined" && (window.matchMedia?.(PHONE_QUERY).matches ?? false),
  );
  useEffect(() => {
    const mq = typeof window !== "undefined" ? window.matchMedia?.(PHONE_QUERY) : undefined;
    if (!mq) return;
    const on = () => setPhone(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  /** Which screen of the builder is up.
   *
   *  THE SQUAD IS NOT A PANEL. On a desktop it is the rail, always on screen;
   *  on a phone it is a tab of its own, because it cannot share a phone's
   *  screen with three hundred cards without one of them becoming a drawer —
   *  which is what it was, and the drawer was the crowding. The check is a
   *  step INTO the squad, reached from its bar, with a way back out. */
  const [view, setView] = useState<View>("cards");
  // A desktop has no Squad tab — the rail is the squad — so a phone left on it
  // and turned sideways lands on the cards.
  const shownView: View = !phone && view === "squad" ? "cards" : view;

  /** The cards this build may draw from: the campaign's pool when one is given
   *  (it is narrower than the collection away from home), else the collection.
   *  Absent only in a test harness — then the whole set, as before. */
  const ownedList = story?.owned ?? props.owned;
  const ownedSet = useMemo(() => new Set(ownedList ?? []), [ownedList]);
  const pool = useMemo(
    () => (ownedList ? buildableCards().filter((c) => ownedSet.has(c.id)) : buildableCards()),
    [ownedList, ownedSet],
  );
  // Only the tribes this pool can actually contain. A story save that owns nine
  // cards should not be offered 33 pills, 32 of which match nothing.
  const poolTribes = useMemo(() => tribesIn(pool), [pool]);
  // Every filter stacks — GALE + Ranger narrows to both. `lensless` is the pool
  // with every filter EXCEPT the check's lens: the fill reads that one, because
  // "show me Tanks" is a question and "build me a squad of Tanks" is not.
  const lensless = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pool.filter(
      (c) =>
        (els.length === 0 || els.includes(c.element)) &&
        (classFilter === "ALL" || c.cardClass === classFilter) &&
        (kw === "ALL" || cardHasKeyword(c, kw)) &&
        cardHasTribe(c, tribe) &&
        (rar === "ALL" || c.rarity === rar) &&
        matchesCost(c.cost, cost) &&
        (atk === "ALL" || c.attackType === atk) &&
        (!foilOnly || isFoil(c.id)) &&
        (q === "" || c.name.toLowerCase().includes(q)),
    );
  }, [pool, els, classFilter, kw, tribe, rar, cost, atk, query, foilOnly, foils]);
  // Then sort. Default "cost" reads the Gold curve low→high, breaking ties by
  // rarity (mythic first) then name.
  const shown = useMemo(() => {
    const base = focus ? lensless.filter(CHECK_PRED[focus]) : lensless;
    return [...base].sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "rarity")
        return rarityRank(a.rarity) - rarityRank(b.rarity) || a.cost - b.cost || a.name.localeCompare(b.name);
      return a.cost - b.cost || rarityRank(a.rarity) - rarityRank(b.rarity) || a.name.localeCompare(b.name);
    });
  }, [lensless, focus, sortBy]);

  /** What is narrowing the grid right now, behind the Filters button. Sort is
   *  NOT a filter and is left out on purpose: it changes the order, never the
   *  contents, so listing it would make a collapsed row claim to be hiding cards
   *  it is not. The elements are left out too — their row is always on screen,
   *  so repeating them here would be the one summary chip that hides nothing. */
  const filterSummary = [
    classFilter !== "ALL" ? classFilter : null,
    kw !== "ALL" ? kw : null,
    tribe !== "ALL" ? tribe : null,
    rar !== "ALL" ? rar.toUpperCase() : null,
    cost !== "ALL" ? `${cost}◆` : null,
    atk !== "ALL" ? atk : null,
    foilOnly ? "Foil" : null,
    query.trim() ? `"${query.trim()}"` : null,
  ].filter(Boolean) as string[];
  const anyFilter = filterSummary.length > 0 || els.length > 0 || focus !== null;
  const clearFilters = () => {
    setEls([]); setClassFilter("ALL"); setKw("ALL"); setTribe("ALL");
    setRar("ALL"); setCost("ALL"); setAtk("ALL"); setQuery(""); setFoilOnly(false); setFocus(null);
  };
  /** How many cards a candidate value would leave, given the OTHER filters.
   *  Shared by every row so a dimmed pill means the same thing everywhere. */
  const countIf = (
    pred: (c: (typeof pool)[number]) => boolean,
    skip: "el" | "cls" | "kw" | "tribe" | "rar" | "cost" | "foil" | "atk",
  ) =>
    pool.filter((c) =>
      pred(c)
      && (skip === "el" || els.length === 0 || els.includes(c.element))
      && (skip === "cls" || classFilter === "ALL" || c.cardClass === classFilter)
      && (skip === "kw" || kw === "ALL" || cardHasKeyword(c, kw))
      && (skip === "tribe" || cardHasTribe(c, tribe))
      && (skip === "rar" || rar === "ALL" || c.rarity === rar)
      && (skip === "cost" || matchesCost(c.cost, cost))
      && (skip === "atk" || atk === "ALL" || c.attackType === atk)
      && (!focus || CHECK_PRED[focus](c))
      // The foil toggle narrows the counts on every OTHER row too, or a pill
      // would promise cards the grid then refuses to show.
      && (skip === "foil" || !foilOnly || isFoil(c.id))).length;
  const pickedSet = new Set(picked);
  /** What the counter says: the count, the sizes that mean something, and the
   *  one line about what this squad is ready for. Pure (`sizeGuide`), so the
   *  ruler, the save gate and the start button cannot disagree about it. */
  const guide = sizeGuide(picked.length, story ? { nodeCap: story.cap, node: story.forNode } : {});
  /** ONE rule for saving, at both entrances: something, and not more than the
   *  ceiling. It used to be `validateDeck` out here — exactly 18 or exactly 30
   *  — so the menu builder refused to SAVE the 24-card squad it had just let
   *  you build. Where a squad is legal to FIELD is a different question, asked
   *  at the start button and answered by `guide.note` on the counter. */
  const check = picked.length === 0
    ? { ok: false as const, reason: "Empty squad" }
    : guide.over > 0
      ? { ok: false as const, reason: guide.note }
      : { ok: true as const, reason: undefined };

  // Live composition of the deck being built — shared with the campaign
  // collection, which shows the same readout in its deck rail.
  const stats = useComposition(picked);
  /** The squad check, against the size this squad is being built TO — the
   *  campaign's cap in Story, so a twelve-card team gets twelve-card advice. */
  const checks = useMemo(() => checkSquad(picked, limits.target), [picked, limits.target]);

  // Keep the spellbook tied to the deck's elements: drop any picked spell whose
  // element the deck no longer plays (e.g. after pulling the last card of that
  // element) — plus any stale/unknown id. Runs on deck edits + on load.
  useEffect(() => {
    const deckEls = new Set(picked.map((id) => getDef(id).element));
    setPickedSpells((cur) => {
      const next = cur.filter((id) => {
        const el = SPELLS.find((s) => s.id === id)?.element;
        return el != null && deckEls.has(el);
      });
      return next.length === cur.length ? cur : next;
    });
  }, [picked]);

  /** The spells a squad of `cards` may carry: its own elements', and in the
   *  campaign only the ones the hero has unlocked. Cheapest first — see
   *  `topUpSpells` for why cheap is the right shelf to fill from. */
  const spellOffer = (cards: readonly string[]) => {
    const deckEls = new Set(cards.map((id) => getDef(id).element));
    return SPELLS
      .filter((s) => deckEls.has(s.element) && (!story || story.spellPool.includes(s.id)))
      .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name))
      .map((s) => s.id);
  };
  /** Fill the book's empty slots, keeping every spell already chosen.
   *
   *  CHEAPEST FIRST, and not through `autoDeck` — that reads `getDef`, which
   *  knows cards and throws on a spell id. Two `string[]`s that the type
   *  system cannot tell apart; it threw on the first press and the deck
   *  still filled, so the only symptom was a book that stayed empty.
   *  Cheap is also the right shelf: an eight-Magic spell in a five-slot book
   *  is a slot you cannot cast until the match is nearly over. Through the
   *  shared law, so the cost-tier caps hold however full the book already is. */
  function topUpSpells(cards: readonly string[], cur: readonly string[]): string[] {
    const fresh = spellOffer(cards).filter((id) => !cur.includes(id));
    return legalSpellIds([...cur, ...fresh], limits.spells);
  }

  /** ONE TAP TO A LEGAL SQUAD.
   *
   *  This builder was the only editor in the game that could ADD a card, and
   *  the only one with no fill — so an arena deck cost eighteen deliberate taps
   *  through a three-hundred-card grid, while the prep screen next door built
   *  one in a single press. That asymmetry is most of what "hard to make decks"
   *  meant.
   *
   *  It TOPS UP rather than replaces: what you have already chosen is a
   *  decision, and a fill button that throws it away is a fill button nobody
   *  presses twice. It also fills from what is ON SCREEN — narrow the pool to
   *  GALE Rangers and Fill gives you GALE Rangers, which turns the filter row
   *  from four ways to search into a way to say what you want built. The
   *  check's lens is the one exception: see `lensless`.
   *
   *  AND IT BUILDS A SQUAD, NOT A PILE. Pressed on the Arena's whole pool it
   *  used to stride all 360 cards, and evenly spaced cards out of eight
   *  elements came back as seven or eight of them: the same squad on every
   *  press, with a spellbook drawn from everywhere. `fillSquad` keeps to the
   *  elements you picked or the squad already has, or picks a pair and says
   *  which. That is about the squad READING as one — the element count is not
   *  what wins, see squad-check.ts for the measurement. */
  function fillToCap() {
    const room = limits.target - picked.length;
    if (room <= 0) return;
    const candidates = lensless.map((c) => c.id);
    // THE CAMPAIGN builds for the region it is standing in, the same way the
    // prep screen's Fill does (`regionFill`): its element and the heaviest
    // imports. An element picked in the row still says otherwise.
    const region = story?.element && els.length === 0 ? story.element : undefined;
    const { cards, elements } = fillSquad(picked, candidates, limits.target, { elements: els, region });
    if (!cards.length) return;
    const next = [...picked, ...cards];
    setPicked(next);
    // The fill chose the elements itself only when nothing on screen or in the
    // squad had already chosen them — and only then does it need to say so.
    const chose = els.length === 0 && squadElements(picked).length < 2 && squadElements(lensless.map((c) => c.id)).length > FILL_ELEMENTS_MAX;
    const named = elements.join(" + ");
    setNote({
      text: region
        ? `Built around ${region}, with your heaviest cards from elsewhere. Pick elements above the cards to choose your own.`
        : chose
          ? `Built around ${named}. Pick elements above the cards to choose your own.`
          : `Filled from ${named}.`,
      sig: next.join(","),
    });
    // And the SPELLBOOK, which is behind a tool pill and therefore invisible
    // unless you go looking for it. Only when it is empty: a book you chose is
    // a decision, same as the cards.
    if (pickedSpells.length === 0) setPickedSpells(topUpSpells(next, []));
  }

  // ── deck codes ────────────────────────────────────────────────────────────
  const [importing, setImporting] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [codeMsg, setCodeMsg] = useState<{ ok: boolean; text: string } | null>(null);

  /** Both share buttons run through here: the only difference is what gets put
   *  on the clipboard, and both fall back to showing the text when the clipboard
   *  is refused (it needs a secure context and can simply say no). */
  const share = async (kind: "code" | "link") => {
    try {
      const code = encodeDeck({
        name: name.trim() || "Shared deck",
        cards: picked,
        spells: pickedSpells,
        // Story teams are built to a node's cap rather than a battlefield, so
        // they carry no board size — sending one would impose a limit the
        // recipient's own campaign does not have.
        boardSize: story ? undefined : buildSize,
      });
      const text = kind === "link"
        ? deckLinkFor(code, window.location.origin + window.location.pathname)
        : code;
      // navigator.clipboard needs a secure context and can be refused outright,
      // so the code is shown either way — a player who cannot copy can still
      // select it by hand rather than being told nothing happened.
      try {
        await navigator.clipboard.writeText(text);
        setCopied(kind);
        setTimeout(() => setCopied(null), 1600);
        setCodeMsg({ ok: true, text });
      } catch {
        setCodeMsg({ ok: true, text: `Copy this: ${text}` });
      }
    } catch (e) {
      setCodeMsg({ ok: false, text: e instanceof Error ? e.message : "Could not make a code." });
    }
  };
  const shareCode = () => share("code");
  const shareLink = () => share("link");

  const importCode = () => loadCode(codeInput, "paste");

  const loadCode = (code: string, from: "paste" | "link") => {
    try {
      const deck = decodeDeck(code);
      // Cards this collection does not own are dropped rather than refused: in
      // Story you can legitimately be sent a deck holding cards you have not
      // earned, and silently loading them would let you field them.
      const allowed = ownedList ? new Set(ownedList) : null;
      const usable = allowed ? deck.cards.filter((c: string) => allowed.has(c)) : deck.cards;
      const dropped = deck.cards.length - usable.length;
      // Adopt the deck's battlefield first: the legal deck size and the spell cap
      // both hang off it, so a 5x5 deck landing in a 4x4 builder would read as
      // over-size and have its spellbook trimmed for the wrong format. Story is
      // exempt — there the node decides the board, not the deck.
      const board = !story && (deck.boardSize === 4 || deck.boardSize === 5) ? deck.boardSize : buildSize;
      if (board !== buildSize) setBuildSize(board);
      setPicked(usable);
      setPickedSpells(sanitizeSpells(deck.spells, board));
      if (deck.name) setName(deck.name);
      setEditingId(null); // an imported deck is a NEW deck, not an edit of yours
      setImporting(false);
      setCodeInput("");
      setCodeMsg(null);
      const via = from === "link" ? "Shared deck loaded" : "Loaded";
      const switched = board !== buildSize ? ` Switched to ${board}×${board}.` : "";
      // Onto the squad it loaded, with the receipt on the note line — the code
      // line is for showing codes, and the library is not where you are now.
      setNote({
        text: dropped > 0
          ? `${via}: "${deck.name || "deck"}" — ${dropped} card(s) you do not own were left out.${switched}`
          : `${via}: "${deck.name || "deck"}" — ${usable.length} cards.${switched}`,
        sig: usable.join(","),
      });
      setView(phone ? "squad" : "cards");
    } catch (e) {
      setCodeMsg({ ok: false, text: e instanceof Error ? e.message : "That code could not be read." });
    }
  };

  /** START FROM A PROVEN SQUAD.
   *
   *  Thirty-odd premades ship with the game, each tuned against a harness and
   *  carrying a line on what it is trying to do — and the builder could not
   *  open one. The only way to start from a squad that works was to copy it
   *  out of the deck picker by hand. Loaded as a NEW squad, like an imported
   *  code: the premade itself lives in code and cannot be edited, and a save
   *  must not look like it changed the shelf.
   *
   *  In the campaign it loads what you own and leaves the rest to the fill,
   *  and a list bigger than the node's cap is cut by the same cost stride the
   *  fill uses, so the cut keeps an opening and a finisher. */
  function loadTemplate(d: PremadeDeck) {
    const have = story ? d.cards.filter((c) => ownedSet.has(c)) : d.cards.slice();
    const cards = have.length > limits.max ? autoDeck(have, limits.max) : have;
    const missing = d.cards.length - have.length;
    setPicked(cards);
    setPickedSpells(sanitizeSpells((d.spells ?? []).filter((s) => !story || story.spellPool.includes(s)), buildSize));
    setName(`${d.name} (copy)`.slice(0, 28));
    setEditingId(null);
    setView(phone ? "squad" : "cards");
    setCodeMsg(null);
    // Through the fill's note rather than the code line: that one is set in
    // monospace and breaks anywhere, because its main job is showing a code.
    setNote({
      text: missing > 0
        ? `Loaded ${d.name} — ${missing} of its cards aren't in your collection yet. Fill tops it back up.`
        : `Loaded ${d.name}. Change anything, then save it as your own.`,
      sig: cards.join(","),
    });
  }

  // A link-borne deck loads itself once the builder is open. Keyed on the code
  // value rather than a mount flag, so StrictMode's double-invoke cannot consume
  // it twice and so a second link in the same session still works.
  const consumedRef = useRef<string | null>(null);
  useEffect(() => {
    const code = props.incomingCode;
    if (!props.open || !code || consumedRef.current === code) return;
    consumedRef.current = code;
    loadCode(code, "link");
    props.onIncomingConsumed?.();
  }, [props.open, props.incomingCode]);

  // Re-read the shelf on every open. This list is seeded once at mount, and the
  // builder is mounted the whole session behind an `open` flag — which was
  // harmless while the campaign kept its own separate library, and stopped being
  // harmless the moment there was ONE. Save a squad on the prep screen, open the
  // builder over the top of it, and the squad was not there. Storage is the
  // source of truth; both save paths write it, so re-reading is the whole fix.
  useEffect(() => {
    if (props.open) setSquads(loadSquads());
  }, [props.open]);

  // Back closes a card's detail before the builder under it.
  useBackLayer(props.open && detailId !== null, () => setDetailId(null));
  // THE PHONE'S BACK BUTTON walks back through the builder before it leaves
  // it: from the check to the squad, and from any other tab to the cards. A
  // desktop has no back gesture, so there only the check takes part.
  useBackLayer(props.open && phone && view !== "cards", () => setView("cards"));
  useBackLayer(props.open && view === "check", () => setView(phone ? "squad" : "cards"));

  if (!props.open) return null;

  function toggle(id: string) {
    // A tap on a full squad used to do nothing at all, which reads as a card
    // that will not go in. Say why, and where the way out is.
    if (!pickedSet.has(id) && picked.length >= limits.max) {
      setNote({
        text: `The squad is full at ${limits.max}. Take a card out first${phone ? " — the list is on the Squad tab" : ""}.`,
        sig: picked.join(","),
      });
      return;
    }
    setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= limits.max ? cur : [...cur, id]));
    if (!pickedSet.has(id)) setLastAdded(id);
  }
  // A deck's spellbook: up to limits.spells (5 standard / 8 large), each SLOT
  // castable once in a match — so two copies of a spell really are two casts.
  //
  // CYCLES rather than toggles, because a toggle cannot express a count. Tap
  // adds a copy; tapping at the ceiling clears it back to none. That keeps one
  // control per spell (the grid is already dense on a phone) and makes "how do
  // I remove this" the same gesture as "how do I add another", which is the
  // thing a +/- pair would have cost two targets to say.
  //
  // The ceiling is now the COST TIER's, not this spell's own, so it can be
  // reached by a DIFFERENT spell that costs the same — see `spellCostCap`.
  // That splits the old single branch in two: a spell already in the book still
  // clears on the next tap, but one that is NOT in the book and whose tier is
  // full has to be inert, because clearing something the player never added is
  // not a sensible answer to tapping it.
  function toggleSpell(id: string) {
    setPickedSpells((cur) => {
      const have = cur.filter((x) => x === id).length;
      const { cost } = getSpell(id);
      const atCost = cur.filter((x) => getSpell(x).cost === cost).length;
      const tierFull = atCost >= spellCostCap(cost);
      if (have > 0 && (tierFull || cur.length >= limits.spells))
        return cur.filter((x) => x !== id); // at its ceiling — next tap clears
      if (cur.length >= limits.spells) return cur; // full book, and this is a NEW spell
      if (tierFull) return cur;                   // tier spent on another spell of this cost
      return [...cur, id];
    });
  }
  function reset() {
    setEditingId(null);
    setName("");
    setPicked([]);
    setPickedSpells([]);
    // Back to the cards. You have just emptied the squad, so cards are the
    // only thing there is to do next.
    setView("cards");
  }
  /** What the squad IS, flattened. Order matters and that is fine: reordering
   *  the picks is an edit like any other. */
  const squadSig = (label: string, cards: string[], spells: string[]) =>
    `${label}|${cards.join(",")}|${spells.join(",")}`;

  function save() {
    if (!check.ok) return;
    const label = name.trim() || (story ? `${story.element ?? "New"} squad` : "Untitled squad");
    const next = saveSquad({
      id: editingId ?? undefined,
      name: label,
      cards: picked,
      spells: pickedSpells,
      // Tag it with the region it was built in, so the campaign's quick-select
      // can float the right one. Cosmetic — nothing enforces it.
      element: story?.element,
      boardSize: story ? undefined : buildSize,
    });
    setSquads(next);
    // Squad is structurally a CustomDeck, so the Arena's deck pickers keep
    // working off this without knowing anything changed.
    props.onChange(next);
    // One write, one library. The campaign is only told WHICH squad, so the
    // prep screen can come back to it — `saveSquad` matches by name, so that is
    // how the id is recovered.
    const saved = squadNamed(next, label);
    // Owned cards only: a saved draft can hold cards that were never earned, and
    // this is the deck the campaign carries.
    if (story) story.onSaved(picked.filter((id) => ownedSet.has(id)), saved?.id);
    // AND IT STAYS ON SCREEN. This used to `reset()`, which emptied the picks
    // and the name — so the reward for saving a squad was a builder reading
    // "0 cards · Nothing picked yet", which is exactly what a FAILED save would
    // look like. A player coming from the campaign had just chosen the team
    // they were about to fight with; being handed back an empty screen reads as
    // having lost it.
    //
    // Clearing is still one tap away and always was: the Clear button is right
    // there beside this one. Saving now does what saving does everywhere else —
    // it keeps the thing, and the screen switches to editing it, so the button
    // becomes "Update squad" and says what a second press would do.
    setEditingId(saved?.id ?? editingId);
    setName(label);
    setJustSaved({ name: label, sig: squadSig(label, picked, pickedSpells) });
  }
  function keepDraft() {
    if (!props.draft) return;
    const next = saveDraft(props.draft);
    setSquads(next);
    props.onChange(next);
  }
  function remove(id: string) {
    const next = deleteSquad(id);
    setSquads(next);
    props.onChange(next);
    if (story) story.onDeleted(id);
    if (editingId === id) reset();
  }
  /** Answer a check line: narrow the grid to the cards it wants, inside the
   *  squad's own elements when none are chosen — the Tanks worth showing a
   *  LEAF + AQUA squad are LEAF and AQUA Tanks. Chosen in the element row rather
   *  than applied silently, so the row says why the grid got narrower. */
  function showFix(id: FixId) {
    const mine = squadElements(picked);
    if (els.length === 0 && mine.length >= 1 && mine.length <= FILL_ELEMENTS_MAX) setEls(mine);
    setFocus(id);
    setView("cards");
  }
  const toggleEl = (el: Element) =>
    setEls((cur) => (cur.includes(el) ? cur.filter((e) => e !== el) : [...cur, el]));

  /** UNDER-BUILT, not illegal. The campaign cap is a CEILING, not a quota —
   *  story.ts says so and `loadoutLegal` enforces only the top — so a short
   *  team stays legal and saveable. But "legal" was painted green from one card
   *  upward, so a three-card team walking into a twenty-two-card fight was told
   *  it was fine. It is legal AND it is thin, and the screen owes you the
   *  second half of that.
   *
   *  Two thirds because it is a judgement, not a rule: below that the fight is
   *  bringing meaningfully more than you are. */
  const thin = !!story && check.ok && picked.length < Math.ceil(limits.max * (2 / 3));
  const countColor = !check.ok
    ? (picked.length > limits.max ? "var(--threat)" : "var(--muted)")
    : thin ? "var(--gold-lit)" : "var(--legal)";
  const detail = detailId ? getDef(detailId) : null;

  // The spellbook is restricted to the deck's own elements — only spells whose
  // element the deck actually plays are offered (others would just fizzle in
  // play). Sorted by cost then name.
  const deckEls = new Set(picked.map((id) => getDef(id).element));
  // In the campaign the offer is additionally gated on what the hero has
  // unlocked — spells are earned by walking a region, and a book you cannot
  // carry is not a choice.
  const unlocked = story ? new Set(story.spellPool) : null;
  const deckSpells = SPELLS
    .filter((s) => deckEls.has(s.element))
    .filter((s) => !unlocked || unlocked.has(s.id))
    // PICKED FIRST. A seven-element squad offers seventy spells for a book that
    // holds five, and the five you chose were scattered through the other
    // sixty-five — so removing one meant hunting for it. The book you are
    // building sits at the top of the list of things you could put in it.
    .sort((a, b) =>
      Number(pickedSpells.includes(b.id)) - Number(pickedSpells.includes(a.id))
      || a.cost - b.cost
      || a.name.localeCompare(b.name));

  /** THE BOOK A MATCH WILL ACTUALLY BRING when none is picked. An empty book
   *  used to go into the Arena as NO book (see squads.ts `clean`), under a line
   *  here promising an automatic one; it is automatic now, and the line names
   *  it. The campaign fills an empty book from the hero's shelf instead. */
  const autoBook = story ? [] : spellbookFor(picked, limits.spells).map((s) => s.defId);
  const bookSlots = limits.spells - pickedSpells.length;
  // Only a warning when the gap can actually be filled: a campaign hero with
  // two unlocked spells has a two-spell book, and nagging about slots nothing
  // can go in is noise.
  const bookState: CheckState = pickedSpells.length > 0 && bookSlots > 0
    && topUpSpells(picked, pickedSpells).length > pickedSpells.length ? "warn" : "ok";
  const full = picked.length >= limits.target;
  const warnings = picked.length ? checks.filter((c) => c.state === "warn") : [];
  const tips = warnings.length + (picked.length && bookState === "warn" ? 1 : 0);
  const firstTip = warnings.length
    ? checkTip(warnings[0], full)
    : bookState === "warn" ? `Fill ${bookSlots} empty spell slot${bookSlots === 1 ? "" : "s"}` : null;
  const okCount = checks.filter((c) => c.state === "ok").length + (bookState === "ok" ? 1 : 0);
  // The list in CURVE order, the way every squad list is read.
  const listed = [...picked].sort((a, b) =>
    getDef(a).cost - getDef(b).cost || getDef(a).name.localeCompare(getDef(b).name));
  const topHeavy = checks.find((c) => c.id === "topEnd")?.state === "warn";
  const focusCheck = focus ? checks.find((c) => c.id === focus) : undefined;

  const premades = (() => {
    const list = premadeDecksFor(buildSize).map((d) => ({
      d, owned: story ? d.cards.filter((c) => ownedSet.has(c)).length : d.cards.length,
    }));
    // TOP OF THE LADDER FIRST. The rung is how hard a list is to BEAT, and the
    // Easy rung is built weak on purpose — its own notes say so ("nothing holds
    // a square and nothing heals"). Someone looking for a squad to start from
    // wants the other end of the ladder first. The untiered originals sit
    // above Easy only: they are archetypes, measured anywhere from 27% (Radiant
    // Host) to 75% (Tempest) against the shelf, so no rung can be claimed for
    // them.
    const rank = (t?: string) => (t ? ["elite", "hard", "mid", "", "easy"].indexOf(t) : 3);
    const byRung = list.sort((a, b) => rank(a.d.tier) - rank(b.d.tier));
    // In the campaign the useful order is "how much of it you could field".
    return story ? byRung.sort((a, b) => b.owned / b.d.cards.length - a.owned / a.d.cards.length) : byRung;
  })();


  /** What is on screen is still exactly what was saved — the Save button says
   *  so ("Saved ✓") instead of a line of prose under it. */
  const savedNow = !!justSaved && justSaved.sig === squadSig(name.trim() || justSaved.name, picked, pickedSpells);
  /** The last fill, template or code load, while the squad is still exactly
   *  what it left. */
  const noteNow = note && note.sig === picked.join(",") ? note.text : null;
  const backFromCheck: View = phone ? "squad" : "cards";
  /** Filters hidden behind the Filters button — the search box is on screen,
   *  so it is not one of them. */
  const hiddenFilters = filterSummary.length - (query.trim() ? 1 : 0);

  const saveButton = (
    <button
      className={`lockin db-save${savedNow ? " saved" : ""}`}
      disabled={!check.ok || savedNow}
      onClick={save}
      title={!check.ok ? check.reason : savedNow ? "No changes since you saved" : undefined}
    >
      {savedNow ? "Saved ✓" : editingId ? (phone ? "Update" : "Update squad") : (phone ? "Save" : "Save squad")}
    </button>
  );

  /** THE CAPACITY RULER.
   *  One cell per card the deck can hold, with min, target and max marked on
   *  the track. It replaced a line of prose that was three different numbers
   *  for the same fact, and it answers the question that prose could not: not
   *  "how many do I have" but "how many more, and when does this become legal".
   *  Legality is a shape here, not a sentence you have to parse. */
  const ruler = (
    <div className="db-counter">
      <div
        className="db-ruler"
        role="img"
        aria-label={`${picked.length} cards. ${guide.marks.map((m) => `${m.label}${m.met ? ", reached" : ""}`).join(". ")}. ${guide.note}.`}
      >
        {Array.from({ length: guide.ceiling }, (_, i) => {
          const n = i + 1;
          const mark = guide.marks.find((m) => m.at === n);
          const marks = [
            n <= picked.length ? "on" : "",
            // EVERY size that means something is a tick now, not just the one
            // format the builder was toggled to: 18 and 30 are where a squad
            // becomes legal to field, and a node's cap is where this fight
            // stops. The old ruler marked min/target/max of a single format.
            mark ? (mark.cap ? "cap" : "target") : "",
            mark?.met ? "met" : "",
            n <= picked.length && guide.over > 0 ? "over" : "",
          ].filter(Boolean).join(" ");
          return <i key={n} className={`db-cell ${marks}`} title={mark?.label} />;
        })}
      </div>
      {/* THE LINE THE PLAYER READS. The ruler is the shape; this is the
          sentence — what the count is ready for, or what it still needs, and
          on a campaign node what THAT fight will take. */}
      <div className={`db-guide${guide.over > 0 ? " over" : ""}`}>
        <b>{picked.length}</b>
        {guide.marks.map((m) => (
          <span key={m.at} className={`db-mark${m.met ? " met" : ""}${m.cap ? " cap" : ""}`}>{m.label}</span>
        ))}
        <em>{guide.note}</em>
      </div>
    </div>
  );

  /** The board toggle is a FORMAT control. In the campaign the board belongs to
   *  the node you are about to fight, so there is nothing to choose — the cap
   *  is simply stated, and so is the board, because it decides both how big a
   *  team is worth building and how many spells the book holds. */
  const formatControl = story ? (
    <div className="db-storycap">
      {/* The CAP moved to the counter, where every other size the squad is
          measured against now lives — saying it twice, in two wordings, was
          how the campaign entrance came to feel like a different tool. */}
      <b>{buildSize}×{buildSize}</b> · <b>{limits.spells}</b> spells
      {story.cap > STANDARD_CAP && <span> · set-piece size</span>}
      {/* Opened from prep these are THAT NODE's numbers, not the region's
          biggest — a ceiling that changes between entrances has to say which
          fight it belongs to. */}
      {story.forNode && <span className="db-fornode">for {story.forNode}</span>}
      {thin && <span className="db-fornode">Room for {limits.max - picked.length} more.</span>}
    </div>
  ) : (
    <div className="db-size" role="group" aria-label="Battlefield">
      {/* Switching board also switches the spellbook cap (5 / 8), so trim any
          picks the smaller board can't legally hold. */}
      <button className={buildSize === 4 ? "act" : ""} onClick={() => { setBuildSize(4); setPickedSpells((cur) => cur.slice(0, deckLimits(4).spells)); }}>4×4 · {deckLimits(4).target} cards</button>
      <button className={buildSize === 5 ? "act" : ""} onClick={() => setBuildSize(5)}>5×5 · {deckLimits(5).target} cards</button>
    </div>
  );

  /** THE CHECK, SUMMARISED. A dot per line and the first thing worth doing, so
   *  the squad's shape is read without opening anything; the bar opens the
   *  whole check. Silent while the squad is still on its way — a line only
   *  goes gold once the empty slots can no longer meet it. */
  const checkBar = (
    <button
      className={`db-checkbar ${tips ? "warn" : okCount === checks.length + 1 ? "ok" : ""}`}
      onClick={() => setView("check")}
    >
      <span className="dcb-top">
        <b>Squad check</b>
        <span className="dcb-dots" aria-hidden="true">
          {checks.map((c) => <i key={c.id} className={c.state} />)}
          <i className={bookState} />
        </span>
        <span className="dcb-n">{okCount}/{checks.length + 1} ›</span>
      </span>
      {firstTip && <span className="dcb-tip">{firstTip}</span>}
    </button>
  );

  /** THE SQUAD ITSELF — the rail on a desktop, the Squad tab on a phone. The
   *  only way to remove a card used to be finding it again among three hundred
   *  in the pool and tapping it a second time, and the filters are no help when
   *  you are hunting one card you already own. Tap a row to read the card. */
  const squadPane = (
    <div className="db-side">
      {formatControl}
      {!phone && (
        <>
          <div className="db-count" style={{ color: countColor }}>
            {picked.length} / {limits.target} cards
            {!check.ok && limits.min > 1 && (
              <span className="db-hint">
                {/* The Arena formats are one number, so say the number. */}
                {limits.min === limits.max ? ` · needs exactly ${limits.max}` : ` · needs ${limits.min}–${limits.max}`}
              </span>
            )}
          </div>
          {ruler}
          <div className="db-actions">
            {/* Says how many it will add, so it is never a surprise. */}
            <button
              className="ghost db-fill"
              disabled={picked.length >= limits.target}
              title="Top the squad up from the cards on screen — pick elements or filters first to steer it"
              onClick={fillToCap}
            >
              {picked.length === 0
                ? `Auto-fill ${limits.target}`
                : picked.length >= limits.target ? "Full" : `Fill +${limits.target - picked.length}`}
            </button>
            <button className="ghost" disabled={picked.length === 0 && !name} onClick={reset}>Clear</button>
          </div>
          {noteNow && <div className="db-note" role="status">{noteNow}</div>}
        </>
      )}
      {!check.ok && picked.length > 0 && (phone || limits.min === 1) && <div className="db-warn">{check.reason}</div>}
      {picked.length > 0 && checkBar}
      {picked.length > 0 && <CostCurve stats={stats} />}
      <div className="dbl-head">
        <span>{picked.length ? `${picked.length} card${picked.length === 1 ? "" : "s"} · by cost` : "Your squad"}</span>
        {phone && picked.length > 0 && <button className="db-linkbtn" onClick={reset}>Clear squad</button>}
      </div>
      <div className="db-picked">
        {picked.length === 0 ? (
          <div className="db-spell-hint">
            Nothing picked yet. Tap cards to add them, press Auto-fill, or{" "}
            <button className="db-linkbtn" onClick={() => setView("library")}>start from a premade</button>.
          </div>
        ) : (
          // SQUARE PHOTOS, the way Story's squad reads (owner, 2026-12-16:
          // "show a square photo of each card in the deck like the story
          // mode"). Tap the photo for the card; the corner ✕ drops it.
          <div className="db-tiles">
            {listed.map((id) => {
              const d = getDef(id);
              const heavy = topHeavy && CHECK_PRED.topEnd(d);
              const unowned = !!ownedList && !ownedSet.has(id);
              return (
                <div key={id} className={`db-tile${id === lastAdded ? " fresh" : ""}${heavy ? " heavy" : ""}${unowned ? " unowned" : ""}`}>
                  <button className={`sp-tile r-${d.rarity ?? "rare"}`} onClick={() => setDetailId(id)}
                    title={`${d.name} · ${d.cardClass}${d.attackType === "Ranged" ? " 🏹" : ""} ${unowned ? " · not in your collection" : ""} — see the card`}>
                    <img src={cardThumbSrc(d)} alt="" loading="lazy" draggable={false}
                      onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
                    <span className="sp-tile-cost">{d.cost}</span>
                    <span className="sp-tile-name">{d.name}</span>
                  </button>
                  <button className="db-tile-x" title={`Remove ${d.name}`} aria-label={`Remove ${d.name}`}
                    onClick={() => toggle(id)}>✕</button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  /** The spellbook. A tab of its own: on a desktop it takes the wide column,
   *  where a row carrying an effect sentence has room for the sentence (the old
   *  224px rail gave it about eighty pixels and clamped it), and on a phone it
   *  is a whole screen instead of a panel opened under the tool row. */
  const spellPanel = (
    <div className="db-spells db-panel">
      <div className="db-spell-hint">
        {deckEls.size === 0
          ? "Add cards to your squad to unlock its element spells."
          : story && deckSpells.length === 0
          ? "No spells unlocked for these elements yet — clear nodes in their regions to earn them."
          : pickedSpells.length === 0
          ? story
            ? "None picked — your hero's unlocked spells go in automatically."
            : `None picked — the match brings these ${autoBook.length} automatically: ${autoBook.map((id) => getSpell(id).name).join(", ")}. Tap spells to choose your own.`
          : `${pickedSpells.length} of ${limits.spells} picked. One spell of each cost 6-10, two of each cost 3-5, and as many cheap ones as fit.`}
      </div>
      {deckSpells.length > 0 && (
      <div className="db-spell-grid">
        {deckSpells.map((s) => {
          const copies = pickedSpells.filter((x) => x === s.id).length;
          const on = copies > 0;
          const tierCap = spellCostCap(s.cost);
          const atCost = pickedSpells.filter((x) => getSpell(x).cost === s.cost).length;
          const capped = atCost >= tierCap;
          // Unusable when the book is full OR this cost rung is spent on
          // something else — and only while it is not already IN the book,
          // because a picked spell must stay tappable: tapping is also how you
          // take it back out.
          const bookFull = !on && (pickedSpells.length >= limits.spells || capped);
          return (
            /* WHAT IT DOES, on the tile. A spell is nothing but its sentence,
               and a hover tooltip does not exist on a touch screen. */
            <button
              key={s.id}
              className={`db-spell ${on ? "on" : ""}`}
              data-el={s.element}
              disabled={bookFull}
              title={
                bookFull
                  ? pickedSpells.length >= limits.spells
                    ? "Book is full — remove one first"
                    : `Cost ${s.cost} is full — you already have ${atCost} spell${atCost === 1 ? "" : "s"} of this cost`
                  : `${s.name} · cost ${s.cost} — ${
                      tierCap === Infinity
                        ? "as many as the book holds"
                        : `up to ${tierCap} spell${tierCap === 1 ? "" : "s"} of cost ${s.cost}`
                    }${copies ? ` · you have ${copies}${capped ? " (limit — tap to clear)" : ""}` : ""}`
              }
              onClick={() => toggleSpell(s.id)}
            >
              <span className="db-spell-art">
                <img src={spellThumbSrc(s.id)} alt="" draggable={false}
                  onError={(e) => { e.currentTarget.style.display = "none"; }} />
              </span>
              <span className="db-spell-body">
                <span className="db-spell-head">
                  <b className="db-spell-name">{s.name}</b>
                  <i className="db-spell-cost" title={`Costs ${s.cost} Magic to cast`}>
                    {s.cost}
                  </i>
                </span>
                <span className="db-spell-text">{s.text}</span>
              </span>
              {/* THE CORNER SAYS HOW MANY, not just whether — the count is what
                  tells the player the next tap adds one more or clears the lot. */}
              <span className={`db-spell-mark ${copies > 1 ? "many" : ""}`}>
                {copies > 1 ? `×${copies}` : on ? "✓" : "+"}
              </span>
            </button>
          );
        })}
      </div>
      )}
    </div>
  );

  /** THE SQUAD CHECK — see squad-check.ts. One line per thing the engine or the
   *  test games say costs a squad, each saying why and, where the pool can
   *  answer it, a Show button that narrows the grid to the cards it wants. */
  const checkPanel = (
    <div className="db-check db-panel">
      <div className="db-pane-head">
        <b>Squad check</b>
        <button className="db-pane-x" onClick={() => setView(backFromCheck)}>‹ Back</button>
      </div>
      <p className="dc-sub">
        What the engine's rules and thousands of test games say costs a squad. Tips, not rules — any legal squad saves and fights.
      </p>
      <ul className="dc-list">
        {checks.map((c) => (
          <li key={c.id} className={`dc-row ${c.state}`}>
            <i className="dc-mark" aria-hidden="true">{c.state === "ok" ? "✓" : c.state === "warn" ? "!" : "·"}</i>
            <div className="dc-body">
              <div className="dc-top">
                <b>{CHECK_LABEL[c.id]}</b>
                <span className="dc-n">
                  {c.id === "elements" ? squadElements(picked).join(" · ") || "none" : c.have}
                  <em> · want {checkWant(c)}</em>
                </span>
              </div>
              <p className="dc-why">{CHECK_WHY[c.id]}</p>
            </div>
            {FIXABLE.has(c.id) && c.state !== "ok" && (
              <button className="dc-show" onClick={() => showFix(c.id as FixId)}>Show</button>
            )}
          </li>
        ))}
        <li className={`dc-row ${bookState}`}>
          <i className="dc-mark" aria-hidden="true">{bookState === "ok" ? "✓" : "!"}</i>
          <div className="dc-body">
            <div className="dc-top">
              <b>Spellbook</b>
              <span className="dc-n">{pickedSpells.length ? `${pickedSpells.length}/${limits.spells}` : "auto"}</span>
            </div>
            <p className="dc-why">
              {pickedSpells.length === 0
                ? story
                  ? "None picked, so your hero's unlocked spells go in."
                  : `None picked, so the match brings ${autoBook.length} from your elements. Pick your own under Spells.`
                : bookSlots > 0 && bookState === "warn"
                  ? `${bookSlots} empty slot${bookSlots === 1 ? "" : "s"} — each one is a spell you won't have. A picked book is never topped up for you.`
                  : "Hand-picked."}
            </p>
          </div>
          {bookState === "warn" && (
            <button className="dc-show" onClick={() => setPickedSpells((cur) => topUpSpells(picked, cur))}>Fill</button>
          )}
        </li>
      </ul>
      <DeckStats stats={stats} />
    </div>
  );

  /** Your squads, the premades to start from, and the codes to share either.
   *  Loading anything lands you on the squad it loaded. */
  const libraryPanel = (
    <div className="db-saved db-panel">
      {/* Deck codes. Share is enabled whenever there is anything to share —
          deliberately NOT gated on `check.ok`, because a half-built deck is
          worth sending to somebody for an opinion. Import is always open. */}
      <div className="db-sec-h">Share this squad</div>
      <div className="db-actions db-code-row">
        <button className="ghost" disabled={picked.length === 0} onClick={shareCode}>
          {copied === "code" ? "Copied ✓" : "Copy code"}
        </button>
        <button className="ghost" disabled={picked.length === 0} onClick={shareLink}>
          {copied === "link" ? "Copied ✓" : "Copy link"}
        </button>
        <button className="ghost" onClick={() => { setImporting((v) => !v); setCodeMsg(null); }}>
          {importing ? "Cancel" : "Paste code"}
        </button>
      </div>
      {importing && (
        <div className="db-code-import">
          <input
            autoFocus
            value={codeInput}
            placeholder="WE1-…"
            spellCheck={false}
            onChange={(e) => { setCodeInput(e.target.value); setCodeMsg(null); }}
            onKeyDown={(e) => e.key === "Enter" && importCode()}
          />
          <button className="lockin" onClick={importCode}>Load</button>
        </div>
      )}
      {codeMsg && <div className={`db-warn ${codeMsg.ok ? "ok" : ""}`}>{codeMsg.text}</div>}

      {props.draft && !savedDraft(squads, props.draft) && (
        <>
          <div className="db-sec-h">Your draft</div>
          <div className="db-draft">
            <span>
              {props.draft.picks.length} cards · {props.draft.spells?.length ?? 0} spells
              {ownedList && <> · you own {props.draft.picks.filter((id) => ownedSet.has(id)).length}</>}
            </span>
            <button className="lockin" onClick={keepDraft}>Save squad</button>
          </div>
        </>
      )}

      <div className="db-sec-h">Your squads</div>
      {squads.length === 0 && <div className="db-empty">None saved yet.</div>}
      {squads.map((sq) => {
        // Shown everywhere, fieldable where it is legal. A campaign squad
        // holding cards you have not earned is greyed and says which ones,
        // rather than disappearing and leaving you wondering where it went.
        // The collection applies here too now: a squad holding cards you do not
        // own is SHOWN, with what is missing named, and refuses to be fielded —
        // rather than quietly loading and failing at the start button.
        const usable = squadUsableIn(sq, story
          ? { owned: story.owned, cap: story.cap }
          : ownedList ? { owned: ownedList } : {});
        // The elements it leans on, read the way the premades below show
        // theirs. A saved list can outlive a card id; skip one rather than
        // take the whole Library down over a stale save.
        const known = sq.cards.filter((id) => { try { getDef(id); return true; } catch { return false; } });
        return {
          id: sq.id, name: sq.name, cards: sq.cards, spells: sq.spells, tag: sq.element, usable,
          els: squadElements(known), size: sq.boardSize,
        };
      }).map((d) => (
        <div key={d.id} className={`db-saved-row ${editingId === d.id ? "on" : ""} ${d.usable.ok ? "" : "locked"}`}>
          <button
            className="db-load db-tpl"
            // Load the book with the team — re-tuning a squad must not silently
            // drop the spells it was saved with.
            onClick={() => {
              setEditingId(d.id); setName(d.name); setPicked(d.cards.slice()); setPickedSpells((d.spells ?? []).slice());
              setJustSaved({ name: d.name, sig: squadSig(d.name, d.cards, d.spells ?? []) });
              const strangers = ownedList ? d.cards.filter((id) => !ownedSet.has(id)).length : 0;
              if (strangers) setNote({
                text: `You don't own ${strangers} of these cards yet. Swap out the marked one${strangers === 1 ? "" : "s"} to play this squad.`,
                sig: d.cards.join(","),
              });
              setView(phone ? "squad" : "cards");
            }}
            title={d.usable.ok ? "Load this squad" : `Load to edit — ${d.usable.reason}`}
          >
            {/* The same card as a premade (owner, 2026-12-13: "look more like
                the pre-made"): element icons and the name on top, the facts
                where a premade has its one-line note. */}
            <span className="db-tpl-top">
              {d.els.length > 0 && (
                <span className="db-tpl-els" aria-hidden="true">
                  {d.els.map((el) => (
                    <img key={el} src={EL_ICON[el]} alt="" draggable={false}
                      onError={(e) => { e.currentTarget.style.display = "none"; }} />
                  ))}
                </span>
              )}
              <b>{d.name}</b>
              {editingId === d.id && <em className="dp-tier db-editing">Editing</em>}
            </span>
            <span className="db-tpl-note">
              {d.cards.length} card{d.cards.length === 1 ? "" : "s"}
              {d.spells && d.spells.length ? ` · ${d.spells.length} spell${d.spells.length === 1 ? "" : "s"}` : ""}
              {d.size ? ` · ${d.size}×${d.size}` : ""}
              {d.tag ? ` · for ${d.tag}` : ""}
              {!d.usable.ok && <em className="db-locked-why"> · {d.usable.reason}</em>}
            </span>
          </button>
          <button className="db-del" title="Delete" onClick={() => remove(d.id)}>🗑</button>
        </div>
      ))}

      <div className="db-sec-h">Start from a premade</div>
      <div className="db-empty">
        Tuned squads that ship with the game. The tag is how hard each is to beat in the Arena, toughest
        first. Loading one makes a copy for you to change.
      </div>
      <div className="db-tpls">
      {premades.map(({ d, owned }) => (
        <button key={d.id} className="db-tpl" onClick={() => loadTemplate(d)}>
          <span className="db-tpl-top">
            <span className="db-tpl-els" aria-hidden="true">
              {squadElements(d.cards).map((el) => (
                <img key={el} src={EL_ICON[el]} alt="" draggable={false}
                  onError={(e) => { e.currentTarget.style.display = "none"; }} />
              ))}
            </span>
            <b>{d.name}</b>
            {d.tier && <em className={`dp-tier ${d.tier}`}>{TIER_LABEL[d.tier]}</em>}
            {story && <span className="db-tpl-own">{owned}/{d.cards.length} owned</span>}
          </span>
          <span className="db-tpl-note">{d.note}</span>
        </button>
      ))}
      </div>
    </div>
  );

  /** THE CARDS. Search and the Filters button share a row, the elements are
   *  one row under it, and everything else folds away — the grid is what this
   *  screen is for. */
  const cardsPane = (
    <div className="db-cards">
      {/* A brand-new squad on a phone gets the three ways in, in one line,
          where the eye already is. */}
      {phone && picked.length === 0 && (
        <div className="db-start">
          <b>New squad.</b> Tap cards to add them, or{" "}
          <button className="db-linkbtn" onClick={fillToCap}>auto-fill {limits.target}</button>, or{" "}
          <button className="db-linkbtn" onClick={() => setView("library")}>start from a premade</button>.
        </div>
      )}
      <div className="db-searchrow">
        {/* Three hundred cards behind pills alone means scrolling to find a
            card you can already name. The filters answer "show me a KIND of
            card"; this answers "show me THAT card". Matches the name only —
            matching rules text would turn a search for "Bolt" into every card
            that mentions it. */}
        <div className="db-search">
          <span className="db-search-ico" aria-hidden="true">⌕</span>
          <input
            className="db-search-in"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={shown.length === pool.length ? `Search ${pool.length} cards` : `Search ${shown.length} of ${pool.length} cards`}
            aria-label="Search cards by name"
          />
          {query && (
            <button className="db-search-x" onClick={() => setQuery("")} aria-label="Clear search">✕</button>
          )}
        </div>
        {/* ONE button for everything but the elements. The count says how
            many are narrowing the grid while the rows are folded away — an
            active filter with its controls hidden is a grid that looks broken. */}
        <button
          className={`db-filbtn${filtersOpen ? " open" : ""}${hiddenFilters ? " active" : ""}`}
          onClick={toggleFilters}
          aria-expanded={filtersOpen}
        >
          Filters{hiddenFilters > 0 && <b>{hiddenFilters}</b>}
          <i aria-hidden="true">{filtersOpen ? "▴" : "▾"}</i>
        </button>
      </div>
      {/* THE ELEMENT ROW, able to hold more than one. Each chip also counts how
          many of that element are in the squad already, so the row doubles as
          the squad's element split — the first thing anyone reading a squad
          asks. */}
      <div className="db-elbar" role="group" aria-label="Elements">
        <button
          className={`db-fl db-el-all ${els.length === 0 ? "on" : ""}`}
          onClick={() => setEls([])}
          aria-pressed={els.length === 0}
        >
          All
        </button>
        {BUILDABLE_ELEMENTS.map((el) => {
          const on = els.includes(el);
          const n = countIf((d) => d.element === el, "el");
          const inSquad = stats.byElement[el] ?? 0;
          return (
            <button
              key={el}
              className={`db-fl el-fl ${on ? "on" : ""}`}
              onClick={() => toggleEl(el)}
              aria-pressed={on}
              title={`${n} ${el} card${n === 1 ? "" : "s"}${inSquad ? ` · ${inSquad} in your squad` : ""}`}
              style={{
                borderColor: EL_COLOR[el],
                color: EL_COLOR[el],
                background: on ? `color-mix(in srgb, ${EL_COLOR[el]} 26%, transparent)` : undefined,
                ...(n === 0 && !on ? { opacity: 0.35 } : null),
              }}
            >
              <img className="el-fl-sig" src={EL_ICON[el]} alt="" draggable={false}
                onError={(e) => { e.currentTarget.style.display = "none"; }} />
              {el}
              {inSquad > 0 && <b className="db-el-n">{inSquad}</b>}
            </button>
          );
        })}
      </div>
      {/* A real BOX around the rows, not a fragment: on a phone they never
          shrink, and a box can be told to scroll instead of spilling. */}
      {filtersOpen && (
      <div className="db-filterbox">
      <AttackRow value={atk} onChange={setAtk} countFor={(a) => countIf((d) => d.attackType === a, "atk")} />
      <RarityRow value={rar} onChange={setRar} countFor={(r) => countIf((d) => d.rarity === r, "rar")} />
      <CostRow value={cost} onChange={setCost} countFor={(c) => countIf((d) => matchesCost(d.cost, c), "cost")} />
      <FilterPicks>
        <ClassRow
          all={CLASSES}
          value={classFilter}
          onChange={setClassFilter}
          countFor={(c) => countIf((d) => d.cardClass === c, "cls")}
        />
        <KeywordRow value={kw} onChange={setKw} countFor={(k) => countIf((d) => cardHasKeyword(d, k), "kw")} />
        <TribeRow
          value={tribe}
          onChange={setTribe}
          tribes={poolTribes}
          countFor={(t) => countIf((d) => cardHasTribe(d, t), "tribe")}
        />
      </FilterPicks>
      {/* Only once there is a foil in the pool — an always-empty filter is
          worse than no filter. */}
      {(foils?.size ?? 0) > 0 && (() => {
        const n = countIf((d) => isFoil(d.id), "foil");
        return (
          <div className="db-sort">
            <span className="db-sort-lbl">Foil</span>
            <button
              className={`db-fl ${foilOnly ? "on" : ""}`}
              onClick={() => setFoilOnly((v) => !v)}
              aria-pressed={foilOnly}
              title={`${n} foil card${n === 1 ? "" : "s"}`}
              style={n === 0 && !foilOnly ? { opacity: 0.35 } : undefined}
            >
              ✦ Foil only
            </button>
          </div>
        );
      })()}
      <div className="db-sort">
        <span className="db-sort-lbl">Sort</span>
        {SORTS.map(([key, label]) => (
          <button
            key={key}
            className={`db-fl ${sortBy === key ? "on" : ""}`}
            onClick={() => setSortBy(key)}
          >
            {label}
          </button>
        ))}
        <span className="db-shown">
          {shown.length === pool.length ? `${shown.length} cards` : `${shown.length} shown`}
        </span>
        {anyFilter && (
          <button className="db-fl db-clear" onClick={clearFilters}>Clear</button>
        )}
      </div>
      </div>
      )}
      {/* FILTERS FOLDED: the space they leave shows the squad's cost spread
          instead (owner, 2026-12-16), so picking cards shows the curve fill in
          without leaving the grid. Nothing until there is a squad to chart. */}
      {!filtersOpen && picked.length > 0 && (
        <div className="db-spread" aria-label="Your squad's cost spread">
          <span className="db-sort-lbl">Squad costs</span>
          <CostCurve stats={stats} />
        </div>
      )}
      {focus && (
        <div className={`db-focus ${focusCheck?.state === "ok" ? "met" : ""}`} role="status">
          <span>
            Showing <b>{FIX_LABEL[focus]}</b>
            {els.length ? <> in {els.join(" + ")}</> : null}
            {focusCheck && (
              <em>
                {" "}· {focusCheck.state === "ok"
                  ? `✓ your squad has ${focusCheck.have}`
                  : `your squad has ${focusCheck.have} of ${focusCheck.want}`}
              </em>
            )}
          </span>
          <button onClick={() => setFocus(null)} aria-label={`Stop showing ${FIX_LABEL[focus]}`}>✕</button>
        </div>
      )}
      <div className="db-grid">
        {shown.length === 0 && (
          <div className="db-none">
            No cards match.{" "}
            {anyFilter && <button className="db-linkbtn" onClick={clearFilters}>Clear the filters</button>}
          </div>
        )}
        {shown.map((d) => {
          const on = pickedSet.has(d.id);
          const rar = d.rarity ? RARITY_STYLE[d.rarity] : null;
          return (
            /* TAP-TO-ADD: the card BODY toggles the pick and a small ⓘ opens
               the card view. Adding is what you do two dozen times while
               building; reading the card is what you do when something
               surprises you. */
            <div
              key={d.id}
              className={`deck-thumb carded db-card ${on ? "selected" : ""} ${foils?.has(d.id) ? "foil" : ""}`}
              data-el={d.element}
              role="button"
              tabIndex={0}
              aria-pressed={on}
              title={on ? `${d.name} — tap to remove` : `${d.name} — tap to add`}
              onClick={() => { toggle(d.id); story?.onSeen?.(d.id); }}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(d.id); story?.onSeen?.(d.id); } }}
            >
              <img
                className="card-art"
                src={cardThumbSrc(d)}
                alt=""
                loading="lazy"
                decoding="async"
                onError={(e) => { e.currentTarget.style.display = "none"; }}
              />
              <EdgeRim />
              <div className="dt-top">
                {/* One badge, not two: the cost sits ON the element's sigil. */}
                <span
                  className="dt-cost"
                  title={`${d.element} · cost ${d.cost}`}
                  style={{ borderColor: EL_COLOR[d.element], backgroundImage: `url(${EL_ICON[d.element]})` }}
                >
                  <b>{d.cost}</b>
                </span>
                {/* The corner READS. Its hit area is padded out past its 22px
                    face so a thumb can reach it without catching the body. */}
                <button
                  className="dt-info"
                  title={`${d.name} — see the card`}
                  aria-label={`${d.name} — see the card`}
                  onClick={(e) => { e.stopPropagation(); setDetailId(d.id); story?.onSeen?.(d.id); }}
                >
                  ⓘ
                </button>
                {/* NEW until you have touched it. The in-deck tick wins when both apply:
                    a card already in your squad is not news. */}
                {!on && story?.unseen?.has(d.id) && (
                  <span className="dt-new" title="Recruited — you have not looked at this one yet">NEW</span>
                )}
                {foils?.has(d.id) && <i className="foil-tag" title="Foil">✦</i>}
              </div>
              {/* Rarity is absolutely positioned as a vertical strip in the
                  bottom-right corner. Must stay a direct child of .deck-thumb. */}
              {rar && (
                <span className="dt-rarity" style={{ color: rar.color, borderColor: rar.color }}>
                  {rar.label}
                </span>
              )}
              <EdgeName name={d.name} className="dt-name" />
              <EdgeStats className="dt-stats" dmg={d.dmg} hits={d.hits} hp={d.hp} sp={d.sp}>
                {on && <span className="dt-in" aria-hidden="true">✓</span>}
              </EdgeStats>
            </div>
          );
        })}
      </div>
    </div>
  );

  /** One place for the tabs, so a phone and a desktop cannot disagree about
   *  them. A phone has a Squad tab because the squad cannot share its screen
   *  with the cards; a desktop keeps the squad on screen as the rail. */
  const tabList: { id: View; label: string; badge?: string; dot?: boolean }[] = [
    { id: "cards", label: "Cards" },
    ...(phone ? [{ id: "squad" as View, label: "Squad", badge: `${picked.length}/${limits.target}`, dot: tips > 0 }] : []),
    { id: "spells", label: "Spells", badge: pickedSpells.length ? `${pickedSpells.length}/${limits.spells}` : "auto" },
    { id: "library", label: phone ? "Library" : "Squads & premades" },
  ];
  const activeTab: View | null = view === "check" ? (phone ? "squad" : null) : shownView;
  const tabs = (
    <div className="db-tabs" role="tablist" aria-label="Squad builder">
      {tabList.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={activeTab === t.id}
          className={`db-tab${activeTab === t.id ? " on" : ""}`}
          onClick={() => setView(t.id)}
        >
          {t.label}
          {t.badge && <b>{t.badge}</b>}
          {t.dot && <i className="db-tab-dot" title={firstTip ?? undefined} />}
        </button>
      ))}
    </div>
  );
  const viewNode = shownView === "squad" ? squadPane
    : shownView === "spells" ? spellPanel
    : shownView === "library" ? libraryPanel
    : shownView === "check" ? checkPanel
    : cardsPane;

  return (
    // `on-top` in story mode: the campaign screens sit ABOVE the plain overlay
    // layer, so without it "Build a team" opened the builder UNDERNEATH the
    // collection — invisible there, then suddenly visible over the home screen
    // once story mode was closed.
    <div className={`overlay ${story ? "on-top" : ""}`} onClick={props.onClose}>
      <div className={`modal deck-builder${phone ? " phone" : ""}`} aria-label="Squad Builder" onClick={(e) => e.stopPropagation()}>
        {/* The squad's NAME is the header: it is the thing being edited, and
            a title reading "Squad Builder" over it told you nothing the screen
            did not. A desktop keeps the title and Save beside it. */}
        <div className="db-head">
          {!phone && <h2>Squad Builder</h2>}
          <input
            className="db-title"
            placeholder={story ? `${story.element ?? "New"} squad` : "Name your squad"}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={28}
            aria-label="Squad name"
          />
          {!phone && saveButton}
          <button className="cd-x" title="Close" onClick={props.onClose}>✕</button>
        </div>

        {phone ? (
          /* ONE JOB PER SCREEN. The phone builder was a card pool with a
             drawer over it, and the drawer held the name, the board toggle, a
             second count, a second ruler, Save, Fill, Clear, three notes, the
             check, the list, two tool pills and whichever panel was open — a
             whole desktop rail folded into 62% of a phone. Tabs now: the cards,
             the squad, the spellbook, the library. What every tab needs — the
             count, Fill and Save — sits in the bar at the bottom, under the
             thumb. */
          <>
            {tabs}
            <div className="db-body">{viewNode}</div>
            {noteNow && <div className="db-note db-notestrip" role="status">{noteNow}</div>}
            <div className="db-bar">
              <button
                className={`db-bar-count${tips ? " tips" : ""}`}
                onClick={() => setView("squad")}
                aria-label={`Your squad: ${picked.length} of ${limits.target} cards`}
              >
                <span className="db-bar-n">
                  <b style={{ color: countColor }}>{picked.length}</b>/{limits.target}
                </span>
                {ruler}
              </button>
              {picked.length < limits.target && (
                <button className="ghost db-fill" onClick={fillToCap}>
                  {picked.length === 0 ? "Auto-fill" : `Fill +${limits.target - picked.length}`}
                </button>
              )}
              {saveButton}
            </div>
          </>
        ) : (
          <div className="db-body">
            {squadPane}
            <div className="db-pool">
              {tabs}
              {viewNode}
            </div>
          </div>
        )}
      </div>

      {/* Expanded card details — a sub-overlay above the builder. Shared with
          the story Collection so the two can't drift apart. */}
      {detail && (
        <CardView mode="browse" foil={!!foils?.has(detail.id)} foilStats={props.foilStats}
          def={detail}
          onClose={() => setDetailId(null)}
          action={{
            label: pickedSet.has(detail.id) ? "− Remove from squad" : "+ Add to squad",
            primary: !pickedSet.has(detail.id),
            disabled: !pickedSet.has(detail.id) && picked.length >= limits.max,
            onClick: () => { toggle(detail.id); setDetailId(null); },
          }}
        />
      )}
    </div>
  );
}
