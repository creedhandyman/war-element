// Legality checks — the UI and the AI both ask these questions instead of
// computing rule outcomes themselves.

import { getDef } from "../data/cards";
import {
  boardCards,
  cardAt,
  chebyshev,
  effectiveDmg,
  effectiveMaxHp,
  fieldBonus,
  fieldFlag,
  hasStatus,
  hasTotemSpirit,
  isCaptured,
  isContested,
  manhattan,
  effectiveSp,
  moveReachFor,
  movesLikeKing,
  SP_MID_MAX, enemyCards, groundClosed } from "./state";
import type {
  CardDef,
  CardInstance,
  GameState,
  PlayerId,
  Pos,
  SpellDef,
  StatusKind,
} from "./types";
import { OPENING_COST_CAP, TARGETLESS_HANDLERS, bossHeldHome, enemyOf, homeRow } from "./types";
import { getSpell, spellPickKind } from "./spells";
import { DAWN_STRIKE_PCT, hasElementAura } from "./auras";
import { dominationMap, isImpassable, isRoad, isShrine, runsAlongRoad, poiRing} from "../data/domination";

/** The map this match is played on, or undefined in every ordinary match.
 *  One lookup, so no rule below has to know how the mode is stored. */
export function domMap(state: GameState) {
  return state.domination ? dominationMap(state.domination.mapId) : undefined;
}

/** Nothing may STAND here — a Point's citadel. (The centre of the road cross
 *  is the Well now, and open.) Only a flier crosses a citadel; everything else
 *  has to route around it — see `pathBlocker`. */
export function slotIsImpassable(state: GameState, row: number, col: number): boolean {
  const m = domMap(state);
  return !!m && isImpassable(m, row, col);
}

/** THE SQUARES THE WIND MAY TAKE IT TO — every free square one king-step from
 *  where a `driftEachRound` card stands, in board order.
 *
 *  Pure, and separate from the roll that picks one, so the RULE is testable
 *  without a seed: what the drift may do is a legality question, and which of
 *  those it does is the dice.
 *
 *  EIGHT NEIGHBOURS, diagonals included, whatever the card's own gait. A
 *  tumbleweed is not walking — it does not keep to the lanes, and a drift that
 *  obeyed `movesLikeKing` would have the wind respecting a card's footwork.
 *
 *  THREE EXCLUSIONS, and the third is the one that matters:
 *
 *    - Closed ground (`groundClosed`): a captured Home slot or a Domination
 *      citadel. The single terrain question every placement path asks.
 *    - An occupied square: a drift shoves nobody. It is weather, not a charge.
 *    - AN ENEMY HOME SLOT, wherever capture is live. Standing on one at Cleanup
 *      captures it permanently, which is a win condition — so leaving it in
 *      would let a die roll hand over the game's objective for free, to a
 *      player who did nothing and an opponent who could not have stopped it.
 *      Reaching the enemy's line is supposed to be a thing you DO. Off in Void
 *      Tower and Domination for the same reason the capture loop is: neither
 *      mode settles that way (see `doCleanupPhase`). */
export function driftSquares(state: GameState, card: CardInstance): Pos[] {
  if (!card.pos || card.curHp <= 0) return [];
  // Pinned is pinned. ROOT and FREEZE put `effectiveSp` at 0, which is the
  // engine's existing way of saying a card does not move — borrowing it here
  // means a status whose whole text is "cannot move" needs no second mention.
  // PARALYZE caps a move at one step and so does a drift; it is no bar.
  if (moveReachFor(state, card) <= 0) return [];
  // EMPLACED: its gait is its whole movement (see `canMove`). Nothing drifts
  // and holds position both, but a card that declared both should hold.
  if (getDef(card.defId).holdsPosition) return [];
  const mine = homeRow(card.owner, state.boardSize);
  // Seat-agnostic: the home rows are the two edges, so a home row that is not
  // mine belongs to somebody else. Stated this way rather than through
  // `enemyOf`, which assumes the match has exactly two seats in it.
  const captures = !state.voidTower && !state.domination;
  const out: Pos[] = [];
  for (let row = card.pos.row - 1; row <= card.pos.row + 1; row++) {
    for (let col = card.pos.col - 1; col <= card.pos.col + 1; col++) {
      if (row === card.pos.row && col === card.pos.col) continue;
      if (row < 0 || row >= state.boardSize || col < 0 || col >= state.boardSize) continue;
      if (groundClosed(state, row, col)) continue;
      if (cardAt(state, row, col)) continue;
      const edge = row === 0 || row === state.boardSize - 1;
      if (captures && edge && row !== mine && !isCaptured(state, row, col)) continue;
      out.push({ row, col } as Pos);
    }
  }
  return out;
}

// ── prep phase ──────────────────────────────────────────────────────────────

/** WHAT THIS SUMMON ACTUALLY COSTS — the printed price, less a Seek voucher
 *  naming this exact card.
 *
 *  ONE FUNCTION, read by both the affordability gate below and the payment site
 *  in `phases.ts`. They were always going to be two descriptions of one rule,
 *  and this codebase has the scar for that: `onSummon.castsOwnSpecial` is a flag
 *  rather than a copy of the Special "because two descriptions of one effect
 *  drift the first time the Special is retuned". A card the gate says you can
 *  afford and the till charges full price for is that same bug with a worse
 *  symptom — a summon that silently overdraws.
 *
 *  Floors at 0: a discount larger than the price is free, never negative income. */
export function effectiveSummonCost(
  state: GameState,
  player: PlayerId,
  defId: string,
): number {
  const base = getDef(defId).cost;
  return Math.max(0, base - (state.players[player].seek?.[defId] ?? 0));
}

export function canSummon(
  state: GameState,
  player: PlayerId,
  handId: string,
  col: number,
  row?: number,
): { ok: boolean; reason?: string } {
  if (state.phase !== "prep") return { ok: false, reason: "Not the Prep Phase" };
  if (state.prep?.priority !== player)
    return { ok: false, reason: "You don't have priority" };
  const hand = state.players[player].hand.find((h) => h.handId === handId);
  if (!hand) return { ok: false, reason: "Card not in hand" };
  const def = getDef(hand.defId);
  if (state.opening) {
    // Free placement: slots are the currency, not gold — but the card still has
    // to be something you could plausibly lead with.
    if ((state.opening[player] ?? 0) <= 0) return { ok: false, reason: "No deployment slots left" };
    if (def.cost > OPENING_COST_CAP)
      return { ok: false, reason: `Opening placement is cost ${OPENING_COST_CAP} or less` };
  } else if (effectiveSummonCost(state, player, hand.defId) > state.players[player].gold) {
    return { ok: false, reason: "Not enough Gold" };
  }
  // A NAMED SQUARE rather than a column landing on your own Home row: a shrine,
  // which anyone may use, or one of your own edge squares. Gold and the opening
  // cost cap above still apply — naming a square changes WHERE a summon may go,
  // not what it costs or whether you can afford it.
  //
  // Humans and the AI both come through here, which is the point: they were
  // briefly reading two different lists, and an AI restricted to shrines while
  // the player also had a Home row is an AI that appears to deploy in places
  // nobody else can.
  if (row !== undefined) return namedSquareBlocker(state, player, row, col);
  // ...and in Domination there IS no other way in. A column-addressed summon
  // means "my Home row, this column", and this mode has no Home row — refusing
  // it here is what stops the board's two end rows quietly behaving like one.
  if (domMap(state)) return { ok: false, reason: "Summon at a shrine" };
  const blocked = homeSlotBlocker(state, player, col);
  if (!blocked) return { ok: true };
  // The line falls back when the home row is gone entirely — see
  // `summonLandingRow`. Without this a side with a full hand and a full deck has
  // no legal move at all, which is a softlock rather than a defeat.
  if (summonLandingRow(state, player, col) !== null) return { ok: true };
  return { ok: false, reason: blocked };
}

/** The squares `player` may deploy onto.
 *
 *  `homeRow` answers this for a two-seat match and cannot answer it for more:
 *  it returns a ROW, and a square board has two of those to hand out. A third
 *  and fourth seat have to come in from the left and right EDGES, which is not
 *  a row number at all.
 *
 *  So Domination hands each seat a SHRINE instead — the map has exactly four,
 *  one per edge, in perfect rotational symmetry, which is what makes the map a
 *  four-player map in the first place. A seat's own shrine is its foothold; the
 *  other three stay neutral and anyone may still take them (see `shrineBlocker`),
 *  so a foothold is a starting point rather than a safe back line.
 *
 *  Everything that is not Domination still gets its Home row, unchanged. */
export function homeSlots(state: GameState, player: PlayerId): Pos[] {
  const n = state.boardSize;
  const m = domMap(state);
  if (!m) {
    const row = homeRow(player, n);
    return Array.from({ length: n }, (_, col) => ({ row, col }));
  }
  // DOMINATION HAS NO HOME ROW. A seat deploys at the four SHRINES — all
  // neutral, first there holds one — AND onto any Point it currently HOLDS.
  //
  // Shrines are what let a square board seat FOUR players: `homeRow` hands out
  // rows and there are only two of those, so a third and fourth seat had
  // nowhere of their own to come in. They sit one per edge in the map's own
  // rotational symmetry — the map was always shaped for this.
  //
  // A HELD POINT IS A FORWARD SPAWN, and that is what makes holding one worth
  // more than the score it prints. It also unblocks the mode's real bottleneck:
  // four shrine squares were the whole table's deployment, one summon a turn, so
  // whoever entered first could sit on the doors. Taking ground now buys you
  // somewhere to land, which is the loop an objective mode wants — you fight for
  // a Point, and the Point pays you in reinforcements as well as gold.
  //
  // Lost the Point, lost the spawn: this reads `held` live, so a Point that
  // flips takes its landing squares with it.
  const dom = state.domination;
  const mine: Pos[] = dom
    ? m.pois
      .filter((p) => dom.held[p.id] === player)
      .flatMap((p) => poiRing(p))
      .filter((s) => s.row >= 0 && s.row < n && s.col >= 0 && s.col < n
        && !isImpassable(m, s.row, s.col))
    : [];
  const doors = [...m.shrines.map((sh) => ({ row: sh.row, col: sh.col })), ...mine];

  // THE DOOR IS NEVER COMPLETELY SHUT.
  //
  // Holding no Point leaves a seat the four shrines, and the reason this file
  // once gave for switching off `summonLandingRow` here was that "a seat whose
  // shrine is taken has three more, all neutral". True, until all four are
  // taken. Then the list above is empty of anywhere to stand, and a seat with a
  // full hand and thirty gold has no legal summon on any of the 49 squares —
  // and if it has no bodies left either, no legal action at all, while its
  // non-empty deck keeps it from being eliminated. It sits out to the round-50
  // timeout. That is the same lockout `summonLandingRow` documents fixing for
  // Void Tower with measured numbers, arrived at by the other door.
  //
  // It does not take an opponent trying: measured over four-seat AI mirrors,
  // 18 of 80 games contained a round where a seat had bodies gone, cards in
  // hand and nowhere to put them, the worst run six rounds long.
  //
  // So when every door is shut, the ROAD opens. Not the Point rings — landing
  // on one contests a Point, and an escape hatch must not hand out the win
  // condition — just the thirteen road squares, which is where a seat locked
  // out of its own doors would be walking in from anyway.
  //
  // It opens ONLY on nothing-at-all, which is the discipline the Void Tower
  // fallback got wrong the first time: a version that ran whenever the nearest
  // slot was busy walked spawns steadily deeper into the board, and looked
  // exactly like an opponent appearing where nothing should be able to deploy.
  const usable = (r: number, c: number) =>
    !isImpassable(m, r, c) && !cardAt(state, r, c) && !isCaptured(state, r, c);
  if (doors.some((d) => usable(d.row, d.col))) return doors;
  const road: Pos[] = [];
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (isRoad(m, r, c) && usable(r, c)) road.push({ row: r, col: c });
  return [...doors, ...road];
}

/** Whether a shrine square will take a summon from EITHER side.
 *
 *  Deliberately owner-blind: the four shrines are neutral ground, so the only
 *  questions are whether the square is a shrine at all and whether anything is
 *  already standing on it. First there holds it — which is what makes the lanes
 *  between the Points worth contesting rather than just worth walking down. */
function namedSquareBlocker(
  state: GameState,
  player: PlayerId,
  row: number,
  col: number,
): { ok: boolean; reason?: string } {
  const m = domMap(state);
  if (!m) return { ok: false, reason: "This battlefield deploys by column" };
  if (row < 0 || row >= state.boardSize || col < 0 || col >= state.boardSize)
    return { ok: false, reason: "Off the board" };
  // Either a neutral shrine, or a square on this seat's own edge.
  const shrine = isShrine(m, row, col);
  const mine = homeSlots(state, player).some((s) => s.row === row && s.col === col);
  if (!shrine && !mine) return { ok: false, reason: "Not a shrine or your own edge" };
  if (isImpassable(m, row, col)) return { ok: false, reason: "Nothing can stand there" };
  if (cardAt(state, row, col)) return { ok: false, reason: shrine ? "Shrine is occupied" : "Slot is occupied" };
  if (isCaptured(state, row, col)) return { ok: false, reason: "Slot is permanently captured" };
  return { ok: true };
}

/** Why this Home-row column can't take a summon, or null if it can — the
 *  SLOT-side half of canSummon. Deliberately card-agnostic: Gold, the opening
 *  cost ceiling and the deployment allowance are the other half. */
function homeSlotBlocker(
  state: GameState,
  player: PlayerId,
  col: number,
): string | null {
  const row = homeRow(player, state.boardSize);
  if (col < 0 || col >= state.boardSize) return "Bad column";
  if (isCaptured(state, row, col)) return "Slot is permanently captured";
  if (isContested(state, player, col)) return "Slot is contested by an enemy card";
  if (cardAt(state, row, col)) return "Slot is occupied";
  return null;
}

/** WHERE a summon into `col` actually lands: the home row if that slot is free,
 *  otherwise the nearest open slot up that column — and ONLY when the player has
 *  no open home slot left at all. Null means there is nowhere.
 *
 *  THE SOFTLOCK THIS FIXES. Summoning is column-addressed with the row implied
 *  to be your home row, so a side whose home row is entirely occupied by enemies
 *  cannot play a card at all. In an ordinary match that state ends the game at
 *  once — holding every enemy home slot IS the capture win — so the lockout is
 *  never visible. Void Tower switches capture OFF, so it persists: measured, at
 *  the moment an overrun fired the player held 6.92 cards in hand and 23.79 in
 *  deck, with 0.00 open home slots and 0% of them playable. Thirty-one cards and
 *  no legal move for the rest of the fight.
 *
 *  So the line falls back rather than ceasing to exist. Reinforcements arrive at
 *  the nearest open square in the column you aimed at, which is FORWARD, toward
 *  the thing that took your back line — dangerous ground, deliberately. It is an
 *  escape hatch, not a free redeploy, and it only opens once the home row is
 *  completely gone. */
export function summonLandingRow(
  state: GameState,
  player: PlayerId,
  col: number,
): number | null {
  // Domination has no Home row to fall back FROM, and no lockout to escape: a
  // seat whose shrine is taken has three more, all neutral. Letting the fallback
  // run here would have walked its spawn deeper into the board every time its
  // end filled up — which is exactly what it looks like when an opponent
  // appears somewhere nothing should be able to deploy.
  if (domMap(state)) return null;
  // An off-board column has no landing row, and saying so HERE is what keeps
  // `canSummon` to its contract. `homeSlotBlocker` already answers "Bad column"
  // for one — but this treated that verdict as just another blocked slot and
  // walked the column anyway, indexing `state.slots[row][col]` past the end of
  // the row. A malformed intent got a TypeError out of a function whose whole
  // job is to return a reason, and in a lockstep online match a throw where a
  // refusal belongs is a desync rather than a rejected move.
  if (col < 0 || col >= state.boardSize) return null;
  const home = homeRow(player, state.boardSize);
  if (homeSlotBlocker(state, player, col) === null) return home;

  // THE HATCH BELONGS TO VOID TOWER, and to nothing else.
  //
  // It was written for the Tower and measured there, and the reason is the one
  // stated above: capture is switched OFF in a Tower fight, so a home row taken
  // by the boss's brood is a state that PERSISTS — thirty more rounds of a full
  // hand and no legal move. That is a softlock and it needs a door.
  //
  // A DUEL IS NOT THAT. Work out when this code can even be reached on a 4x4 or
  // 5x5: every home column must be blocked by something this side cannot clear,
  // and the loop below establishes none of them holds one of its OWN cards. So
  // every one of them is captured by the opponent or standing under an opponent
  // — which is `hasCaptureWin` for them, exactly (state.ts: a slot counts as
  // theirs if they have captured it OR are standing on it). The position is not
  // stuck, it is LOST, and the very next Cleanup ends the match.
  //
  // What the hatch did there was let the losing side answer the capture by
  // summoning a fresh body onto its second row — in FRONT of the line that had
  // just taken its home row, where it could kill the occupiers before Cleanup
  // could score them. The reward for taking a home row was a wall of new cards
  // between you and it. Owner-reported, on the AI, and it reads as cheating
  // because from the outside it is indistinguishable from it.
  //
  // So: no fallback outside the Tower. Nothing is softlocked by this — the
  // state it refuses to rescue is one Cleanup from being over.
  if (!state.voidTower) return null;

  // Only when the row is wholly unavailable — otherwise use the open slot.
  if (openHomeSlots(state, player).length > 0) return null;
  // ...and only when it is blocked by things this side CANNOT clear. A home row
  // packed with your OWN cards is not a lockout: move one forward and the slot
  // is yours again, so the fallback stays shut and the ordinary tempo of the
  // game is untouched. Enemy bodies and captured slots are the ones you have no
  // answer to from the hand.
  const home2 = homeRow(player, state.boardSize);
  for (let c = 0; c < state.boardSize; c++) {
    const sitting = cardAt(state, home2, c);
    if (sitting && sitting.owner === player) return null;
  }
  const dir = player === "P1" ? -1 : 1; // away from home, into the board
  // ...AND IT STOPS AT THE HALFWAY LINE. The walk used to run the whole column,
  // which on a 5x5 meant a side whose home row had been captured could land a
  // reinforcement on row 4 — INSIDE THE OPPONENT'S BACK LINE, behind everything
  // they own, one survived round away from capturing their home slots. That is
  // not an escape hatch, it is a teleport into the place the game is won, handed
  // out for having lost your own line.
  //
  // Measured before this: with P2's home row captured and column 2 filled in
  // front of it, `summonLandingRow(P2, 2)` returned 1, then 2, then 3, then 4 —
  // P1's home row.
  //
  // Half the board is the bound because it is the one that needs no judgement:
  // reinforcements arrive on ground you could plausibly still call yours. Past
  // the middle you are not reinforcing, you are landing behind them.
  const lastOwnHalf = home + dir * Math.floor((state.boardSize - 1) / 2);
  for (let row = home + dir; row >= 0 && row < state.boardSize; row += dir) {
    if (dir > 0 ? row > lastOwnHalf : row < lastOwnHalf) break;
    if (isCaptured(state, row, col)) continue;
    if (cardAt(state, row, col)) continue;
    return row;
  }
  return null;
}

/** The first square that will actually TAKE this card from the hand right now,
 *  or null if not one of them will — "is this card playable at all", asked once.
 *
 *  FOUR places in the UI needed that answer and each worked it out for itself:
 *  the tap-to-arm gate, the drag gate, the hand strip's lit/draggable set, and
 *  the idle-turn check that nudges Pass. They disagreed, in both directions,
 *  and both ways round it looked like the game was broken rather than like a
 *  rule:
 *
 *    - the TAP gate asked about one square, the first with no card standing on
 *      it. A CAPTURED Home slot holds no card once its captor walks off, so on
 *      a duel board one captured square at a low column answered "Slot is
 *      permanently captured" for every card in hand while the rest of the Home
 *      row stood open. The card lit up, dragged, and refused the tap.
 *
 *    - the hand strip and the idle-turn check asked by COLUMN, which Domination
 *      refuses outright — it deploys at named squares — so on the 7x7 every
 *      card in hand read as unsummonable, `draggable` was false for the whole
 *      hand, and the game nudged the player toward Pass with four open shrines
 *      and the gold to use them.
 *
 *  Both are the same mistake: a question about the WHOLE board answered from
 *  one square, or in one mode's addressing. Asking here, once, is what keeps
 *  the lit card, the draggable card and the card the tap accepts the same card.
 *
 *  Deliberately returns the SQUARE rather than a boolean: a caller that has to
 *  explain a refusal needs somewhere legal to point at, and the two modes name
 *  their squares differently. */
export function summonSquare(
  state: GameState,
  player: PlayerId,
  handId: string,
): Pos | null {
  const dom = !!domMap(state);
  for (const sq of homeSlots(state, player))
    if (canSummon(state, player, handId, sq.col, dom ? sq.row : undefined).ok) return sq;
  return null;
}

/** Every Home-row column that could take a summon right now — the board's half
 *  of the answer, for the three callers that need it without naming a card. An
 *  empty result means NOTHING in hand is placeable, however much Gold is on the
 *  table, and the UI leans on that distinction: "can't afford it" and "nowhere
 *  to put it" are fixed by different actions. */
export function openHomeSlots(state: GameState, player: PlayerId): number[] {
  const out: number[] = [];
  for (let col = 0; col < state.boardSize; col++)
    if (homeSlotBlocker(state, player, col) === null) out.push(col);
  return out;
}

/** Trample Through (WarPhant): the shove a MOVE would perform, or null if this
 *  move is not one. Exported so the reducer resolves exactly what canMove
 *  approved rather than re-deriving it and risking the two drifting apart.
 *
 *  Conditions, all required: the mover has the trait, the step is a single
 *  square, the destination holds an ENEMY, that enemy is strictly weaker by
 *  effective max HP (auras count), and the square directly beyond it — same
 *  direction, so the victim is driven straight back — is on the board, open and
 *  uncaptured. */
export function shoveTarget(
  state: GameState,
  card: CardInstance,
  to: Pos,
): { victim: CardInstance; dest: Pos } | null {
  if (!card.pos || !getDef(card.defId).keywords.TRAMPLE) return null;
  const dr = to.row - card.pos.row;
  const dc = to.col - card.pos.col;
  if (Math.max(Math.abs(dr), Math.abs(dc)) !== 1) return null; // one square only
  const victim = cardAt(state, to.row, to.col);
  if (!victim || victim.owner === card.owner) return null;
  // Braced Stance (pushImmune) holds here too. `pushBack` and `pull` both
  // refuse to move these cards, and a trample that shoved one anyway would be
  // the single push in the game that ignores "it doesn't budge" — most visibly
  // in a Stormhide Bison mirror, where the same card carries both.
  if (getDef(victim.defId).pushImmune) return null;
  // A FLIER IS OVERHEAD (owner's call): there is nothing underfoot to drive
  // back, so its square is simply taken, like any other occupied one. Grounded
  // (pinned, frozen, stunned, asleep, paralysed), it can be trampled again.
  if (isAirborne(victim)) return null;
  // WEIGHT, unless the trampler is a falling rock. See `tramplesAnything`.
  if (!getDef(card.defId).tramplesAnything
      && effectiveMaxHp(state, victim) >= effectiveMaxHp(state, card)) return null;
  const open = (p: { row: number; col: number }) =>
    p.row >= 0 && p.row < state.boardSize && p.col >= 0 && p.col < state.boardSize
    && !groundClosed(state, p.row, p.col) && !cardAt(state, p.row, p.col);

  // STRAIGHT BACK FIRST — the shove proper, and still what happens whenever
  // there is room for it.
  const beyond = { row: to.row + dr, col: to.col + dc };
  if (open(beyond)) return { victim, dest: beyond as Pos };

  // KNOCKED ASIDE. When the square straight back is off the board, occupied or
  // captured, the victim is driven into any other free square that puts it
  // FURTHER from the trampler than it started.
  //
  // Why this exists: direction was never what stopped a sideways trample — the
  // room beyond was. Forward, "beyond" is deeper into the board and usually
  // empty; sideways it is the next column out, off the edge half the time on a
  // 4-wide board. Same rule, wildly different hit rate, which is why TRAMPLE
  // read as a forward-only charge when it never was one.
  //
  // ANY free square around the victim EXCEPT the one the trampler is vacating,
  // which is what keeps this a shove rather than a swap.
  //
  // "Strictly further from the trampler" was the first cut and it does not do
  // the job: the victim is already adjacent, so at a board edge every free
  // neighbour it has is the same distance away, and the exact lateral case this
  // was built for would still have failed. Preference, not requirement —
  // genuinely-further squares sort first, and a sideways nudge is the fallback.
  //
  // The cost, stated plainly: a victim now resists only when ALL its free
  // neighbours are gone, so TRAMPLE lands far more often for every carrier
  // (Burnout, Hoarfell, WarPhant, Bearocks, Oakgre, Stormhide Bison).
  //
  // Deterministic ordering, because a telegraph broken at random is a lie:
  // furthest from the trampler first, then lowest row, then lowest column. The
  // same tie rule as aimLateral and the spawn placements.
  const origin = card.pos;
  const cand = AROUND
    .map(([r, c]) => ({ row: to.row + r, col: to.col + c }))
    .filter((p) => open(p) && !(p.row === origin.row && p.col === origin.col))
    .sort((a, b) =>
      chebyshev(b as Pos, origin) - chebyshev(a as Pos, origin)
      || a.row - b.row || a.col - b.col);
  return cand.length ? { victim, dest: cand[0] as Pos } : null;
}

const AROUND: readonly (readonly [number, number])[] = [
  [-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1],
];

/** The enemy card standing in the way of a two-step move, or null.
 *
 *  Until this existed `canMove` only ever looked at the DESTINATION, so any
 *  card with reach 2 walked straight through an occupied square — bodies were
 *  something you moved around only because you could not stop on them, never
 *  something that stopped you. Now a body is a body: ANY summoned card holds
 *  its square against an enemy, because any card on the board is defending its
 *  own home whatever its class or keywords say.
 *
 *  WHO IS STOPPED. Anything at SP 10 or below. That is `SP_MID_MAX`, not a
 *  written 11 — it is the same line `movesLikeKing` already draws, so "quick
 *  enough to slip past a shield wall" and "quick enough to cut corners" are one
 *  speed tier rather than two thresholds that could drift apart.
 *
 *  FLYING GOES OVER, which is not an extra rule so much as the existing one:
 *  `applyWalls` already documents that "FLYING cards soar over walls entirely"
 *  and traps skip them for the same reason. A shield wall that grounded dragons
 *  would be the odd case here, not the exemption.
 *
 *  ONLY WHEN EVERY ROUTE IS SHUT. A two-step move usually has more than one
 *  path — an L-shaped pair of orthogonal steps has two, a king's pair has
 *  several — and blocking on the first shut square would stop moves that could
 *  plainly go round. So this walks the candidate middles, in the mover's OWN
 *  step geometry, and only reports a blocker when there is no clear one.
 *
 *  Allies never block: an ally in the way reads as a clear route, which is what
 *  it was before this function existed. The ask was to stop opponents. */
/** Does MASONRY stand in every route this move could take?
 *
 *  A citadel is a wall, so a card may not walk through one. This is the passage
 *  half of that; `rangedCanSee` is the sight half. Kept separate from
 *  `pathBlocker` because that one answers "which enemy CARD is in the way" and
 *  returns it for the refusal message — a wall is not a card and has nobody to
 *  name.
 *
 *  A two-step move has up to two one-step routes between its ends. It is only
 *  blocked when EVERY one of them runs through a wall: with a way round, there
 *  is a way round. FLYING goes over, like it does over a body.
 */
export function terrainBlocksPath(state: GameState, card: CardInstance, to: Pos): boolean {
  if (!card.pos) return false;
  const def = getDef(card.defId);
  if (def.keywords.FLYING) return false;
  const sp = effectiveSp(state, card);
  const step = movesLikeKing(def, card, sp) ? chebyshev : manhattan;
  if (step(card.pos, to) !== 2) return false;
  let routes = 0;
  let walled = 0;
  for (const [dr, dc] of AROUND) {
    const mid = { row: card.pos.row + dr, col: card.pos.col + dc } as Pos;
    if (mid.row < 0 || mid.row >= state.boardSize) continue;
    if (mid.col < 0 || mid.col >= state.boardSize) continue;
    if (step(card.pos, mid) !== 1 || step(mid, to) !== 1) continue;
    routes++;
    if (slotIsImpassable(state, mid.row, mid.col)) walled++;
  }
  return routes > 0 && walled === routes;
}

export function pathBlocker(
  state: GameState,
  card: CardInstance,
  to: Pos,
): CardInstance | null {
  if (!card.pos) return null;
  const def = getDef(card.defId);
  if (def.keywords.FLYING) return null;
  const sp = effectiveSp(state, card);
  if (sp > SP_MID_MAX) return null;
  const step = movesLikeKing(def, card, sp) ? chebyshev : manhattan;
  // Two steps is the only walk-through there is, because `moveReach` caps at 2.
  // A longer move can only be Rayfen's Wind Warp, which is a warp rather than a
  // walk — there is no square it passes through for a body to stand in.
  if (step(card.pos, to) !== 2) return null;
  // The eight surrounding squares, not a board scan. Any square one step away
  // is one of these under EITHER geometry (manhattan-1 is a subset of the
  // eight, chebyshev-1 is exactly the eight), so `step` still picks the right
  // four or eight and the answer is identical. It matters because this sits
  // inside `legalMoves`, which already calls `canMove` once per square: a scan
  // here made move generation O(n^4) per card in the AI's hot loop.
  let blocker: CardInstance | null = null;
  for (const [dr, dc] of AROUND) {
    const mid = { row: card.pos.row + dr, col: card.pos.col + dc } as Pos;
    if (mid.row < 0 || mid.row >= state.boardSize) continue;
    if (mid.col < 0 || mid.col >= state.boardSize) continue;
    if (step(card.pos, mid) !== 1 || step(mid, to) !== 1) continue;
    const occ = cardAt(state, mid.row, mid.col);
    if (!occ || occ.owner === card.owner) return null; // a way round exists
    blocker = occ;
  }
  return blocker;
}

export function canMove(
  state: GameState,
  player: PlayerId,
  instanceId: string,
  to: Pos,
): { ok: boolean; reason?: string } {
  if (state.phase !== "prep") return { ok: false, reason: "Not the Prep Phase" };
  if (state.prep?.priority !== player)
    return { ok: false, reason: "You don't have priority" };
  if (state.prep.movedThisTurn)
    return { ok: false, reason: "Already moved a card this priority turn" };
  const card = state.cards[instanceId];
  if (!card || !card.pos) return { ok: false, reason: "No such card on board" };
  if (card.owner !== player) return { ok: false, reason: "Not your card" };
  if (hasStatus(card, "STUN"))
    return { ok: false, reason: "STUNNED — no attack, move, or Special" };
  if (hasStatus(card, "SLEEP"))
    return { ok: false, reason: "ASLEEP — cannot move until woken" };
  if (hasStatus(card, "FRIGHTEN"))
    return { ok: false, reason: "FRIGHTENED — cannot move" };
  // A boss holds its home row for the opening — see BOSS_HOLD_ROUNDS. Sliding
  // ALONG the row is still fine; what it cannot do is leave it.
  if (bossHeldHome(state, card, getDef(card.defId))
      && to.row !== homeRow(card.owner, state.boardSize)) {
    return { ok: false, reason: "The boss has not moved from its home row yet" };
  }
  // EMPLACED — its gait is its whole movement. See `holdsPosition`.
  if (getDef(card.defId).holdsPosition)
    return { ok: false, reason: "This card holds its position" };
  const base = moveReachFor(state, card);
  if (base === 0) return { ok: false, reason: "This card can't move (SP 0)" };
  // ROADS: +1 while the move runs along the cross. Applied to the reach rather
  // than to the distance so a rooted card (reach 0, refused above) gets nothing
  // from standing on a lane — a road is a faster way to travel, not a way to
  // travel at all.
  const dm = domMap(state);
  const onRoad = !!dm && runsAlongRoad(dm, card.pos, to);
  const reach = base + (onRoad ? 1 : 0);
  if (to.row < 0 || to.row >= state.boardSize || to.col < 0 || to.col >= state.boardSize)
    return { ok: false, reason: "Off the board" };
  // FLYING, MOUNTED and FAST-tier cards move like a chess king — a diagonal step
  // costs 1, not 2. See movesLikeKing.
  const dist = movesLikeKing(getDef(card.defId), card, effectiveSp(state, card))
    ? chebyshev(card.pos, to)
    : manhattan(card.pos, to);
  if (dist === 0) return { ok: false, reason: "Already there" };
  // Wind Warp (Rayfen): the ONLY rule it skips is the distance one. Everything
  // below still applies to it, the home-to-home ban included.
  if (dist > reach && !getDef(card.defId).windWarp)
    return { ok: false, reason: `Too far (reach ${reach})` };
  // No home-to-home dash: a card standing on its OWN home row may not land on
  // the enemy's in a single move. With the fast tier reaching 3 slots, a 4x4
  // board is exactly 3 rows deep — so a quick card could otherwise leave the
  // back line and take a capture slot in one step, before the opponent had a
  // turn to answer it. Crossing still takes two moves; this costs the dash, not
  // the destination.
  if (
    card.pos.row === homeRow(card.owner, state.boardSize) &&
    to.row === homeRow(enemyOf(card.owner), state.boardSize)
  )
    return { ok: false, reason: "Can't cross from your Home row to theirs in one move" };
  const occupant = cardAt(state, to.row, to.col);
  if (occupant && !shoveTarget(state, card, to)) {
    // A trampler is told WHY: the same step onto a body on the ground works.
    if (getDef(card.defId).keywords.TRAMPLE && occupant.owner !== card.owner && isAirborne(occupant))
      return { ok: false, reason: `${getDef(occupant.defId).name} is flying — TRAMPLE can't reach it` };
    return { ok: false, reason: "Destination occupied" };
  }
  // …and now the squares BETWEEN, which nothing used to look at. Checked after
  // the destination so "occupied" still wins when both are true — the shorter,
  // more obvious reason is the more useful one to show.
  const wall = pathBlocker(state, card, to);
  if (wall)
    return { ok: false, reason: `${getDef(wall.defId).name} holds the way — too slow to slip past` };
  // ...and the same question asked of the masonry: a citadel is a wall, and the
  // only way past one is around it.
  if (terrainBlocksPath(state, card, to))
    return { ok: false, reason: "The citadel wall is in the way" };
  // Captured slots are locked: cards may pass through, but can't stop on one.
  if (isCaptured(state, to.row, to.col))
    return { ok: false, reason: "Slot is permanently captured (locked)" };
  // ...and so is a citadel or the closed centre of the road cross.
  if (slotIsImpassable(state, to.row, to.col))
    return { ok: false, reason: "Nothing can stand there" };
  return { ok: true };
}

/** All slots `instanceId` may legally move to right now. */
export function legalMoves(state: GameState, player: PlayerId, instanceId: string): Pos[] {
  const out: Pos[] = [];
  for (let row = 0; row < state.boardSize; row++)
    for (let col = 0; col < state.boardSize; col++) {
      const pos = { row, col } as Pos;
      if (canMove(state, player, instanceId, pos).ok) out.push(pos);
    }
  return out;
}

// ── targeting ───────────────────────────────────────────────────────────────

/**
 * Can `attacker` target `target` with an attack or targeted special?
 * - Melee: adjacent squares only — the 8 surrounding cells (within 1 row AND
 *   1 column, chess-king reach). Ranged: any slot.
 * - Home Slot Targeting Rule: a slot in the DEFENDER's home row can only be
 *   targeted from a Mid row (1/2) or from inside that home row itself.
 * - FLYING: immune to Melee — unless the attacker is ALSO flying (a flying
 *   melee card can strike other fliers), OR the flier is grounded by a pinning
 *   status (ROOT/FREEZE/STUN/SLEEP/PARALYZE), so melee lands. STEALTH:
 *   untargetable until it attacks.
 */
/** How far a ranged BASIC attack sees, in king-steps (Chebyshev distance). */
export const RANGED_REACH = 2;

/**
 * Ranged line of sight: everything within RANGED_REACH king-steps — a 5×5 box
 * centred on the shooter — with bodies blocking along the straight lines.
 *
 * Range is Chebyshev distance, NOT a queen's ray. Ray-only left holes at the
 * knight-shaped squares (one row over, two columns across): a card two steps
 * away, plainly beside you, was untargetable at any odds. The gap showed up in
 * play — a Dart Frog on r1c3 could not shoot Rhyolite on r2c1 and had its whole
 * attack greyed out with two enemies standing next to it.
 *
 * Blocking still applies, but only where a straight line exists (same row,
 * same column, or a true diagonal). On those the single intervening square
 * stops the shot; the blocker itself stays a legal target, since you can always
 * shoot the thing in your face. Knight-shaped shots have no single line to
 * interrupt, so they arc over the gap and cannot be screened by an ordinary body.
 * A TANK screens far more — any line of fire over it, and its neighbours —
 * see `tankScreens` (BULWARK).
 *
 * Only ENEMY bodies block. Chess would have your own pieces screen too, but a
 * formation that silently disarms your own archer reads as a broken UI rather
 * than as a tactic — you advance into your own firing lane constantly. Allies
 * are shot past; the enemy front line is what shields their back row.
 */
export function rangedCanSee(
  state: GameState,
  from: Pos,
  to: Pos,
  shooter: PlayerId,
  reach: number = RANGED_REACH,
): boolean {
  const dr = to.row - from.row;
  const dc = to.col - from.col;
  const adr = Math.abs(dr);
  const adc = Math.abs(dc);
  if (adr === 0 && adc === 0) return false;
  const dist = Math.max(adr, adc);
  if (dist > reach) return false;
  // Straight line → walk it and let an ENEMY body in between stop the shot.
  const onLine = dr === 0 || dc === 0 || adr === adc;
  if (onLine) {
    const sr = Math.sign(dr);
    const sc = Math.sign(dc);
    for (let i = 1; i < dist; i++) {
      const r = from.row + sr * i;
      const c = from.col + sc * i;
      // A CITADEL is cover. The four Points are fortifications with a solid
      // middle, and a shot that would pass straight through one is stopped by
      // it — so the squares behind a citadel are somewhere a card can actually
      // shelter, and taking a Point means fighting around its walls rather than
      // shooting across them. Unlike a body, it screens EVERYONE: it is masonry,
      // not a formation, so it does not care whose shot it is.
      if (slotIsImpassable(state, r, c)) return false;
      // Stop BEFORE the target: a body between blocks, the target itself doesn't.
      const between = cardAt(state, r, c);
      if (between && between.owner !== shooter) return false;
    }
  }
  // BULWARK — a Tank screens far more than a body does. See `tankScreens`.
  if (dist >= 2 && tankScreens(state, from, to, shooter)) return false;
  return true;
}

/** Does the line of fire from `from` to `to` pass through the INTERIOR of the
 *  square `k`? Centre to centre; a corner touch does not count, so a true
 *  diagonal crosses exactly the squares on its diagonal. */
export function lineCrosses(from: Pos, to: Pos, k: Pos): boolean {
  if ((k.row === from.row && k.col === from.col) || (k.row === to.row && k.col === to.col)) return false;
  let lo = 0;
  let hi = 1;
  const slab = (s: number, d: number, kk: number): boolean => {
    if (d === 0) return s === kk;
    let a = (kk - 0.5 - s) / d;
    let b = (kk + 0.5 - s) / d;
    if (a > b) [a, b] = [b, a];
    if (a > lo) lo = a;
    if (b < hi) hi = b;
    return true;
  };
  if (!slab(from.row, to.row - from.row, k.row)) return false;
  if (!slab(from.col, to.col - from.col, k.col)) return false;
  return lo < hi;
}

/**
 * BULWARK — the Tank class rule (owner, 2026-09-29: "Tanks should be better at
 * blocking and preventing people from shooting over them"). Any enemy (to
 * `shooter`) Tank on the board stops a shot two or more steps long when:
 *
 *  - the line of fire passes OVER its square, at any angle — an ordinary body
 *    only stops a straight-line shot, so knight-shaped shots used to arc past
 *    everything; or
 *  - the target stands NEXT TO the Tank and the Tank is IN FRONT of it —
 *    nearer the shooter (owner, 2026-09-30: a Tank beside or behind the
 *    target covering it made targeting look random). Re-measured at 761298df:
 *    Tanks-out delta +3.5 with no Bulwark, +2.8 with this — most of the
 *    buff was the cover from beside and behind.
 *
 * The Tank itself stays a legal target, like any blocker. Bosses are giants
 * with their own rules and do not carry it, so the Tower's tuning is untouched;
 * nor do the gates (`guardsHomeRow`), whose screen is deliberately one column
 * each — breaking one gate must open that lane, not stay covered by the next.
 *
 * MEASURED (4x4, the 28 builder pair squads vs the 35 premades, both seats):
 * swapping every Tank for the best same-cost card of another class went from
 * +5.8 points (19/26 squads better without Tanks) to -0.9 (11/26); 5x5 +3.5 ->
 * -3.1. The line rule alone reached only +3.9, a wider corridor +3.7; adding
 * ranged Specials to the guard overshot to -2.1, so Specials stay unscreened.
 */
/** Who carries BULWARK: Tanks, and Warriors since 2026-09-30 (owner: "give
 *  warriors the block too" — measured on the 8 element cores, no element moved
 *  more than 1.6 points, all within noise). Never a boss or a gate. */
export function holdsTheLine(def: { cardClass: string; boss?: boolean; guardsHomeRow?: boolean }): boolean {
  return (def.cardClass === "Tank" || def.cardClass === "Warrior") && !def.boss && !def.guardsHomeRow;
}

export function tankScreens(state: GameState, from: Pos, to: Pos, shooter: PlayerId): boolean {
  for (const c of Object.values(state.cards)) {
    const k = c.pos;
    if (!k || c.owner === shooter) continue;
    const def = getDef(c.defId);
    if (!holdsTheLine(def)) continue;
    if ((k.row === to.row && k.col === to.col) || (k.row === from.row && k.col === from.col)) continue;
    // IN FRONT only: the Tank must stand nearer the shooter than its neighbour
    // does. A Tank beside or behind the target covering it read as random.
    const near = Math.max(Math.abs(k.row - from.row), Math.abs(k.col - from.col));
    const far = Math.max(Math.abs(to.row - from.row), Math.abs(to.col - from.col));
    if (near < far && Math.max(Math.abs(k.row - to.row), Math.abs(k.col - to.col)) === 1) return true;
    if (lineCrosses(from, to, k)) return true;
  }
  return false;
}

/**
 * How far this card's BASIC attack reaches, in king-steps.
 *
 * King of the Hill's reach half: a card that has left its OWN summoning row
 * sees one square further. Holding the back line keeps you short-sighted;
 * pushing off it is what buys the extra square, and a shooter that has fought
 * all the way onto the enemy's home row keeps the bonus.
 *
 * Melee is deliberately excluded — it keeps plain king-step adjacency, so this
 * never turns a melee card into a reach-2 attacker. Returns the base reach for
 * a melee card anyway; the melee branch in canTarget never consults it.
 */
export function rangedReachFor(state: GameState, card: CardInstance): number {
  const advanced = card.pos != null && card.pos.row !== homeRow(card.owner, state.boardSize);
  // `reachBonus` (Ballista): extra king-steps of BASIC ranged reach, printed on
  // the card. STACKS with the King-of-the-Hill +1 above rather than overriding
  // it — a siege engine that walked forward should still see further, and every
  // other reach modifier in the game is additive.
  const printed = getDef(card.defId).reachBonus ?? 0;
  return RANGED_REACH + printed + (advanced ? 1 : 0);
}

/** Is `card` currently hidden by stealth — untargetable by an ordinary attack?
 *  The SINGLE source of truth, because three call sites read it and drifted:
 *  two ignored Magalogoon's move-break and hid it "all the time".
 *
 *  Three ways to be hidden, and Magalogoon's is deliberately NOT the keyword:
 *   - a granted STEALTH status — the KEYWORD'S rule for as long as it lasts:
 *     hidden each round until the card attacks, then in the open for the rest
 *     of that round (owner, 2026-10-04: one STEALTH, one meaning). A grant that
 *     lands AFTER the attack (a kill, a vanishing Special) hides it at once;
 *   - the STEALTH keyword — hides until the card attacks this round
 *     (Frostveil, Obsidian);
 *   - Swamp Monster (Magalogoon) — a CONDITIONAL passive, hidden only while it
 *     has neither moved nor attacked this round. No standing keyword, so it is
 *     never "always" stealthed. */
export function isStealthed(def: CardDef, card: CardInstance): boolean {
  if (card.statuses.some((s) => s.kind === "STEALTH" && s.duration > 0 && !s.revealed)) return true;
  if (def.keywords.STEALTH && !card.attackedThisRound) return true;
  // Idle stealth needs a whole round still: acting last round keeps it in the
  // open this round too (`exposedFromLastRound`), not just until Cleanup.
  if (def.stealthWhenIdle && !card.attackedThisRound && !card.movedThisRound
    && !card.exposedFromLastRound) return true;
  return false;
}

/** An attack (basic, Special, Talent, dive) takes a granted STEALTH off for the
 *  rest of the round, as the keyword's `attackedThisRound` does. Called beside
 *  every `attackedThisRound = true`, before the action resolves, so a cloak the
 *  same action grants (Vanish, a kill's cover) still hides the card. */
export function revealStealth(card: CardInstance): void {
  for (const s of card.statuses) if (s.kind === "STEALTH") s.revealed = true;
}

/** Statuses that drag a FLYING card out of the air. It stays aloft by actively
 *  flying, so anything that pins or incapacitates it — rooted, frozen, stunned,
 *  asleep, or paralysed — drops it to the ground where melee can reach. Pure
 *  damage/vision debuffs (BLEED/BURN/WEAKEN/BLIND) leave it flying. */
const GROUNDING_STATUSES: StatusKind[] = ["ROOT", "FREEZE", "STUN", "SLEEP", "PARALYZE"];
export function isGrounded(card: CardInstance): boolean {
  return GROUNDING_STATUSES.some((s) => hasStatus(card, s));
}

/** UP IN THE AIR right now: FLYING (the keyword, or FireFly's granted flight)
 *  and not dragged down by a grounding status. Nothing that runs a body down
 *  can reach it (owner's call): a TRAMPLE shove, a rider's trample on the way
 *  past, a stampede up the lane. A grounded flier is on the ground, the same
 *  line melee draws. */
export function isAirborne(card: CardInstance): boolean {
  const flies = Boolean(getDef(card.defId).keywords.FLYING) || (card.flyingRoundsLeft ?? 0) > 0;
  return flies && !isGrounded(card);
}

export function canTarget(
  state: GameState,
  attacker: CardInstance,
  target: CardInstance,
  asRanged = false, // a ranged special ignores the melee reach/FLYING limits
  forBasic = false, // BASIC attacks only: applies the ranged queen-line limit
  /** Extra melee reach, in king-steps. A Special that CHARGES may aim as far as
   *  it can travel — see validSpecialTargets. Widens the melee square ONLY: a
   *  ground charger still cannot pull a flier out of the air, which is why this
   *  exists instead of just flagging those Specials `ranged`. */
  extraReach = 0,
  /** A SPECIAL that reaches into the enemy home row. The card-level
   *  `ignoresHomeRule` widens everything a card does, basics included; this is
   *  the same exemption scoped to one ability, declared as a param so the
   *  targeting layer reads it the way it already reads `reach` and
   *  `chargeFirst`. Snapmaw's Devour is the first: it may bite anything ROOTed
   *  anywhere, and having spent a root on the target is the price. */
  ignoreHomeRule = false,
  /** ANTI-AIR: this attack may pick a FLYING target that melee could not.
   *
   *  Deliberately NOT `ranged`, which is the other way to reach a flier and
   *  the wrong one here: `asRanged` skips the whole melee block, so it also
   *  throws away the Special's `reach` and turns a "within 2 spaces" burst into
   *  a board-wide nova. This lifts ONLY the FLYING dodge and leaves the radius
   *  exactly where the card printed it.
   *
   *  Why it exists: every melee Void Tower boss was unanswerable-proof against
   *  fliers, INCLUDING the five whose Specials apply a grounding status. They
   *  could not land ROOT on a flier because they could not target one in the
   *  first place — the status was the answer and the answer needed the status. */
  antiAir = false,
): boolean {
  if (!attacker.pos || !target.pos) return false;
  if (target.owner === attacker.owner) return false;
  const aDef = getDef(attacker.defId);
  const tDef = getDef(target.defId);

  // HOLD THE LINE: a standing gate screens the home square DIRECTLY BEHIND IT.
  // Checked FIRST, above every reach and sight rule, because it must not care
  // how the attacker gets there — a flier or a shooter reaching over the wall to
  // kill what it protects is the exact thing this exists to stop.
  //
  // Per COLUMN, because the wall is five gates wide (see `voidGateSeats`): the
  // whole line is screened while it stands, and every gate you break opens the
  // lane behind that one. That is the shape of the fight — pick a gate, commit
  // to it, and live with the hole you have made. A row-wide screen off a single
  // gate would instead switch the fight off wholesale; measured, it took
  // Permafrost from 77.1% to 27.1%, since a slow ranged boss then had nothing it
  // could legally touch anywhere.
  //
  // The gates sit IN FRONT of the home row (`voidGateSeats`), so they stay
  // targetable — which is the whole idea.
  if (target.pos.row === homeRow(target.owner, state.boardSize)
      && boardCards(state, target.owner).some(
        (c) => c.curHp > 0 && c.pos && getDef(c.defId).guardsHomeRow
          && c.pos.col === target.pos!.col))
    return false;

  // A pocketed ranged shot (Surge's Electro Surge) makes THIS basic a ranged
  // one: it drops the melee reach/FLYING limits and picks up the ranged reach
  // cap and sight screen instead, exactly like any other shooter. Scoped to
  // basics — the grant is an ATTACK, not a general upgrade, so it must not
  // quietly widen the card's Specials as well.
  const pocketShot = forBasic && (attacker.rangedShotsLeft ?? 0) > 0;
  const melee = aDef.attackType === "Melee" && !asRanged && !pocketShot;

  // STEALTH: untargetable — unless the attacker stands in its own Blazing Sun, a
  // Totem stands on its side, or a card carrying `revealsStealth` (Sonar Ping) is
  // alive on that side. Those are the effects in the game that reveal cloaked
  // cards.
  //
  // Read HERE and not in `isStealthed`: that takes `(def, card)` and has no
  // `state`, so it cannot see a third card's flag. canTarget is the single door
  // every attack, Special and spell passes through, and is where `guardsHomeRow`
  // is read for the same reason.
  if (
    isStealthed(tDef, target) &&
    !fieldFlag(state, attacker, "seeStealth") &&
    !hasTotemSpirit(state, attacker) &&
    !boardCards(state, attacker.owner).some(
      (c) => c.curHp > 0 && getDef(c.defId).revealsStealth,
    )
  )
    return false;
  // FLYING dodges melee — but a flying attacker can still strike other fliers,
  // and a flier pinned by a grounding status (rooted/frozen/stunned/asleep/
  // paralysed) is dragged out of the air, so melee connects on it too.
  // FLYING here is the keyword OR FireFly's granted temporary flight.
  const targetFlying = tDef.keywords.FLYING || (target.flyingRoundsLeft ?? 0) > 0;
  const attackerFlying = aDef.keywords.FLYING || (attacker.flyingRoundsLeft ?? 0) > 0;
  if (targetFlying && melee && !attackerFlying && !isGrounded(target) && !antiAir) return false;
  // Shadow (Squall): only adjacent attackers reach it — ranged shots from a row
  // or more away find nothing to hit.
  if (
    tDef.onlyAdjacentAttackers &&
    (Math.abs(attacker.pos.row - target.pos.row) > 1 || Math.abs(attacker.pos.col - target.pos.col) > 1)
  )
    return false;

  if (melee) {
    const dRow = Math.abs(attacker.pos.row - target.pos.row);
    const dCol = Math.abs(attacker.pos.col - target.pos.col);
    // A MELEE GIANT still has arms the length of the board. Floor 5's rule is
    // that its bosses reach all of it with a BASIC, and two of them are melee —
    // a rule that only reached ranged cards would be a rule about half the
    // floor. The sight screen still applies below, so a body in the lane still
    // stops the swing and the player's Fortress Gates are still cover.
    const reach = aDef.fullBoardBasic && forBasic ? state.boardSize : 1 + extraReach;
    // Beyond a king-step, a giant's swing is screened exactly as a shot is:
    // ordinary melee has no sight rule because it never reaches past the next
    // square, so the rule has to be stated here rather than inherited.
    if (aDef.fullBoardBasic && forBasic && Math.max(dRow, dCol) > 1
        && !rangedCanSee(state, attacker.pos, target.pos, attacker.owner, reach))
      return false;
    if (dRow > reach || dCol > reach) {
      // Long Reach (Shadow Horsemen): a BASIC may also strike along the four
      // straight lines out to `basicLineReach`. Everything off those lines stays
      // at melee's usual one step, so this widens the threat into a cross rather
      // than into a bigger square.
      const lineReach = forBasic ? aDef.basicLineReach ?? 0 : 0;
      const onLine = dRow === 0 || dCol === 0;
      if (
        lineReach < 2 ||
        !onLine ||
        Math.max(dRow, dCol) > lineReach ||
        // Reuse the ranged sight rule so an enemy standing in the lane screens
        // the card behind it — a lance does not reach through a body.
        !rangedCanSee(state, attacker.pos, target.pos, attacker.owner, lineReach)
      )
        return false;
    }
  } else if (forBasic && aDef.targetsOnSound) {
    // Echolocation (The Deepest): blind, aims by sound. A basic can only find a
    // target that is right beside it (king reach) or that MADE A NOISE this
    // round — heard anywhere on the board. A far enemy that stood still and did
    // nothing is silent.
    //
    // FOOTSTEPS **OR** BLOWS. Movement used to be the only sound in the game,
    // and that was both wrong and the whole of the card's problem: an archer
    // that plants itself and fires all match was inaudible, so the one archetype
    // The Deepest could never answer was the one that never has to approach it.
    // On a 3-SP body that cannot close the distance either, a cost-10 Mythic
    // spent whole matches unable to take a shot. Swinging a weapon is not quiet.
    const dRow = Math.abs(attacker.pos.row - target.pos.row);
    const dCol = Math.abs(attacker.pos.col - target.pos.col);
    const kingClose = dRow <= 1 && dCol <= 1;
    if (!kingClose) {
      const struck = Object.keys(target.struckThisRound ?? {}).length > 0;
      if (!target.movedThisRound && !struck) return false;
      // It hears the movement anywhere, but the shot still can't pass through a
      // screen of enemy bodies — sound reaches, a projectile doesn't.
      if (!rangedCanSee(state, attacker.pos, target.pos, attacker.owner, state.boardSize)) return false;
    }
  } else if (forBasic && !aDef.ignoresHomeRule) {
    // Ranged BASIC: king-step reach, blocked by enemy bodies on a straight line.
    // Reach is 2 from the summoning row and 3 once advanced off it — see
    // rangedReachFor. Specials are deliberately exempt and keep their full-board
    // reach, so the AoE specials tuned in the balance pass are untouched.
    // Catapult (Pumpkin's ignoresHomeRule) is ALSO exempt — it lobs over the
    // whole battlefield, so it skips both this reach cap and the sight screen,
    // the same as a ranged Special. Without this the reach cap (added after
    // Catapult shipped) quietly grounded it, worst on the bigger board.
    //
    // HOME DEFENCE. A ranged card standing in its OWN home row sees the whole
    // of that row. Reach 2 meant a shooter holding the back line could not
    // answer an invader more than two columns away — on a 5x5 board a defender
    // at column 0 simply could not shoot something standing on its own home row
    // at column 4, which is the one place a defender most needs to reach. The
    // card was in position, facing the right way, and the rule said no.
    //
    // Scoped as narrowly as the problem: the attacker must be home, the target
    // must be in that same row, and it only widens the REACH. The sight screen
    // still applies, so a nearer invader in the lane still blocks the shot at a
    // farther one — you deal with what is in front of you first. King of the
    // Hill is untouched everywhere else: holding the back line still costs you
    // the +1 reach in every other direction, so this buys defence, not board
    // control.
    const ownHome = homeRow(attacker.owner, state.boardSize);
    const defendingOwnHome = attacker.pos.row === ownHome && target.pos.row === ownHome;
    // A GIANT sees the whole board — the same widening home defence performs,
    // and deliberately only the widening: the sight screen below still applies,
    // so the Fortress Gates a Void Tower player is given for free are still
    // cover on the one floor where every boss outranges them.
    const reach = aDef.fullBoardBasic || defendingOwnHome
      ? state.boardSize
      : rangedReachFor(state, attacker);
    if (!rangedCanSee(state, attacker.pos, target.pos, attacker.owner, reach)) return false;
  }

  const defenderHome = homeRow(target.owner, state.boardSize);
  if (
    // DOMINATION HAS NO HOME-SLOT RULE (owner, 2026-10-03). The 7x7 is won on
    // the Points, not by capturing a back row, so a back row you could not
    // shoot into was only a place to hide. The 4x4 and 5x5 keep it.
    !state.domination &&
    target.pos.row === defenderHome &&
    defenderHome === homeRow(enemyOf(attacker.owner), state.boardSize) &&
    !aDef.ignoresHomeRule && // Catapult-style passives skip this rule
    !ignoreHomeRule &&        // …and a Special may claim the same exemption alone
    // Totem Spirit sees the invasion row from anywhere — the "hit through
    // invasion blind" half of the aura. Without it a card sitting in its own home
    // row cannot touch the enemy home row at all, however good its aim.
    !hasTotemSpirit(state, attacker)
  ) {
    // "Mid" means ANY row between the two home rows, derived from the board
    // rather than hardcoded. It used to read `ar === 1 || ar === 2`, which is
    // every mid row on a 4x4 and only SOME of them on a 5x5 — leaving row 3 a
    // safe zone that P1 alone benefited from, since row 3 is adjacent to P1's
    // home row and nowhere near P2's. An enemy could stand directly in front of
    // your back line and be told it had no valid action.
    //
    // Stated positively, the rule is simply: you cannot reach across the whole
    // board into the enemy home row from inside your own. Once you have left
    // home you are close enough, wherever you are.
    //
    // NOTE this is NOT `isMidRow`, which stays rows 1-2 at both sizes on
    // purpose (see its comment) because widening it would re-tune every King of
    // the Hill bonus at once. Same words, two different questions.
    if (attacker.pos.row === homeRow(attacker.owner, state.boardSize)) return false;
  }
  return true;
}

/** Enemy cards `attacker` can currently hit with a basic attack / enemy-targeted special. */
export function validTargets(
  state: GameState,
  attackerId: string,
  forBasic = true,
  /** Extra melee reach, in king-steps — see canTarget. The on-summon path uses
   *  it for an ability that CHARGES before it strikes: without it the target
   *  list is measured from where the card landed, which for a Melee card is its
   *  own home row, so the charge had nothing to run at. */
  extraReach = 0,
): CardInstance[] {
  const attacker = state.cards[attackerId];
  if (!attacker || !attacker.pos) return [];
  // RELOADING (Ballista's Crank and Loose). Gated HERE rather than in
  // `canBasicAttack` because the AI reads this list directly and would otherwise
  // swing anyway — this is the one door the UI, the AI and canBasicAttack all
  // pass through. Basics only: an on-summon or charge borrow passes
  // forBasic=false and is not a shot the crew has to wind back.
  if (forBasic && getDef(attacker.defId).attackEveryOtherRound
      && attacker.lastBasicRound === state.round - 1) return [];
  // forBasic defaults TRUE: this is the basic-attack target list (UI, AI, the
  // battle resolver). On-summon abilities borrow it for "everything in normal
  // range" and pass false — they are not basics and keep the old full reach,
  // same exemption the Specials get.
  // PARALYZE, when this turn's coin has already come up against it. Gated here
  // for the same reason as RELOADING: the UI, the AI and canBasicAttack all
  // read this list. Enemies only — a healer's touch on an ally was never subject
  // to the coin (basicAttack resolves it before the PARALYZE check).
  const enemies = forBasic && paralyzedThisTurn(state, attackerId)
    ? []
    : enemyCards(state, attacker.owner).filter((t) =>
        canTarget(state, attacker, t, false, forBasic, extraReach),
      );
  // Morning Dew (Vernal): a healer aims its basic at hurt friends too. Only
  // wounded allies are offered — healing something at full HP is a wasted turn,
  // and it keeps the AI from picking one.
  if (!getDef(attacker.defId).basicHealsAllies) return enemies;
  const hurtAllies = boardCards(state, attacker.owner).filter(
    (a) => a.instanceId !== attackerId && a.curHp > 0 && a.curHp < effectiveMaxHp(state, a),
  );
  return [...enemies, ...hurtAllies];
}

/** Ice Armor (Glacius): the ALLIES its basic may be aimed at — any living ally
 *  but itself, within its basic reach (king-step 1 for melee, `rangedReachFor`
 *  for ranged). Kept out of `validTargets` on purpose — see `basicShieldsAllies`. */
export function allyShieldTargets(state: GameState, attackerId: string): CardInstance[] {
  const attacker = state.cards[attackerId];
  if (!attacker?.pos || !getDef(attacker.defId).basicShieldsAllies) return [];
  const reach = getDef(attacker.defId).attackType === "Melee" ? 1 : rangedReachFor(state, attacker);
  return boardCards(state, attacker.owner).filter((a) =>
    a.instanceId !== attackerId && a.curHp > 0 && a.pos
    && Math.max(Math.abs(a.pos.row - attacker.pos!.row), Math.abs(a.pos.col - attacker.pos!.col)) <= reach);
}

/** SPIRIT HOWL (Totem, owner 2026-12-16: "weakness opponents and +1 DMG for
 *  allies in range for 2 rounds"). "In range" is the card's own BASIC reach,
 *  the same ring `allyShieldTargets` uses: king-steps up to `rangedReachFor`
 *  (1 for melee), so it grows when Totem leaves its home row. Allies include
 *  Totem itself. One function, read by the handler and the AI alike. */
export function howlReach(state: GameState, caster: CardInstance): { allies: CardInstance[]; enemies: CardInstance[] } {
  if (!caster.pos) return { allies: [], enemies: [] };
  const reach = getDef(caster.defId).attackType === "Melee" ? 1 : rangedReachFor(state, caster);
  const near = (c: CardInstance) => c.curHp > 0 && !!c.pos && chebyshev(c.pos, caster.pos!) <= reach;
  return {
    allies: boardCards(state, caster.owner).filter(near),
    enemies: enemyCards(state, caster.owner).filter(near),
  };
}

/** Ally cards a friendly-targeted special may pick (any ally on board, incl. self). */
export function validAllyTargets(state: GameState, attackerId: string): CardInstance[] {
  const attacker = state.cards[attackerId];
  if (!attacker || !attacker.pos) return [];
  return boardCards(state, attacker.owner);
}

/** Enemy targets for this card's Special — like validTargets, but a special
 *  flagged `ranged` reaches any slot even on a Melee card. */
export function validSpecialTargets(
  state: GameState,
  attackerId: string,
  /** The ability being aimed. Defaults to the card's Special; a Talent passes
   *  itself, so its own `ranged` / `reach` / charge params decide its reach. */
  ability?: { ranged?: boolean; params?: Record<string, number | string> },
): CardInstance[] {
  const attacker = state.cards[attackerId];
  if (!attacker || !attacker.pos) return [];
  const special = ability ?? getDef(attacker.defId).special;
  const asRanged = Boolean(special?.ranged);
  // A Special that charges BEFORE it strikes may aim as far as it can travel.
  // Without this, a Melee charger could only ever pick a target already standing
  // beside it — and chargeToward stops the moment it is adjacent to a living
  // target, so the charge moved exactly zero every time. Stormfang's "Dash into
  // the target's row", Omega's "Move up to 3 spaces", Volcanic Charge and Razor
  // Guard all printed a move that could not happen.
  //
  // Measured in king-steps, the same metric the melee square uses. A ground
  // card walks orthogonally, so a diagonal target at the edge of this range can
  // cost more steps than the charge has and the strike still lands from a step
  // short — generous by at most that step, and far closer to the printed text
  // than refusing the Special outright.
  const chargeReach =
    Number(special?.params?.chargeFirst ?? 0) > 0 ? Number(special?.params?.charge ?? 0) : 0;
  // `reach` is a Special declaring its own melee square, in king-steps. Kraken's
  // Black Wave Crash says "all opponents" and means it — a wave 2 slots deep all
  // round — where a Melee card's default one step let it hit only what was
  // literally touching it. 1 is the ordinary melee square, so reach−1 is the
  // widening. Takes the larger of the two: a Special could both charge and sweep.
  const ownReach = Math.max(0, Number(special?.params?.reach ?? 1) - 1);
  const ignoreHome = Number(special?.params?.ignoreHomeRule ?? 0) > 0;
  const antiAir = Number(special?.params?.antiAir ?? 0) > 0;
  return enemyCards(state, attacker.owner).filter((t) =>
    canTarget(state, attacker, t, asRanged, false, Math.max(chargeReach, ownReach), ignoreHome, antiAir),
  );
}

/**
 * Enemies inside a forward "corridor" projected from `card` toward the enemy
 * home — used by on-summon blasts and other AOE-ahead effects.
 * - Direction: toward the enemy home row.
 * - `spread` = columns to EACH side (0 = a single lane, 1 = the card's column
 *   plus left/right = 3 wide).
 * - Depth by range: a Ranged card reaches all the way to the enemy battlefield;
 *   a Melee card reaches one row ahead.
 * - Still filtered by canTarget, so FLYING / STEALTH / the Home-Slot rule apply
 *   (e.g. from your own home row the enemy home row stays off-limits).
 */
/** The four ways a corridor can point. */
export const CORRIDOR_DIRS = [
  { dr: -1, dc: 0 }, { dr: 1, dc: 0 }, { dr: 0, dc: -1 }, { dr: 0, dc: 1 },
] as const;

/** Which way a corridor has to point to reach `to` from `from`: the dominant
 *  axis, so a target more rows away than columns fires up or down and one more
 *  columns away fires left or right. Ties go to the vertical, which is the
 *  direction every corridor pointed before they could be aimed at all. */
export function corridorDir(from: Pos, to: Pos): { dr: number; dc: number } {
  const dRow = to.row - from.row;
  const dCol = to.col - from.col;
  return Math.abs(dRow) >= Math.abs(dCol)
    ? { dr: Math.sign(dRow) || 1, dc: 0 }
    : { dr: 0, dc: Math.sign(dCol) };
}

/** One of the four ways a Special can be pointed (see CORRIDOR_DIRS). */
export type Dir = { dr: number; dc: number };

/** FORWARD for `owner`: toward the enemy home row on a board you cross. */
export function forwardDir(owner: PlayerId): Dir {
  return { dr: owner === "P1" ? -1 : 1, dc: 0 };
}

/** Which way `card`'s Special points right now: the aim it is being resolved
 *  under (a Domination cast, see `specialAims`), otherwise forward. Every
 *  "ahead" a Special reads — the row, the lane, the far row, the charge —
 *  reads it through here, so off Domination nothing about them changes. */
export function aimOf(state: GameState, card: CardInstance): Dir {
  const a = state.specialAim;
  return a && a.id === card.instanceId ? a.dir : forwardDir(card.owner);
}

/** Steps from `from` to `p` in direction `d` (1 = the rank directly ahead)... */
export function alongOf(from: Pos, p: Pos, d: Dir): number {
  return (p.row - from.row) * d.dr + (p.col - from.col) * d.dc;
}
/** ...and how far off that line it stands (0 = in the caster's own lane). */
export function acrossOf(from: Pos, p: Pos, d: Dir): number {
  return d.dr !== 0 ? p.col - from.col : p.row - from.row;
}
/** Is `p` on the board edge `d` points at? Pointed forward on a board you
 *  cross, that edge IS the enemy home row. */
export function onEdge(boardSize: number, p: Pos, d: Dir): boolean {
  return d.dr !== 0
    ? p.row === (d.dr < 0 ? 0 : boardSize - 1)
    : p.col === (d.dc < 0 ? 0 : boardSize - 1);
}

/** SPECIALS LAID OUT IN ONE DIRECTION FROM THEIR CASTER: a corridor
 *  (`forwardDepth`), the row directly ahead (`rowAhead`, the wave), the lane
 *  (`sameColumn`), the far row (`enemyHomeRow`, the far-row riders) and the
 *  column charge (`battleCharge`).
 *
 *  On a board you cross "ahead" is the only direction that means anything. On
 *  Domination's it is one quarter of the board — the objectives are in four
 *  corners and the enemy comes from all of them — so a Special locked to it can
 *  only ever threaten whoever happens to stand on one side of it (owner's call,
 *  2026-09-29: "severely limited by not being able to angle their special
 *  attack"). There, every one of these is AIMED: the first pick names the
 *  direction, exactly as the corridors already were. */
export function specialAimable(special: CardDef["special"] | undefined): boolean {
  if (!special || special.targetSide === "self" || special.targetSide === "ally") return false;
  const p = special.params ?? {};
  return Number(p.forwardDepth ?? 0) > 0 || Number(p.rowAhead ?? 0) > 0
    || Number(p.sameColumn ?? 0) > 0 || Number(p.enemyHomeRow ?? 0) > 0 || hasFarRow(p)
    || special.handler === "surfsUp" || special.handler === "battleCharge";
}

/** The directions `card`'s Special may point right now: the one it is being
 *  resolved under; all four on Domination's board when it is aimable; else
 *  forward, which is every board you cross. */
export function specialAims(state: GameState, card: CardInstance): Dir[] {
  if (state.specialAim?.id === card.instanceId) return [state.specialAim.dir];
  if (domMap(state) && specialAimable(getDef(card.defId).special))
    return CORRIDOR_DIRS.map((d) => ({ dr: d.dr, dc: d.dc }));
  return [forwardDir(card.owner)];
}

/** What `card`'s Special reaches pointed `dir`. */
export function specialTargetsAimed(state: GameState, casterId: string, dir: Dir): CardInstance[] {
  return specialTargets({ ...state, specialAim: { id: casterId, dir } }, casterId);
}

/** WHICH WAY A PICK POINTS the Special: the pick's dominant axis
 *  (`corridorDir`) when that direction reaches it — and otherwise the first
 *  direction that does. A target one rank ahead but three files over is
 *  mostly SIDEWAYS, and pointing sideways would sweep a line it is not on. */
export function aimFor(state: GameState, card: CardInstance, pick: CardInstance): Dir {
  const main = card.pos && pick.pos ? corridorDir(card.pos, pick.pos) : forwardDir(card.owner);
  for (const d of [main, ...CORRIDOR_DIRS.filter((c) => c.dr !== main.dr || c.dc !== main.dc)])
    if (specialTargetsAimed(state, card.instanceId, d).some((t) => t.instanceId === pick.instanceId))
      return { dr: d.dr, dc: d.dc };
  return main;
}

/** The pick the AI should aim a Domination Special with: the direction that
 *  reaches the most opponents, a tie going to the one holding `preferred`
 *  (the victim its own policy chose). Undefined when there is nothing to aim. */
export function bestAimPick(state: GameState, casterId: string, preferred?: string): string | undefined {
  const card = state.cards[casterId];
  if (!card?.pos || !domMap(state) || !specialAimable(getDef(card.defId).special)) return undefined;
  let best: string | undefined;
  let bestN = -1;
  let bestHasPreferred = false;
  const offered = specialTargets(state, casterId);
  const legalPreferred = !!preferred && offered.some((o) => o.instanceId === preferred);
  for (const t of offered) {
    const hit = specialTargetsAimed(state, casterId, aimFor(state, card, t));
    const hasPreferred = legalPreferred && hit.some((h) => h.instanceId === preferred);
    if (hit.length > bestN || (hit.length === bestN && hasPreferred && !bestHasPreferred)) {
      best = hasPreferred ? preferred : t.instanceId;
      bestN = hit.length;
      bestHasPreferred = hasPreferred;
    }
  }
  return best;
}

export function forwardAreaTargets(
  state: GameState,
  card: CardInstance,
  spread: number,
  depth?: number, // explicit forward reach; projects past melee adjacency
  /** Where the corridor points. Omitted, it points at the enemy Home row, which
   *  is what "forward" means on a board won by crossing it. Domination has no
   *  such direction — its objectives sit in four corners — so there the caster
   *  aims, and this is how. */
  dir?: { dr: number; dc: number },
): CardInstance[] {
  if (!card.pos) return [];
  const def = getDef(card.defId);
  const d = dir ?? { dr: card.owner === "P1" ? -1 : 1, dc: 0 };
  const enemyHome = homeRow(enemyOf(card.owner), state.boardSize);
  const maxDepth =
    depth ?? (def.attackType === "Ranged"
      ? (dir ? state.boardSize : Math.max(1, Math.abs(enemyHome - card.pos.row)))
      : 1);
  const out: CardInstance[] = [];
  for (const enemy of enemyCards(state, card.owner)) {
    // Distance ALONG the corridor, and across it. With the default vertical
    // direction these are exactly the old row/column terms.
    const dRow = (enemy.pos!.row - card.pos.row) * d.dr + (enemy.pos!.col - card.pos.col) * d.dc;
    const dCol = d.dr !== 0
      ? Math.abs(enemy.pos!.col - card.pos.col)
      : Math.abs(enemy.pos!.row - card.pos.row);
    if (dRow < 1 || dRow > maxDepth || dCol > spread) continue;
    const eDef = getDef(enemy.defId);
    if (depth != null) {
      // A deep, committed corridor blast reaches past melee range and the Home
      // Slot rule — only STEALTH keeps a card out of it.
      if (isStealthed(eDef, enemy)) continue;
    } else if (!canTarget(state, card, enemy)) {
      continue;
    }
    out.push(enemy);
  }
  // Nearest first. Timberer ROOTs "the first target the volley lands on", and
  // for a corridor that has to mean the closest one — board order is arbitrary,
  // so without this the tree pinned whichever body the array happened to list.
  const along = (c: CardInstance) =>
    (c.pos!.row - card.pos!.row) * d.dr + (c.pos!.col - card.pos!.col) * d.dc;
  return out.sort((a, b) => along(a) - along(b));
}

/** Where a card's ON-SUMMON effect would land if summoned at `pos` — used by the
 *  UI to preview the damage/effect AREA before the player confirms placement.
 *  Returns board positions (the forward corridor tiles for a spread blast, or the
 *  reachable enemy card slots otherwise). Empty for ally / no-on-summon cards.
 *  Mirrors the on-summon target resolution in phases.ts. */
/** The squares an anchored N x N burst covers — Airburst Shell's shape.
 *
 *  The square is anchored AT the picked victim and grows AWAY from the caster:
 *  the one you point at is the near corner and the shell bursts onward through
 *  the squares behind it. Predictable, and it is the half of the area a shooter
 *  can actually see.
 *
 *  ONE definition, because there are now two readers. The engine filters its
 *  victims through this (`barrage` in combat.ts) and the board draws the same
 *  cells under the player's finger before they commit. A preview computed from
 *  a second copy of the maths is a preview that lies the day either copy moves,
 *  and a lying preview is worse than none — it is the thing they aimed with.
 *
 *  A square that would run off the board SLIDES BACK onto it instead of being
 *  clipped, so the card always covers the full N x N it prints. Clipping made
 *  "4x4" a lie on the standard 4x4 board: fired from the home row, the burst
 *  could grow at most a row or two before the edge ate it, and the player saw
 *  six lit squares under a card promising sixteen. The pick stays inside the
 *  slid square (it only moves as far as the edge forces it), so the one you aim
 *  at is always caught. On a board no bigger than N the square is the whole
 *  board — every opponent — which is the deliberate trade for a 3 SP Special on
 *  a tube that only fires every other round.
 *
 *  Returns the CELLS, not the victims: the footprint is what the player needs to
 *  see, including the empty squares and the ones holding their own cards.
 */
export function blastArea(
  boardSize: number,
  casterPos: Pos | null,
  anchor: Pos,
  size: number,
): Pos[] {
  if (size <= 1) return [{ row: anchor.row, col: anchor.col } as Pos];
  // Sign of the step away from the caster; a caster level with the anchor on an
  // axis (or off the board entirely) grows positively, matching the engine's
  // `|| 1` and keeping the shape defined for every position.
  const rStep = casterPos ? (Math.sign(anchor.row - casterPos.row) || 1) : 1;
  const cStep = casterPos ? (Math.sign(anchor.col - casterPos.col) || 1) : 1;
  // The span's low edge on one axis, grown away from the caster, then slid back
  // so all `size` squares fit. A span wider than the board pins to 0 and the
  // loop's bounds check trims it to the board.
  const span = Math.min(size, boardSize);
  const lowEdge = (a: number, step: number) => {
    const lo = step > 0 ? a : a - size + 1;
    return Math.max(0, Math.min(lo, boardSize - span));
  };
  const r0 = lowEdge(anchor.row, rStep);
  const c0 = lowEdge(anchor.col, cStep);
  const out: Pos[] = [];
  for (let row = r0; row < r0 + size && row < boardSize; row++)
    for (let col = c0; col < c0 + size && col < boardSize; col++)
      out.push({ row, col } as Pos);
  return out;
}

/** Does an anchored burst of `size` reach `p`? The engine's half of
 *  `blastArea`, kept beside it so the two can never disagree. */
export function inBlast(
  boardSize: number,
  casterPos: Pos | null,
  anchor: Pos,
  size: number,
  p: Pos,
): boolean {
  return blastArea(boardSize, casterPos, anchor, size)
    .some((c) => c.row === p.row && c.col === p.col);
}

/** Cryo's Mega Icicle: a 2x2 anchored on the pick, falling AWAY from the
 *  thrower on every board, like Airburst's shell: the target is the near
 *  corner and the ice shatters onward through the squares behind it.
 *
 *  It used to be a fixed down-and-right quadrant off Domination, whoever threw
 *  it — and "down" is away from the top seat but TOWARD the bottom one. The AI
 *  throws from the top, so its icicle reached a row deeper than anything it
 *  could target (aimed at your second row, it spilled onto your home row),
 *  while the player's always fell back toward the player and never reached past
 *  the card they picked (owner report 2026-09-29: "the AI opponent can target
 *  farther than the player can with Cryo's special").
 *
 *  `tieRow` settles the one throw "away" cannot: a target in the thrower's own
 *  row. It is the thrower's forward (`areaBlastTieRow`), so the two seats stay
 *  mirror images there too. A tied column falls right — that only decides
 *  WHICH neighbour is caught, never how far the block reaches. */
export function areaBlastCells(
  boardSize: number,
  casterPos: Pos | null,
  anchor: Pos,
  tieRow = 1,
): Pos[] {
  const rStep = casterPos ? (Math.sign(anchor.row - casterPos.row) || tieRow) : 1;
  const cStep = casterPos ? (Math.sign(anchor.col - casterPos.col) || 1) : 1;
  const raw = [
    [anchor.row, anchor.col], [anchor.row, anchor.col + cStep],
    [anchor.row + rStep, anchor.col], [anchor.row + rStep, anchor.col + cStep],
  ];
  return raw
    .filter(([r, c]) => r >= 0 && r < boardSize && c >= 0 && c < boardSize)
    .map(([row, col]) => ({ row, col } as Pos));
}

/** Which way a same-row icicle falls: toward the enemy home on a board you
 *  cross; down on Domination's, which has no forward (its rule before this). */
export function areaBlastTieRow(state: GameState, caster: CardInstance): number {
  if (state.domination) return 1;
  return caster.owner === "P1" ? -1 : 1;
}

/** A splash: the struck square and its chess-king ring. */
export function splashCells(boardSize: number, anchor: Pos): Pos[] {
  const out: Pos[] = [];
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      const row = anchor.row + dr, col = anchor.col + dc;
      if (row < 0 || row >= boardSize || col < 0 || col >= boardSize) continue;
      out.push({ row, col } as Pos);
    }
  return out;
}

/** Which AREA a Special lands around its pick, if it lands one at all.
 *
 *  Three shapes in the set take ONE pick and hit a footprint around it, and
 *  until now the player saw none of them: Airburst Shell's N x N `blastSize`,
 *  Mega Icicle's 2x2 `areaBlast`, and every `strike` that carries a `splash`
 *  ring — Supernova's Gamma Ray Burst splashes for as much as it hits, so which
 *  cluster you aim into IS the card. Null means an ordinary pick. */
export function specialAreaShape(
  special: CardDef["special"] | undefined,
): "blast" | "areaBlast" | "splash" | null {
  if (!special) return null;
  const p = special.params ?? {};
  if (Number(p.blastSize ?? 0) > 1) return "blast";
  if (special.handler === "areaBlast") return "areaBlast";
  if (special.handler === "strike" && Number(p.splash ?? 0) > 0) return "splash";
  return null;
}

/** A Special that strikes a FIXED ZONE: every target it lists, with nothing to
 *  aim. `smite` takes every opponent carrying the status it names; `surfsUp`
 *  takes every opponent in the row directly ahead. Neither reads a pick, so the
 *  board arms them as a zone and fires the whole lit set on a Confirm — and the
 *  engine takes that whole set rather than counting it against `targets`. One
 *  predicate for both sides, so they cannot come to disagree about which
 *  Specials are zones. */
export function specialIsZone(special: CardDef["special"] | undefined): boolean {
  return special?.handler === "smite" || special?.handler === "surfsUp"
    || Number(special?.params?.zoneAhead ?? 0) > 0
    || Number(special?.params?.columnAhead ?? 0) > 0;
}

/** A FIXED N x N ZONE DIRECTLY IN FRONT OF THE CASTER (Mortar's Airburst Shell,
 *  owner 2026-10-06: "only 4x4 target range", picked as a fixed zone ahead
 *  rather than an aim). The `size` ranks ahead of it — slid back onto the board
 *  when fewer remain, so on a board no bigger than `size` it is the whole board,
 *  as the shell always was there — and `size` files wide around its own lane:
 *  one to its left and the rest to its right, as its OWNER faces, so the two
 *  seats are mirror images. Nothing to aim, so it lights up the moment the
 *  Special is armed. Forward always; it is not a Domination-aimed Special. */
export function zoneAheadCells(boardSize: number, owner: PlayerId, pos: Pos, size: number): Pos[] {
  const span = Math.min(size, boardSize);
  const fit = (lo: number) => Math.max(0, Math.min(lo, boardSize - span));
  const r0 = fit(owner === "P1" ? pos.row - span : pos.row + 1);
  const c0 = fit(owner === "P1" ? pos.col - 1 : pos.col - (span - 2));
  const out: Pos[] = [];
  for (let row = r0; row < r0 + span; row++)
    for (let col = c0; col < c0 + span; col++) out.push({ row, col } as Pos);
  return out;
}

/** THE COLUMN AHEAD (Havoc's ThunderShot, owner 2026-12-16: "hit 3 spaces in
 *  the column ahead through opponents"): the `depth` squares straight ahead of
 *  the card in its own lane, every one of them — a body in the first does not
 *  shield the ones behind it. Unlike `zoneAheadCells` it does NOT slide back
 *  onto the board near the far edge: a shot fired forward cannot land behind
 *  the shooter, so with fewer squares left it simply covers fewer. Read along
 *  the card's AIM, so a Domination cast pointed sideways runs that way. */
export function columnAheadCells(state: GameState, card: CardInstance, depth: number): Pos[] {
  if (!card.pos || depth <= 0) return [];
  const aim = aimOf(state, card);
  const out: Pos[] = [];
  for (let row = 0; row < state.boardSize; row++)
    for (let col = 0; col < state.boardSize; col++) {
      const p = { row, col } as Pos;
      const along = alongOf(card.pos, p, aim);
      if (acrossOf(card.pos, p, aim) === 0 && along >= 1 && along <= depth) out.push(p);
    }
  return out;
}

/** The zone `casterId`'s Special covers, if it is a `zoneAhead` or
 *  `columnAhead` Special. */
export function previewSpecialZoneAhead(state: GameState, casterId: string): Pos[] {
  const caster = state.cards[casterId];
  const p = caster ? getDef(caster.defId).special?.params ?? {} : {};
  if (!caster?.pos) return [];
  const column = Number(p.columnAhead || 0);
  if (column > 0) return columnAheadCells(state, caster, column);
  const size = Number(p.zoneAhead || 0);
  if (size <= 0) return [];
  return zoneAheadCells(state.boardSize, caster.owner, caster.pos, size);
}

/** Specials that choose their OWN victims. The handler is handed a target list
 *  and reads none of it (a charge down the caster's own column, the nearest-N
 *  spray, a board-wide status extension), or rolls among whatever it is handed
 *  (FireFly's RANDOM shots). A pick means nothing to these. */
const SELF_AIMED_HANDLERS = new Set([
  "battleCharge", "bloodyWaters", "extendStatusAll", "grandFinally",
  "lacingKnots", "sprayWeapon", "sweep", "flameStrike", "igniter",
]);

/** From this many shots up, `targets` means "everyone it reaches" rather than a
 *  count to place: Vernal's Root Spring is written as 8 and roots the board. */
const EVERYONE_SHOTS = 8;

/** DOES THE PLAYER CHOOSE WHERE THIS SPECIAL'S SHOTS GO? (owner's call)
 *
 *  Yes for every Special that aims at cards and fires a counted number of
 *  shots, and it stays yes when there are no more targets in reach than shots.
 *  That case used to be treated as an area, each target hit once on a Confirm,
 *  which took the choice away where it matters most: every shot on the one card
 *  that has to die.
 *
 *  No for a Special with nothing to place: a self-buff, a zone, an anchored
 *  area (aimed by its own one-pick flow), one that hits everyone it reaches,
 *  and one whose handler picks its own victims. Those keep the one-tap Confirm. */
export function specialIsPicked(special: CardDef["special"] | undefined): boolean {
  if (!special || special.targetSide === "self") return false;
  if (specialIsZone(special) || specialAreaShape(special) !== null) return false;
  if (TARGETLESS_HANDLERS.has(special.handler) || SELF_AIMED_HANDLERS.has(special.handler)) return false;
  return Number(special.params?.targets ?? 1) < EVERYONE_SHOTS;
}

/** Can more than one of its shots land on the SAME card? Yes for every picked
 *  Special but a status nova, which puts its status on each card once: a second
 *  pick on the same card would be a shot thrown away. */
export function specialShotsStack(special: CardDef["special"] | undefined): boolean {
  return specialIsPicked(special) && special!.handler !== "statusNova";
}

/** The squares `casterId`'s Special would cover if anchored on `anchor` — drawn
 *  under the player's finger BEFORE they commit, which is the whole point.
 *
 *  Exact for the FOOTPRINT, and the footprint is what is promised: these are
 *  the cells, including empty ones and ones holding the player's own cards,
 *  because "the shell lands here" is the thing they are aiming with. Who inside
 *  them actually takes damage is the engine's business (each shape hits enemies
 *  only) and is not restated here. Null for a Special with no area. */
export function previewSpecialArea(
  state: GameState,
  casterId: string,
  anchor: Pos,
): Pos[] | null {
  const caster = state.cards[casterId];
  if (!caster) return null;
  const def = getDef(caster.defId);
  const shape = specialAreaShape(def.special);
  if (!shape) return null;
  const casterPos = caster.pos ?? null;
  switch (shape) {
    case "blast":
      return blastArea(state.boardSize, casterPos, anchor, Number(def.special!.params!.blastSize));
    case "areaBlast":
      return areaBlastCells(state.boardSize, casterPos, anchor, areaBlastTieRow(state, caster));
    case "splash":
      return splashCells(state.boardSize, anchor);
  }
}

/** Is `target` what this card is built to hunt? (Drakonbane's Dragon's Bane.)
 *  Shared by the basic-attack bonus, the Special's damage split, and the
 *  on-summon ambush, so the three can never disagree about what counts.
 *
 *  Lives HERE rather than in combat.ts because the placement preview needs it
 *  too, and rules.ts is the half of that pair combat is allowed to import. */
export function matchesVsTarget(def: CardDef, target: CardInstance): boolean {
  const vt = def.vsTarget;
  if (!vt) return false;
  const tDef = getDef(target.defId);
  if (vt.tribe != null) {
    const tribe = tDef.tribe;
    const has = Array.isArray(tribe) ? tribe.includes(vt.tribe) : tribe === vt.tribe;
    if (has) return true;
  }
  if (vt.maxHpFrom != null && target.maxHp >= vt.maxHpFrom) return true;
  return false;
}

/** The barrage handler's OWN target filters, applied to a candidate list.
 *
 *  `barrage` narrows what it was handed before it fires — a row-ahead sweep only
 *  hits the row ahead, however many enemies were passed in. Anything drawing a
 *  preview has to narrow the same way or it over-reports, so this is the one
 *  copy of that rule, read by the Special preview (`specialTargets`) and the
 *  placement preview (`previewOnSummonArea`) alike. */
export function volleyFilters(
  state: GameState,
  card: CardInstance,
  p: Record<string, number | string>,
  list: CardInstance[],
  /** Which ways the Special may point (`specialAims`): a target is kept when
   *  ONE direction satisfies every directional rule at once. Forward alone —
   *  the default, and every board you cross — is the old single test. */
  aims: Dir[] = [forwardDir(card.owner)],
): CardInstance[] {
  let out = list;
  const edge = Number(p.enemyHomeRow ?? 0) > 0;
  const lane = Number(p.sameColumn ?? 0) > 0 && !!card.pos;
  const ahead = Number(p.rowAhead ?? 0) > 0 && !!card.pos;
  if (edge || lane || ahead)
    out = out.filter((t) => !!t.pos && aims.some((d) =>
      (!edge || onEdge(state.boardSize, t.pos!, d))
      && (!lane || acrossOf(card.pos!, t.pos!, d) === 0)
      && (!ahead || alongOf(card.pos!, t.pos!, d) === 1)));
  if (typeof p.requireStatus === "string" && p.requireStatus)
    out = out.filter((t) => hasStatus(t, p.requireStatus as StatusKind));
  const belowHp = Number(p.requireBelowHp ?? 0);
  if (belowHp > 0) out = out.filter((t) => t.curHp < belowHp);
  if (Number(p.closest ?? 0) > 0 && card.pos) {
    out = [...out].sort((a, b) => manhattan(card.pos!, a.pos!) - manhattan(card.pos!, b.pos!))
      .slice(0, Number(p.targets ?? 1));
  }
  return out;
}

/** WHO A CARD'S ON-SUMMON EFFECT REACHES, sourced exactly as the engine sources
 *  it when the card actually lands.
 *
 *  One function, two readers: `phases.ts` builds the real arrival target list
 *  from it, and `previewOnSummonArea` draws the red placement preview from it.
 *  They were two separate cascades and they disagreed in BOTH directions — the
 *  preview understood only `spread`, so Saltjacks' single COLUMN lit up the
 *  whole board, while a `reachNearest` pounce lit only the melee neighbours it
 *  was never limited to.
 *
 *  Takes a CardInstance rather than an id because the preview's caller has no
 *  card on the board yet: it asks with a ghost standing on the square being
 *  considered, which is the whole question. */
export function onSummonTargets(
  state: GameState,
  card: CardInstance,
  def: CardDef,
): CardInstance[] {
  const os = def.onSummon;
  if (!os) return [];
  const params = os.params ?? {};
  const alive = () => enemyCards(state, card.owner).filter((e) => e.curHp > 0 && e.pos != null);

  // Dragon's Bane (Drakonbane): a hunter pounces its prey wherever it stands —
  // the whole board, nearest first, and only when there IS something worth it.
  if (Number(params.onlyVsTarget ?? 0) > 0) {
    return alive()
      .filter((t) => matchesVsTarget(def, t))
      .sort((a, b) => manhattan(card.pos!, a.pos!) - manhattan(card.pos!, b.pos!));
  }
  // reachNearest (Sticks' Boon Striker): pounce the NEAREST enemy anywhere.
  if (Number(params.reachNearest ?? 0) > 0) {
    const near = alive().sort((a, b) => manhattan(card.pos!, a.pos!) - manhattan(card.pos!, b.pos!));
    // `skipStatus` (Krakler): the nearest opponent NOT already carrying that
    // status — re-freezing a frozen card wastes the pounce. Only when every
    // opponent has it does the nearest one take it again.
    const skip = typeof params.skipStatus === "string" ? (params.skipStatus as StatusKind) : null;
    if (skip) {
      const fresh = near.filter((t) => !hasStatus(t, skip));
      if (fresh.length) return fresh;
    }
    return near;
  }

  // Wildfire (Scorch): a ZONE, not an attack — sourced from the board because
  // the Home Slot rule blocks a card in its own home row from targeting the
  // enemy's at all, so the normal list comes back empty and it never fired.
  if (Number(params.enemyHomeRow ?? 0) > 0)
    return alive().filter((e) => e.pos!.row === homeRow(enemyOf(card.owner), state.boardSize));
  // NEARBY (PolarBear's Polar Storm): every opponent touching the square it
  // landed on — the 8 around it. Its `nearbyBurst` also shields the allies
  // there, and fires with nobody to hit (it is targetless), so this list is
  // only who takes the damage, and what the placement preview paints.
  if (Number(params.nearby ?? 0) > 0) {
    if (!card.pos) return [];
    return alive().filter((e) => chebyshev(e.pos!, card.pos!) === 1);
  }
  // Back-ups (Saltjacks): a LINE down its own column, same argument.
  if (Number(params.sameColumn ?? 0) > 0 && card.pos)
    return alive().filter((e) => e.pos!.col === card.pos!.col);
  if (Number(params.spread ?? -1) >= 0)
    return forwardAreaTargets(state, card, Number(params.spread),
      params.forwardDepth != null ? Number(params.forwardDepth) : undefined);
  // No spread → normal targeting reach. `false` = not a basic, so a Ranged card
  // keeps its full-board reach; a charging on-summon aims as far as it can
  // travel, measured from the home row it just landed in.
  return enemyCards(state, card.owner).filter((t) => canTarget(
    state, card, t, false, false,
    Number(params.chargeFirst ?? 0) > 0 ? Number(params.charge ?? 0) : 0,
  ));
}

/** Where a card's ON-SUMMON effect would land if summoned at `pos`.
 *
 *  Sources through `onSummonTargets` — the same function the engine uses when
 *  the card really lands — and then narrows by `volleyFilters`, because the
 *  handler narrows again before it fires. Sourcing alone was not enough:
 *  `rowAhead` is not a sourcing rule at all, so Aftermath and Infernus Rex
 *  reached the handler holding every enemy on the board, and the preview
 *  faithfully drew all of them. */
/** Does this params blob carry a FAR-ROW rider?
 *
 *  Three of them exist, and they are the reason this function does: `barrage`
 *  can reach past the row it sweeps and hit the one BEYOND it — `farRowDmg`
 *  (Aftermath's Explosion, 3 to the back line), `farRowStatus`, and
 *  `farRowRootNext` (Evera's Spiraling Root Coil, a ROOT that lands there next
 *  round). Mirrors the gates in the handler exactly, `statusKind` included: a
 *  farRowStatus with no kind to apply reaches nobody. */
export function hasFarRow(params: Record<string, unknown> | undefined): boolean {
  const p = params ?? {};
  return (
    Number(p.farRowDmg ?? 0) > 0 ||
    (Number(p.farRowStatus ?? 0) > 0 && typeof p.statusKind === "string" && !!p.statusKind) ||
    Number(p.farRowRootNext ?? 0) > 0
  );
}

/** The cells a far-row rider covers: the whole row TWO ahead of `pos`.
 *
 *  Empty for params with no such rider, and empty when that row is off the
 *  board — a caster already up against the enemy home has nothing behind it to
 *  reach. CELLS, like every other footprint here: who is standing in them when
 *  it lands is the engine's business.
 *
 *  ONE definition, read by the on-summon preview, the armed-Special footprint
 *  and the boss telegraph — the three places that each, separately, did not
 *  know this row existed. */
export function farRowCells(
  boardSize: number,
  owner: PlayerId,
  pos: Pos,
  params: Record<string, unknown> | undefined,
  /** Which way it lies: forward unless a Domination cast aimed it. */
  dir: Dir = forwardDir(owner),
): Pos[] {
  if (!hasFarRow(params)) return [];
  return rankCells(boardSize, pos, dir, 2);
}

/** Every square `steps` ranks ahead of `pos` pointed `dir`, the whole width of
 *  the board — the row two ahead, turned whichever way the Special points.
 *  Empty when that rank is off the board. */
export function rankCells(boardSize: number, pos: Pos, dir: Dir, steps: number): Pos[] {
  const out: Pos[] = [];
  if (dir.dr !== 0) {
    const row = pos.row + dir.dr * steps;
    if (row < 0 || row >= boardSize) return [];
    for (let col = 0; col < boardSize; col++) out.push({ row, col } as Pos);
  } else {
    const col = pos.col + dir.dc * steps;
    if (col < 0 || col >= boardSize) return [];
    for (let row = 0; row < boardSize; row++) out.push({ row, col } as Pos);
  }
  return out;
}

/** The far row `casterId`'s Special reaches, if its Special reaches one.
 *
 *  NOT anchored on a pick, which is why it is separate from
 *  `previewSpecialArea`: the row is fixed by where the CASTER stands, so it is
 *  known the moment the Special is armed and lights up then — before the player
 *  has chosen anything. Evera's roots snake into it whichever four targets are
 *  picked in front of it. */
export function previewSpecialFarRow(state: GameState, casterId: string): Pos[] {
  const caster = state.cards[casterId];
  if (!caster?.pos) return [];
  const sp = getDef(caster.defId).special;
  if (!sp) return [];
  // Aimed on Domination's board: which row is "far" is not known until the
  // pick names a direction — `previewSpecialAim` draws it then.
  if (specialAims(state, caster).length > 1) return [];
  return farRowCells(state.boardSize, caster.owner, caster.pos, sp.params, aimOf(state, caster));
}

/** The row a WAVE breaks on — the whole footprint of `surfsUp`: every cell of
 *  the row directly ahead of the caster, empty ones included, because "the wave
 *  goes through here" is what the player is deciding on. Fixed by where the
 *  caster stands, so like the far row it lights up the moment the Special is
 *  armed. Empty when there is no row ahead: a caster on the enemy's back line. */
export function previewSpecialWaveRow(state: GameState, casterId: string): Pos[] {
  const caster = state.cards[casterId];
  if (!caster?.pos || getDef(caster.defId).special?.handler !== "surfsUp") return [];
  if (specialAims(state, caster).length > 1) return []; // aimed: drawn once pointed
  return rankCells(state.boardSize, caster.pos, aimOf(state, caster), 1);
}

/** THE FOOTPRINT OF AN AIMED SPECIAL, pointed at `pick` — drawn under the
 *  player's finger on Domination's board before they commit, the way an
 *  anchored area already is. Every square the aimed shape covers: the rank
 *  ahead (a sweep, the wave), the rank beyond (a far-row rider), the lane (a
 *  column line, the charge), the board edge (a far-row strike), or the
 *  corridor. Null when this is not an aimed Special on this board. */
export function previewSpecialAim(state: GameState, casterId: string, pick: CardInstance): Pos[] | null {
  const caster = state.cards[casterId];
  if (!caster?.pos || !domMap(state)) return null;
  const sp = getDef(caster.defId).special;
  if (!sp || !specialAimable(sp)) return null;
  const d = aimFor(state, caster, pick);
  const p = sp.params ?? {};
  const n = state.boardSize;
  const at = caster.pos;
  // A MELEE caster's row, lane or edge is only what it can REACH of it — the
  // same king-step square `validSpecialTargets` allows (widened by `reach`),
  // so a lit square is one a body standing there is actually hit on. The
  // corridor, the charge and the far-row burst read the board, not the reach.
  const melee = getDef(caster.defId).attackType === "Melee" && !sp.ranged;
  const reach = melee ? Math.max(1, Number(p.reach ?? 1)) : n;
  const cells: Pos[] = [];
  for (let row = 0; row < n; row++)
    for (let col = 0; col < n; col++) {
      const c = { row, col } as Pos;
      const along = alongOf(at, c, d), across = acrossOf(at, c, d);
      let lit: boolean;
      if (Number(p.forwardDepth ?? 0) > 0)
        lit = along >= 1 && along <= Number(p.forwardDepth) && Math.abs(across) <= Number(p.spread ?? 0);
      else if (sp.handler === "battleCharge") lit = across === 0 && along > 0;
      else {
        const inReach = Math.max(Math.abs(row - at.row), Math.abs(col - at.col)) <= reach;
        if (Number(p.enemyHomeRow ?? 0) > 0) lit = inReach && onEdge(n, c, d);
        else if (Number(p.sameColumn ?? 0) > 0) lit = inReach && across === 0 && along !== 0;
        else lit = inReach && (Number(p.rowAhead ?? 0) > 0 || sp.handler === "surfsUp") && along === 1;
      }
      if (lit) cells.push(c);
    }
  return [...cells, ...farRowCells(n, caster.owner, at, p, d)];
}

export function previewOnSummonArea(
  state: GameState,
  def: CardDef,
  owner: PlayerId,
  pos: Pos,
): Pos[] {
  const os = def.onSummon;
  // A HANDLER THAT AIMS AT NOBODY paints no area. Without this every Seek card
  // lit a red on-summon strike square over an enemy that takes no damage — and
  // a non-empty preview area is also what re-imposes the extra confirm tap, so
  // the false threat cost a press as well as being a lie.
  if (!os || os.targetSide === "ally") return [];
  if (os.handler && TARGETLESS_HANDLERS.has(os.handler)) return [];
  const p = os.params ?? {};
  // THE FAR ROW, which nothing here knew about. Aftermath's Explosion is
  // printed as "5 DMG to the adjacent row and 3 to the row beyond", and the
  // preview drew only the adjacent one — the back line took damage out of a
  // square that had never lit up. `volleyFilters` cannot help: it NARROWS the
  // near sweep to `rowAhead`, and the far burst is a separate pass in the
  // handler that reads the board itself, with no reach filter of any kind — so
  // EVERY enemy on that row is in it.
  //
  // Drawn as VICTIMS rather than as ground, unlike the gold aim footprint,
  // because this preview's red already means "this card gets hit" and it
  // cannot mean anything else: a MELEE rowAhead sweep is the row INTERSECTED
  // with king reach (Infernus Rex), so the near half can never be drawn as a
  // whole row. One colour, one meaning, in one picture.
  const farRow = farRowCells(state.boardSize, owner, pos, p);
  const far = farRow.length
    ? enemyCards(state, owner)
        .filter((e) => e.curHp > 0 && e.pos
          && farRow.some((c) => c.row === e.pos!.row && c.col === e.pos!.col))
        .map((e) => ({ ...e.pos! }))
    : [];

  // A CORRIDOR IS A SHAPE, and shapes are drawn as ground rather than as the
  // bodies standing on it — every square the blast covers, empty ones included,
  // exactly like the aimed-Special footprint. That is the honest picture for a
  // placement decision: the player is choosing WHERE to stand, and an enemy
  // that walks into the corridor later is still going to be in it.
  const spread = Number(p.spread ?? -1);
  if (spread >= 0) {
    const dir = owner === "P1" ? -1 : 1;
    const enemyHome = homeRow(enemyOf(owner), state.boardSize);
    const maxDepth =
      p.forwardDepth != null
        ? Number(p.forwardDepth)
        : def.attackType === "Ranged"
          ? Math.max(1, Math.abs(enemyHome - pos.row))
          : 1;
    const out: Pos[] = [];
    for (let d = 1; d <= maxDepth; d++) {
      const r = pos.row + dir * d;
      if (r < 0 || r >= state.boardSize) continue;
      for (let dc = -spread; dc <= spread; dc++) {
        const c = pos.col + dc;
        if (c < 0 || c >= state.boardSize) continue;
        out.push({ row: r as Pos["row"], col: c as Pos["col"] });
      }
    }
    return [...out, ...far];
  }

  // Everything else names VICTIMS rather than ground, so the preview marks the
  // cards that will actually be struck. A ghost standing on the square being
  // considered — not on the board and not in `state.cards`, which is why the
  // cascade takes an instance rather than an id.
  const ghost = {
    defId: def.id, owner, pos, attackedThisRound: false,
    curHp: 1, maxHp: 1, statuses: [], instanceId: "__preview__",
  } as unknown as CardInstance;
  const list = volleyFilters(state, ghost, p, onSummonTargets(state, ghost, def));
  // ...and no more of them than the volley actually fires at. `barrage` ends on
  // `ordered.slice(0, targets)`, so a nearest-first list (Boon Striker, Dragon's
  // Bane) hits ONE and the preview must not paint the whole board red behind it.
  // Absent `targets` means one, which is what a `strike` does.
  const cap = Math.max(1, Number(p.targets ?? 1));
  return [...list.slice(0, cap).filter((t) => t.pos).map((t) => ({ ...t.pos! })), ...far];
}

/** A summon's ARRIVAL STRIKE, drawn for the placement it is about to make
 *  (owner, 2026-10-02: "do a better job of telling the player the range of the
 *  attack when summoned").
 *
 *  `previewOnSummonArea` names only the VICTIMS: with nobody in reach it drew
 *  nothing at all, so the player learned the range only by watching a strike
 *  land, or not. `reach` is the GROUND — every square, empty ones included, an
 *  enemy standing on would be struck from `pos` — tested with `canTarget` on a
 *  ghost enemy, the same check `onSummonTargets` runs, so it cannot disagree
 *  with the engine. Squares holding the summoner's own cards are left out.
 *
 *  Also covers DAWN's Awakening, which strikes the nearest enemy wherever it
 *  stands and had no preview of any kind. `says` is the sentence for the hint.
 *  Null when the card has no hostile arrival strike. */
export interface ArrivalStrike { reach: Pos[]; victims: Pos[]; says: string }

export function arrivalStrike(state: GameState, def: CardDef, owner: PlayerId, pos: Pos): ArrivalStrike | null {
  const n = state.boardSize;
  const reach: Pos[] = [];
  const victims: Pos[] = [];
  const says: string[] = [];
  const mine = (r: number, c: number) => cardAt(state, r, c)?.owner === owner;
  const add = (list: Pos[], p: Pos) => {
    if (!list.some((q) => q.row === p.row && q.col === p.col)) list.push({ ...p });
  };
  const everywhere = () => {
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
      if (!mine(r, c) && !(r === pos.row && c === pos.col)) add(reach, { row: r, col: c } as Pos);
  };
  const foes = enemyCards(state, owner).filter((e) => e.curHp > 0 && e.pos);

  const os = def.onSummon;
  if (os && os.targetSide !== "ally" && !(os.handler && TARGETLESS_HANDLERS.has(os.handler))) {
    const p = os.params ?? {};
    for (const v of previewOnSummonArea(state, def, owner, pos)) add(victims, v);
    const name = def.passiveNames?.onSummon ?? "Its arrival strike";
    if (Number(p.onlyVsTarget ?? 0) > 0 || Number(p.reachNearest ?? 0) > 0) {
      everywhere();
      says.push(`${name} hits the nearest enemy anywhere on the board`);
    } else if (Number(p.spread ?? -1) >= 0) {
      // The corridor IS its ground already (previewOnSummonArea draws it so).
      for (const v of previewOnSummonArea(state, def, owner, pos)) add(reach, v);
      says.push(`${name} hits the squares ahead of it`);
    } else {
      const ghost = {
        defId: def.id, owner, pos, attackedThisRound: false, curHp: 1, maxHp: 1,
        statuses: [], instanceId: "__arrival__",
      } as unknown as CardInstance;
      const charge = Number(p.chargeFirst ?? 0) > 0 ? Number(p.charge ?? 0) : 0;
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        if (mine(r, c) || (r === pos.row && c === pos.col)) continue;
        const sq = { row: r, col: c } as Pos;
        const enemyHere = cardAt(state, r, c);
        if (Number(p.enemyHomeRow ?? 0) > 0) {
          if (r === homeRow(enemyOf(owner), n)) add(reach, sq);
          continue;
        }
        if (Number(p.sameColumn ?? 0) > 0) {
          if (c === pos.col) add(reach, sq);
          continue;
        }
        // A plain ghost enemy on the square; a real one is tested as itself,
        // so a flier out of a melee card's reach is shown as out of it.
        const target = enemyHere ?? ({
          defId: "bore_crock", owner: enemyOf(owner), pos: sq, curHp: 1, maxHp: 1, statuses: [],
          instanceId: "__ghost__",
        } as unknown as CardInstance);
        if (canTarget(state, ghost, target, false, false, charge)) add(reach, sq);
      }
      says.push(Number(p.enemyHomeRow ?? 0) > 0 ? `${name} hits the enemy's Home row`
        : Number(p.sameColumn ?? 0) > 0 ? `${name} hits down its whole column`
        : `${name} reaches the shaded squares`);
    }
  }

  // DAWN — Awakening: the nearest enemy, wherever it stands (phases.ts).
  const dawn = def.element === "DAWN" || (def.elementAuras ?? []).includes("DAWN");
  if (dawn && Math.floor((def.dmg * DAWN_STRIKE_PCT) / 100) > 0) {
    everywhere();
    const near = foes.reduce<CardInstance | null>(
      (best, c) => (!best || manhattan(pos, c.pos!) < manhattan(pos, best.pos!) ? c : best), null);
    if (near) add(victims, near.pos!);
    says.push("Awakening strikes the nearest enemy, anywhere on the board");
  }

  if (!says.length) return null;
  return { reach, victims, says: says.join("; ") };
}

/** Unique by instanceId, keeping first-seen order. */
function dedupeCards(list: CardInstance[]): CardInstance[] {
  const seen = new Set<string>();
  return list.filter((c) => (seen.has(c.instanceId) ? false : (seen.add(c.instanceId), true)));
}

/** Tribe membership, accepting the multi-tribe form. A local copy: `tribeOf` in
 *  combat.ts is module-private and combat.ts imports FROM here, so reaching for
 *  it would close a cycle.
 *
 *  It has to agree with the handler exactly. `tribeSwarm` moved to a version of
 *  this and left the CASTABILITY gate below on `def.tribe === tribe`, so a
 *  multi-tribe ally swung in the swarm but did not count toward whether the
 *  Special could be cast at all: Sarachnid with only Webster (ARC/Spider) in
 *  reach had Silk Chase refused and her turn skipped. Latent until a Spider
 *  carried two tribes; Webster is the first. */
function inTribe(card: CardInstance, tribe: string): boolean {
  const t = getDef(card.defId).tribe;
  return Array.isArray(t) ? t.includes(tribe) : t === tribe;
}

/** The enemy/ally set a card's Special reaches — ally-targeted, a forward
 *  corridor (forwardDepth), or the normal special reach. */
export function specialTargets(state: GameState, instanceId: string): CardInstance[] {
  const card = state.cards[instanceId];
  const special = card && getDef(card.defId).special;
  if (!card || !special) return [];
  // Self-targeting: the caster is the whole target list, so the UI has exactly
  // one "choice" and fires straight through instead of prompting.
  if (special.targetSide === "self") return [card];
  if (special.targetSide === "ally") return validAllyTargets(state, instanceId);
  const p = special.params ?? {};
  // SMITE IGNORES EVERYTHING, and says so in its own docstring while this
  // function quietly disagreed. `smite` (combat.ts) takes the living enemies,
  // filters them by `requireStatus`, and hits them — no reach, no STEALTH
  // screen, no Home-slot rule. Falling through to `validSpecialTargets` made
  // the glowing set a strict SUBSET of what the sky actually lands on, which
  // is the one direction a preview must never be wrong in: a lit square that
  // turns out to be safe costs a cautious turn, an unlit one that turns out to
  // be hit costs the card. The boss side already carved this out
  // (telegraph.ts `case "smite"`) for exactly this reason; this is the
  // player-facing half of the same carve-out.
  //
  // Widening the list cannot widen the Special: the handler takes `_targets`
  // and never reads it. What it does change is `canFireSpecial` — Storm may now
  // fire Thunder Strike at an ELECTRIFIED foe standing out of reach, which is
  // what the card has always said it does.
  if (special.handler === "smite") {
    const need = typeof p.requireStatus === "string" ? p.requireStatus : "";
    return enemyCards(state, card.owner).filter(
      (e) => e.curHp > 0 && (!need || hasStatus(e, need as StatusKind)),
    );
  }
  // THE WAVE IS A ZONE TOO, and its zone is the row directly ahead. `surfsUp`
  // reads no pick and has no reach: it hits every opponent standing in that row
  // and nobody else. This list used to be the caster's ordinary reach, so the
  // Special went out whenever ANY enemy was in range — into an empty row, or
  // from the enemy's back line where there is no row ahead at all — and spent
  // its magic and its recharge on a heal. What lights up is what gets hit, so an
  // empty row is no target at all.
  // A ZONE AHEAD (Mortar) is the same kind of thing: the lit block is what
  // gets hit, every opponent in it, wherever the caster's reach would stop.
  if (Number(p.zoneAhead ?? 0) > 0) {
    if (!card.pos) return [];
    const zone = zoneAheadCells(state.boardSize, card.owner, card.pos, Number(p.zoneAhead));
    return enemyCards(state, card.owner).filter((e) => e.curHp > 0 && !!e.pos
      && zone.some((z) => z.row === e.pos!.row && z.col === e.pos!.col));
  }
  // THE COLUMN AHEAD (Havoc): the same kind of zone, one lane wide.
  if (Number(p.columnAhead ?? 0) > 0) {
    const zone = columnAheadCells(state, card, Number(p.columnAhead));
    return enemyCards(state, card.owner).filter((e) => e.curHp > 0 && !!e.pos
      && zone.some((z) => z.row === e.pos!.row && z.col === e.pos!.col));
  }
  if (special.handler === "surfsUp") {
    if (!card.pos) return [];
    const aims = specialAims(state, card);
    return enemyCards(state, card.owner).filter((e) => e.curHp > 0 && !!e.pos
      && aims.some((d) => alongOf(card.pos!, e.pos!, d) === 1));
  }
  // THE COLUMN CHARGE, aimed (Domination only): whoever stands in a lane
  // ahead of it, any of the four ways — the first of them is what it hits.
  // Nobody lined up means no aim to take, and it falls through to the reach it
  // has always had (it charges forward, into whatever that finds).
  if (special.handler === "battleCharge" && domMap(state) && card.pos) {
    const aims = specialAims(state, card);
    const lanes = enemyCards(state, card.owner).filter((e) => e.curHp > 0 && !!e.pos
      && aims.some((d) => acrossOf(card.pos!, e.pos!, d) === 0 && alongOf(card.pos!, e.pos!, d) > 0));
    if (lanes.length > 0) return lanes;
  }
  /** A Special whose work is done by OTHER cards is not bound by the caster's
   *  reach — the SWARM does the reaching.
   *
   *  Silk Chase says "every allied Spider attacks", and was gated on what
   *  SARACHNID could touch: stand her one square too far back with her spiders
   *  already on top of somebody and the ability was refused, her turn skipped,
   *  and the board full of allies who could all have swung. The rule now asks
   *  the actual actors. Caster included — she attacks in her own swarm.
   *
   *  Keyed on the `tribe` param, which is exactly the set the handler iterates,
   *  so this cannot widen a Special the swarm does not carry out. */
  if (typeof p.tribe === "string" && p.tribe) {
    const tribe = p.tribe;
    const swarm = boardCards(state, card.owner).filter(
      (a) => a.curHp > 0 && a.pos
        && (a.instanceId === card.instanceId || inTribe(a, tribe)),
    );
    const seen = new Set<string>();
    const out: CardInstance[] = [];
    for (const a of swarm)
      for (const t of enemyCards(state, card.owner))
        if (t.curHp > 0 && !seen.has(t.instanceId)
            && canTarget(state, a, t, getDef(a.defId).attackType === "Ranged", true)) {
          seen.add(t.instanceId);
          out.push(t);
        }
    return out;
  }
  const fd = Number(p.forwardDepth ?? 0);
  let list =
    fd > 0
      ? (domMap(state)
        // AIMABLE. On this map "ahead" is not a direction that means anything —
        // the objectives are in four corners and enemies come from all of them,
        // so a corridor locked toward one edge is a card that can only ever
        // threaten a quarter of the board. Every legal victim in any of the four
        // corridors is offered, and the one the caster PICKS decides which way
        // the blast actually goes (see performBattleAction).
        ? dedupeCards(specialAims(state, card).flatMap(
          (d) => forwardAreaTargets(state, card, Number(p.spread ?? 0), fd, d)))
        : forwardAreaTargets(state, card, Number(p.spread ?? 0), fd))
      : validSpecialTargets(state, instanceId);
  // Mirror the barrage handler's own target filters, so the preview shows EXACTLY
  // what the volley will hit — not everything the card can see. Without these the
  // damage-area highlight over-reports (a row-ahead sweep lit up the whole board).
  // The rule itself lives in `volleyFilters`, because the on-summon preview needs
  // the identical narrowing and two copies is how the two drift apart.
  return volleyFilters(state, card, p, list, specialAims(state, card));
}

/** Would this card's basic attack accomplish literally nothing? True only for a
 *  0-DMG card that also carries no on-hit effect of any kind. Such a card is
 *  skipped rather than prompted, so a pure turret (UFO) does not stop the game
 *  each round to ask where to aim an attack that cannot do anything.
 *
 *  Deliberately conservative — anything that makes contact matter keeps the
 *  attack. PYRO always burns on hit (Scorch), which is why Smog still attacks;
 *  BOLT's Electrify turns 0 DMG into 1 against a statused target. The one thing
 *  knowingly given up is stripping a shield with a 0-damage hit, which is a side
 *  effect of the damage gate rather than a designed ability. */
export function basicIsInert(state: GameState, card: CardInstance): boolean {
  const def = getDef(card.defId);
  if (effectiveDmg(state, card) > 0) return false;
  // The on-hit element auras, INCLUDING a borrowed one — a SirCrest debuffed to
  // 0 DMG still sets what it touches alight, so its basic is not inert.
  if (hasElementAura(def, "PYRO") || hasElementAura(def, "BOLT")) return false;
  if (def.onHitStatus || def.vsStatus || def.onHitZap || def.onHitSelfBuff) return false;
  // NB: Hillside (onAllyHitShield) is deliberately NOT listed — it reacts to
  // allies being hit, so it gives a 0-DMG basic no reason to swing.
  if (def.healPerHit || def.healPerCrit || def.critStatus) return false;
  if (def.basicHealsAllies || def.onKill || def.basicBonus || def.firstStrikeBonus) return false;
  if (def.keywords.LIFESTEAL || def.keywords.DRAIN || def.keywords.CRIT) return false;
  return true;
}

/** Legal targets for a TALENT that hits something. Talents carry no targetSide
 *  or range of their own, so this is plain enemy targeting at the card's normal
 *  reach, honouring forwardDepth/spread if the talent asks for a corridor.
 *  (specialTargets can't serve here — it returns [] for a card with no Special,
 *  which is exactly the shape of a talent-only card like GoldenEagle.) */
export function talentTargets(state: GameState, instanceId: string): CardInstance[] {
  const card = state.cards[instanceId];
  const talent = card && getDef(card.defId).talent;
  if (!card || !talent) return [];
  // WHO THE TALENT IS AIMED AT, asked before anything else. This returned the
  // ENEMY list unconditionally, so a Talent whose handler wants an ALLY was
  // handed a list it could find nothing in and returned silently — Stone's
  // Search and Rescue ("trade board positions with an ally") did nothing at all,
  // spent its once-per-game charge, and logged nothing to say why. Specials have
  // always declared `targetSide`; Talents simply never got to.
  if (talent.targetSide === "self") return [card];
  if (talent.targetSide === "ally") return validAllyTargets(state, instanceId);
  const fd = Number(talent.params?.forwardDepth ?? 0);
  if (fd <= 0) return validSpecialTargets(state, instanceId, talent);
  // A CORRIDOR Talent (Chopper's Full Throttle) points the way a corridor
  // Special does: forward on a board you cross; on Domination's, any of the
  // four ways — the one being resolved under once it is aimed.
  const spread = Number(talent.params?.spread ?? 0);
  if (state.specialAim?.id === card.instanceId)
    return forwardAreaTargets(state, card, spread, fd, state.specialAim.dir);
  if (!domMap(state)) return forwardAreaTargets(state, card, spread, fd);
  const seen = new Set<string>();
  return CORRIDOR_DIRS.flatMap((d) => forwardAreaTargets(state, card, spread, fd, d))
    .filter((t) => !seen.has(t.instanceId) && !!seen.add(t.instanceId));
}

// ── aiming a Talent (owner's call, 2026-10-02: "Talents should be aimable") ──
//
// A Talent is a Special you get once, so it is placed the way a Special is:
// the player picks where each shot goes. These read the Talent through the
// Special rules (`specialIsPicked`, `specialShotsStack`) rather than restating
// them, so the two can never disagree about what is a pick and what is a zone.

/** Talent handlers that act on the caster alone, whatever side they name. */
const SELF_TALENT_HANDLERS = new Set([
  "empower", "electroSurge", "reposition", "shellTuck", "grantShield", "loadHits",
]);
type TalentDef = NonNullable<CardDef["talent"]>;
const talentAsSpecial = (t: TalentDef): NonNullable<CardDef["special"]> =>
  ({ ...t, cost: 0, targetSide: t.targetSide ?? "enemy" });

/** A Talent laid out in one direction from its caster (a corridor). */
export function talentAimable(t: TalentDef | undefined): boolean {
  return !!t && (t.targetSide ?? "enemy") === "enemy" && Number(t.params?.forwardDepth ?? 0) > 0;
}

/** Does the player choose where this Talent's shots go? Yes for every Talent
 *  that hits a counted number of opponents; no for self-buffs and for the ones
 *  that hit everyone in reach. A corridor is picked only on Domination's board,
 *  where the pick names its direction. */
export function talentIsPicked(state: GameState, t: TalentDef | undefined): boolean {
  if (!t || (t.targetSide ?? "enemy") !== "enemy" || SELF_TALENT_HANDLERS.has(t.handler)) return false;
  if (talentAimable(t)) return !!domMap(state);
  return specialIsPicked(talentAsSpecial(t));
}

/** Can two of its shots land on the same card? */
export function talentShotsStack(t: TalentDef | undefined): boolean {
  return !!t && !talentAimable(t) && specialShotsStack(talentAsSpecial(t));
}

/** How many picks it takes: one for a corridor (the pick is a direction), else
 *  its shot count. */
export function talentPickCap(t: TalentDef | undefined): number {
  if (!t) return 1;
  return talentAimable(t) ? 1 : Math.max(1, Number(t.params?.targets ?? 1));
}

/** Which way a pick points a corridor Talent: the pick's dominant axis when
 *  that reaches it, else the first direction that does (as `aimFor`). */
export function talentAimFor(state: GameState, card: CardInstance, pick: CardInstance): Dir {
  const t = getDef(card.defId).talent;
  const main = card.pos && pick.pos ? corridorDir(card.pos, pick.pos) : forwardDir(card.owner);
  if (!t) return main;
  const fd = Number(t.params?.forwardDepth ?? 0);
  const spread = Number(t.params?.spread ?? 0);
  for (const d of [main, ...CORRIDOR_DIRS.filter((c) => c.dr !== main.dr || c.dc !== main.dc)])
    if (forwardAreaTargets(state, card, spread, fd, d).some((x) => x.instanceId === pick.instanceId))
      return { dr: d.dr, dc: d.dc };
  return main;
}

// ── battle actions ──────────────────────────────────────────────────────────

/**
 * Statuses that block the card from acting this turn:
 * STUN = guaranteed full skip. SLEEP = full skip until a hit wakes it.
 * (FREEZE only halves DMG + pins SP; FRIGHTEN is a positioning effect;
 * PARALYZE is a per-turn coin resolved at act time.)
 */
export function isActionBlocked(card: CardInstance): boolean {
  return hasStatus(card, "STUN") || hasStatus(card, "SLEEP");
}

/** Is this card held where it stands, so nothing that walks ITSELF may move it: a
 *  gait at Cleanup, or a roll on its own attack? The list the Prep move refuses
 *  (`canMove`), plus PARALYZE, which slows a hand-moved card but stops a
 *  self-walking one outright. */
export function isPinned(card: CardInstance): boolean {
  return (["ROOT", "FREEZE", "STUN", "PARALYZE", "SLEEP", "FRIGHTEN"] as const).some((k) => hasStatus(card, k));
}

/** Has this card's PARALYZE coin already cost it the basic attack on the turn it
 *  is taking right now? See `BattleState.paraRoll`. */
export function paralyzedThisTurn(state: GameState, instanceId: string): boolean {
  const r = state.battle?.paraRoll;
  return !!r && r.fizzle && r.id === instanceId && r.at === state.battle!.index;
}

/** WHY a card that is being skipped has nothing to do, in the player's words.
 *
 *  The log used to say only "has no valid action", which a new player reads as
 *  a bug: a tester in Melee training saw it after their first move and only
 *  worked out the cause (nothing adjacent) when stepping closer fixed it. The
 *  reason names the rule that bit, so the log teaches it (player feedback,
 *  2026-10-03). Only the BASIC is explained: a Special on cooldown or unpaid is
 *  shown on the card already, and the basic is what a new player expects. */
export function noActionReason(state: GameState, instanceId: string): string {
  const card = state.cards[instanceId];
  if (!card?.pos) return "no valid action";
  const def = getDef(card.defId);
  if (paralyzedThisTurn(state, instanceId)) return "paralyzed — no attack this turn";
  if (basicIsInert(state, card)) return "its attack would do nothing here";
  if (def.attackEveryOtherRound && card.lastBasicRound === state.round - 1) return "reloading — it fires every other round";
  const foes = enemyCards(state, card.owner).filter((e) => e.curHp > 0 && e.pos);
  if (foes.length === 0) return "no enemy on the board";
  // Blocked ONLY by the Home rule: something would be in reach without it.
  const homeRuleOnly = foes.some((e) => canTarget(state, card, e, false, true, 0, true))
    && !foes.some((e) => canTarget(state, card, e, false, true));
  if (homeRuleOnly) return "the Home rule — it can't hit their Home row from its own; step off it first";
  return def.attackType === "Melee"
    ? "no enemy in melee range — it has to stand next to one"
    : "no enemy in range or in clear sight";
}

export function canBasicAttack(state: GameState, instanceId: string): boolean {
  const card = state.cards[instanceId];
  if (!card) return false;
  if (isActionBlocked(card)) return false;
  return validTargets(state, instanceId).length > 0;
}

/** PLUMMET's legal victims: enemies inside the dive's reach that the card can
 *  actually finish — CURRENT HP strictly under its effective basic DMG.
 *
 *  Routed through `canTarget` with `forBasic=false` so the dive obeys the same
 *  screens everything else does (STEALTH, the home-slot rule, sight) without
 *  being measured as a basic — it is a drop, not a swing, and gating it on the
 *  basic path would let a melee reach rule decide how far a bird can fall. */
export function plummetTargets(state: GameState, instanceId: string): CardInstance[] {
  const card = state.cards[instanceId];
  const def = card && getDef(card.defId).plummet;
  if (!card || !card.pos || !def) return [];
  const reach = def.reach ?? 1;
  const dmg = effectiveDmg(state, card);
  return enemyCards(state, card.owner).filter((e) => {
    if (e.curHp <= 0 || !e.pos) return false;
    const step = Math.max(Math.abs(e.pos.row - card.pos!.row), Math.abs(e.pos.col - card.pos!.col));
    if (step > reach) return false;
    // Strictly under: a body on exactly the dive's damage survives it, which is
    // what keeps this a FINISHER rather than a same-cost trade.
    if (e.curHp >= dmg) return false;
    // The square has to be somewhere it can actually land.
    if (groundClosed(state, e.pos.row, e.pos.col)) return false;
    return canTarget(state, card, e, false, false);
  });
}

/** Can this card dive right now? */
export function canPlummet(
  state: GameState,
  instanceId: string,
): { ok: boolean; reason?: string } {
  const card = state.cards[instanceId];
  if (!card) return { ok: false, reason: "No such card" };
  const def = getDef(card.defId).plummet;
  if (!def) return { ok: false, reason: "Cannot plummet" };
  if (isActionBlocked(card)) return { ok: false, reason: "Status prevents acting" };
  // It must SURVIVE the landing. A dive that kills the diver is a trade the card
  // was never sold as, and `curHp` is checked before the victim so the refusal
  // reads the same whether or not there is prey.
  if (card.curHp <= def.selfDmg) return { ok: false, reason: "Too hurt to dive" };
  if (!plummetTargets(state, instanceId).length) return { ok: false, reason: "Nothing in reach it can finish" };
  return { ok: true };
}

/** A Talent is free and once-per-game; it fires in the Battle Phase instead of
 *  a basic attack. */
/** Talent handlers that read only the CASTER and never the target list.
 *
 *  Not a judgement call — it is readable off the handlers themselves, which
 *  name the parameter `_targets` when they ignore it (`empower`, `shellTuck`,
 *  `electroSurge`, `reposition`), plus `loadHits`, which the talent dispatcher
 *  handles inline and never passes a list to at all. A test derives that same
 *  set from the source and fails if this list drifts from it, so a new
 *  self-affecting handler cannot quietly end up gated on enemies it does not
 *  want. */
export const TALENT_NEEDS_NO_TARGET: ReadonlySet<string> = new Set([
  "loadHits", "empower", "shellTuck", "electroSurge", "reposition", "unmask", "detonate",
]);

/** Does this Talent need something to aim at before it is worth firing?
 *
 *  Two params override the handler, because both build their own victim list
 *  and neither is a mistake:
 *
 *    `rollThrough` — Peel Out (Chopper). `barrage` and `strike` both use their
 *    targets, but both have an explicit path for an empty list: the roll is the
 *    half of the ability that needs nobody, and gating it would delete it.
 *    (Tumbleweed used to be the example here. Its Roll Through charges AT a
 *    target now, so it needs one and is gated like everything else.)
 *
 *    `nearby` / `inRange` — Patch Job. `grantShield` recomputes its crew from
 *    the caster's OWN side and never reads the list it was handed, so an empty
 *    enemy list says nothing about whether there are allies to plate. */
export function talentNeedsTarget(def: CardDef): boolean {
  const t = def.talent;
  if (!t) return false;
  if (TALENT_NEEDS_NO_TARGET.has(t.handler)) return false;
  if (Number(t.params?.rollThrough ?? 0) > 0) return false;
  if (Number(t.params?.nearby ?? 0) > 0 || Number(t.params?.inRange ?? 0) > 0) return false;
  return true;
}

/** Talent handlers that cannot act on the CASTER, so the caster does not count
 *  as something to aim at.
 *
 *  `validAllyTargets` returns the whole side INCLUDING the caster, which is
 *  right for a self-heal and wrong for a swap. `swapAlly` filters the caster
 *  out itself — so Stone standing alone was handed a list containing only
 *  Stone, passed the gate on it, fired, found no ally and spent the charge.
 *  The same bug as the missing gate, one level in.
 *
 *  Derived rather than decided: it is the only talent handler that compares
 *  `instanceId !== attacker.instanceId`, and a test reads that back. */
export const TALENT_EXCLUDES_SELF: ReadonlySet<string> = new Set(["swapAlly"]);

/** THE ALLIES A TALENT AIMED AT A CHOSEN ALLY MAY PICK. That is Stone's Search
 *  and Rescue, the one Talent with `targetSide: "ally"`, and never Stone itself.
 *
 *  The engine has always honoured a picked target (`picks[0]` in the Talent
 *  branch of `performBattleAction`), but the board never sent one: CONFIRM fired
 *  with no pick, and the swap went to whichever ally `boardCards` happened to
 *  list first. The player could not choose who to trade places with. The board
 *  lights these, a tap picks one, and CONFIRM sends it. Empty for every other
 *  Talent, which keeps its old untargeted flow. */
export function talentAllyChoices(state: GameState, instanceId: string): CardInstance[] {
  const card = state.cards[instanceId];
  const talent = card && getDef(card.defId).talent;
  if (!talent || talent.targetSide !== "ally") return [];
  const selfIsNoUse = TALENT_EXCLUDES_SELF.has(talent.handler);
  return talentTargets(state, instanceId)
    .filter((t) => t.curHp > 0 && (!selfIsNoUse || t.instanceId !== instanceId));
}

export function canFireTalent(
  state: GameState,
  instanceId: string,
): { ok: boolean; reason?: string } {
  const card = state.cards[instanceId];
  if (!card) return { ok: false, reason: "No such card" };
  const def = getDef(card.defId);
  if (!def.talent) return { ok: false, reason: "No Talent" };
  if (card.talentUsed) return { ok: false, reason: "Talent already used this game" };
  // Unmask drops a disguise; a Butler that is only a Butler has none to drop.
  if (def.talent.handler === "unmask" && !card.transformedFrom)
    return { ok: false, reason: "Nothing to unmask" };
  if (isActionBlocked(card)) return { ok: false, reason: "Status prevents acting" };
  // NOTHING TO AIM AT IS NOT A TURN. The Special has refused this since it was
  // written (`canFireSpecial`, "No valid target"); the Talent never got the
  // same line, so a Talent with an empty board in front of it was still
  // offered — and firing it spent the once-per-game charge, did nothing, and
  // logged nothing to say why. That is the exact failure `talentTargets` was
  // written to fix for Stone's Search and Rescue; the targeting was corrected
  // and the GATE was not.
  if (talentNeedsTarget(def)) {
    const selfIsNoUse = TALENT_EXCLUDES_SELF.has(def.talent.handler);
    const aim = talentTargets(state, instanceId)
      .filter((t) => !selfIsNoUse || t.instanceId !== instanceId);
    if (aim.length === 0) return { ok: false, reason: "No valid target" };
  }
  return { ok: true };
}

/** A card's Special magic cost after reductions. King Me (per-card) floors at 0;
 *  the BOLT ultimate's permanent per-player discount applies to BOLT cards and
 *  floors at 1. */
export function effectiveSpecialCost(state: GameState, card: CardInstance, cost: number): number {
  const base = Math.max(0, cost - (card.specialCostReduction ?? 0)); // King Me (per-card)
  // BOLT discounts: Total Network Control (permanent, per-player) + Power Grid
  // (temporary, per-field). fieldBonus only matches a BOLT card to a BOLT field,
  // so a non-BOLT card never picks up a specialDiscount.
  const permBolt = getDef(card.defId).element === "BOLT" ? (state.players[card.owner].boltDiscount ?? 0) : 0;
  // System Override: this round only, and NOT element-gated — it discounts
  // every Special the caster fires, which is the whole point of the spell.
  const roundWide = state.players[card.owner].specialDiscountRound ?? 0;
  const total = permBolt + roundWide + fieldBonus(state, card, "specialDiscount");
  return total > 0 ? Math.max(1, base - total) : base;
}

export function canFireSpecial(
  state: GameState,
  instanceId: string,
): { ok: boolean; reason?: string } {
  const card = state.cards[instanceId];
  if (!card) return { ok: false, reason: "No such card" };
  const def = getDef(card.defId);
  if (!def.special) return { ok: false, reason: "No Special" };
  if (card.transformed) return { ok: false, reason: "Dismounted — Special lost" };
  // Diagnosis / Red Shift: this card's Specials are locked out.
  if ((card.specialLockedRounds ?? 0) > 0) return { ok: false, reason: "Specials locked (quarantined)" };
  // Summon-turn lockout: a card just summoned may basic-attack but not fire its
  // Special. Elemental Fury (Prism) is the one exception — it "arrives with its
  // Special already charged", so the FREE first cast is usable the moment it
  // lands. Only that charge bypasses; once spent (freeSpecial cleared) Prism is
  // locked out like anything else. Volcanon's on-kill freeSpecial does NOT open
  // this door — the gate is startsWithFreeSpecial, not freeSpecial alone.
  if (card.summonedThisRound && !(def.startsWithFreeSpecial && card.freeSpecial))
    return { ok: false, reason: "Summon-turn lockout (basic attack only)" };
  // Talent Special: free + once per game (shares the talentUsed flag).
  if (def.special.talent && card.talentUsed)
    return { ok: false, reason: "Talent already used this game" };
  // A free Special (Volcanon's On-Kill recast) ignores cooldown + magic cost.
  //
  // ARCANE FOCUS DOES TOO, and it has to. Measured across 160 matches: magic
  // blocked 0% of the Mage's Specials — not rarely, never, because its own
  // `magicShift: +5` had already removed magic as a constraint (average pool
  // 10-13 by round 10). A power that refunds a cost nobody was paying is worth
  // nothing, and it showed: the Mage cast 2.9 Specials a match against the
  // Sentinel's 3.0, last in the suit table, while its identity line promised
  // "Specials early and often". Cooldown blocked it 24% of the time. This is
  // the constraint that actually binds, so this is where the charges act.
  //
  // BOUNDED, not a rate change — four casts, once a game, which is the same
  // safety argument the curves are built on. A hero that halved cooldowns
  // outright would compound for the whole match.
  if (!card.freeSpecial && !def.special.talent && card.specialCooldown > 0)
    return { ok: false, reason: `Special is recharging (${card.specialCooldown} more round${card.specialCooldown === 1 ? "" : "s"})` };
  // THE BOSS CLOCK owns this Special outright. Without this the AI would also
  // cast it whenever it could afford the magic, and a threat that lands on a
  // countable beat AND at unpredictable extra moments is not a countable beat —
  // every Void Tower puzzle is built on the player being able to plan around it.
  if (getDef(card.defId).roundTick?.fireSpecialEveryN)
    return { ok: false, reason: "Fires on its own clock" };
  if (hasStatus(card, "MUTED")) return { ok: false, reason: "MUTED" };
  if (isActionBlocked(card)) return { ok: false, reason: "Status prevents acting" };
  if (!card.freeSpecial && !def.special.talent && state.players[card.owner].magicPool < effectiveSpecialCost(state, card, def.special.cost))
    return { ok: false, reason: "Not enough magic" };
  // A Special charged in HP is refused when the cost would be lethal — UNLESS it
  // opts into `selfHpLethal`. RIP's Horde does: going out to leave two more
  // bodies standing is a real closing play for a 0-DMG card whose entire
  // contribution IS bodies. The Deepest's does not — a 10-cost mythic deleting
  // itself is a misclick, not a play. (The auto-fire never routes through here.)
  // A permanent, stacking buff can opt into a lifetime cast limit. Without it
  // Oakgre parked out of reach grows +2 DMG / +3 SP every round for the rest of
  // the game, which is not a boss so much as a runaway.
  const maxStacks = Number(def.special.params?.maxStacks ?? 0);
  if (maxStacks > 0 && card.specialCasts >= maxStacks)
    return { ok: false, reason: `${def.special.name} is fully grown` };
  // A SPAWN AT ITS CEILING RAISES NOTHING — and would still take the magic and
  // the HP. RIP's Horde would tear off 6 HP for "its brood is already at full
  // strength". Refused up front instead, so the button greys out and nobody
  // pays for nothing. Not when the cast does something else at the cap:
  // Kloud's storm re-forms and heals (`recastHeal`).
  const sp = def.special.params ?? {};
  if (def.special.handler === "spawn" && sp.maxAlive != null && !Number(sp.recastHeal ?? 0)) {
    const standing = boardCards(state, card.owner)
      .filter((c) => c.curHp > 0 && c.defId === String(sp.token ?? "")).length;
    if (standing >= Number(sp.maxAlive))
      return { ok: false, reason: `${def.special.name} is at full strength` };
  }
  const hpCost = Number(def.special.params?.selfHpCost ?? 0);
  const mayDie = Number(def.special.params?.selfHpLethal ?? 0) > 0;
  if (hpCost > 0 && !mayDie && card.curHp <= hpCost)
    return { ok: false, reason: `Not enough HP (costs ${hpCost})` };
  if (specialTargets(state, instanceId).length === 0) {
    // CAST FOR THE STEP ALONE (owner's call). A Special that moves its caster
    // forward before it strikes (`chargeFirst`) and opts in with
    // `moveIfNoTarget` may fire with nobody in range, for the move: Dandelion is
    // SP 0, and Razor Guard's step is the only way it ever advances.
    if (Number(def.special.params?.moveIfNoTarget ?? 0) > 0 && forwardStepOpen(state, card))
      return { ok: true };
    // THE ROW BEHIND COUNTS (Killer Whale's Tidal Crush, owner 2026-10-03): a
    // Special with a far-row rider is worth casting when only that row holds
    // anyone — the wave rolls on past an empty front rank.
    const fp = def.special.params ?? {};
    if (Number(fp.farRowDmg ?? 0) > 0 && card.pos) {
      const far = farRowCells(state.boardSize, card.owner, card.pos, fp);
      if (enemyCards(state, card.owner).some((e) => e.curHp > 0 && e.pos
          && far.some((c) => c.row === e.pos!.row && c.col === e.pos!.col)))
        return { ok: true };
    }
    // Said plainly for the wave: "no valid target" beside a board full of enemies
    // reads as a bug, when the rule is simply that nobody is standing in the one
    // row it breaks on.
    return { ok: false, reason: def.special.handler === "surfsUp" ? "No opponent in the row ahead" : "No valid target" };
  }
  return { ok: true };
}

/** Can `card` take one step straight toward the enemy home? The same square
 *  `chargeForward` would move it onto: on the board, not captured, and empty.
 *  (A TRAMPLE card could shove its way in; nothing that opts into a
 *  target-free step carries TRAMPLE, so this does not model the shove.) */
export function forwardStepOpen(state: GameState, card: CardInstance): boolean {
  if (!card.pos) return false;
  const row = card.pos.row + (card.owner === "P1" ? -1 : 1);
  if (row < 0 || row >= state.boardSize) return false;
  if (groundClosed(state, row, card.pos.col)) return false;
  return !cardAt(state, row, card.pos.col);
}

export type PlannedAction = "AUTO" | "YOU" | "SKIP";

/**
 * What the queue UI shows next to a card before it acts:
 * AUTO = will act automatically, YOU = will prompt the owner, SKIP = nothing to do.
 */
export function plannedAction(state: GameState, instanceId: string): PlannedAction {
  const card = state.cards[instanceId];
  if (!card) return "SKIP";
  const hasAny =
    canBasicAttack(state, instanceId) || canFireSpecial(state, instanceId).ok;
  if (!hasAny) return "SKIP";
  // The AI drives its own cards. Asked of the human seats, not of P2 by name: a
  // second player, at this screen or online, sits P2 and is prompted.
  if (!state.humans.includes(card.owner)) return "AUTO";
  if (card.autoMode === "manual") return "YOU";
  return "AUTO";
}

// ── spells ────────────────────────────────────────────────────────────────────

/** The Home Slot rule for Spells: a caster reaches their own Home + every row
 *  between the homes freely, but to touch the ENEMY Home row they must already
 *  hold a card somewhere past their own home row. */
/** Can `player` hit this enemy card with a damage Spell right now? */
/** A row a spell may be aimed at: anything except the opponent's Home row.
 *
 *  UNCONDITIONAL NOW, and that is a reversal worth recording. The gate used to
 *  open as soon as the caster had any card off its OWN home row — "did you
 *  commit anything forward?" — which on the 4x4 is true from about round two and
 *  in practice meant the back line was open all game. What it produced was an
 *  opponent dropping row sweeps onto the summon row at will, which is the
 *  complaint that got this changed.
 *
 *  It now says what `canPlaceWallRow` two functions down has always said about
 *  the same row: "never on the opponent's summon row — a wall there would
 *  root/freeze every one of their summons for 3 rounds, which is too
 *  oppressive." A row AoE on the square cards arrive on is the same oppression
 *  bought for less, and the two rules disagreeing was the actual defect: one
 *  spell kind treated the back line as sacred and the other did not.
 *
 *  IT IS NOT A BLANKET IMMUNITY. `area: "board"` sweeps still reach every
 *  opponent wherever they stand — they aim at nobody, so there is no aiming to
 *  forbid — and that is deliberately left as the answer to a seat that never
 *  leaves home. Cards, meanwhile, keep the older and stricter Home Slot
 *  Targeting Rule: a body may still hit the home row, but it has to march into
 *  a Mid row to do it. The back line is answerable; it just cannot be answered
 *  from your own chair. */
export function canAoeRow(state: GameState, player: PlayerId, row: number): boolean {
  if (row < 0 || row >= state.boardSize) return false;
  if (row === homeRow(enemyOf(player), state.boardSize)) return false;
  return true;
}

/** EVERY row an area Spell actually lands on, given the row that was picked.
 *  A "tworows" sweep also hits the row behind the pick, and that spill is a row
 *  the spell HITS — the resolver reads the same shape. One answer to "where
 *  does it land", shared by the rule, the highlight and the damage. */
export function aoeRowsHit(spell: SpellDef, row: number): number[] {
  return spell.area === "tworows" ? [row, row + 1] : [row];
}

/** Can `player` aim this area Spell at `row`? The Home-slot gate is applied to
 *  every row in the blast, not just the picked one.
 *
 *  Checking only the pick left a hole, and an ASYMMETRIC one, which is what
 *  made it worth naming: `homeRow` puts P2's Home at row 0 and P1's at the far
 *  edge, while the spill always runs toward +1. So P1's second row falls back
 *  toward P1's own side and reaches nobody it was not already allowed to reach,
 *  and P2's runs straight INTO the enemy Home row. On a 4x4 a P2 with nothing
 *  past its own Home was correctly refused row 3, then took row 2 and hit row 3
 *  anyway — one seat could buy its way past a rule the other could not. */
export function canAoeSpellRow(
  state: GameState,
  player: PlayerId,
  spell: SpellDef,
  row: number,
): boolean {
  // TWO-ROW SWEEPS MAY REACH THE ENEMY HOME ROW (owner, 2026-10-14) — picked or
  // spilled into, from either seat, so the old P1/P2 asymmetry cannot come
  // back. A single-row sweep keeps the gate: it is the cheap way onto the
  // summon row, and the two-row spells are the expensive ones.
  if (spell.area === "tworows")
    return aoeRowsHit(spell, row).every((r) => r >= 0 && r < state.boardSize);
  return aoeRowsHit(spell, row).every((r) => canAoeRow(state, player, r));
}
export function canSpellHitEnemy(
  state: GameState,
  player: PlayerId,
  target: CardInstance,
): boolean {
  if (!target.pos || target.owner === player) return false;
  const tDef = getDef(target.defId);
  if (isStealthed(tDef, target)) return false;
  // THE SUMMON ROW IS OUT OF REACH OF SPELLS, full stop — see `canAoeRow`.
  if (target.pos.row === homeRow(enemyOf(player), state.boardSize)) return false;
  return true;
}

/** Enemy cards a given damage Spell may target this Prep. */
export function spellEnemyTargets(state: GameState, player: PlayerId): CardInstance[] {
  return enemyCards(state, player).filter((t) => canSpellHitEnemy(state, player, t));
}

/** Can a wall Spell be laid on `row`? Own Home + both Mid rows only. The enemy
 *  Home (summon) row is OFF-LIMITS — a wall there would root/freeze every one of
 *  their summons for 3 rounds, which is too oppressive. ownHomeOnly walls (Stone
 *  Wall) restrict to the caster's Home. No two walls from the same owner on one row. */
export function canPlaceWallRow(
  state: GameState,
  player: PlayerId,
  spell: SpellDef,
  row: number,
): boolean {
  if (!spell.wall) return false;
  if (row < 0 || row >= state.boardSize) return false;
  if (state.walls.some((w) => w.owner === player && w.row === row)) return false;
  const ownHome = homeRow(player, state.boardSize);
  const enemyHome = homeRow(enemyOf(player), state.boardSize);
  if (spell.wall.ownHomeOnly) return row === ownHome;
  if (row === enemyHome) return false; // never on the opponent's summon row
  return true; // own Home or a Mid row
}

/** Rows a wall Spell may be placed on this Prep. */
export function legalWallRows(state: GameState, player: PlayerId, spell: SpellDef): number[] {
  const out: number[] = [];
  for (let r = 0; r < state.boardSize; r++)
    if (canPlaceWallRow(state, player, spell, r)) out.push(r);
  return out;
}

/** Master legality check for a CAST_SPELL intent (UI pre-checks, reducer enforces). */
/** The living cards a caster may aim an "ally"-pick spell at: their own side,
 *  of the spell's element. The element lock is part of what the spell costs —
 *  a LEAF ward mends LEAF — so widening it here would be a balance change
 *  rather than a UI one.
 *
 *  Single source of truth for which cards glow, which clicks are accepted, and
 *  which the AI chooses between. */
export function spellAllyTargets(
  state: GameState,
  player: PlayerId,
  spell: SpellDef,
): CardInstance[] {
  return boardCards(state, player).filter(
    (c) => c.curHp > 0 && getDef(c.defId).element === spell.element,
  );
}

/** The living cards a BATTLE COMMAND may be given to: the caster's own side,
 *  element-gated when the order is (all three DAWN commands are).
 *
 *  Same reason spellAllyTargets exists — which cards glow, which clicks are
 *  accepted, which the AI picks between and which the resolver actually orders
 *  are four answers that have to be one answer. The resolver used to build this
 *  list itself, so anything that widened it in the UI would have silently
 *  disagreed with what the reducer did. */
export function spellCommandTargets(
  state: GameState,
  player: PlayerId,
  spell: SpellDef,
): CardInstance[] {
  const c = spell.command;
  if (!c) return [];
  const army = boardCards(state, player).filter((a) => a.curHp > 0 && a.pos);
  return c.sameElement
    ? army.filter((a) => getDef(a.defId).element === spell.element)
    : army;
}

/** Who receives a command when nobody named them: nearest the enemy first,
 *  capped. The AI's pick and the reducer's fallback are the same order, so an
 *  unpicked cast resolves exactly as it always did. */
export function defaultCommandPicks(
  state: GameState,
  player: PlayerId,
  spell: SpellDef,
): CardInstance[] {
  const home = homeRow(player, state.boardSize);
  const army = [...spellCommandTargets(state, player, spell)].sort(
    (a, b) => Math.abs(b.pos!.row - home) - Math.abs(a.pos!.row - home),
  );
  const max = spell.command?.max;
  return max != null ? army.slice(0, max) : army;
}

export function canCastSpell(
  state: GameState,
  player: PlayerId,
  spellId: string,
  opts: {
    targetId?: string;
    row?: number;
    col?: number;
    mode?: "attack" | "shield";
    targetIds?: string[];
    slots?: Pos[];
  } = {},
): { ok: boolean; reason?: string } {
  if (state.phase !== "prep") return { ok: false, reason: "Not the Prep Phase" };
  if (state.prep?.priority !== player) return { ok: false, reason: "You don't have priority" };
  const p = state.players[player];
  // A book may hold MORE THAN ONE copy of a cheap spell, so the question is not
  // "is that spell spent" but "is there a copy of it left". Finding the first
  // slot by id and reading its `used` retired the second copy the moment the
  // first was cast — the copies were in the book and could never be reached.
  const copies = p.spellbook.filter((s) => s.defId === spellId);
  if (copies.length === 0) return { ok: false, reason: "Not in your spellbook" };
  if (copies.every((s) => s.used)) return { ok: false, reason: "Already cast this game" };
  let spell: SpellDef;
  try {
    spell = getSpell(spellId);
  } catch {
    return { ok: false, reason: "Unknown spell" };
  }
  if (p.magicPool < spell.cost) return { ok: false, reason: "Not enough magic" };

  if (spell.kind === "wall") {
    if (opts.row == null) return { ok: false, reason: "Pick a row" };
    if (!canPlaceWallRow(state, player, spell, opts.row))
      return { ok: false, reason: "Can't place a wall there" };
    return { ok: true };
  }
  if (spell.kind === "aoe") {
    if (spell.area === "board") return { ok: true }; // hits every opponent, no pick
    if (opts.row == null) return { ok: false, reason: "Pick a row" };
    if (spell.area === "tworows" && opts.row + 1 >= state.boardSize)
      return { ok: false, reason: "No row behind that one" };
    // EVERY row the sweep lands on, not just the one that was picked: the
    // resolver hits the spill row too, so the spill row faces the same gate.
    if (!canAoeSpellRow(state, player, spell, opts.row))
      return { ok: false, reason: "Can't reach that row" };
    return { ok: true };
  }
  if (spell.swapAllies) {
    // Exactly two of the caster's OWN cards, both on the board. Nothing else to
    // check: the two are trading squares, so neither destination can be blocked.
    const ids = opts.targetIds ?? [];
    if (ids.length !== 2) return { ok: false, reason: "Pick two of your cards" };
    if (ids[0] === ids[1]) return { ok: false, reason: "Pick two DIFFERENT cards" };
    for (const id of ids) {
      const c = state.cards[id];
      if (!c || !c.pos) return { ok: false, reason: "No such card" };
      if (c.owner !== player) return { ok: false, reason: "Not your card" };
    }
    if (boardCards(state, player).length < 2) return { ok: false, reason: "Not enough cards on the board" };
    return { ok: true };
  }
  if (spell.rerouteCount) {
    // Up to N of the caster's cards, each with a destination. Destinations must
    // be open and uncaptured, and distinct from each other — this bypasses the
    // SP movement tier, not the rules about where a card may stand.
    const ids = opts.targetIds ?? [];
    const slots = opts.slots ?? [];
    if (ids.length === 0) return { ok: false, reason: "Pick a card to move" };
    if (ids.length > spell.rerouteCount) return { ok: false, reason: `At most ${spell.rerouteCount} cards` };
    if (slots.length !== ids.length) return { ok: false, reason: "Every card needs a destination" };
    for (let i = 0; i < ids.length; i++) {
      const c = state.cards[ids[i]];
      if (!c || !c.pos || c.owner !== player) return { ok: false, reason: "Not your card" };
      const to = slots[i];
      if (to.row < 0 || to.row >= state.boardSize || to.col < 0 || to.col >= state.boardSize)
        return { ok: false, reason: "Off the board" };
      if (isCaptured(state, to.row, to.col)) return { ok: false, reason: "That slot is captured" };
      // The slot must be empty, OR held by one of the cards being moved out of
      // it in this same cast — a formation can rotate through its own squares.
      const occ = cardAt(state, to.row, to.col);
      if (occ && !ids.includes(occ.instanceId)) return { ok: false, reason: "That slot is occupied" };
      if (slots.some((o, j) => j !== i && o.row === to.row && o.col === to.col))
        return { ok: false, reason: "Two cards can't share a slot" };
    }
    return { ok: true };
  }
  if (spell.kind === "trap") {
    // One EMPTY, uncaptured square, and never one that already holds a trap.
    // Anywhere on the board is fair: the point of a mine is that the opponent
    // chooses to walk onto it, so range is not the constraint — their movement is.
    if (opts.row == null || opts.col == null) return { ok: false, reason: "Pick a slot" };
    if (opts.row < 0 || opts.row >= state.boardSize || opts.col < 0 || opts.col >= state.boardSize)
      return { ok: false, reason: "Off the board" };
    if (cardAt(state, opts.row, opts.col)) return { ok: false, reason: "That slot is occupied" };
    if (isCaptured(state, opts.row, opts.col)) return { ok: false, reason: "That slot is captured" };
    if (state.traps.some((t) => t.pos.row === opts.row && t.pos.col === opts.col))
      return { ok: false, reason: "Already trapped" };
    return { ok: true };
  }
  if (spell.kind === "field") {
    // Board-wide, no target. One CAST Field per owner at a time — standing
    // terrain does not count, or seeding it would have silently made every
    // Field spell in the game uncastable for the whole of Story Mode.
    if (state.fields.some((f) => f.owner === player && !f.permanent))
      return { ok: false, reason: "You already have a Field active" };
    if (state.fields.some((f) => f.permanent && f.spellId === spell.id))
      return { ok: false, reason: "That Field is already the terrain here" };
    return { ok: true };
  }
  // BATTLE COMMANDS: an order to your OWN line, so there is nothing to aim at.
  // Placed ahead of the kind checks because a command borrows a kind for its
  // tray colour ("damage" for Charge) and would otherwise be refused for want of
  // a target it never uses.
  if (spell.command) {
    const army = spellCommandTargets(state, player, spell);
    if (army.length === 0) return { ok: false, reason: `No ${spell.element} card to command` };
    const max = spell.command.max;
    // Uncapped: a general order, every kin obeys, nothing to name.
    if (max == null) return { ok: true };
    // Capped: the caster names who carries it out. REQUIRED, not optional —
    // "this spell needs a pick" and "this spell is refused without one" have to
    // be the same statement or the tray fires it into whatever the engine felt
    // like choosing, which is the auto-pick this replaces.
    const ids = opts.targetIds;
    if (!ids || ids.length === 0) return { ok: false, reason: "Pick who carries out the order" };
    if (ids.length > max) return { ok: false, reason: `Only ${max} can be ordered` };
    if (new Set(ids).size !== ids.length) return { ok: false, reason: "Pick different cards" };
    if (!ids.every((id) => army.some((a) => a.instanceId === id)))
      return { ok: false, reason: `Pick your own ${spell.element} cards` };
    return { ok: true };
  }
  if (spell.kind === "convert") {
    // Pure pool conversion — no target, no board state to check. The magic
    // check above is the only gate.
    return { ok: true };
  }
  if (spell.kind === "damage") {
    if (!opts.targetId) return { ok: false, reason: "Pick a target" };
    const target = state.cards[opts.targetId];
    if (!target || !canSpellHitEnemy(state, player, target))
      return { ok: false, reason: "Illegal target" };
    return { ok: true };
  }
  if (spell.kind === "choice") {
    // Shield mode → an element ally; attack mode → an enemy target.
    if (opts.mode === "shield") {
      const allies = spellAllyTargets(state, player, spell);
      if (allies.length === 0) return { ok: false, reason: `No ${spell.element} ally to shield` };
      return allyPick(allies, opts.targetId);
    }
    if (!opts.targetId) return { ok: false, reason: "Pick a target" };
    const target = state.cards[opts.targetId];
    if (!target || !canSpellHitEnemy(state, player, target))
      return { ok: false, reason: "Illegal target" };
    return { ok: true };
  }
  // heal / support. `allAllies` bolsters the whole element and has nothing to
  // aim; the single-target ones are AIMED by the caster.
  const allies = spellAllyTargets(state, player, spell);
  if (allies.length === 0) return { ok: false, reason: `No ${spell.element} ally to heal` };
  if (spellPickKind(spell) !== "ally") return { ok: true };
  return allyPick(allies, opts.targetId);
}

/** Shared tail for the ally-aimed spells. The target is REQUIRED: "this spell
 *  needs a pick" and "this spell is refused without one" have to be the same
 *  statement, or the tray fires it into whatever the engine felt like choosing —
 *  which is the auto-cast this replaced. */
function allyPick(allies: CardInstance[], targetId?: string): { ok: boolean; reason?: string } {
  if (!targetId) return { ok: false, reason: "Pick an ally" };
  if (!allies.some((c) => c.instanceId === targetId))
    return { ok: false, reason: "Pick one of your own matching allies" };
  return { ok: true };
}
