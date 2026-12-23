/** THE FORCED-PLAY OVERLAY for the first battle (beats in ui/tutorial.ts).
 *
 *  Everything is dimmed and swallows taps except a hole over the one thing to
 *  tap, which pulses. One large instruction says what to do with it, and an
 *  optional small line under it says why. While the player cannot act (the
 *  enemy's turn, the board resolving) the whole screen is held and the line
 *  says what is happening instead.
 *
 *  The target is found in the DOM by what the match already renders — a hand
 *  card's `data-def`, a square's `data-pos`, the Pass button, an action-ring
 *  verb's `data-verb` — and re-measured every frame, because the hand fans, the
 *  board animates and the action ring moves with the acting card.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Beat, TutorialDef, TutTarget } from "./tutorial";
import { Celebration } from "./Celebration";
import { placeBanner, type Keep } from "./tut-place";

type Rect = { x: number; y: number; w: number; h: number };

/** What the line should not sit on, and how much each one matters. A square
 *  with a card on it counts as a square AND an occupied square (and an enemy
 *  Home square counts again) — the weights add. */
const KEEP_CLEAR: readonly [string, number][] = [
  [".hand", 5],
  [".log-rail", 5],
  [".wheel-verb", 6],
  [".controls", 3],
  [".board .slot.row-opp", 3],
  [".queue-rail", 2],
  [".board .slot[data-pos]", 1.5],
  [".phase-ribbon", 1],
];

function keepClear(): Keep[] {
  const out: Keep[] = [];
  const add = (el: Element, weight: number) => {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) out.push({ box: { x: r.left, y: r.top, w: r.width, h: r.height }, weight });
  };
  for (const [sel, weight] of KEEP_CLEAR) {
    for (const el of Array.from(document.querySelectorAll(sel))) add(el, weight);
  }
  // A card on the board. Not `:has()` — a selector an older browser cannot
  // parse makes querySelectorAll THROW, and this runs four times a second.
  for (const el of Array.from(document.querySelectorAll(".board .slot[data-pos]"))) {
    if (el.querySelector(":scope > .token")) add(el, 6);
  }
  return out;
}

function selectorFor(t: TutTarget): string {
  switch (t.kind) {
    case "hand": return `.hand .hcard[data-def="${t.defId}"]`;
    case "slot": return `.board [data-pos="${t.row},${t.col}"]`;
    case "pass": return ".pass-btn";
    case "verb": return `.wheel-verb[data-verb="${t.verb}"]`;
    case "spellbook": return ".spellbook-toggle";
    case "spell": return `.spellchip[data-spell="${t.spellId}"]:not(.used)`;
  }
}

const PAD = 6;

/** The first element matching `sel` that is actually on screen and enabled.
 *  Several can match: the spellbook is mounted in the desktop rail and in the
 *  phone's action panel at once, one of them hidden by CSS. */
function visibleRect(sel: string): Rect | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || (el as HTMLButtonElement).disabled) continue;
    return { x: r.left - PAD, y: r.top - PAD, w: r.width + PAD * 2, h: r.height + PAD * 2 };
  }
  return null;
}

/** Where the target is right now, padded a little — or, while it is not on
 *  screen, where the beat's `pre` target is (`usedPre`). Null while neither
 *  is (the ring has not opened yet, the hand is still dealing). */
function useTargetRect(beat: Beat | null): { rect: Rect | null; usedPre: boolean } {
  const [found, setFound] = useState<{ rect: Rect | null; usedPre: boolean }>({ rect: null, usedPre: false });
  useLayoutEffect(() => {
    if (!beat) { setFound({ rect: null, usedPre: false }); return; }
    const main = selectorFor(beat.target);
    const pre = beat.pre ? selectorFor(beat.pre.target) : null;
    let raf = 0;
    let last = "";
    const tick = () => {
      let rect = visibleRect(main);
      let usedPre = false;
      if (!rect && pre) { rect = visibleRect(pre); usedPre = !!rect; }
      const key = rect ? `${usedPre}:${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.w)},${Math.round(rect.h)}` : "none";
      if (key !== last) { last = key; setFound({ rect, usedPre }); }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [beat]);
  return found;
}

export function TutorialRail(props: {
  beat: Beat | null;
  /** May the player act on `beat` right now? */
  actionable: boolean;
  onSkip: () => void;
}) {
  const { beat, actionable } = props;
  const { rect, usedPre } = useTargetRect(beat && actionable ? beat : null);
  const [askSkip, setAskSkip] = useState(false);
  useEffect(() => setAskSkip(false), [beat?.id]);

  const live = !!(beat && actionable && rect);
  const skipRow = (
    <div className="tut-skip">
      {askSkip ? (
        <>
          <em>Skip the tutorial?</em>
          <button className="ghost sm" onClick={props.onSkip}>Skip</button>
          <button className="ghost sm" onClick={() => setAskSkip(false)}>Keep going</button>
        </>
      ) : (
        <button className="tut-skip-link" onClick={() => setAskSkip(true)}>Skip tutorial</button>
      )}
    </div>
  );
  // The `pre` step speaks for itself while its target is the one on screen.
  const say = beat && usedPre && beat.pre ? beat.pre : beat;
  const big = beat ? (actionable ? say!.big : beat.wait ?? "Watch the board.") : "";
  const small = beat && actionable ? say!.small : undefined;
  // WHERE THE LINE SITS: wherever it covers least (see `tut-place.ts` for the
  // two fixed rules that were each wrong on a phone). Re-placed on a short
  // interval as well as per beat, because enemy cards walk under it while the
  // player waits.
  const sayRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<number | null>(null);
  const [top, setTop] = useState<number | null>(null);
  const rectKey = live ? `${Math.round(rect!.x)},${Math.round(rect!.y)},${Math.round(rect!.w)},${Math.round(rect!.h)}` : "none";
  useLayoutEffect(() => {
    const place = () => {
      const el = sayRef.current;
      if (!el) return;
      const b = el.getBoundingClientRect();
      const viewH = window.innerHeight;
      const target = live ? rect : null;
      const next = placeBanner({
        x: b.left, w: b.width, h: b.height, viewH,
        keep: keepClear(),
        target,
        anchorY: target ? target.y + target.h / 2 : topRef.current != null ? topRef.current + b.height / 2 : viewH / 2,
      });
      if (next !== topRef.current) { topRef.current = next; setTop(next); }
    };
    place();
    const id = window.setInterval(place, 250);
    window.addEventListener("resize", place);
    return () => { window.clearInterval(id); window.removeEventListener("resize", place); };
    // `rect` is read through `rectKey`; re-placing on every new object would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rectKey, live, big, small, askSkip]);
  const at: CSSProperties = top == null ? { visibility: "hidden" } : { top, bottom: "auto" };

  return (
    <div className={`tut-rail${live ? " live" : " hold"}`} aria-live="polite">
      {live ? (
        <>
          <div className="tut-dim" style={{ left: 0, top: 0, width: "100%", height: Math.max(0, rect!.y) }} />
          <div className="tut-dim" style={{ left: 0, top: rect!.y + rect!.h, width: "100%", bottom: 0 }} />
          <div className="tut-dim" style={{ left: 0, top: rect!.y, width: Math.max(0, rect!.x), height: rect!.h }} />
          <div className="tut-dim" style={{ left: rect!.x + rect!.w, top: rect!.y, right: 0, height: rect!.h }} />
          <div className="tut-ring" style={{ left: rect!.x, top: rect!.y, width: rect!.w, height: rect!.h }} aria-hidden="true" />
        </>
      ) : (
        <div className="tut-dim tut-hold" />
      )}

      {/* THE WAY OUT RIDES WITH THE SENTENCE. It used to be a pill fixed to the top
          right corner, which is exactly where the phase ribbon's "PRIORITY ● YOU"
          lives — so it sat on top of it, cropping the one piece of match chrome a
          new player will need next. Inside the banner it can never overlap
          anything, because the banner is already placed clear of what it points
          at. Quiet on purpose: the lesson is meant to be finished. */}
      {big ? (
        <div ref={sayRef} className="tut-say" style={at} role="status">
          <b>{big}</b>
          {small && <span>{small}</span>}
          {skipRow}
        </div>
      ) : (
        <div className="tut-rail-skip">{skipRow}</div>
      )}
    </div>
  );
}

/** The result of a scripted battle, in place of the ordinary win screen. */
export function TutorialDone(props: { def: TutorialDef; firstRun: boolean; onContinue: () => void }) {
  const { result } = props.def;
  return (
    <div className="overlay on-top">
      <Celebration kind="win" />
      <div className="modal tut-done">
        <div className="win-title win">VICTORY</div>
        <p className="tut-done-lead">{result.lead}</p>
        <ul className="tut-done-list">
          {result.bullets.map((b) => <li key={b}>{b}</li>)}
        </ul>
        <button className="lockin" onClick={props.onContinue}>
          {props.firstRun ? "Open your free pack" : "Back to the Training Ground"}
        </button>
      </div>
    </div>
  );
}

/** THE FIRST THING A NEW PLAYER SEES: the title and one button. Everything else
 *  (Home, the story, the shop) waits until they have played. The small link is
 *  for someone who has played before. */
export function FirstRun(props: { onPlay: () => void; onSkip: () => void }) {
  return (
    <div className="first-run">
      {/* The name in type holds the picture's place until it lands, so on slow
          data the boot splash hands over to a title and not to a black hole. */}
      <div className="first-run-art">
        <span aria-hidden="true">War Element</span>
        <img src="/title.webp" alt="War Element" draggable={false} fetchPriority="high" />
      </div>
      <div className="first-run-go">
        <button className="lockin first-run-play" onClick={props.onPlay}>Play</button>
        <button className="first-run-skip" onClick={props.onSkip}>I've played before. Skip the tutorial.</button>
      </div>
    </div>
  );
}
