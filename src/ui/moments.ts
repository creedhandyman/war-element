// FIRST-TIME TIPS: one line, the first time a rule shows up on YOUR board.
//
// The struggle tips (ui/struggle.ts) speak when the board says the player is
// stuck. This is their other half, for a dense game (owner, 2026-12-12: "it
// helps that the game can explain things easily through gameplay"): the first
// time one of the game's rules actually happens to the player, the line under
// the ribbon says what just happened and why, once, and never again. Nothing is
// explained before it matters, and nothing a player has already seen comes back.
//
// Each one is read off the board, the same way the struggle signs are:
//   · the first battle phase starts                       (m:battle)
//   · a card earned Gold by standing on your Home row      (m:income)
//   · an enemy steps onto your Home row                    (m:enemy-home)
//   · one of yours steps onto theirs                       (m:my-home)
//   · one of yours takes a square of theirs for good       (m:took)
//   · a card of yours gets a status, per kind              (m:status:<KIND>)
//   · a Field is on the board                              (m:field)
//
// Rule text is QUOTED from where the game already says it (STATUS_TEXT, the
// field's own label), never retyped, so a rule change cannot leave a tip lying.
// Pure and testable; the showing, the limits and the bookkeeping are
// StruggleTip.tsx's.
import {
  enemyOf, getSpell, homeRow,
  type CardInstance, type GameState, type PlayerId, type StatusKind,
} from "../engine";
import { homeSlotsHeld } from "../engine/state";
import { getDef } from "../data/cards";
import { STATUS_TEXT } from "./card-text";
import { BUFF_LABEL } from "./field-text";

export interface MomentTip {
  /** Recorded in `taught` as `tip:<id>`: each is said once, ever. */
  id: string;
  text: string;
}

/** First-time tips one match may show. Fewer than there are rules on purpose:
 *  a new player's first match should still be about fighting. */
export const MOMENTS_PER_MATCH = 4;

const alive = (c: CardInstance | undefined): c is CardInstance => !!c && !!c.pos && c.curHp > 0;
const name = (c: CardInstance) => getDef(c.defId).name;

/** The Field's line, in the same words its label on the board uses. */
function fieldLine(s: GameState, me: PlayerId): string | null {
  const f = s.fields[0];
  if (!f) return null;
  const spell = getSpell(f.spellId);
  if (f.permanent) {
    const parts = BUFF_LABEL
      .filter(([k]) => typeof f[k] === "number" && (f[k] as number) > 0)
      .map(([k, label]) => label(f[k] as number));
    return parts.length
      ? `This battle is fought on ${spell.name}. ${f.element} cards on both sides: ${parts.join(", ")}.`
      : `This battle is fought on ${spell.name}, the region's ground.`;
  }
  return `${f.owner === me ? "Your" : "Their"} ${spell.name} covers the board for ${f.roundsLeft} round${f.roundsLeft === 1 ? "" : "s"}: ${spell.text}`;
}

/** Every first-time tip the step from `prev` to `next` shows `me`, most urgent
 *  first. The caller shows the first one not said before. */
export function momentTips(prev: GameState, next: GameState, me: PlayerId): MomentTip[] {
  if (next.phase === "gameover") return [];
  const out: MomentTip[] = [];
  // Domination has no Home row, and the Void Tower turns capture off (the boss
  // is the win condition there), so the Home-row lines would be untrue.
  const homeRules = !next.domination && !next.voidTower;
  const myHome = homeRow(me, next.boardSize);
  const theirHome = homeRow(enemyOf(me), next.boardSize);

  if (homeRules) {
    // An enemy steps onto my Home row, on a square not already lost. Said BEFORE
    // the round ends — the struggle tip "captured" only speaks once it is too late.
    for (const c of Object.values(next.cards)) {
      if (c.owner === me || !alive(c) || c.pos!.row !== myHome) continue;
      if (next.slots[myHome]?.[c.pos!.col]?.capturedBy) continue;
      const was = prev.cards[c.instanceId];
      if (was?.pos && was.pos.row === myHome) continue;
      out.push({ id: "m:enemy-home",
        text: `${name(c)} is on your blue home row. If it is still standing when the round ends, it takes that square for good.` });
      break;
    }
    // A square of theirs taken for good.
    for (let col = 0; col < next.boardSize; col++) {
      if (next.slots[theirHome]?.[col]?.capturedBy === me && prev.slots[theirHome]?.[col]?.capturedBy !== me) {
        out.push({ id: "m:took",
          text: "That square of their red home row is yours for good. Take every square of it to win." });
        break;
      }
    }
    // One of mine steps onto theirs.
    for (const c of Object.values(next.cards)) {
      if (c.owner !== me || !alive(c) || c.pos!.row !== theirHome) continue;
      if (next.slots[theirHome]?.[c.pos!.col]?.capturedBy) continue;
      const was = prev.cards[c.instanceId];
      if (was?.pos && was.pos.row === theirHome) continue;
      out.push({ id: "m:my-home",
        text: `${name(c)} is on their red home row. Keep it alive to the end of the round and that square is yours. Take every square to win.` });
      break;
    }
  }

  // A status lands on one of my cards — each kind explained the first time.
  for (const c of Object.values(next.cards)) {
    if (c.owner !== me || !alive(c)) continue;
    const had = new Set<StatusKind>((prev.cards[c.instanceId]?.statuses ?? []).map((st) => st.kind));
    const fresh = c.statuses.find((st) => !had.has(st.kind) && STATUS_TEXT[st.kind]);
    if (fresh) {
      out.push({ id: `m:status:${fresh.kind}`,
        text: `${name(c)}: ${STATUS_TEXT[fresh.kind]} The icons on a card show what is on it.` });
      break;
    }
  }

  // The first battle.
  if (prev.phase === "prep" && next.phase === "battle") {
    out.push({ id: "m:battle",
      text: "Battle! Cards act one at a time, highest SP first. When one of yours is up, choose what it does." });
  }

  // Gold from the Home row, the round it is first paid.
  if (homeRules && next.round > prev.round && homeSlotsHeld(next, me) > 0) {
    out.push({ id: "m:income",
      text: "Each of your cards standing on your blue home row earns +1 Gold every round." });
  }

  // A Field on the board.
  const field = next.fields.length > 0 ? fieldLine(next, me) : null;
  if (field) out.push({ id: "m:field", text: field });

  return out;
}
