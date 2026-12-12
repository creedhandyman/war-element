/** DRAG A CARD ACROSS THE BOARD (owner, 2026-12-12: drag to move AND drag to
 *  attack, "both").
 *
 *  Until then only a hand card could be dragged (onto a Home square). A card
 *  on the board was tap-then-tap: tap it, tap where it goes or what it hits.
 *  That still works. This adds the gesture a new player tries first.
 *
 *  Pointer events for mouse, finger and pen alike, not HTML5 drag-and-drop:
 *  `draggable` never fires from a finger, and one route is easier to keep right
 *  than two. WHAT a drag does is App's (`BoardDrag`). Lifting arms the same
 *  state a tap on the card arms, so the same squares and targets light up, and
 *  a drop goes through the same legality checks as a tap. This module only
 *  knows the gesture: when a press becomes a drag, the floating copy, which
 *  square it ended on, and the click a finished drag leaves behind.
 */
import type { PointerEvent as ReactPointerEvent } from "react";

export interface BoardDrag {
  /** May the card on this square be picked up right now? */
  canLift: (row: number, col: number) => boolean;
  /** It is a drag now: arm what a tap on the card would. */
  onLift: (row: number, col: number) => void;
  /** Let go: over `to`, or off the board / cancelled (`null`). */
  onDrop: (from: [number, number], to: [number, number] | null) => void;
}

/** How far a press travels before it is a drag rather than a tap. */
const THRESHOLD = 8;
/** A finger hides the square under it, so a touch drag aims a little above
 *  the fingertip, as the hand's drag does. A mouse aims at its tip. */
const FINGER_LIFT = 24;

export function parsePos(s: string | undefined): [number, number] | null {
  const pos = s?.split(",").map(Number);
  return pos && pos.length === 2 && pos.every(Number.isInteger) ? [pos[0], pos[1]] : null;
}

function squareAt(x: number, y: number): [number, number] | null {
  return parsePos(document.elementFromPoint(x, y)?.closest<HTMLElement>(".board [data-pos]")?.dataset.pos);
}

/** Swallow the one click a finished drag leaves behind: let go over the square
 *  it started on and the browser clicks that square, which would inspect the
 *  card you just put down. */
function swallowNextClick() {
  const stop = (e: Event) => { e.stopPropagation(); e.preventDefault(); };
  document.addEventListener("click", stop, { capture: true, once: true });
  window.setTimeout(() => document.removeEventListener("click", stop, { capture: true }), 0);
}

/** Wire to the board's `onPointerDown`. `live` is read at every step, not
 *  captured: lifting re-renders App, and the drop must see what the lift armed. */
export function startBoardDrag(e: ReactPointerEvent<HTMLElement>, live: { readonly current: BoardDrag }): void {
  if (!e.isPrimary || e.button !== 0) return;
  const slot = (e.target as Element).closest<HTMLElement>("[data-pos]");
  const from = parsePos(slot?.dataset.pos);
  const token = slot?.querySelector<HTMLElement>(":scope > .token");
  if (!slot || !from || !token || !live.current.canLift(from[0], from[1])) return;
  // A mouse would otherwise start the browser's own image drag, which ends the
  // pointer stream with a pointercancel. The click still fires.
  if (e.pointerType === "mouse") e.preventDefault();
  const lift = e.pointerType === "mouse" ? 0 : FINGER_LIFT;
  const x0 = e.clientX;
  const y0 = e.clientY;
  let ghost: HTMLElement | null = null;

  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== e.pointerId) return;
    if (!ghost) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < THRESHOLD) return;
      live.current.onLift(from[0], from[1]);
      const r = token.getBoundingClientRect();
      ghost = token.cloneNode(true) as HTMLElement;
      ghost.classList.add("token-ghost");
      ghost.style.width = `${r.width}px`;
      ghost.style.height = `${r.height}px`;
      ghost.style.left = `${-r.width / 2}px`;
      ghost.style.top = `${-r.height / 2}px`;
      document.body.appendChild(ghost);
      token.style.opacity = "0.35";
    }
    ghost.style.transform = `translate(${ev.clientX}px, ${ev.clientY - lift}px)`;
  };
  const end = (ev: PointerEvent) => {
    if (ev.pointerId !== e.pointerId) return;
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", end);
    document.removeEventListener("pointercancel", end);
    if (!ghost) return; // a tap: the square's onClick has it
    ghost.remove();
    token.style.opacity = "";
    swallowNextClick();
    live.current.onDrop(from, ev.type === "pointerup" ? squareAt(ev.clientX, ev.clientY - lift) : null);
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", end);
  document.addEventListener("pointercancel", end);
}
