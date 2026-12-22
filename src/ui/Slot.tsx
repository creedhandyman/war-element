import { memo } from "react";
import type { BossTelegraph, CardInstance, GameState, PlayerId, TrapState } from "../engine";
import { enemyOf, getSpell, homeRow, isMidRow } from "../engine";
import type { AuraGlow } from "./aura-glow";
import { EL_COLOR } from "./shared";
import { Token } from "./Token";

function SlotView(props: {
  game: GameState;
  row: number;
  col: number;
  viewer: PlayerId; // the local player's side (threaded to Token for "mine")
  /** DOMINATION terrain for this square, or undefined on every other
   *  board. Derived from the map by the caller — a Slot should not have
   *  to know which mode it is in, only what it is standing on. */
  terrain?: {
    closed?: boolean;
    road?: boolean;
    shrine?: boolean;
    well?: boolean;
    poi?: string;
    poiOwner?: PlayerId | null;
  };
  /** How this square stands as an OBJECTIVE, viewer-relative: unclaimed, held
   *  by you, held against you, or being fought over. Undefined on a square that
   *  is not an objective at all. */
  objective?: "open" | "yours" | "theirs" | "contested";
  /** A Point's letter, drawn on its citadel — the closed middle of the 3x3,
   *  which is the one square in a Point that can never hold a token to cover
   *  it. Domination only. */
  poiLetter?: string;
  /** The suit of whoever holds that Point, drawn ABOVE the letter — the colour
   *  says yours or theirs, the suit says whose. Absent while nobody holds it. */
  poiSuit?: { glyph: string; key: string };
  /** Each SEAT's foils, keyed by owner. Was a single "the local player's" set
   *  tested against `owner === viewer`, which is the same thing offline and
   *  wrong online: the opponent's shinies are theirs to show, and yours have to
   *  keep shining when somebody else is looking at them. */
  foils?: Partial<Record<PlayerId, ReadonlySet<string>>>;
  card: CardInstance | null;
  legal: boolean;
  isTarget: boolean; // enemy attack/special target → red
  preview: boolean; // on-summon damage-area preview → red
  /** Within reach of a staged summon's arrival strike, but nobody is hit here. */
  reach?: boolean;
  aim: boolean; // inside the footprint of an armed area Special → gold wash
  /** This square is inside a boss Special that lands at the end of this round. */
  blast: boolean;
  /** Inside a row/column attack about to land: its step along the line (the
   *  sweep's stagger) and whether the attack is the viewer's own. */
  strike?: { order: number; mine: boolean } | null;
  /** A boss stands here — its countdown badge hangs on this tile. */
  clock: BossTelegraph | null;
  staged: boolean; // the home slot a summon is staged into → green ring
  dimmed: boolean;
  grayed: boolean;
  movable: boolean; // your card that can move this turn → a soft nudge ring
  contested: boolean;
  captured: PlayerId | null;
  /** The viewer's OWN trap on this square, if any. Traps are concealed, so the
   *  caller passes one only when it belongs to the player looking at the board —
   *  never the opponent's, at any opacity. */
  trap: TrapState | null;
  canDrop: boolean; // a legal drag-to-summon drop target
  pickCount: number;
  /** This square's card is lit by an aura landing (Board.tsx, ui/aura-glow.ts). */
  aura: AuraGlow | null;
  selectedId: string | null;
  actingId: string | null;
  onClick: (row: number, col: number) => void;
  onDragOver: (row: number, col: number) => void;
  onDrop: (row: number, col: number) => void;
}) {
  // Derived from the board size, not a fixed 4-entry table. That table tinted
  // row 3 as "yours" and had no entry at all for row 4, so on a 5×5 the home
  // colour sat one row forward of the real home row and the back row was blank.
  // Viewer-relative: the row you summon into is always "yours", whichever side
  // you're playing.
  const { boardSize } = props.game;
  const rowClass =
    props.row === homeRow(props.viewer, boardSize)
      ? "row-your"
      : props.row === homeRow(enemyOf(props.viewer), boardSize)
        ? "row-opp"
        : "row-mid";
  const acting = props.card != null && props.actingId === props.card.instanceId;
  // THE GROUND (owner, 2026-10-02). Where this tile sits ON SCREEN — the board
  // flips its rows for a P2 viewer — so the light falls from the top-left of
  // the screen whichever seat is looking. `lit` is 1 in that corner and 0 in
  // the far one; `fx`/`fy` slide the battlefield picture to this tile's slice,
  // by SCREEN row too, so neither seat sees it upside down.
  const n = boardSize;
  const screenRow = props.viewer === "P2" ? n - 1 - props.row : props.row;
  const lit = n > 1 ? 1 - (screenRow + props.col) / (2 * (n - 1)) : 1;
  const ground = {
    ["--lit" as string]: lit.toFixed(3),
    ["--fx" as string]: `${n > 1 ? ((props.col * 100) / (n - 1)).toFixed(2) : 50}%`,
    ["--fy" as string]: `${n > 1 ? ((screenRow * 100) / (n - 1)).toFixed(2) : 50}%`,
  };
  // The HILL is drawn raised, so King of the Hill shows on the board itself.
  // Duel boards only: Domination's hill is a filled Point, and its Points
  // already wear their own terrain.
  const hill = !props.game.domination && isMidRow(props.row, boardSize);
  const cls = [
    "slot",
    rowClass,
    hill ? "hill" : "",
    acting ? "acting" : "",
    props.legal ? "legal" : "",
    props.isTarget ? "target" : "",
    props.preview ? "preview" : "",
    props.reach ? "reach" : "",
    props.aim ? "aim" : "",
    props.blast ? "blast" : "",
    props.strike ? `strike ${props.strike.mine ? "strike-mine" : "strike-foe"}` : "",
    props.staged ? "staged" : "",
    props.dimmed ? "dimmed" : "",
    props.grayed ? "grayed" : "",
    props.movable ? "movable" : "",
    props.contested ? "contested" : "",
    props.captured ? "captured" : "",
    props.trap ? "trapped" : "",
    // DOMINATION terrain. Absent on every ordinary board, so these add nothing
    // to the class list of a 4x4 slot.
    props.terrain?.closed ? "dom-closed" : "",
    props.terrain?.road ? "dom-road" : "",
    props.terrain?.shrine ? "dom-shrine" : "",
    props.terrain?.well ? "dom-well" : "",
    props.terrain?.poi ? "dom-poi" : "",
    // ONE vocabulary for every objective square on every board — see `objective`
    // in Board.tsx. Replaces the red/blue "whose row is this" tinting, which
    // said who owned the ground rather than whether it had been taken.
    props.objective ? `obj obj-${props.objective}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      className={cls}
      // The logical square, for anything outside React that must find it on
      // screen — the effects layer aims spell impacts by it. Logical, so it
      // stays right on a P2 viewer's flipped board.
      data-pos={`${props.row},${props.col}`}
      style={(props.strike ? { ...ground, ["--strike-i" as string]: props.strike.order } : ground) as React.CSSProperties}
      onClick={() => props.onClick(props.row, props.col)}
      onDragOver={(e) => {
        if (!props.canDrop) return;
        e.preventDefault(); // allow the drop
        props.onDragOver(props.row, props.col);
      }}
      onDrop={(e) => {
        if (!props.canDrop) return;
        e.preventDefault();
        props.onDrop(props.row, props.col);
      }}
    >
      {/* The standing cues (a threatened Home slot, a contested Point, the
          Well, a boss's blast zone) — the same trick on a layer of their own,
          under the glow, so a square can wear one of each. See .slot-cue. */}
      <i className="slot-cue" aria-hidden="true" />
      {/* The board-state glow (acting / legal / movable / target / preview).
          Its own layer so the shadow is painted once and only its opacity is
          animated — see .slot-glow in styles.css. Always rendered, and ahead
          of everything but the cue: it costs nothing while transparent, and
          one stable element is cheaper than mounting and unmounting one on
          every state change. */}
      <i className="slot-glow" aria-hidden="true" />
      {/* A row/column attack about to land. Its own element, not a pseudo:
          ::after already belongs to traps and closed squares, and this must
          sit OVER the card standing here — that card is the point. */}
      {props.strike && <i className="slot-strike" aria-hidden="true" />}
      {/* The Point's tower, standing on its citadel (owner's art, 2026-10-02):
          one per letter, each in its own colour — A blue, B red, C green, D
          violet. The letter below stays as a small corner tag: the one printed
          on the tower is a few pixels tall on a phone's 7x7. */}
      {props.poiLetter && (
        <img
          className="poi-tower"
          src={`/poi/tower-${props.poiLetter.toLowerCase()}.webp`}
          alt=""
          aria-hidden="true"
          draggable={false}
        />
      )}
      {props.poiLetter && (
        <span className="poi-letter" aria-hidden="true">
          {props.poiSuit && <i className={`poi-suit suit-${props.poiSuit.key}`}>{props.poiSuit.glyph}</i>}
          {props.poiLetter}
        </span>
      )}
      {props.captured && (
        <span
          className="lock"
          title={
            // Captured at the Cleanup of the round the invader is still standing
            // there, and locked as a DESTINATION only — canMove lets a card pass
            // through, it just cannot stop.
            `CAPTURED HOME SLOT — held by ${props.captured}.\n\n` +
            `An invader still standing on an enemy Home slot at a round's Cleanup ` +
            `captures it permanently. Captured slots are locked for the rest of the ` +
            `match: nothing can be summoned onto them and no move can end on them ` +
            `(cards may still pass through), and they can never be taken back.\n\n` +
            `Capture ALL of an opponent's Home slots and you win outright.`
          }
        >
          🔒
        </span>
      )}
      {props.trap && (
        <span
          className="trapmark"
          style={{ color: EL_COLOR[props.trap.element] }}
          title={`${
            props.trap.spellId
              ? `${getSpell(props.trap.spellId).name} — ${getSpell(props.trap.spellId).text}`
              : props.trap.label ?? "Hidden trap"
          }\n\nOnly you can see this.`}
        >
          ◈
        </span>
      )}
      {props.movable && (
        <span className="move-badge" title="Can move this turn — tap to see where">
          ⤢
        </span>
      )}
      {/* THE BOSS CLOCK. A boss Special fires on a fixed beat and cannot be cast
          any other way, which makes it the one threat in the game a player can
          plan around perfectly — but only if they can see it. Before this the
          rhythm lived in the card data and nowhere else, so it had to be learned
          by losing to it and counting.

          NOW = it goes off at the end of the round being played, so this turn is
          the last one in which anything can walk out of the red. */}
      {props.clock && (() => {
        const c = props.clock;
        const now = c.roundsUntil === 0 && !c.silenced;
        const beats = `Fires every ${c.everyN} rounds.`;
        const where = c.cells.length === 0
          ? "Nothing on the board is in it."
          : c.strikes >= c.cells.length
            ? `Everything in the red — ${c.cells.length} card(s).`
            : `${c.strikes} of the ${c.cells.length} card(s) in the red.`;
        return (
          <span
            className={`boss-clock${now ? " now" : ""}${c.silenced ? " hushed" : ""}`}
            title={c.silenced
              ? `${c.specialName} — SILENCED. The beat is skipped: the status on this boss outlasts the tick that would clear it. ${beats}`
              : now
                ? `${c.specialName} lands at the END OF THIS ROUND.
${where}` +
                  (c.dmg > 0 ? `
${c.dmg} damage a hit.` : "") +
                  `

This is your last turn to move out of the red.`
                : `${c.specialName} in ${c.roundsUntil} round(s). ${beats}`}
          >
            {c.silenced ? "—" : now ? "NOW" : c.roundsUntil}
          </span>
        );
      })()}
      {props.pickCount > 0 && (
        <div className="pick-count" title={`${props.pickCount} hit(s) assigned`}>
          ×{props.pickCount}
        </div>
      )}
      {props.card && (
        <Token
          game={props.game}
          card={props.card}
          viewer={props.viewer}
          selected={props.selectedId === props.card.instanceId}
          acting={props.actingId === props.card.instanceId}
          // Each side's own copies shine. A foil is something in a collection, and
          // the opponent's cards are not in it — online, theirs are unknowable.
          foil={!!props.foils?.[props.card.owner]?.has(props.card.defId)}
          aura={props.aura}
        />
      )}
    </div>
  );
}

/** Props Board builds FRESH on every render — the Domination terrain, a Point
 *  holder's suit, a strike's order — compared by value; everything else by
 *  identity. `game` above all: it is a new object on every step, so a square
 *  still re-renders whenever the match moves on, and skips it only for the
 *  renders that change nothing it shows (a highlight elsewhere on the board). */
type SlotProps = Parameters<typeof SlotView>[0];
const BY_VALUE: ReadonlySet<string> = new Set(["terrain", "poiSuit", "strike"]);
const shallowSame = (a: unknown, b: unknown): boolean => {
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length &&
    ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
};
function slotPropsEqual(prev: SlotProps, next: SlotProps): boolean {
  const a = prev as Record<string, unknown>, b = next as Record<string, unknown>;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => Object.is(a[k], b[k]) || (BY_VALUE.has(k) && shallowSame(a[k], b[k])));
}

/** ONE SQUARE, AND IT ONLY REDRAWS WHEN IT CHANGED. A battle step used to
 *  re-render every square on the board about five times — a 7x7 is 49 of them,
 *  each with its card — because anything App re-rendered for (the strike being
 *  lit, the step landing, the effects' pacing tick) took the whole board with
 *  it. Measured with the CPU slowed to a phone's, that was most of the main
 *  thread's work in a battle. */
export const Slot = memo(SlotView, slotPropsEqual);
