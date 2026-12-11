/** THE GUIDED WALKTHROUGH — a coach-mark that points at the real control.
 *
 *  The first-run guide used to be a card at the top of Home with the next step
 *  written on it. That is a fine checklist and a poor walkthrough: it told a new
 *  player what to do and left them to find the thing to do it with, on a screen
 *  with five tabs, a purse, a live band and a shop. "Open your free pack" is
 *  only useful next to the pack.
 *
 *  So this dims the screen, cuts a hole around the actual element, rings it, and
 *  puts the sentence beside it. The step still comes from `Onboarding.tsx` and is
 *  still DERIVED from the save, so this is a presentation layer over a model
 *  that already worked rather than a second source of truth about progress.
 *
 *  IT DOES NOT BLOCK INPUT. Every dim panel is `pointer-events: none`, so the
 *  player can tap anything on the screen at any time, including things the guide
 *  is not pointing at. That is deliberate: these are menus, where taking the
 *  controls would teach a different app than the one being used. (The one rail
 *  is the scripted first battle, TutorialRail.tsx.) What changes here is only that the
 *  instruction now has an address.
 *
 *  THE HOLE IS MEASURED, NOT GUESSED. Targets are marked with `data-guide="id"`
 *  in whichever component owns them, so the guide never encodes another file's
 *  layout — it asks the DOM where the thing currently is. A target that is not
 *  on screen (wrong tab, not rendered yet, renamed) degrades to a centred card
 *  with no spotlight, which is exactly the old behaviour and never a blank
 *  screen.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { TEACHER_ART, TEACHER_NAME } from "./shared";

/** A measured target: viewport coordinates, or null when we cannot find it. */
interface Hole {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** Breathing room around the target, in px. A ring drawn ON the element's edge
 *  reads as a border the element grew rather than as an annotation about it. */
const PAD = 8;

/** The step the player tucked away with ▾, by title. Local to the device, like
 *  every other UI preference; a missing or blocked store just means "not
 *  minimised", which is the old behaviour. */
const GUIDE_MIN_KEY = "we.guideMin";
function readGuideMin(): string | null {
  try { return localStorage.getItem(GUIDE_MIN_KEY); } catch { return null; }
}
function writeGuideMin(title: string | null): void {
  try {
    if (title) localStorage.setItem(GUIDE_MIN_KEY, title);
    else localStorage.removeItem(GUIDE_MIN_KEY);
  } catch { /* storage refused — the choice lasts until the overlay unmounts */ }
}
/** Steps already shown once in full this session. Module scope on purpose: the
 *  overlay remounts constantly, and this is what it must not forget. */
const READ_ONCE = new Set<string>();



/** IS SOMETHING MORE IMPORTANT ON SCREEN?
 *
 *  A surface marked `data-guide-suppress` owns the screen while it is up and the
 *  walkthrough gets out of the way. The pack reveal is the case this was written
 *  for: the step says "open your free pack", the player does, and the guide
 *  advanced to the NEXT step and planted its card on top of the card they had
 *  just pulled — covering both the art and the button to dismiss it.
 *
 *  Asked of the DOM rather than threaded through props, for the same reason the
 *  hole is: the guide already refuses to encode another component's layout, and
 *  a surface that wants the screen can say so where it is rendered instead of
 *  App having to learn about every modal in the app.
 */
function useSuppressed(): boolean {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const look = () => setHidden(!!document.querySelector("[data-guide-suppress]"));
    look();
    const mo = new MutationObserver(look);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);
  return hidden;
}

export function guideTarget(id: string): HTMLElement | null {
  if (typeof document === "undefined") return null;
  return document.querySelector<HTMLElement>(`[data-guide="${CSS.escape(id)}"]`);
}

/** Measure `id` now, and keep measuring it while it can move.
 *
 *  Everything that changes a rect fires here: scroll (capture-phase, so inner
 *  scrollers count too), resize, and the element's own size via ResizeObserver.
 *  There is also a short rAF poll on mount, because a step usually arrives at the
 *  same moment as the tab it points into — the target's first rect is measured
 *  mid-transition, and without a second look the hole sits where the element was
 *  passing through rather than where it came to rest.
 */
function useHole(id: string | null): Hole | null {
  const [hole, setHole] = useState<Hole | null>(null);
  const raf = useRef(0);

  useLayoutEffect(() => {
    if (!id) { setHole(null); return; }
    let alive = true;
    let settle = 0;

    const measure = () => {
      if (!alive) return;
      const el = guideTarget(id);
      if (!el) { setHole(null); return; }
      const r = el.getBoundingClientRect();
      // A zero-size rect is an element that is in the tree but not laid out —
      // display:none, or a tab mid-transition. Treat it as "not found" so the
      // guide shows its centred fallback instead of a spotlight on a dot.
      if (r.width < 1 || r.height < 1) { setHole(null); return; }
      setHole((prev) =>
        prev && prev.top === r.top && prev.left === r.left
          && prev.width === r.width && prev.height === r.height
          ? prev
          : { top: r.top, left: r.left, width: r.width, height: r.height });
    };

    measure();
    // ~600ms of settling, which covers a tab change and any CSS transition on
    // it. Cheap: one getBoundingClientRect a frame, and it stops on its own.
    const poll = () => {
      settle += 1;
      measure();
      if (settle < 36) raf.current = requestAnimationFrame(poll);
    };
    raf.current = requestAnimationFrame(poll);

    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    const el = guideTarget(id);
    if (ro && el) ro.observe(el);

    return () => {
      alive = false;
      cancelAnimationFrame(raf.current);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
      ro?.disconnect();
    };
  }, [id]);

  return hole;
}

export function GuideOverlay(props: {
  /** `data-guide` value to spotlight, or null for a centred card. */
  anchor: string | null;
  title: string;
  body: string;
  /** The button that DOES the thing — takes you there, never merely points. */
  cta: string;
  onCta: () => void;
  /** Hide the button while its target is ringed on screen. A core step's
   *  button only TAKES you to the control ("Take me to it", "Go to the map");
   *  once you are there the ringed control is the thing to press, and a second
   *  button beside it that does nothing reads as the one to tap. */
  ctaOffTargetOnly?: boolean;
  stepIndex: number;
  stepCount: number;
}) {
  const hole = useHole(props.anchor);
  const suppressed = useSuppressed();

  /** BRING THE TARGET SOMEWHERE THE CARD FITS.
   *
   *  The bubble goes below its target, or above when there is no room below.
   *  Both are correct and both can still land on top of something worth seeing:
   *  the Shop's pack button sits near the bottom of its panel, so the card went
   *  ABOVE it and covered the pack art and its "5 card booster pack" label — the
   *  product the step is telling you to open.
   *
   *  Scrolling the target to the MIDDLE fixes it at the cause rather than
   *  nudging the card around: from there the room below is real, the bubble
   *  takes the ordinary below-placement, and what is above the target stays
   *  visible. `useHole` already re-measures on scroll (capture phase), so the
   *  ring follows on its own.
   *
   *  IT HAS TO WAIT FOR THE TARGET TO EXIST. This used to look once, on a flat
   *  160ms timeout, and give up silently if the element was not there yet —
   *  which is precisely the case it was written for. A step that switches tab
   *  and points into the new one fires at the same render as the switch, and
   *  160ms is not reliably enough for the Shop to mount. The guide then drew its
   *  ring anyway (`useHole` polls for ~600ms and finds it eventually) while the
   *  scroll had already run and returned, so the symptom was a spotlight in the
   *  right place with the panel still at `scrollTop: 0` and the card sitting on
   *  the pack art — the exact bug this was supposed to have fixed.
   *
   *  So it waits for the HOLE rather than for a clock: `useHole` already owns
   *  "is the target on screen and laid out", and this is downstream of that
   *  answer. Recorded per anchor so it still happens once per step — a scroll
   *  that re-ran on its own result would fight the player.
   *
   *  `hole` is deliberately NOT a dependency: it changes on every re-measure,
   *  and the ref is what makes this once-per-step. `found` is the boolean of it.
   *  The ref holds the LAST anchor scrolled to, so a step the player comes back
   *  to scrolls again — which is right, they have moved the screen since. */
  const scrolledFor = useRef<string | null>(null);
  const found = !!hole;
  useEffect(() => {
    if (!props.anchor || suppressed || !found) return;
    if (scrolledFor.current === props.anchor) return;
    const el = guideTarget(props.anchor);
    if (!el) return;
    scrolledFor.current = props.anchor;
    el.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
  }, [props.anchor, suppressed, found]);

  /** MINIMISED, not skipped. The core steps deliberately cannot be skipped until
   *  the first pack and the first battle are done, and that rule is worth
   *  keeping — but "you may not dismiss this" and "this sits on top of the thing
   *  it is describing" are two different promises, and only the first one was
   *  intended. Collapsing leaves the step live, the pips visible and the CTA one
   *  tap away, while giving the screen back.
   *
   *  REMEMBERED (tester, 2026-12-10: "it pops back open on every screen"). The
   *  overlay unmounts under every modal, builder and pack reveal, and its state
   *  used to go with it, so a card the player had tucked away came back in full
   *  on the next screen — on the Arena, straight over the Start button. Now:
   *
   *    · the player's ▾ is stored per step and holds until they tap the pill;
   *    · a step shown once in full (its 9s on a screen it is not pointing at)
   *      opens as the pill on every later screen it is not pointing at — it has
   *      been read — and still opens in full where its ring is;
   *    · a NEW step has not been read yet, so it earns one full showing. */
  const userMin = readGuideMin() === props.title;
  const [choice, setChoice] = useState<boolean | null>(userMin ? true : null);
  useEffect(() => { setChoice(readGuideMin() === props.title ? true : null); }, [props.title]);
  const setMinimised = (v: boolean) => { setChoice(v); writeGuideMin(v ? props.title : null); };
  /** NOTHING TO POINT AT = NOTHING TO LINGER ON. With a ring on screen the card is
   *  the caption for it and stays. Without one it is a card over the bottom of a
   *  screen that has nothing to do with it, so it reads once and tucks itself
   *  into the pill — and stays tucked on later screens (`readOnce`). */
  const pointing = !!hole;
  const [, bump] = useState(0);
  const readOnce = READ_ONCE.has(props.title);
  const minimised = choice ?? (!pointing && readOnce);
  useEffect(() => {
    if (pointing || minimised) return;
    const t = window.setTimeout(() => { READ_ONCE.add(props.title); bump((n) => n + 1); }, 9000);
    return () => window.clearTimeout(t);
  }, [pointing, minimised, props.title]);
  /** KEEP THE SCREEN'S OWN BOTTOM CONTROLS CLEAR. The pill and the unanchored
   *  card both dock above the nav — which is exactly where the Arena keeps its
   *  Start button. `--guide-clear` is how tall the docked part is; `.ar-foot`
   *  pads by it, so the button rides above the pill instead of under it. */
  const [mini, setMini] = useState<HTMLElement | null>(null);
  const [bubble, setBubble] = useState<HTMLDivElement | null>(null);
  const docked: HTMLElement | null = minimised ? mini : !pointing ? bubble : null;
  useEffect(() => {
    const root = document.documentElement;
    if (!docked || suppressed) { root.style.removeProperty("--guide-clear"); return; }
    const set = () => root.style.setProperty("--guide-clear", `${Math.ceil(docked.getBoundingClientRect().height) + 14}px`);
    set();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(set) : null;
    ro?.observe(docked);
    return () => { ro?.disconnect(); root.style.removeProperty("--guide-clear"); };
  }, [docked, suppressed]);
  const [above, setAbove] = useState(false);

  // Below the target if it fits, above it if it does not. Measured against the
  // bubble's real height rather than an assumed one, because these bodies are
  // two lines on a phone and one on a desktop.
  useEffect(() => {
    if (!hole || !bubble) { setAbove(false); return; }
    const h = bubble.getBoundingClientRect().height;
    const roomBelow = window.innerHeight - (hole.top + hole.height + PAD);
    setAbove(roomBelow < h + 24 && hole.top > h + 24);
  }, [hole, bubble]);

  const ring = hole
    ? {
      top: hole.top - PAD,
      left: hole.left - PAD,
      width: hole.width + PAD * 2,
      height: hole.height + PAD * 2,
    }
    : null;

  // A surface that owns the screen has said so. Hooks all ran first, so this
  // early return cannot change their order between renders.
  if (suppressed) return null;

  if (minimised) {
    return (
      <div className="gd-wrap" role="dialog" aria-label="Getting started">
        <button ref={setMini} className="gd-mini" onClick={() => setMinimised(false)}
          title="Show the walkthrough again">
          <img src={TEACHER_ART} alt="" draggable={false}
            onError={(e) => { e.currentTarget.style.display = "none"; }} />
          <b>{props.title}</b>
          <i aria-hidden="true">▲</i>
        </button>
      </div>
    );
  }

  return (
    <div className="gd-wrap" role="dialog" aria-label="Getting started" aria-live="polite">
      {/* FOUR PANELS, NOT A MASK. An SVG mask or a giant box-shadow would dim
          just as well, but both cover the hole with a transparent surface that
          still eats the tap. Four rectangles leave the target genuinely
          uncovered — and every one of them is pointer-events:none anyway, so
          the rest of the screen stays live too. */}
      {ring ? (
        <>
          <div className="gd-dim" style={{ top: 0, left: 0, right: 0, height: Math.max(0, ring.top) }} />
          <div className="gd-dim" style={{ top: ring.top, left: 0, width: Math.max(0, ring.left), height: ring.height }} />
          <div className="gd-dim" style={{ top: ring.top, left: ring.left + ring.width, right: 0, height: ring.height }} />
          <div className="gd-dim" style={{ top: ring.top + ring.height, left: 0, right: 0, bottom: 0 }} />
          <div className="gd-ring" style={{ top: ring.top, left: ring.left, width: ring.width, height: ring.height }} />
        </>
      ) : (
        <div className="gd-dim gd-dim-all" />
      )}

      <div
        ref={setBubble}
        className={`gd-tip ${ring ? (above ? "gd-above" : "gd-below") : "gd-mid"}`}
        style={ring
          ? {
            top: above ? undefined : ring.top + ring.height + 12,
            bottom: above ? window.innerHeight - ring.top + 12 : undefined,
            // Centred on the target, then clamped so it never leaves the
            // viewport on a phone where the target is near an edge.
            left: Math.max(12, Math.min(window.innerWidth - 12 - 320, ring.left + ring.width / 2 - 160)),
          }
          : undefined}
      >
        <div className="gd-head">
          <img className="gd-face" src={TEACHER_ART} alt="" draggable={false}
            onError={(e) => { e.currentTarget.style.display = "none"; }} />
          <span className="gd-who">
            <b>{TEACHER_NAME}</b>
            <i>your first card</i>
          </span>
          <button className="gd-min" onClick={() => setMinimised(true)}
            title="Tuck this away — it stays on this step" aria-label="Minimise">▾</button>
          <span className="gd-pips" aria-label={`Step ${props.stepIndex + 1} of ${props.stepCount}`}>
            {Array.from({ length: props.stepCount }, (_, n) => (
              <i key={n} className={n < props.stepIndex ? "done" : n === props.stepIndex ? "on" : ""} aria-hidden="true" />
            ))}
          </span>
        </div>
        <div className="gd-title">{props.title}</div>
        <p className="gd-body">{props.body}</p>
        <div className="gd-actions">
          {!(props.ctaOffTargetOnly && ring) && (
            <button className="lockin gd-go" onClick={props.onCta}>{props.cta}</button>
          )}
        </div>
      </div>
    </div>
  );
}
