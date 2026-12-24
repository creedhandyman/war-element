// Custom decks — a sandbox layer on top of the Cores. A deck is just a list of
// card ids (the engine's createInitialState already accepts string[]), so this
// never touches the Core pairing system. Persisted to localStorage so decks
// survive a reload. Browser-side only — safe to use Date.now here (this is not
// the deterministic engine reducer).

import { CARDS, CARD_INDEX } from "./cards";
import { keepUnreadable, mayWrite, saveWasReadable } from "./save-rescue";
import { legalSpellIds, MAX_SPELLBOOK, MAX_SPELLBOOK_LARGE } from "../engine/spells";
import type { CardDef } from "../engine/types";

/** Deck-size rules for one battlefield. The bigger board holds more cards, so
 *  it wants a deeper deck — 25 slots and a longer game against 16 and a short
 *  one — AND a deeper spellbook (8 against the standard 5).
 *
 *  These are EXACT sizes, not a band: 4x4 is eighteen cards and 5x5 is thirty,
 *  no more and no less. `min`, `max` and `target` are all the same number and
 *  the three fields are kept only because every caller reads them by name.
 *  They used to be ranges (12-20 and 20-30) with a target inside, which meant
 *  two decks in the same format could differ by eight cards and the shorter one
 *  simply drew its best card more often — consistency IS the format. */
export interface DeckLimits {
  min: number;
  max: number;
  target: number;
  /** Spellbook cap for this battlefield. */
  spells: number;
}
const DECK_LIMITS: Record<number, DeckLimits> = {
  4: { min: 18, max: 18, target: 18, spells: MAX_SPELLBOOK },
  5: { min: 30, max: 30, target: 30, spells: MAX_SPELLBOOK_LARGE },
  // 7 is Domination. It REUSES the large board's economy rather than inventing
  // a third one: 30/8 is a tuned pair, and a 7x7 that fell through to the
  // default would have played on the 4x4's eighteen cards across forty-nine
  // slots. A starting point to measure from, not a claim that 30 is right for
  // a board this size.
  7: { min: 30, max: 30, target: 30, spells: MAX_SPELLBOOK_LARGE },
};
/** The one number a board's deck must be. Prefer this where the old code said
 *  `target` or `max` and meant "the size". */
export const deckSizeFor = (boardSize = 4): number => deckLimits(boardSize).target;
/** THE CEILING ON A SQUAD, whatever it is being built for: the biggest board's
 *  deck. A squad is built ONCE now and fielded in three places that measure it
 *  differently — 18 on a 4x4, 30 on a 5x5, and whatever a campaign node caps
 *  its fight at — so the builder stopped walling the player in at whichever
 *  format was toggled and lets them build to the largest, with the others
 *  marked (owner, 2026-10-22). */
export const BUILD_CEILING = DECK_LIMITS[5].target;

export interface SizeMark {
  /** The card count this mark sits at. */
  at: number;
  label: string;
  /** Reached: an exact format size is MET, never merely passed; a cap is met
   *  by anything at or under it. */
  met: boolean;
  /** A campaign node's ceiling rather than a format's size. */
  cap?: boolean;
}

export interface SizeGuide {
  count: number;
  /** The most this squad may hold — the node's cap when there is one. */
  ceiling: number;
  /** Every size worth marking on the counter, in order. */
  marks: SizeMark[];
  /** The one line under it: what this count is ready for, or what it needs. */
  note: string;
  /** Cards past the ceiling; 0 when it fits. */
  over: number;
}

/** What the card counter says — the whole of it, in one place.
 *
 *  The player asked for this as one sentence: how many cards I have, what 18
 *  and 30 mean, and — standing on a campaign node — what THAT fight will take.
 *  It is pure so the three surfaces that show a count cannot drift into three
 *  different answers, and so the wording is testable. */
export function sizeGuide(count: number, opts: { nodeCap?: number; node?: string } = {}): SizeGuide {
  const small = DECK_LIMITS[4].target;   // 18 — a 4x4 squad
  const large = DECK_LIMITS[5].target;   // 30 — a 5x5 squad
  const ceiling = opts.nodeCap ?? BUILD_CEILING;
  const marks: SizeMark[] = [];
  // The node first when there is one: it is the fight in front of you, and the
  // formats behind it are what the squad is worth keeping for.
  if (opts.nodeCap != null)
    marks.push({ at: opts.nodeCap, label: opts.node ? `${opts.node} · ${opts.nodeCap}` : `node cap ${opts.nodeCap}`, met: count > 0 && count <= opts.nodeCap, cap: true });
  for (const [at, label] of [[small, "4×4"], [large, "5×5"]] as const)
    if (at <= ceiling) marks.push({ at, label: `${label} · ${at}`, met: count === at });
  const over = Math.max(0, count - ceiling);
  const note = (() => {
    if (over > 0)
      return opts.nodeCap != null
        ? `${over} over this fight's cap of ${opts.nodeCap} — take ${over} out`
        : `${over} over the ${BUILD_CEILING}-card ceiling — take ${over} out`;
    if (count === 0) return "Pick your first card";
    if (opts.nodeCap != null)
      return count === opts.nodeCap
        ? `Full for this fight — ${count} of ${opts.nodeCap}`
        : `${opts.nodeCap - count} more will fit this fight`;
    if (count === small) return "Ready for 4×4 — add 12 more for a 5×5 squad";
    if (count === large) return "Ready for 5×5";
    if (count < small) return `${small - count} more for a 4×4 squad`;
    return `${large - count} more for a 5×5 squad — ${count - small} over a 4×4 one`;
  })();
  return { count, ceiling, marks, note, over };
}

/** Limits for a board size; anything unrecognised falls back to the standard. */
export function deckLimits(boardSize = 4): DeckLimits {
  return DECK_LIMITS[boardSize] ?? DECK_LIMITS[4];
}
/** Spellbook cap for a battlefield — 5 on the standard board, 8 on the large one. */
export function maxSpellsFor(boardSize = 4): number {
  return deckLimits(boardSize).spells;
}

// Standard-board shorthands. Prefer deckLimits(boardSize) anywhere the mode is
// known — these are only the 4×4 numbers.
export const MIN_DECK = DECK_LIMITS[4].min;
export const MAX_DECK = DECK_LIMITS[4].max;
export const TARGET_DECK = DECK_LIMITS[4].target;
export const MAX_SPELLS = MAX_SPELLBOOK; // standard-board spellbook cap (5)

const STORAGE_KEY = "we_custom_decks_v1";

export interface CustomDeck {
  id: string;
  name: string;
  cards: string[]; // card ids (deck-eligible, no tokens, deduped)
  spells?: string[]; // hand-picked spellbook (0–5 spell ids); absent = auto-from-elements
}

/** Sanitize a spellbook: keep only real, deduped spell ids, capped for the board.
 *  The cap is board-size aware (5 standard / 8 large) — a flat 5 here silently
 *  truncated a legal large-board book of 8 back down on every load. */
export function sanitizeSpells(ids: string[] | undefined, boardSize = 5): string[] {
  if (!Array.isArray(ids)) return [];
  // Through the shared law rather than a local copy of it — see
  // `legalSpellIds`. This file used to carry its own counting loop, which is
  // exactly how the rule drifted between the paths that build a book.
  return legalSpellIds(ids, maxSpellsFor(boardSize));
}

/** Ready-to-play decks that ship with the game — curated dual-element builds
 *  (low-to-high curve, one Mythic finisher each). They surface in the pre-game
 *  picker alongside the Cores and any custom decks, and can't be edited/deleted
 *  (they live in code, not localStorage). `premade: true` marks them so the UI
 *  can label them and the delete-cleanup never drops their selection. */
/** SPELLBOOKS FOLLOW THE RUNG (owner, 2026-10-04). Every tiered premade's book
 *  is cut from its own elements on a cost ladder by difficulty — easy 1-5,
 *  mid 2-7, hard 3-9, elite 4-10 on the 4x4 (the 5x5 the same over 8 slots) —
 *  with the biggest spell from the deck's main element. Before this, Prism
 *  and Four Winds carried books of 1-costs indistinguishable from the auto
 *  default. The six untiered originals keep their hand-picked books. */
/** Matchmaker rungs. See `PremadeDeck.tier`. */
export type DeckTier = "easy" | "mid" | "hard" | "elite";
export const DECK_TIERS: readonly DeckTier[] = ["easy", "mid", "hard", "elite"];

/** What each rung is CALLED. A map rather than the chained ternary this used to
 *  be in two places — `t === "easy" ? "Easy" : t === "mid" ? "Even" : "Hard"`
 *  has no branch for a fourth rung, so adding one silently labelled it "Hard"
 *  on both the opponent segment and the gauntlet button. */
export const TIER_LABEL: Record<DeckTier, string> = {
  easy: "Easy", mid: "Even", hard: "Hard", elite: "Elite",
};

/** The rungs that actually have decks on a battlefield, in ladder order.
 *
 *  Both boards carry all four today — elite was large-board only when it shipped
 *  and has a standard-board cut now. This still exists rather than being
 *  replaced by `DECK_TIERS`, because "which rungs does this board have" is a
 *  question about the DECK LIST and the answer has already changed once: while
 *  elite was 5x5-only, anything that walked DECK_TIERS blind put a fourth button
 *  on the standard board that dealt a run with no seats in it. */
export const tiersFor = (boardSize: number): DeckTier[] =>
  DECK_TIERS.filter((t) => decksForTier(t, boardSize).length > 0);

/** The scripted-opening depth for a deck id, if it has one. See
 *  `PremadeDeck.scriptedOpening`. */
export const scriptedOpeningFor = (deckId: string): number | undefined =>
  PREMADE_DECKS.find((d) => d.id === deckId)?.scriptedOpening;

/** How many of an elite deck's cheapest cards are hoisted at the deal.
 *
 *  One number for the whole rung, not a per-deck dial: the rung is supposed to
 *  read as one difficulty, and four separately-tuned depths would be four
 *  difficulties wearing one name. See `PremadeDeck.scriptedOpening`. */
export const ELITE_OPENING_STACK = 3;

export interface PremadeDeck extends CustomDeck {
  premade: true;
  /** How hard this deck is to beat, for the Arena's matchmaker.
   *
   *  Difficulty is a property of the DECK. It used to be the ONLY thing
   *  difficulty could be a property of — "the opponent does not have a skill
   *  dial: `chooseBattleAction` is one rule set and it plays the same way behind
   *  every list" — and `skill.ts` is that dial, added because the two axes were
   *  never interchangeable. A tier decides what the opponent is HOLDING; the
   *  skill decides how well it plays it, and the weakest list in the game
   *  piloted by something that never misses a lethal is still the thing a new
   *  player is losing to.
   *
   *  THE TWO ARE INDEPENDENT and should stay that way. These rungs are measured
   *  against a `sharp` opponent on both sides, so a handicap does not invalidate
   *  the ladder — it moves the whole ladder down together. So the tiers remain a
   *  matter of what the list is trying to do —
   *
   *    easy  a melee pile with a top-heavy curve, no front line and no healer.
   *    mid   a curve, a wall, a healer, and enough reach to use them.
   *    hard  cheap bodies everywhere, healed, with shooters over the top.
   *    elite all of that, plus an opening it cannot stumble on — see
   *          `scriptedOpening`.
   *
   *  NOT rarity, which types.ts documents as cosmetic. See the ladder's own
   *  banner further down for why that was tried, how it backfired, and the
   *  win rates each rung actually posts against the six originals.
   *
   *  Absent = untiered, which is how those six ship: they are hand-tuned
   *  archetypes rather than rungs on a ladder, and the matchmaker leaves them
   *  out rather than guessing where they sit. */
  tier?: DeckTier;
  /** Hoist this deck's N cheapest cards to the top of its deck at the deal, so
   *  it can always act while gold is tight. Only ever applied to the OPPONENT
   *  seat — the player's own draw is never reordered.
   *
   *  The elite rung's difficulty is THIS rather than better cards, and that was
   *  a measurement, not a preference. Against every shipped 5×5 premade, 216
   *  matches each, the four elite lists posted 47.7 / 60.2 / 66.2 / 77.8% as
   *  built — an average no better than the hard rung's 60.2% and with three
   *  times its spread. Rebuilding them made it WORSE in both directions:
   *  swapping filler for the benched legendaries dropped Blazing Cyclone to
   *  31.0% and Tombstone to 37.5%, and swapping for cheap tough bodies dropped
   *  Chlorophyll to 44.9%. These lists are already near the best their pools
   *  allow, and hand-editing them mostly breaks the aura and tribe packages
   *  holding them together.
   *
   *  The opening is the dial that works: 71.8 / 85.6 / 81.9 / 88.9% at depth 3,
   *  every deck clear of the hard rung's best (65.7%). It also NARROWS the rung
   *  — spread 30.1 points down to 17.1 — because a scripted opening is worth
   *  most to the deck that was stumbling worst.
   *
   *  Depth 3 because that is where the curve flattens: 5 and 8 measure the same
   *  within noise (85.6 -> 87.5 on the one deck that moved at all). Same finding
   *  as `DARKEST_NIGHT.scriptedOpening`, which took the plateau at its cheapest
   *  for the same reason. */
  scriptedOpening?: number;
  /** One line on what this deck is trying to do, in the game's own voice.
   *
   *  Lifted out of the comment that already sat above every list — the best
   *  copy in this file, and it was never shown to a player. The deck picker
   *  reads it, so a row explains itself instead of being a name and a count. */
  note: string;
  /** Which battlefield this build is sized for. The picker only offers decks
   *  matching the selected mode, so a 30-card list never shows up for a 4×4. */
  boardSize: 4 | 5;
}

const STANDARD_DECKS: PremadeDeck[] = [
  {
    id: "pre_inferno_blitz",
    note: "PYRO + BOLT — fast burn and shock aggression.",
    name: "Inferno Blitz",
    premade: true,
    boardSize: 4,
    // PYRO + BOLT — fast burn & shock aggression. Aggressive curve topping out
    // in Volcanon/Magmaw/Stormcaller (lege) into Pyrogon (myth).
    // Cut for the new arrivals: Electricel (1x4 into 3 HP — Zap already holds the
    // fragile 1-drop), Ember Scorpion (no ability at all), Ricochet and Sarra (the
    // 3 and 4 slots were six and four deep).
    // Refresh: dropped bolt_electricel (a 1×4 on 3 HP that measured ~0 impact)
    // and pyro_baboom (rarely reached the board) for two on-theme cheap cards —
    // Stingray PENs an ELECTRIFIED foe (feeds the Jolt/Electrify plan), Staph
    // BURNs on summon.
    cards: [
      "bolt_zap", "bolt_jolt", "pyro_flamehound", "pyro_staph", "pyro_ash_boar",
      "bolt_jellyfish", "pyro_firebird", "bolt_lytning", "pyro_fenix", "pyro_sseerr",
      "bolt_thundercat", "bolt_thunder", "pyro_volcanon", "pyro_sarra", "bolt_shoksa",
      "pyro_pyrogon", "bolt_stingray", "bolt_drshock",
    ],
    // Spellbook reworked for the capture race: aggro was losing by round-7
    // capture (a tanky body parked on its home). This book clears invaders and
    // defends the home instead of buffing — Flare Push (4 PEN + shove it off the
    // slot), Ember Trap (punish the move-in), Overload Field (a PARALYZE wall),
    // Zap (PARALYZE removal), Lightning Storm (an 8-to-all + PARALYZE reset).
    // Out: the value field (Power Grid) and the redundant second wall (Firewall).
    spells: ["bolt_zap", "pyro_flare_push", "pyro_ember_trap", "bolt_overload_field", "bolt_lightning_storm"],
  },
  {
    id: "pre_frostkeep",
    note: "AQUA + BORE — tanky control that grinds you out.",
    name: "Frostkeep",
    premade: true,
    boardSize: 4,
    // AQUA + BORE — tanky control that grinds you out. Ramps through Dunewraith/
    // Polarking/Glacius/Bastion (lege) into Kraken (myth). Frost Patch → Maelstrom
    // (2× vs FROZEN) is the payoff.
    // Cut: Bullet Shrimp (12 DMG on 1 HP — dies to anything, and Piranha now
    // covers that slot), Rumbler and Sapphire (plain bodies in crowded slots), and
    // Bastion — with Polar King, Dunewraith, Glacius and Kraken the 6+ end was five
    // deep in a sixteen-card deck.
    // Refresh: dropped aqua_piranha (appeared constantly, measured ~0 impact) and
    // bore_armadillo (rarely reached the board) for Misty (Fog utility) and
    // Crystal Sabor — a ranged 7 that gives the grind deck a backline poke it lacked.
    cards: [
      "bore_hillbilly", "aqua_misty", "aqua_subcool", "aqua_kinguin", "aqua_octoirate",
      "aqua_owlette", "bore_shift", "aqua_blackbeard", "bore_monger", "aqua_polarbear",
      "bore_rhe", "bore_obsidi", "aqua_polarking", "bore_sandman", "aqua_tide",
      "aqua_anglerfish", "bore_rohojohn", "bore_krysteel",
    ],
    spells: ["aqua_chill", "aqua_frost_patch", "bore_stone_wall", "bore_shatterpoint", "aqua_maelstrom"],
  },
  {
    id: "pre_radiant_host",
    note: "DAWN + LEAF — heals and buffs behind a wall of bodies.",
    name: "Radiant Host",
    premade: true,
    boardSize: 4,
    // DAWN + LEAF — heals & buffs behind a wall of bodies. Value engine through
    // Kosmos/Elderroot/Reveille (lege) into Imperator (myth).
    // Cut: Nettle, Star and Autumnal (the 3 slot ran six deep), and Kosmos to
    // thin a top end that was five cards at 6+. Lands 8 DAWN / 8 LEAF.
    // Refresh: dropped leaf_nettle and dawn_shine (both low-impact) for Birch
    // (a KILL flows into a 4×1 volley — recent) and Drakonbane, a real assassin
    // threat. (Birch not Stickviper here: Stickviper is already in this deck's
    // 5×5 extras, and adding it to the base would duplicate it there.)
    cards: [
      "dawn_beam", "leaf_splint", "leaf_leaf", "dawn_drakonbane", "dawn_amble",
      "leaf_dartfrog", "dawn_solara", "leaf_sprinu", "leaf_citra", "dawn_solstice",
      "leaf_sumerose", "dawn_clipsey", "leaf_elderroot", "dawn_aurelion", "leaf_fallow",
      "dawn_imperator", "leaf_fallona", "dawn_star",
    ],
    // Radiant Barrier out, Bramble Wall in — same cost, same slot, but ROOT now
    // has two payoffs in this deck: Fallow's Trapper hits every ROOTed opponent
    // at end of round, and Sprout already heals 5 instead of 3 while any
    // opponent is ROOTed.
    spells: ["leaf_sprout", "dawn_cleansing_light", "leaf_bramble_wall", "leaf_groves_blessing", "dawn_solar_flare"],
  },
  {
    id: "pre_nightfall",
    note: "DUSK + GALE — evasive assassins that hit and vanish.",
    name: "Nightfall",
    premade: true,
    boardSize: 4,
    // DUSK + GALE — evasive assassins that hit and vanish. Tempo into Tempest/
    // Nightfang/Klipso (lege) and Shadow Horsemen (myth).
    // Cut: Crow (3 DMG on 1 HP), Silkstalker and Rayfen (crowded 3 and 4 slots),
    // and Tempest to thin a five-card 6+ top. Lands 8 DUSK / 8 GALE.
    // Refresh: dropped gale_duster (~0 impact) and dusk_widowbite (low impact)
    // for Sirocco (Windfist knockback — recent) and SkullDrake, a ranged 7 that
    // gives the DUSK side a backline punch.
    cards: [
      "gale_sirocco", "gale_luna", "gale_tumbleweed", "gale_hawk", "dusk_reaper",
      "gale_vaga", "dusk_skulldrake", "gale_klouy", "dusk_ghastly", "dusk_haunt",
      "dusk_wedded_wraith", "gale_wolfbane", "dusk_ravven", "gale_omega", "dusk_nightfang",
      "dusk_shadowhorsemen", "gale_masala", "dusk_gravekeeper",
    ],
    // Shadow Step out, Nightfall in — the deck finally runs its namesake. Wedded
    // Wraith floods the board with Specters, so cloaking the whole DUSK side
    // beats cloaking one card, and it covers Ravven everywhere instead of only
    // on enemy ground where its own EVASION lives.
    // Spellbook reworked for the capture race (same problem as Inferno). GALE's
    // push is the answer: Gust shoves an invader off the home slot, Squall Line
    // is a push-wall on the home row. Bone Snare traps the move-in (FRIGHTEN),
    // Chill Touch is cheap removal, and Wake of the Dead (3-to-all, and kills
    // rise as Skeletons under your control) both clears invaders AND hands the deck
    // the bodies it needs to contest home. Out: the value field (Nightfall), the
    // soft WEAKEN (Downdraft), and Phantom Spikes.
    spells: ["gale_gust", "dusk_chill_touch", "dusk_bone_snare", "gale_squall_line", "dusk_wake_of_the_dead"],
  },
  {
    id: "pre_tempest",
    note: "AQUA + GALE + BOLT — three-element lockdown.",
    name: "Tempest",
    premade: true,
    boardSize: 4,
    // AQUA + GALE + BOLT — a three-element LOCKDOWN deck. Freeze (AQUA), knock-
    // back/stun (GALE) and paralyze/electrify (BOLT) stack disruption until the
    // board can't act, then Stormcaller/Glacius (lege) and Kraken (myth) close.
    // 6 of each element keeps every aura live on a third of the deck.
    // Rebuilt: the first cut ran TEN vanilla rares and five cards at 6+, so it
    // could neither trade early nor reliably deploy its finishers (35% measured).
    // Now 6 AQUA / 6 GALE / 6 BOLT, almost all carrying a Special, on a curve
    // that tops out at one 7 and the Kraken.
    cards: [
      "aqua_subcool", "aqua_kinguin", "gale_tumbleweed", "aqua_octoirate", "gale_vaga",
      "gale_angale", "bolt_zagphu", "bolt_lytning", "aqua_cryo", "gale_masala",
      "bolt_thundercat", "bolt_sentry", "bolt_striik", "gale_wista", "bolt_general",
      "aqua_polarking", "gale_klipso", "aqua_kraken",
    ],
    // Control package: Chill + Frost Patch set up FREEZE, Gust shoves invaders
    // off the home slot, Overload Field is a PARALYZE wall, Lightning Storm is an
    // 8-to-all reset. All three elements are represented.
    spells: ["aqua_chill", "aqua_frost_patch", "gale_gust", "bolt_overload_field", "bolt_lightning_storm"],
  },
  {
    id: "pre_blight",
    note: "LEAF + PYRO + DUSK — three-element attrition.",
    name: "Blight",
    premade: true,
    boardSize: 4,
    // LEAF + PYRO + DUSK — a three-element ATTRITION deck. BLEED (LEAF), BURN
    // (PYRO) and DRAIN/death (DUSK) grind HP from every angle while lifesteal
    // (Estival) and Transfusion keep the front line alive. Magmaw/Nightfang
    // (lege) top it. 6 of each element.
    cards: [
      "leaf_stickviper", "pyro_staph", "dusk_silkstalker", "leaf_dartfrog", "pyro_scully",
      "dusk_reaper", "leaf_greegon", "pyro_spitfire", "dusk_ghastly", "leaf_citra",
      "pyro_firebird", "dusk_haunt", "leaf_sumerose", "pyro_fenrir", "dusk_wedded_wraith",
      "leaf_elderroot", "pyro_magmaw", "dusk_nightfang",
    ],
    // Rot package: Ember Trap punishes the move-in with BURN, Chill Touch + Bone
    // Snare are cheap DUSK removal/traps, Wake of the Dead is a 3-to-all that
    // raises the fallen under your control, Bramble Wall gates the row.
    spells: ["pyro_ember_trap", "dusk_chill_touch", "dusk_bone_snare", "dusk_wake_of_the_dead", "leaf_bramble_wall"],
  },

  // ── THE MATCHMAKER LADDER ─────────────────────────────────────
  // Twelve decks in three rungs of four, picked FOR you by difficulty rather
  // than chosen by name. Element pairings are all ones the six originals do
  // not use, so the ladder reads as new opponents rather than reskins.
  //
  // DIFFICULTY IS THE PLAN, NOT THE RARITY, AND IT WAS MEASURED. The first
  // cut tiered on `rarity`, which types.ts documents as cosmetic with no
  // engine effect. It backfired exactly as a cosmetic lever should: no epic
  // in the set costs less than 3, so `hard` meant epic-and-up meant nothing
  // playable on round one, and the top rung was the one you could rush down
  // in four rounds. Tiering on a label produced the OPPOSITE of the
  // difficulty it named.
  //
  // The second cut tiered on a THEORY of good play — a front line, reach,
  // sustain, and cards with lots of triggers — and that was also wrong,
  // just less obviously. So this cut was tuned against a measurement: build
  // a rung, play all four decks against the six hand-tuned originals, both
  // seats, several seeds, and read the win rate. What that found:
  //
  //   CHEAP AND WIDE WINS. The stat budget is dmg*hits + hp + shields*2 + sp
  //     ~= 5*cost + 10, and the +10 is FLAT: a 1-cost body returns 15 points
  //     of stats per gold and a 9-cost returns 6.1. Nine gold is nine 1-drops
  //     or one 9-drop, and capture — which ends ~95% of games here — pays for
  //     having bodies on squares, so nine is not a close call.
  //   REACH IS THE SECOND LEVER, and what makes HARD hard on the small board,
  //     where there is no room for a flood to matter. Melee cannot answer
  //     anything standing behind a wall. It does NOT separate easy from mid:
  //     those two are level at 20 Ranged in 72 on 4x4, one card apart on 5x5.
  //     An early draft of this banner claimed it did, which was a claim about
  //     the plan rather than about the decks the plan produced. mid is harder
  //     than easy on curve and comp; hard is harder than both on all three.
  //   A FRONT LINE AND A HEALER HELP, so easy runs neither.
  //   TRIGGER DENSITY DOES NOT. Weighting it made decks measurably WORSE —
  //     a trigger is paid for out of that same budget, and the AI banks
  //     little of it. It is not a difficulty lever and is not used as one.
  //
  // So: easy is a clumsy melee pile with a top-heavy curve and no comp; mid
  // has a curve, a wall and a healer; hard floods cheap bodies, heals them,
  // and shoots over the top. Played against the six originals — every deck,
  // both seats, 288 games a rung — they win 31/47/60% on 4x4 and 27/36/60% on
  // 5x5. Monotone on both boards.
  //
  // NO MYTHICS ON `easy`. It shipped with seven — more than any other rung —
  // for the same reason `hard` shipped with none: rarity tracks cost here, and
  // easy's plan is the top-heavy one, so the expensive band it fills is exactly
  // where the Mythics live. The bottom of the ladder should not be the rung
  // showing off the rarest cards in the game. Excluded by RARITY rather than by
  // a cost ceiling, because cost >= 9 being exactly the Mythics is a property of
  // today's set and one cheap Mythic would undo it silently.
  //
  // Its curve leans further back to pay for that: dropping the Mythics made
  // easy CHEAPER, not weaker — the top band went from cost 9-10 to 7-8 — and
  // cheap-and-wide is the strongest thing a deck can do here, so it came level
  // with mid on the very axis the ladder is ordered by. [5,10,10,5] against the
  // old [8,10,8,4] puts it back.
  //
  // HARD KEEPS THE CHEAP CORE AND ITS TOP END. `costCap: 6` used to build it,
  // and rarity tracks cost in this pool — mythics are all 9-10, legendaries
  // 6-8 — so capping cost capped RARITY, and the top rung shipped as the only
  // one with no mythic in it while easy, being top-heavy, had the most. Hard
  // now spends its last curve band on legendaries and mythics instead of
  // leaving it empty, which measured level-to-better and reads like a top rung
  // instead of a pile of commons.
  //
  // THE 4x4 HARD DECKS ARE SYNERGY-BUILT; the 5x5 ones are not, and that is
  // the whole reason the two formats were decoupled. Picking cards that set up
  // and pay off each other's statuses measured +5.5 on the small board and
  // -5.9 on the large one over 528 games a cell — both real, and while a 5x5
  // build was `standard ++ extras` neither could be taken without the other.
  // A tight ten-round board rewards a combo; a wide fourteen-round one rewards
  // having an answer to more things.
  //
  // Everything else in card choice is spent: curve, comp, reach, cost cap,
  // rarity, melee bias and MONO-ELEMENT were all swept, and hard lands 55-62%
  // whatever they say. Mono was the clearest negative — 51-54%, because taking
  // 30 of an element's ~39 buildable cards forces its weak ones in and gives up
  // the other element's answers; its cohesion score went UP as it got worse.
  // Treat the cohesion number with suspicion generally: the six hand-tuned
  // originals, which are the reference everything here is measured against,
  // score LOWEST on it (Inferno Blitz and Frostkeep both 0.00).
  //
  // A rung harder than this wants a knob that is not the deck. §10.6's opening
  // allowance is the obvious one and it is strong: cutting the player from 2
  // opening slots to 1 took hard to 82% on 4x4 and 90% on 5x5 over 240 games
  // a cell. Not shipped — it changes how a match starts.
  //
  // EVERY RUNG USES EACH OF THE EIGHT ELEMENTS EXACTLY ONCE. `rollOpponent`
  // only avoids the deck already seated, so two decks on one rung sharing an
  // element share cards and a re-roll hands back the same fight. easy shipped
  // with AQUA twice, and BOLT+AQUA overlapped LEAF+AQUA by seven cards — 43% of
  // the list, the only overlapping pair in all eighteen. A Gauntlet run deals
  // the WHOLE rung, so it played both clones back to back. There is a test on
  // the partition now.
  //
  // EVERY rung still opens on round one. `poolGainForRound` pays 1 gold a
  // round for the first five, so round one buys a 1-drop and nothing else and
  // a deck whose cheapest card costs 3 stands there until round three. All
  // twelve carry a 1-cost card and at least four under three. That was the
  // bug, there is a test on it, and it is not coming back.

  // ── The new legends' decks ────────────────────────────────────────────────
  // Four more hand-tuned archetypes, one per pair of the eight legends added
  // after this file was written. Every one of those eight was unfielded: none
  // of them appeared in a single premade, so a player could meet Havoc or
  // Aranea only by building them, never by being hit with them.
  //
  // UNTIERED, like the six above and for the same reason — they are archetypes
  // rather than rungs, and the matchmaker's ladder is a fixed partition of four
  // decks per rung that a fifth would break. They show up where the six do: in
  // the deck picker, and in the Arena's hand-picked OPPONENT segment.
  //
  // Each is built AROUND its two legends rather than merely including them —
  // Scrapyard on contact damage, Deeproot on root-then-bite, Skydream on
  // displacement, Drowned Web on the spider swarm. A list that happened to
  // contain a new card would not have been worth adding.

  {
    id: "pre_scrapyard_reactor",
    name: "Scrapyard Reactor",
    note: "BOLT + PYRO — machines that punish contact. Everything you touch bites back.",
    premade: true,
    tier: "easy",
    boardSize: 4,
    // Havoc + Burnout — contact hurts (Spiked Conduit, Burning Frame, Surge's
    // Electro Surge) and Havoc shoots over the top of it.
    //
    // THE WEAKEST OF THE FOUR, measured rather than guessed. Against the eight
    // cores, 24 matches each: 37.5% here against 70.8 / 58.3 / 41.7 for the
    // other three, with the six shipped archetypes spanning 37.5-66.7 on the
    // same harness. It sits on that floor rather than under it.
    //
    // BOLT is why, and it is not fixable by editing the list. On a longer run
    // (48 matches each) the pure BOLT core measures 37.5% and EVERY pairing
    // tried came in under it — PYRO 29.2, AQUA 25.0, DUSK 16.7. Nine cards is
    // not enough BOLT to keep its tribe and Electrify packages running, so half
    // a BOLT deck is worth less than half of one.
    //
    // The first cut measured 0.0% over 24 matches. Two causes, both "cannot act
    // early": Canister is 0 DMG at SP 0 and Junker and Slag Tortoise sat at
    // SP 1, so a fifth of the deck could neither attack nor advance; and the
    // book opened at cost 4. Fast bodies and a 1-cost spell fixed both. Kept as
    // BOLT+PYRO because every alternative pairing measured worse, and because
    // this is the one that leaves LEAF+BORE and GALE+DAWN intact.
    cards: [
      "bolt_zap", "bolt_electricel", "bolt_scrapper", "bolt_storm", "bolt_voltcher",
      "bolt_zagphu", "bolt_thundercat", "bolt_lytning", "bolt_havoc", "pyro_sparky",
      "pyro_firecrack", "pyro_baboom", "pyro_dyna", "pyro_spitfire", "pyro_sarra",
      "pyro_fenix", "pyro_scully", "pyro_burnout",
    ],
    // A cheap SPELL matters as much as a cheap body. The first cut of this book
    // opened at cost 4; every other list here carries a 1-cost spell, and that
    // difference was most of the 0% below.
    spells: ["bolt_zap", "pyro_ember_trap", "bolt_rewire", "pyro_firewall", "bolt_power_rebate"],
  },
  {
    id: "pre_deeproot_ambush",
    name: "Deeproot Ambush",
    note: "LEAF + BORE — roots you to the spot, then bites what can no longer move.",
    premade: true,
    tier: "hard",
    boardSize: 4,
    // Snapmaw + Kobra: the two halves of the same trick. LEAF pins something
    // (ROOT), BORE puts it under (SLEEP), and both legends are paid double for
    // hitting a target in that state — Devour reaches any ROOTed card on the
    // board, Ambush Coil doubles into anything asleep.
    cards: [
      "leaf_stickviper", "leaf_oak", "leaf_python", "leaf_gecko", "leaf_hunter",
      "leaf_sumerose", "leaf_nightshade", "leaf_snapmaw", "leaf_season", "bore_cavedweller",
      "bore_thorny_ripper", "bore_old_timer", "bore_ankylosaur", "bore_rock", "bore_krysteel",
      "bore_the_coreborer", "bore_kobra", "bore_sling",
    ],
    spells: ["leaf_snare", "bore_stone_wall", "leaf_lushfield", "bore_shatterpoint", "leaf_bloodroot_surge"],
  },
  {
    id: "pre_skydream",
    name: "Skydream",
    note: "GALE + DAWN — drags you out of position, then lights up whatever is left standing.",
    premade: true,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    boardSize: 4,
    // Dreamcatcher + Lassos — the displacement deck. Both legends move you
    // somewhere you did not choose, and everything else is built to punish a
    // card standing in the wrong square.
    cards: [
      "gale_sirocco", "gale_duster", "gale_megair", "gale_whirlwolf", "gale_vaga",
      "gale_sway", "gale_griffith", "gale_dreamcatcher", "gale_bluejay", "dawn_beam",
      "dawn_shine", "dawn_stbern", "dawn_star", "dawn_oxin", "dawn_dawn",
      "dawn_supernova", "dawn_lassos", "dawn_aurelion",
    ],
    spells: ["gale_squall_line", "dawn_blazing_sun", "gale_vortex_strike", "dawn_dawns_judgment", "gale_tempest"],
  },
  {
    id: "pre_drowned_web",
    name: "Drowned Web",
    note: "AQUA + DUSK — pulls you under the surface and fills the water with spiders.",
    premade: true,
    tier: "mid",
    boardSize: 4,
    // Killer Whale + Aranea. The AQUA half drags things under; the DUSK half is
    // a genuine spider package — Spider, Widowbite, Sarachnid, and Aranea's
    // Monstrous Spider splitting into two more when it dies.
    cards: [
      "aqua_piranha", "aqua_icyninza", "aqua_arctik", "aqua_siphon", "aqua_blackice",
      "aqua_anos", "aqua_vaporem", "aqua_killerwhale", "aqua_glacius", "dusk_spider",
      "dusk_harve", "dusk_jackl", "dusk_widowbite", "dusk_zhunk", "dusk_sarachnid",
      "dusk_violet", "dusk_aranea", "dusk_destro",
    ],
    spells: ["aqua_frost_patch", "dusk_shadow_step", "aqua_ice_wall", "dusk_nightfall", "aqua_pressure_crush"],
  },
  // ── All four new decks are ON the ladder, one per rung, nothing displaced ──
  // Scrapyard -> easy · Drowned Web -> mid · Deeproot -> hard · Skydream -> elite.
  // Every rung holds FIVE now, and `startRun` shuffles before it slices
  // RUN_LENGTH, so a run is four fights drawn fresh from five: the same length
  // of run with a different fifth of the rung each time.
  //
  // Three bounded relaxations were needed, because a fifth deck is what makes
  // them necessary. Each keeps the property and gives up only the absolute:
  //
  //   ZERO SHARED CARDS -> at most 20% pairwise. The rule guards against decks
  //   "sharing half their list"; the sixteen originals still share nothing and
  //   the newcomers top out at 3/18 and 6/30.
  //
  //   EASY FIELDS NO FRONT LINE -> its four originals still field none, and at
  //   most ONE deck may carry one wall card. Scrapyard exists to show off
  //   Burnout, which is a Tank; every other wall slot was traded out.
  //
  //   ELITE'S EIGHT-ELEMENT TOUR -> coverage capped at two decks per element.
  //   Ten slots for eight elements means GALE and DAWN double, but nothing
  //   drops off the rung, which is what the tour was protecting.
  //
  // Two decks were retuned to their rung's PLAN, not just its band: Scrapyard
  // shed its front line and its Ranged density (on easy it would otherwise have
  // squeezed hard's required +0.1 reach margin to 0.01), and Deeproot was made
  // cheaper so hard still out-cheaps mid.
  //
  // Measured, 48 matches per deck against the eight cores (new / incumbents):
  //   4x4  easy 27.1 / 12.5-31.3 · mid 29.2 / 22.9-58.3
  //        hard 60.4 / 39.6-68.8 · elite 58.3 / 54.2-72.9
  //   5x5  easy 25.0 / 16.7-33.3 · mid 58.3 / 31.3-64.6
  //        hard 54.2 / 60.4-72.9 · elite 47.9 / 39.6-79.2
  //
  // AND 48 MATCHES CARRIES +-14 POINTS at 95%, which is most of a rung. Read
  // these as "lands in the right band", not as a ranking: Deeproot's 54.2 on
  // 5x5 is the only figure nominally outside its rung and it is under half the
  // noise band below the floor. Chasing it would be tuning on a coin flip.
  {
    id: "pre_sapling_creek",
    name: "Sapling Creek",
    note: "LEAF + AQUA — a wall of bodies with no wall. Nothing holds a square and nothing heals.",
    premade: true,
    boardSize: 4,
    tier: "easy",
    cards: [
      "leaf_nettle", "leaf_leaf", "leaf_citra", "leaf_birch", "leaf_dande",
      "leaf_guardian", "leaf_splint", "leaf_rubyo", "leaf_thorn", "aqua_bahari",
      "aqua_rain", "aqua_anos", "aqua_blub", "aqua_bulletshrimp", "aqua_krakler",
      "aqua_tide", "aqua_sapphire", "aqua_blackbeard",
    ],
    spells: ["leaf_sprout", "aqua_frost_patch", "leaf_snare", "aqua_ice_wall", "leaf_groves_blessing"],
  },
  {
    id: "pre_dust_patrol",
    name: "Dust Patrol",
    note: "BORE + GALE — slow out of the gate and stuck in the front rank. Outlast it.",
    premade: true,
    boardSize: 4,
    tier: "easy",
    cards: [
      "bore_cosmic", "bore_sling", "bore_valcana", "bore_score", "bore_crock",
      "bore_warthog", "bore_sheish", "bore_obsidi", "bore_bolder", "gale_hawk",
      "gale_rayfen", "gale_gastly", "gale_tumbleweed", "gale_luna", "gale_wailverine",
      "gale_omega", "gale_wolfbane", "gale_klipso",
    ],
    spells: ["bore_pebble_toss", "gale_downdraft", "bore_bulwark", "gale_squall_line", "bore_fortify"],
  },
  {
    id: "pre_ember_wake",
    name: "Ember Wake",
    note: "PYRO + DUSK — hits hard and dies fast. No front line to hit through and no one to patch it.",
    premade: true,
    boardSize: 4,
    tier: "easy",
    cards: [
      "pyro_florence", "pyro_taper", "pyro_dynomight", "pyro_firefly", "pyro_ash_boar",
      "pyro_firebird", "pyro_sseerr", "pyro_fenrir", "pyro_woof", "dusk_skrow",
      "dusk_ravven", "dusk_crow", "dusk_vamp", "dusk_silkstalker", "dusk_reaper",
      "dusk_brute", "dusk_wedded_wraith", "dusk_sarachnid",
    ],
    spells: ["pyro_spark", "dusk_bone_snare", "pyro_flare_push", "dusk_veil_of_shadows", "pyro_ashfall"],
  },
  {
    id: "pre_static_shallows",
    name: "Static Shallows",
    note: "BOLT + DAWN — a pile of bodies with no plan behind them.",
    premade: true,
    boardSize: 4,
    tier: "easy",
    cards: [
      "bolt_stingray", "bolt_drshock", "bolt_general", "bolt_keeper", "bolt_striik",
      "bolt_storm", "bolt_thundercat", "bolt_voltcher", "bolt_thunder", "dawn_clipsey",
      "dawn_kosmos", "dawn_flash", "dawn_glime", "dawn_golde", "dawn_musk_ox",
      "dawn_radiance", "dawn_drakonbane", "dawn_meridian",
    ],
    spells: ["bolt_zap", "dawn_cleansing_light", "bolt_rewire", "dawn_radiant_barrier", "bolt_power_rebate"],
  },
  {
    id: "pre_tidal_gate",
    name: "Tidal Gate",
    note: "AQUA + DAWN — a front line, a healer behind it, and enough early bodies to keep pace.",
    premade: true,
    boardSize: 4,
    tier: "mid",
    cards: [
      "aqua_kinguin", "aqua_polarking", "aqua_misty", "aqua_buccaneers", "aqua_bahari",
      "aqua_octoirate", "aqua_rain", "aqua_sapphire", "aqua_magalogoon", "dawn_reflection",
      "dawn_commander", "dawn_sphere", "dawn_flash", "dawn_glime", "dawn_lazor",
      "dawn_musk_ox", "dawn_drakonbane", "dawn_equestrian",
    ],
    spells: ["aqua_frost_patch", "dawn_grace", "aqua_ice_wall", "dawn_blazing_sun", "aqua_pressure_crush"],
  },
  {
    id: "pre_emberforge",
    name: "Emberforge",
    note: "PYRO + BORE — a wall that does not move, with burn coming over the top of it.",
    premade: true,
    boardSize: 4,
    tier: "mid",
    cards: [
      "pyro_bbq", "pyro_tiki", "pyro_magmadon", "pyro_canister", "pyro_aftermath",
      "pyro_flamehound", "pyro_wick", "pyro_firefly", "pyro_fenrir", "bore_hillbilly",
      "bore_armadillo", "bore_monger", "bore_the_coreborer", "bore_gemaga", "bore_crock",
      "bore_thorny_ripper", "bore_rollo", "bore_sheish",
    ],
    spells: ["pyro_ember_trap", "bore_bulwark", "pyro_firewall", "bore_bedrock", "pyro_meltdown"],
  },
  {
    id: "pre_thornwind",
    name: "Thornwind",
    note: "LEAF + GALE — trades on contact and keeps a healer behind the trade.",
    premade: true,
    boardSize: 4,
    tier: "mid",
    cards: [
      "leaf_oak", "leaf_lumberjack", "leaf_weeds", "leaf_elderroot", "leaf_nettle",
      "leaf_dartfrog", "leaf_rubyo", "leaf_trinezer", "leaf_python", "gale_sirocco",
      "gale_vvulture", "gale_gastly", "gale_tumbleweed", "gale_buf", "gale_wailverine",
      "gale_eagon", "gale_tempest", "gale_stormfang",
    ],
    spells: ["leaf_thorn_patch", "gale_tailwind", "leaf_bramble_wall", "gale_jetstream", "leaf_withering_grasp"],
  },
  {
    id: "pre_nightcircuit",
    name: "Nightcircuit",
    note: "DUSK + BOLT — status on your front rank while shooters take the squares.",
    premade: true,
    boardSize: 4,
    tier: "mid",
    cards: [
      "dusk_zombie_husk", "dusk_rip", "dusk_doom", "dusk_haunt", "dusk_harve",
      "dusk_skulldrake", "dusk_ghastly", "dusk_ravven", "dusk_brute", "bolt_junker",
      "bolt_kore", "bolt_keeper", "bolt_twotales", "bolt_scrapper", "bolt_zagphu",
      "bolt_voltcher", "bolt_voltogon", "bolt_jolt",
    ],
    spells: ["dusk_bone_snare", "bolt_rewire", "dusk_veil_of_shadows", "bolt_power_grid", "dusk_phantom_spikes"],
  },
  {
    id: "pre_solar_crown",
    name: "Solar Crown",
    note: "DAWN + PYRO — floods the board on round one, heals it, and shoots over the top.",
    premade: true,
    boardSize: 4,
    tier: "hard",
    cards: [
      "dawn_reflection", "dawn_veil", "dawn_commander", "dawn_able", "dawn_amble",
      "dawn_solstice", "dawn_beam", "dawn_shine", "dawn_aurora", "pyro_heatsink_golem",
      "pyro_canister", "pyro_florence", "pyro_sol", "pyro_sparky", "pyro_ember_scorpion",
      "pyro_woof", "pyro_pyrogon", "pyro_infernus_rex",
    ],
    spells: ["dawn_grace", "pyro_firewall", "dawn_blazing_sun", "pyro_meltdown", "dawn_dawns_judgment"],
  },
  {
    id: "pre_titanfall",
    name: "Titanfall",
    note: "BORE + BOLT — cheap armour everywhere and shooters behind it. It takes squares first.",
    premade: true,
    boardSize: 4,
    tier: "hard",
    cards: [
      "bore_hillbilly", "bore_ankylosaur", "bore_monger", "bore_cavedweller", "bore_ufo",
      "bore_diam", "bore_deepest", "bore_cosmic", "bore_sandman", "bolt_junker",
      "bolt_keeper", "bolt_gigavolt", "bolt_rodd", "bolt_stingray", "bolt_webster",
      "bolt_zap", "bolt_elecdroid", "bolt_jolt",
    ],
    spells: ["bore_bulwark", "bolt_overload_field", "bore_bedrock", "bolt_lightning_storm", "bore_tremor"],
  },
  {
    id: "pre_black_tide",
    name: "Black Tide",
    note: "DUSK + LEAF — never stops deploying, never stops healing, never stops trading.",
    premade: true,
    boardSize: 4,
    tier: "hard",
    cards: [
      "dusk_zombie_husk", "dusk_zombination", "dusk_doom", "dusk_scarlett", "dusk_haunt",
      "dusk_pumpkin", "dusk_ravven", "dusk_skeleton_knight", "dusk_gravekeeper", "leaf_oak",
      "leaf_weeds", "leaf_nettle", "leaf_leaf", "leaf_snapmaw", "leaf_fallow",
      "leaf_stickers", "leaf_gecko", "leaf_trinezer",
    ],
    spells: ["dusk_shadow_step", "leaf_bramble_wall", "dusk_nightfall", "leaf_withering_grasp", "dusk_harvest"],
  },
  {
    id: "pre_maelstrom",
    name: "Maelstrom",
    note: "GALE + AQUA — freezes your opening and captures while you are still paying for it.",
    premade: true,
    boardSize: 4,
    tier: "hard",
    cards: [
      "gale_sirocco", "gale_windsor", "gale_vvulture", "gale_syt_bird", "gale_whirlwolf",
      "gale_fano", "gale_totem", "gale_skyforce", "gale_griffith", "aqua_kinguin",
      "aqua_polarbear", "aqua_polarking", "aqua_harp", "aqua_anglerfish", "aqua_rain",
      "aqua_bootlegger", "aqua_driftwraith", "aqua_kraken",
    ],
    spells: ["gale_tailwind", "aqua_ice_wall", "gale_jetstream", "aqua_pressure_crush", "gale_cyclone"],
  },
  // ───────────────────────── ELITE (standard board) ───────────────────────
  //
  // The 4x4 cut of the elite rung, one twin per large build: same name, same
  // note, same two elements, NINE cards a side instead of fifteen, and the five
  // cheapest of its eight spells.
  //
  // Elite shipped large-board only, which made it the one rung that broke the
  // both-boards symmetry every other premade keeps — the twin test needed it
  // named as an exception and `tiersFor` had a rung to hide. Both of those go
  // back to being ordinary now.
  //
  // The curve follows the shipped 4x4 HARD decks rather than the 5x5 lists
  // these came from: cheap-heavy with a pair of finishers, because a standard
  // board fight is shorter and a top-heavy 18 draws cards it cannot afford.
  // Same finding the Fill button rests on.
  {
    id: "pre_tombstone",
    name: "Tombstone",
    note: "DUSK + BORE — armour in front, the risen behind it, and it never runs out of bodies.",
    premade: true,
    boardSize: 4,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    cards: [
      "dusk_pumpkin", "dusk_zombie_husk", "dusk_vamp", "dusk_skeleton_knight", "dusk_jackl",
      "dusk_zombination", "dusk_tatterhand", "dusk_scar", "dusk_skullking", "bore_hillbilly",
      "bore_cavedweller", "bore_cosmic", "bore_rockgoblin", "bore_sling", "bore_ufo",
      "bore_steel", "bore_spinosaur", "bore_deepest",
    ],
    spells: ["dusk_veil_of_shadows", "bore_bedrock", "dusk_phantom_spikes", "bore_tremor", "dusk_endless_night"],
  },
  {
    id: "pre_chlorophyll",
    name: "Chlorophyll",
    note: "LEAF + DAWN — it out-heals what you can do to it, then out-reaches you.",
    premade: true,
    boardSize: 4,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    cards: [
      "leaf_stickviper", "leaf_nettle", "leaf_oak", "leaf_sticks", "leaf_walking_tree",
      "leaf_dartfrog", "leaf_thorn", "leaf_warden", "leaf_trinezer", "dawn_beam",
      "dawn_glime", "dawn_shine", "dawn_reflection", "dawn_musk_ox", "dawn_aurelion",
      "dawn_leo", "dawn_heir_tok", "dawn_equestrian",
    ],
    spells: ["leaf_bramble_wall", "dawn_blazing_sun", "leaf_withering_grasp", "dawn_dawns_judgment", "leaf_heart_of_the_forest"],
  },
  {
    id: "pre_blazing_cyclone",
    name: "Blazing Cyclone",
    note: "PYRO + GALE — the fastest rung on the ladder. It is across the board before you have paid for a wall.",
    premade: true,
    boardSize: 4,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    cards: [
      "pyro_bbq", "pyro_florence", "pyro_staph", "pyro_baboom", "pyro_flamehound",
      "pyro_aftermath", "pyro_sol", "pyro_pyrogon", "pyro_volcanon", "gale_sirocco",
      "gale_hawko", "gale_swillow", "gale_duster", "gale_tumbleweed", "gale_whirlwolf",
      "gale_goldspur", "gale_klipso", "gale_stormfang",
    ],
    spells: ["pyro_firewall", "gale_jetstream", "pyro_meltdown", "gale_cyclone", "pyro_volcanic_eruption"],
  },
  {
    id: "pre_thunderstorm",
    name: "Thunderstorm",
    note: "AQUA + BOLT — fat cheap bodies all the way up, and it never has a turn it cannot use.",
    premade: true,
    boardSize: 4,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    cards: [
      "aqua_blub", "aqua_misty", "aqua_buccaneers", "aqua_bulletshrimp", "aqua_harp",
      "aqua_rain", "aqua_magalogoon", "aqua_driftwraith", "aqua_hydrogon", "bolt_junker",
      "bolt_rodd", "bolt_zipp", "bolt_staticcloud", "bolt_scrapper", "bolt_buzz",
      "bolt_stormcaller", "bolt_keeper", "bolt_velvolt_knight",
    ],
    spells: ["aqua_ice_wall", "bolt_power_grid", "aqua_pressure_crush", "bolt_system_override", "aqua_tsunami"],
  },
  // ── THREE-ELEMENT LADDER DECKS ──────────────────────────────────────────
  // One per rung, each built to its rung's PLAN rather than merely labelled
  // with it: easy fields no Tank, no Support and no Mythic; mid and hard carry
  // a real comp; hard is the densest ranged line of the four, because reach is
  // the axis that separates that rung and nothing else.
  //
  // WHICH TRIO SITS WHERE WAS FORCED, not chosen. Elite caps each element at
  // two decks and GALE and DAWN were already at two, so Deep Shade is the only
  // trio that can join it. Easy is the tightest rung — no Tank, no Support, no
  // Mythic on top of the five decks already there — and its melee pool is
  // nearly exhausted in every element, which is why the easy build runs a high
  // reach for its rung and the ladder's reach ordering still had to be checked
  // by hand before this shipped.
  //
  // Split 6/6/6 on the standard board and 10/10/10 on the large one.
  {
    id: "pre_verdant_tide",
    name: "Verdant Tide",
    note: "LEAF + AQUA + DAWN — green, shallow and quick, with nothing to hide behind.",
    tier: "easy",
    // EASY, and built to the rung rather than filed under it: no Tank, no Support,
    // no Mythic. Its reach is HIGH for this rung and that was forced, not chosen —
    // the five decks already here have taken nearly every melee non-Tank card in
    // these three elements, so a fresh build has little else to be made of. The
    // rung's average still clears hard's by the margin the ladder test demands.
    premade: true,
    boardSize: 4,
    cards: [
      "leaf_stickviper", "leaf_dartfrog", "leaf_darth", "leaf_stickers", "leaf_sticks",
      "leaf_sumerose", "aqua_subcool", "aqua_spinefin", "aqua_cryo", "aqua_piranha",
      "aqua_bootlegger", "aqua_liquark", "dawn_beam", "dawn_star", "dawn_raya",
      "dawn_roy", "dawn_lazor", "dawn_ariel",
    ],
    spells: ["aqua_chill", "leaf_thorn_patch", "dawn_grace", "aqua_ice_wall", "leaf_groves_blessing"],
  },
  {
    id: "pre_stormfront",
    name: "Stormfront",
    note: "PYRO + BOLT + GALE — speed and burst, with just enough shell to survive it.",
    tier: "mid",
    // MID. Three elements that all want the same thing, plus the comp this rung
    // demands: it is the first rung where a deck has to still be standing on
    // round ten, and the shell is what buys that.
    premade: true,
    boardSize: 4,
    cards: [
      "pyro_staph", "pyro_baboom", "pyro_slag_tortoise", "pyro_scorch", "pyro_ingit",
      "pyro_firebird", "bolt_zap", "bolt_drshock", "bolt_static", "bolt_surge",
      "bolt_electricel", "bolt_thundercat", "gale_skyforce", "gale_duster", "gale_whirlwolf",
      "gale_wista", "gale_stormhide_bison", "gale_guan",
    ],
    spells: ["bolt_recon_ping", "pyro_flare_push", "gale_squall_line", "bolt_power_grid", "pyro_meltdown"],
  },
  {
    id: "pre_eclipse_guard",
    name: "Eclipse Guard",
    note: "DAWN + DUSK + BOLT — light, shadow and the spark between, all of it at range.",
    tier: "hard",
    // HARD, and it is the RANGE that puts it there. Reach is the one axis that
    // separates this rung and nothing else, so this is the densest ranged line of
    // the four — DAWN and DUSK counter each other card-for-card and BOLT settles
    // the argument from three squares away.
    premade: true,
    boardSize: 4,
    cards: [
      "dawn_sparkle", "dawn_sphere", "dawn_stbern", "dawn_star", "dawn_aurelion",
      "dawn_lassos", "dusk_harve", "dusk_jackl", "dusk_vamp", "dusk_gool",
      "dusk_scar", "dusk_skulldrake", "bolt_zipp", "bolt_drshock", "bolt_ning",
      "bolt_jack_arc", "bolt_elecdroid", "bolt_jellyfish",
    ],
    spells: ["dusk_shadow_step", "dawn_radiant_barrier", "bolt_power_grid", "dusk_phantom_spikes", "dawn_dawns_judgment"],
  },
  {
    id: "pre_deep_shade",
    name: "Deep Shade",
    note: "DUSK + BORE + AQUA — grind them down in the dark.",
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    // ELITE, and the only one of the four that COULD go there: the rung caps each
    // element at two decks and GALE and DAWN were already at two, so this trio is
    // the one that joins without pushing an element to three. It carries the
    // rung's shared scripted opening like the rest of them.
    premade: true,
    boardSize: 4,
    cards: [
      "dusk_crow", "dusk_harve", "dusk_scar", "dusk_zombination", "dusk_ravven",
      "dusk_spider", "bore_crock", "bore_clubber", "bore_armadillo", "bore_deepest",
      "bore_stone", "bore_diam", "aqua_subcool", "aqua_icyninza", "aqua_coralgolem",
      "aqua_hydrogon", "aqua_piranha", "aqua_polarking",
    ],
    spells: ["bore_stone_wall", "dusk_nightfall", "aqua_pressure_crush", "bore_tremor", "dusk_endless_night"],
  },
  // ── FIVE MORE ELITE DECKS (owner's call, 2026-09-28) ─────────────────────
  // Wildfire, Dead Current and Undertow are two-element builds; Four Winds runs
  // four elements and Prism all eight. The rung is ELEVEN decks now, which is
  // why the elite element cap went from two decks to three (Prism, which adds
  // one to every element, sits outside it).
  //
  // Measured the way the rung always has been — as the opponent seat, with the
  // elite opening, against every shipped premade on its board (180 matches a
  // deck). The existing six posted 45-78% on 4x4 and 48-92% on 5x5 in the same
  // harness; the new five land 66-83% and 71-84%.
  {
    id: "pre_wildfire",
    name: "Wildfire",
    note: "LEAF + PYRO — the forest and the fire it feeds: bodies up front, heavy burn over the top.",
    premade: true,
    boardSize: 4,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    // Three cheap cards a side and six from the top: the elite opening already
    // hands it its cheapest, so an all-cheap cut measured 6% and this one 73%.
    cards: [
      "leaf_birch", "leaf_stickviper", "leaf_weeds", "leaf_alpha", "leaf_sumerose",
      "leaf_citra", "leaf_splint", "leaf_elderroot", "leaf_oakgre", "pyro_ingit",
      "pyro_sparky", "pyro_staph", "pyro_scorch", "pyro_sol", "pyro_burnout",
      "pyro_dynomight", "pyro_infernus_rex", "pyro_nitro",
    ],
    spells: ["leaf_bramble_wall", "pyro_heatwave", "leaf_withering_grasp", "pyro_cataclysm", "leaf_heart_of_the_forest"],
  },
  {
    id: "pre_dead_current",
    name: "Dead Current",
    note: "BOLT + DUSK — the current never stops, and neither does what it kills.",
    premade: true,
    boardSize: 4,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    // Five cheap a side and four from the top — the cut that measured best (72%).
    cards: [
      "bolt_rodd", "bolt_stingray", "bolt_twotales", "bolt_zap", "bolt_drshock",
      "bolt_lytning", "bolt_keeper", "bolt_zoez", "bolt_elecdroid", "dusk_grafft",
      "dusk_spider", "dusk_vamp", "dusk_harve", "dusk_jackl", "dusk_ravven",
      "dusk_aranea", "dusk_nightfang", "dusk_shadowhorsemen",
    ],
    spells: ["bolt_overload_field", "dusk_nightfall", "bolt_lightning_storm", "dusk_harvest", "bolt_total_network_control"],
  },
  {
    id: "pre_undertow",
    name: "Undertow",
    note: "BORE + AQUA — stone under the tide. It takes a square and drags you onto it.",
    premade: true,
    boardSize: 4,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    cards: [
      "bore_bearocks", "bore_kcor", "bore_old_timer", "bore_prism", "bore_dunebuggy",
      "bore_rock", "bore_warthog", "bore_kobra", "bore_the_coreborer", "aqua_misty",
      "aqua_subcool", "aqua_arctik", "aqua_icyninza", "aqua_sonarping", "aqua_siren",
      "aqua_divebill", "aqua_phrost", "aqua_kraken",
    ],
    spells: ["bore_stone_wall", "aqua_downpour", "bore_shatterpoint", "aqua_maelstrom", "bore_mountains_fall"],
  },
  {
    id: "pre_four_winds",
    name: "Four Winds",
    note: "LEAF + GALE + DAWN + BOLT — four elements on one board, and an answer for whatever you bring.",
    premade: true,
    boardSize: 4,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    // FOUR ELEMENTS (owner's call): 5/5/4/4 here, 8/8/7/7 on the large board — as even
    // as eighteen and thirty allow.
    cards: [
      "leaf_monkey", "leaf_stickers", "leaf_forestdeer", "leaf_fallona", "leaf_season",
      "gale_gastly", "gale_skyforce", "gale_toxhawk", "gale_klipso", "gale_griffith",
      "dawn_flash", "dawn_ballista", "dawn_riflemen", "dawn_supernova", "bolt_electricel",
      "bolt_hacker", "bolt_shock", "bolt_voltogon",
    ],
    spells: ["leaf_bramble_wall", "bolt_power_grid", "dawn_judgment", "gale_cyclone", "leaf_heart_of_the_forest"],
  },
  {
    id: "pre_prism",
    name: "Prism",
    note: "Every element at once — one or two of each, and no weak side to aim at.",
    premade: true,
    boardSize: 4,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    // ALL EIGHT ELEMENTS (owner's call): 3/3/2/2/2/2/2/2 here, 4/4/4/4/4/4/3/3 on the
    // large board. Divebill, Zap and Rodd are what made it an elite list —
    // 44% without them, 78% with. Top end held to the squad check's
    // four cards at cost 7+, the ceiling every other premade keeps.
    cards: [
      "pyro_canister", "pyro_burnout", "pyro_pyrodactyl", "gale_syt_bird", "gale_tempest",
      "gale_wolfbane", "leaf_efy", "leaf_snapmaw", "aqua_glacius", "aqua_divebill",
      "bore_rohojohn", "bore_spinosaur", "dusk_destro", "dusk_skullking", "dawn_sparkle",
      "dawn_imperator", "bolt_zap", "bolt_rodd",
    ],
    spells: ["bore_stone_wall", "aqua_downpour", "leaf_withering_grasp", "gale_cyclone", "pyro_volcanic_eruption"],
  },
];




/** The 5x5 builds, written out rather than derived.
 *
 *  These used to be `standard.cards ++ LARGE_EXTRAS[id]`, which kept the two
 *  formats honest at the cost of making them the same deck. They are not the
 *  same deck: synergy weighting — picking cards that set up and pay off each
 *  other's statuses — measured +5.5 on the small board and -5.9 on the large
 *  one over 528 games a cell, both real, and the coupling meant neither could
 *  be taken without the other. 4x4 is tight and short and rewards combos;
 *  5x5 is wide and long and rewards breadth.
 *
 *  The cost of writing them out is that a card changed in a 4x4 list no longer
 *  carries into its 5x5 twin. `premade-decks.test.ts` covers what the
 *  derivation used to guarantee for free: exact size, an even element split, a
 *  full book, real card ids, and one large build per standard one.
 *
 *  These lists are FROZEN from what the derivation produced, so decoupling
 *  moved nothing here — the only thing that changed is the 4x4 hard rung. */
const LARGE_DECKS: PremadeDeck[] = [
  {
    id: "pre_inferno_blitz_5",
    name: "Inferno Blitz",
    note: "PYRO + BOLT — fast burn and shock aggression.",
    premade: true,
    boardSize: 5,
    cards: [
      "bolt_zap", "bolt_jolt", "pyro_flamehound", "pyro_staph", "pyro_ash_boar",
      "bolt_jellyfish", "pyro_firebird", "bolt_lytning", "pyro_fenix", "pyro_sseerr",
      "bolt_thundercat", "bolt_thunder", "pyro_volcanon", "pyro_sarra", "bolt_shoksa",
      "pyro_pyrogon", "bolt_stingray", "bolt_drshock", "bolt_twotales", "bolt_kore",
      "bolt_buzz", "bolt_static", "bolt_webster", "pyro_smog_card", "pyro_bbq",
      "pyro_ingit", "pyro_spitfire", "pyro_fenrir", "bolt_junker", "pyro_sparky",
    ],
    spells: ["bolt_zap", "pyro_flare_push", "pyro_ember_trap", "bolt_overload_field", "bolt_lightning_storm", "pyro_ashfall", "bolt_power_grid", "pyro_cataclysm"],
  },
  {
    id: "pre_frostkeep_5",
    name: "Frostkeep",
    note: "AQUA + BORE — tanky control that grinds you out.",
    premade: true,
    boardSize: 5,
    cards: [
      "bore_hillbilly", "aqua_misty", "aqua_subcool", "aqua_kinguin", "aqua_octoirate",
      "aqua_owlette", "bore_shift", "aqua_blackbeard", "bore_monger", "aqua_polarbear",
      "bore_rhe", "bore_obsidi", "aqua_polarking", "bore_sandman", "aqua_tide",
      "aqua_anglerfish", "bore_rohojohn", "bore_krysteel", "bore_cavedweller", "bore_crock",
      "bore_clubber", "bore_smith", "bore_rockgoblin", "bore_rollo", "aqua_icyninza",
      "aqua_krakler", "aqua_bahari", "aqua_vaporem", "bore_kcor", "aqua_piranha",
    ],
    spells: ["aqua_chill", "aqua_frost_patch", "bore_stone_wall", "bore_shatterpoint", "aqua_maelstrom", "bore_bulwark", "aqua_dense_fog", "bore_bedrock"],
  },
  {
    id: "pre_radiant_host_5",
    name: "Radiant Host",
    note: "DAWN + LEAF — heals and buffs behind a wall of bodies.",
    premade: true,
    boardSize: 5,
    cards: [
      "dawn_beam", "leaf_splint", "leaf_leaf", "dawn_drakonbane", "dawn_amble",
      "leaf_dartfrog", "dawn_solara", "leaf_sprinu", "leaf_citra", "dawn_solstice",
      "leaf_sumerose", "dawn_clipsey", "leaf_elderroot", "dawn_aurelion", "leaf_fallow",
      "dawn_imperator", "leaf_fallona", "dawn_star", "dawn_sphere", "dawn_glime",
      "dawn_musk_ox", "dawn_lazor", "dawn_veil", "leaf_stickviper", "leaf_cactus",
      "leaf_greegon", "leaf_alpha", "leaf_squanch", "dawn_flash", "leaf_nettle",
    ],
    spells: ["leaf_sprout", "dawn_cleansing_light", "leaf_bramble_wall", "leaf_groves_blessing", "dawn_solar_flare", "dawn_grace", "dawn_blazing_sun", "dawn_judgment"],
  },
  {
    id: "pre_nightfall_5",
    name: "Nightfall",
    note: "DUSK + GALE — evasive assassins that hit and vanish.",
    premade: true,
    boardSize: 5,
    cards: [
      "gale_sirocco", "gale_luna", "gale_tumbleweed", "gale_hawk", "dusk_reaper",
      "gale_vaga", "dusk_skulldrake", "gale_klouy", "dusk_ghastly", "dusk_haunt",
      "dusk_wedded_wraith", "gale_wolfbane", "dusk_ravven", "gale_omega", "dusk_nightfang",
      "dusk_shadowhorsemen", "gale_masala", "dusk_gravekeeper", "gale_skyforce", "gale_toxhawk",
      "gale_whirlwolf", "gale_hawko", "gale_guan", "dusk_vamp", "dusk_spider",
      "dusk_skeleton_knight", "dusk_gool", "dusk_scarlett", "gale_syt_bird", "dusk_pumpkin",
    ],
    spells: ["gale_gust", "dusk_chill_touch", "dusk_bone_snare", "gale_squall_line", "dusk_wake_of_the_dead", "dusk_shadow_step", "dusk_nightfall", "gale_vortex_strike"],
  },
  {
    id: "pre_tempest_5",
    name: "Tempest",
    note: "AQUA + GALE + BOLT — three-element lockdown.",
    premade: true,
    boardSize: 5,
    cards: [
      "aqua_subcool", "aqua_kinguin", "gale_tumbleweed", "aqua_octoirate", "gale_vaga",
      "gale_angale", "bolt_zagphu", "bolt_lytning", "aqua_cryo", "gale_masala",
      "bolt_thundercat", "bolt_sentry", "bolt_striik", "gale_wista", "bolt_general",
      "aqua_polarking", "gale_klipso", "aqua_kraken", "aqua_misty", "aqua_icyninza",
      "aqua_bahari", "aqua_vaporem", "gale_toxhawk", "gale_whirlwolf", "gale_hawko",
      "bolt_twotales", "bolt_static", "bolt_kore", "gale_skyforce", "bolt_zap",
    ],
    spells: ["aqua_chill", "aqua_frost_patch", "gale_gust", "bolt_overload_field", "bolt_lightning_storm", "gale_downdraft", "aqua_dense_fog", "gale_jetstream"],
  },
  {
    id: "pre_blight_5",
    name: "Blight",
    note: "LEAF + PYRO + DUSK — three-element attrition.",
    premade: true,
    boardSize: 5,
    cards: [
      "leaf_stickviper", "pyro_staph", "dusk_silkstalker", "leaf_dartfrog", "pyro_scully",
      "dusk_reaper", "leaf_greegon", "pyro_spitfire", "dusk_ghastly", "leaf_citra",
      "pyro_firebird", "dusk_haunt", "leaf_sumerose", "pyro_fenrir", "dusk_wedded_wraith",
      "leaf_elderroot", "pyro_magmaw", "dusk_nightfang", "leaf_cactus", "leaf_alpha",
      "leaf_nettle", "pyro_bbq", "pyro_smog_card", "pyro_sparky", "dusk_spider",
      "dusk_gool", "dusk_scarlett", "dusk_skeleton_knight", "leaf_birch", "pyro_ingit",
    ],
    spells: ["pyro_ember_trap", "dusk_chill_touch", "dusk_bone_snare", "dusk_wake_of_the_dead", "leaf_bramble_wall", "leaf_thorn_patch", "pyro_ashfall", "dusk_grave_pit"],
  },
  {
    id: "pre_scrapyard_reactor_5",
    name: "Scrapyard Reactor",
    note: "BOLT + PYRO — machines that punish contact. Everything you touch bites back.",
    premade: true,
    tier: "easy",
    boardSize: 5,
    // The large cut trades none of that — it just has room for the second
    // rank of machines, and for Voltogon and Magmadon behind them.
    cards: [
      "bolt_zap", "bolt_twotales", "bolt_electricel", "bolt_scrapper", "bolt_zagphu",
      "bolt_webster", "bolt_storm", "bolt_thundercat", "bolt_voltcher", "bolt_sentry",
      "bolt_lytning", "bolt_buzzard", "bolt_zoez", "bolt_havoc", "bolt_thunder",
      "pyro_ingit", "pyro_sparky", "pyro_baboom", "pyro_firecrack", "pyro_ember_scorpion",
      "pyro_ash_boar", "pyro_wick", "pyro_firebird", "pyro_fenix", "pyro_sarra",
      "pyro_scully", "pyro_firefly", "pyro_fenrir", "pyro_burnout", "pyro_spitfire",
    ],
    spells: ["pyro_spark", "bolt_zap", "pyro_ember_trap", "bolt_recon_ping", "pyro_flare_push", "bolt_rewire", "pyro_firewall", "bolt_power_rebate"],
  },
  {
    id: "pre_deeproot_ambush_5",
    name: "Deeproot Ambush",
    note: "LEAF + BORE — roots you to the spot, then bites what can no longer move.",
    premade: true,
    tier: "hard",
    boardSize: 5,
    // Thirty cards is where the lock actually closes: more roots, more bodies
    // to hold the line while they take hold, and Warden behind it.
    cards: [
      "leaf_stickviper", "leaf_weeds", "leaf_oak", "leaf_python", "leaf_sticks",
      "leaf_gecko", "leaf_hunter", "leaf_walking_tree", "leaf_sumerose", "leaf_darth",
      "leaf_citra", "leaf_elderroot", "leaf_snapmaw", "leaf_season", "leaf_leaf",
      "bore_cavedweller", "bore_iron", "bore_thorny_ripper", "bore_old_timer", "bore_rockgoblin",
      "bore_ankylosaur", "bore_rock", "bore_stone", "bore_krysteel", "bore_rhe",
      "bore_the_coreborer", "bore_deepest", "bore_diam", "bore_kobra", "bore_bastion",
    ],
    spells: ["bore_sand_trap", "leaf_snare", "bore_stone_wall", "leaf_groves_blessing", "bore_bedrock", "leaf_withering_grasp", "bore_landslide", "leaf_bloodroot_surge"],
  },
  {
    id: "pre_skydream_5",
    name: "Skydream",
    note: "GALE + DAWN — drags you out of position, then lights up whatever is left standing.",
    premade: true,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    boardSize: 5,
    // On the big board displacement is worth more, because there is further to
    // be moved and longer to spend getting back.
    cards: [
      "gale_sirocco", "gale_hawko", "gale_duster", "gale_megair", "gale_breeze",
      "gale_whirlwolf", "gale_windsor", "gale_klouy", "gale_vaga", "gale_sway",
      "gale_masala", "gale_kloud", "gale_totem", "gale_dreamcatcher", "gale_bluejay",
      "dawn_beam", "dawn_roy", "dawn_shine", "dawn_stbern", "dawn_glime",
      "dawn_star", "dawn_oxin", "dawn_goldeneagle", "dawn_solstice", "dawn_kosmos",
      "dawn_aurora", "dawn_supernova", "dawn_imperator", "dawn_lassos", "dawn_aurelion",
    ],
    spells: ["dawn_grace", "gale_squall_line", "dawn_dawns_grace", "gale_jetstream", "dawn_judgment", "gale_gale_force", "dawn_dawns_judgment", "gale_tempest"],
  },
  {
    id: "pre_drowned_web_5",
    name: "Drowned Web",
    note: "AQUA + DUSK — pulls you under the surface and fills the water with spiders.",
    premade: true,
    tier: "mid",
    boardSize: 5,
    // More water and more web. Glacius and Nightfang cap it, and the swarm has
    // the squares to actually spread across.
    cards: [
      "aqua_piranha", "aqua_subcool", "aqua_icyninza", "aqua_arctik", "aqua_harp",
      "aqua_siphon", "aqua_blackice", "aqua_icynin", "aqua_anos", "aqua_cryo",
      "aqua_vaporem", "aqua_icewall", "aqua_driftwraith", "aqua_killerwhale", "aqua_glacius",
      "dusk_spider", "dusk_pumpkin", "dusk_harve", "dusk_jackl", "dusk_doom",
      "dusk_widowbite", "dusk_zhunk", "dusk_hix", "dusk_sarachnid", "dusk_ghastly",
      "dusk_violet", "dusk_ender", "dusk_aranea", "dusk_destro", "dusk_nightfang",
    ],
    spells: ["dusk_chill_touch", "aqua_frost_patch", "dusk_shadow_step", "aqua_ice_wall", "dusk_veil_of_shadows", "aqua_dense_fog", "dusk_nightfall", "aqua_pressure_crush"],
  },
  {
    id: "pre_sapling_creek_5",
    name: "Sapling Creek",
    note: "LEAF + AQUA — a wall of bodies with no wall. Nothing holds a square and nothing heals.",
    premade: true,
    boardSize: 5,
    tier: "easy",
    cards: [
      "leaf_nettle", "leaf_leaf", "leaf_citra", "leaf_birch", "leaf_dande",
      "leaf_guardian", "leaf_splint", "leaf_rubyo", "leaf_thorn", "aqua_bahari",
      "aqua_rain", "aqua_surferdude", "aqua_blub", "aqua_bulletshrimp", "aqua_krakler",
      "aqua_tide", "aqua_sapphire", "aqua_magalogoon", "leaf_stickviper", "leaf_fallow",
      "leaf_alpha", "leaf_gecko", "leaf_sumerose", "leaf_efy", "aqua_blackbeard",
      "aqua_anos", "aqua_bootlegger", "aqua_icynin", "aqua_liquark", "aqua_driftwraith",
    ],
    spells: ["aqua_chill", "leaf_sprout", "aqua_frost_patch", "leaf_thorn_patch", "aqua_steam_vent", "leaf_snare", "aqua_ice_wall", "leaf_groves_blessing"],
  },
  {
    id: "pre_dust_patrol_5",
    name: "Dust Patrol",
    note: "BORE + GALE — slow out of the gate and stuck in the front rank. Outlast it.",
    premade: true,
    boardSize: 5,
    tier: "easy",
    cards: [
      "bore_cosmic", "bore_sling", "bore_valcana", "bore_krysteel", "bore_crock",
      "bore_warthog", "bore_sheish", "bore_obsidi", "bore_rhino", "gale_hawk",
      "gale_rayfen", "gale_gastly", "gale_tumbleweed", "gale_luna", "gale_wailverine",
      "gale_omega", "gale_angale", "gale_klipso", "bore_kcor", "bore_rohojohn",
      "bore_rock", "bore_rollo", "bore_bolder", "bore_prism", "gale_masala",
      "gale_duster", "gale_buf", "gale_vaga", "gale_wolfbane", "gale_tempest",
    ],
    spells: ["gale_gust", "bore_pebble_toss", "gale_downdraft", "bore_sand_trap", "gale_tailwind", "bore_bulwark", "gale_squall_line", "bore_fortify"],
  },
  {
    id: "pre_ember_wake_5",
    name: "Ember Wake",
    note: "PYRO + DUSK — hits hard and dies fast. No front line to hit through and no one to patch it.",
    premade: true,
    boardSize: 5,
    tier: "easy",
    cards: [
      "pyro_florence", "pyro_taper", "pyro_dynomight", "pyro_scully", "pyro_ash_boar",
      "pyro_firebird", "pyro_sseerr", "pyro_fenrir", "pyro_pyrodactyl", "dusk_skrow",
      "dusk_ravven", "dusk_crow", "dusk_vamp", "dusk_silkstalker", "dusk_reaper",
      "dusk_brute", "dusk_plaguecrow", "dusk_prestige", "pyro_flamehound", "pyro_firefly",
      "pyro_sol", "pyro_ember_scorpion", "pyro_woof", "pyro_magmaw", "dusk_ender",
      "dusk_wedded_wraith", "dusk_spider", "dusk_widowbite", "dusk_sarachnid", "dusk_ghastly",
    ],
    spells: ["dusk_chill_touch", "pyro_spark", "dusk_bone_snare", "pyro_ember_trap", "dusk_shadow_step", "pyro_flare_push", "dusk_veil_of_shadows", "pyro_ashfall"],
  },
  {
    id: "pre_static_shallows_5",
    name: "Static Shallows",
    note: "BOLT + DAWN — a pile of bodies with no plan behind them.",
    premade: true,
    boardSize: 5,
    tier: "easy",
    cards: [
      "bolt_stingray", "bolt_drshock", "bolt_general", "bolt_keeper", "bolt_stormcaller",
      "bolt_storm", "bolt_thundercat", "bolt_voltcher", "bolt_voltogon", "dawn_clipsey",
      "dawn_raya", "dawn_flash", "dawn_glime", "dawn_golde", "dawn_musk_ox",
      "dawn_radiance", "dawn_drakonbane", "dawn_meridian", "bolt_zipp", "bolt_striik",
      "bolt_thunder", "bolt_shock", "bolt_zagphu", "bolt_lytning", "dawn_sircrest",
      "dawn_ty", "dawn_roy", "dawn_lazor", "dawn_ariel", "dawn_sunspot",
    ],
    spells: ["dawn_sunbeam", "bolt_zap", "dawn_cleansing_light", "bolt_recon_ping", "dawn_grace", "bolt_rewire", "dawn_radiant_barrier", "bolt_power_rebate"],
  },
  {
    id: "pre_tidal_gate_5",
    name: "Tidal Gate",
    note: "AQUA + DAWN — a front line, a healer behind it, and enough early bodies to keep pace.",
    premade: true,
    boardSize: 5,
    tier: "mid",
    cards: [
      "aqua_kinguin", "aqua_polarking", "aqua_misty", "aqua_buccaneers", "aqua_bahari",
      "aqua_octoirate", "aqua_rain", "aqua_sapphire", "aqua_magalogoon", "dawn_reflection",
      "dawn_commander", "dawn_sphere", "dawn_flash", "dawn_glime", "dawn_lazor",
      "dawn_musk_ox", "dawn_drakonbane", "dawn_equestrian", "aqua_coralgolem", "aqua_polarbear",
      "aqua_harp", "aqua_subcool", "aqua_cryo", "aqua_driftwraith", "dawn_veil",
      "dawn_warphant", "dawn_roy", "dawn_golde", "dawn_radiance", "dawn_heir_tok",
    ],
    spells: ["dawn_sunbeam", "aqua_frost_patch", "dawn_grace", "aqua_ice_wall", "dawn_radiant_barrier", "aqua_dense_fog", "dawn_blazing_sun", "aqua_pressure_crush"],
  },
  {
    id: "pre_emberforge_5",
    name: "Emberforge",
    note: "PYRO + BORE — a wall that does not move, with burn coming over the top of it.",
    premade: true,
    boardSize: 5,
    tier: "mid",
    cards: [
      "pyro_bbq", "pyro_tiki", "pyro_magmadon", "pyro_canister", "pyro_aftermath",
      "pyro_flamehound", "pyro_wick", "pyro_firefly", "pyro_fenrir", "bore_hillbilly",
      "bore_armadillo", "bore_monger", "bore_the_coreborer", "bore_gemaga", "bore_crock",
      "bore_thorny_ripper", "bore_rollo", "bore_sheish", "pyro_heatsink_golem", "pyro_twins",
      "pyro_smog_card", "pyro_scorch", "pyro_scully", "pyro_sarra", "bore_rockgoblin",
      "bore_bearocks", "bore_clubber", "bore_warthog", "bore_obsidi", "bore_prism",
    ],
    spells: ["bore_pebble_toss", "pyro_ember_trap", "bore_bulwark", "pyro_firewall", "bore_stone_wall", "pyro_ashfall", "bore_bedrock", "pyro_meltdown"],
  },
  {
    id: "pre_thornwind_5",
    name: "Thornwind",
    note: "LEAF + GALE — trades on contact and keeps a healer behind the trade.",
    premade: true,
    boardSize: 5,
    tier: "mid",
    cards: [
      "leaf_oak", "leaf_lumberjack", "leaf_weeds", "leaf_elderroot", "leaf_nettle",
      "leaf_dartfrog", "leaf_rubyo", "leaf_trinezer", "leaf_python", "gale_sirocco",
      "gale_vvulture", "gale_gastly", "gale_tumbleweed", "gale_buf", "gale_wailverine",
      "gale_eagon", "gale_tempest", "gale_stormfang", "leaf_sprinu", "leaf_whintey",
      "leaf_stickviper", "leaf_bark_bushmen", "leaf_efy", "leaf_thorn", "gale_stormhide_bison",
      "gale_guan", "gale_duster", "gale_luna", "gale_wolfbane", "gale_klipso",
    ],
    spells: ["gale_gust", "leaf_thorn_patch", "gale_tailwind", "leaf_bramble_wall", "gale_squall_line", "leaf_groves_blessing", "gale_jetstream", "leaf_withering_grasp"],
  },
  {
    id: "pre_nightcircuit_5",
    name: "Nightcircuit",
    note: "DUSK + BOLT — status on your front rank while shooters take the squares.",
    premade: true,
    boardSize: 5,
    tier: "mid",
    cards: [
      "dusk_zombie_husk", "dusk_rip", "dusk_doom", "dusk_haunt", "dusk_harve",
      "dusk_skulldrake", "dusk_ghastly", "dusk_ravven", "dusk_brute", "bolt_junker",
      "bolt_kore", "bolt_keeper", "bolt_twotales", "bolt_scrapper", "bolt_zagphu",
      "bolt_voltcher", "bolt_voltogon", "bolt_jolt", "dusk_gravekeeper", "dusk_spectra",
      "dusk_gool", "dusk_jackl", "dusk_ender", "dusk_skelider", "bolt_buzz",
      "bolt_stormcaller", "bolt_electricel", "bolt_storm", "bolt_thundercat", "bolt_zoez",
    ],
    spells: ["bolt_zap", "dusk_bone_snare", "bolt_rewire", "dusk_veil_of_shadows", "bolt_overload_field", "dusk_wake_of_the_dead", "bolt_power_grid", "dusk_phantom_spikes"],
  },
  {
    id: "pre_solar_crown_5",
    name: "Solar Crown",
    note: "DAWN + PYRO — floods the board on round one, heals it, and shoots over the top.",
    premade: true,
    boardSize: 5,
    tier: "hard",
    cards: [
      "dawn_reflection", "dawn_veil", "dawn_imperator", "dawn_able", "dawn_amble",
      "dawn_solstice", "dawn_beam", "dawn_shine", "dawn_aurora", "pyro_bbq",
      "pyro_magmadon", "pyro_canister", "pyro_flamehound", "pyro_firecrack", "pyro_ember_scorpion",
      "pyro_burnout", "pyro_infernus_rex", "pyro_heatsink_golem", "dawn_oxin", "dawn_equestrian",
      "dawn_stbern", "dawn_solara", "dawn_sparkle", "dawn_sphere", "pyro_tiki",
      "pyro_smog_card", "pyro_taper", "pyro_ash_boar", "pyro_volcanon", "pyro_magmaw",
    ],
    spells: ["pyro_ember_trap", "dawn_grace", "pyro_firewall", "dawn_dawns_grace", "pyro_heatwave", "dawn_judgment", "pyro_inferno_pit", "dawn_dawns_judgment"],
  },
  {
    id: "pre_titanfall_5",
    name: "Titanfall",
    note: "BORE + BOLT — cheap armour everywhere and shooters behind it. It takes squares first.",
    premade: true,
    boardSize: 5,
    tier: "hard",
    cards: [
      "bore_hillbilly", "bore_ankylosaur", "bore_armadillo", "bore_bastion", "bore_cavedweller",
      "bore_ufo", "bore_diam", "bore_cosmic", "bore_score", "bolt_jolt",
      "bolt_velvolt_knight", "bolt_rodd", "bolt_stingray", "bolt_ning", "bolt_zap",
      "bolt_storm", "bolt_zoez", "bolt_elecdroid", "bore_rockgoblin", "bore_monger",
      "bore_smith", "bore_lithara", "bore_old_timer", "bore_sling", "bolt_buzz",
      "bolt_surge", "bolt_zipp", "bolt_electricel", "bolt_keeper", "bolt_voltogon",
    ],
    spells: ["bolt_recon_ping", "bore_bulwark", "bolt_overload_field", "bore_fortify", "bolt_power_grid", "bore_shatterpoint", "bolt_full_reroute", "bore_tremor"],
  },
  {
    id: "pre_black_tide_5",
    name: "Black Tide",
    note: "DUSK + LEAF — never stops deploying, never stops healing, never stops trading.",
    premade: true,
    boardSize: 5,
    tier: "hard",
    cards: [
      "dusk_zombie_husk", "dusk_zhunk", "dusk_skullking", "dusk_doom", "dusk_scarlett",
      "dusk_tatterhand", "dusk_pumpkin", "dusk_ravven", "dusk_skeleton_knight", "leaf_oak",
      "leaf_greegon", "leaf_oakgre", "leaf_weeds", "leaf_nettle", "leaf_leaf",
      "leaf_hunter", "leaf_cactus", "leaf_efy", "dusk_gravekeeper", "dusk_zombination",
      "dusk_gool", "dusk_soul_wisp", "dusk_harve", "dusk_jackl", "leaf_python",
      "leaf_warden", "leaf_stickviper", "leaf_bark_bushmen", "leaf_guardian", "leaf_thorn",
    ],
    spells: ["leaf_thorn_patch", "dusk_shadow_step", "leaf_bramble_wall", "dusk_wake_of_the_dead", "leaf_lushfield", "dusk_phantom_spikes", "leaf_overgrowth", "dusk_harvest"],
  },
  {
    id: "pre_maelstrom_5",
    name: "Maelstrom",
    note: "GALE + AQUA — freezes your opening and captures while you are still paying for it.",
    premade: true,
    boardSize: 5,
    tier: "hard",
    cards: [
      "gale_sirocco", "gale_windsor", "gale_guan", "gale_galeon", "gale_syt_bird",
      "gale_whirlwolf", "gale_fano", "gale_totem", "gale_skyforce", "aqua_blackice",
      "aqua_polarking", "aqua_misty", "aqua_anglerfish", "aqua_subcool", "aqua_bootlegger",
      "aqua_tide", "aqua_driftwraith", "aqua_kraken", "gale_stormhide_bison", "gale_vvulture",
      "gale_breeze", "gale_dreamcatcher", "gale_swillow", "gale_toxhawk", "aqua_polarbear",
      "aqua_harp", "aqua_buccaneers", "aqua_bulletshrimp", "aqua_magalogoon", "aqua_hydrogon",
    ],
    spells: ["aqua_frost_patch", "gale_tailwind", "aqua_ice_wall", "gale_storm_front", "aqua_downpour", "gale_vortex_strike", "aqua_glacial_wave", "gale_cyclone"],
  },
  // ───────────────────────── ELITE (large board only) ─────────────────────
  //
  // Four two-element builds covering all eight elements exactly once, fifteen
  // cards each side. Imported from deck codes and kept AS BUILT — see
  // `scriptedOpening` for the measurements that say editing them makes them
  // worse, and for why the rung's difficulty is the opening rather than the
  // lists.
  {
    id: "pre_tombstone_5",
    name: "Tombstone",
    note: "DUSK + BORE — armour in front, the risen behind it, and it never runs out of bodies.",
    premade: true,
    boardSize: 5,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    cards: [
      "dusk_reaper", "dusk_haunt", "dusk_pumpkin", "bore_rockgoblin", "bore_bearocks",
      "bore_sandman", "bore_deepest", "bore_krysteel", "bore_score", "bore_rollo",
      "bore_hillbilly", "dusk_zhunk", "dusk_hoax", "dusk_hix", "dusk_tatterhand",
      "dusk_zombie_husk", "bore_cavedweller", "bore_cosmic", "bore_thorny_ripper", "bore_sling",
      "bore_spinosaur", "bore_sheish", "bore_ufo", "dusk_vamp", "dusk_skeleton_knight",
      "dusk_jackl", "dusk_gool", "dusk_zombination", "dusk_skullking", "dusk_skelider",
    ],
    spells: ["bore_bulwark", "dusk_veil_of_shadows", "bore_fortify", "dusk_nightfall", "bore_shatterpoint", "dusk_grave_pit", "bore_tremor", "dusk_endless_night"],
  },
  {
    id: "pre_chlorophyll_5",
    name: "Chlorophyll",
    note: "LEAF + DAWN — it out-heals what you can do to it, then out-reaches you.",
    premade: true,
    boardSize: 5,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    cards: [
      "leaf_walking_tree", "leaf_sakuroot", "leaf_warden", "dawn_glime", "dawn_beam",
      "dawn_shine", "dawn_musk_ox", "dawn_amble", "dawn_golde", "dawn_solara",
      "dawn_heir_tok", "dawn_leo", "dawn_equestrian", "dawn_aurora", "leaf_sumerose",
      "leaf_trinezer", "leaf_fallow", "leaf_nightshade", "leaf_oak", "leaf_stickviper",
      "leaf_thorn", "leaf_darth", "leaf_dartfrog", "leaf_sticks", "leaf_nettle",
      "dawn_veil", "dawn_commander", "dawn_ty", "leaf_sprinu", "dawn_reflection",
    ],
    spells: ["dawn_grace", "leaf_bramble_wall", "dawn_dawns_grace", "leaf_lushfield", "dawn_judgment", "leaf_overgrowth", "dawn_dawns_judgment", "leaf_heart_of_the_forest"],
  },
  {
    id: "pre_blazing_cyclone_5",
    name: "Blazing Cyclone",
    note: "PYRO + GALE — the fastest rung on the ladder. It is across the board before you have paid for a wall.",
    premade: true,
    boardSize: 5,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    cards: [
      "pyro_bbq", "pyro_florence", "pyro_staph", "pyro_baboom", "pyro_flamehound",
      "pyro_heatsink_golem", "pyro_firebird", "pyro_liza", "pyro_woof", "pyro_sarra",
      "pyro_fenix", "pyro_infernus_rex", "pyro_volcanon", "pyro_magmaw", "pyro_dynomight",
      "gale_sirocco", "gale_hawko", "gale_swillow", "gale_duster", "gale_stormhide_bison",
      "gale_tumbleweed", "gale_luna", "gale_wailverine", "gale_eagon", "gale_goldspur",
      "gale_galeon", "gale_griffith", "gale_stormfang", "gale_whirlwolf", "gale_totem",
    ],
    spells: ["gale_tailwind", "pyro_firewall", "gale_storm_front", "pyro_heatwave", "gale_vortex_strike", "pyro_inferno_pit", "gale_cyclone", "pyro_volcanic_eruption"],
  },
  {
    id: "pre_thunderstorm_5",
    name: "Thunderstorm",
    note: "AQUA + BOLT — fat cheap bodies all the way up, and it never has a turn it cannot use.",
    premade: true,
    boardSize: 5,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    cards: [
      "aqua_hydrogon", "aqua_siren", "aqua_magalogoon", "aqua_driftwraith", "aqua_rain",
      "aqua_blackbeard", "aqua_killerwhale", "aqua_liquark", "aqua_spinefin", "aqua_blub",
      "aqua_misty", "aqua_buccaneers", "aqua_bulletshrimp", "aqua_kinguin", "aqua_harp",
      "bolt_junker", "bolt_rodd", "bolt_zipp", "bolt_staticcloud", "bolt_scrapper",
      "bolt_ning", "bolt_buzzard", "bolt_striik", "bolt_surge", "bolt_keeper",
      "bolt_jack_arc", "bolt_velvolt_knight", "bolt_shock", "bolt_voltcher", "bolt_buzz",
    ],
    spells: ["bolt_rewire", "aqua_ice_wall", "bolt_power_rebate", "aqua_downpour", "bolt_lightning_storm", "aqua_glacial_wave", "bolt_system_override", "aqua_tsunami"],
  },
  // ── THREE-ELEMENT LADDER DECKS ──────────────────────────────────────────
  // One per rung, each built to its rung's PLAN rather than merely labelled
  // with it: easy fields no Tank, no Support and no Mythic; mid and hard carry
  // a real comp; hard is the densest ranged line of the four, because reach is
  // the axis that separates that rung and nothing else.
  //
  // WHICH TRIO SITS WHERE WAS FORCED, not chosen. Elite caps each element at
  // two decks and GALE and DAWN were already at two, so Deep Shade is the only
  // trio that can join it. Easy is the tightest rung — no Tank, no Support, no
  // Mythic on top of the five decks already there — and its melee pool is
  // nearly exhausted in every element, which is why the easy build runs a high
  // reach for its rung and the ladder's reach ordering still had to be checked
  // by hand before this shipped.
  //
  // Split 6/6/6 on the standard board and 10/10/10 on the large one.
  {
    id: "pre_verdant_tide_5",
    name: "Verdant Tide",
    note: "LEAF + AQUA + DAWN — green, shallow and quick, with nothing to hide behind.",
    tier: "easy",
    // EASY, and built to the rung rather than filed under it: no Tank, no Support,
    // no Mythic. Its reach is HIGH for this rung and that was forced, not chosen —
    // the five decks already here have taken nearly every melee non-Tank card in
    // these three elements, so a fresh build has little else to be made of. The
    // rung's average still clears hard's by the margin the ladder test demands.
    premade: true,
    boardSize: 5,
    cards: [
      "leaf_stickers", "leaf_cactus", "leaf_dartfrog", "leaf_hunter", "leaf_bark_bushmen",
      "leaf_fallona", "leaf_darth", "leaf_citra", "leaf_sticks", "leaf_stickviper",
      "aqua_subcool", "aqua_buccaneers", "aqua_spinefin", "aqua_octoirate", "aqua_anos",
      "aqua_cryo", "aqua_piranha", "aqua_blub", "aqua_bulletshrimp", "aqua_bootlegger",
      "dawn_beam", "dawn_sparkle", "dawn_star", "dawn_goldeneagle", "dawn_ty",
      "dawn_raya", "dawn_flash", "dawn_roy", "dawn_glime", "dawn_musk_ox",
    ],
    spells: ["aqua_chill", "leaf_sprout", "dawn_cleansing_light", "aqua_frost_patch", "leaf_snare", "dawn_grace", "aqua_ice_wall", "leaf_groves_blessing"],
  },
  {
    id: "pre_stormfront_5",
    name: "Stormfront",
    note: "PYRO + BOLT + GALE — speed and burst, with just enough shell to survive it.",
    tier: "mid",
    // MID. Three elements that all want the same thing, plus the comp this rung
    // demands: it is the first rung where a deck has to still be standing on
    // round ten, and the shell is what buys that.
    premade: true,
    boardSize: 5,
    cards: [
      "pyro_staph", "pyro_ingit", "pyro_florence", "pyro_firecrack", "pyro_slag_tortoise",
      "pyro_liza", "pyro_burnout", "pyro_sparky", "pyro_ash_boar", "pyro_sseerr",
      "bolt_zap", "bolt_stingray", "bolt_zipp", "bolt_ning", "bolt_static",
      "bolt_surge", "bolt_jack_arc", "bolt_elecdroid", "bolt_twotales", "bolt_junker",
      "gale_skyforce", "gale_hawko", "gale_swillow", "gale_megair", "gale_whirlwolf",
      "gale_fano", "gale_totem", "gale_windsor", "gale_vaga", "gale_omega",
    ],
    spells: ["bolt_zap", "pyro_ember_trap", "gale_tailwind", "bolt_overload_field", "pyro_firewall", "gale_storm_front", "bolt_power_grid", "pyro_meltdown"],
  },
  {
    id: "pre_eclipse_guard_5",
    name: "Eclipse Guard",
    note: "DAWN + DUSK + BOLT — light, shadow and the spark between, all of it at range.",
    tier: "hard",
    // HARD, and it is the RANGE that puts it there. Reach is the one axis that
    // separates this rung and nothing else, so this is the densest ranged line of
    // the four — DAWN and DUSK counter each other card-for-card and BOLT settles
    // the argument from three squares away.
    premade: true,
    boardSize: 5,
    cards: [
      "dawn_flash", "dawn_roy", "dawn_glime", "dawn_dawn", "dawn_aurelion",
      "dawn_commander", "dawn_star", "dawn_goldeneagle", "dawn_ty", "dawn_kosmos",
      "dusk_vamp", "dusk_crow", "dusk_spider", "dusk_spectra", "dusk_shadowhorsemen",
      "dusk_scar", "dusk_skulldrake", "dusk_hix", "dusk_ghastly", "dusk_plaguecrow",
      "bolt_drshock", "bolt_staticcloud", "bolt_twotales", "bolt_junker", "bolt_scrapper",
      "bolt_static", "bolt_webster", "bolt_buzzard", "bolt_stormcaller", "bolt_velvolt_knight",
    ],
    spells: ["dusk_bone_snare", "dawn_grace", "bolt_overload_field", "dusk_wake_of_the_dead", "dawn_blazing_sun", "bolt_lightning_storm", "dusk_grave_pit", "dawn_dawns_judgment"],
  },
  {
    id: "pre_deep_shade_5",
    name: "Deep Shade",
    note: "DUSK + BORE + AQUA — grind them down in the dark.",
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    // ELITE, and the only one of the four that COULD go there: the rung caps each
    // element at two decks and GALE and DAWN were already at two, so this trio is
    // the one that joins without pushing an element to three. It carries the
    // rung's shared scripted opening like the rest of them.
    premade: true,
    boardSize: 5,
    cards: [
      "dusk_crow", "dusk_spider", "dusk_doom", "dusk_scarlett", "dusk_spectra",
      "dusk_skulldrake", "dusk_scar", "dusk_ravven", "dusk_gravekeeper", "dusk_hoax",
      "bore_crock", "bore_iron", "bore_smith", "bore_armadillo", "bore_diam",
      "bore_stone", "bore_score", "bore_sandman", "bore_clubber", "bore_the_coreborer",
      "aqua_subcool", "aqua_anglerfish", "aqua_bootlegger", "aqua_coralgolem", "aqua_killerwhale",
      "aqua_hydrogon", "aqua_octoirate", "aqua_piranha", "aqua_tide", "aqua_polarking",
    ],
    spells: ["bore_bulwark", "dusk_veil_of_shadows", "aqua_dense_fog", "bore_bedrock", "dusk_phantom_spikes", "aqua_glacial_wave", "bore_tremor", "dusk_endless_night"],
  },
  // ── FIVE MORE ELITE DECKS (large board) — see the standard-board banner. ──
  {
    id: "pre_wildfire_5",
    name: "Wildfire",
    note: "LEAF + PYRO — the forest and the fire it feeds: bodies up front, heavy burn over the top.",
    premade: true,
    boardSize: 5,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    cards: [
      "leaf_birch", "leaf_stickviper", "leaf_weeds", "leaf_cactus", "leaf_leaf",
      "leaf_python", "leaf_greegon", "leaf_hunter", "leaf_gecko", "leaf_alpha",
      "leaf_sumerose", "leaf_citra", "leaf_thorn", "leaf_elderroot", "leaf_oakgre",
      "pyro_ingit", "pyro_sparky", "pyro_staph", "pyro_firecrack", "pyro_taper",
      "pyro_ash_boar", "pyro_komodo", "pyro_spitfire", "pyro_slag_tortoise", "pyro_scorch",
      "pyro_sol", "pyro_burnout", "pyro_dynomight", "pyro_infernus_rex", "pyro_nitro",
    ],
    spells: ["pyro_flare_push", "leaf_bramble_wall", "pyro_ashfall", "leaf_lushfield", "pyro_meltdown", "leaf_overgrowth", "pyro_cataclysm", "leaf_heart_of_the_forest"],
  },
  {
    id: "pre_dead_current_5",
    name: "Dead Current",
    note: "BOLT + DUSK — the current never stops, and neither does what it kills.",
    premade: true,
    boardSize: 5,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    cards: [
      "bolt_zap", "bolt_stingray", "bolt_twotales", "bolt_rodd", "bolt_drshock",
      "bolt_static", "bolt_storm", "bolt_webster", "bolt_thundercat", "bolt_zagphu",
      "bolt_gigavolt", "bolt_stormcaller", "bolt_zoez", "bolt_keeper", "bolt_elecdroid",
      "dusk_grafft", "dusk_vamp", "dusk_spider", "dusk_harve", "dusk_widowbite",
      "dusk_jackl", "dusk_duet", "dusk_soul_wisp", "dusk_ghastly", "dusk_silkstalker",
      "dusk_tatterhand", "dusk_ravven", "dusk_aranea", "dusk_nightfang", "dusk_shadowhorsemen",
    ],
    spells: ["dusk_shadow_step", "bolt_overload_field", "dusk_wake_of_the_dead", "bolt_power_grid", "dusk_phantom_spikes", "bolt_full_reroute", "dusk_harvest", "bolt_total_network_control"],
  },
  {
    id: "pre_undertow_5",
    name: "Undertow",
    note: "BORE + AQUA — stone under the tide. It takes a square and drags you onto it.",
    premade: true,
    boardSize: 5,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    cards: [
      "bore_kcor", "bore_hillbilly", "bore_old_timer", "bore_ankylosaur", "bore_dunebuggy",
      "bore_rock", "bore_warthog", "bore_monger", "bore_rhino", "bore_badlands_bandits",
      "bore_sandman", "bore_prism", "bore_spinosaur", "bore_kobra", "bore_the_coreborer",
      "aqua_subcool", "aqua_misty", "aqua_arctik", "aqua_icyninza", "aqua_sonarping",
      "aqua_divebill", "aqua_bahari", "aqua_icynin", "aqua_krakler", "aqua_cryo",
      "aqua_anos", "aqua_owlette", "aqua_bluewhale", "aqua_phrost", "aqua_kraken",
    ],
    spells: ["aqua_steam_vent", "bore_stone_wall", "aqua_dense_fog", "bore_bedrock", "aqua_pressure_crush", "bore_landslide", "aqua_maelstrom", "bore_mountains_fall"],
  },
  {
    id: "pre_four_winds_5",
    name: "Four Winds",
    note: "LEAF + GALE + DAWN + BOLT — four elements on one board, and an answer for whatever you bring.",
    premade: true,
    boardSize: 5,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    cards: [
      "leaf_monkey", "leaf_stickers", "leaf_forestdeer", "leaf_bark_bushmen", "leaf_dande",
      "leaf_guardian", "leaf_fallona", "leaf_season", "gale_skyforce", "gale_gastly",
      "gale_toxhawk", "gale_hawk", "gale_falcon", "gale_angale", "gale_klipso",
      "gale_griffith", "dawn_flash", "dawn_ballista", "dawn_quasar", "dawn_lazor",
      "dawn_kosmos", "dawn_riflemen", "dawn_supernova", "bolt_electricel", "bolt_hacker",
      "bolt_jellyfish", "bolt_keeper", "bolt_jack_arc", "bolt_stormcaller", "bolt_voltogon",
    ],
    spells: ["bolt_rewire", "dawn_radiant_barrier", "gale_storm_front", "leaf_lushfield", "bolt_lightning_storm", "dawn_solar_flare", "gale_cyclone", "leaf_heart_of_the_forest"],
  },
  {
    id: "pre_prism_5",
    name: "Prism",
    note: "Every element at once — one or two of each, and no weak side to aim at.",
    premade: true,
    boardSize: 5,
    tier: "elite",
    scriptedOpening: ELITE_OPENING_STACK,
    cards: [
      "leaf_lumberjack", "leaf_wintermoose", "leaf_efy", "leaf_grizzly", "pyro_canister",
      "pyro_ember_scorpion", "pyro_pyrodactyl", "pyro_burnout", "aqua_siphon", "aqua_divebill",
      "aqua_firefighter", "aqua_glacius", "gale_syt_bird", "gale_buf", "gale_tempest",
      "gale_wolfbane", "bore_rohojohn", "bore_prism", "bore_bastion", "bore_steel",
      "dusk_sarachnid", "dusk_skullking", "dusk_scar", "dusk_destro", "dawn_sparkle",
      "dawn_sunspot", "dawn_equestrian", "bolt_zap", "bolt_handyman", "bolt_rodd",
    ],
    spells: ["bolt_rewire", "dawn_radiant_barrier", "dusk_wake_of_the_dead", "bore_bedrock", "gale_vortex_strike", "aqua_glacial_wave", "pyro_cataclysm", "leaf_heart_of_the_forest"],
  },
];

export const PREMADE_DECKS: PremadeDeck[] = [...STANDARD_DECKS, ...LARGE_DECKS];

/** The premade builds sized for a given battlefield. */
export function premadeDecksFor(boardSize: number): PremadeDeck[] {
  // >= 5, not === 5: Domination's 7x7 runs the large board's economy (30 cards,
  // 8 spells — see DECK_LIMITS), so the large builds are legal there and are the
  // only ones that are. Matching on 5 exactly sent a 7x7 to the 4x4 shelf and
  // handed it an eighteen-card deck it could not legally field.
  return PREMADE_DECKS.filter((d) => d.boardSize === (boardSize >= 5 ? 5 : 4));
}

/** YOUR OWN squads that are legal on this battlefield.
 *
 *  The picker's own copy already promised this — "a deck absent from this
 *  list is absent because it is built for the other board" — while nothing
 *  filtered them, so a 4x4 lobby listed every 30-card build you owned under
 *  a note reading "30/18 — not legal yet". The premades were filtered from
 *  the day they shipped (`premadeDecksFor`); only the half a player actually
 *  scrolls was not.
 *
 *  A deck UNDER the target still shows. That one is not built for the other
 *  board, it is this board's deck half-finished, and hiding it would lose the
 *  player their own work-in-progress with no way to find it — which is a
 *  worse failure than a cluttered list. Only a deck sized for a DIFFERENT
 *  format is dropped, which is exactly what the copy claims.
 *
 *  Same `>= 5` fold as `premadeDecksFor`, for the same reason: the 7x7 runs
 *  the large board's economy, so a 30-card squad is legal there and an
 *  18-card one is not. */
export function customDecksFor<T extends { cards: readonly string[] }>(
  decks: readonly T[], boardSize: number,
): T[] {
  const mine = deckLimits(boardSize).target;
  const other = deckLimits(boardSize >= 5 ? 4 : 5).target;
  return decks.filter((d) => d.cards.length !== other || mine === other);
}

/** The ladder's decks for one rung, sized for a battlefield. */
export const decksForTier = (tier: DeckTier, boardSize: number): PremadeDeck[] =>
  premadeDecksFor(boardSize).filter((d) => d.tier === tier);

/** Pick an opponent from a rung.
 *
 *  `avoid` is the deck currently in the seat: with four decks per rung, asking
 *  for the same difficulty twice and being handed the same list both times
 *  reads as a broken button rather than a roll. It only applies while there is
 *  something else to hand back. */
export function rollOpponent(
  tier: DeckTier,
  boardSize: number,
  avoid?: string,
  rand: () => number = Math.random,
): PremadeDeck | null {
  const pool = decksForTier(tier, boardSize);
  if (!pool.length) return null;
  const fresh = pool.filter((d) => d.id !== avoid);
  const from = fresh.length ? fresh : pool;
  return from[Math.min(from.length - 1, Math.floor(rand() * from.length))];
}

/** The rung a deck sits on, for showing which one the seat is currently at. */
export const tierOf = (deckId: string): DeckTier | null =>
  PREMADE_DECKS.find((d) => d.id === deckId)?.tier ?? null;

/** Every card a player may put in a deck — the real CARDS list (tokens are
 *  excluded from CARDS by construction, so they can never be built with). */
export function buildableCards(): CardDef[] {
  return CARDS.filter((c) => !c.boss);
}

/** Is `id` a real, deck-eligible card (in CARDS, not a token, not a boss)? */
export function isBuildable(id: string): boolean {
  return CARDS.some((c) => c.id === id && !c.boss);
}

export interface DeckValidation {
  ok: boolean;
  reason?: string;
}

/** A deck is valid when it is exactly the board's size in unique, buildable
 *  cards — 18 on 4×4, 30 on 5×5. */
export function validateDeck(cards: string[], boardSize = 4): DeckValidation {
  const { min, max } = deckLimits(boardSize);
  const unique = new Set(cards);
  if (unique.size !== cards.length) return { ok: false, reason: "Duplicate cards" };
  if (cards.some((id) => !isBuildable(id))) return { ok: false, reason: "Unknown card" };
  // One message when the format is an exact size, because "need at least 30"
  // followed later by "at most 30" describes a range nobody can build in.
  if (min === max && cards.length !== min) {
    return { ok: false, reason: `A ${boardSize}×${boardSize} deck is exactly ${min} cards` };
  }
  if (cards.length < min) return { ok: false, reason: `Need at least ${min} cards` };
  if (cards.length > max) return { ok: false, reason: `At most ${max} cards` };
  return { ok: true };
}

/** Read all saved decks, dropping any that reference cards that no longer exist
 *  (so removing a card from the game can't brick the picker). */
export function loadCustomDecks(): CustomDeck[] {
  let raw: string | null;
  try { raw = localStorage.getItem(STORAGE_KEY); } catch { return []; }
  if (!raw) { saveWasReadable("decks"); return []; }
  try {
    const parsed = JSON.parse(raw) as CustomDeck[];
    if (!Array.isArray(parsed)) throw new Error("not a deck list");
    const read = parsed
      .filter((d) => d && typeof d.id === "string" && typeof d.name === "string" && Array.isArray(d.cards));
    // Same rule as `loadSquads`: a deck that is dropped here is gone at the next save.
    if (read.length < parsed.length) keepUnreadable(raw, "decks");
    else saveWasReadable("decks");
    return read
      // `suit` was a deck's hero pin. Heroes are gone, so an old save's pin is
      // dropped here rather than carried forward.
      .map(({ suit: _retired, ...d }: CustomDeck & { suit?: unknown }) => ({
        ...d,
        cards: d.cards.filter((id) => CARD_INDEX[id] && isBuildable(id)),
        spells: sanitizeSpells(d.spells),
      }));
  } catch {
    keepUnreadable(raw, "decks");
    return [];
  }
}

function persist(decks: CustomDeck[]): void {
  if (!mayWrite("decks")) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(decks));
  } catch {
    /* storage full / unavailable — decks stay in-memory for the session */
  }
}

let idCounter = 0;
function newDeckId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ?? `deck_${Date.now()}_${idCounter++}`;
}

/** Insert or update a deck (matched by id). Returns the updated list. */
export function saveCustomDeck(deck: { id?: string; name: string; cards: string[]; spells?: string[] }): CustomDeck[] {
  const decks = loadCustomDecks();
  const id = deck.id ?? newDeckId();
  const entry: CustomDeck = {
    id,
    name: deck.name.trim() || "Untitled deck",
    cards: deck.cards.slice(),
    spells: sanitizeSpells(deck.spells),
  };
  const idx = decks.findIndex((d) => d.id === id);
  if (idx >= 0) decks[idx] = entry;
  else decks.push(entry);
  persist(decks);
  return decks;
}

export function deleteCustomDeck(id: string): CustomDeck[] {
  const decks = loadCustomDecks().filter((d) => d.id !== id);
  persist(decks);
  return decks;
}

/** Look up a saved deck's cards by id (empty if missing). */
export function customDeckCards(id: string): string[] {
  return loadCustomDecks().find((d) => d.id === id)?.cards.slice() ?? [];
}
