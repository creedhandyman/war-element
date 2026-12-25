/** Every spell's effect on the board, found by comparing two game states —
 *  what each one looks like is decided in spell-fx.ts; this finds WHEN.
 *
 *  The engine's log is prose, so there is no "spell X did Y" event to listen
 *  for. The signal is a DIFF instead: a state update in which a spell became
 *  used, read for everything it changed (spell-fx.ts), plus any trap that went
 *  off under a card. That is exact, not a heuristic, because the engine
 *  applies one intent per step — `phases.ts` runs the AI's prep one
 *  `aiPrepIntent` at a time, and a human cast is one dispatch — so a
 *  transition that spends a spell carries that spell's effects and nothing
 *  else. It also means the same code serves the player, the AI and an online
 *  opponent, with nothing threaded through the engine.
 *
 *  HELD WHILE A FLASH IS UP. A human cast flashes the spell's art for two
 *  seconds and THEN resolves, so its hit lands on a clear screen. The AI's
 *  cast is the other way round: the state arrives first and the flash is shown
 *  after, on top of it — an impact fired then would play, in full, underneath
 *  the art. So effects queue while `hold` is true and fire the moment it clears.
 */
import { useEffect, useRef } from "react";
import type { GameState, PlayerId } from "../../engine";
import type { Dir } from "../../engine/rules";
import type { ImpactLayer, Rect } from "./impact-layer";
import { centre, platePoint } from "./looks/base";
import { createWorkerLayer } from "./worker-layer";
import { workerLayerSupported } from "./worker-protocol";
import {
  boardSpell, cardAttack, cardAttackEffects, roundEndEffects, shotPower, spellEffects, trapsSprung, wallsCrossed,
  type At, type BoardFx, type SpellFx,
} from "./spell-fx";

let layer: Promise<ImpactLayer> | null = null;
/** The Pixi chunk, fetched once. Called at match start, so the first hit of
 *  the game is on time rather than a network round-trip late.
 *
 *  IN A WORKER FIRST (worker-layer.ts, vfx-worker.ts): the same layer, drawing
 *  off the page's thread, so the board's own frames are not held up by it — and
 *  the page stops making a frame on every vsync just because something is
 *  flying. A browser that cannot, or a worker that fails to start, gets the
 *  layer on the page's thread exactly as before. */
function loadLayer(): Promise<ImpactLayer> {
  // A chunk gone after a deploy (see ui/stale-chunks.ts) — or any failure to
  // load — plays on without effects, rather than rejecting every hit from here
  // on. The game underneath is complete without them.
  const onPage = () => import("./impact-layer").then((m) => m.createImpactLayer());
  layer ??= (workerLayerSupported()
    ? createWorkerLayer().catch((err: unknown) => {
      console.warn("[vfx] effects worker unavailable, drawing on the page:", err);
      return onPage();
    })
    : onPage()
  ).catch((err: unknown) => {
    console.warn("[vfx] effects unavailable:", err);
    return NO_LAYER;
  });
  return layer;
}

const NO_LAYER: ImpactLayer = {
  impact() {}, play() {}, live: 0, quality: 1, fps: () => 0, setCap() {}, signature: () => null, destroy() {},
};

function effectsOn(): boolean {
  // prefers-reduced-motion switches the whole layer off, not down: a softer
  // burst is still a flash at the edge of someone's vision.
  if (typeof window === "undefined") return false;
  return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

// ── From board squares to screen rectangles ────────────────────────────────
// `data-pos` is the LOGICAL square, so every lookup is right for a P2 viewer
// whose board is drawn flipped.
const toRect = (r: DOMRect): Rect => ({ x: r.left, y: r.top, w: r.width, h: r.height });

function squareRect(at: At): Rect | null {
  const el = document.querySelector<HTMLElement>(`[data-pos="${at.row},${at.col}"]`);
  return el ? toRect(el.getBoundingClientRect()) : null;
}

function rowRect(row: number): Rect | null {
  const cells = [...document.querySelectorAll<HTMLElement>(`[data-pos^="${row},"]`)].map((e) => e.getBoundingClientRect());
  if (cells.length === 0) return null;
  const x = Math.min(...cells.map((c) => c.left)), y = Math.min(...cells.map((c) => c.top));
  const right = Math.max(...cells.map((c) => c.right)), bottom = Math.max(...cells.map((c) => c.bottom));
  return { x, y, w: right - x, h: bottom - y };
}

/** "Ahead" for a card on `at`, as a screen unit vector: toward the next square
 *  the way it faced (`dir`, spell-fx `facing`: forward, or where an aimed
 *  Special pointed), measured off the DOM because the board is drawn flipped
 *  for a P2 viewer. At the board's edge, away from the square behind. */
function aheadOf(at: At, dir: Dir): { x: number; y: number } {
  const here = squareRect(at);
  const on = squareRect({ row: at.row + dir.dr, col: at.col + dir.dc });
  const back = squareRect({ row: at.row - dir.dr, col: at.col - dir.dc });
  const unit = (dx: number, dy: number) => {
    const d = Math.hypot(dx, dy) || 1;
    return { x: dx / d, y: dy / d };
  };
  if (here && on) return unit(on.x - here.x, on.y - here.y);
  if (here && back) return unit(here.x - back.x, here.y - back.y);
  return unit(dir.dc, dir.dr);
}

function boardRect(): Rect | null {
  const el = document.querySelector<HTMLElement>(".board");
  return el ? toRect(el.getBoundingClientRect()) : null;
}

/** A whole-board spell's screen geometry: the board, the cards it reaches,
 *  and which edge the caster's side is drawn on (it flips for a P2 viewer). */
function boardGeometry(fx: BoardFx) {
  const rect = boardRect();
  if (!rect) return null;
  const home = rowRect(fx.casterRow);
  return {
    rect,
    targets: fx.targets.map(squareRect).filter((r): r is Rect => r !== null),
    fromTop: home ? home.y + home.h / 2 < rect.y + rect.h / 2 : false,
  };
}

/** How long a whole-board spell's INCOMING half runs before it lands: the
 *  meteors are in the air, the wave is rolling, the sun is gathering. The AI's
 *  and an online opponent's casts already pause here with their targets lit;
 *  a player's own cast gets this pause for board-wide spells only. */
export const BOARD_INCOMING_MS = 700;

/** The pause a cast between these two states wants before it lands — 0 for
 *  anything but a whole-board spell, or with effects off. */
export function boardIncomingMs(before: GameState, after: GameState): number {
  return effectsOn() && boardSpell(before, after) ? BOARD_INCOMING_MS : 0;
}

/** Play a whole-board spell's INCOMING half, timed to arrive in `ms` — call it
 *  as the pause before the landing begins, with the pause's full length. */
export function playBoardIncoming(before: GameState, after: GameState, ms: number) {
  if (!effectsOn() || ms <= 0) return;
  const fx = boardSpell(before, after);
  if (!fx) return;
  void loadLayer().then((l) => {
    const g = boardGeometry(fx);
    if (g) l.play({ kind: "boardIncoming", ...g, element: fx.element, seconds: ms / 1000, strength: fx.strength, status: fx.status });
  });
  // The ground gives warning before the mountain falls: a low rumble through
  // the board for as long as the rocks are in the air.
  const board = document.querySelector<HTMLElement>(".board");
  if (board && fx.element === "BORE") {
    const a = 1.5 * fx.strength;
    const frames = Array.from({ length: 12 }, (_, i) =>
      ({ transform: i === 0 || i === 11 ? "translate(0,0)" : `translate(${rand(-a, a)}px,${rand(-a, a)}px)` }));
    board.animate(frames, { duration: ms, easing: "linear" });
  }
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

// ── Card attacks ────────────────────────────────────────────────────────────

/** How long a player's OWN attack takes to deliver before it lands: the wind-
 *  up and the throw, or the lunge. The AI's turns already pause this long with
 *  their targets lit, so theirs fit in the pause they have. */
export const ATTACK_MS = 450;

/** The pause a battle step wants for its delivery — 0 for a step that attacked
 *  nothing, or with effects off. */
export function attackDeliveryMs(before: GameState, after: GameState): number {
  return effectsOn() && cardAttack(before, after) ? ATTACK_MS : 0;
}

/** Deliver a battle step's attack, timed to arrive in `ms` — call it as the
 *  pause before the landing begins, with the pause's full length. */
export function playAttack(before: GameState, after: GameState, ms: number) {
  if (!effectsOn() || ms <= 0) return;
  const act = cardAttack(before, after);
  if (!act) return;
  const from = squareRect(act.actor);
  // Paired before filtering, so each target keeps its own damage.
  const aimed = act.targets.map((at, i) => ({ r: squareRect(at), dmg: act.damage[i] ?? 0, soaked: act.soaked[i] ?? false }))
    .filter((a): a is { r: Rect; dmg: number; soaked: boolean } => a.r !== null);
  if (!from || aimed.length === 0) return;
  const to = act.lands ? squareRect(act.lands) : null;
  const board = boardRect();
  void loadLayer().then((l) => {
    l.play({
      kind: "attack", from, targets: aimed.map((a) => a.r), power: aimed.map((a) => shotPower(a.dmg, act.special)), element: act.element,
      melee: act.melee, special: act.special, arriving: act.arriving, variant: act.variant, seconds: ms / 1000,
      ...(act.arrow ? { arrow: true } : {}),
      soaked: aimed.map((a) => a.soaked),
      ...(act.signature ? { signature: act.signature, to: to ?? from, ahead: aheadOf(act.actor, act.dir), board: board ?? from } : {}),
    });
    // A summon striking as it lands has no token to lunge yet — it is not on
    // the board until the step lands — so its delivery comes from its square
    // alone. A mythic whose signature draws its own charge keeps its card still.
    const sig = act.signature ? l.signature(act.signature) : null;
    if (act.melee && !act.arriving && (sig?.lunge ?? true)) lunge(act.actor, from, aimed.map((a) => a.r), ms);
  });
}

/** The lunge running on each token, so a second one takes over from the first. */
const lunging = new WeakMap<HTMLElement, number>();

/** A melee card closing the distance: its token draws back, then drives most
 *  of the way to its target — arriving on the landing frame — and returns.
 *
 *  DRAWN BY HAND, a frame at a time, not as a Web Animation. A `translate`
 *  animation runs on the compositor, which is its whole appeal and exactly the
 *  trouble: it gives the token a GPU layer of its own for the lunge and takes
 *  it away after — once per melee turn, at the moment between actions, the
 *  usual trigger for a phone's one-frame flicker. Set per frame, the translate
 *  is only paint: the card moves within the board's own layer, and only its
 *  own few hundred pixels are redrawn, for two-thirds of a second.
 *  `translate`, not `transform`, so it composes with the attacking token's
 *  lift (`scale`) instead of replacing it. */
function lunge(at: At, from: Rect, targets: Rect[], ms: number) {
  const token = document.querySelector<HTMLElement>(`[data-pos="${at.row},${at.col}"] .token`);
  if (!token) return;
  const tx = targets.reduce((s, t) => s + t.x + t.w / 2, 0) / targets.length;
  const ty = targets.reduce((s, t) => s + t.y + t.h / 2, 0) / targets.length;
  const dx = (tx - (from.x + from.w / 2)) * 0.42, dy = (ty - (from.y + from.h / 2)) * 0.42;
  const total = ms + 220;
  const strike = ms / total;
  // The spotlight's glow (Board.tsx `.board-spot`) travels with its card, as the
  // card's own glow did — for as long as the spot is still parked on it. It is
  // on a layer of its own already, so moving it costs nothing.
  const key = `${at.row},${at.col}`;
  const spot = token.closest(".board")?.querySelector<HTMLElement>(".board-spot") ?? null;
  const t0 = performance.now();
  const frame = (now: number) => {
    const u = Math.min(1, Math.max(0, (now - t0) / total));
    // Home at the end — or at once, for a card taken off the board mid-lunge.
    const done = u >= 1 || !token.isConnected;
    const k = lungeAt(u, strike);
    const shift = done ? "" : `${dx * k}px ${dy * k}px`;
    token.style.translate = shift;
    if (spot?.dataset.at === key) spot.style.translate = shift;
    if (done) lunging.delete(token);
    else lunging.set(token, requestAnimationFrame(frame));
  };
  const running = lunging.get(token);
  if (running !== undefined) cancelAnimationFrame(running);
  lunging.set(token, requestAnimationFrame(frame));
}

/** How far along its line a lunge has the token at `u` (0..1 of its run), as a
 *  fraction of the full reach: back a tenth, all the way by `strike`, home by
 *  the end — keyed on an ease-in over the whole run, exactly the timing the
 *  Web Animation it replaced had (`easing: "ease-in"` on the effect). */
export function lungeAt(u: number, strike: number): number {
  const p = easeIn(u);
  const keys: ReadonlyArray<readonly [number, number]> = [[0, 0], [strike * 0.4, -0.1], [strike, 1], [1, 0]];
  for (let i = 1; i < keys.length; i++) {
    const [o0, k0] = keys[i - 1], [o1, k1] = keys[i];
    if (p <= o1) return o1 > o0 ? k0 + ((k1 - k0) * (p - o0)) / (o1 - o0) : k1;
  }
  return 0;
}

/** CSS `ease-in` — cubic-bezier(0.42, 0, 1, 1) — at `u`. */
export function easeIn(u: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  let lo = 0, hi = 1, t = u;
  for (let i = 0; i < 30; i++) {
    const x = 3 * (1 - t) * (1 - t) * t * 0.42 + 3 * (1 - t) * t * t + t * t * t;
    if (Math.abs(x - u) < 1e-7) break;
    if (x < u) lo = t;
    else hi = t;
    t = (lo + hi) / 2;
  }
  return 3 * (1 - t) * t * t + t * t * t;
}

// ── KEEPING UP ───────────────────────────────────────────────────────────────
// Domination with three AI seats took its steps faster than a landing plays
// out: every throw went up on top of the last one's burst, a round's end fired
// a tick for every status on twenty cards in one frame, and the game stuttered
// under its own effects. Two answers here, and a third in the layer (adaptive
// detail, impact-layer.ts):
//  - THE PACE. The effects keep a clock of when what they fired will have
//    played out, and the auto-advance waits on it before its next step
//    (App.tsx) — so the game keeps up with its effects instead of burying them.
//  - THE BUDGET. A crowded round's end keeps every bite (what happened) and
//    caps the flavour, then spreads what is left over a few frames instead of
//    building it all in one.

/** When what has been fired will have played out, on the real clock (ms). */
let busyUntil = 0;
/** The next step may start over the tail of the last one's effects... */
const OVERLAP_MS = 300;
/** ...and is never held longer than this, however much is on screen. */
const MAX_WAIT_MS = 1200;

/** Roughly how long an effect holds the eye, in seconds. */
function settleOf(f: SpellFx): number {
  switch (f.kind) {
    case "hit": return f.melee ? 0.35 : 0.55;
    case "impact": case "trapSprung": case "wallBite": case "shieldHit": return 0.55;
    case "tick": case "drain": return f.delay + 0.8;
    case "board": return 1.1;
    // Counted once the layer says it draws one (`fire`): a mythic it has no
    // drawing for — a boss — plays its hits, on their own clock.
    case "signature": return 0;
    case "field": return 1.2;
    case "wall": return 1;
    case "heal": case "pulse": return 0.8;
    default: return 0.5;
  }
}

/** How long to hold the next automatic step so it is not thrown on top of
 *  effects still playing — 0 once they have had their moment. Read by the
 *  auto-advance in App.tsx, which is declared after `useSpellImpacts`, so a
 *  landing's effects are already on this clock when it asks. */
export function effectsBacklogMs(): number {
  if (!effectsOn()) return 0;
  return Math.max(0, Math.min(MAX_WAIT_MS, busyUntil - performance.now() - OVERLAP_MS));
}

type Tick = Extract<SpellFx, { kind: "tick" }>;
/** Past this many round-end ticks in one step, the flavour is budgeted. */
const TICK_BUDGET = 14;
/** What goes first when it is: the auras, then the heals. Never a bite. */
const TICK_RANK: Record<Tick["tick"], number> = {
  bite: 0, cleanse: 1, expire: 2, regen: 3, photosynthesis: 3, tide: 4, bark: 4, shield: 4, zephyr: 5, firstLight: 5,
};

/** A step's effects, made affordable: a crowded round's end keeps every bite
 *  and at least a few of the rest, most important first; and the ticks are
 *  spread a beat apart, so twenty cards' worth is not built in one frame. */
export function budgeted(fx: SpellFx[]): SpellFx[] {
  const ticks = fx.filter((f): f is Tick => f.kind === "tick");
  let kept = fx;
  if (ticks.length > TICK_BUDGET) {
    const bites = ticks.filter((f) => f.tick === "bite").length;
    const rest = ticks.filter((f) => f.tick !== "bite").sort((a, b) => TICK_RANK[a.tick] - TICK_RANK[b.tick]);
    const drop = new Set<SpellFx>(rest.slice(Math.max(4, TICK_BUDGET - bites)));
    kept = fx.filter((f) => !drop.has(f));
  }
  let n = 0;
  return kept.map((f) => (f.kind === "tick" || f.kind === "drain" ? { ...f, delay: f.delay + Math.min(0.3, n++ * 0.03) } : f));
}

/** The board's shake in progress, so a burst of hits does not restart it on
 *  every one of them. */
let shaking: Animation | null = null;

function fire(all: SpellFx[]) {
  if (all.length === 0) return;
  const fx = budgeted(all);
  busyUntil = Math.max(busyUntil, performance.now() + Math.max(...fx.map(settleOf)) * 1000);
  void loadLayer().then((l) => {
    let hardest = 0;
    // With a whole-board spell the set piece carries the spectacle: each card's
    // own impact is played at half weight, or three 15-damage hits stack into
    // one white-out that hides the very cards and numbers the player is
    // reading (seen: Volcanic Eruption on three Greegons).
    const boardWide = fx.some((f) => f.kind === "board");
    // A MYTHIC's signature owns its landing: the per-target hit marks give way
    // to it. (Its statuses, the shields it knocked off and the damage numbers
    // still play — they mean the same thing whoever caused them.)
    const signs = fx.flatMap((f) => (f.kind === "signature" ? l.signature(f.key) ?? [] : []));
    const signed = signs.length > 0;
    // Each says how long its landing holds the eye (signatures/types.ts).
    for (const s of signs) busyUntil = Math.max(busyUntil, performance.now() + s.settle * 1000);
    for (const f of fx) {
      switch (f.kind) {
        case "board": {
          const g = boardGeometry(f);
          if (g) l.play({ kind: "boardFinale", ...g, element: f.element, strength: f.strength, status: f.status });
          hardest = Math.max(hardest, 1 + f.strength);
          break;
        }
        case "arrive": {
          // A mythic's signature draws its own entrance on its square.
          const r = signed ? null : squareRect(f.at);
          if (r) l.play({ kind: "arrive", rect: r, element: f.element, variant: f.variant });
          break;
        }
        case "hit": {
          const r = squareRect(f.at), a = squareRect(f.from);
          if (!r || signed) break;
          const angle = a ? Math.atan2(r.y - a.y, r.x - a.x) : -Math.PI / 2;
          // A blow the shields SOAKED never reached the card, so it is not drawn
          // as damage: the shot was stopped on the plate in front of it and
          // splashes there (its shieldHit draws that); a melee blow's X lands
          // on the plate, not the card.
          if (f.melee) {
            const at = f.soaked ? platePoint(r, angle) : centre(r);
            l.play({ kind: "slash", rect: { ...r, x: at.x - r.w / 2, y: at.y - r.h / 2 }, element: f.element, strength: f.strength,
              special: f.special, angle, variant: f.variant, power: f.power });
          } else if (!f.soaked) l.impact(r.x + r.w / 2, r.y + r.h / 2, f.element, f.strength, f.variant);
          // Only a Special shakes the board: a basic attack happens every turn.
          // Nor one the shields held — nothing got through to shake.
          if (f.special && !f.soaked) hardest = Math.max(hardest, f.strength);
          break;
        }
        case "signature": {
          const sig = l.signature(f.key);
          const from = squareRect(f.actor), board = boardRect();
          if (!sig || !from || !board) break;
          const rects = (ats: At[]) => ats.map(squareRect).filter((r): r is Rect => r !== null);
          // Paired before filtering, so each target keeps its own numbers.
          const hit = f.targets.map((at, i) => ({ r: squareRect(at), p: shotPower(f.damage[i] ?? 0, true), k: f.killed[i] ?? false, e: squareRect(f.ends[i] ?? at) }))
            .filter((h): h is { r: Rect; p: number; k: boolean; e: Rect | null } => h.r !== null);
          l.play({
            kind: "signature", key: f.key, element: f.element, from, to: squareRect(f.lands) ?? from,
            targets: hit.map((h) => h.r), power: hit.map((h) => h.p), killed: hit.map((h) => h.k), ends: hit.map((h) => h.e ?? h.r),
            spawned: rects(f.spawned), allies: rects(f.allies), aided: rects(f.aided), ahead: aheadOf(f.actor, f.dir), board,
            arriving: f.arriving, size: Math.min(from.w, from.h),
          });
          hardest = Math.max(hardest, sig.shake);
          break;
        }
        case "shieldHit": {
          const r = squareRect(f.at);
          if (!r) break;
          const a = f.from ? squareRect(f.from) : null;
          l.play({ kind: "shieldHit", rect: r, element: f.element, had: f.had, lost: f.lost, soaked: f.soaked, variant: f.variant,
            angle: a ? Math.atan2(r.y - a.y, r.x - a.x) : undefined });
          break;
        }
        case "impact":
        case "trapSprung": {
          const r = squareRect(f.at);
          // Spell damage the shields soaked did none: its shieldHit draws it.
          if (!r || (f.kind === "impact" && f.soaked)) break;
          const k = f.kind === "impact" ? f.strength * (boardWide ? 0.5 : 1) : 1.2;
          l.impact(r.x + r.w / 2, r.y + r.h / 2, f.element, k, f.kind === "impact" ? f.variant : undefined);
          hardest = Math.max(hardest, k);
          break;
        }
        case "drain": {
          const from = squareRect(f.from), to = squareRect(f.to);
          if (from && to) l.play({ kind: "drain", from, to, element: f.element, delay: f.delay });
          break;
        }
        case "move": {
          const from = squareRect(f.from), to = squareRect(f.to);
          if (from && to) l.play({ kind: "move", from, to, element: f.element });
          break;
        }
        case "wall": {
          const r = rowRect(f.row);
          if (r) l.play({ kind: "wall", rect: r, element: f.element, variant: f.variant });
          break;
        }
        case "pulse": {
          const r = rowRect(f.row);
          if (r) l.play({ kind: "pulse", rect: r, element: f.element });
          break;
        }
        case "field": {
          const r = boardRect();
          if (r) l.play({ kind: "field", rect: r, element: f.element, fog: f.fog });
          break;
        }
        default: {
          const r = squareRect(f.at);
          if (r) l.play({ ...f, rect: r } as Parameters<ImpactLayer["play"]>[0]);
        }
      }
    }
    // A short shake on the board itself, once however many squares were hit,
    // and only for a real blow. Web Animations, so it is a compositor-only
    // transform and cannot fight the board's own styles.
    const board = document.querySelector<HTMLElement>(".board");
    if (board && hardest >= 1 && shaking?.playState !== "running") {
      // A whole-board spell shakes the whole board harder and for longer.
      const a = 3 + hardest * (boardWide ? 3 : 2);
      shaking = board.animate(
        [
          { transform: "translate(0,0)" },
          { transform: `translate(${-a}px,${a * 0.5}px)` },
          { transform: `translate(${a * 0.8}px,${-a * 0.4}px)` },
          { transform: `translate(${-a * 0.4}px,${a * 0.2}px)` },
          { transform: "translate(0,0)" },
        ],
        { duration: boardWide ? 420 : 260, easing: "ease-out" },
      );
    }
  });
}

/** `viewer` is whose screen this is: an opponent's trap placement must never
 *  be drawn (spell-fx.ts). */
export function useSpellImpacts(game: GameState | null, inMatch: boolean, hold: boolean, viewer: PlayerId) {
  const prev = useRef<GameState | null>(null);
  const queued = useRef<SpellFx[]>([]);

  useEffect(() => {
    if (inMatch && effectsOn()) void loadLayer();
  }, [inMatch]);

  useEffect(() => {
    const before = prev.current;
    prev.current = game;
    // Re-baseline, never fire, outside a live match: the finished game object
    // survives into the lobby (see the opponent-flash effect in App.tsx), and
    // a diff taken against it there is against the last match.
    if (!game || !before || !inMatch || game.phase === "mulligan" || !effectsOn()) return;
    const fx = [
      ...spellEffects(before, game, viewer), ...trapsSprung(before, game), ...wallsCrossed(before, game),
      ...cardAttackEffects(before, game),
      ...roundEndEffects(before, game),
    ];
    if (fx.length === 0) return;
    if (hold) queued.current.push(...fx);
    else fire(fx);
  }, [game, inMatch, hold, viewer]);

  useEffect(() => {
    if (hold || queued.current.length === 0) return;
    const fx = queued.current;
    queued.current = [];
    fire(fx);
  }, [hold]);
}
