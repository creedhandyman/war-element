/** THE EFFECTS LAYER — a WebGL canvas over the board, drawing spell impacts.
 *
 *  A PROTOTYPE, and deliberately a narrow one: it answers "can this game have
 *  real VFX without leaving the web?" with one effect done properly — the hit
 *  when a spell's damage lands — rather than a sketch of many.
 *
 *  THE DIVISION OF LABOUR is the whole design. React and the DOM stay the
 *  source of truth for the board: every card, number and tap target is exactly
 *  what it was. This layer only DRAWS, over the top, with `pointer-events:
 *  none`, and knows nothing about the game — it is handed a screen point, an
 *  element and a strength. Delete it and the game is unchanged.
 *
 *  WHY PIXI and not CSS: what a DOM element cannot do cheaply is be one of a
 *  thousand. Particles are the canonical case — every spark as a <div> is a
 *  layout box, a style recalc and a compositor layer. Here they are one draw
 *  call: a ParticleContainer batches every spark into a single buffer with
 *  additive blending, which is also what makes them glow where they overlap.
 *
 *  COST WHEN IDLE IS ZERO. The ticker only runs while something is alive and
 *  stops on the frame the last spark dies, so between spells there is no
 *  render loop at all — and what is on screen is an empty 2D canvas (`present`),
 *  or on desktop a hidden one (see `wake`). The module itself is a lazy chunk (see
 *  use-spell-impacts.ts): a player who never sees a spell hit never downloads
 *  Pixi. */
import { Application, Container, Graphics, Matrix, Particle, ParticleContainer, Sprite, Texture, UPDATE_PRIORITY } from "pixi.js";
import type { Element, StatusKind } from "../../engine";
import { LOOKS, lookFor } from "./looks";
import { platePoint } from "./looks/base";
import { drawDrain, drawTick, type TickArgs } from "./ticks";
import { drawShieldHit } from "./shield-hit";
import { SIGNATURES } from "./signatures";
import type { SigMoment } from "./signatures/types";
import type { Emit, FxTools, LookVariant, Pt, Shot, SparkStyle } from "./looks/types";
import { layerResolution, type SignatureMeta } from "./worker-protocol";

/** A screen rectangle, CSS px — a square, a row, the board. */
export interface Rect { x: number; y: number; w: number; h: number }

/** Everything a spell can look like, in screen space. The game-side mapping
 *  (which change means which effect) lives in spell-fx.ts; this is only how
 *  each one is drawn. */
export type LayerFx =
  | { kind: "heal"; rect: Rect; element: Element; strength: number }
  | { kind: "shield"; rect: Rect; element: Element; variant?: LookVariant }
  | { kind: "status"; rect: Rect; status: StatusKind; element: Element }
  | { kind: "buff" | "debuff"; rect: Rect; element: Element }
  | { kind: "move"; from: Rect; to: Rect; element: Element }
  | { kind: "wall"; rect: Rect; element: Element; variant?: LookVariant }
  /** A card crossing an enemy wall and paying for it, in the wall's look. */
  | { kind: "wallBite"; rect: Rect; element: Element; variant?: LookVariant }
  | { kind: "field"; rect: Rect; element: Element; fog?: boolean }
  | { kind: "trapSet"; rect: Rect; element: Element }
  | { kind: "pulse"; rect: Rect; element: Element }
  /** A whole-board spell's set piece, in two halves: INCOMING plays for
   *  exactly `seconds` before the spell lands, FINALE with the landing. The
   *  targets are the cards it reaches; `fromTop` is which edge the caster's
   *  side is on, for anything that should come from them. */
  | { kind: "boardIncoming"; rect: Rect; element: Element; targets: Rect[]; fromTop: boolean; seconds: number; strength: number; status?: StatusKind }
  | { kind: "boardFinale"; rect: Rect; element: Element; targets: Rect[]; fromTop: boolean; strength: number; status?: StatusKind }
  /** A card's attack being DELIVERED — the wind-up and the throw, or the
   *  swing — for exactly `seconds`, so it arrives as the turn lands. */
  | { kind: "attack"; from: Rect; targets: Rect[]; element: Element; melee: boolean; special: boolean; seconds: number;
      /** A RANGER's shot: the element's own projectile, pressed long and thin
       *  across its flight (`squished`) so it reads as an arrow, apart from a
       *  Mage's. */
      arrow?: boolean;
      /** Each target's shot size, aligned with `targets` — its damage as a
       *  scale (spell-fx.ts `shotPower`). */
      power?: number[];
      /** A summon striking as it lands: `from` is its square, still empty — the
       *  element gathers THERE, and a melee card pounces the whole way. */
      arriving?: boolean; variant?: LookVariant;
      /** Targets whose shields took all of it, aligned with `targets`: the shot
       *  is stopped on the shield plate in front of them (`platePoint`). */
      soaked?: boolean[];
      /** A MYTHIC's Special (signatures/): its card id, whose own delivery
       *  plays instead of the element's — with where it ends the step (`to`,
       *  a charge or a dive), which way is ahead for it, and the board. */
      signature?: string; to?: Rect; ahead?: Pt; board?: Rect }
  /** A summon that struck, materialising on its square as the hits land. */
  | { kind: "arrive"; rect: Rect; element: Element; variant?: LookVariant }
  /** A MYTHIC's signature move landing (signatures/), keyed by card id. */
  | ({ kind: "signature"; key: string; element: Element } & SigMoment)
  /** A card's shields knocked off: the plate that took the blow, facing along
   *  `angle` (the line of attack) — none for a spell, which lights all of it.
   *  A soaked blow splashes off it in `element` (or an icy card's ice). See
   *  shield-hit.ts. */
  | { kind: "shieldHit"; rect: Rect; element: Element; had: number; lost: number; soaked: boolean; angle?: number; variant?: LookVariant }
  /** A melee card's blow landing: a cut across `angle`, the line of attack. */
  | { kind: "slash"; rect: Rect; element: Element; strength: number; special: boolean; angle: number; variant?: LookVariant;
      /** The blow's size, from its damage (spell-fx.ts `shotPower`). */
      power?: number }
  /** The end of the round on one card, after `delay` (see ticks.ts). */
  | ({ kind: "tick"; rect: Rect; element: Element; delay: number } & TickArgs)
  /** Creeping Dark: life carried from `from` to the DUSK card at `to`. */
  | { kind: "drain"; from: Rect; to: Rect; element: Element; delay: number };

export interface ImpactLayer {
  /** A spell's damage landing at a screen point (CSS px). `strength` ~0.7-2.2,
   *  scaled from the damage dealt: a 2-point chip and a 12-point nuke should
   *  not look the same. */
  impact(x: number, y: number, element: Element, strength?: number, variant?: LookVariant): void;
  /** Every other spell effect. */
  play(fx: LayerFx): void;
  /** Sparks alive right now — the lab's HUD reads it. */
  readonly live: number;
  /** Detail right now, QUALITY_FLOOR-1: it falls while frames run long and
   *  recovers when they don't (see `adapt`). */
  readonly quality: number;
  /** Smoothed frames per second, while the ticker is running. */
  fps(): number;
  /** Hard ceiling on live sparks. A burst that would exceed it is thinned, not
   *  skipped, so a busy AoE still reads as a hit on every square. */
  setCap(n: number): void;
  /** The signature drawn for a card id, if there is one (signatures/): how
   *  hard its landing shakes the board, whether a melee card still lunges in
   *  its delivery, and how long the landing plays. Null plays the element's
   *  look. */
  signature(key: string): SignatureMeta | null;
  /** The viewport changed, CSS px. A layer on the page follows the window by
   *  itself; one drawing from a worker is told (see vfx-worker.ts). */
  resize?(width: number, height: number): void;
  destroy(): void;
}

/** Where the layer draws when it is NOT on the page's own thread.
 *
 *  A worker holds an OffscreenCanvas handed over by the page (worker-layer.ts)
 *  and cannot see the window, so the page states the size and the pixel
 *  density, and does the showing and hiding — the canvas element is the
 *  page's. Absent, the layer makes its own canvas on the page, as it always
 *  has. Nothing about WHAT is drawn differs between the two. */
export interface LayerHost {
  canvas: OffscreenCanvas;
  width: number;
  height: number;
  resolution: number;
  /** Show the canvas (it has drawn a frame) or hide it (it is idle). */
  setVisible(visible: boolean): void;
}

/** Everything that differs between elements. One particle system; eight
 *  personalities, from these knobs rather than eight code paths. */
interface Style {
  /** Hot core -> outer colour -> cooling. A spark walks this list as it ages,
   *  which is what makes a burst read as heat rather than as confetti. */
  palette: number[];
  sparks: number;          // per unit of strength
  speed: [number, number]; // px/s at birth
  gravity: number;         // px/s², + falls, - rises
  drag: number;            // fraction of velocity kept per second
  life: [number, number];  // seconds
  size: [number, number];  // px at birth -> px at death
  streak: boolean;         // stretch along velocity (fast sparks) vs round (embers, petals)
  swirl?: number;          // tangential push, px/s² — GALE's spiral
  implode?: boolean;       // DUSK: draws in, THEN bursts
  arcs?: number;           // BOLT: jagged lightning branches
  rays?: number;           // DAWN: long radiant spokes
  embers?: number;         // slow second wave per unit strength
  /** The flash's size against the standard (1). PYRO's is smaller: its fire
   *  bloom (looks/pyro.ts) carries the hit, and two full flashes on a
   *  Special's targets whited out the cards being read. */
  flash?: number;
  /** False = no expanding rings on a hit. GALE's: ring + glare is the shape
   *  of a SPLASH, which made a wind hit read as AQUA's water. */
  rings?: boolean;
}

const STYLES: Record<Element, Style> = {
  // Round, rising and amber-hot, not white streaks: a PYRO hit is a burst of
  // fire, not fireworks — its bloom of flame (looks/pyro.ts) sits on top.
  PYRO: { palette: [0xffe0a0, 0xffb040, 0xff6a2a, 0xc2261a], sparks: 90, speed: [140, 420],
          gravity: -320, drag: 0.1, life: [0.35, 0.8], size: [15, 4], streak: false, embers: 70, flash: 0.5 },
  AQUA: { palette: [0xf0fbff, 0x9fe3ff, 0x4d94e8, 0x1f4fa8], sparks: 150, speed: [180, 520],
          gravity: 900, drag: 0.25, life: [0.4, 0.9], size: [14, 5], streak: false },
  BOLT: { palette: [0xffffff, 0xe3d8ff, 0x9575ff, 0x5b3bd6], sparks: 130, speed: [420, 980],
          gravity: 0, drag: 0.02, life: [0.15, 0.4], size: [12, 2], streak: true, arcs: 6 },
  LEAF: { palette: [0xf4ffe6, 0xb6f27a, 0x4caf6d, 0x2c7a45], sparks: 110, speed: [120, 380],
          gravity: 120, drag: 0.3, life: [0.6, 1.3], size: [15, 8], streak: false, swirl: 140 },
  // Air, not water: lighter sky-cerulean (AQUA is royal-to-navy), thin fast
  // streaks bent round by the swirl, a small flash and NO rings — the vortex
  // in looks/gale.ts impactAccent is the hit.
  GALE: { palette: [0xf2fffe, 0xb8f4ff, 0x22c4f0, 0x16a2d0], sparks: 90, speed: [220, 560],
          gravity: -40, drag: 0.2, life: [0.35, 0.8], size: [8, 2], streak: true, swirl: 1300, flash: 0.35, rings: false },
  // Grit, not glow: the solid chunks and dust of BORE's look (looks/bore.ts)
  // carry the hit, and big pale blobs over them read as light, not stone.
  BORE: { palette: [0xe8cfa8, 0xd9b48a, 0xa1887f, 0x5d4a40], sparks: 60, speed: [160, 440],
          gravity: 1400, drag: 0.4, life: [0.4, 0.8], size: [11, 5], streak: false, flash: 0.45 },
  DAWN: { palette: [0xffffff, 0xfff1b3, 0xffd54f, 0xe0a41c], sparks: 140, speed: [200, 560],
          gravity: -60, drag: 0.1, life: [0.4, 1.0], size: [14, 3], streak: true, rays: 12 },
  DUSK: { palette: [0xf3e8ff, 0xc9a6ff, 0x7b4fb0, 0x3a1f5c], sparks: 150, speed: [200, 560],
          gravity: 0, drag: 0.12, life: [0.4, 0.95], size: [15, 4], streak: true, implode: true },
  VOID: { palette: [0xffffff, 0xe3e7f1, 0xc2c8d8, 0x6b7285], sparks: 150, speed: [200, 600],
          gravity: 0, drag: 0.1, life: [0.35, 0.85], size: [14, 3], streak: true, implode: true },
};

/** An icy AQUA card's hit (see looks/aqua-ice.ts): splinters that fly and
 *  fall — ice shatters where water splashes. The six-point read is the
 *  look's snowflake; long light-rays here whited out the board on a Special
 *  landing twice. The flash takes water's pale blue, not white, for the same
 *  reason. */
const ICE_STYLE: Style = { palette: [0xffffff, 0x9fe3ff, 0x6ec3ff, 0x4d94e8], sparks: 100, speed: [180, 460],
  gravity: 420, drag: 0.2, life: [0.3, 0.7], size: [12, 3], streak: true };

interface Spark {
  p: Particle;
  vx: number; vy: number;
  ox: number; oy: number; // birth point, for swirl
  age: number; life: number;
  s0: number; s1: number;
  style: Style;
}

/** A short-lived drawn thing: flash, shockwave, lightning, rays. `tick`
 *  returns false when it is finished, and the layer disposes of it. */
interface Burst {
  node?: Container;
  age: number;
  delay: number;
  tick(t: number, dt: number): boolean;
}

const TEX = 64; // the dot texture's side, px — every scale below is size / TEX

/** A 2D canvas to paint a texture on: the page's own kind, or an
 *  OffscreenCanvas inside a worker, which has no document. Same drawing, same
 *  pixels. */
function textureCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}

/** The least detail adaptive quality will shed to (see `adapt`). */
const QUALITY_FLOOR = 0.35;

function dotTexture(): Texture {
  // White, soft-edged: tint does the colour and additive blending does the
  // glow, so one texture serves every element.
  const c = textureCanvas(TEX, TEX);
  const g = c.getContext("2d") as CanvasRenderingContext2D;
  const grad = g.createRadialGradient(TEX / 2, TEX / 2, 0, TEX / 2, TEX / 2, TEX / 2);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.65)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, TEX, TEX);
  return Texture.from(c);
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Clear in the middle, near-black at the edges: night closing in. Drawn with
 *  NORMAL blending, because additive light can brighten the board but never
 *  darken it. */
function vignetteTexture(): Texture {
  const c = textureCanvas(128, 128);
  const g = c.getContext("2d") as CanvasRenderingContext2D;
  const grad = g.createRadialGradient(64, 64, 18, 64, 64, 64);
  grad.addColorStop(0, "rgba(6,0,16,0)");
  grad.addColorStop(0.55, "rgba(6,0,16,0.35)");
  grad.addColorStop(1, "rgba(6,0,16,0.95)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return Texture.from(c);
}

/** Resolves to a working layer, or to a no-op one when WebGL is unavailable
 *  (an old phone, a blocked context, a crashed GPU process). An effects layer
 *  that fails must fail SILENT: the game underneath is complete without it.
 *
 *  With a `host`, it draws into the worker's canvas instead (see LayerHost) —
 *  and a failure THROWS, because the page has a fallback to go to: the same
 *  layer on its own thread. */
export async function createImpactLayer(host?: LayerHost): Promise<ImpactLayer> {
  const app = new Application();
  try {
    await app.init({
      backgroundAlpha: 0,
      antialias: false,
      preference: "webgl",
      autoStart: false,
      sharedTicker: false,
      ...(host
        ? { canvas: host.canvas, width: host.width, height: host.height, resolution: host.resolution, autoDensity: false }
        : { resizeTo: window, autoDensity: true, resolution: layerResolution(window.devicePixelRatio) }),
    });
  } catch (err) {
    if (host) throw err;
    return noopLayer();
  }
  /** Shown only while it draws — see `wake`. A worker's canvas belongs to the
   *  page, which is told; the page's own is never hidden (below). */
  let setVisible: (visible: boolean) => void = () => {};
  /** Put the frame just drawn on screen. */
  let present: () => void = () => {};
  let onScreen: HTMLCanvasElement | null = null;
  if (host) {
    setVisible = host.setVisible;
  } else {
    // THE WEBGL CANVAS IS NEVER ON SCREEN (owner, 2026-12-24: "so many black
    // frames in battle", the second report from a phone). A full-screen WebGL
    // canvas can be shown with an empty buffer, and hiding it between effects
    // to avoid that took a full-screen surface out of the page and put it back
    // on every hit, which phones flash black for too. So the page shows a plain
    // 2D canvas instead, always there, and each finished frame is copied to it.
    // A 2D canvas keeps its picture: there is no empty buffer to show.
    const shown = document.createElement("canvas");
    const ctx = shown.getContext("2d");
    if (!ctx) {
      app.destroy(true);
      return noopLayer();
    }
    shown.className = "vfx-layer";
    shown.setAttribute("aria-hidden", "true");
    document.body.appendChild(shown);
    onScreen = shown;
    present = () => {
      const { width, height } = app.canvas;
      // Setting a canvas's size clears it, so only when it changed.
      if (shown.width !== width || shown.height !== height) { shown.width = width; shown.height = height; }
      else ctx.clearRect(0, 0, width, height);
      ctx.drawImage(app.canvas, 0, 0);
    };
  }

  const tex = dotTexture();
  const vignette = vignetteTexture();
  const shade = new Container(); // normal blend: darkness goes here
  const bursts = new Container({ blendMode: "add" });
  const sparks = new ParticleContainer({
    texture: tex,
    blendMode: "add",
    dynamicProperties: { position: true, vertex: true, rotation: true, color: true },
  });
  app.stage.addChild(shade, bursts, sparks);

  // ── WHERE THE TOOLS DRAW ──────────────────────────────────────────────────
  // Straight onto the two layers, except while a RANGER's shot is being drawn
  // (`squished`): then into a pair of containers that press everything flat
  // across its line of flight, and every spark born for it is squeezed the
  // same way. Whatever the element throws comes out long and thin, an arrow of
  // it, and still lands exactly where it was aimed: the line of flight itself
  // does not move.
  interface Frame { add: Container; dark: Container; m?: Matrix }
  const FLAT: Frame = { add: bursts, dark: shade };
  let into: Frame = FLAT;

  const live: Spark[] = [];
  const pool: Spark[] = [];
  const effects: Burst[] = [];
  let cap = 6000;

  // ── ADAPTIVE DETAIL ───────────────────────────────────────────────────────
  // A busy board — Domination with three AI seats, a round's end on twenty
  // cards — can ask for more than a phone draws in a frame, and the game
  // stuttered under its own effects. So the layer watches its own frames:
  // while they run long it sheds SPARKS (fewer born — never fewer effects, so
  // every hit still shows), and as frames come back it restores them. Judged
  // against the device's own frame, so a phone held at 30 Hz is not mistaken
  // for a slow one.
  /** 1 = full detail. */
  let quality = 1;
  /** The device's frame, ms: the median of a few idle frames at start-up. */
  let frameMs = 1000 / 60;
  {
    const stamps: number[] = [];
    const probe = (ts: number) => {
      stamps.push(ts);
      if (stamps.length < 12) { requestAnimationFrame(probe); return; }
      const d = stamps.slice(1).map((v, i) => v - stamps[i]).sort((a, b) => a - b);
      frameMs = d[Math.floor(d.length / 2)] || frameMs;
    };
    requestAnimationFrame(probe);
  }
  let slowRun = 0, fastRun = 0;
  /** Three long frames in a row shed 15% of the sparks; a second of good
   *  ones restores 10%. Quick to back off, slow to come back, so it
   *  does not see-saw on a board that is only just too busy. */
  function adapt(ms: number) {
    if (ms > Math.max(24, frameMs * 1.6)) {
      fastRun = 0;
      if (++slowRun >= 3) { quality = Math.max(QUALITY_FLOOR, quality - 0.15); slowRun = 0; }
    } else {
      slowRun = 0;
      if (quality < 1 && ++fastRun >= 60) { quality = Math.min(1, quality + 0.1); fastRun = 0; }
    }
  }

  /** A spark's scale and turn at birth. `update()` sets them every frame, but
   *  a spark born inside an effect's own tick (a `later`, a drawn shape, a
   *  projectile's trail) is pushed AFTER this frame's spark pass has run, so it
   *  was drawn once as it came: a fresh Particle at scale 1 is the whole 64px
   *  dot — a white blob flickering on for a frame — and a pooled one keeps the
   *  last spark's size and angle. */
  function sizeAtBirth(s: Spark) {
    s.p.scaleX = s.p.scaleY = s.s0 / TEX;
    s.p.rotation = 0;
  }

  function spawnSpark(x: number, y: number, st: Style, strength: number, angle: number, inward: boolean) {
    if (live.length >= cap) return;
    const s = pool.pop() ?? {
      p: new Particle({ texture: tex, anchorX: 0.5, anchorY: 0.5 }),
      vx: 0, vy: 0, ox: 0, oy: 0, age: 0, life: 1, s0: 1, s1: 1, style: st,
    };
    const speed = rand(st.speed[0], st.speed[1]) * (0.75 + strength * 0.25);
    if (inward) {
      // DUSK/VOID: born on a ring, pulled to the centre.
      const r = rand(60, 110) * strength;
      s.p.x = x + Math.cos(angle) * r;
      s.p.y = y + Math.sin(angle) * r;
      s.vx = -Math.cos(angle) * speed * 0.9;
      s.vy = -Math.sin(angle) * speed * 0.9;
      s.life = r / (speed * 0.9) * 0.95;
    } else {
      s.p.x = x;
      s.p.y = y;
      s.vx = Math.cos(angle) * speed;
      s.vy = Math.sin(angle) * speed;
      s.life = rand(st.life[0], st.life[1]);
    }
    s.ox = x; s.oy = y;
    s.age = 0;
    s.s0 = st.size[0] * rand(0.7, 1.3) * (0.8 + strength * 0.2);
    s.s1 = st.size[1];
    s.style = st;
    s.p.tint = st.palette[0];
    s.p.alpha = 1;
    sizeAtBirth(s);
    live.push(s);
    sparks.particleChildren.push(s.p);
  }

  function burst(x: number, y: number, st: Style, strength: number, count: number) {
    const n = Math.round(count * quality);
    for (let i = 0; i < n; i++) spawnSpark(x, y, st, strength, rand(0, Math.PI * 2), false);
  }

  function addFlash(x: number, y: number, st: Style, strength: number, delay = 0) {
    const sp = new Sprite(tex);
    sp.anchor.set(0.5);
    sp.position.set(x, y);
    sp.tint = st.palette[1];
    sp.alpha = 0;
    into.add.addChild(sp);
    const size = 260 * strength * (st.flash ?? 1);
    effects.push({
      node: sp, age: 0, delay, tick: wrap((t) => {
        // Fast in, slow out: the eye reads the peak as the moment of impact.
        const k = t < 0.12 ? t / 0.12 : 1 - (t - 0.12) / 0.88;
        sp.alpha = Math.max(0, k) * 0.95;
        sp.scale.set((size * (0.55 + 0.45 * Math.min(1, t * 4))) / TEX);
        return t < 1;
      }, 0.42),
    });
  }

  function addRing(x: number, y: number, st: Style, strength: number, delay = 0) {
    const g = new Graphics();
    g.position.set(x, y);
    bursts.addChild(g);
    const reach = 120 * strength;
    effects.push({
      node: g, age: 0, delay, tick: wrap((t) => {
        const ease = 1 - (1 - t) * (1 - t);
        g.clear()
          .circle(0, 0, 8 + reach * ease)
          .stroke({ width: 10 * (1 - t) + 1, color: st.palette[2], alpha: 0.9 * (1 - t) });
        return t < 1;
      }, 0.5),
    });
  }

  function addArcs(x: number, y: number, st: Style, strength: number, n: number) {
    const g = new Graphics();
    g.position.set(x, y);
    into.add.addChild(g);
    let frame = 0;
    effects.push({
      node: g, age: 0, delay: 0, tick: wrap((t) => {
        // Re-rolled every other frame: lightning that holds still reads as a
        // drawing of lightning.
        if (frame++ % 2 === 0) {
          g.clear();
          for (let i = 0; i < n; i++) {
            const a = rand(0, Math.PI * 2);
            const len = rand(70, 140) * strength;
            const pts: number[] = [0, 0];
            const steps = 6;
            for (let k = 1; k <= steps; k++) {
              const d = (len * k) / steps;
              const jitter = rand(-18, 18) * (k < steps ? 1 : 0.3);
              pts.push(Math.cos(a) * d - Math.sin(a) * jitter, Math.sin(a) * d + Math.cos(a) * jitter);
            }
            g.poly(pts, false).stroke({ width: 7, color: st.palette[2], alpha: 0.35 * (1 - t) });
            g.poly(pts, false).stroke({ width: 2, color: st.palette[0], alpha: 1 - t });
          }
        }
        return t < 1;
      }, 0.32),
    });
  }

  function addRays(x: number, y: number, st: Style, strength: number, n: number) {
    const g = new Graphics();
    g.position.set(x, y);
    into.add.addChild(g);
    const base = rand(0, Math.PI * 2);
    effects.push({
      node: g, age: 0, delay: 0, tick: wrap((t) => {
        g.clear();
        const len = (60 + 170 * (1 - (1 - t) * (1 - t))) * strength;
        for (let i = 0; i < n; i++) {
          const a = base + (i / n) * Math.PI * 2 + t * 0.4;
          g.moveTo(Math.cos(a) * 14, Math.sin(a) * 14)
            .lineTo(Math.cos(a) * len, Math.sin(a) * len)
            .stroke({ width: 5 * (1 - t) + 1, color: st.palette[1], alpha: 0.8 * (1 - t) });
        }
        return t < 1;
      }, 0.6),
    });
  }

  /** Turn a tick over normalised time into one over seconds. */
  function wrap(f: (t: number, dt: number) => boolean, seconds: number) {
    return (_t: number, dt: number) => f(Math.min(1, _t / seconds), dt);
  }

  // ── EVERY OTHER SPELL EFFECT ──────────────────────────────────────────────
  // One emitter, many looks. A spark is born somewhere in a rect (or on its
  // bottom edge, or on a ring around it), moving in a direction band, and the
  // rest is the same physics the impacts use — gravity, drag, swirl, palette.

  function emit(e: Emit) {
    const st: Style = {
      palette: e.palette, sparks: 0, speed: e.speed, gravity: e.gravity, drag: e.drag,
      life: e.life, size: e.size, streak: !!e.streak, swirl: e.swirl,
    };
    const cx = e.from.x + e.from.w / 2, cy = e.from.y + e.from.h / 2;
    const n = Math.min(Math.round(e.count * quality), Math.max(0, cap - live.length));
    for (let i = 0; i < n; i++) {
      if (e.at === "ring") {
        const a = rand(0, Math.PI * 2);
        const r = Math.min(e.from.w, e.from.h) * rand(0.35, 0.55);
        const speed = rand(e.speed[0], e.speed[1]);
        spawnRaw(cx + Math.cos(a) * r, cy + Math.sin(a) * r, -Math.cos(a) * speed, -Math.sin(a) * speed,
          (r / speed) * 0.9, st, cx, cy);
        continue;
      }
      if (e.at === "edge") {
        const side = Math.floor(rand(0, 4));
        const ex = side < 2 ? e.from.x + rand(0, e.from.w) : side === 2 ? e.from.x : e.from.x + e.from.w;
        const ey = side === 0 ? e.from.y : side === 1 ? e.from.y + e.from.h : e.from.y + rand(0, e.from.h);
        const dx = cx - ex, dy = cy - ey, d = Math.hypot(dx, dy) || 1;
        const speed = rand(e.speed[0], e.speed[1]);
        spawnRaw(ex, ey, (dx / d) * speed, (dy / d) * speed, Math.min((d / speed) * 0.85, e.life[1]), st, cx, cy);
        continue;
      }
      const x = e.from.x + rand(0, e.from.w);
      const y = e.at === "bottom" ? e.from.y + e.from.h - rand(0, e.from.h * 0.15) : e.from.y + rand(0, e.from.h);
      const [d0, d1] = e.dir ?? [0, 360];
      const a = (rand(d0, d1) * Math.PI) / 180;
      const speed = rand(e.speed[0], e.speed[1]);
      spawnRaw(x, y, Math.cos(a) * speed, Math.sin(a) * speed, rand(e.life[0], e.life[1]), st, cx, cy);
    }
  }

  function spawnRaw(x: number, y: number, vx: number, vy: number, life: number, st: Style, ox: number, oy: number, f = into) {
    if (live.length >= cap) return;
    const m = f.m;
    if (m) {
      [x, y] = [m.a * x + m.c * y + m.tx, m.b * x + m.d * y + m.ty];
      [vx, vy] = [m.a * vx + m.c * vy, m.b * vx + m.d * vy];
      [ox, oy] = [m.a * ox + m.c * oy + m.tx, m.b * ox + m.d * oy + m.ty];
    }
    const s = pool.pop() ?? {
      p: new Particle({ texture: tex, anchorX: 0.5, anchorY: 0.5 }),
      vx: 0, vy: 0, ox: 0, oy: 0, age: 0, life: 1, s0: 1, s1: 1, style: st,
    };
    s.p.x = x; s.p.y = y;
    s.vx = vx; s.vy = vy;
    s.ox = ox; s.oy = oy;
    s.age = 0;
    s.life = life;
    s.s0 = st.size[0] * rand(0.75, 1.25);
    s.s1 = st.size[1];
    s.style = st;
    s.p.tint = st.palette[0];
    s.p.alpha = 1;
    sizeAtBirth(s);
    live.push(s);
    sparks.particleChildren.push(s.p);
  }

  /** Run `fn` after `seconds` on the layer's own clock. */
  function later(seconds: number, fn: () => void) {
    effects.push({ age: 0, delay: seconds, tick: () => { fn(); return false; } });
  }

  /** A soft glow over a rect: fast in, slow out. */
  function glow(r: Rect, color: number, peak: number, seconds: number, scale = 1.3) {
    const sp = new Sprite(tex);
    sp.anchor.set(0.5);
    sp.position.set(r.x + r.w / 2, r.y + r.h / 2);
    sp.tint = color;
    sp.alpha = 0;
    sp.scale.set((Math.max(r.w, r.h) * scale) / TEX);
    into.add.addChild(sp);
    effects.push({
      node: sp, age: 0, delay: 0, tick: wrap((t) => {
        sp.alpha = (t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8) * peak;
        return t < 1;
      }, seconds),
    });
  }

  /** A ring around a rect's centre, from `r0` to `r1` times its size. */
  function ring(r: Rect, color: number, r0: number, r1: number, seconds: number, width = 4) {
    const g = new Graphics();
    g.position.set(r.x + r.w / 2, r.y + r.h / 2);
    into.add.addChild(g);
    const base = Math.min(r.w, r.h) / 2;
    effects.push({
      node: g, age: 0, delay: 0, tick: wrap((t) => {
        const ease = 1 - (1 - t) * (1 - t);
        g.clear().circle(0, 0, base * (r0 + (r1 - r0) * ease))
          .stroke({ width: width * (1 - t) + 1, color, alpha: 0.9 * (1 - t) });
        return t < 1;
      }, seconds),
    });
  }

  /** A band of light across a rect (a wall's footing, a pulse's line). */
  function band(r: Rect, color: number, seconds: number) {
    const g = new Graphics();
    into.add.addChild(g);
    effects.push({
      node: g, age: 0, delay: 0, tick: wrap((t) => {
        const k = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
        g.clear().rect(r.x, r.y, r.w, r.h).fill({ color, alpha: 0.28 * k });
        return t < 1;
      }, seconds),
    });
  }

  /** A statused card's look, by what the status IS rather than who cast it:
   *  a freeze reads as ice from any element's spell. */
  function status(r: Rect, kind: StatusKind, el: Style) {
    const small = (count: number) => Math.round(count * Math.max(0.8, Math.min(1.4, r.w / 90)));
    switch (kind) {
      case "FREEZE":
        emit({ count: small(46), palette: [0xffffff, 0xe6f8ff, 0x9fe3ff, 0x4d94e8], from: r, speed: [20, 90],
          gravity: 40, drag: 0.3, life: [0.6, 1.2], size: [13, 4] });
        ring(r, 0x9fe3ff, 1.2, 0.8, 0.5);
        glow(r, 0xbfeaff, 0.5, 0.6);
        return;
      case "SLEEP":
        emit({ count: small(18), palette: [0xd9ccff, 0xa894f0, 0x7b6bd6], from: r, at: "bottom", dir: [-110, -70],
          speed: [30, 70], gravity: -30, drag: 0.5, life: [1.1, 1.7], size: [14, 6], swirl: 70 });
        glow(r, 0x8f7be0, 0.3, 1.0);
        return;
      case "WEAKEN":
        emit({ count: small(34), palette: [0xf0e6dc, 0xa89484, 0x5c4a40], from: { ...r, h: r.h * 0.3 },
          dir: [80, 100], speed: [60, 140], gravity: 260, drag: 0.4, life: [0.6, 1.0], size: [11, 3], streak: true });
        return;
      case "PARALYZE":
      case "STUN":
      case "ELECTRIFIED":
        addArcs(r.x + r.w / 2, r.y + r.h / 2, { ...el, palette: [0xffffff, 0xfff6c4, 0xffd54f, 0xc79a1a] }, 0.6, 4);
        emit({ count: small(24), palette: [0xffffff, 0xfff3b0, 0xffd54f], from: r, speed: [200, 420],
          gravity: 0, drag: 0.05, life: [0.15, 0.35], size: [9, 2], streak: true });
        return;
      case "BLIND":
        glow(r, 0xfffbe0, 0.95, 0.55, 1.4);
        addRays(r.x + r.w / 2, r.y + r.h / 2, { ...el, palette: [0xffffff, 0xfff1b3, 0xffd54f] }, 0.4, 10);
        return;
      case "FRIGHTEN":
        emit({ count: small(30), palette: [0xf0e0ff, 0xa070d0, 0x4a2070], from: r, at: "bottom", dir: [-115, -65],
          speed: [140, 280], gravity: -80, drag: 0.3, life: [0.5, 0.9], size: [12, 3], streak: true });
        return;
      case "BURN":
      case "SCALD":
        emit({ count: small(34), palette: [0xfff4d6, 0xffc14a, 0xff6a2a, 0xc2261a], from: r, at: "bottom",
          dir: [-120, -60], speed: [60, 170], gravity: -160, drag: 0.4, life: [0.6, 1.2], size: [10, 3] });
        return;
      case "BLEED":
        emit({ count: small(26), palette: [0xffd0d0, 0xff4a4a, 0x9a0f1f], from: { x: r.x + r.w * 0.3, y: r.y + r.h * 0.3, w: r.w * 0.4, h: r.h * 0.2 },
          dir: [60, 120], speed: [40, 120], gravity: 700, drag: 0.6, life: [0.5, 0.9], size: [10, 5] });
        return;
      case "DOT":
        emit({ count: small(24), palette: [0xe8ffe0, 0x9be86a, 0x3c8a2a], from: r, at: "bottom", dir: [-100, -80],
          speed: [30, 80], gravity: -40, drag: 0.5, life: [0.9, 1.5], size: [13, 6], swirl: 40 });
        return;
      case "ROOT":
        // Vines: green curling up off the card's footing, which glows as it
        // takes hold.
        emit({ count: small(34), palette: [0xb6f27a, 0x6fbf4a, 0x3f8a3a], from: r, at: "bottom", dir: [-105, -75],
          speed: [40, 110], gravity: 0, drag: 0.8, life: [0.5, 0.9], size: [11, 4], swirl: 120 });
        band({ x: r.x, y: r.y + r.h * 0.82, w: r.w, h: r.h * 0.18 }, 0x6fbf4a, 0.9);
        return;
      case "MUTED":
      case "SEAL":
        ring(r, 0xb8bcc8, 1.5, 0.55, 0.55, 5);
        return;
      case "STEALTH":
      case "EVASION":
        // An afterimage: the card's outline shimmers and slips sideways.
        emit({ count: small(16), palette: [0xb0c0e8, 0x7f90c0, 0x4a5a80], from: r, dir: [170, 190],
          speed: [30, 80], gravity: 0, drag: 0.4, life: [0.4, 0.7], size: [12, 4] });
        glow(r, 0x9fb0d8, 0.4, 0.6);
        return;
      default:
        emit({ count: small(24), palette: el.palette, from: r, speed: [60, 160], gravity: 0, drag: 0.3,
          life: [0.4, 0.8], size: [11, 3] });
    }
  }

  // ── WHOLE-BOARD SPELLS ────────────────────────────────────────────────────
  // Two halves. INCOMING plays in the pause before the spell lands and lasts
  // exactly that long, so whatever it throws arrives on the frame the damage
  // numbers do. The FINALE plays with the landing, over each card's own
  // impact. One set piece per element; the spell's cost sets the weight.

  const centre = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

  /** A projectile: a glowing head from `from` to `to` in exactly `seconds`,
   *  shedding a trail as it goes. */
  function shot(p: Shot) {
    const f = into; // its trail is shed long after this call returns
    const head = new Sprite(tex);
    head.anchor.set(0.5);
    head.tint = p.head;
    head.alpha = 0;
    f.add.addChild(head);
    const trail: Style = {
      palette: p.trail.palette, sparks: 0, speed: [0, 0], gravity: p.trail.gravity ?? 0, drag: 0.3,
      life: p.trail.life, size: p.trail.size, streak: false,
    };
    const ease = (t: number) => (p.ease === "in" ? t * t : p.ease === "out" ? 1 - (1 - t) * (1 - t) : t);
    let px = p.from.x, py = p.from.y, acc = 0;
    effects.push({
      node: head, age: 0, delay: p.delay ?? 0, tick: (age, dt) => {
        const t = Math.min(1, age / p.seconds);
        const e = ease(t);
        const x = p.from.x + (p.to.x - p.from.x) * e;
        const y = p.from.y + (p.to.y - p.from.y) * e - (p.arc ?? 0) * 4 * t * (1 - t);
        const vx = (x - px) / Math.max(dt, 1e-3), vy = (y - py) / Math.max(dt, 1e-3);
        px = x; py = y;
        const v = Math.hypot(vx, vy);
        head.position.set(x, y);
        head.alpha = Math.min(1, t * 6);
        head.rotation = Math.atan2(vy, vx);
        // Stretched with speed, but capped: uncapped, a fast dart drew two squares
        // long and read as a laser.
        head.scale.set((p.headSize * (p.stretch ? Math.min(3.2, 1 + v * 0.004) : 1)) / TEX, (p.headSize * (p.stretch ? 0.7 : 1)) / TEX);
        acc += p.trail.rate * dt * quality;
        while (acc >= 1) {
          acc -= 1;
          const a = rand(0, Math.PI * 2), d = rand(0, p.trail.drift);
          spawnRaw(x + rand(-3, 3), y + rand(-3, 3), Math.cos(a) * d - vx * 0.05, Math.sin(a) * d - vy * 0.05,
            rand(p.trail.life[0], p.trail.life[1]), trail, x, y, f);
        }
        if (t >= 1) {
          p.onArrive?.();
          return false;
        }
        return true;
      },
    });
  }

  /** Forked lightning from `a` to `b`, re-rolled every other frame. */
  function bolt(a: Pt, b: Pt, core: number, halo: number, seconds: number) {
    const g = new Graphics();
    into.add.addChild(g);
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    let frame = 0;
    effects.push({
      node: g, age: 0, delay: 0, tick: wrap((t) => {
        if (frame++ % 2 === 0) {
          const pts: number[] = [a.x, a.y];
          const steps = 9;
          for (let i = 1; i < steps; i++) {
            const f = i / steps, j = rand(-1, 1) * len * 0.07 * Math.sin(Math.PI * f);
            pts.push(a.x + (b.x - a.x) * f + nx * j, a.y + (b.y - a.y) * f + ny * j);
          }
          pts.push(b.x, b.y);
          const fade = 1 - t;
          g.clear();
          g.poly(pts, false).stroke({ width: 12, color: halo, alpha: 0.32 * fade });
          g.poly(pts, false).stroke({ width: 3, color: core, alpha: fade });
          const i = 2 * (2 + Math.floor(Math.random() * 5));
          const fa = Math.atan2(b.y - a.y, b.x - a.x) + rand(-0.9, 0.9), fl = len * rand(0.12, 0.25);
          g.moveTo(pts[i], pts[i + 1]).lineTo(pts[i] + Math.cos(fa) * fl, pts[i + 1] + Math.sin(fa) * fl)
            .stroke({ width: 2, color: core, alpha: 0.7 * fade });
        }
        return t < 1;
      }, seconds),
    });
  }

  /** A pillar of light from `topY` down onto a card. */
  function pillar(target: Rect, topY: number, color: number, seconds: number) {
    const c = centre(target);
    const g = new Graphics();
    bursts.addChild(g);
    const w = target.w * 0.62, h = Math.max(20, c.y - topY);
    effects.push({
      node: g, age: 0, delay: 0, tick: wrap((t) => {
        const k = t < 0.12 ? t / 0.12 : 1 - (t - 0.12) / 0.88;
        g.clear()
          .rect(c.x - w / 2, topY, w, h).fill({ color, alpha: 0.22 * k })
          .rect(c.x - w * 0.14, topY, w * 0.28, h).fill({ color: 0xffffff, alpha: 0.55 * k });
        return t < 1;
      }, seconds),
    });
    glow(target, color, 0.8, seconds, 1.1);
  }

  /** A band of water rolling from the caster's edge to the far one, throwing
   *  spray off its front. */
  function sweep(R: Rect, fromTop: boolean, seconds: number, color: number, spray: Style) {
    const g = new Graphics();
    bursts.addChild(g);
    const band = R.h * 0.22;
    let acc = 0;
    effects.push({
      node: g, age: 0, delay: 0, tick: (age, dt) => {
        const t = Math.min(1, age / seconds);
        const front = fromTop ? R.y + R.h * t : R.y + R.h * (1 - t);
        const y0 = Math.max(R.y, fromTop ? front - band : front);
        const y1 = Math.min(R.y + R.h, fromTop ? front : front + band);
        g.clear();
        if (y1 > y0) {
          // Brightest at the front, fading back into the body behind it.
          const depth = y1 - y0;
          for (let i = 0; i < 3; i++) {
            const d = (depth * (i + 1)) / 3;
            const top = fromTop ? y1 - d : y0;
            g.rect(R.x, top, R.w, d).fill({ color, alpha: 0.12 });
          }
          g.rect(R.x, fromTop ? y1 - 3 : y0, R.w, 3).fill({ color: 0xdff4ff, alpha: 0.85 });
        }
        acc += 300 * dt * quality;
        while (acc >= 1) {
          acc -= 1;
          spawnRaw(R.x + rand(0, R.w), front, rand(-50, 50), (fromTop ? 1 : -1) * rand(60, 240) - rand(40, 140),
            rand(0.3, 0.6), spray, R.x + R.w / 2, front);
        }
        return t < 1;
      },
    });
  }

  /** Wind spinning round the middle of the board. */
  function vortex(R: Rect, seconds: number, st: Style) {
    const c = centre(R);
    const reach = Math.max(R.w, R.h) * 0.55;
    const spin: Style = { ...st, gravity: 0, drag: 0.6, swirl: 1400, streak: true, size: [11, 3], life: [0.35, 0.6] };
    let acc = 0;
    effects.push({
      age: 0, delay: 0, tick: (age, dt) => {
        acc += 320 * dt * quality;
        while (acc >= 1) {
          acc -= 1;
          const a = rand(0, Math.PI * 2), r = rand(0.35, 1) * reach, v = rand(150, 320);
          spawnRaw(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r,
            -Math.sin(a) * v - Math.cos(a) * v * 0.35, Math.cos(a) * v - Math.sin(a) * v * 0.35,
            rand(0.35, 0.6), spin, c.x, c.y);
        }
        return age < seconds;
      },
    });
  }

  /** A glow that BUILDS toward the landing rather than flashing and fading. */
  function charge(at: Pt, size: number, color: number, peak: number, seconds: number) {
    const sp = new Sprite(tex);
    sp.anchor.set(0.5);
    sp.position.set(at.x, at.y);
    sp.tint = color;
    sp.alpha = 0;
    into.add.addChild(sp);
    effects.push({
      node: sp, age: 0, delay: 0, tick: wrap((t) => {
        sp.alpha = peak * t;
        sp.scale.set((size * (0.6 + 0.4 * t)) / TEX);
        return t < 1;
      }, seconds),
    });
  }

  function boardIncoming(fx: Extract<LayerFx, { kind: "boardIncoming" }>) {
    const R = fx.rect, T = fx.seconds, k = fx.strength;
    const el = STYLES[fx.element] ?? STYLES.VOID;
    const mid = centre(R);
    const sky = R.y - R.h * 0.5;
    const casterY = fx.fromTop ? R.y : R.y + R.h;
    const big = Math.max(R.w, R.h) * 1.15;
    // Aimed at the cards it will reach; with none, at a few points on the far
    // half, so an empty board still sees the spell arrive.
    const aims: Rect[] = fx.targets.length ? fx.targets : Array.from({ length: 3 }, () => {
      const w = R.w / 4, h = R.h / 4;
      return { x: R.x + rand(0, R.w - w), y: (fx.fromTop ? mid.y : R.y) + rand(0, R.h / 2 - h), w, h };
    });
    const own = LOOKS[fx.element]?.boardIncoming;
    if (own) {
      own(toolsFor(fx.element), { rect: R, aims, seconds: T, strength: k, fromTop: fx.fromTop, status: fx.status });
      return;
    }
    switch (fx.element) {
      case "PYRO": {
        // Meteors, each timed to strike its card on the landing frame...
        for (const a of aims)
          shot({
            from: { x: centre(a).x + rand(-0.4, 0.4) * R.w, y: sky - rand(0, R.h * 0.25) }, to: centre(a),
            seconds: T, ease: "in", head: 0xffa050, headSize: 34 * k, stretch: true,
            trail: { palette: el.palette, rate: 150 * k, size: [15, 4], life: [0.35, 0.7], drift: 40, gravity: -120 },
          });
        // ...and a few that fall wide, for the sky's sake.
        for (let i = 0; i < Math.round(3 * k); i++) {
          const to = { x: R.x + rand(0.1, 0.9) * R.w, y: R.y + rand(0.1, 0.9) * R.h };
          shot({
            from: { x: to.x + rand(-0.3, 0.3) * R.w, y: sky }, to, seconds: T * rand(0.55, 0.9), ease: "in",
            head: 0xffc080, headSize: 18 * k, stretch: true,
            trail: { palette: el.palette, rate: 40, size: [9, 2], life: [0.25, 0.5], drift: 30, gravity: -100 },
            onArrive: () => emit({ count: 26, palette: el.palette, from: { x: to.x - 10, y: to.y - 10, w: 20, h: 20 },
              speed: [80, 220], gravity: -150, drag: 0.3, life: [0.3, 0.6], size: [10, 3] }),
          });
        }
        charge(mid, big, 0xff6a2a, 0.32 * k, T);
        return;
      }
      case "AQUA":
        // The wave, from the caster's side of the board to the far edge.
        sweep(R, fx.fromTop, T, 0x4d94e8, { ...el, drag: 0.4, gravity: 600, life: [0.3, 0.6], size: [10, 3], streak: false });
        charge(mid, big, 0x4d94e8, 0.22 * k, T);
        return;
      case "BOLT": {
        // The storm gathers: crackle along the board's edges, quickening.
        const n = Math.round(12 * k);
        const onEdge = (): Pt => {
          const side = Math.floor(rand(0, 4));
          return side < 2
            ? { x: R.x + rand(0, R.w), y: side === 0 ? R.y : R.y + R.h }
            : { x: side === 2 ? R.x : R.x + R.w, y: R.y + rand(0, R.h) };
        };
        for (let i = 0; i < n; i++)
          later(T * Math.sqrt(i / n), () => {
            const p = onEdge();
            addArcs(p.x, p.y, el, 0.8, 3);
          });
        for (let i = 1; i <= 3; i++) later(T * (0.3 + 0.2 * i) - 0.05, () => glow(R, 0xb9a6ff, 0.22, 0.12, 1.25));
        charge(mid, big, 0x9575ff, 0.28 * k, T);
        return;
      }
      case "GALE":
        vortex(R, T, el);
        charge(mid, big, 0x22c4f0, 0.18 * k, T);
        return;
      case "BORE":
        // Rocks, heavy and accelerating, onto each card.
        for (const a of aims)
          shot({
            from: { x: centre(a).x + rand(-0.1, 0.1) * R.w, y: R.y - R.h * rand(0.12, 0.22) }, to: centre(a),
            seconds: T, ease: "in", head: 0xd9b48a, headSize: 34 * k,
            trail: { palette: [0xfff1dc, 0xd9b48a, 0xa1887f], rate: 45 * k, size: [14, 6], life: [0.3, 0.7], drift: 25, gravity: 200 },
          });
        // Dust shaken loose above the board.
        emit({ count: Math.round(50 * k), palette: [0xfff1dc, 0xd9b48a, 0xa1887f], from: { x: R.x, y: R.y, w: R.w, h: R.h * 0.35 },
          dir: [80, 100], speed: [40, 120], gravity: 500, drag: 0.4, life: [0.4, 0.8], size: [9, 3] });
        return;
      case "DAWN": {
        // A sun gathering above the board, drawing the light in.
        const sun = { x: mid.x, y: R.y + R.h * 0.06 };
        charge(sun, R.w * 0.9 * k, 0xffd54f, 0.9, T);
        const s = R.w * 0.8;
        emit({ count: Math.round(70 * k), palette: [0xffffff, 0xfff1b3, 0xffd54f], from: { x: sun.x - s / 2, y: sun.y - s / 2, w: s, h: s },
          at: "ring", speed: [160, 260], gravity: 0, drag: 1, life: [0.4, T], size: [10, 3] });
        return;
      }
      case "DUSK": {
        // Night closing in from every edge of the board — real darkness, on
        // the normal-blend layer, deepening until the spell lands — and
        // lifting once it has. It used to be taken away at its darkest, the
        // instant the spell landed: the board snapped from near-black straight
        // back to lit. It fades over LIFT instead.
        const dark = new Sprite(vignette);
        dark.anchor.set(0.5);
        dark.position.set(mid.x, mid.y);
        dark.alpha = 0;
        shade.addChild(dark);
        const LIFT = 0.4;
        effects.push({
          node: dark, age: 0, delay: 0, tick: (age) => {
            const t = Math.min(1, age / T), lift = Math.max(0, (age - T) / LIFT);
            dark.alpha = 0.9 * t * Math.max(0, 1 - lift);
            dark.scale.set((R.w * (1.6 - 0.45 * t)) / 128, (R.h * (1.6 - 0.45 * t)) / 128);
            return lift < 1;
          },
        });
        for (let i = 0; i < 3; i++)
          later((T * i) / 3, () => emit({ count: Math.round(60 * k), palette: el.palette.slice(1), from: R, at: "edge",
            speed: [120, 240], gravity: 0, drag: 1, life: [0.3, T], size: [14, 5] }));
        return;
      }
      case "LEAF":
        // Roots, from the caster's side of the board to each card they take.
        for (const a of aims) {
          const c = centre(a);
          shot({
            from: { x: c.x + rand(-0.15, 0.15) * R.w, y: casterY }, to: c, seconds: T, ease: "out",
            head: 0xb6f27a, headSize: 14,
            trail: { palette: [0xd8ffb0, 0x8fd66a, 0x3f8a3a], rate: 170, size: [12, 5], life: [0.5, 0.9], drift: 12 },
          });
        }
        emit({ count: Math.round(40 * k), palette: [0xd8ffb0, 0x8fd66a, 0x4caf6d], from: R, speed: [30, 90],
          gravity: 40, drag: 0.5, life: [0.8, 1.2], size: [12, 5], swirl: 200 });
        return;
      default:
        charge(mid, big, el.palette[2], 0.3 * k, T);
    }
  }

  function boardFinale(fx: Extract<LayerFx, { kind: "boardFinale" }>) {
    const R = fx.rect, k = fx.strength;
    const own = LOOKS[fx.element]?.boardFinale;
    if (own) {
      own(toolsFor(fx.element), { rect: R, targets: fx.targets, strength: k, fromTop: fx.fromTop, status: fx.status });
      return;
    }
    const el = STYLES[fx.element] ?? STYLES.VOID;
    const mid = centre(R);
    const sky = R.y - R.h * 0.5;
    const casterY = fx.fromTop ? R.y : R.y + R.h;
    switch (fx.element) {
      case "PYRO":
        // The board left burning: embers lifting off all of it.
        glow(R, 0xff8a3a, 0.5 * k, 0.7, 1.3);
        emit({ count: Math.round(110 * k), palette: el.palette, from: R, dir: [-120, -60], speed: [40, 160],
          gravity: -120, drag: 0.4, life: [0.7, 1.4], size: [9, 2] });
        return;
      case "AQUA":
        // The wave breaks: a ripple out from the middle, spray thrown up.
        glow(R, 0x4d94e8, 0.45 * k, 0.7, 1.3);
        ring(R, 0x9fe3ff, 0.2, 1.25, 0.8, 6);
        emit({ count: Math.round(140 * k), palette: el.palette, from: R, dir: [-150, -30], speed: [120, 320],
          gravity: 900, drag: 0.5, life: [0.5, 1.0], size: [10, 4] });
        return;
      case "BOLT":
        // The strike: every card it reaches hit from the sky at once, in a flash.
        glow(R, 0xe8e0ff, 0.75, 0.28, 1.6);
        for (const a of fx.targets) {
          const c = centre(a);
          bolt({ x: c.x + rand(-0.15, 0.15) * R.w, y: sky }, c, 0xffffff, 0x9575ff, 0.4);
        }
        return;
      case "GALE":
        // The gust bursts outward from the eye.
        glow(R, 0xb8f4ff, 0.3 * k, 0.6, 1.3);
        emit({ count: Math.round(120 * k), palette: el.palette, from: { x: mid.x - 12, y: mid.y - 12, w: 24, h: 24 },
          speed: [300, 700], gravity: 0, drag: 0.2, life: [0.4, 0.8], size: [12, 3], streak: true, swirl: 700 });
        return;
      case "BORE":
        // Dust rolling up off the whole board.
        glow(R, 0xa1887f, 0.35 * k, 0.8, 1.3);
        emit({ count: Math.round(70 * k), palette: [0xfff1dc, 0xd9b48a, 0xa1887f], from: R,
          dir: [-110, -70], speed: [20, 70], gravity: -20, drag: 0.5, life: [0.9, 1.5], size: [16, 7] });
        return;
      case "DAWN": {
        // The sun breaks: rays from it, a pillar of light onto every card.
        const sun = { x: mid.x, y: R.y + R.h * 0.06 };
        glow(R, 0xfff1b3, 0.6 * k, 0.8, 1.4);
        addRays(sun.x, sun.y, { ...el, palette: [0xffffff, 0xfff1b3, 0xffd54f] }, 1.4 * k, 16);
        for (const a of fx.targets) pillar(a, sun.y, 0xffe38a, 0.7);
        return;
      }
      case "DUSK":
        // What it takes rises off every card it struck, toward whoever cast it.
        glow(R, 0x7b4fb0, 0.45 * k, 0.8, 1.3);
        for (const a of fx.targets) {
          const c = centre(a);
          for (let i = 0; i < 3; i++)
            shot({
              from: c, to: { x: c.x + rand(-40, 40), y: casterY }, seconds: rand(0.6, 0.9), delay: rand(0, 0.2), ease: "in",
              head: 0xc9a6ff, headSize: 12,
              trail: { palette: [0xf3e8ff, 0xc9a6ff, 0x7b4fb0], rate: 50, size: [8, 2], life: [0.2, 0.45], drift: 10 },
            });
        }
        return;
      case "LEAF":
        // Leaves whirling over the whole board.
        glow(R, 0x4caf6d, 0.4 * k, 0.8, 1.3);
        emit({ count: Math.round(100 * k), palette: [0xd8ffb0, 0x8fd66a, 0x4caf6d], from: R, speed: [60, 180],
          gravity: 60, drag: 0.5, life: [0.8, 1.4], size: [12, 5], swirl: 260 });
        return;
      default:
        glow(R, el.palette[2], 0.4 * k, 0.7, 1.3);
    }
  }

  // ── CARD ATTACKS ──────────────────────────────────────────────────────────
  // DELIVERY plays in the pause before a battle turn lands and lasts exactly
  // that long: a ranged card winds up and throws, a melee card winds up while
  // the hook lunges its token, and either arrives on the landing frame. The
  // HIT plays at the landing: a burst where a shot lands, a SLASH where a
  // melee card struck. A Special winds up visibly and lands heavier. WHAT each
  // of those looks like — what a PYRO card throws, the mark a BORE blow leaves
  // — is the element's own, in looks/.

  const lerpPt = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

  function attackIn(fx: Extract<LayerFx, { kind: "attack" }>) {
    const look = lookFor(fx.element, fx.variant);
    const t = toolsFor(fx.element);
    const T = fx.seconds;
    // A MYTHIC's Special is delivered its own way (signatures/), when its
    // signature draws a delivery; one that draws only a landing is thrown in
    // its element's look like anything else.
    const sig = fx.signature ? SIGNATURES[fx.signature] : undefined;
    if (sig?.deliver) {
      sig.deliver(t, {
        from: fx.from, to: fx.to ?? fx.from, targets: fx.targets, power: fx.power ?? fx.targets.map(() => 1),
        killed: fx.targets.map(() => false), ends: fx.targets, spawned: [], allies: [], aided: [], ahead: fx.ahead ?? { x: 0, y: -1 },
        board: fx.board ?? fx.from, arriving: !!fx.arriving, size: Math.min(fx.from.w, fx.from.h),
      }, T);
      return;
    }
    const wind = T * (fx.special ? 0.45 : 0.35);
    const travel = T - wind;
    const from = centre(fx.from);
    const size = Math.min(fx.from.w, fx.from.h);
    const d = { rect: fx.from, at: from, size, T, wind, special: fx.special, melee: fx.melee };
    if (fx.arriving) look.gather(t, d);
    else look.windUp(t, d);
    fx.targets.forEach((r, i) => {
      const to = centre(r);
      // A projectile's size is its damage (spell-fx.ts `shotPower`), and so is
      // a swing's trail: a heavy blow drags a heavier one.
      const power = fx.power?.[i] ?? 1;
      // A blow the shields soak never reaches the card: it is stopped on the
      // plate in front of it, which is where the hit lands (shield-hit.ts).
      const stop = fx.soaked?.[i] ? platePoint(r, Math.atan2(to.y - from.y, to.x - from.x)) : to;
      if (fx.melee) {
        look.swing(t, {
          from, to: fx.arriving ? stop : lerpPt(from, to, 0.55), target: to, arriving: !!fx.arriving,
          delay: wind, seconds: travel, special: fx.special, size: size * power, power,
        });
        return;
      }
      if (fx.arrow) {
        // A RANGER'S SHOT: the element's own projectile, pressed long and thin
        // across its flight, an arrow of it. Grown by 1/sqrt(k) first, so it
        // keeps its area (its damage, `shotPower`) and only changes shape. A
        // look that draws a LINE down the flight instead (BOLT's strike, DAWN's
        // lance) sizes its width by `power`, which the press would thin to k:
        // handed power / k, the line keeps its width and only its zigzag and
        // flare are pressed straight.
        const k = ARROW_SQUISH;
        look.projectile(toolsIn(t, squished(from, stop, k, T)),
          { from, to: stop, delay: wind, seconds: travel, special: fx.special, size: (size * power) / Math.sqrt(k), power: power / k });
        return;
      }
      look.projectile(t, { from, to: stop, delay: wind, seconds: travel, special: fx.special, size: size * power, power });
    });
  }

  /** A curved cut drawn quickly through a point, then fading: a sweeping arc
   *  across `angle`, bulging to one side. */
  function arcCut(c: Pt, reach: number, angle: number, color: number, width: number, draw: number, hold: number, bulge = 0.35) {
    const g = new Graphics();
    into.add.addChild(g);
    const dx = Math.cos(angle) * reach, dy = Math.sin(angle) * reach;
    const p0 = { x: c.x - dx, y: c.y - dy }, p2 = { x: c.x + dx, y: c.y + dy };
    const ctrl = { x: c.x - dy * bulge * 2, y: c.y + dx * bulge * 2 };
    const at = (t: number): Pt => ({
      x: (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * ctrl.x + t * t * p2.x,
      y: (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * ctrl.y + t * t * p2.y,
    });
    effects.push({
      node: g, age: 0, delay: 0, tick: (age) => {
        const drawn = Math.min(1, age / draw);
        const fade = age <= draw ? 1 : Math.max(0, 1 - (age - draw) / hold);
        const pts: number[] = [];
        const n = 14;
        for (let i = 0; i <= n; i++) { const p = at((i / n) * drawn); pts.push(p.x, p.y); }
        g.clear();
        if (pts.length >= 4) {
          g.poly(pts, false).stroke({ width: width * 3, color, alpha: 0.25 * fade });
          g.poly(pts, false).stroke({ width, color, alpha: 0.9 * fade });
          g.poly(pts, false).stroke({ width: Math.max(1, width * 0.35), color: 0xffffff, alpha: fade });
        }
        return age < draw + hold;
      },
    });
  }

  /** Straight rakes drawn quickly, then fading — claw marks. */
  function rakes(c: Pt, reach: number, angle: number, color: number, count: number, gap: number, width: number) {
    const g = new Graphics();
    into.add.addChild(g);
    const ux = Math.cos(angle), uy = Math.sin(angle);
    const nx = -uy, ny = ux;
    const draw = 0.09, hold = 0.3;
    effects.push({
      node: g, age: 0, delay: 0, tick: (age) => {
        const drawn = Math.min(1, age / draw);
        const fade = age <= draw ? 1 : Math.max(0, 1 - (age - draw) / hold);
        g.clear();
        for (let i = 0; i < count; i++) {
          const off = (i - (count - 1) / 2) * gap;
          const sx = c.x - ux * reach + nx * off, sy = c.y - uy * reach + ny * off;
          const ex = sx + ux * reach * 2 * drawn, ey = sy + uy * reach * 2 * drawn;
          g.moveTo(sx, sy).lineTo(ex, ey).stroke({ width: width * 2.6, color, alpha: 0.25 * fade });
          g.moveTo(sx, sy).lineTo(ex, ey).stroke({ width, color, alpha: 0.95 * fade });
        }
        return age < draw + hold;
      },
    });
  }

  /** A summon materialising on its square as its strike lands. */
  function arrive(fx: Extract<LayerFx, { kind: "arrive" }>) {
    lookFor(fx.element, fx.variant).arrive(toolsFor(fx.element), fx.rect);
  }

  function slash(fx: Extract<LayerFx, { kind: "slash" }>) {
    const look = lookFor(fx.element, fx.variant);
    const t = toolsFor(fx.element);
    const c = centre(fx.rect);
    const k = Math.max(0.6, Math.min(2.2, fx.strength));
    // A melee hit's size is its damage, as a projectile's is (spell-fx.ts
    // `shotPower`): 1 for a typical blow, so the X a 4-point basic leaves is
    // the X it always was.
    const p = fx.power ?? 1;
    if (!fx.special) {
      // A BASIC MELEE HIT IS A SMALL X: two quick cuts crossing on the card,
      // in the element's colour, and a few sparks. Upright on screen whatever
      // direction the blow came from — tilted to the line of attack, a
      // diagonal blow turned it into a plus. Deliberately small and plain: it
      // happens every turn, and the element's signature mark is saved for a
      // Special. The owner asked for exactly this, for every element: only the
      // few sparks it throws are the element's own.
      // Its size follows the damage; its sparks do too, capped so a big hit
      // still leaves a light mark.
      const arm = Math.min(fx.rect.w, fx.rect.h) * 0.2 * (0.9 + k * 0.1) * p;
      const width = 3.5 * Math.min(1.5, Math.max(0.8, p));
      rakes(c, arm, Math.PI / 4, look.markColor, 1, 0, width);
      later(0.05, () => rakes(c, arm, -Math.PI / 4, look.markColor, 1, 0, width));
      look.xSparks(t, c, Math.min(14, Math.round(7 * k * p)));
      return;
    }
    // A Special gets its element's signature mark, sized to sit inside the
    // square so the card it lands on still reads underneath it. The cut runs
    // ACROSS the line of attack, a little off square so it reads as a swing
    // rather than a plus sign.
    // Grown with the damage, to 1.6x at most: past that a huge blow buries the
    // cards beside it.
    const reach = Math.min(fx.rect.w, fx.rect.h) * 0.5 * (0.85 + k * 0.15) * Math.min(1.6, p);
    look.mark(t, { rect: fx.rect, c, reach, angle: fx.angle, across: fx.angle + Math.PI / 2 + 0.45, k });
  }

  // ── WHAT A LOOK DRAWS WITH ────────────────────────────────────────────────
  // The primitives above, handed to an element's look (looks/types.ts) — one
  // set per element, built once, so a look never reaches the stage itself.

  /** A spark style as the particle system wants it — cached per style
   *  object, so a look spraying a hundred sparks from one constant does not
   *  allocate a hundred. */
  const sparkStyles = new WeakMap<SparkStyle, Style>();
  function asStyle(s: SparkStyle): Style {
    let st = sparkStyles.get(s);
    if (!st) {
      st = { ...s, sparks: 0, speed: [0, 0], life: [0, 0] };
      sparkStyles.set(s, st);
    }
    return st;
  }

  /** Something drawn by hand for `seconds`, cleared and redrawn each frame. */
  function draw(seconds: number, fn: (g: Graphics, t: number, dt: number) => void, opts?: { delay?: number; dark?: boolean }) {
    const g = new Graphics();
    (opts?.dark ? into.dark : into.add).addChild(g);
    effects.push({
      node: g, age: 0, delay: opts?.delay ?? 0, tick: (age, dt) => {
        const t = Math.min(1, age / seconds);
        g.clear();
        fn(g, t, dt);
        return t < 1;
      },
    });
  }

  const tools = new Map<Element, FxTools>();
  function toolsFor(element: Element): FxTools {
    let t = tools.get(element);
    if (t) return t;
    const st = STYLES[element] ?? STYLES.VOID;
    t = {
      element, style: st,
      get quality() { return quality; },
      emit, shot, glow, ring, band, charge, later, arcCut, rakes, bolt, draw,
      // One at a time, so thinned by chance: at quality 0.5, half are born.
      spark: (x, y, vx, vy, life, style, origin) => {
        if (quality < 1 && Math.random() > quality) return;
        spawnRaw(x, y, vx, vy, life, asStyle(style), origin?.x ?? x, origin?.y ?? y);
      },
      flash: (at, color, strength, delay = 0) => addFlash(at.x, at.y, { ...st, palette: [color, color] }, strength, delay),
      arcs: (at, palette, strength, n) => addArcs(at.x, at.y, { ...st, palette }, strength, n),
      rays: (at, palette, strength, n) => addRays(at.x, at.y, { ...st, palette }, strength, n),
    };
    tools.set(element, t);
    return t;
  }

  /** The same tools, drawing into `frame` (see `into`). A look goes on calling
   *  `t.*` from its own timers (`later`, a hand-drawn piece's frames), so each
   *  call sets the frame for as long as it runs and then puts it back. */
  function toolsIn(base: FxTools, frame: Frame): FxTools {
    const within = <R,>(fn: () => R): R => {
      const was = into;
      into = frame;
      try { return fn(); } finally { into = was; }
    };
    return {
      element: base.element, style: base.style,
      get quality() { return base.quality; },
      emit: (e) => within(() => base.emit(e)),
      spark: (x, y, vx, vy, life, style, origin) => within(() => base.spark(x, y, vx, vy, life, style, origin)),
      shot: (p) => within(() => base.shot(p)),
      glow: (r, color, peak, seconds, scale) => within(() => base.glow(r, color, peak, seconds, scale)),
      ring: (r, color, r0, r1, seconds, width) => within(() => base.ring(r, color, r0, r1, seconds, width)),
      band: (r, color, seconds) => within(() => base.band(r, color, seconds)),
      charge: (at, size, color, peak, seconds) => within(() => base.charge(at, size, color, peak, seconds)),
      flash: (at, color, strength, delay) => within(() => base.flash(at, color, strength, delay)),
      later: (seconds, fn) => base.later(seconds, () => within(fn)),
      arcCut: (c, reach, angle, color, width, draw, hold, bulge) =>
        within(() => base.arcCut(c, reach, angle, color, width, draw, hold, bulge)),
      rakes: (c, reach, angle, color, count, gap, width) => within(() => base.rakes(c, reach, angle, color, count, gap, width)),
      bolt: (a, b, core, halo, seconds) => within(() => base.bolt(a, b, core, halo, seconds)),
      arcs: (at, palette, strength, n) => within(() => base.arcs(at, palette, strength, n)),
      rays: (at, palette, strength, n) => within(() => base.rays(at, palette, strength, n)),
      draw: (seconds, fn, opts) => within(() => base.draw(seconds, fn, opts)),
    };
  }

  /** How flat a Ranger's shot is pressed across its flight: 1 is untouched. */
  const ARROW_SQUISH = 0.4;

  /** A frame pressing everything flat across the line from `a` to `b` by `k`:
   *  a point on the line stays where it is, one beside it is drawn `k` as far
   *  out. Two containers (light and shade), kept for at least `span` seconds
   *  and then for as long as anything drawn in them is still playing. */
  function squished(a: Pt, b: Pt, k: number, span: number): Frame {
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
    // Along the line x1, across it xk: u u^T + k n n^T, about `a`.
    const m = new Matrix(ux * ux + k * uy * uy, ux * uy * (1 - k), ux * uy * (1 - k), uy * uy + k * ux * ux);
    m.tx = a.x - (m.a * a.x + m.c * a.y);
    m.ty = a.y - (m.b * a.x + m.d * a.y);
    const add = new Container(), dark = new Container();
    add.setFromMatrix(m);
    dark.setFromMatrix(m);
    bursts.addChild(add);
    shade.addChild(dark);
    effects.push({
      node: add, age: 0, delay: 0, tick: (age) => {
        if (age < span + 8 && (age < span || add.children.length > 0 || dark.children.length > 0)) return true;
        dark.destroy();
        return false;
      },
    });
    return { add, dark, m };
  }

  /** ONE BAD EFFECT MUST NOT STOP THE REST. An effect that throws — a draw
   *  callback, a `later`, a look or a signature handed a moment it did not
   *  expect — is dropped on the spot. Uncaught, it escaped the frame loop and,
   *  never removed, threw again every frame after: every effect behind it in
   *  the list stopped for the rest of the match. The game is complete without
   *  any single effect (see `createImpactLayer`). Logged once per message. */
  const reported = new Set<string>();
  function dropped(err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (reported.has(msg)) return;
    reported.add(msg);
    console.error("[vfx] effect dropped:", err);
  }

  function play(fx: LayerFx) {
    try {
      playFx(fx);
    } catch (err) {
      dropped(err);
      wake();
    }
  }

  function playFx(fx: LayerFx) {
    const el = STYLES[fx.element] ?? STYLES.VOID;
    const look = LOOKS[fx.element] ?? LOOKS.VOID;
    const t = toolsFor(fx.element);
    switch (fx.kind) {
      case "heal":
        look.heal(t, fx.rect, fx.strength);
        break;
      case "shield":
        lookFor(fx.element, fx.variant).shield(t, fx.rect);
        break;
      case "status":
        status(fx.rect, fx.status, el);
        break;
      case "buff":
        emit({ count: 22, palette: [0xffe38a, 0xffc14a, 0xff9a2a], from: fx.rect, at: "bottom", dir: [-95, -85],
          speed: [180, 320], gravity: 0, drag: 0.2, life: [0.35, 0.6], size: [10, 3], streak: true });
        break;
      case "debuff":
        // Purple, not grey: a grey on this layer is a dull wash, not a colour.
        emit({ count: 22, palette: [0xc070ff, 0x8a48d0, 0x5a2a90], from: { ...fx.rect, h: fx.rect.h * 0.2 },
          dir: [85, 95], speed: [160, 280], gravity: 0, drag: 0.2, life: [0.35, 0.6], size: [10, 3], streak: true });
        break;
      case "move":
        look.move(t, fx.from, fx.to);
        break;
      case "wall":
        lookFor(fx.element, fx.variant).wall(t, fx.rect);
        break;
      case "wallBite": {
        const lk = lookFor(fx.element, fx.variant);
        if (lk.wallBite) lk.wallBite(t, fx.rect);
        else impactAt(fx.rect.x + fx.rect.w / 2, fx.rect.y + fx.rect.h / 2, fx.element, 1.1, fx.variant);
        break;
      }
      case "field":
        look.field(t, fx.rect, { fog: fx.fog });
        break;
      case "trapSet":
        look.trapSet(t, fx.rect);
        break;
      case "attack":
        attackIn(fx);
        break;
      case "slash":
        slash(fx);
        break;
      case "arrive":
        arrive(fx);
        break;
      case "signature":
        SIGNATURES[fx.key]?.land(t, fx);
        break;
      case "shieldHit":
        drawShieldHit(t, fx, fx.variant === "ice" && fx.element === "AQUA" ? ICE_STYLE : el);
        break;
      case "boardIncoming":
        boardIncoming(fx);
        break;
      case "boardFinale":
        boardFinale(fx);
        break;
      case "pulse":
        look.pulse(t, fx.rect);
        break;
      case "tick": {
        const f = fx;
        later(f.delay, () => (f.tick === "shield" ? look.shield(t, f.rect) : drawTick(t, f.rect, f)));
        break;
      }
      case "drain": {
        const f = fx;
        later(f.delay, () => drawDrain(t, f.from, f.to));
        break;
      }
    }
    wake();
  }

  let lastCount = 0;

  /** SHOWN ONLY WHILE IT DRAWS. This is the worker's canvas; the page's own
   *  layer copies its frames to one that never leaves the screen (`present`),
   *  and `setVisible` does nothing there. Idle, the canvas is hidden: between actions it
   *  has nothing to show, and a full-screen WebGL canvas left in the compositor
   *  with no fresh frame is a known source of a one-frame BLACK flash on phones
   *  — its drawing buffer is discarded after every present
   *  (`preserveDrawingBuffer: false`), so a re-composite of the page with no new
   *  frame drawn can put an empty buffer on screen. Keeping the buffer instead
   *  would cost a full-screen copy every frame an effect runs; hiding it costs
   *  nothing. A frame is drawn BEFORE it is shown, so it never comes back on a
   *  stale or discarded one, whenever in the frame this is called. */
  function wake() {
    if (app.ticker.started) return;
    if (live.length !== lastCount) {
      sparks.update();
      lastCount = live.length;
    }
    app.render();
    present();
    setVisible(true);
    app.ticker.start();
  }

  function update() {
    adapt(app.ticker.deltaMS);
    const dt = Math.min(app.ticker.deltaMS / 1000, 1 / 20); // a hitch must not teleport sparks
    for (let i = live.length - 1; i >= 0; i--) {
      const s = live[i];
      s.age += dt;
      if (s.age >= s.life) {
        // Swap-remove, keeping `live` and the container's child list aligned.
        const last = live.length - 1;
        live[i] = live[last];
        sparks.particleChildren[i] = sparks.particleChildren[last];
        live.pop();
        sparks.particleChildren.pop();
        pool.push(s);
        continue;
      }
      const st = s.style;
      if (st.swirl) {
        const dx = s.p.x - s.ox, dy = s.p.y - s.oy;
        const r = Math.hypot(dx, dy) || 1;
        s.vx += (-dy / r) * st.swirl * dt;
        s.vy += (dx / r) * st.swirl * dt;
      }
      s.vy += st.gravity * dt;
      const keep = Math.pow(st.drag, dt);
      s.vx *= keep;
      s.vy *= keep;
      s.p.x += s.vx * dt;
      s.p.y += s.vy * dt;
      const t = s.age / s.life;
      const size = s.s0 + (s.s1 - s.s0) * t;
      if (st.streak) {
        const v = Math.hypot(s.vx, s.vy);
        s.p.rotation = Math.atan2(s.vy, s.vx);
        s.p.scaleX = (size * (1 + v * 0.01)) / TEX;
        s.p.scaleY = (size * 0.5) / TEX;
      } else {
        s.p.scaleX = s.p.scaleY = size / TEX;
      }
      const pal = st.palette;
      s.p.tint = pal[Math.min(pal.length - 1, Math.floor(t * pal.length))];
      s.p.alpha = Math.pow(1 - t, 1.4);
    }
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i];
      if (e.delay > 0) { e.delay -= dt; continue; }
      e.age += dt;
      let going = false;
      try { going = e.tick(e.age, dt); } catch (err) { dropped(err); }
      if (!going) {
        e.node?.destroy();
        effects.splice(i, 1);
      }
    }
    if (live.length !== lastCount) {
      sparks.update();
      lastCount = live.length;
    }
    // Idle -> no render loop at all, and out of the compositor (see `wake`).
    // This frame still renders (the render listener runs after this one), so
    // the canvas is left empty, not frozen on the last sparks.
    if (live.length === 0 && effects.length === 0) {
      app.ticker.stop();
      setVisible(false);
    }
  }
  app.ticker.add(update);
  // After the renderer's own listener (LOW), in the same task: a WebGL buffer is
  // only good to copy until the browser takes it.
  app.ticker.add(() => present(), undefined, UPDATE_PRIORITY.UTILITY);

  /** A damage burst at a point — the element's own, or an icy card's ice. */
  function impactAt(x: number, y: number, element: Element, strength = 1, variant?: LookVariant) {
    const st = variant === "ice" && element === "AQUA" ? ICE_STYLE : STYLES[element] ?? STYLES.VOID;
    const k = Math.max(0.5, Math.min(2.4, strength));
    if (st.implode) {
      // Gather first, burst when they arrive — the one element whose hit
      // has a wind-up, because shadow collapsing IN is what DUSK is.
      const n = Math.round(st.sparks * 0.5 * k * quality);
      for (let i = 0; i < n; i++) spawnSpark(x, y, st, k, rand(0, Math.PI * 2), true);
      const later = new Graphics();
      bursts.addChild(later);
      effects.push({
        node: later, age: 0, delay: 0.26, tick: () => {
          burst(x, y, st, k, Math.round(st.sparks * k));
          addFlash(x, y, st, k);
          addRing(x, y, st, k);
          return false;
        },
      });
    } else {
      burst(x, y, st, k, Math.round(st.sparks * k));
      addFlash(x, y, st, k);
      if (st.rings !== false) {
        addRing(x, y, st, k);
        addRing(x, y, st, k * 0.6, 0.08);
      }
    }
    if (st.arcs) addArcs(x, y, st, k, st.arcs);
    if (st.rays) addRays(x, y, st, k, st.rays);
    if (st.embers) {
      // The second wave: slow, rising, long-lived. It is what a hit leaves
      // behind, and it is most of why the burst feels like it had weight.
      const ember: Style = { ...st, speed: [40, 160], gravity: -120, life: [0.8, 1.6], size: [7, 2], streak: false };
      burst(x, y, ember, k, Math.round(st.embers * k));
    }
    lookFor(element, variant).impactAccent?.(toolsFor(element), { x, y }, k);
    wake();
  }

  return {
    impact: impactAt,
    play,
    get live() { return live.length; },
    get quality() { return quality; },
    fps: () => app.ticker.FPS,
    setCap(n) { cap = n; },
    resize(width, height) { app.renderer.resize(width, height); },
    signature(key) {
      const s = SIGNATURES[key];
      return s ? { shake: s.shake ?? 1.2, lunge: s.lunge ?? true, settle: s.settle ?? 1.2 } : null;
    },
    destroy() {
      app.ticker.stop();
      app.destroy(true, { children: true });
      onScreen?.remove();
    },
  };
}

function noopLayer(): ImpactLayer {
  return { impact() {}, play() {}, live: 0, quality: 1, fps: () => 0, setCap() {}, signature: () => null, destroy() {} };
}
