// EVERY SIGNATURE DRAWS WHAT THE GAME HANDS IT. Each signature was drawn in a
// lab against hand-made moments; this casts every mythic's and legendary's
// Special — and every epic's, and every rare's Talent — through the real engine
// (cast-signature.ts: a crowded 5x5 board, one with a kill, one with the way
// ahead clear, from either seat), reads the step the way the game does
// (spell-fx), and runs the signature's delivery and landing to the end against
// stand-in tools. Nothing may throw, and no geometry or alpha may be NaN. The
// layer drops an effect that throws (impact-layer `dropped`), so a bug here
// would show in play only as a move that silently does not happen. Bosses fire
// on their own clock rather than as a cast, and are left out.
import { describe, expect, it } from "vitest";
import { CARDS, TOKENS, getDef } from "../../data/cards";
import { SIGNATURES } from "../../ui/vfx/signatures";
import type { FxTools } from "../../ui/vfx/looks/types";
import type { PlayerId } from "../types";
import { boardRects, castMove, momentsOf, type Layout } from "./cast-signature";

type DrawFn = (g: unknown, t: number, dt: number) => void;

const DT = 1 / 60;

/** Where in a signature a bad number came from: the first stack frame in it. */
const site = () => (new Error().stack ?? "").split(/\n/).find((l) => l.includes("signatures"))?.trim() ?? "?";

/** Every number reachable in `v` (a few levels deep) must be finite. */
function finite(v: unknown, label: string, errs: string[], depth = 0) {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) errs.push(`${label} = ${v} ${site()}`);
  } else if (v && typeof v === "object" && depth < 3) {
    for (const x of Object.values(v)) finite(x, label, errs, depth + 1);
  }
}

/** A Graphics stand-in: any method chains, and checks its arguments. */
function graphics(errs: string[]) {
  const g: unknown = new Proxy({} as Record<string | symbol, unknown>, {
    get: (store, k) => (k in store ? store[k] : k === "then" ? undefined : (...args: unknown[]) => {
      finite(args, `g.${String(k)}()`, errs);
      return g;
    }),
    set: (store, k, v) => {
      finite(v, `g.${String(k)}`, errs);
      store[k] = v;
      return true;
    },
  });
  return g;
}

/** The tools a signature draws with, recording what it schedules. */
class Stage {
  errs: string[] = [];
  now = 0;
  draws: { start: number; end: number; fn: DrawFn }[] = [];
  laters: { at: number; fn: () => void }[] = [];

  tools(element: string): FxTools {
    const check = (name: string) => (...args: unknown[]) => finite(args, `t.${name}()`, this.errs);
    return {
      element, quality: 1,
      style: { palette: [0xffffff], gravity: 0, drag: 0.5, size: [4, 1], speed: [10, 20], life: [0.3, 0.6] },
      emit: check("emit"), spark: check("spark"), shot: check("shot"), glow: check("glow"), ring: check("ring"),
      band: check("band"), charge: check("charge"), flash: check("flash"), arcCut: check("arcCut"),
      rakes: check("rakes"), bolt: check("bolt"), arcs: check("arcs"), rays: check("rays"),
      later: (seconds: number, fn: () => void) => {
        finite(seconds, "t.later()", this.errs);
        this.laters.push({ at: this.now + seconds, fn });
      },
      draw: (seconds: number, fn: DrawFn, opts?: { delay?: number }) => {
        finite([seconds, opts], "t.draw()", this.errs);
        const start = this.now + (opts?.delay ?? 0);
        this.draws.push({ start, end: start + seconds, fn });
      },
    } as unknown as FxTools;
  }

  /** Plays everything scheduled for `span` s at 60Hz, the way the layer does. */
  play(span: number) {
    const stop = this.now + span;
    for (; this.now <= stop; this.now += DT) {
      for (const l of this.laters.filter((x) => x.at <= this.now)) {
        this.laters.splice(this.laters.indexOf(l), 1);
        this.guard("later", l.fn);
      }
      for (const d of this.draws) {
        if (this.now < d.start || this.now > d.end + DT) continue;
        const t = Math.min(1, (this.now - d.start) / Math.max(1e-6, d.end - d.start));
        if (!this.guard("draw", () => d.fn(graphics(this.errs), t, DT))) d.end = -1;
      }
    }
  }

  guard(what: string, fn: () => void): boolean {
    try {
      fn();
      return true;
    } catch (e) {
      this.errs.push(`${what} threw: ${(e as Error).message} ${(e as Error).stack?.split(/\n/)[1]?.trim() ?? ""}`);
      return false;
    }
  }
}

/** Casts `id`, plays its signature to the end, and says what went wrong. */
function play(id: string, layout: Layout, seat: PlayerId): string[] {
  const where = `${id} (${layout}, ${seat})`;
  const step = castMove(id, layout, seat);
  // Where the way ahead is clear, some moves have nobody to land on.
  if (layout === "open" && (step === "No valid target" || step === "No opponent in the row ahead")) return [];
  if (typeof step === "string") return [`${where}: could not cast (${step})`];
  // P2's cast is seen from P2's side, where the board is turned about.
  const seen = momentsOf(step.before, step.after, boardRects(80, 6, 20, seat === "P2"));
  if (!seen) return [`${where}: its move played no signature`];
  if (seen.sig.key !== id) return [`${where}: played ${seen.sig.key}'s signature`];
  const move = SIGNATURES[id], stage = new Stage(), t = stage.tools(seen.sig.element);
  if (seen.deliver && move.deliver) {
    const m = seen.deliver;
    stage.guard("deliver", () => move.deliver!(t, m, 0.45));
    stage.play(0.45);
  }
  const landed = stage.now;
  stage.guard("land", () => move.land(t, seen.land));
  stage.play(2.5);
  const errs = [...new Set(stage.errs)].slice(0, 3).map((e) => `${where}: ${e}`);
  // An epic's or a Talent's is over soon after the game stops waiting for it.
  const last = Math.max(...stage.draws.map((d) => d.end)) - landed, short = SHORT.has(getDef(id).rarity);
  if (short && last > (move.settle ?? 1.2) + 0.3) errs.push(`${where}: still drawing ${last.toFixed(2)}s after it landed`);
  // Without its own way there, the layer throws the element's plain shot first.
  if (short && seen.deliver && !move.deliver) errs.push(`${where}: reaches somebody, and has no delivery`);
  if (!stage.draws.some((d) => d.end > landed)) errs.push(`${where}: its landing draws nothing`);
  return errs;
}
const SHORT = new Set<string | undefined>(["epic", "rare"]);

describe("every signature draws what a real cast hands it", () => {
  const signed = [...CARDS, ...TOKENS].filter((c) => SIGNATURES[c.id] && !c.boss);

  it("casts each mythic's and legendary's Special and plays its signature cleanly to the end", () => {
    const ids = signed.filter((c) => !SHORT.has(c.rarity)).map((c) => c.id);
    expect(ids.length).toBeGreaterThan(80);
    expect(ids.flatMap((id) => [...play(id, "crowd", "P1"), ...play(id, "kill", "P1")])).toEqual([]);
  }, 120_000);

  // An element to a test: a failure names it, and they are drawn an element
  // at a time.
  const small = signed.filter((c) => SHORT.has(c.rarity));
  it.each([...new Set(small.map((c) => c.element))])("casts each %s epic's Special and rare's Talent, from either seat", (el) => {
    const ids = small.filter((c) => c.element === el).map((c) => c.id);
    expect(ids.flatMap((id) => [...play(id, "crowd", "P1"), ...play(id, "kill", "P2"), ...play(id, "open", "P1")])).toEqual([]);
  }, 120_000);
});
