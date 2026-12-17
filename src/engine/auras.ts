// Element auras — a passive every card of that element carries. Fired from the
// existing hook points (summon / basic hit / death / Cleanup) keyed by element.
// The table below is the source of truth for the human-readable description
// (shown in the card inspector); the actual effects live at each hook site.

import { getDef } from "../data/cards";
import { MULTI_HIT_BONUS_MIN } from "./types";
import type { CardDef, CardInstance, Element } from "./types";

/** Does this card carry element `el`'s aura? True for its own element, plus any
 *  extra elements it borrows via `elementAuras` (SirCrest's PYRO/AQUA mastery). */
export function hasElementAura(def: CardDef, el: Element): boolean {
  return def.element === el || !!def.elementAuras?.includes(el);
}

export interface AuraDef {
  name: string;
  desc: string;
}

/** THE TIDE — Flow Change's missing second half.
 *
 *  AQUA measured LAST, and the structural reason is visible the moment the
 *  eight auras are read side by side: every other element's is an ENGINE and
 *  AQUA's was a one-off. BOLT electrifies on every basic, PYRO burns on every
 *  basic, LEAF heals and plates every round, DAWN cleanses and quickens every
 *  round, GALE gains speed every round, BORE carries permanent plating and a
 *  damage floor, DUSK pays out on death. Flow Change handed a card ONE boost as
 *  it landed and then never spoke again — so an AQUA board got weaker relative
 *  to every other board with each round that passed, which is exactly the shape
 *  of a 41% average with no winning matchup anywhere on the table.
 *
 *  So the tide comes in. The Flow a card chose at summon deepens on a clock,
 *  a smaller helping each time and only so many times. That makes AQUA the LATE
 *  element — it does not out-tempo anyone, it out-lasts them — which is a
 *  identity the set did not have, and it is what water is.
 *
 *  THE CADENCE IS MEASURED, not felt. AQUA's average against the field, 560
 *  matches a reading:
 *
 *    every 4, max 3   47.0%      every 2, max 4   51.1%
 *    every 3, max 3   47.7%      every 2, max 5   51.1%
 *    every 3, max 4   47.5%
 *
 *  Slow tides barely register — a cap reached on round twelve is a cap most
 *  matches never see, which is why every-3 and every-4 all land in the same
 *  47%. The cadence is what matters, not the ceiling: at every-2 the whole
 *  ladder arrives while the game is still being decided. And max 5 measures
 *  identically to max 4, so the fourth helping is the last one that does any
 *  work — anything past it is a number on a card that never gets read. */
export const AQUA_TIDE_EVERY = 2;
/** 5 since 2026-10-02 (owner: "cap at +5"), measured above as the same as 4. */
export const AQUA_TIDE_MAX = 5;

/** VOID'S STEAL — the −1/+1 on hit, and where it stops.
 *
 *  Every aura in this game is bounded: GALE's tailwind caps at +3, DUSK's shade
 *  at 25%, AQUA's tide at 4 deepenings. An unbounded steal on a card that
 *  strikes more than once would not be an aura, it would be a timer — the
 *  Stinger alone would take a card's whole attack away inside three rounds and
 *  then keep going into the negative.
 *
 *  So: the THIEF may carry at most +VOID_STEAL_CAP stolen damage, and the
 *  VICTIM cannot be robbed below VOID_STEAL_FLOOR. A card with 1 DMG left still
 *  has an attack; a card with 0 has been deleted, and deleting a card is what
 *  damage is for. */
/** PER ATTACK, not per hit — the hook sits after `resolveHit` returns, beside
 *  PYRO's Scorch, so a 3-hit volley steals once and not three times. That is
 *  the correct behaviour and matches DRAIN; the name is spelled this way
 *  because the first one said PER_HIT and was simply wrong about its own code. */
export const VOID_STEAL_PER_ATTACK = 1;
export const VOID_STEAL_CAP = 4;
export const VOID_STEAL_FLOOR = 1;

/** VOID'S DEFLECT — every Nth hit, not a die roll.
 *
 *  Written as a 25% chance first. The Void Tower's own rule (§6, pinned by
 *  `chanceProblems` in void-tower.test.ts) is that a floor must be a puzzle
 *  with a deterministic answer, and a boss element that flips a coin on every
 *  incoming hit is the opposite of that — it makes the same line of play win or
 *  lose on the roll. Every FOURTH hit is the same frequency and none of the
 *  variance: you can count it, and counting it is the counter-play. */
export const VOID_DEFLECT_EVERY = 4;
/** Halved to the wearer, and the other half thrown back at the attacker. */
export const VOID_DEFLECT_TAKE_PCT = 50;
export const VOID_DEFLECT_RETURN_PCT = 50;

/** CREEPING DARK — Midnight Shade's missing half.
 *
 *  Both halves of the old aura fire on DEATH: your card is killed, it deals its
 *  damage back, and the shadows thicken over whoever is left. That is a
 *  comeback mechanic and nothing else — DUSK could not press an advantage, only
 *  be paid for losing one. It measured last at 40.5% with no winning matchup on
 *  the board, which is the same shape AQUA had when Flow Change was the only
 *  one-shot aura in the game.
 *
 *  So the dark works while you are winning too. At end of round every DUSK card
 *  standing next to an enemy drains a little life out of it. It scales with
 *  BOARD PRESENCE, which is exactly DUSK's identity — seven of its cards cost 2
 *  or less and two of those are spawnable tokens, so a wide cheap board is what
 *  the element is FOR, and this is the first thing that pays it for being wide
 *  rather than for dying wide.
 *
 *  Adjacency is the cost. It is not a free tick like LEAF's heal; the card has
 *  to be in contact, which is the same place it can be hit. */
/** ZERO since 2026-12-13 (burn branch, owner's call pending): Creeping Dark is
 *  switched off. The reason above was DUSK last at 40.5% under the old AI. The
 *  AI that farms its home row (c3f7b7fb, 2026-09-26) made games ~5 rounds
 *  longer, and a per-round drain pays out every one of them: canonical run,
 *  DUSK 66.6% with the drain, 54.7% without. The owner's target for the two
 *  end-game elements is ~55%. Set back to 1 to restore it — the hook, the text
 *  and the tests all key off this number. */
export const DUSK_DRAIN = 0;

/** How many plates one BORE card may take off opponents in a single round.
 *
 *  The theft fires per SHIELD BROKEN, and a multi-hit basic breaks one a hit —
 *  so a four-hit attacker looted four plates from one swing, which is not what
 *  "gains a shield when its attack breaks one" reads like on the card. Two is a
 *  trade you can see happening; four is an engine nobody agreed to.
 *
 *  Per ROUND rather than per attack, so a Special that also breaks armour cannot
 *  quietly double it. */
export const EXOSTONE_STEAL_PER_ROUND = 2;

/** ...and how far above its PRINTED armour a BORE card may stack what it takes.
 *
 *  Printed-relative rather than an absolute ceiling, deliberately: a Mythic that
 *  ships with 4 plates and a Rare that ships with 2 have different jobs, and a
 *  flat cap would quietly hand the Rare the larger share of the aura. Ten is the
 *  room; where a card starts is its own business.
 *
 *  Arrival plating counts as printed — it is what the card enters play wearing,
 *  so Exostone's own +2 is the floor this measures from, not part of the theft.
 *  Only the LOOT is capped; shields from a Special, a spell or an ally aura are
 *  not this rule's business and pass through untouched. */
/** FIVE since 2026-12-14 (owner: "tame Dusk and Bore a little bit"), was 10.
 *  BORE-only runs, 1,400 matches: cap 10 -> 56.0%, 4 -> 52.9%; plates stolen
 *  per round 2 -> 1 read 54.4, and a -1 on Rare/Epic arrival plating read
 *  47.4 (far too much: BORE's pool is 18 Rare + 12 Epic). On the canonical
 *  8-core table with DUSK_SHADE_MAX_STACKS 4 (same commit): bore 54.4, just
 *  under the end-game elements (dusk 55.6, dawn 55.0). */
export const EXOSTONE_STEAL_CAP = 5;

/** Exostone's arrival plating, by rarity. It was a flat +2 for every BORE card,
 *  which handed the same slab to a 1-cost Rare and a 10-cost Mythic — most
 *  valuable on the cheapest body, where 2 shields is a large share of what the
 *  card is. Tiering it makes the aura scale with the card it is plating.
 *
 *  Rare and Epic both sit AT the old flat value; only the top two tiers climb.
 *  BORE's pool is rare-heavy — 18 Rare, 12 Epic, 7 Legendary, 2 Mythic — so a
 *  ladder centred on 2 (the first cut was 1/2/3/4) took a shield off 18 cards to
 *  give to 9, and measured as a small net loss for the element. Holding the
 *  bottom two flat means no card is worse off than before and the 9 rarest get
 *  the scaling. */
/** +1 at every tier since 2026-09-30 (owner: "buff bore"). BORE core vs the
 *  other seven, 1,400 matches: +0 32.9%, +1 42.6%, +2 49.4%. With DAWN's cut in
 *  the same commit the full 8-core run reads BORE 42.9, spread 38.1 -> ~35. */
export const EXOSTONE_SHIELDS: Record<string, number> = {
  rare: 3, epic: 3, legendary: 4, mythic: 5,
};
/** Fallback for any rarity outside the table above. */
export const EXOSTONE_DEFAULT = 3;

export const GALE_SP_CAP = 21;

/** ZEPHYR'S TWO NEW HALVES — the speed GALE pays for finally converts.
 *
 *  Measured, GALE sat bottom of the game at 32.5% with the lowest damage (53 a
 *  match against a field of 85-95) and the fewest cards left standing (1.77,
 *  next worst 2.45). The cause is structural rather than any one card: the stat
 *  budget counts SP against HP and damage, and GALE spends 31.6% of its power
 *  on SP — the most of any element, against BORE's 21.8% — for a stat that
 *  bought nothing but turn order. It was paying full price for a dead stat,
 *  which is why it is simultaneously the weakest attacker (5.4 dmg×hits) and
 *  the flimsiest body in the game (0.33 shields, against BORE's 2.64).
 *
 *  So the answer is not to hand GALE stats it has not paid for — it has paid —
 *  but to make what it bought worth something. Both halves key off SP, so they
 *  scale with exactly the stat that was being wasted and nothing else changes.
 *
 *  Deliberately NOT another speed nudge: that axis was tried on DAWN (First
 *  Light) and measured as not working. */

/** TAILWIND: +1 DMG per this many SP.
 *
 *  6 -> 5. The cap stays at 3 — that exists to stop a multi-hit body turning
 *  this into a blowout and is not what was holding GALE back. What was: at 6 a
 *  card needed SP 18 to reach the cap and SP 12 for even +2, and GALE's own
 *  documented problem is DAMAGE (5.4 dmg x hits, the weakest attacker in the
 *  game). At 5 the first point lands at SP 5 instead of 6 and the second at 10
 *  instead of 12, so the conversion actually reaches the mid-speed cards that
 *  make up most of the element rather than only its two fastest.
 *
 *  SIX AGAIN, and the round trip is the useful part of this note.
 *
 *  It went 6 -> 5 when GALE sat at 43.8%, the first lone outlier since BORE,
 *  after three card buffs in one pass had measured 0.7 DOWN — auras are the
 *  lever that has moved an element here, every time. That change was worth
 *  +4.7 and did exactly what it was for.
 *
 *  What put it back was not a card: the AI learned to hold its home slots for
 *  income (see `findAdvance`), which suits elements that sit and shoot and
 *  carried GALE to 57.9% at the top of a 14.9 spread. The element did not get
 *  better; the opponent got better at playing it. So the lift it needed at 43.8
 *  is a lift it no longer needs, and this is the cheapest way to hand it back —
 *  a lever whose price has already been measured once. */
//
// EARNED, NOT PRINTED (owner, 2026-10-03). Both halves now read the SP a card
// has GAINED in play — Zephyr's +2 a round, Galeon's Dark Wind, Tailwind, any
// haste — over its printed SP, not its total. On total, every fast GALE card
// arrived with the bonus already paid, so the ramp that IS the aura bought
// nothing; now a card earns its damage and its dodge by staying alive.
// `spGained` (state.ts) is the one reading of "gained".
export const GALE_TAILWIND_PER = 5;
/** ...to here, so a multi-hit body cannot turn it into a blowout. */
export const GALE_TAILWIND_CAP = 1; // +1 since 2026-10-01 (owner), was +3

/** SLIPSTREAM: `GALE_SLIPSTREAM_PCT` dodge per this-many SP gained.
 *
 *  4 -> 2 (owner, 2026-12-16: "fix gale"). GALE was last on the 5x5 at 36.8
 *  and ends a match with the fewest cards standing of any element (4.4 a
 *  side, the field 5.4-8.4): its bodies die. At 4 a card reached the 15% cap
 *  after 12 SP gained, six rounds of Zephyr, so most GALE cards died before
 *  their dodge arrived; at 2 it is there in three. The CAP is the owner's and
 *  is untouched (20 and 25 measured the same as 15 here, so it is not what
 *  binds). GALE core vs the field, 420 matches a cell, 4x4 / 5x5:
 *
 *    per 4 (old)   45.7 / 35.0      per 2 + Zephyr +3   54.3 / 42.1
 *    per 2         46.7 / 41.7      Tailwind cap +2       — / 38.8
 *    per 1         47.4 / 42.6      no Zephyr at all   28.8 / 20.2
 *
 *  Ruled out on the way: BOLT's wheel bonus (removing it: 35.0 -> 36.2). */
export const GALE_SLIPSTREAM_PER = 2;
export const GALE_SLIPSTREAM_PCT = 5;
/** And no further — a card that dodges most of what is thrown at it stops
 *  being fragile-and-fast and starts being unkillable. */
export const GALE_SLIPSTREAM_CAP = 15; // 15% since 2026-10-01 (owner), was 20

/** Tailwind's bonus damage, per hit, for a card that has GAINED `gained` SP. */
export const tailwindDmg = (gained: number): number =>
  Math.min(GALE_TAILWIND_CAP, Math.floor(Math.max(0, gained) / GALE_TAILWIND_PER));

/** Slipstream's dodge chance, as a percentage, for a card that has GAINED `gained` SP. */
export const slipstreamPct = (gained: number): number =>
  Math.min(GALE_SLIPSTREAM_CAP, Math.floor(Math.max(0, gained) / GALE_SLIPSTREAM_PER) * GALE_SLIPSTREAM_PCT);

/** AWAKENING'S STRIKE — what a DAWN card hits for as it lands, as a fraction of
 *  its own DMG. Was a half; it is the whole thing now.
 *
 *  DAWN sat bottom of the game at 37.3% with the lowest damage in it: 56 a
 *  match against a field of 85-95. This is the smallest change that goes at
 *  that number directly, and it is on-theme — the light arriving IS the card's
 *  attack, so it should hit like one.
 *
 *  GOLD WAS THE WRONG LEVER, and the two attempts are recorded because the
 *  finding generalises well beyond DAWN:
 *
 *    -1 Gold on every card       37.3 -> 82.8%   (spread 23.4 -> 44.8)
 *    -1 Gold from cost 5 up      37.3 -> 34.9%   (WORSE than no change)
 *    -1 Gold up to cost 3        37.3 -> 78.5%
 *
 *  Three things fall out of that. Gold is enormously more valuable than stats
 *  here — one Gold off a summon moved an element +45 points, where GALE's whole
 *  Zephyr rework (damage AND dodge, on 39 cards) moved it +16. Essentially all
 *  of that value is at the CHEAP end: twelve cheap cards bought +41 of the +45.
 *  And discounting the HEAVY end is actively harmful, because
 *  `aiPrepIntent` summons the highest-cost affordable card, so cheapening big
 *  cards only brings them into reach sooner and spends on one body where two
 *  would have gone down.
 *
 *  So gold has no granularity to offer: every shape of discount is worth 40+
 *  points and DAWN needs about 13. A damage aura is the right size — it is the
 *  size GALE's was. */
/** A PERCENTAGE, not a divisor, and the shape change is the point.
 *
 *  This was `DAWN_STRIKE_DIVISOR`, an integer, so the only settings it could
 *  ever hold were 100%, 50%, 33%. Measured, that granularity is useless here:
 *  DAWN sits at 61.0 in the duel and 68.6 on the 7x7, and ablation puts the two
 *  reachable steps at 100% = 61.0/68.6 and 50% = ~49/58.6. One is the problem
 *  and the other overshoots the duel by seven points, taking DAWN from first to
 *  fourth — and DAWN LEADING IS DELIBERATE (see "Where balance stands" in
 *  CLAUDE.md: it is the campaign's final region and is meant to read as the
 *  final boss). The brief was to stop it running away, not to bury it.
 *
 *  So the knob gets a finer thread. Nothing else about the aura changes: the
 *  arrival strike is still the whole of DAWN's damage identity, still the
 *  reason it climbed off 37.3% when this went from a half to a whole, and the
 *  gold routes are still the wrong lever for the reasons recorded below. */
/** SEVENTY-FIVE, measured. DAWN's own P1 slice, 700 duel / 350 domination
 *  matches per setting:
 *
 *      pct    duel [4,5]   7x7 domination
 *      100       60.6           66.9      <- the runaway
 *       85       57.0           64.3
 *       75       56.4           63.4      <- here
 *       65       54.3           60.9
 *
 *  75 puts DAWN back where the file says it belongs: FIRST, by a normal margin
 *  rather than by seven points. BOLT is the next element at 55.4, so DAWN still
 *  leads the duel table, and on the 7x7 it stops being a runaway over BORE
 *  (61.3) and becomes a race. 65 was rejected for landing DAWN level with BOLT,
 *  which trades the outlier for the loss of an identity the owner has twice
 *  confirmed on purpose.
 *
 *  NOTE what did NOT work, because it is the cheaper thing to reach for and it
 *  measures as nothing. dawn_ballista is a genuine per-card outlier — the
 *  highest damage-per-gold in the set at 9.98 against a 2.30 field median, and
 *  forcing it into DAWN's opening is worth +9.2 points over its own cost band
 *  at 6.2 sigma — and repairing it (see the reload-clock note at the Awakening
 *  call site in phases.ts) moved the ELEMENT by 0.1: 61.0 -> 61.1 duel, 68.6 ->
 *  68.7 domination. One card in a forty-five card pool is drawn too rarely to
 *  shift an element however broken it is on its own terms. This file has said
 *  for a long time that auras and element-wide rules are the only levers that
 *  have ever moved a number here; that is now measured twice more. */
/** SIXTY-FIVE since 2026-09-29 (owner: "nerf dawn a little"), after Tank
 *  Bulwark lifted DAWN to 74.9%. DAWN core vs the other seven, both seats, both
 *  boards, 1,400 matches a setting: 75 -> 74.6%, 70 -> 73.4% (noise), 65 ->
 *  71.3%, 60 -> 70.8%. 65 was rejected above for tying BOLT; BOLT now reads
 *  ~52, so DAWN still leads by a wide margin. The cut lands mostly on GALE
 *  (64 -> 52) and DUSK (65 -> 57). */
/** FORTY since 2026-09-30 (owner: "move dawn to 60"). With BORE's +1 plating
 *  (same commit) DAWN core vs the other seven, both seats, both boards, 1,400
 *  matches: 30 -> 58.5%, 35 -> 58.9%, 40 -> 60.0%. Sweep before the BORE
 *  change: 65 -> 68.9, 45 -> 63.6, 25 -> 58.4, 0 -> 53.4. */
/** FIFTY since 2026-10-01 (owner: "Dawn's summon dmg to 50%"), was 40. */
/** TWENTY since 2026-12-13 (burn branch, owner's call pending), was 40. The
 *  home-row AI (c3f7b7fb) lifted DAWN from ~54% to 66.4%; with First Light cut
 *  to +1 below, 20 here lands it at 54.8% (P2, canonical 8-core run). */
export const DAWN_STRIKE_PCT = 20;

/** How much First Light (DAWN) can ADD: +5 SP over the printed speed, since
 *  2026-10-01 (owner: "dawn speed growth capped at +5"). That replaced the
 *  absolute ceiling below — the owner's call, now reversed:
 *
 *  (was) Where First Light (DAWN) stops quickening — an ABSOLUTE ceiling, and that
 *  shape is the owner's call, made twice. It was 14; a relative +5 was tried
 *  when DAWN took the top of the table at 58.6%, and it was rejected before it
 *  ever measured: the statue that spends ten rounds climbing into the king-move
 *  tier is not an accident of the cap's shape, it is the fantasy — DAWN is the
 *  campaign's final region, and its slow gold giants waking up IS the boss
 *  fight. So the trim is two points off the summit instead. Every card still
 *  converges on the same ceiling; the slowest just arrive later and land lower
 *  in the turn order than they used to.
 *
 *  Well under GALE's 21 either way: speed stays GALE's identity. */
/** +1 since 2026-12-13 (burn branch, owner's call pending), was +4. The growth
 *  is most of what longer games handed DAWN: with it off DAWN reads 54.9%, and
 *  +2 alone only gets to ~64%. +1 keeps the statues waking, just less. */
export const DAWN_SP_GROWTH = 1;

/** The most armour Photosynthesis will regrow a LEAF card to — a FLAT TOTAL,
 *  not a bonus on top of its printed shields.
 *
 *  It was `printed + 3`, and that is what made the aura a stall engine: a card
 *  that prints armour finished a round harder to kill than it started, every
 *  round it was struck. Bark regrows to a fixed line and stops.
 *
 *  The known cost, stated rather than discovered: the six LEAF cards printing
 *  3+ shields (Thorn, Trinezer, Elderroot, Warden, Dandelion, Sakuroot) start
 *  at or above the line and so gain nothing from this half of their own element
 *  aura. That was the reason the +3 bonus existed. It is the owner's call which
 *  end of the roster to favour, and this is the end that stops the stall. */
export const LEAF_SHIELD_CAP = 3;

/** GROWTH — Photosynthesis's speed half (burn/2026-12-12-leaf-gale, NOT on
 *  main until the owner picks it). A LEAF card gains +1 SP at the end of every
 *  round, up to SP `LEAF_GROWTH_CAP`; a card PRINTED at SP 0 (Oak, Oakgre,
 *  Dandelion, Walking Tree) stays rooted where it was planted.
 *
 *  Why speed and why 6: 99% of games end by CAPTURE, LEAF lost 75% of its
 *  games by being out-raced to the Home row, and it was worst on the 5x5 (13%
 *  into BOLT and DAWN), where the walk is longest. 16 of LEAF's 45 cards move
 *  1 square or none. 6 is the first SP that strides 2 (`SP_MID_MAX` tier), so
 *  a slow LEAF card grows into a normal walker within a round or two and stops
 *  there — it never reaches the king-move tier (11+) that is GALE's identity.
 *
 *  Measured, canonical harness (docs/claude/balance.md), 50 seeds, 5,600
 *  matches: LEAF 38.5 -> 44.1 (last -> 5th), LEAF v GALE 47.0 -> 55.0, spread
 *  28.1 -> 27.1. Only LEAF's own matchups move. */
export const LEAF_GROWTH_PER_ROUND = 1;
export const LEAF_GROWTH_CAP = 6;

/** Midnight Shade's death hit, exactly as the aura prints it.
 *
 *  Its own constant because not every DUSK card makes it: a card with an
 *  `onDeath` of its own runs THAT instead — combat.ts takes one branch or the
 *  other, never both — so the card text has to be able to lift precisely this
 *  clause back out for those eight (`describeSharedPassives`). Spelled once
 *  here, the text it removes can never drift from the text it removes it from. */
export const DUSK_DEATH_HIT_TEXT = "deals half its DMG back to the killer, and ";

/** "1st", "5th" — VOID's deflect cadence, stated as the hits a player counts. */
function ordinal(n: number): string {
  const tens = n % 100;
  const unit = n % 10;
  const suffix = tens >= 11 && tens <= 13 ? "th"
    : unit === 1 ? "st" : unit === 2 ? "nd" : unit === 3 ? "rd" : "th";
  return `${n}${suffix}`;
}

/** The aura table sits BELOW the dials it quotes, not above them. A number here
 *  is read from the constant the engine uses wherever one exists, and a `const`
 *  read before its own line throws when the module loads — so the table moved
 *  down here the day the DAWN and BORE lines started quoting DAWN_STRIKE_PCT and
 *  the Exostone caps instead of typing them. */
export const ELEMENT_AURA: Record<Element, AuraDef> = {
  LEAF: { name: "Photosynthesis", desc: "End of round, LEAF cards heal +2 HP — plus 1 more for every ROOTed opponent — and regrow +1 shield per hit they took that round, up to 3 shields total. They also grow +1 SP a round, up to SP 6 (a card printed at SP 0 stays put)." },
  PYRO: { name: "Scorch", desc: "Basic attacks apply BURN, stacking up to BURN 5 on the same target." },
  BORE: { name: "Exostone", desc: `Enters play with shields by rarity — Rare ${EXOSTONE_SHIELDS.rare}, Epic ${EXOSTONE_SHIELDS.epic}, Legendary ${EXOSTONE_SHIELDS.legendary}, Mythic ${EXOSTONE_SHIELDS.mythic}. Never loses more than 1 shield to a single hit however heavy, and gains +1 shield whenever its attack breaks one off an opponent — at most ${EXOSTONE_STEAL_PER_ROUND} a round, and never past its printed shields + ${EXOSTONE_STEAL_CAP}. Stone earths a charge: it cannot be PARALYZED.` },
  DUSK: { name: "Midnight Shade", get desc() { return `${DUSK_DRAIN > 0 ? `End of round, drains ${DUSK_DRAIN} HP from an adjacent opponent — the lowest on HP — and heals itself for it. ` : ""}On death, ${DUSK_DEATH_HIT_TEXT}the shadows thicken — every DUSK card you control gains +${DUSK_SHADE_PCT}% dodge for a round, stacking with each fallen DUSK card (max ${DUSK_SHADE_PCT * DUSK_SHADE_MAX_STACKS}%).`; } },
  AQUA: { name: "Flow Change", desc: `On summon, choose a boost it keeps for good: Liquid +2 DMG (+1 DMG on a card printing 2 or 3 hits, +1 hit instead on ${MULTI_HIT_BONUS_MIN} or more) · Frozen +3 shields · Vapor +4 SP. Then the tide comes in: every ${AQUA_TIDE_EVERY} rounds that same choice deepens again — +1 DMG · +1 shield · +2 SP — up to ${AQUA_TIDE_MAX} times.` },
  DAWN: { name: "Awakening", desc: `On summon, strikes the nearest enemy for ${DAWN_STRIKE_PCT}% of its printed DMG, rounded down. End of round, burns one negative status off itself and gains +1 SP (up to +${DAWN_SP_GROWTH} over its printed speed).` },
  GALE: { name: "Zephyr", get desc() { return `Gains +2 SP at the end of every round (up to SP ${GALE_SP_CAP}), and the speed it gains pays off. Once it has gained ${GALE_TAILWIND_PER} SP it deals +${GALE_TAILWIND_CAP} DMG, and every ${GALE_SLIPSTREAM_PER} SP gained adds ${GALE_SLIPSTREAM_PCT}% dodge (up to ${GALE_SLIPSTREAM_CAP}%).`; } },
  BOLT: { name: "Electrify", get desc() { return `${BOLT_ELECTRIFY_ON_HIT ? "Basic attacks leave the target ELECTRIFIED, and BOLT" : "BOLT"} cards deal +${BOLT_VS_STATUS_DMG} DMG to any opponent carrying a status.`; } },
  VOID: { name: "One Eyes", desc: `Takes what it hits: each basic attack that lands steals ${VOID_STEAL_PER_ATTACK} DMG from its target and keeps it — once per attack, however many hits land (up to +${VOID_STEAL_CAP}; nothing is robbed below ${VOID_STEAL_FLOOR} DMG). And it watches — the first hit it takes is deflected, then every ${ordinal(VOID_DEFLECT_EVERY)} after that (${[0, 1, 2].map((k) => ordinal(1 + k * VOID_DEFLECT_EVERY)).join(", ")}…), taking half and returning half to the attacker.` },
};

/** TAKING ROOT — TRIED, MEASURED, REJECTED. Recorded because the finding
 *  generalises and the next person will otherwise reach for it again.
 *
 *  LEAF sits at 48.2% on the standard boards and 32.6% on the 7x7 objective
 *  map, last of eight by nine points. Two separate diagnostics pointed at
 *  TIMING rather than power: LEAF holds the highest average HP in the game
 *  (15.67) and the highest printed damage (6.53), and it is already BEHIND on
 *  bodies at round 2 (-0.15 against the opponent, where BORE is +0.20 and DAWN
 *  +0.14). The two elements that are positive there both have an aura that
 *  pays AT ARRIVAL — Exostone plates as a card enters, Awakening strikes as it
 *  lands — while Photosynthesis is an END-OF-ROUND tick that only ever pays a
 *  body which already survived the round it arrived in.
 *
 *  So the fix looked obvious: give Photosynthesis an arrival half, a shield
 *  floor a LEAF card lands with. The argument for why it would land HARDER on
 *  the 7x7 was that an arrival payment is made once per CARD instead of once
 *  per round, and LEAF summons denser on the short map (1.18 bodies a round
 *  against the duel's 0.83), so the same effect should fire ~1.4x as often per
 *  round of game exactly where LEAF is losing.
 *
 *  IT MEASURES THE OTHER WAY ROUND. LEAF's own P1 slice, 700 duel / 350
 *  domination matches per value:
 *
 *      floor   duel [4,5]   7x7 domination
 *        0        49.7           29.4
 *        1        59.3           35.7
 *        2        68.7           41.7
 *        3        76.4           48.0
 *
 *  Every point of armour is worth +9.6 on the board LEAF is already correct on
 *  and only +6.3 on the board it is losing. There is no value in the table that
 *  fixes domination without making the duel far worse: at a floor of 1, LEAF is
 *  already an eleven-point outlier at 59.3 while still sitting near the bottom
 *  of the 7x7 at 35.7.
 *
 *  The generalisation, which is the part worth keeping: ARRIVAL DENSITY DOES
 *  NOT BEAT ROUND COUNT. A 7x7 match ends in 8.9 rounds against the duel's
 *  13.3, and an independent ablation had already measured that EVERY leaf lever
 *  converts at ~0.55x there — the whole aura is worth +19.6 on board 4 and
 *  +10.7 on the 7x7 for near-identical output. Moving a payment from
 *  end-of-round to arrival does not escape that ratio, it just buys more of the
 *  same currency, and armour bought at 0.55x is still armour bought at 0.55x.
 *
 *  Which means there is no LEAF-SIDE dial at all. Raising LEAF_SHIELD_CAP 3->6
 *  measures +1.9 on BOTH boards; this measures +9.6/+6.3; both have the same
 *  problem. LEAF's 32.6% is a property of the MODE, not of the element — 68.3%
 *  of 7x7 matches end on the instant all-four win, 23.8% of the winner's Points
 *  have no body of theirs on the ring, and 52.3% of them the loser never stood
 *  on once. Fix that and re-measure before buffing LEAF a single point. */


/** ELECTRIFY's damage rider: what a BOLT card adds against an opponent already
 *  carrying a status. Power Grid adds its field bonus on top.
 *
 *  Was 2, and 2 was too much once the other half of the aura made it
 *  self-enabling: a BOLT basic ELECTRIFIES a clean target, so from the second
 *  hit of any exchange onward the rider is simply always on. It is not a
 *  conditional bonus in practice, it is BOLT's base damage — and BOLT measured
 *  top of the game at 62.1% with the field's best board presence (4.21 cards
 *  alive against a 3.2 average).
 *
 *  The pairing is the problem rather than either half. Both were introduced
 *  together to lift BOLT off 38%, and together they overshot; halving the rider
 *  keeps the setup — which is what made the aura legible — and takes back the
 *  part that was double-counting. */
export const BOLT_VS_STATUS_DMG = 1;

/** Electrify's SETUP half: a BOLT basic leaves a clean target ELECTRIFIED.
 *  OFF since 2026-12-13 (owner: "Commit B2"). It made the +1 above
 *  self-enabling, so from the second hit of any exchange the "conditional"
 *  rider was simply base damage. Without it the +1 needs a real status on the
 *  target, from BOLT's own status cards or a partner element's (BURN, FREEZE,
 *  ROOT...), which turns it into a pairing reward. Worth 2.8 points alone;
 *  with ARC_DISCHARGE_ON off, BOLT 58.1 -> 52.8 (canonical 8-core run:
 *  dusk 57.8 · bore 56.1 · dawn 54.4 · bolt 52.8, spread 14.3). Cards that
 *  apply ELECTRIFIED with their own Specials (GigaVolt, Dynamo...) still do. */
export const BOLT_ELECTRIFY_ON_HIT: boolean = false;

/** Blinding Star (Supernova): the flat miss chance its glare imposes on every
 *  enemy basic attack, board-wide, while it lives.
 *
 *  It replaces a splash SUPPRESSION — "opponents' basics hit one fewer target" —
 *  which read as a strong aura and almost never did anything: it only bit
 *  against the handful of cards carrying `basicSplash` or a `splashAura`, so
 *  against most boards the mythic's signature aura was literally inert. A miss
 *  chance applies to every attacker on the field.
 *
 *  10 is deliberately small next to BLIND's 50. BLIND is a status somebody has
 *  to land, lasts a few rounds and is cleansable; this is unconditional,
 *  uncleansable, and covers the whole enemy side for as long as a 34 HP flier
 *  survives. Rolled per HIT, like every other accuracy check in the chain, so a
 *  multi-hit attacker loses a fraction of its volley rather than all of it. */
export const BLINDING_STAR_MISS_PCT = 10;

/** How often an attack is lost in a standing fog, when the source does not say
 *  otherwise: Aftermath's Smog and AQUA's Dense Fog field.
 *
 *  25, down from a coin (owner's call, 2026-10-02: "I thought this whole time
 *  that dense fog was not 50%"). Every fog in the game is a quarter now — Misty's
 *  free one included — so "lost in the fog" means one thing wherever it reads. */
export const FOG_MISS_PCT = 25;

/** Misty's Fog Settlement, which is the same mechanic bought at a very
 *  different price: a cost-1 body that lays it FREE the moment it lands, with
 *  no target, no roll to land it, and nothing the opponent can cleanse.
 *
 *  Halving every attack an opponent makes for a round is not a 1-drop's worth
 *  of effect, and at 50% it was strictly better than most cards' entire
 *  Specials while costing a single gold. Quartering is still the widest
 *  accuracy debuff in the game per gold spent — Blinding Star, on a cost-9
 *  mythic, is 10 — it is just no longer a coin flip on the opponent's turn. */
export const MISTY_FOG_MISS_PCT = 25;

/** WEAKEN's bite per stack, as a percentage of damage removed.
 *
 *  It used to be a PRESENCE flag: one flat -25%, and a second application did
 *  nothing but refresh the timer. Every source in the game applies it with
 *  power 0, so a card built to WEAKEN repeatedly — Angale retaliating on every
 *  hit, a row spell cast twice, a Special on a two-round cooldown — got
 *  progressively less out of its own ability the more of it it did. */
export const WEAKEN_PCT_PER_STACK = 25;

/** And no deeper. Three stacks is -58% (see below), which is a heavy debuff
 *  and still leaves the card a threat.
 *
 *  The stacks are MULTIPLICATIVE — 0.75, then 0.75 of that — not additive.
 *  Additive 25s reach exactly zero at four stacks, and a card that deals no
 *  damage at all is removed from the game by a status rather than debuffed by
 *  one; there is no counterplay left to find once the number is 0. Compounding
 *  can be stacked forever and never gets there, so the cap is about how fast
 *  it bites rather than about preventing a lock. */
export const WEAKEN_MAX_STACKS = 3;

/** How many WEAKEN stacks a card is carrying, 0 if none.
 *
 *  `power` is the stack depth, but every pre-existing source applies WEAKEN
 *  with power 0 — those are one stack, not zero, or the status would do
 *  nothing at all on the cards that have always applied it. */
export function weakenStacks(card: { statuses: { kind: string; power: number }[] }): number {
  const st = card.statuses.find((s) => s.kind === "WEAKEN");
  if (!st) return 0;
  return Math.min(WEAKEN_MAX_STACKS, Math.max(1, st.power));
}

/** The damage multiplier for `n` stacks of WEAKEN. 1 when clean. */
export function weakenMult(n: number): number {
  return (1 - WEAKEN_PCT_PER_STACK / 100) ** n;
}

/** Discharge (ARC): the fraction of a card's CURRENT basic-attack damage it
 *  sheds to every opponent in reach at the end of each round — total damage
 *  divided by this. A tribe passive, but NOT a whole-tribe one: only ARC's
 *  MYTHIC and LEGENDARY carry it — Arc, GigaVolt and Jack Arc, three of the
 *  fourteen. It shipped across the whole tribe and was too wide: nine epic
 *  batteries each shedding 1 a round is a lot of free chip damage for nothing,
 *  and it is most of why BOLT took the top of the balance table.
 *
 *  CURRENT damage, so buffs feed it, and floored — a 3-damage battery sheds 0,
 *  which is right: rank-and-file ARC hums, it does not strike. Elecdroid sheds
 *  3 a round to everything in reach, which is what a mythic dynamo should read
 *  like. Reach is the card's own: adjacent for melee, RANGED_REACH otherwise —
 *  the same rule Bird Bomb's death blast uses. */
export const ARC_DISCHARGE_DIVISOR = 4;

/** OFF since 2026-12-13 (owner: "Commit B2"). With DAWN and DUSK trimmed to
 *  ~55% (P2), BOLT was the top element at 58.1%, and the owner wants the two
 *  end-game elements on top. Discharge was worth 2.5 of that (BOLT-only run,
 *  1,400 matches); together with BOLT_ELECTRIFY_ON_HIT it brings BOLT to
 *  52.8% on the canonical 8-core table. Set back to true to restore it on
 *  Arc, GigaVolt and Jack Arc: the hook and the card text both ask
 *  hasArcDischarge. */
export const ARC_DISCHARGE_ON: boolean = false;

/** Does this card actually carry ARC's Discharge?
 *
 *  THE ONE PLACE THAT RULE LIVES, and it is a function rather than a comment
 *  because it was written down twice and the copies drifted. The mechanic was
 *  narrowed to mythic and legendary in the engine's Cleanup loop; the CARD
 *  INSPECTOR kept its own `tribes.includes("ARC")` check and went on printing
 *  "ARC tribe — Discharge" on all sixteen. Thirteen cards advertised a passive
 *  they did not have, for four commits, and it read exactly like the
 *  restriction never shipped.
 *
 *  Both the Cleanup hook and the inspector call this now. A third caller should
 *  too — the rule is not "is it ARC", it is this. */
export function hasArcDischarge(def: CardDef): boolean {
  // Off for the collectible carriers (see ARC_DISCHARGE_ON), never for a Void
  // Tower boss: Overclock's tuning was measured with it, and the tower is not
  // part of the element-balance change that turned it off.
  if (!ARC_DISCHARGE_ON && !def.boss) return false;
  const tribes = def.tribe == null ? [] : Array.isArray(def.tribe) ? def.tribe : [def.tribe];
  return tribes.includes("ARC") && (def.rarity === "mythic" || def.rarity === "legendary");
}

/** Scorch stacks its BURN to here and no further. Uncapped, a multi-hit PYRO
 *  card would stack a lethal DOT off one attack and the aura would stop being
 *  chip damage. */
export const PYRO_BURN_STACK_CAP = 5;

/** How long Scorch's burn lasts, in rounds.
 *
 *  TWO, and it was one — which meant the fire went out the moment PYRO stopped
 *  swinging. A one-round BURN ticks once and expires, so Scorch only ever paid
 *  while its card was already landing hits, and a PYRO card that got blocked,
 *  pushed or killed left nothing behind at all. Every other element aura keeps
 *  working when its holder is not attacking; this one did not.
 *
 *  Aimed at the measurement, and at the bottom of the table rather than the
 *  top: PYRO fell to 43.0% when the AI learned to hold home slots for income
 *  (see `findAdvance`) — the worst-hit element of that change, because a plan
 *  built on chip damage and pressure is the one that suffers most when the
 *  other side is content to sit. Its own aura not persisting is the part of
 *  that worth fixing rather than compensating for elsewhere. */
export const PYRO_BURN_DURATION = 2;

/** Midnight Shade's first half: what fraction of its own DMG a dying DUSK card
 *  deals back to whoever killed it — its DMG divided by this. ONE, so all of it.
 *
 *  This dial has now been a third, a half, and none: killing a DUSK card costs
 *  the killer exactly what that card hit for. The reasoning behind the original
 *  cut still reads correctly — an aura that pays out for LOSING cards rewards
 *  the disposable-body element for what it is already best at — but DUSK has
 *  measured last every time since, by six points and more, and a fraction of a
 *  small printed DMG rounds away to nothing on precisely the cheap bodies the
 *  element is built out of.
 *
 *  What full damage buys is not really the number. It is that the trade becomes
 *  legible: a DUSK card's printed DMG is now what it costs to remove, so an
 *  opponent can read the price off the card before committing. Half of a
 *  printed 7 was a real cost that nothing on the board announced.
 *
 *  THE DODGE HALF IS STILL NOT RESTORED. That one stacks per corpse, scales
 *  with how badly the round went, and is what could make a bad round
 *  unwinnable. This one is flat, once per death, and cannot chain — the recoil
 *  is dealt by a card already off the board.
 *
 *  At a divisor of 1 the max(1, ...) floor below only does work for RIP, the
 *  one DUSK-aura carrier printing 0 DMG. */
/** HALF since 2026-10-01 (owner: "death dmg reduced to 50%"). */
export const DUSK_SHADE_DEATH_DIVISOR = 2;

/** Midnight Shade's second half: each DUSK card that falls thickens the shadows
 *  over its surviving DUSK allies by this much dodge chance. */
/** 3% a fallen DUSK card since 2026-10-01 (owner: "keep dusk's dodge stacking
 *  at 3%"), was 5. Still stacks to DUSK_SHADE_MAX_STACKS. */
export const DUSK_SHADE_PCT = 5; // back to 5 the same day (owner: "give the 5% dodge back")

/** And no further. DUSK is the disposable-body element — 7 of its cards cost 2
 *  or less and two of them are spawnable tokens — so it can put more corpses on
 *  the board in a round than anything else. Uncapped, a bad round for DUSK would
 *  hand it a dodge chance that made the NEXT round unwinnable. This is the half
 *  that scales with how badly the round went, so it stays capped even now that
 *  the death recoil has gone back to a half (DUSK_SHADE_DEATH_DIVISOR). Five
 *  stacks — a quarter of all incoming hits — is the ceiling. */
/** FOUR since 2026-12-14 (owner: "tame Dusk and Bore a little bit"), was 5,
 *  so the ceiling is 20% dodge, not 25%. The 5% a stack the owner restored on
 *  2026-10-01 is untouched; only how many fallen cards can stack is trimmed.
 *  DUSK-only runs: 5 -> 57.4%, 3 -> 53.4%. On the canonical 8-core table with
 *  EXOSTONE_STEAL_CAP 5 (same commit): dusk 55.6, dawn 55.0, bore 54.4. */
export const DUSK_SHADE_MAX_STACKS = 4;

// AQUA Flow Change — the three-way summon choice. The summon pick is PERMANENT.
//
// `blurb` is the summon pick (applyFlow below) and `tide` its echo every
// AQUA_TIDE_EVERY rounds (Cleanup's THE TIDE in phases.ts). The Flow Change
// menu prints both, and flow-menu.test.ts holds each to the number the engine
// actually applies — change a grant and its text together or the suite fails.
export type FlowMode = "water" | "ice" | "steam";
export const FLOW_MODES: Record<FlowMode, { label: string; blurb: string; tide: string }> = {
  water: { label: "Liquid", blurb: "+2 DMG", tide: "+1 DMG" },
  ice: { label: "Frozen", blurb: "+3 shields", tide: "+1 shield" },
  steam: { label: "Vapor", blurb: "+4 SP", tide: "+2 SP" },
};
/** Liquid's blurb on a card `liquidGivesHit` covers. */
export const LIQUID_HIT_BLURB = "+1 hit";
/** ...and on a 2- or 3-hit card, which takes +1 DMG rather than +2. */
export const LIQUID_MULTI_BLURB = "+1 DMG";

/** Liquid's DMG grant, per hit, for a card that does NOT take the extra hit.
 *
 *  +2 on a single-hit card, +1 on a card printing 2 or 3 hits (owner,
 *  2026-10-04): +2 PER HIT made a 2-hit card's pick worth +4 a volley and a
 *  3-hit card's +6, against +2 for everything else. The tide still adds its
 *  +1 per hit on top, so these cards grow along the way like the rest. */
export function liquidDmg(card: CardInstance): number {
  return getDef(card.defId).hits >= 2 ? 1 : 2;
}

/** True when Liquid should grant an extra hit rather than +2 DMG — i.e. the
 *  card already strikes multiple times, so a flat per-hit bonus would balloon
 *  (Vaporem 2×5, Sapphire 3×2, …). */
export function liquidGivesHit(card: CardInstance): boolean {
  return getDef(card.defId).hits >= MULTI_HIT_BONUS_MIN;
}

/** Apply the chosen Flow Change buff.
 *
 *  `permanent` (the SUMMON pick) grants a buff that never fades. This aura has
 *  now been all three things: round-scoped, which made it the weakest in the
 *  game; permanent; then timed at 3 rounds. It is permanent again because AQUA
 *  measured as the standing FLOOR of the element spread, and a boost that
 *  expires on a card that is still alive is the one aura in the set that gets
 *  weaker the longer a match runs — the opposite of what a floor element needs.
 *
 *  Round-scoped (`permanent = false`, `rounds = 0`) remains for DOWNPOUR, which
 *  re-picks Flow for every AQUA ally EVERY round. A permanent grant on that path
 *  would stack without limit — five rounds of Downpour would be +10 DMG or +20
 *  SP on the whole side — so it keeps the one-round version it was designed
 *  around. `rounds > 0` is no longer used by any caller; it is kept because it
 *  is the mechanism the timed experiment was built on and re-running that
 *  experiment should not mean rewriting this function.
 *
 *  The LIQUID split matters again now. A permanent +2 DMG on a multi-hit card is
 *  +2 PER HIT forever (Vaporem 2x5, Sapphire 3x2), which is why the permanent
 *  path grants +1 hit there instead — the guard the timed version was able to
 *  drop, and has to come back with it. */
export function applyFlow(card: CardInstance, mode: FlowMode, permanent = false, rounds = 0): void {
  // `timed` is the 3-round experiment's path. No caller reaches it any more —
  // the summon pick is permanent — but it is left wired so the middle ground is
  // one argument away rather than a rewrite. Pushed straight onto the same
  // `buffs` array applyTimedBuff uses (avoids an auras→combat import cycle); the
  // Cleanup that ticks those handles the expiry.
  const timed = rounds > 0;
  if (mode === "water") {
    // Liquid: +1 hit on multi-hit cards (avoids the per-hit +2 blowout),
    // otherwise +2 DMG. Only the TIMED grant may use flat +2 DMG for all — on a
    // buff that expires the multi-hit blowout does not need guarding against.
    // The permanent grant does, which is what the `liquidGivesHit` branch is.
    if (timed) card.buffs.push({ dmg: 2, sp: 0, rounds });
    else if (liquidGivesHit(card)) {
      if (permanent) card.hitsBonus += 1;
      else card.hitsBonusRound += 1;
    } else if (permanent) card.dmgBonus += liquidDmg(card);
    else card.dmgBonusRound += liquidDmg(card);
  } else if (mode === "ice") {
    card.curShields += 3;
    // tempShields is the round-scoped refund marker; a permanent OR timed grant
    // omits it (timed shields simply last until spent — no per-round shield timer).
    if (!permanent && !timed) card.tempShields += 3;
  } else if (mode === "steam") {
    if (timed) card.buffs.push({ dmg: 0, sp: 4, rounds });
    else if (permanent) card.spBonus += 4;
    else card.spBonusRound += 4;
  }
}
