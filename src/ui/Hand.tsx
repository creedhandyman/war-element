import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GameState, PlayerId } from "../engine";
import { BattleFace } from "./BattleFace";
import { getDef, effectiveSummonCost } from "../engine";
import { EL_ICON } from "./shared";
import { SpIcon } from "./icons";
import { turnCue } from "./turn-cue";

/** True on phone-width viewports (≤760px wide) OR short viewports (≤540px tall,
 *  i.e. a landscape phone). Mirrors the CSS mobile + landscape breakpoints — both
 *  width/height only, no `orientation` (flaky on real devices) — so the fan
 *  tightens the same way. Re-renders on resize/orientation change. */
const NARROW_QUERY = "(max-width: 760px), (max-height: 540px)";
/** The PC layout: the tier styles.css calls the desktop hand band. There the
 *  hand never collapses to its peek strip — it stays a full row of cards and
 *  only SCALES down out of prep (see the "PC hand band" block in styles.css). */
const DESK_QUERY = "(min-width: 1180px) and (min-height: 541px)";
function useMedia(query: string): boolean {
  const [on, setOn] = useState(
    () => typeof window !== "undefined" && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const mq = window.matchMedia(query);
    const sync = () => setOn(mq.matches);
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, [query]);
  return on;
}
const useNarrow = (): boolean => useMedia(NARROW_QUERY);

/** A drawn card's flight from the deck pile to its place in the fan, ms... */
const DRAW_MS = 640;
/** ...and the beat between two that come together: the refuel every fifth
 *  round draws three. */
const DRAW_STAGGER_MS = 170;
/** How small a drawn card leaves the deck, against its size in the fan. */
const DRAW_FROM_SCALE = 0.5;
/** The fan making room for a card, or closing the gap one left, ms. */
const FAN_SHIFT_MS = 260;

type Pt = { x: number; y: number };

/** THE DRAW, SEEN. A drawn card used to simply be there, one more in the fan,
 *  and the refuel's three at once read as nothing at all. Each card new to the
 *  hand now flies out of the deck pile to its place, a beat apart when several
 *  come together, and the pile kicks as each one leaves; the cards already
 *  held glide aside to make room (`moved`: how far each was, in the fan's own
 *  px, from where it stands now) rather than jumping. Every way a card reaches
 *  the hand is a draw from the deck (the round's draw, a refuel, a call-up),
 *  so this is read off the hand itself and needs no word from the engine.
 *
 *  Web Animations on the card's own `translate`/`scale`, which compose with
 *  the fan pose in its `transform` instead of replacing it. A card's pose turns
 *  about `transform-origin`, well below the card, and the scale turns about it
 *  too: `pivot` finds that point on screen, so the card starts its flight
 *  centred on the pile. `k` is any scale on the hand around it (the desktop
 *  band shrinks out of prep), since `translate` is in the fan's own px. */
function playDraws(fan: HTMLElement, deck: HTMLElement | null, fresh: string[], moved: Map<string, number>) {
  const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const card = (id: string) => fan.querySelector<HTMLElement>(`.hcard[data-hid="${CSS.escape(id)}"]`);
  if (!calm)
    for (const [id, dx] of moved)
      card(id)?.animate([{ translate: `${dx}px 0px` }, { translate: "0px 0px" }],
        { duration: FAN_SHIFT_MS, easing: "cubic-bezier(.25,.8,.3,1)" });
  const pile = deck?.getBoundingClientRect();
  const k = fan.offsetWidth > 0 ? fan.getBoundingClientRect().width / fan.offsetWidth : 1;
  fresh.forEach((id, i) => {
    const el = card(id);
    if (!el) return;
    const delay = i * DRAW_STAGGER_MS;
    if (calm || !pile) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay, fill: "backwards" });
      return;
    }
    const r = el.getBoundingClientRect();
    const c: Pt = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    const o = pivot(el, c, k);
    const s = DRAW_FROM_SCALE;
    const d: Pt = { x: pile.left + pile.width / 2, y: pile.top + pile.height / 2 };
    const tx = (d.x - o.x - s * (c.x - o.x)) / k, ty = (d.y - o.y - s * (c.y - o.y)) / k;
    // Each stretch eases on its own (the easing on a keyframe runs to the next
    // one that sets the same property): the flight slows as it arrives, over
    // most of the time, so the eye can follow it; then the card settles.
    el.animate([
      { translate: `${tx}px ${ty}px`, scale: `${s}`, opacity: 0, filter: "brightness(1.6)", easing: "cubic-bezier(.3,.5,.35,1)" },
      { opacity: 1, offset: 0.12 },
      { translate: "0px 0px", scale: "1.08", filter: "brightness(1.45)", offset: 0.78, easing: "ease-out" },
      { translate: "0px 0px", scale: "1" },
    ], { duration: DRAW_MS, delay, fill: "backwards" });
    deck?.animate([{ scale: "1" }, { scale: "1.14" }, { scale: "1" }], { duration: 240, delay, easing: "ease-out" });
  });
}

/** Each card's place in the fan, by hand id: its layout offset, blind to the
 *  pose and to anything animating it. */
function cardsAt(fan: HTMLElement): Map<string, number> {
  const at = new Map<string, number>();
  for (const el of fan.querySelectorAll<HTMLElement>(".hcard[data-hid]")) at.set(el.dataset.hid!, el.offsetLeft);
  return at;
}

/** Where a card's `transform` turns about, on screen: its centre `c` less the
 *  pose applied to the centre's offset from the origin. The pose (the fan's
 *  rotate and dip, or anything else) is read whole off the computed matrix. */
function pivot(el: HTMLElement, c: Pt, k: number): Pt {
  const cs = getComputedStyle(el);
  const [ox, oy] = cs.transformOrigin.split(" ").map(parseFloat);
  const m = new DOMMatrix(cs.transform === "none" ? undefined : cs.transform);
  const vx = el.offsetWidth / 2 - (ox || 0), vy = el.offsetHeight / 2 - (oy || 0);
  return { x: c.x - k * (m.a * vx + m.c * vy + m.e), y: c.y - k * (m.b * vx + m.d * vy + m.f) };
}

/** What the highlighted card's readout says about playing it right now. On a
 *  desktop the hint line beside the Pass button says this; the phone layouts
 *  hide that line, so a tap on a card you could not afford used to answer
 *  with nothing at all. */
export type ReadoutStatus = {
  kind: "staged" | "armed" | "ready" | "turn" | "room" | "gold" | "other";
  text: string;
};

/** The same rules the fan uses to veil a card (`noRoom` / `unaffordable`
 *  below), said in words, for the one card being looked at. */
export function readoutStatus(p: {
  game: GameState; player: PlayerId; handId: string;
  armed: boolean; staged: boolean; summonable: boolean; homeRowOpen: boolean;
}): ReadoutStatus {
  const { game, player } = p;
  const me = game.players[player];
  const h = me.hand.find((c) => c.handId === p.handId);
  const dom = !!game.domination;
  if (p.staged) return { kind: "staged", text: "Confirm to place it" };
  if (p.armed) return { kind: "armed", text: dom ? "Tap a glowing shrine" : "Tap a glowing Home slot" };
  if (!(game.phase === "prep" && game.prep?.priority === player))
    return { kind: "turn", text: "Summon on your prep turn" };
  if (p.summonable) return { kind: "ready", text: "Tap to summon" };
  if (!p.homeRowOpen) return { kind: "room", text: dom ? "All shrines taken" : "Home row full" };
  if (h && effectiveSummonCost(game, player, h.defId) > me.gold)
    return { kind: "gold", text: `Need ${effectiveSummonCost(game, player, h.defId)} Gold` };
  return { kind: "other", text: "Can't summon it now" };
}

/** THE HIGHLIGHTED CARD, READABLE. On a phone the fan is a strip of 74px
 *  cards overlapping by a third: the name clips, the class line is 8.5px and
 *  ellipsised ("Ranger · Rang…"), and the stat row sits under the action bar —
 *  so a player picked cards to summon without seeing what they did. A tapped
 *  card's name, class, Melee or Ranged, and its stats, in type that reads, in
 *  the band between the board and the hand (over the one-line log), and what
 *  to do next — or why it cannot be summoned yet. Phones and tablets only
 *  (styles.css): the desktop cards are big enough, and the landscape fan
 *  already draws them large. */
function HandReadout(props: { game: GameState; player: PlayerId; handId: string; status: ReadoutStatus; compact: boolean }) {
  const h = props.game.players[props.player].hand.find((c) => c.handId === props.handId);
  if (!h) return null;
  const def = getDef(h.defId);
  const price = effectiveSummonCost(props.game, props.player, def.id);
  const melee = def.attackType === "Melee";
  return (
    <div className={`hand-readout st-${props.status.kind}${props.compact ? " compact" : ""}`} data-el={def.element} aria-live="polite">
      <div
        className={`hr-cost${def.cost - price > 0 ? " discounted" : ""}${props.status.kind === "gold" ? " short" : ""}`}
        style={{ backgroundImage: `url(${EL_ICON[def.element]})` }}
      >
        <b>{price}</b>
      </div>
      <div className="hr-name">{def.name}</div>
      <div className="hr-status">{props.status.text}</div>
      <div className="hr-type">
        <span className="hr-class">{def.cardClass}</span>
        <span className={`hr-atk ${melee ? "melee" : "ranged"}`}>{melee ? "🗡 Melee" : "🏹 Ranged"}</span>
      </div>
      <div className="hr-stats">
        <span className="hr-stat"><i>DMG</i><b className="st-dmg">{def.dmg}{def.hits > 1 && <small>×{def.hits}</small>}</b></span>
        <span className="hr-stat"><i>HP</i><b className="st-hp">{def.hp}</b></span>
        {def.shields > 0 && <span className="hr-stat"><i>SHIELD</i><b className="st-sh">{def.shields}</b></span>}
        <span className="hr-stat"><i>SP</i><b className="st-sp"><SpIcon />{def.sp}</b></span>
      </div>
    </div>
  );
}

export function Hand(props: {
  game: GameState;
  player: PlayerId;
  /** Hand ids the ENGINE says are summonable right now (App asks canSummon over
   *  every column — the same rule that lights up the Home slots). The hand does
   *  not re-derive this: `cost <= gold` is only half of it, and a card that
   *  passes that half with a full Home row is a card the board will refuse. */
  summonableHandIds: ReadonlySet<string>;
  /** False = no Home slot is free at all, so every card is stuck for the same
   *  board-side reason. Styled apart from "can't afford it" because the player
   *  fixes the two differently: make space vs. wait for Gold. */
  homeRowOpen: boolean;
  selectedHandId: string | null;
  /** The armed card, once a Home slot is picked and it waits on Confirm. */
  stagedHandId?: string | null;
  /** Card ids the local player holds in foil. The BOARD already shines these;
   *  without the same set here a foil went dull the moment it was in your hand
   *  and lit up again when you played it, in the same match, on the same
   *  screen. Cosmetic and UI-only, exactly as on the board. */
  foils?: ReadonlySet<string>;
  onPick: (handId: string) => void;
  onDragStartCard?: (handId: string) => void;
  onDragEndCard?: () => void;
  /** The touch drag's hover and drop, reported against a board square. HTML5
   *  drag-and-drop (`draggable`) never fires from a finger, so on a phone a
   *  card could only be placed by tapping it and then a square — a tester's
   *  drag selected text instead. These carry the same calls the board's own
   *  drop targets make, so both routes stage the summon the same way. */
  onDragOverSquare?: (row: number, col: number) => void;
  onDropSquare?: (row: number, col: number) => void;
  /** Show the one-line "what now?" cue when no card is being looked at. Off while
   *  a scripted lesson is speaking in its own voice. */
  cue?: boolean;
  /** Name of the board card picked up to move (the cue says so). */
  moving?: string | null;
}) {
  const { game, player } = props;
  const me = game.players[player];
  /** The latest props, for the touch drag's document listeners: App's drop
   *  handler reads the drag it armed on the PREVIOUS render, so a listener
   *  holding the props from pointerdown would drop into a closure with no drag. */
  const live = useRef(props);
  live.current = props;
  /** A touch drag in flight: where it started, the floating copy, and whether
   *  it has moved far enough to be a drag rather than a tap. */
  const touchDrag = useRef<{ handId: string; x: number; y: number; ghost: HTMLElement | null; card: HTMLElement; lift: number } | null>(null);
  /** Swallow the click a finished drag leaves behind, so a drop back onto the
   *  hand does not also pick the card. */
  const swallowClick = useRef(false);
  /** The card whose copy is under the finger — dimmed in the fan. State, not a
   *  DOM class: arming the drag re-renders the fan and would wipe a class. */
  const [lifted, setLifted] = useState<string | null>(null);
  const squareAt = (x: number, y: number): [number, number] | null => {
    const at = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-pos]");
    const pos = at?.dataset.pos?.split(",").map(Number);
    return pos && pos.length === 2 && pos.every(Number.isFinite) ? [pos[0], pos[1]] : null;
  };
  const startTouchDrag = (e: React.PointerEvent<HTMLDivElement>, handId: string) => {
    // EVERY POINTER, a mouse included. A mouse used to take HTML5 drag-and-drop
    // (`draggable`), a second route with its own events, and a tester on a
    // desktop still reported "dragging a card onto the board doesn't place it"
    // (2026-12-12) after the finger route was fixed. One route now, the one the
    // board's own cards use too (ui/board-drag.ts).
    if (!e.isPrimary || e.button !== 0) return;
    // Stop the browser starting its own image drag, which would end this one.
    if (e.pointerType === "mouse") e.preventDefault();
    const lift = e.pointerType === "mouse" ? 0 : 24;
    touchDrag.current = { handId, x: e.clientX, y: e.clientY, ghost: null, card: e.currentTarget, lift };
    const move = (ev: PointerEvent) => {
      const d = touchDrag.current;
      if (!d) return;
      if (!d.ghost) {
        if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 10) return;
        // A drag now. Arm the summon (the legal squares light up), then lift a copy.
        live.current.onDragStartCard?.(d.handId);
        const r = d.card.getBoundingClientRect();
        const g = d.card.cloneNode(true) as HTMLElement;
        g.classList.add("hcard-ghost");
        g.style.width = `${d.card.offsetWidth}px`;
        g.style.height = `${d.card.offsetHeight}px`;
        g.style.left = `${-r.width / 2}px`;
        g.style.top = `${-r.height / 2}px`;
        document.body.appendChild(g);
        d.ghost = g;
        setLifted(d.handId);
      }
      d.ghost.style.transform = `translate(${ev.clientX}px, ${ev.clientY - d.lift}px)`;
      const sq = squareAt(ev.clientX, ev.clientY - d.lift);
      if (sq) live.current.onDragOverSquare?.(sq[0], sq[1]);
    };
    const end = (ev: PointerEvent) => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", end);
      document.removeEventListener("pointercancel", end);
      const d = touchDrag.current;
      touchDrag.current = null;
      if (!d?.ghost) return;                                   // a tap — onClick has it
      d.ghost.remove();
      setLifted(null);
      swallowClick.current = true;
      window.setTimeout(() => { swallowClick.current = false; }, 0);
      const sq = ev.type === "pointerup" ? squareAt(ev.clientX, ev.clientY - d.lift) : null;
      if (sq) live.current.onDropSquare?.(sq[0], sq[1]);
      else live.current.onDragEndCard?.();
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", end);
    document.addEventListener("pointercancel", end);
  };
  // A drag cut off by an unmount (the turn ended under it) leaves no ghost behind.
  useEffect(() => () => { touchDrag.current?.ghost?.remove(); touchDrag.current = null; }, []);
  const myPrep = game.phase === "prep" && game.prep?.priority === player;
  const n = me.hand.length;
  const center = (n - 1) / 2;
  // Phones get a tighter fan + shallower dip so even a hoarded 9-card hand stays
  // within the viewport and clears the bottom control bar.
  const narrow = useNarrow();
  const desk = useMedia(DESK_QUERY);
  // The fan has to stay inside the viewport as the hand GROWS. Both the spread
  // and the dip used to scale with the card's distance from centre, unbounded —
  // a 5-card hand dipped ~18px but a 9-card hand dipped ~49px and the outer
  // cards fell off the bottom of the screen (stat lines unreadable by round 3-4).
  // So: shrink the per-card step once the hand is big, and hard-CLAMP the dip.
  const wide = n > 5 ? Math.max(0.55, 5 / n) : 1; // tighten as the hand grows
  const rotStep = (narrow ? 3.2 : 4.4) * wide;
  const tyStep = (narrow ? 3.5 : 7) * wide;
  const tyMax = narrow ? 14 : 22; // the fan never dips further than this

  // THE CARD BEING LOOKED AT: the last one tapped, armed or not — a card you
  // cannot afford yet is still one you want to read — else the armed one (a
  // drag arms without a tap). Let go by a tap anywhere else, and whenever the
  // turn moves on.
  const [inspect, setInspect] = useState<string | null>(null);
  useEffect(() => {
    if (!inspect) return;
    const away = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest?.(".hcard, .hand-readout")) setInspect(null);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [inspect]);
  useEffect(() => setInspect(null), [game.phase, game.round, game.prep?.priority]);
  const lookId = [inspect, props.selectedHandId].find((id) => id && me.hand.some((h) => h.handId === id)) ?? null;
  // THE BAND IT SITS IN is the gap between the board and the hand, and that
  // gap is not a function of the screen's height alone: 57px on a 320x568
  // phone, 78 on 360x640, 91 on 375x667. So it is measured, and a gap too
  // short for the full readout (64px, 10 above the hand) gets the compact one
  // (~50px, 8 above) rather than a readout over the Home row.
  const handRef = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    if (!lookId) return;
    const fit = () => {
      const board = document.querySelector(".board");
      if (!handRef.current || !board) return;
      setCompact(handRef.current.getBoundingClientRect().top - board.getBoundingClientRect().bottom < 76);
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [lookId]);

  // THE FAN FITS ITS WIDTH. Cards overlap by a fixed margin, so a hand of six
  // or more ran past a 320px screen's edge — the last card half off it. The
  // fan measures the room it has and deepens the overlap just enough; the
  // portrait rule reads it as --fan-m (a small gap at most, never a spread).
  const fanRef = useRef<HTMLDivElement>(null);
  const [fanM, setFanM] = useState<number | null>(null);
  useLayoutEffect(() => {
    const fan = fanRef.current;
    if (!fan) return;
    const fit = () => {
      const first = fan.querySelector<HTMLElement>(".hcard");
      if (!first || n < 2) { setFanM(null); return; }
      const w = first.offsetWidth;
      const room = fan.clientWidth - 10; // slack for the outer cards' tilt
      // Overlap only when the hand needs it. This was capped at -14px however
      // much room there was, so even TWO cards sat on top of each other on a
      // phone and cut each other's names off (tester, 2026-12-10). A short hand
      // now spreads to a small gap; a long one still deepens the overlap to fit.
      setFanM(Math.min(3, Math.floor((room - n * w) / (2 * (n - 1)))));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(fan);
    return () => ro.disconnect();
  }, [n]);

  // THE DRAW (see `playDraws`): what is new to the hand since the last commit
  // flies in, and what was already there glides from where it stood. "Where it
  // stood" is read HERE, in render, off the fan still on screen: by the time a
  // layout effect runs the DOM has changed, and positions kept from an earlier
  // commit go stale whenever the fan reflows on its own (it collapses out of
  // prep, it re-fits on a resize). Only when the hand itself changed, and not
  // across a seat change or a new match, where nothing was drawn.
  const deckRef = useRef<HTMLDivElement>(null);
  const shown = useRef<{ player: PlayerId; round: number; ids: string[] } | null>(null);
  const last = shown.current;
  const ids = me.hand.map((h) => h.handId);
  const changed = !!last && last.player === player && game.round >= last.round &&
    (last.ids.length !== ids.length || last.ids.some((id, i) => id !== ids[i]));
  const before = changed && fanRef.current ? cardsAt(fanRef.current) : null;
  useLayoutEffect(() => {
    shown.current = { player, round: game.round, ids };
    const fan = fanRef.current;
    if (!before || !fan || !last) return;
    const after = cardsAt(fan);
    const fresh = ids.filter((id) => !last.ids.includes(id));
    const moved = new Map<string, number>();
    for (const [id, x] of after) {
      const was = before.get(id);
      if (was !== undefined && Math.abs(was - x) > 1) moved.set(id, was - x);
    }
    if (fresh.length || moved.size) playDraws(fan, deckRef.current, fresh, moved);
  });

  return (
    <div className={`hand${myPrep || desk ? "" : " collapsed"}`} ref={handRef}>
      {/* Deck as a stacked pile with its count. */}
      <div className="deck-stack" ref={deckRef} title={`Your deck — ${me.deck.length} cards`}>
        <span className="ds-plate" />
        <span className="ds-plate" />
        <span className="ds-face">
          <span className="ds-count">{me.deck.length}</span>
          <span className="ds-lbl">DECK</span>
        </span>
      </div>

      <div className="hand-fan" ref={fanRef} style={fanM === null ? undefined : { ["--fan-m" as string]: `${fanM}px` }}>
        {me.hand.map((h, i) => {
          const def = getDef(h.defId);
          const summonable = props.summonableHandIds.has(h.handId);
          // Two locked states, two fixes. `noroom` = the board is full, so make
          // space; `unaffordable` = the card is out of reach, so bank Gold. The
          // Gold veil is suppressed for anything the engine says IS summonable,
          // because the free opening placement spends slots, not Gold.
          const noRoom = myPrep && !summonable && !props.homeRowOpen;
          // THE PRICE A SEEK ALREADY PART-PAID, not the printed one. The card
          // text promises "it costs 1 less to summon" and the hand was still
          // charging full: a discounted card greyed out as unaffordable and
          // showed a number the till would not have taken.
          const price = effectiveSummonCost(props.game, props.player, def.id);
          const cut = def.cost - price;
          const unaffordable = price > me.gold && !summonable && !noRoom;
          const off = i - center;
          const rot = off * rotStep; // fan spread (deg)
          const ty = Math.min(tyMax, Math.pow(Math.abs(off), 1.4) * tyStep); // outer cards dip lower (clamped)
          const cls = [
            "hcard",
            summonable ? "summonable" : "",
            unaffordable ? "unaffordable" : "",
            noRoom ? "noroom" : "",
            // UNDER THE FULL-ROW VEIL, STILL SAY WHAT YOU CAN PAY FOR (owner,
            // 2026-12-20: "leave a indicator of the card being affordable").
            // `noroom` used to stand in for both locks at once, so every gem in
            // a full-row hand looked the same and the player could not plan
            // which card to free a slot for. `payable` keeps the gold ring;
            // `nogold` borrows the unaffordable card's red one.
            noRoom && price <= me.gold ? "payable" : "",
            noRoom && price > me.gold ? "nogold" : "",
            props.selectedHandId === h.handId ? "selected" : "",
            lookId === h.handId ? "hl" : "",
            props.foils?.has(def.id) ? "foil" : "",
            lifted === h.handId ? "lifted" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <div
              key={h.handId}
              className={`${cls} carded`}
              data-hid={h.handId}
              data-def={h.defId}
              data-el={def.element}
              style={{
                ["--rot" as string]: `${rot}deg`,
                ["--ty" as string]: `${ty}px`,
                // STRICTLY increasing left to right, so every card sits above
                // the one to its left and its own left edge stays on top. It
                // used to peak at the CENTRE (30 - |off|*2), which reads fine
                // as a fan and quietly hid half the hand's costs: the gem is at
                // the card's top-LEFT, cards overlap by their full 28-38px
                // margin, and every card RIGHT of centre was underneath its
                // left neighbour — so its gem was covered and only the left
                // half of the hand showed a price.
                zIndex: 30 + i,
              }}
              title={
                noRoom
                  ? `${def.name} — no free Home slot`
                  : def.special
                    ? `${def.special.name}: ${def.special.text}`
                    : def.name
              }
              draggable={false}
              onPointerDown={summonable ? (e) => startTouchDrag(e, h.handId) : undefined}
              onClick={() => {
                if (swallowClick.current) return;
                setInspect(h.handId);
                props.onPick(h.handId);
              }}
            >
              {/* The face itself — shared with the legendary entrance, so a card
                  reads the same being played as it does arriving. */}
              <BattleFace def={def} price={price} cut={cut} foil={props.foils?.has(def.id)} />
            </div>
          );
        })}
        {n === 0 && <span className="hand-empty">Hand empty.</span>}
      </div>

      {lookId && (
        <HandReadout
          game={game}
          player={player}
          handId={lookId}
          status={readoutStatus({
            game, player, handId: lookId,
            armed: props.selectedHandId === lookId,
            staged: props.stagedHandId === lookId,
            summonable: props.summonableHandIds.has(lookId),
            homeRowOpen: props.homeRowOpen,
          })}
          compact={compact}
        />
      )}

      {/* THE GAP BETWEEN TAPS: whose move it is, and the obvious thing to do. Phones
          hide the hint line, and the readout above only speaks once a card is up. */}
      {!lookId && props.cue !== false && (() => {
        const cue = turnCue({
          game, player, summonable: props.summonableHandIds.size, handSize: n, homeRowOpen: props.homeRowOpen,
          moving: props.moving,
        });
        return cue ? (
          <div className={`turn-cue ${cue.tone}`} role="status" aria-live="polite"><i aria-hidden="true" />{cue.text}</div>
        ) : null;
      })()}

      {/* Say it once, up front. A full Home row makes the whole hand unplayable,
          and the player shouldn't have to tap a card to find that out. */}
      {/* Not while a card's readout is up: on phones the two share one band, and
          the readout already says "Home row full" for the card being looked at. */}
      {myPrep && n > 0 && !props.homeRowOpen && !lookId && (
        <span className="hand-note">Home row full — move a card forward to free a slot.</span>
      )}
    </div>
  );
}
