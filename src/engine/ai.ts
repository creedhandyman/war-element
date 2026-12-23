// Rule-based opponent. A readable heuristic, not a search. Every intent it
// returns is validated through rules.ts, and it sees only what a player
// would see (its own hand + the board — it never reads P1's hand or deck).

import { styleOf } from "./suits";
import { skillOf } from "./skill";
import { bestBasicTarget } from "./target-value";
import { WEAKEN_PCT_PER_STACK } from "./auras";
import { getDef } from "../data/cards";
import { getSpell, spellPickKind } from "./spells";
import {
  boardCards,
  cardAt,
  effectiveDmg,
  effectiveMaxHp,
  homeSlotsHeld,
  isCaptured,
  printedBody,
  moveReachFor, enemyCards } from "./state";
import { effectiveBasicHits, hasEvasion, TARGETLESS_HANDLERS } from "./combat";
import {
  aoeRowsHit,
  canCastSpell,
  effectiveSpecialCost,
  spellAllyTargets,
  canFireSpecial,
  canFireTalent,
  canPlummet,
  plummetTargets,
  canMove,
  canSummon,
  canTarget,
  legalWallRows,
  openHomeSlots,
  spellEnemyTargets,
  validAllyTargets,
  specialTargets,
  validTargets,
  homeSlots,
  bestAimPick,
  domMap,
  matchesVsTarget,
  inBlast,
  isActionBlocked,
  isAirborne,
  howlReach,
} from "./rules";
import type {
  CardInstance,
  GameState,
  Intent,
  PlayerId,
  Pos,
  StatusKind,
  HandCard,
} from "./types";
import { enemyOf, homeRow, NEGATIVE_STATUSES, seatsOf, POOL_CARRYOVER_CAP } from "./types";
import { isImpassable, poiAt, poiRing, type PoiDef } from "../data/domination";

// ── mulligan ────────────────────────────────────────────────────────────────

/** Toss anything above the early curve; keep the 1–4 cost cards. */
export function aiMulligan(state: GameState, player: PlayerId = "P2"): string[] {
  return state.players[player].hand
    .filter((h) => getDef(h.defId).cost > 4)
    .map((h) => h.handId);
}

/** How many home slots the AI keeps occupied while it still has cards to buy.
 *
 *  EVERY SLOT BUT ONE, for an opponent that knows where its gold comes from
 *  (`farms`, skill.ts). Income is the round's base plus one gold per home slot
 *  held, and the base is ONE a round for the first five rounds — so each held
 *  slot is another whole base grant, and a full back line earns several times
 *  what a lone card does. The slot left open is the one the next summon lands
 *  in; when the row fills anyway, `homeJammed` walks a body out to make room.
 *
 *  It used to be ONE for everyone, on the note that higher values "measured
 *  worse: the AI camped". That does not reproduce on today's game. Re-measured
 *  over 512 sharp AI duels on the premade shelf — every suit pairing, both
 *  seats and both decks each way — keeping all but one beats the one-slot AI
 *  59.8% with the opening sprint left in. With the opening fixed as well
 *  (`OPENING_ROUNDS`):
 *
 *                             old AI       this
 *    home slots held, rd 1-5   0.33        1.40
 *    gold per round            3.3         4.8
 *    wins, head to head        23.2%       76.8%   (4x4 75.8, 5x5 77.7)
 *
 *  and no camping: timeouts 0 of 512. Two farming seats do play longer games —
 *  a sharp mirror runs 13.6 -> 18.0 rounds — which is the economy building, not
 *  a stall. Keeping 3 instead of 4 on the 5x5 measured the same (51.8% +/- 2.2),
 *  so the rule is the simple one. `learning` keeps one — see `farms`. */
function homeReserve(state: GameState, player: PlayerId): number {
  return skillOf(state, player).farms ? state.boardSize - 1 : 1;
}

/** How much gold the AI will wait for before calling a card in hand "buyable".
 *  Without this the reserve drops the moment the pool dips below the cheapest
 *  card, which is exactly the round it most needs the income. */
const HOME_RESERVE_LOOKAHEAD = 2;

/** THE OPENING IS NOT A STANDOFF. The stall-breaker (`aiPrepIntent`) fires when
 *  none of a seat's cards can reach anything, and moves regardless of the home
 *  reserve — the cure for two ranged lines camping their home rows until the
 *  round cap. But on the first rounds NOTHING can reach anything: the board is
 *  empty. So every opening read as a standoff, and every seat — Defense and
 *  Control included, the suits that are supposed to make you come to them —
 *  sent its first card sprinting across the board to take a home slot, then the
 *  next, and held 0.33 home slots on average through the first five rounds,
 *  earning little more than the one-gold base. A standoff is something that
 *  has been going on; five rounds is the first income bracket, when a held
 *  slot is worth most. */
const OPENING_ROUNDS = 5;

/** The home row is FULL and there is something to buy with the slot a move
 *  would open. Then a held slot is not income, it is the blockage: the reserve
 *  exists to fund the summon, and a summon that cannot land anywhere makes the
 *  gold it protects unspendable. See `findAdvance` for the deadlock this ends. */
function homeJammed(state: GameState, player: PlayerId): boolean {
  const me = state.players[player];
  const cheapest = me.hand.reduce((m, h) => Math.min(m, getDef(h.defId).cost), Infinity);
  return cheapest !== Infinity && cheapest <= me.gold + HOME_RESERVE_LOOKAHEAD
    && openHomeSlots(state, player).length === 0;
}

/** Would walking this card off its own home row spend the reserve?
 *
 *  One answer for every mover that could take it — the ordinary advance, the
 *  pathed press and the flanking step. The press and the flank used to ignore
 *  the reserve altogether, so a sharp seat's idle back line walked off its own
 *  income to line up a shot. What still may take a held card: a capture (the
 *  win condition itself), the jam release, and the stall-breaker's desperate
 *  advance once the opening is over — a genuine standoff outranks income.
 *
 *  Only while there is something left to BUY: gold you cannot spend is not
 *  income, it is a hoard, so an empty hand releases the whole row. */
function holdsHome(state: GameState, player: PlayerId, card: CardInstance): boolean {
  if (state.players[player].hand.length === 0) return false;
  if (!card.pos || card.pos.row !== homeRow(player, state.boardSize)) return false;
  if (homeJammed(state, player)) return false;
  return homeSlotsHeld(state, player) <= homeReserve(state, player);
}

// ── prep ────────────────────────────────────────────────────────────────────


/** The squares to try deploying into, BEST FIRST.
 *
 *  Outside Domination this is just the Home row, whose columns are equivalent.
 *
 *  Inside it, the four shrines are the only way onto the board and they are one
 *  per edge of the road cross — so the one you take decides which Points you can
 *  get to. Ordered by how close each is to a Point this side actually wants,
 *  which stops every seat driving at the map's first-declared shrine and
 *  crowding the top of the board regardless of where the fight is. */
function deploySlots(state: GameState, player: PlayerId): Pos[] {
  const slots = homeSlots(state, player);
  const m = domMap(state);
  if (!m) return slots;
  // ITS OWN DOOR FIRST. Sorting purely by distance to a wanted Point looks
  // right and is not: every shrine sits on an edge between two Points, so the
  // distances TIE, every tie fell to the map's declaration order, and all four
  // AI seats walked in through the same shrine — the whole table queueing at
  // one square while three stood empty.
  //
  // Each seat is anchored to the shrine at its own index, and the shrines are
  // one per edge, so four seats enter from four sides. Distance to what it
  // actually wants still orders the rest, which is what makes the fallback
  // sensible when its own door is taken.
  const seat = Math.max(0, seatsOf(state).indexOf(player));
  const anchor = m.shrines[seat % m.shrines.length];
  const isAnchor = (p: Pos) => !!anchor && p.row === anchor.row && p.col === anchor.col;
  const goals = pointGoals(state, player);
  const near = (p: Pos) => goals.length === 0 ? 0
    : Math.min(...goals.map((g) => Math.max(Math.abs(g.row - p.row), Math.abs(g.col - p.col))));
  return [...slots].sort((a, b) =>
    (isAnchor(a) ? -1 : 0) - (isAnchor(b) ? -1 : 0) || near(a) - near(b));
}

/** WHICH COLUMN a card comes in at, best first.
 *
 *  This used to be the lowest open one, every time, so a player could read the
 *  next summon off the board and aim at it before it landed. Now each square is
 *  judged for this card: something it can hit from there, not walking into a
 *  volley that kills it, and facing the fight rather than an empty lane.
 *
 *  Squares that come out level (all of them on the empty board of round one, and
 *  always for a `learning` seat, which does not read threat) are taken in an
 *  order that differs from match to match. It is worked out from the RNG cursor
 *  without MOVING it: the same position still gives the same answer, and no
 *  later coin lands differently for the AI having thought about it.
 *
 *  MEASURED: where a card lands is worth little. Against the lowest-column AI,
 *  768 matches each: this 51.3%, scattered at random 49.1%, safest square 49.7%
 *  (±3.5). It is here so the AI cannot be read, not to make it stronger. No
 *  element moved past luck over 11,200 matches (docs/claude/ai.md). */
function summonSquares(state: GameState, player: PlayerId, card: HandCard, slots: Pos[]): Pos[] {
  if (domMap(state) || slots.length < 2) return slots; // Domination ranks its own doors
  let mix = state.rngState >>> 0;
  for (const ch of card.handId) mix = (Math.imul(mix, 31) + ch.charCodeAt(0)) >>> 0;
  const turn = mix % slots.length;
  const reads = skillOf(state, player).readsThreat;
  const foes = reads ? enemyCards(state, player).filter((e) => e.curHp > 0) : [];
  const def = getDef(card.defId);
  const worth = (pos: Pos): number => {
    if (foes.length === 0) return 0;
    const body = printedBody("trial", player, card.defId, pos);
    const there = { ...state, cards: { ...state.cards, trial: body } };
    const targets = foes.filter((e) => canTarget(there, body, e, false, true)).length;
    const threat = threatAt(state, body, pos);
    const facing = Math.max(...foes.map((e) => state.boardSize - Math.abs(e.pos!.col - pos.col)));
    return targets * 4 - (threat >= def.hp + def.shields * 2 ? 6 : 0) - threat / 4 + facing / 2;
  };
  return slots
    .map((pos, i) => ({ pos, worth: worth(pos), order: (i + turn) % slots.length }))
    .sort((a, b) => b.worth - a.worth || a.order - b.order)
    .map((s) => s.pos);
}

/** One intent per call: summon > move > pass. */
export function aiPrepIntent(state: GameState, player: PlayerId = "P2"): Intent {
  // THE SEAT'S SUIT DECIDES ITS TASTE. Every branch below is the same ladder
  // the AI always walked; the style only changes what it reaches for first and
  // how willing it is to leave the wall. See suits.ts.
  const style = styleOf(state.seatSuits, player);
  // ...and how much of the game it knows. The style says what it WANTS; this
  // says what it can see coming. See skill.ts.
  const skill = skillOf(state, player);
  // 1. Summon into an open Home slot. WHICH card is the personality:
  //    biggest (the original), cheapest, toughest, or the casters first.
  const byCost = (a: HandCard, b: HandCard) => getDef(b.defId).cost - getDef(a.defId).cost;
  const wall = (d: ReturnType<typeof getDef>) => d.hp + d.shields * 2;
  const unsorted = state.players[player].hand.slice();
  const hand = !skill.readsCurve ? unsorted : unsorted.sort(
    style.summon === "cheapest"
      ? (a, b) => getDef(a.defId).cost - getDef(b.defId).cost
      : style.summon === "scaling"
        ? (a, b) => {
            // GROWTH FIRST. A card that gains DMG on a kill, or every N rounds,
            // is worth more the longer the game runs — which is the only form
            // of "long term" this economy actually pays out on.
            const grows = (x: HandCard) => {
              const d = getDef(x.defId);
              const k = d.onKill;
              return (k?.buffDmg || k?.buffHits || k?.buffMaxHp || k?.buffSp
                || d.roundTick?.buffDmgEveryN) ? 0 : 1;
            };
            return grows(a) - grows(b) || byCost(a, b);
          }
      : style.summon === "hardest"
        ? (a, b) => {
            const hit = (x: HandCard) => getDef(x.defId).dmg * getDef(x.defId).hits;
            return hit(b) - hit(a) || byCost(a, b);
          }
      : style.summon === "toughest"
        ? (a, b) => wall(getDef(b.defId)) - wall(getDef(a.defId)) || byCost(a, b)
        : style.summon === "caster"
          ? (a, b) => {
              // MAGES FIRST, then everything else — Supports no longer jump the
              // queue. Control means Specials and status, which is the Mage;
              // Support is HEALING, which is sustain, which is the wall's job.
              // Reaching for the healers first was Control quietly playing
              // Defense as well, and it measured like it.
              const rank = (x: HandCard) => (getDef(x.defId).cardClass === "Mage" ? 0 : 1);
              return rank(a) - rank(b) || byCost(a, b);
            }
          : byCost,
  );
  // ...and DIAMONDS may decline to spend at all. A hoarder that can only afford
  // the cheap end of its hand waits for the heavy end instead — but only for
  // `bankMaxRounds`, because an empty board is not a long game, it is a loss.
  //
  // AND ONLY WHILE THE BANK HAS ROOM. `POOL_CARRYOVER_CAP` truncates gold to 10
  // at the top of every Resource phase, BEFORE the round's income is added — so
  // a hoarder sitting on the cap burns its surplus every single round. It was
  // saving into a bucket with a hole in it, which is why it lost to everything
  // and to the turtle worst of all (42.3% against Defense over 300 games): all
  // of the tempo cost, and the payoff quietly deleted. Past the cap, spending IS
  // the thriftier move.
  const purse = state.players[player].gold;
  if (style.bankFor > 0 && purse < POOL_CARRYOVER_CAP
      && state.round <= style.bankMaxRounds && hand.length > 1) {
    const dearest = Math.max(...hand.map((h) => getDef(h.defId).cost));
    const affordable = hand
      .filter((h) => canSummon(state, player, h.handId, 0).ok
        || deploySlots(state, player).some((sl) => canSummon(state, player, h.handId, sl.col,
          state.domination ? sl.row : undefined).ok))
      .map((h) => getDef(h.defId).cost);
    const best = affordable.length ? Math.max(...affordable) : 0;
    // Nothing worth its while yet, and something on the board already holding
    // the line: bank the gold. With an EMPTY board it always deploys — a
    // hoarder with no bodies is just conceding the opening.
    if (best > 0 && best < dearest * style.bankFor && boardCards(state, player).length > 0) {
      const spellNow = skill.spells ? findSpellCast(state, player) : null;
      return spellNow ?? { type: "PASS", player };
    }
  }
  for (const h of hand) {
    // WHERE a card comes in. On a standard board these are the home-row columns,
    // ranked for this card by `summonSquares`.
    //
    // In Domination they are the four shrines — the only deploy squares in the
    // mode, shared by the whole table — and they are NOT interchangeable: each
    // sits at a different end of the road cross, so which one you take decides
    // which Points you can reach. `deploySlots` puts the useful one first.
    //
    // (There used to be a second loop over `neutralDeploySlots` here as a
    // fallback. It was dead: since deployment became shrines-only both
    // functions return the same four squares in the same order, so it re-tested
    // a list that had just been tested. The "own shrine, then a neutral one"
    // design it was written for no longer exists — every shrine is neutral.)
    for (const slot of summonSquares(state, player, h, deploySlots(state, player))) {
      if (canSummon(state, player, h.handId, slot.col, state.domination ? slot.row : undefined).ok) {
        return {
          type: "SUMMON", player, handId: h.handId, col: slot.col,
          ...(state.domination ? { row: slot.row } : {}),
        };
      }
    }
  }

  // Opening deployment is placement only — no spells, no captures, nothing to
  // move yet. Out of slots or out of gold means done.
  if (state.opening) return { type: "PASS", player };

  // 2. Cast a high-value spell (once per game each): a Cost-1 damage spell to
  //    secure a kill, or a Cost-4 wall over a row packed with opponents.
  const spell = skill.spells ? findSpellCast(state, player) : null;
  if (spell) return spell;

  // 3. DOMINATION plays a different game entirely — the board is the win
  //    condition, so the whole movement plan is "stand on the Points". It
  //    replaces the capture-and-advance steps below rather than adding to
  //    them: those aim at an enemy Home row this mode does not have.
  if (state.domination && !state.prep?.movedThisTurn) {
    const dom = findDominationMove(state, player);
    if (dom) return dom;
  }

  // 3. Capture step: an uncaptured enemy Home slot in reach is the win
  //    condition itself — take it. (Also the endgame stall-breaker: forward-
  //    only advancing never walks sideways along the enemy home row.)
  if (!state.domination && !state.prep?.movedThisTurn) {
    const grab = findCaptureMove(state, player);
    if (grab) return grab;
  }

  // 3. Advance one card toward the enemy Home if it looks survivable.
  //
  // CLUBS SKIPS THIS. It is the one step that is a genuine choice — the
  // capture above is the win condition and the standoff-breaker below is the
  // alternative to a guaranteed draw, so neither is optional and a defensive
  // seat still takes both. What Clubs declines is walking into the open
  // because the estimate says it would probably survive. SPADES goes the other
  // way and reaches for the closing move when the ordinary advance finds
  // nothing, rather than waiting for a total standoff to justify it.
  if (!state.domination && !state.prep?.movedThisTurn) {
    // (A reluctant seat therefore never makes room on a full home row either. Known,
    // and left: fixing it alone costs GALE 5 points. See docs/claude/ai.md.)
    const move = style.advance === "reluctant" ? null : findAdvance(state, player, false);
    if (move) return move;
    // The eager press is a PLAN — a pathed closing route, or a sidestep that
    // sets up a shot it does not have yet — so a learning opponent does not
    // reach for it. Spades still advances; it just does not scheme.
    if (style.advance === "eager" && skill.plans) {
      const press = findClosingMove(state, player) ?? findFlankingMove(state, player);
      if (press) return press;
    }
    // Stall-breaker: total standoff (none of our cards can reach anything) —
    // camping forever is a guaranteed non-win, so make progress toward the
    // capture win regardless of the threat estimate. Without this, two ranged
    // lines camp home rows (where nothing is targetable) until the round cap.
    // ...but not in the OPENING, where nothing can reach anything because the
    // board is still empty — see `OPENING_ROUNDS`.
    const standoff = boardCards(state, player).every(
      (c) => validTargets(state, c.instanceId).length === 0,
    );
    if (standoff && state.round > OPENING_ROUNDS) {
      const desperate = findAdvance(state, player, true) ?? findClosingMove(state, player);
      if (desperate) return desperate;
    }
    // A step to the side can be the difference between standing there and
    // fighting — see findFlankingMove. AFTER the stall-breaker, and that order
    // is the whole reason the first two attempts at this failed the smoke
    // suite: with the flank tried first, two camped ranged lines each had an
    // idle card that could always find a better angle, so `standoff` never got
    // a turn, nobody ever advanced, and matches ran to the round cap. When the
    // WHOLE army is idle the answer is to close the distance; a sidestep is for
    // the card that is idle while the rest of the board is fighting.
    // Gated with the press above, and AFTER the stall-breaker either way: the
    // standoff escape is survival, not skill, and every opponent keeps it.
    const flank = skill.plans ? findFlankingMove(state, player) : null;
    if (flank) return flank;
  }

  return { type: "PASS", player };
}

/**
 * Cast a spell from the AI's spellbook if it's clearly worth the one-shot:
 * a damage spell that finishes an opponent (prefer an invader on our Home),
 * or a wall over the placeable row holding the most opponents (≥2).
 */
/** Total HP the caster side is missing — the yardstick for whether a heal is
 *  worth spending a one-shot spell on. */
function woundedTotal(state: GameState, player: PlayerId): number {
  return boardCards(state, player).reduce(
    (a, c) => a + Math.max(0, effectiveMaxHp(state, c) - c.curHp),
    0,
  );
}

/** How many of the caster cards carry a negative status right now. */
/** How many negative statuses a card is carrying — the "who needs the cleanse
 *  most" score. */
function countNegative(card: CardInstance): number {
  return card.statuses.filter((s) => NEGATIVE_STATUSES.includes(s.kind)).length;
}

function afflictedCount(state: GameState, player: PlayerId): number {
  return boardCards(state, player).filter(
    (c) => c.curHp > 0 && c.statuses.some((x) => NEGATIVE_STATUSES.includes(x.kind)),
  ).length;
}

/** Does this card satisfy an AoE spell double-damage rider? */
function matchesDoubleIf(target: CardInstance, cond: StatusKind | "noShields"): boolean {
  return cond === "noShields"
    ? target.curShields <= 0
    : target.statuses.some((s) => s.kind === cond);
}

/**
 * Pick a spell to cast, across EVERY spell kind.
 *
 * Spells are one-shot for the whole game, so each branch carries a threshold it
 * has to clear before spending one — otherwise the AI dumps its entire book on
 * round one for marginal value. Ordered by how decisive the effect is rather
 * than by cost.
 *
 * Previously only `damage` and `wall` were considered, so 28 of the 46 spells
 * in the game (heal, aoe, field, convert, choice — 61% of the book) were dead
 * weight in the AI hands. That also meant no balance run ever exercised them.
 */
function findSpellCast(state: GameState, player: PlayerId): Intent | null {
  const p = state.players[player];
  const book = p.spellbook.filter((s) => !s.used);
  if (book.length === 0) return null;
  const myHome = homeRow(player, state.boardSize);
  const foes = enemyCards(state, player).filter((c) => c.curHp > 0);
  const mine = boardCards(state, player).filter((c) => c.curHp > 0);
  const affordable = book.filter((s) => p.magicPool >= getSpell(s.defId).cost);
  const of = (kind: string) => affordable.filter((s) => getSpell(s.defId).kind === kind);

  // 0. BATTLE COMMANDS (DAWN) -> an order to your own line. These have to come
  //    FIRST and be matched on the field rather than the kind, because a command
  //    borrows a kind for the tray's colour (Charge is "damage", Retreat is
  //    "heal") while carrying none of what those branches read: no `dmg`, no
  //    `allyHeal`, no ally target, no row. Every branch below skipped them, so
  //    all three were dead to the AI from the moment they shipped — the spell
  //    sat in the book for the whole match and was never cast once.
  for (const slot of affordable) {
    const spell = getSpell(slot.defId);
    const c = spell.command;
    if (!c) continue;
    let army = boardCards(state, player).filter((a) => a.curHp > 0 && a.pos);
    if (c.sameElement) army = army.filter((a) => getDef(a.defId).element === spell.element);
    if (army.length === 0) continue;
    // Same ordering the resolver uses — nearest the enemy first — so the AI
    // judges the order on the cards that will actually receive it.
    const mineHome = homeRow(player, state.boardSize);
    army = [...army].sort((a, b) => Math.abs(b.pos!.row - mineHome) - Math.abs(a.pos!.row - mineHome));
    const ordered = c.max != null ? army.slice(0, c.max) : army;
    // A capped command is now REFUSED without picks, so the AI names its own —
    // the same nearest-first pair it was already judging the order on. Without
    // this the check below starts failing and all three commands go dead to the
    // AI again, which is the exact bug the comment above this loop records.
    const cmdOpts = c.max != null ? { targetIds: ordered.map((a) => a.instanceId) } : {};

    if (c.strike) {
      // Worth the one-shot only when the order actually connects. Measured from
      // where each card will BE — a step forward is part of the command, so
      // judging from where it stands now would refuse a Charge whose whole
      // point is to close the distance first.
      const step = c.step ?? 0;
      const dir = player === "P1" ? -1 : 1;
      const connects = ordered.filter((a) => {
        const row = Math.max(0, Math.min(state.boardSize - 1, a.pos!.row + step * dir));
        const ghost: CardInstance = { ...a, pos: { ...a.pos!, row } as Pos };
        return enemyCards(state, player).some(
          (e) => e.curHp > 0 && canTarget(state, ghost, e),
        );
      }).length;
      if (connects >= 2 && canCastSpell(state, player, spell.id, cmdOpts).ok)
        return { type: "CAST_SPELL", player, spellId: spell.id, ...cmdOpts };
      continue;
    }

    if ((c.step ?? 0) < 0) {
      // Retreat: spend it to save a line that is about to break, not to shuffle
      // a healthy one. Two or more cards standing in lethal incoming damage.
      const dying = ordered.filter(
        (a) => threatAt(state, a, a.pos!) >= a.curHp + a.curShields * 2,
      ).length;
      if (dying >= 2 && canCastSpell(state, player, spell.id, cmdOpts).ok)
        return { type: "CAST_SPELL", player, spellId: spell.id, ...cmdOpts };
    }
  }

  // 1. Damage spell -> secure a kill. One-shot economy: only for an actual kill.
  const enemies = spellEnemyTargets(state, player);
  for (const slot of of("damage")) {
    const spell = getSpell(slot.defId);
    const dmg = spell.dmg ?? 0;
    const pen = Boolean(spell.pen);
    const killable = enemies.filter((t) => estimateVolley(dmg, 1, pen, t) >= t.curHp);
    if (killable.length === 0) continue;
    // Prefer finishing an invader parked on our Home row, else the lowest HP.
    // (Not in Domination: there is no Home row there — see chooseBattleAction.)
    const target =
      killable.find((t) => !state.domination && t.pos!.row === myHome) ??
      killable.reduce((b, t) => (t.curHp < b.curHp ? t : b));
    if (canCastSpell(state, player, spell.id, { targetId: target.instanceId }).ok)
      return { type: "CAST_SPELL", player, spellId: spell.id, targetId: target.instanceId };
  }

  // 2. AoE -> the row (or board) where it does the most work. Scored on real
  //    damage against real HP so it fires on a cluster it can actually hurt
  //    rather than on a headcount; a kill counts double.
  for (const slot of of("aoe")) {
    const spell = getSpell(slot.defId);
    // A ROW HEAL borrows the area kind for its row pick (Sprout) and carries none
    // of what this loop reads, no damage and no opponent to count, so it scored
    // zero on every row and was never cast. Scored on the HP it would mend
    // instead, against the same bar the heal branch uses.
    if (spell.allyHealInArea) {
      const heal = spell.allyHealInArea;
      let healRow = -1;
      let mostMended = Math.max(4, heal) - 1;
      for (let r = 0; r < state.boardSize; r++) {
        if (!canCastSpell(state, player, spell.id, { row: r }).ok) continue;
        const rows = aoeRowsHit(spell, r);
        const mended = mine
          .filter((a) => a.pos && rows.includes(a.pos.row) && getDef(a.defId).element === spell.element
            && !a.statuses.some((st) => st.kind === "SEAL"))
          .reduce((sum, a) => sum + Math.min(heal, Math.max(0, effectiveMaxHp(state, a) - a.curHp)), 0);
        if (mended > mostMended) {
          mostMended = mended;
          healRow = r;
        }
      }
      if (healRow >= 0) return { type: "CAST_SPELL", player, spellId: spell.id, row: healRow };
      continue;
    }
    const dmg = spell.dmg ?? 0;
    const pen = Boolean(spell.pen);
    const score = (hit: CardInstance[]) =>
      hit.reduce((a, t) => {
        const raw = spell.doubleIf && matchesDoubleIf(t, spell.doubleIf) ? dmg * 2 : dmg;
        const dealt = estimateVolley(raw, 1, pen, t);
        // What it LEAVES on a survivor counts too. FREEZE, WEAKEN and SLEEP deal no
        // damage, so a damage-only score rated every row zero and a status sweep
        // was never cast (Frost Patch, Downdraft, Sand Trap, Gale Force).
        const rider = dealt < t.curHp && spell.status
          ? statusValue(state, t, spell.status.kind, spell.status.power, spell.status.duration) + (spell.push ? 1 : 0)
          : 0;
        return a + Math.min(dealt, t.curHp) + (dealt >= t.curHp ? t.curHp : 0) + rider;
      }, 0);
    if (spell.area === "board") {
      // No pick to make. Worth a one-shot once it lands on two or more bodies.
      if (foes.length >= 2 && canCastSpell(state, player, spell.id).ok)
        return { type: "CAST_SPELL", player, spellId: spell.id };
      continue;
    }
    let bestRow = -1;
    // Damage has always cleared a bar of zero. A sweep that deals none has to buy
    // back its magic, about three points of prevented damage for every two it
    // costs, or it gets spent on two bodies that were never going to hurt anyone.
    let best = dmg > 0 ? 0 : spell.cost * 1.5;
    for (let r = 0; r < state.boardSize; r++) {
      if (!canCastSpell(state, player, spell.id, { row: r }).ok) continue;
      const hit = foes.filter(
        (e) => e.pos!.row === r || (spell.area === "tworows" && e.pos!.row === r + 1),
      );
      if (hit.length < 2) continue; // one body does not justify a one-shot
      const v = score(hit);
      if (v > best) {
        best = v;
        bestRow = r;
      }
    }
    if (bestRow >= 0)
      return { type: "CAST_SPELL", player, spellId: spell.id, row: bestRow };
  }

  // 3. Wall -> the legal row holding the most opponents (2+).
  for (const slot of of("wall")) {
    const spell = getSpell(slot.defId);
    let bestRow = -1;
    let bestCount = 1; // require at least 2 to justify the one-shot
    for (const r of legalWallRows(state, player, spell)) {
      const count = foes.filter((e) => e.pos!.row === r).length;
      if (count > bestCount) {
        bestCount = count;
        bestRow = r;
      }
    }
    if (bestRow >= 0 && canCastSpell(state, player, spell.id, { row: bestRow }).ok)
      return { type: "CAST_SPELL", player, spellId: spell.id, row: bestRow };
  }

  // 4. Field -> a board-wide, multi-round buff. Only one per side at a time, so
  //    hold it until there is a board worth buffing rather than an empty one.
  for (const slot of of("field")) {
    const spell = getSpell(slot.defId);
    if (mine.length < 2) continue;
    if (canCastSpell(state, player, spell.id).ok)
      return { type: "CAST_SPELL", player, spellId: spell.id };
  }

  // 5. Heal / support -> once the side has taken real damage, or a cleanse has
  //    two or more afflicted allies to clear. The threshold stops it burning a
  //    one-shot to top a card up by a point.
  for (const slot of of("heal")) {
    const spell = getSpell(slot.defId);
    const worth = (spell.allyHeal ?? 0) + (spell.allyHealIfRooted ?? 0);
    const cleansing = (spell.cleanse ?? 0) > 0 && afflictedCount(state, player) >= 2;
    // A DAMAGE boost (Shadow Step) is not a bandage: it waits for an ally with
    // something to hit, and goes to the one landing the most hits, since the
    // bonus is paid on each.
    // Something to HIT: a healer's hurt friend is not, and a sleeper hits nobody.
    const uses = (c: CardInstance) =>
      (!isActionBlocked(c) && validTargets(state, c.instanceId).some((t) => t.owner !== player)
        ? effectiveBasicHits(c, state) : 0);
    if (spell.allyDmg) {
      if (!spellAllyTargets(state, player, spell).some((c) => uses(c) > 0)) continue;
    } else if (!cleansing && woundedTotal(state, player) < Math.max(4, worth)) continue;
    // These AIM now rather than auto-resolving, so the AI names its ally like
    // a player does. It FIZZLES when the caster has none of that element on the
    // board, and a fizzle still spends the one-shot — so require a target.
    const kin = spellAllyTargets(state, player, spell);
    if (kin.length === 0) continue;
    // Neediest kin: a cleanse wants the most afflicted card, everything else
    // wants the one closest to dying.
    const pick = kin
      .slice()
      .sort((a, b) =>
        spell.allyDmg && uses(a) !== uses(b) ? uses(b) - uses(a) :
        cleansing
          ? countNegative(b) - countNegative(a)
          : a.curHp / a.maxHp - b.curHp / b.maxHp,
      )[0];
    const opts = spellPickKind(spell) === "ally" ? { targetId: pick.instanceId } : {};
    if (canCastSpell(state, player, spell.id, opts).ok)
      return { type: "CAST_SPELL", player, spellId: spell.id, ...opts };
  }

  // 6. Trap -> a mine on the square the opponent most wants to walk onto. It
  //    never expires, so there is no rush, but it is worth laying once there is
  //    an enemy on the board that might actually move.
  //
  //    Scored by how likely a square is to be STEPPED ON: its own uncaptured
  //    Home slots first (an invader has to stand there to capture, and that is
  //    the one move it cannot decline), then squares adjacent to advancing
  //    enemies. A trap on an unreachable square is a wasted one-shot.
  for (const slot of of("trap")) {
    const spell = getSpell(slot.defId);
    if (foes.length === 0) continue;
    const home = homeRow(player, state.boardSize);
    let best: Pos | null = null;
    let bestScore = 0;
    for (let row = 0; row < state.boardSize; row++) {
      for (let col = 0; col < state.boardSize; col++) {
        if (!canCastSpell(state, player, spell.id, { row, col }).ok) continue;
        // A mine on ground nothing can ever step on is a wasted one-shot, and a
        // citadel is empty enough to look like a fine square from here.
        if (domMap(state) && isImpassable(domMap(state)!, row, col)) continue;
        // The square the opponent is obliged to enter. On a standard board that
        // is an uncaptured Home slot — an invader has to stand there to capture,
        // and it is the one move it cannot decline. In Domination there is no
        // capture and no Home row that means anything; the compelled squares are
        // the Point rings, which is what `poiTraffic` scores.
        let score = state.domination
          ? poiTraffic(state, player, row, col)
          : row === home && !isCaptured(state, row, col) ? 6 : 0;
        // ...otherwise, how many enemies could reach it on their next move?
        for (const e of foes) {
          const d = Math.max(Math.abs(e.pos!.row - row), Math.abs(e.pos!.col - col));
          if (d <= moveReachFor(state, e)) score += 3;
          else if (d <= moveReachFor(state, e) + 1) score += 1;
        }
        if (score > bestScore) {
          bestScore = score;
          best = { row, col } as Pos;
        }
      }
    }
    if (best && bestScore >= 3)
      return { type: "CAST_SPELL", player, spellId: spell.id, row: best.row, col: best.col };
  }

  // 7. Repositioning (Rewire, Full Reroute) -> pull a card that is about to die
  //    out of reach, or push one onto an uncaptured enemy Home slot. Both cost a
  //    one-shot, so they need a real reason: a card under lethal threat, or a
  //    capture that wins ground.
  for (const slot of [...of("convert")]) {
    const spell = getSpell(slot.defId);
    if (!spell.swapAllies && !spell.rerouteCount) continue;
    const mine = boardCards(state, player).filter((c) => c.curHp > 0);
    if (mine.length < (spell.swapAllies ? 2 : 1)) continue;
    // Who is in the most danger where they stand?
    const scored = mine
      .map((c) => ({ c, risk: threatAt(state, c, c.pos!) - (c.curHp + c.curShields * 2) }))
      .sort((a, b) => b.risk - a.risk);
    const doomed = scored[0];
    if (!doomed || doomed.risk < 0) continue; // nobody is actually losing the trade
    if (spell.rerouteCount) {
      // Move it somewhere nothing can reach it; take an open enemy Home slot if
      // one is going spare, since that is the win condition itself.
      const enemyHome = homeRow(enemyOf(player), state.boardSize);
      const dm = domMap(state);
      let best: Pos | null = null;
      let bestRisk = doomed.risk;
      for (let r = 0; r < state.boardSize; r++)
        for (let c = 0; c < state.boardSize; c++) {
          if (cardAt(state, r, c) || isCaptured(state, r, c)) continue;
          // A citadel is empty and unreachable, so it scored like open ground
          // and could win this scan outright — at which point `canCastSpell`
          // refused the square below and the AI cast NOTHING. A wasted turn that
          // looked like a decision.
          if (dm && isImpassable(dm, r, c)) continue;
          const risk = threatAt(state, doomed.c, { row: r, col: c } as Pos) - (doomed.c.curHp + doomed.c.curShields * 2);
          // What the destination is WORTH, beyond being safe.
          //
          // On a standard board that is an enemy Home slot — the win condition
          // itself. In Domination it is a Point we do not hold (dropping a body
          // onto a ring contests it) and, for a card that is hurt, the Well:
          // this spell is cast on something about to die, and the Well is the
          // one square on the map that mends it.
          let worth = 0;
          if (state.domination && dm) {
            const poi = poiAt(dm, r, c);
            if (poi && state.domination.held[poi.id] !== player) worth -= 6;
            const hurt = doomed.c.curHp * 2 <= effectiveMaxHp(state, doomed.c);
            if (hurt && dm.well && dm.well.at.row === r && dm.well.at.col === c) worth -= 4;
          } else if (r === enemyHome) {
            worth -= 6; // treat a capture as worth taking
          }
          if (risk + worth < bestRisk) { bestRisk = risk + worth; best = { row: r, col: c } as Pos; }
        }
      if (best && canCastSpell(state, player, spell.id, { targetIds: [doomed.c.instanceId], slots: [best] }).ok)
        return { type: "CAST_SPELL", player, spellId: spell.id, targetIds: [doomed.c.instanceId], slots: [best] };
      continue;
    }
    // Rewire: trade places with the safest ally, so the hurt one steps back.
    const safest = scored[scored.length - 1];
    if (safest && safest.c.instanceId !== doomed.c.instanceId &&
        canCastSpell(state, player, spell.id, { targetIds: [doomed.c.instanceId, safest.c.instanceId] }).ok)
      return {
        type: "CAST_SPELL", player, spellId: spell.id,
        targetIds: [doomed.c.instanceId, safest.c.instanceId],
      };
  }

  // 8. Convert -> Magic into Gold. Only when something in hand is
  //    unaffordable now and the conversion would actually unlock it.
  for (const slot of of("convert")) {
    const spell = getSpell(slot.defId);
    const cheapest = p.hand.reduce((m, h) => Math.min(m, getDef(h.defId).cost), Infinity);
    const gain = spell.gainGold ?? 0;
    const stuck =
      cheapest !== Infinity && p.gold < cheapest && p.gold + gain >= cheapest;
    if (!stuck) continue;
    if (canCastSpell(state, player, spell.id).ok)
      return { type: "CAST_SPELL", player, spellId: spell.id };
  }

  // 8b. Special discounts (Recon Ping, System Override) -> when the magic they
  //     save this round is more than they cost. Both are filed as `convert`
  //     because neither aims at anything, and neither converts: the two branches
  //     above look for a swap, a reroute or gold, so the AI never cast either.
  for (const slot of of("convert")) {
    const spell = getSpell(slot.defId);
    const cut = spell.specialDiscountRound ?? 0;
    if (cut <= 0 || p.magicPool - spell.cost < 1) continue;
    let saved = 0;
    for (const c of mine) {
      const d = getDef(c.defId);
      if (!d.special || d.special.talent) continue;
      const why = canFireSpecial(state, c.instanceId);
      const recharging = !why.ok && (why.reason ?? "").startsWith("Special is recharging");
      if (!why.ok && why.reason !== "Not enough magic" && !(spell.clearCooldowns && recharging)) continue;
      // A Special refused on magic or cooldown never reached its target check.
      if (!why.ok && d.special.targetSide !== "self" && !TARGETLESS_HANDLERS.has(d.special.handler)
          && specialTargets(state, c.instanceId).length === 0) continue;
      const now = c.freeSpecial ? 0 : effectiveSpecialCost(state, c, d.special.cost);
      saved += now - Math.max(Math.min(now, 1), now - cut);
      // A Special that System Override readies is a whole extra cast.
      if (recharging) saved += now;
    }
    if (saved > spell.cost && canCastSpell(state, player, spell.id).ok)
      return { type: "CAST_SPELL", player, spellId: spell.id };
  }

  // 9. Choice (Chill) -> attack mode when it kills, else shield an ally while
  //    the board is under real pressure. Never cast for nothing.
  for (const slot of of("choice")) {
    const spell = getSpell(slot.defId);
    const dmg = spell.dmg ?? 0;
    const kill = enemies.find((t) => estimateVolley(dmg, 1, Boolean(spell.pen), t) >= t.curHp);
    if (
      kill &&
      canCastSpell(state, player, spell.id, { targetId: kill.instanceId, mode: "attack" }).ok
    )
      return {
        type: "CAST_SPELL",
        player,
        spellId: spell.id,
        targetId: kill.instanceId,
        mode: "attack",
      };
    // Shield mode now aims too — brace the ally closest to dying.
    const kin = spellAllyTargets(state, player, spell)
      .slice()
      .sort((a, b) => a.curHp / a.maxHp - b.curHp / b.maxHp)[0];
    if (
      kin &&
      woundedTotal(state, player) >= 6 &&
      canCastSpell(state, player, spell.id, { mode: "shield", targetId: kin.instanceId }).ok
    )
      return { type: "CAST_SPELL", player, spellId: spell.id, mode: "shield", targetId: kin.instanceId };
  }
  return null;
}

/** Move a healthy card onto an uncaptured, open enemy Home slot if one is in reach. */

// ── DOMINATION ────────────────────────────────────────────────────────────
// The AI's whole plan is "walk at the enemy Home row and stand on it", because
// on every other board that IS the win condition. Domination has no Home row
// and no capture: it is won by holding three of four Points for three rounds.
// Pointed at a row that means nothing, the AI marched its army at one edge of
// the map and lost on a clock it never knew was running.
//
// So in that mode it plays a different game, and these are its rules.

/** The Points this side should be going for, best first.
 *
 *  A Point you do not hold is worth more than one you do — taking a fourth is
 *  how the match ends, and defending a Point nobody is contesting is a card
 *  standing still. Contested Points come next, because losing one you already
 *  hold costs the streak AND the income. */
function pointsWanted(state: GameState, player: PlayerId): PoiDef[] {
  const m = domMap(state);
  const dom = state.domination;
  if (!m || !dom) return [];
  const mine = (p: PoiDef) => dom.held[p.id] === player;
  const contested = (p: PoiDef) => poiRing(p).some((s) => {
    const occ = cardAt(state, s.row, s.col);
    return occ != null && occ.curHp > 0 && occ.owner !== player;
  });
  const notMine = m.pois.filter((p) => !mine(p));
  const underThreat = m.pois.filter((p) => mine(p) && contested(p));

  // EVERY SEAT WANTS SOMETHING DIFFERENT, or all of them walk at the same
  // square. One brain plays all the AI seats, so without this they shared one
  // preference order — the map's declaration order — and a four-player game was
  // three opponents queueing for Point A while the other three stood empty.
  //
  // Two axes, both derived from the seat's own index so they need no new state
  // and replay identically:
  //
  //   WHERE IT LIVES. Each seat is anchored to the shrine it comes in at, and
  //   the shrines sit one per edge — so seat order maps to a corner and the
  //   Points get sorted by distance from it. Four seats, four different first
  //   choices, and each one's plan starts where its reinforcements arrive.
  //
  //   WHAT IT WANTS. Alternate seats are EXPANDERS or HOLDERS. An expander goes
  //   for ground it does not have; a holder answers the fight on ground it does,
  //   and only then looks outward. Two temperaments is enough to stop a table
  //   playing in lockstep without inventing four scripted personalities.
  const seat = Math.max(0, seatsOf(state).indexOf(player));
  const anchor = m.shrines[seat % m.shrines.length];
  const near = (p: PoiDef) => anchor
    ? Math.max(Math.abs(p.centre.row - anchor.row), Math.abs(p.centre.col - anchor.col))
    : 0;
  // Distance alone is not enough to separate them. Each shrine is equidistant
  // from TWO Points — it sits on an edge, between them — so every seat tied,
  // every tie fell to declaration order, and the map's last Point was nobody's
  // first choice and went uncontested.
  //
  // So the seats CLAIM in order: each takes the nearest Point no earlier seat
  // has claimed. Greedy rather than optimal, and it does not need to be optimal
  // — it needs to be different, and on this map it hands out all four.
  const claimed = new Set<string>();
  let primary: PoiDef | undefined;
  const order = seatsOf(state);
  for (let i = 0; i < order.length; i++) {
    const a = m.shrines[i % m.shrines.length];
    const pick = [...m.pois]
      .filter((p) => !claimed.has(p.id))
      .sort((x, y) =>
        (Math.max(Math.abs(x.centre.row - a.row), Math.abs(x.centre.col - a.col))
          - Math.max(Math.abs(y.centre.row - a.row), Math.abs(y.centre.col - a.col)))
        || m.pois.indexOf(x) - m.pois.indexOf(y))[0];
    if (!pick) break;
    claimed.add(pick.id);
    if (i === seat) primary = pick;
  }
  const byHome = (a: PoiDef, b: PoiDef) =>
    (a.id === primary?.id ? -1 : 0) - (b.id === primary?.id ? -1 : 0) || near(a) - near(b);
  const holder = seat % 2 === 1;
  const want = holder
    ? [...underThreat.sort(byHome), ...notMine.sort(byHome)]
    : [...notMine.sort(byHome), ...underThreat.sort(byHome)];
  // Holding everything, uncontested: spread out rather than freeze. Standing
  // still is how a side that is ahead lets the clock take it back — and it
  // spreads from its OWN corner, so the seats still do not overlap.
  return want.length > 0 ? want : [...m.pois].sort(byHome);
}

/** Every square worth standing on: the rings of the Points worth having. */
export function pointGoals(state: GameState, player: PlayerId): Pos[] {
  const m = domMap(state);
  if (!m) return [];
  return pointsWanted(state, player)
    .flatMap((p) => poiRing(p))
    .filter((s) => !isImpassable(m, s.row, s.col)
      && s.row >= 0 && s.row < state.boardSize && s.col >= 0 && s.col < state.boardSize);
}

/** Is this card already doing its job — standing on a ring the side has not
 *  yet secured? Moving it off would hand the Point straight back, which is the
 *  same oscillation `isMidCapture` exists to prevent on a standard board. */
function holdingAPoint(state: GameState, card: CardInstance, player: PlayerId): boolean {
  const m = domMap(state);
  const dom = state.domination;
  if (!m || !dom || !card.pos) return false;
  const poi = poiAt(m, card.pos.row, card.pos.col);
  if (!poi) return false;
  // Standing on a Point that is not securely ours: stay. Standing on one we
  // hold uncontested is a card that may go and take another.
  if (dom.held[poi.id] !== player) return true;
  return poiRing(poi).some((s) => {
    const occ = cardAt(state, s.row, s.col);
    return occ != null && occ.curHp > 0 && occ.owner !== player;
  });
}

/** How badly the OPPOSITION wants to stand on this square, in Domination.
 *
 *  Both the trap and the reroute used to answer this with a Home row — "the
 *  square an invader is obliged to enter, because that is how it wins". On this
 *  map nobody is obliged to enter a Home row; it is ordinary ground and the win
 *  is elsewhere. The squares that are actually compelled are the Point RINGS:
 *  you cannot hold a Point without a body standing on one, so that is where the
 *  traffic is and where a mine is worth laying.
 *
 *  A ring we do NOT hold scores highest — that is ground they have to keep
 *  walking onto, either to take it or to keep it. A ring we DO hold scores less
 *  but not nothing, because they still have to come to us to break it. */
function poiTraffic(state: GameState, player: PlayerId, row: number, col: number): number {
  const m = domMap(state);
  const dom = state.domination;
  if (!m || !dom) return 0;
  if (isImpassable(m, row, col)) return 0;
  const poi = poiAt(m, row, col);
  if (!poi) return 0;
  return dom.held[poi.id] === player ? 3 : 6;
}

/** Step ONTO a Point. The Domination equivalent of the capture step: the square
 *  that wins the game is the square to be standing on. */
function findPointMove(state: GameState, player: PlayerId): Intent | null {
  const goals = pointGoals(state, player);
  if (goals.length === 0) return null;
  const movers = boardCards(state, player)
    .filter((c) => c.curHp > 0 && moveReachFor(state, c) > 0)
    .filter((c) => !holdingAPoint(state, c, player))
    .sort((a, b) => b.curHp + b.curShields * 2 - (a.curHp + a.curShields * 2));
  for (const mover of movers) {
    for (const to of goals) {
      if (!canMove(state, player, mover.instanceId, to).ok) continue;
      // Do not feed a body into a square that kills it for nothing — a corpse
      // holds no ground. Unless nothing can reach it, in which case it is free.
      const threat = threatAt(state, mover, to);
      if (threat === 0 || threat < mover.curHp + mover.curShields * 2)
        return { type: "MOVE", player, instanceId: mover.instanceId, to };
    }
  }
  return null;
}

/** A hurt card walks to the Well. It heals 2 a round for 3 rounds and keeps
 *  healing after the card leaves, so this is a detour that pays for itself —
 *  and the Well sits at the crossroads, which is on the way to everything. */
function findWellMove(state: GameState, player: PlayerId): Intent | null {
  const m = domMap(state);
  if (!m?.well) return null;
  const at = m.well.at;
  if (cardAt(state, at.row, at.col)) return null; // taken
  const hurt = boardCards(state, player)
    .filter((c) => c.curHp > 0 && moveReachFor(state, c) > 0)
    .filter((c) => (c.regenRoundsLeft ?? 0) === 0)
    .filter((c) => c.curHp * 2 <= effectiveMaxHp(state, c))   // at or under half
    .filter((c) => !holdingAPoint(state, c, player))
    .sort((a, b) => a.curHp / effectiveMaxHp(state, a) - b.curHp / effectiveMaxHp(state, b));
  for (const mover of hurt) {
    if (canMove(state, player, mover.instanceId, at as Pos).ok)
      return { type: "MOVE", player, instanceId: mover.instanceId, to: at as Pos };
  }
  return null;
}

/** Walk toward the Points when none is in reach this turn. Same BFS the
 *  standard board uses to close on a Home row, pointed at the right squares. */
function findPointApproach(state: GameState, player: PlayerId): Intent | null {
  const goals = pointGoals(state, player);
  if (goals.length === 0) return null;
  const distToGoal = (p: Pos) => bfsDistance(state, p, goals);
  const movers = boardCards(state, player)
    .filter((c) => c.curHp > 0 && moveReachFor(state, c) > 0)
    .filter((c) => !holdingAPoint(state, c, player))
    .sort((a, b) => distToGoal(a.pos!) - distToGoal(b.pos!));
  for (const mover of movers) {
    let best: Pos | null = null;
    let bestDist = distToGoal(mover.pos!);
    for (let row = 0; row < state.boardSize; row++)
      for (let col = 0; col < state.boardSize; col++) {
        const to = { row, col } as Pos;
        if (!canMove(state, player, mover.instanceId, to).ok) continue;
        const d = distToGoal(to);
        if (d < bestDist) { bestDist = d; best = to; }
      }
    if (best) return { type: "MOVE", player, instanceId: mover.instanceId, to: best };
  }
  return null;
}

/** The Domination move, in priority order. Returns null only when there is
 *  genuinely nothing worth doing, and the caller falls through to its own
 *  sidestep-or-pass. */
function findDominationMove(state: GameState, player: PlayerId): Intent | null {
  return findPointMove(state, player)
    ?? findWellMove(state, player)
    ?? findPointApproach(state, player);
}

function findCaptureMove(state: GameState, player: PlayerId): Intent | null {
  const enemyHome = homeRow(enemyOf(player), state.boardSize);
  const movers = boardCards(state, player)
    .filter((c) => moveReachFor(state, c) > 0)
    // A card mid-capture (standing on a NOT-yet-captured enemy home slot)
    // stays put — moving would reopen its slot and oscillate forever. Once
    // its slot is permanently captured it's free to go take the next one.
    .filter((c) => !isMidCapture(state, c, enemyHome))
    // closest to the enemy home row first, tougher bodies as tie-break
    .sort(
      (a, b) =>
        Math.abs(a.pos!.row - enemyHome) - Math.abs(b.pos!.row - enemyHome) ||
        b.curHp + b.curShields * 2 - (a.curHp + a.curShields * 2),
    );
  for (const mover of movers) {
    for (let col = 0; col < state.boardSize; col++) {
      if (state.slots[enemyHome][col].capturedBy) continue; // already locked
      const to = { row: enemyHome, col } as Pos;
      if (!canMove(state, player, mover.instanceId, to).ok) continue;
      // Don't feed a chip-damage body into a defended slot: require the mover
      // to plausibly survive the defender's round, unless nothing can reach it.
      const threat = threatAt(state, mover, to);
      if (threat < mover.curHp + mover.curShields * 2 || threat === 0) {
        return { type: "MOVE", player, instanceId: mover.instanceId, to };
      }
    }
  }
  return null;
}

/** Mid-capture = standing on an enemy home slot that hasn't locked yet. */
function isMidCapture(state: GameState, card: { pos: Pos | null }, enemyHome: number): boolean {
  return (
    card.pos !== null &&
    card.pos.row === enemyHome &&
    !state.slots[enemyHome][card.pos.col].capturedBy
  );
}

/**
 * BFS step-distance from `from` to the nearest uncaptured enemy Home slot,
 * walking only cells a card may STOP on (empty + not locked). Routes around
 * captured-slot walls that a straight-line metric can't.
 */
function bfsDistance(state: GameState, from: Pos, goals: Pos[]): number {
  const goalKey = new Set(goals.map((g) => `${g.row},${g.col}`));
  const seen = new Set([`${from.row},${from.col}`]);
  let frontier: Pos[] = [from];
  let dist = 0;
  while (frontier.length > 0) {
    if (frontier.some((p) => goalKey.has(`${p.row},${p.col}`))) return dist;
    const next: Pos[] = [];
    for (const p of frontier) {
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const row = p.row + dr;
        const col = p.col + dc;
        if (row < 0 || row >= state.boardSize || col < 0 || col >= state.boardSize) continue;
        const key = `${row},${col}`;
        if (seen.has(key)) continue;
        seen.add(key);
        // A goal defended by an enemy card can't be stepped on, but standing
        // NEXT to it is arrival — combat clears the squatter from there.
        if (goalKey.has(key)) return dist + 1;
        if (state.slots[row][col].capturedBy) continue; // can't stop on locked
        if (cardAt(state, row, col)) continue; // occupied
        next.push({ row, col } as Pos);
      }
    }
    frontier = next;
    dist++;
  }
  return Infinity;
}

/**
 * SIDESTEP TO LINE UP A SHOT.
 *
 * `findAdvance` generates candidates from `d = reach; d >= 1`, so every move it
 * will ever consider makes at least one row of forward progress — a purely
 * LATERAL move is not in its candidate set at all. Sideways only ever happened
 * as a rider on going forward. Reported from real games as the AI not knowing
 * when to go left or right, only forward, and that is exactly what the loop
 * says.
 *
 * It matters because reach is not a circle: the Home-slot rule, the sight
 * screen down a lane, a body parked in the column and the melee/ranged reach
 * cap all mean the difference between "cannot touch anything" and "hits two
 * cards" is frequently one square to the side. A player makes that step
 * constantly. The AI could not make it at all.
 *
 * THE RULE THAT STOPS IT PACING: only a card that can currently hit NOTHING may
 * do this, and only onto a square from which it can hit something. Idle to
 * useful, once — not "useful to slightly more useful", which is a licence to
 * shuffle.
 *
 * That bound is measured, not cautious. The first cut let any card improve its
 * target count and the smoke suite immediately stopped finishing matches: with
 * the board changing every turn, targets(A) and targets(B) can each look like
 * an improvement on different rounds, so the strict-increase argument that
 * holds within one turn does not hold across them — and even where it did, the
 * AI spent its one move a turn edging sideways instead of advancing, and games
 * ran to the round cap. Restricted to cards with nothing to shoot at, it fires
 * rarely and only when the alternative is standing still.
 *
 * Tried AFTER `findAdvance`, so closing the distance still comes first — this
 * is what a card does when it cannot usefully move up and is standing one
 * square away from being able to fight at all.
 */
function findFlankingMove(state: GameState, player: PlayerId): Intent | null {
  const enemyHome = homeRow(enemyOf(player), state.boardSize);
  const movers = boardCards(state, player)
    .filter((c) => moveReachFor(state, c) > 0)
    // A card already standing on an enemy home slot is mid-capture; walking it
    // sideways for a better angle throws away the win condition for a swing.
    .filter((c) => !isMidCapture(state, c, enemyHome))
    // IDLE ONLY — see the note above. A card that can already fight should be
    // fighting, not improving its angle.
    .filter((c) => validTargets(state, c.instanceId).length === 0)
    // ONCE A ROUND PER CARD, and this is what makes the Prep phase terminate.
    //
    // Prep ends on two consecutive passes. A repeatable move means the AI never
    // passes, and the third attempt at this hung a smoke match in `prep` for
    // exactly that reason: one idle card kept finding a better angle, turn after
    // turn, and the phase had no way to close. Because every card may take at
    // most one of these a round, the supply is finite and the AI runs out and
    // passes — which is also the honest reading of the move: it is a
    // reposition, not a dance.
    .filter((c) => !c.movedThisRound)
    // ...and not off the home row it is farming — see `holdsHome`.
    .filter((c) => !holdsHome(state, player, c));

  for (const mover of movers) {
    let best: Pos | null = null;
    let bestCount = 0;
    let bestThreat = Infinity;
    for (let row = 0; row < state.boardSize; row++)
      for (let col = 0; col < state.boardSize; col++) {
        const to = { row, col } as Pos;
        if (!canMove(state, player, mover.instanceId, to).ok) continue;
        // Count what it could hit from there. `validTargets` reads the card's
        // CURRENT position, so the count is taken on a ghost standing at `to` —
        // the same trick `threatAt` uses.
        const ghost = { ...state, cards: { ...state.cards,
          [mover.instanceId]: { ...mover, pos: to } } };
        const after = validTargets(ghost, mover.instanceId).length;
        if (after <= bestCount) continue;
        // Do not walk into a grave for one extra target.
        const threat = threatAt(state, mover, to);
        if (threat >= mover.curHp + mover.curShields * 2 && threat > 0) continue;
        // Ties on target count go to the safer square.
        if (after > bestCount || threat < bestThreat) {
          bestCount = after;
          bestThreat = threat;
          best = to;
        }
      }
    if (best) return { type: "MOVE", player, instanceId: mover.instanceId, to: best };
  }
  return null;
}

/**
 * Standoff fallback when forward-only advancing is walled off (e.g. by
 * captured, locked slots): take any legal move that STRICTLY shrinks the
 * BFS distance to the nearest uncaptured enemy Home slot. Strictly
 * decreasing, so it can never oscillate; it routes around walls one move
 * a turn.
 */
function findClosingMove(state: GameState, player: PlayerId): Intent | null {
  const enemyHome = homeRow(enemyOf(player), state.boardSize);
  const goals: Pos[] = [];
  for (let col = 0; col < state.boardSize; col++) {
    if (!state.slots[enemyHome][col].capturedBy)
      goals.push({ row: enemyHome, col } as Pos);
  }
  if (goals.length === 0) return null;
  const distToGoal = (p: Pos) => bfsDistance(state, p, goals);

  const movers = boardCards(state, player)
    .filter((c) => moveReachFor(state, c) > 0)
    .filter((c) => !isMidCapture(state, c, enemyHome)) // mid-capture — stay put
    .filter((c) => !holdsHome(state, player, c))       // farming its home slot
    .sort((a, b) => distToGoal(a.pos!) - distToGoal(b.pos!));
  for (const mover of movers) {
    const cur = distToGoal(mover.pos!);
    let best: Pos | null = null;
    let bestDist = cur;
    for (let row = 0; row < state.boardSize; row++)
      for (let col = 0; col < state.boardSize; col++) {
        const to = { row, col } as Pos;
        if (!canMove(state, player, mover.instanceId, to).ok) continue;
        const d = distToGoal(to);
        if (d < bestDist) {
          bestDist = d;
          best = to;
        }
      }
    if (best) return { type: "MOVE", player, instanceId: mover.instanceId, to: best };
  }
  return null;
}

/** Rough incoming damage at a position: sum of enemy volleys that could reach it. */
function threatAt(state: GameState, mover: CardInstance, pos: Pos): number {
  const ghost: CardInstance = { ...mover, pos: { ...pos } };
  let total = 0;
  for (const enemy of enemyCards(state, mover.owner)) {
    // forBasic: this models incoming BASIC volleys, so it must respect the same
    // queen-line reach the attacker would actually be held to.
    if (canTarget(state, enemy, ghost, false, true)) {
      total += effectiveDmg(state, enemy) * getDef(enemy.defId).hits;
    }
  }
  return total;
}

function findAdvance(
  state: GameState,
  player: PlayerId,
  desperate: boolean,
): Intent | null {
  // Prefer the card already deepest into enemy territory; in a standoff,
  // lead with the toughest body instead.
  const enemyHome = homeRow(enemyOf(player), state.boardSize);
  const forward = player === "P2" ? 1 : -1; // P2 pushes toward row 3, P1 toward row 0
  const homeRowMine = homeRow(player, state.boardSize);

  // TWO DIFFERENT QUESTIONS, and they used to share one flag.
  //
  // Is a held home slot still worth anything (`holdsHome`)? Yes while ANY card
  // remains in hand, however poor the pool is. This used to be the affordability
  // test, which inverted the rule exactly when it mattered: at 0 gold with a
  // 3-cost cheapest card the reserve DISENGAGED, the last home card walked off
  // its own income, and 1/round + 1/slot became 1/round with six cards stranded
  // in hand. Reported from a real game — round 5, no gold, no magic, an empty
  // home row and one card on the board. A poor side needs the slot most; the
  // case the reserve is meant to release is an EMPTY hand, not an empty purse.
  //
  // Would an open home slot actually get used this turn or next (`homeJammed`)?
  // That one does want affordability, because unjamming the summon zone while
  // nothing can be bought trades income away for a slot that stays empty.

  // A card can only be summoned into an OPEN HOME SLOT, and the AI takes one
  // action a priority turn. So when the home row is full and there is something
  // affordable in hand, the single most valuable move on the board is whichever
  // one OPENS A SLOT — and the deepest-first sort below is precisely the wrong
  // order for that, because home-row cards sort LAST and never move.
  //
  // Reported from a real game: the AI on eleven gold and fifteen magic, hand
  // held, home row full, still walking its front line forward — with Eclipse
  // arriving around round 22, by which time the fight it was bought for is
  // over. Deployment stalls at about one card per two turns because half those
  // turns go to a move that unblocks nothing.
  const homeFirst = !desperate && homeJammed(state, player);
  const movers = boardCards(state, player)
    .filter((c) => moveReachFor(state, c) > 0)
    .sort((a, b) => {
      if (desperate) return b.curHp + b.curShields * 2 - (a.curHp + a.curShields * 2);
      // Unjamming beats depth, but only BETWEEN a home-row card and one that is
      // not — among the home-row cards themselves the usual order still decides
      // which of them leaves.
      if (homeFirst) {
        const ah = a.pos!.row === homeRowMine ? 0 : 1;
        const bh = b.pos!.row === homeRowMine ? 0 : 1;
        if (ah !== bh) return ah - bh;
      }
      return (b.pos!.row - a.pos!.row) * forward;
    });

  // Income is 1 a round plus 1 per HOME SLOT held, so a card that walks off the
  // back line stops paying for itself. Measured before this guard, the AI held
  // 0.7 home slots on average and spent 31% of its turns with cards on the board
  // and NOTHING at home — advancing its whole army into midfield and then unable
  // to afford the rest of its hand.
  //
  // The reserve is only worth holding while there is something left to buy: gold
  // you cannot spend is not income, it is a hoard. So once the hand is empty (or
  // nothing in it is within reach of the pool) every card is free to advance,
  // which keeps the capture win — and the stall-breaker below — intact.

  // NO "FALL BACK AND FARM" RULE HERE, and that is a measured decision rather
  // than an oversight. Income is 1/round + 1 per home slot held, and every
  // candidate below is FORWARD, so a side killed off its own home row cannot
  // walk back onto one — income is a ratchet. Adding a rule that did walk one
  // home whenever the AI held no slots and could not afford its cheapest card
  // made it CAMP: seed 3 and the 5x5 integration match went from ~100ms to
  // ~56s each, which is not slowness but matches running to MAX_ROUNDS and
  // being decided on time instead of won.
  //
  // The reserve is the other half of the same answer: it keeps bodies HOME
  // rather than bringing them back, and `homeReserve` records why a big one does
  // not camp. Advancing beats income here
  // because every win condition is forward, so the reserve — which stops
  // departures — is the right shape and a repatriation rule is not.

  for (const mover of movers) {
    // Hold the reserve back while there is still something to buy with it
    // (`holdsHome`). Anything above it advances as before, and `desperate`
    // ignores it outright — a total standoff is a guaranteed loss and outranks
    // income.
    //
    // ...AND `homeFirst` OVERRIDES IT, because when the row is jammed the held
    // slot is not income, it is the blockage. The reserve exists to fund the
    // summon; a summon that cannot happen from any column makes the gold it
    // protects unspendable, and the one body standing at home is the reason.
    // Vacating it always re-opens that square — a slot is only ever captured
    // with an ENEMY on it, so an own card on its own home row is always on an
    // uncaptured, uncontested one, and every candidate below leaves the row.
    //
    // Without this the two rules deadlocked. `summonLandingRow` keeps its
    // forward-landing hatch shut whenever the seat owns a home-row card, on the
    // stated ground that you can move it forward and take the slot back — and
    // this guard is what guaranteed you never would. So a duel seat whose other
    // home slots were captured sat on its hand: nowhere to summon, and the one
    // card that could fix it pinned in place. It also made `homeFirst` dead code
    // in exactly the case it was written for, since sorting the home-row card to
    // the front only to `continue` past it does nothing at `held === 1`.
    //
    // MEASURED over 672 AI duels (8 cores, both seats, 4x4 + 5x5, 6 seeds),
    // counting turns where the seat could afford a card, had nowhere at all to
    // put it, owned a card that could legally move, and passed anyway:
    //
    //                          before      after
    //   matches with one       64.6%       48.8%
    //   turns                  3,006       1,833      (longest run 8 -> 7)
    //
    // NOT to zero, and the remainder is two OTHER faults rather than this one
    // half-fixed — both measured on the after-tree, so neither is speculative:
    //
    //   35.5% (651 turns) the home body cannot leave AT ALL — STUN/SLEEP/
    //     FRIGHTEN, reach 0 from ROOT/FREEZE, `holdsPosition`, `bossHeldHome`.
    //     No reserve rule can help: there is no move to release. Landing PAST it
    //     (`summonLandingRow`) is Void Tower only; the owner ruled it out in duels.
    //
    //   64.4% (1,181 turns) a forward move exists and the survivability test
    //     below rejects every one of them. Passing is then a considered choice,
    //     not a deadlock — but it is a choice made without knowing the seat is
    //     locked out of summoning entirely, which is a threat-model question
    //     and a wider change than this one.
    if (!desperate && holdsHome(state, player, mover)) continue;
    const reach = moveReachFor(state, mover);
    const candidates: Pos[] = [];
    for (let d = reach; d >= 1; d--) {
      const row = mover.pos!.row + d * forward;
      if (row < 0 || row >= state.boardSize) continue;
      const clamped = forward === 1 ? Math.min(enemyHome, row) : Math.max(enemyHome, row);
      if (clamped === mover.pos!.row) continue;
      const remaining = reach - Math.abs(clamped - mover.pos!.row);
      for (let dc = -remaining; dc <= remaining; dc++) {
        const col = mover.pos!.col + dc;
        if (col < 0 || col >= state.boardSize) continue;
        candidates.push({ row: clamped, col } as Pos);
      }
    }
    for (const to of candidates) {
      if (!canMove(state, player, mover.instanceId, to).ok) continue;
      const invading = to.row === enemyHome && !isCaptured(state, to.row, to.col);
      const threat = threatAt(state, mover, to);
      const survivable =
        threat < mover.curHp + mover.curShields * 2 || (invading && mover.curHp > 6);
      if (survivable || desperate) {
        return { type: "MOVE", player, instanceId: mover.instanceId, to };
      }
    }
  }

  return null;
}

// ── battle ──────────────────────────────────────────────────────────────────

export interface BattleChoice {
  action: "basic" | "special" | "skip" | "talent" | "plummet";
  targetId?: string;
}

/** Simulate the shield gate (no RNG: assume no evasion, no crit) for a kill estimate. */
export function estimateVolley(
  dmgPerHit: number,
  hits: number,
  pen: boolean,
  target: CardInstance,
): number {
  const block = Number(getDef(target.defId).keywords.BLOCK ?? 0);
  let shields = target.curShields;
  let total = 0;
  for (let i = 0; i < hits; i++) {
    const remaining = Math.max(0, dmgPerHit - block);
    if (pen) {
      total += remaining;
    } else {
      total += Math.max(0, remaining - shields);
      if (shields > 0) shields--;
    }
  }
  return total;
}

/** EVASION means ~half the hits whiff — the kill math shouldn't trust a volley
 *  that only *just* covers an evasive target's HP. */
function isEvasive(target: CardInstance, boardSize: number): boolean {
  // hasEvasion, not keywords.EVASION — Ravven only dodges on enemy ground, and
  // the AI must read it the same way the dodge roll does.
  return hasEvasion(target, boardSize) || target.statuses.some((s) => s.kind === "EVASION");
}

/** Will `volley` reliably kill `target`? Evasive targets need double, since
 *  roughly half the hits are expected to miss. */
function willKill(target: CardInstance, volley: number, boardSize: number): boolean {
  return volley >= target.curHp * (isEvasive(target, boardSize) ? 2 : 1);
}

/** Damaging Specials aimed at a body: the ones worth firing instead of standing
 *  still when the basic has nothing in reach. Conditional handlers (igniter,
 *  smite and the like) are left out, because they decline for reasons of their own. */
const REACH_SPECIALS = new Set(["strike", "barrage", "combo", "spiral", "rockslide", "battleCharge"]);

/** What a status is worth landing on `victim`, in HP: damage it takes, or damage
 *  it will not get to deal, over the rounds that matter. Capped at two, because
 *  past that the board has moved and the victim may not be there to suffer it.
 *
 *  THE RIDER IS OFTEN THE WHOLE POINT OF THE SPECIAL. Weighed on damage alone, a
 *  strike that hits no harder than the card's own basic is never worth the pool,
 *  and 17 of the 43 strike Specials in the set were exactly that: priced at or
 *  under the basic, carrying a SLEEP, a BLIND or a burst that no rule read. Over
 *  the pre-beta card audit they fired on 2.4% of the boards they reached, against
 *  21.8% for strikes priced above the basic. The same weights price an area
 *  spell's status, so a FREEZE sweep is judged on what it does rather than on the
 *  damage it does not deal.
 *
 *  The weights follow what each status does to its victim (rules.ts
 *  `isActionBlocked`, state.ts `effectiveDmg`): STUN costs the whole turn; SLEEP,
 *  FREEZE, PARALYZE and BLIND each cost about half of it; WEAKEN is
 *  `WEAKEN_PCT_PER_STACK`; a damage-over-time status is its own damage. The rest
 *  (ROOT, MUTED, SEAL, FRIGHTEN, ELECTRIFIED) are real but small. */
function statusValue(
  state: GameState,
  victim: CardInstance,
  kind: string,
  power: number,
  duration: number,
): number {
  if (!kind || victim.curHp <= 0) return 0;
  const had = victim.statuses.find((st) => st.kind === kind);
  // Re-laying what it already carries is worth only the upgrade.
  if (had && power <= had.power && duration <= had.duration) return 0;
  const rounds = Math.min(Math.max(duration, 1), 2);
  const output = effectiveDmg(state, victim) * getDef(victim.defId).hits;
  switch (kind) {
    case "BURN": case "BLEED": case "SCALD": case "DOT":
      return Math.max(power, 1) * rounds;
    case "STUN":
      return output * rounds;
    case "SLEEP": case "FREEZE": case "PARALYZE": case "BLIND":
      return output * 0.5 * rounds;
    case "WEAKEN":
      return output * (WEAKEN_PCT_PER_STACK / 100) * rounds;
    default:
      return rounds;
  }
}

/** A strike's riders on `aim`, in the same HP terms as its damage: the status it
 *  leaves, the burst it spreads, the shields its PEN walks through and the HP it
 *  drinks back, less what it costs the caster. */
function strikeRiderValue(
  state: GameState,
  card: CardInstance,
  params: Record<string, number | string>,
  aim: CardInstance,
  dmg: number,
  hits: number,
  pen: boolean,
): number {
  const n = (k: string) => Number(params[k] ?? 0);
  const near = (a: Pos, b: Pos) => Math.max(Math.abs(a.row - b.row), Math.abs(a.col - b.col)) === 1;
  const foes = enemyCards(state, card.owner).filter((e) => e.curHp > 0 && e.pos);
  const statusKind = String(params.statusKind ?? "");
  let v = statusValue(state, aim, statusKind, n("statusPower"), n("statusDuration"));
  if (params.debuffStatus)
    v += statusValue(state, aim, String(params.debuffStatus), 0, n("debuffStatusRounds"));
  // splashAll (Valcana): every other opponent on the board.
  if (n("splashAll") > 0)
    v += n("splashAll") * foes.filter((e) => e.instanceId !== aim.instanceId).length;
  // splash (Thunder, Supernova): the opponents around the struck square.
  if (n("splash") > 0 && aim.pos)
    for (const e of foes) {
      if (e.instanceId === aim.instanceId || !near(e.pos!, aim.pos)) continue;
      v += n("splash");
      if (n("splashStatus") > 0) v += statusValue(state, e, statusKind, n("statusPower"), n("statusDuration"));
    }
  // adjStatusKind (Squanch): a status on everything standing next to the caster.
  if (params.adjStatusKind && card.pos)
    for (const e of foes)
      if (near(e.pos!, card.pos)) v += statusValue(state, e, String(params.adjStatusKind), 0, n("adjStatusDuration"));
  if (pen && !getDef(card.defId).keywords.PEN)
    v += estimateVolley(dmg, hits, true, aim) - estimateVolley(dmg, hits, false, aim);
  if (n("lifesteal") > 0)
    v += Math.min(estimateVolley(dmg, hits, pen, aim), Math.max(0, effectiveMaxHp(state, card) - card.curHp));
  return v - n("selfDamage");
}

/** Riders paid ONCE per cast, however many bodies the volley lands on, so they
 *  are kept out of `strikeRiderValue` (which a barrage sums per target).
 *
 *  Found by the third Balance Ledger (Oct 2026): three Specials sat at 3-9% of
 *  the boards they reached, and replaying their turns showed the AI turning
 *  them down for its basic. Voltogon's Gigavolt Strike heals 11 and Blackice's
 *  Avalanche plates every ally touching it in +3 shields; neither was read, so
 *  both looked like a weaker basic (Blackice's 3 DMG against its 5-DMG
 *  shield-weapon). Shields are priced at 1 HP each — the floor of what one
 *  blocks. */
function castRiderValue(state: GameState, card: CardInstance, params: Record<string, number | string>): number {
  const n = (k: string) => Number(params[k] ?? 0);
  let v = 0;
  if (n("healSelf") > 0) v += Math.min(n("healSelf"), Math.max(0, effectiveMaxHp(state, card) - card.curHp));
  if (n("nearAlliesShields") > 0 && card.pos) {
    const near = boardCards(state, card.owner).filter((a) =>
      a.instanceId !== card.instanceId && a.curHp > 0 && a.pos
      && Math.max(Math.abs(a.pos.row - card.pos!.row), Math.abs(a.pos.col - card.pos!.col)) === 1);
    v += n("nearAlliesShields") * near.length;
  }
  return v;
}

/**
 * Battle policy (used for the AI's cards AND for P1 cards on full-auto):
 * Special only when it's clearly worth the pool (a kill, a multi-target hit,
 * or a useful status spread); otherwise basic-attack the best target.
 * Capture awareness: kill invaders standing on our own Home row first.
 */
export function chooseBattleAction(state: GameState, instanceId: string): BattleChoice {
  const choice = chooseBattleActionUnaimed(state, instanceId);
  // AIMING, on Domination's board: a Special laid out in one direction from
  // its caster (`specialAimable`) goes the way that catches the most — the
  // policy above picked a victim for its damage, not a direction for its
  // sweep. A tie keeps the victim it picked. Nothing to aim anywhere else.
  if (choice.action !== "special") return choice;
  const pick = bestAimPick(state, instanceId, choice.targetId);
  return pick ? { ...choice, targetId: pick } : choice;
}

function chooseBattleActionUnaimed(state: GameState, instanceId: string): BattleChoice {
  const card = state.cards[instanceId]!;
  const def = getDef(card.defId);
  const targets = validTargets(state, instanceId);
  const specTargets = specialTargets(state, instanceId); // ranged-aware + forward-corridor
  const specCheck = canFireSpecial(state, instanceId);

  // A basic-attack kill this turn is the most urgent use of the turn — utility
  // Specials/Talents (empower, spawn, load-darts) defer to it.
  const est = (t: CardInstance) =>
    estimateVolley(effectiveDmg(state, card), def.hits, Boolean(def.keywords.PEN), t);
  // Enemies only: a healer's hurt friends are in `targets` too, and one on low HP
  // is not a kill to take.
  const basicCanKill = targets.some((t) => t.owner !== card.owner && willKill(t, est(t), state.boardSize));
  let reachOnlyTarget: string | undefined;

  if (specCheck.ok && def.special) {
    const sp = def.special;
    const params = sp.params ?? {};
    const dmg = Number(params.dmg ?? 0);
    const hits = Number(params.hits ?? 1);
    const pen = Number(params.pen ?? 0) > 0;
    // The number the Special ACTUALLY lands on `t`: Sunlight Strike prints 10
    // and hits a Dragon or a 25+ max-HP body for 14 (combat.ts reads
    // `dmgVsTarget` through the same matcher). Read at 10 against Drakonbane's
    // own 9 DMG basic (10 with its tribe's +1), it never out-damaged the basic.
    const bane = Number(params.dmgVsTarget ?? 0);
    const dmgOn = (t: CardInstance) => (bane > 0 && matchesVsTarget(def, t) ? bane : dmg);
    // Magic is its own pool now — unspent surplus is wasted value, so be
    // liberal when flush: fire anything decent, not only guaranteed kills.
    //
    // HOW flush is the suit's business. Hearts fires on the nose (surplus 0)
    // because Specials are what it wins with; Clubs sits on 3 and keeps the
    // pool for an emergency. A guaranteed KILL is unaffected — that branch
    // does not consult `rich`, and no personality should decline a kill.
    // ...and whether it spends magic on VALUE at all. A `learning` opponent
    // only ever fires a Special that kills something. See skill.ts.
    //
    // At what it costs NOW rather than its printed price: a discount this round
    // (Recon Ping, System Override, Power Grid, King Me) is magic this side does
    // not have to hold back, and a free Special costs nothing at all.
    const rich = skillOf(state, card.owner).readsMagic
      && state.players[card.owner].magicPool
        >= (card.freeSpecial ? 0 : effectiveSpecialCost(state, card, sp.cost))
          + styleOf(state.seatSuits, card.owner).specialSurplus;
    // Don't fire a self-damaging Special (Kraken's Black Wave Crash, or Skyrend's
    // 10% Dive Bomb recoil) if it would kill the caster.
    const recoilCost = Math.round((Number(params.dmg ?? 0) * Number(params.recoilPct ?? 0)) / 100);
    const selfKills = Number(params.selfDamage ?? 0) + recoilCost >= card.curHp;
    // Held for the skip at the bottom: if the basic turns out to have nothing in
    // reach, this is the body the Special lands on instead.
    if (!selfKills && REACH_SPECIALS.has(sp.handler) && specTargets.length > 0
        && skillOf(state, card.owner).readsMagic) {
      const worth = (t: CardInstance) =>
        estimateVolley(dmgOn(t), hits, pen, t) + strikeRiderValue(state, card, params, t, dmgOn(t), hits, pen);
      reachOnlyTarget = [...specTargets].sort((a, b) => worth(b) - worth(a))[0].instanceId;
    }
    if (selfKills) {
      // fall through to the basic-attack policy below
    } else if (sp.handler === "barrage" && Number(params.blastSize ?? 0) > 1) {
      // A BLAST lands on a square anchored at the pick, not on every target in
      // reach (Mortar's Airburst Shell, 2x2 since 2026-12-13). Read as an
      // ordinary barrage, `specTargets` is everything the shell can reach —
      // the whole board for a ranged caster — so the volley count and the
      // "wide" test would both describe a board wipe the shell no longer does.
      // Score each pick by the opponents its square actually catches, aim at
      // the best one, and weigh only those.
      const size = Number(params.blastSize);
      const vsFly = Number(params.vsFlyingDmg ?? 0);
      const foes = enemyCards(state, card.owner).filter((e) => e.curHp > 0 && e.pos);
      const hitOn = (e: CardInstance) => dmgOn(e) + (vsFly > 0 && isAirborne(e) ? vsFly : 0);
      let best: { aim: CardInstance; caught: CardInstance[]; value: number; kills: number } | null = null;
      for (const aim of specTargets) {
        if (!aim.pos) continue;
        const caught = foes.filter((e) => inBlast(state.boardSize, card.pos ?? null, aim.pos!, size, e.pos!));
        const value = caught.reduce((sum, e) =>
          sum + estimateVolley(hitOn(e), hits, pen, e) + strikeRiderValue(state, card, params, e, hitOn(e), hits, pen), 0);
        const kills = caught.filter((e) => willKill(e, estimateVolley(hitOn(e), hits, pen, e), state.boardSize)).length;
        if (!best || kills > best.kills || (kills === best.kills && value > best.value))
          best = { aim, caught, value, kills };
      }
      if (best) {
        const wide = best.caught.length >= 3 && skillOf(state, card.owner).readsMagic;
        const killsMore = best.kills > 0 && !basicCanKill;
        if (wide || killsMore || (rich && best.value + castRiderValue(state, card, params) > effectiveDmg(state, card) * def.hits))
          return { action: "special", targetId: best.aim.instanceId };
      }
    } else if (sp.handler === "strike" || sp.handler === "barrage" || sp.handler === "combo") {
      const kill = specTargets.find((t) => willKill(t, estimateVolley(dmgOn(t), hits, pen, t), state.boardSize));
      const basicKillsIt =
        kill && willKill(kill, estimateVolley(effectiveDmg(state, card), def.hits, Boolean(def.keywords.PEN), kill), state.boardSize);
      const wide = sp.handler === "barrage" && specTargets.length >= 3
        && skillOf(state, card.owner).readsMagic;
      const bestDmg = specTargets.reduce((m, t) => Math.max(m, dmgOn(t)), dmg);
      const outDamagesBasic =
        bestDmg * hits * (sp.handler === "barrage" ? Math.min(specTargets.length, Number(params.targets ?? 1)) : 1) >
        effectiveDmg(state, card) * def.hits;
      if ((kill && !basicKillsIt) || wide || (rich && outDamagesBasic)) {
        const aim = kill ?? specTargets.find((t) => dmgOn(t) === bestDmg) ?? specTargets[0];
        return { action: "special", targetId: aim?.instanceId };
      }
      // ...AND WHAT IT CARRIES. Raw damage undersells every Special that trades
      // some of it for a status or a burst (see `statusValue`). This only adds a
      // reason to fire: everything the rule above takes, it still takes, and a
      // basic that finishes something still comes first.
      if (rich && !basicCanKill && specTargets.length > 0) {
        const volleys = sp.handler === "barrage" ? Math.min(specTargets.length, Number(params.targets ?? 1)) : 1;
        const scored = specTargets
          .map((t) => ({ t, v: dmgOn(t) * hits + strikeRiderValue(state, card, params, t, dmgOn(t), hits, pen) }))
          .sort((a, b) => b.v - a.v);
        // A barrage leaves its rider on every body it lands on; a cast rider
        // (a self-heal, shields for the neighbours) is paid once.
        const value = scored.slice(0, volleys).reduce((sum, x) => sum + x.v, 0)
          + castRiderValue(state, card, params);
        if (value > effectiveDmg(state, card) * def.hits)
          return { action: "special", targetId: scored[0].t.instanceId };
      }
      // CAST FOR THE STEP ALONE (`moveIfNoTarget`): nothing in reach for the
      // basic or the volley, and the Special can walk it forward. Dandelion is
      // SP 0, so without this it stands still all game. Only with magic spare.
      if (specTargets.length === 0 && targets.length === 0 && Number(params.moveIfNoTarget ?? 0) > 0 && rich)
        return { action: "special" };
    } else if (sp.handler === "empower" || sp.handler === "powerGauntlets") {
      // Self-buff (Heir's Crowned / Velvolt's gauntlets): strong standing value —
      // take it when there's no kill to secure this turn.
      if (!basicCanKill) return { action: "special" };
    } else if (sp.handler === "spiritHowl") {
      // Totem's Spirit Howl is worth its turn only with someone in the ring:
      // an opponent to WEAKEN, or a couple of allies to sharpen.
      const ring = howlReach(state, card);
      if (!basicCanKill && (ring.enemies.length >= 1 || ring.allies.length >= 3)) return { action: "special" };
    } else if (sp.handler === "magneticShield") {
      // Team REFLECT utility — fire when flush and not busy securing a kill.
      if (!basicCanKill && rich) return { action: "special" };
    } else if (sp.handler === "spawn") {
      // Spawn a body (Imperator): great value; skip only to secure a kill.
      if (!basicCanKill && rich) return { action: "special" };
    } else if (sp.handler === "statusNova") {
      // AN UPGRADE COUNTS, not just a bare square.
      //
      // This asked only "does the target already carry this kind" and skipped it
      // if so — which reads a re-application as worthless. `applyStatus` takes
      // the BETTER of power and of duration, independently, so laying BURN 3 for
      // 3 over an existing BURN 1 for 2 is a real upgrade on both axes and the
      // AI was declining it.
      //
      // Found by Tiki: its passive now lays BURN 1 on everything in reach as the
      // battle opens, so by the time it acts nothing is "fresh" and Axe Spin —
      // its whole Special, and the one an Epic is required to have — was never
      // cast again. A card whose own passive switches off its Special is a bug
      // in whichever of the two you like less; this is the half that was wrong
      // about the engine.
      const novaKind = String(params.statusKind ?? "");
      const novaPower = Number(params.statusPower ?? 0);
      const novaRounds = Number(params.statusDuration ?? 1);
      const fresh = specTargets.filter((t) => {
        const has = t.statuses.find((st) => st.kind === novaKind);
        return !has || novaPower > has.power || novaRounds > has.duration;
      });
      if (fresh.length >= 2 || (rich && fresh.length >= 1)) {
        return { action: "special", targetId: fresh[0].instanceId };
      }
    } else if (sp.handler === "drainMax") {
      // Card text: drain the highest-max-HP opponent. Worth it while there's
      // something meaty to steal from.
      const fat = specTargets.reduce((b, t) => (t.maxHp > b.maxHp ? t : b), specTargets[0]);
      if (fat && (fat.maxHp >= 8 || (rich && fat.maxHp >= 5))) {
        return { action: "special", targetId: fat.instanceId };
      }
    } else if (sp.handler === "bloodyWaters") {
      // Finisher on the weakest foe — take it when that foe is in kill range of
      // the strike (heal + re-Lurk payoff), or when flush with magic.
      if (specTargets.length > 0) {
        const prey = specTargets.reduce((b, t) => (t.curHp < b.curHp ? t : b), specTargets[0]);
        const dmg = Number(sp.params?.dmg ?? 4);
        if (prey && (willKill(prey, dmg, state.boardSize) || rich)) return { action: "special", targetId: prey.instanceId };
      }
    } else if (sp.handler === "igniter") {
      // Cheap DOT amplifier — fire whenever an opponent is carrying a DOT worth
      // doubling.
      const dots = ["BURN", "BLEED", "SCALD", "DOT"];
      // It picks its own three, so no target is named.
      const withDot = specTargets.find((t) => t.statuses.some((st) => dots.includes(st.kind)));
      if (withDot) return { action: "special" };
    } else if (sp.handler === "markTarget") {
      // Mark of Hoax: brand the meatiest survivor — the guaranteed-CRIT payoff
      // is biggest on a high-HP target. Take it when there's no kill to secure.
      if (specTargets.length > 0 && !basicCanKill) {
        const fat = specTargets.reduce((b, t) => (t.curHp > b.curHp ? t : b), specTargets[0]);
        if (fat && !fat.hoaxMarked) return { action: "special", targetId: fat.instanceId };
      }
    } else if (sp.handler === "grantShield") {
      if (sp.targetSide === "self") {
        // Roosting Wing Shield (Vulture): a self shield-up + heal. Take it when
        // not securing a kill and there's magic to spare.
        if (!basicCanKill && (rich || card.curHp < card.maxHp)) return { action: "special" };
      } else {
        const allies = validAllyTargets(state, instanceId).filter(
          (a) => a.instanceId !== instanceId,
        );
        const hurt = allies.find(
          (a) => a.curHp < a.maxHp / 2 || a.pos!.row === homeRow(enemyOf(card.owner), state.boardSize),
        );
        if (hurt) return { action: "special", targetId: hurt.instanceId };
      }
    } else if (sp.handler === "heal") {
      const hurt = validAllyTargets(state, instanceId).filter((a) => a.curHp < a.maxHp);
      const total = hurt.reduce((s, a) => s + (a.maxHp - a.curHp), 0);
      if (hurt.length >= 2 || total >= Number(params.amount ?? 0) || (rich && hurt.length >= 1)) {
        return { action: "special", targetId: hurt[0]?.instanceId };
      }
    } else if (sp.handler === "cleanse") {
      const statused = validAllyTargets(state, instanceId).filter((a) => a.statuses.length > 0);
      if (statused.length > 0) return { action: "special", targetId: statused[0].instanceId };

      // ── handlers below here were previously unreachable ──────────────────
      // Seven of the sixteen Specials in the game fell through every branch and
      // so were NEVER fired by the AI: it basic-attacked with those cards all
      // game. Their damage was also invisible to every balance run.
    } else if (sp.handler === "spiral" || sp.handler === "rockslide" || sp.handler === "battleCharge") {
      // Multi-target damage that picks its own victims from the board (a
      // ricochet chain, a scatter of shots, a lane). Target choice barely
      // matters, so the question is only whether there is enough on the board
      // to be worth the pool.
      const kill = specTargets.find((t) => willKill(t, estimateVolley(dmg, hits, pen, t), state.boardSize));
      if (kill) return { action: "special", targetId: kill.instanceId };
      if (specTargets.length >= 2 || (rich && specTargets.length >= 1))
        return { action: "special", targetId: specTargets[0]?.instanceId };
    } else if (sp.handler === "overload") {
      // Electrified/PARALYZE spread: pure control, no damage. Worth it on a
      // cluster, or on anything at all when the pool is spare.
      if (specTargets.length >= 2 || (rich && specTargets.length >= 1))
        return { action: "special", targetId: specTargets[0]?.instanceId };
    } else if (sp.handler === "burrow") {
      // Vanish and LOAD a heavier strike for next turn. Only when there is no
      // kill on the table now — it gives up this turn's attack entirely — and
      // never while a strike is already loaded.
      if (!basicCanKill && !card.loadedStrike) return { action: "special" };
    } else if (sp.handler === "loadOnHit") {
      // Arms an on-hit status rider for the coming attacks. Same trade as
      // burrow: it spends the turn, so only take it with nothing to finish.
      // Self-targeted loaders (Woof's Heat Crunch) fire with no target; the
      // strike-on-cast variants (Flaming Slasher) aim at a foe.
      if (sp.targetSide === "self") {
        if (!basicCanKill) return { action: "special" };
      } else if (!basicCanKill && targets.length > 0) {
        return { action: "special", targetId: targets[0].instanceId };
      }
    } else if (sp.handler === "accelerate") {
      // Team SP buff — the payoff is board mobility next Prep, so it wants
      // allies on the board and nothing more urgent to do with the turn.
      const allies = boardCards(state, card.owner).filter((a) => a.curHp > 0);
      if (!basicCanKill && allies.length >= 2) return { action: "special" };
    } else {
      // ── THE FALLBACK, and it is the important branch ────────────────────
      //
      // Everything above is hand-tuned per handler, and a chain of named cases
      // is a list that goes stale the moment a handler is added. It already
      // had: an audit across the live roster found FORTY-ONE handlers with no
      // branch at all — some on cards, some on BOSSES (Umbranova's smite,
      // Permafrost's polarShift, and both Floor-5 bosses' Specials) — against
      // twenty-two the chain knew. Those cards basic-attacked all game and
      // their Specials were invisible to every balance run, which is the exact
      // failure this file's own comment records happening once before.
      //
      // So the last branch reads the Special's declared SHAPE rather than its
      // name — who it targets and what its params say it does — and decides on
      // that. A new handler is now fired by default and only needs a named case
      // when the generic read is wrong for it.
      const heals = Number(params.heal ?? params.amount ?? 0) > 0;
      const shields = Number(params.shields ?? 0) > 0;
      const damages = dmg > 0;
      const selfish = sp.targetSide === "self" || TARGETLESS_HANDLERS.has(sp.handler);

      // BOARD-WIDE handlers enumerate no targets — `specialTargets` returns
      // nothing for smite, which picks every living foe itself. Falling back to
      // the living enemies keeps those castable instead of silently unreachable.
      const reachable = specTargets.length > 0
        ? specTargets
        : enemyCards(state, card.owner).filter((t) => t.curHp > 0);

      if (damages && reachable.length > 0) {
        // Same policy the strike/barrage branch uses: take a kill whenever one
        // is on the table, otherwise spend spare magic on the biggest cluster.
        const kill = reachable.find((t) => willKill(t, estimateVolley(dmg, hits, pen, t), state.boardSize));
        if (kill) return { action: "special", targetId: specTargets.length ? kill.instanceId : undefined };
        if (rich || (reachable.length >= 2 && skillOf(state, card.owner).readsMagic))
          return { action: "special", targetId: specTargets.length ? specTargets[0].instanceId : undefined };
      } else if (heals || shields) {
        const hurt = validAllyTargets(state, instanceId).filter((a) => a.curHp < a.maxHp);
        if (hurt.length > 0 && !basicCanKill)
          return { action: "special", targetId: sp.targetSide === "self" ? undefined : hurt[0].instanceId };
        if (selfish && !basicCanKill && card.curHp < card.maxHp) return { action: "special" };
      } else if (selfish) {
        // Buffs, spawns, stances and anything that aims at nobody: it costs the
        // turn, so only when there is no kill to take and the pool can afford it.
        if (!basicCanKill && rich) return { action: "special" };
      } else if (reachable.length > 0) {
        // Control with no damage number — statuses, pulls, debuffs. Worth it on
        // a cluster, or on anything at all when the magic would otherwise rot.
        if ((reachable.length >= 2 && skillOf(state, card.owner).readsMagic) || (rich && !basicCanKill))
          return { action: "special", targetId: specTargets.length ? specTargets[0].instanceId : undefined };
      }
    }
  }

  // PLUMMET (Falcon): a guaranteed kill AND the ground it was standing on, for a
  // couple of HP. Checked BEFORE the basic, because a basic that can also kill
  // still leaves the diver where it started — the slot is the half of the dive
  // the damage numbers do not show. `canPlummet` already refuses when the dive
  // would leave it too hurt to survive the landing.
  if (getDef(card.defId).plummet && canPlummet(state, instanceId).ok) {
    const prey = plummetTargets(state, instanceId);
    // Take the fattest thing it can finish — the dive kills outright whatever
    // the victim's HP, so the biggest body is strictly the best use of it.
    const best = [...prey].sort((a, b) => b.curHp - a.curHp)[0];
    return { action: "plummet", targetId: best.instanceId };
  }

  // DETONATE (Canister): only when the blast is worth the bomb — it takes out
  // something, or catches at least two opponents — and never when it would hit
  // more of our own (non-PYRO) cards than theirs. The generic Talent rule below
  // would light it the moment anything stood in range.
  if (def.talent?.handler === "detonate") {
    const bb = def.onDeath?.boardBlast;
    if (bb && card.pos && canFireTalent(state, instanceId).ok) {
      const caught = Object.values(state.cards).filter((c) =>
        c.instanceId !== card.instanceId && c.curHp > 0 && c.pos
        && getDef(c.defId).element !== bb.exceptElement
        && Math.max(Math.abs(c.pos.row - card.pos!.row), Math.abs(c.pos.col - card.pos!.col)) <= (bb.radius ?? 99));
      const foes = caught.filter((c) => c.owner !== card.owner);
      const mine = caught.filter((c) => c.owner === card.owner);
      const kills = foes.filter((c) => c.curHp + c.curShields <= bb.dmg).length;
      if ((kills > 0 || foes.length >= 2) && mine.length < foes.length) return { action: "talent" };
    }
  } else
  // UNMASK (the Butler): keep the disguise — being killed in it is worth a free
  // Soul Slash — and drop it only to take a kill the Butler cannot: something
  // in reach that Nightfang's basic would finish and the Butler's would not.
  if (def.talent?.handler === "unmask") {
    if (card.transformedFrom && canFireTalent(state, instanceId).ok && !basicCanKill) {
      const tf = getDef(card.transformedFrom);
      const finish = targets.some((t) =>
        willKill(t, estimateVolley(tf.dmg, tf.hits, Boolean(tf.keywords.PEN), t), state.boardSize));
      if (finish) return { action: "talent" };
    }
  } else
  // Talent (Dart Frog's Bleed Out): trade this turn's attack to load the darts
  // — but only when there's nothing to kill right now and the darts aren't
  // already loaded, so next turn's basic hits far harder.
  if (
    def.talent &&
    canFireTalent(state, instanceId).ok &&
    !basicCanKill &&
    (card.loadedHits ?? 0) === 0 &&
    targets.length > 0
  ) {
    return { action: "talent" };
  }

  if (targets.length === 0) {
    // NOTHING FOR THE BASIC TO HIT IS NOT NOTHING TO DO. A charge or a longer
    // reach lands where the basic cannot, and a card that skips instead gives up
    // the whole turn. Over the pre-beta card audit, 45 of 1,071 castable turns
    // across six cards went that way: Dandelion 18 of 51, and it has 0 SP, so its
    // charge IS how it reaches anything. Sharp only; the gentler rungs hoard their
    // magic by design.
    if (reachOnlyTarget) return { action: "special", targetId: reachOnlyTarget };
    return { action: "skip" };
  }

  // WHO TO SWING AT — and the three questions below are exactly the three a new
  // player has not learned to ask yet, so each one is a switch. See skill.ts.
  const skill = skillOf(state, card.owner);

  // Capture awareness: an invader standing on our own Home row dies first,
  // before it survives to a permanent capture.
  //
  // NOT IN DOMINATION, where nothing is captured and no Home row means
  // anything (the trap placer already says so). `homeRow` is row 0 for EVERY
  // seat but P1, and the top shrine P1 walks in by is on row 0 — so in a
  // four-way match every AI treated P1's fresh arrivals as invaders and killed
  // them first. Measured over 30 all-AI four-seat matches: P1 won 3, the others
  // 8-10; with this off, 7 / 7 / 9 / 7.
  const myHome = homeRow(card.owner, state.boardSize);
  const invaders = skill.guardsHome && !state.domination
    ? targets.filter((t) => t.owner !== card.owner && t.pos!.row === myHome) : [];
  const pool = invaders.length > 0 ? invaders : targets;

  // An opponent that reads neither lethality nor threat (`learning`) swings at
  // whatever came back first, which is board order — it fights what is in
  // front of it, and lets kills walk.
  if (!skill.readsLethal && !skill.readsThreat) return { action: "basic", targetId: pool[0].instanceId };
  // Everyone else hits the most VALUABLE body, not the lowest-HP one: a kill is
  // worth what the card would have dealt and what it cost, damage past the kill
  // is worth nothing, and a kill a teammate later this round would make anyway
  // is left to it (target-value.ts). This used to be "the lowest-HP card we can
  // finish, else the Assassin or Mage with the biggest damage number", and it
  // spent a 13-DMG swing on a 1-HP token because that was the cheapest kill.
  // Measured head to head, 512 matches a board (all 64 core pairings, both
  // seats): new 55.7% on 4x4, 56.6% on 5x5.
  return { action: "basic", targetId: bestBasicTarget(state, card, pool).instanceId };
}
