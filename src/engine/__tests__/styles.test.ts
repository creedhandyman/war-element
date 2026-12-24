/** Guards on the stylesheet itself.
 *
 *  styles.css is 3,000 lines carrying heavy prose comments, and a comment that
 *  does not balance is close to invisible: the browser drops from the error to
 *  the next recoverable point, so a rule stops applying while the file still
 *  LOOKS right. That happened twice while landing the mobile redesign — once
 *  killing the whole sheet (every custom property resolved empty), once
 *  silently disabling two rules and leaving a popover clipped off the left edge
 *  of the screen. Neither was caught by tsc, by the engine tests, or by the
 *  Vite build, because none of them parse CSS.
 *
 *  ONE scanner does all the checks, and it skips COMMENTS BEFORE STRINGS. That
 *  order is the whole trick: this file's comments are English prose full of
 *  apostrophes ("the bar's height"), and a scanner that looks for strings first
 *  treats one as a quote, swallows everything to the next apostrophe, and
 *  miscounts whatever braces were in between. The first version of this test
 *  made exactly that mistake and reported a phantom imbalance.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Read from DISK, not through Vite.  looks
// tidier and is a trap: Vitest stubs CSS imports, so it hands back an EMPTY
// STRING and every check below passes against nothing. Three of these guards
// did exactly that, silently, until the fourth — which asserts specific values
// exist rather than that nothing is wrong — failed and gave it away.
// (Types for these two come from src/node-shims.d.ts.)
import { RARITY_STYLE } from "../../ui/shared";

const CSS = readFileSync(join(__dirname, "..", "..", "ui", "styles.css"), "utf8");
const BACKSLASH = String.fromCharCode(92);

interface Scan {
  /** Lines carrying a `*​/` that closes nothing. */
  strayCommentCloses: number[];
  /** Comment left open at EOF. */
  unclosedComment: boolean;
  /** Lines where a `}` closes nothing. */
  strayBraceCloses: number[];
  /** Blocks left open at EOF. */
  unclosedBraces: number;
  /** Every z-index declaration found in real CSS (not in a comment). */
  zIndexValues: { line: number; value: number }[];
}

function scan(src: string): Scan {
  const out: Scan = {
    strayCommentCloses: [], unclosedComment: false,
    strayBraceCloses: [], unclosedBraces: 0, zIndexValues: [],
  };
  let i = 0, line = 1, depth = 0, inComment = false, decl = "";
  while (i < src.length) {
    const c = src[i];
    if (c === "\n") { line++; i++; decl += " "; continue; }

    // Comments first — see the header.
    if (!inComment && src.startsWith("/*", i)) { inComment = true; i += 2; continue; }
    if (inComment) {
      if (src.startsWith("*/", i)) { inComment = false; i += 2; } else { i++; }
      continue;
    }
    if (src.startsWith("*/", i)) { out.strayCommentCloses.push(line); i += 2; continue; }

    // Strings, only once we know we are in real CSS.
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === BACKSLASH ? 2 : 1;
      i = j + 1;
      continue;
    }

    if (c === "{") { depth++; decl = ""; i++; continue; }
    if (c === "}") {
      if (depth === 0) out.strayBraceCloses.push(line);
      else depth--;
      decl = "";
      i++;
      continue;
    }
    if (c === ";") {
      const m = /z-index:\s*([0-9]+)\s*(?:!important)?\s*$/.exec(decl.trim());
      if (m) out.zIndexValues.push({ line, value: Number(m[1]) });
      decl = "";
      i++;
      continue;
    }
    decl += c;
    i++;
  }
  out.unclosedComment = inComment;
  out.unclosedBraces = depth;
  return out;
}

const S = scan(CSS);

describe("the guard is actually reading the stylesheet", () => {
  // Every check below is an assertion that something is ABSENT, and absence is
  // exactly what an empty string gives you. This one asserts presence, so the
  // suite can never again pass because it read nothing.
  it("loaded a stylesheet with real content in it", () => {
    expect(CSS.length).toBeGreaterThan(50_000);
    expect(CSS).toContain("--z-modal");
    expect(S.zIndexValues.length).toBeGreaterThan(30);
  });
});

describe("styles.css structure", () => {
  it("has no comment that closes nothing, and none left open", () => {
    expect({ strays: S.strayCommentCloses, unclosed: S.unclosedComment })
      .toEqual({ strays: [], unclosed: false });
  });

  it("has balanced braces", () => {
    // An unbalanced brace inside a @media block silently drops every rule after
    // it OUT of the query, which is how a phone-only rule reaches desktop.
    expect({ strays: S.strayBraceCloses, unclosed: S.unclosedBraces })
      .toEqual({ strays: [], unclosed: 0 });
  });

  it("keeps every cross-component z-index on the named ladder", () => {
    // The bottom nav has shipped underneath an overlay three times. A raw
    // z-index is legal only as a small sort order INSIDE a component, where it
    // cannot escape its own stacking context; anything reaching into the
    // full-screen band has to come from a --z-* variable, where the ordering is
    // written down and the gaps are too wide to squeeze a new number into.
    const raw = S.zIndexValues.filter((z) => z.value >= 100);
    expect(raw).toEqual([]);
  });

  it("declares the z-layer ladder in strictly increasing order", () => {
    const LADDER = ["--z-queue", "--z-hand", "--z-frame", "--z-drawer", "--z-sheet",
                    "--z-vfx", "--z-hud", "--z-overlay", "--z-nav", "--z-toast", "--z-guide",
                    "--z-modal", "--z-rotate"];
    const values = LADDER.map((name) => {
      const m = new RegExp(`${name}:\\s*(\\d+)`).exec(CSS);
      return { name, value: m ? Number(m[1]) : NaN };
    });
    expect(values.filter((v) => Number.isNaN(v.value))).toEqual([]);
    const ordered = values.every((v, i) => i === 0 || v.value > values[i - 1].value);
    expect({ ordered, values: values.map((v) => `${v.name}=${v.value}`) })
      .toEqual({ ordered: true, values: values.map((v) => `${v.name}=${v.value}`) });
  });
});

describe("the CSS tier and the JS that mirrors it", () => {
  it("agree on where the stacked layout starts", () => {
    // These are two literals in two files that MUST match. When they drifted —
    // the CSS widened to the grid's real minimum, the JS stayed at 760px — an
    // 853px phone got the strip from CSS and no click handler from JS, so the
    // battle log rendered as a tap target that did nothing. A comment saying
    // "mirror this exactly" did not prevent it; this does.
    const css = readFileSync(join(__dirname, "../../ui/styles.css"), "utf8");
    const app = readFileSync(join(__dirname, "../../ui/App.tsx"), "utf8");

    const fromJs = app.match(/const PORTRAIT_QUERY = "([^"]+)"/)?.[1];
    expect(fromJs, "PORTRAIT_QUERY not found in App.tsx").toBeTruthy();

    // The stacked tier is the one media block that sets --hud-budget.
    const queries = [...css.matchAll(/@media ([^{]+)\{/g)].map((m) => m[1].trim());
    // `\(*` rather than `\(`: the tier gained a grouping paren when the
    // short-and-narrow arm was added — `and ((min-height: 541px) or ...)`. The
    // finder locates the block; the assertion below is what pins its text.
    const stacked = queries.filter((q) => /max-width:\s*\d+px\)?\s+and\s+\(*min-height:\s*541px/.test(q));
    expect(stacked, "no stacked-tier @media found").toHaveLength(1);

    expect(stacked[0], `CSS tier "${stacked[0]}" vs JS "${fromJs}"`).toBe(fromJs);
  });
});

describe("the rarity palette has ONE source", () => {
  it("styles.css `--rar-*` matches RARITY_STYLE exactly", () => {
    // The TSX sets rarity colours inline from RARITY_STYLE; the CSS sets them
    // from `--rar-*`. Nothing makes those agree except this test, and before it
    // existed the sheet carried FIVE different rarity palettes — with mythic as
    // #d08bff (violet) and epic as #6aa6ff (blue) in four of them, when the
    // canonical epic IS the violet. A Mythic read as an Epic in the spell rows,
    // the shop grid and the pack chips simultaneously.
    for (const [rarity, { color }] of Object.entries(RARITY_STYLE)) {
      if (rarity === "common") continue; // not a pack/deck rarity; no token
      const m = CSS.match(new RegExp(`--rar-${rarity}:\s*([^;]+);`));
      expect(m, `styles.css has no --rar-${rarity}`).toBeTruthy();
      expect(m![1].trim().toLowerCase(), `--rar-${rarity} vs RARITY_STYLE`)
        .toBe(color.toLowerCase());
    }
  });

  it("no rule hardcodes a rarity colour instead of using the token", () => {
    // Every one of the five palettes got there by someone writing a hex next to
    // `.r-mythic` rather than reaching for the shared value. The rules may only
    // name the token.
    const offenders: string[] = [];
    for (const line of CSS.split("\n")) {
      if (!/\.r-(rare|epic|legendary|mythic)\b/.test(line)) continue;
      if (/#[0-9a-f]{3,8}\b/i.test(line) && !/--rar-/.test(line)) offenders.push(line.trim());
    }
    expect(offenders).toEqual([]);
  });
});


describe("a foil is one finish, everywhere", () => {
  const nlChar = String.fromCharCode(10);
  /** The declaration block of a rule, by selector. */
  const rule = (sel: string) => {
    // Anchored to a LINE START. A bare indexOf(".foil::after {") also matches
    // ".cd-art.foil::after {" - a different rule, three lines above, whose whole
    // body is one border-radius - and the test then reports that the foil has no
    // gradient. Any selector that ENDS with the one asked for is a false hit.
    const at = CSS.indexOf(nlChar + sel + " {");
    expect(at, `no rule for ${sel}`).toBeGreaterThan(-1);
    const open = CSS.indexOf("{", at);
    let depth = 0;
    for (let i = open; i < CSS.length; i++) {
      if (CSS[i] === "{") depth++;
      else if (CSS[i] === "}" && --depth === 0) return CSS.slice(open + 1, i);
    }
    throw new Error(`unterminated rule ${sel}`);
  };
  /** Its gradient, with comments and whitespace flattened out so only the
   *  colour stops are compared. */
  const gradient = (sel: string) => {
    const body = rule(sel).replace(/\/\*[\s\S]*?\*\//g, "");
    const at = body.indexOf("linear-gradient(");
    expect(at, `no gradient in ${sel}`).toBeGreaterThan(-1);
    let depth = 0;
    for (let i = body.indexOf("(", at); i < body.length; i++) {
      if (body[i] === "(") depth++;
      else if (body[i] === ")" && --depth === 0)
        return body.slice(at, i + 1).replace(/\s+/g, " ").trim();
    }
    throw new Error(`unterminated gradient in ${sel}`);
  };

  it("shines the same sheen in a fight as in the collection", () => {
    // `.tk-foil` used to be a DIMMED copy of `.foil::after` - same shape, lower
    // opacities - so the same card read as two different finishes depending on
    // which screen you were looking at. They are one gradient now, and this is
    // what stops the two drifting apart again the next time either is tuned.
    // (The fight's sheen is `.foil-sheen::before` now - the token's and the
    // hand's - because it moves on transform; see the next test.)
    expect(gradient(".foil-sheen::before")).toBe(gradient(".foil::after"));
  });

  it("keeps the sweep in step with the tile it was derived from", () => {
    // The one-tile shift in `foilSweep` is computed from a 260% tile. A rule
    // that animates with foilSweep and sizes its tile differently does not look
    // slightly off, it snaps back mid-loop - which is the flicker the comment
    // above the keyframes exists to explain.
    const body = rule(".foil::after");
    expect(body, ".foil::after rides foilSweep").toContain("foilSweep");
    expect(body, ".foil::after sizes its tile to match").toContain("260% 100%");
  });

  it("slides the fight's sheen exactly one tile, on transform", () => {
    // The same rule for the transform version: the sheen IS one tile, 260% of
    // the card, so a loop must carry it exactly its own width - 100% - or it
    // snaps back mid-loop. And it must move on `transform`, never on
    // background-position: a foil on the board repainted the board's whole
    // layer every frame of a match (54 fps -> 31 on a full 5x5 in Edge).
    const body = rule(".foil-sheen::before");
    expect(body, "the sheen is one 260% tile").toMatch(/width:\s*260%/);
    expect(body, "rides foilSlide").toContain("foilSlide");
    const at = CSS.indexOf("@keyframes foilSlide");
    expect(at, "no foilSlide keyframes").toBeGreaterThan(-1);
    const open = CSS.indexOf("{", at);
    let depth = 0, end = open;
    for (let i = open; i < CSS.length; i++) {
      if (CSS[i] === "{") depth++;
      else if (CSS[i] === "}" && --depth === 0) { end = i; break; }
    }
    const kf = CSS.slice(at, end);
    const xs = [...kf.matchAll(/translateX\((-?[\d.]+)%\)/g)].map((m) => Number(m[1]));
    expect(xs, "from and to, as translateX percentages").toHaveLength(2);
    expect(xs[1] - xs[0], "one tile of travel").toBe(100);
    expect(kf, "nothing but transform moves").not.toMatch(/background/);
  });
});

// An always-on animation is a battery decision, not a style one.
//
// Reported from the device as heat and lag. 22 of the sheet's 34 infinite
// animations animated `box-shadow`, which cannot be GPU-composited: every frame
// the browser repaints the element AND recomputes the blur on the main thread.
// The worst were the BOARD STATES — every movable card wears `.movable` and
// every legal destination wears `.legal`, so a dozen-plus tiles on a 5x5 board
// repainted at 60fps while the player sat still deciding.
//
// The five board cues now paint their shadow ONCE onto `.slot-glow` and animate
// only its opacity. These two tests are what stop that drifting back.
describe("board-state cues are composited, not repainted", () => {
  const NL = String.fromCharCode(10);
  /** Keyframe name -> the properties it animates. */
  const keyframes = (): Record<string, string[]> => {
    const out: Record<string, string[]> = {};
    const re = /@keyframes\s+([\w-]+)\s*\{/g;
    for (let m = re.exec(CSS); m; m = re.exec(CSS)) {
      const open = m.index + m[0].length - 1;
      let depth = 0, end = open;
      for (let i = open; i < CSS.length; i++) {
        if (CSS[i] === "{") depth++;
        else if (CSS[i] === "}" && --depth === 0) { end = i; break; }
      }
      out[m[1]] = [...new Set(
        [...CSS.slice(open, end).matchAll(/([a-zA-Z-]+)\s*:/g)].map((p) => p[1]),
      )].sort();
    }
    return out;
  };
  const GPU = new Set(["transform", "opacity", "translate", "scale", "rotate"]);

  it("no slot STATE animates the slot itself", () => {
    // The cue moved to a child layer; an `animation` back on `.slot.<state>`
    // means a shadow is being repainted again.
    for (const state of ["acting", "legal", "movable", "target", "preview"]) {
      const line = CSS.split(NL).find((l) => l.startsWith(`.slot.${state} {`));
      expect(line, `no rule for .slot.${state}`).toBeTruthy();
      expect(line, `.slot.${state} animates itself again`).not.toContain("animation:");
    }
  });

  it("the glow layer animates opacity and nothing else", () => {
    expect(keyframes().glowpulse, "glowpulse must stay compositable").toEqual(["opacity"]);
    // Every `.slot-glow` rule drives that one keyframe.
    for (const l of CSS.split(NL).filter((l) => l.includes("> .slot-glow")))
      expect(CSS.slice(CSS.indexOf(l)).slice(0, 400), l).toContain("glowpulse");
  });

  it("the set of always-on animations that force a repaint does not grow", () => {
    // A ratchet, not a ban: these are the ones that were already here, several
    // of them on rare or short-lived elements where the cost is fine. What is
    // NOT fine is adding a new one without noticing, which is how the board got
    // into this state. A new name here means: animate opacity on a layer, or
    // add it to this list deliberately.
    const kf = keyframes();
    const used = [...new Set(
      [...CSS.matchAll(/animation:\s*([\w-]+)[^;]*infinite/g)].map((m) => m[1]),
    )];
    const repaints = used
      .filter((n) => (kf[n] ?? ["?"]).some((p) => !GPU.has(p)))
      .sort();
    // Down from seventeen. What is left is off the battle screen: the boss
    // detail sheet, the guide ring, the pack reveal, and the collection's foil
    // (the fight's foil slides on transform - `.foil-sheen`). The battle's
    // own pulses went to opacity layers, measured in Edge: a 7x7 four-way went
    // from 26 fps to 55, a full 5x5 of foils from 31 to 54.
    expect(repaints).toEqual(["bdrage", "foilSweep", "gd-pulse", "rarBreathe"]);
  });

  it("no battle cue animates the element it sits on", () => {
    // The standing cues and the ready-glows all hold their dim end still on
    // the element and pulse the rest on a child layer's opacity. An
    // `animation` back on one of these rules is a repaint every frame again -
    // and the cue on a tile repaints the BOARD's layer, not just the tile.
    const RULES = CSS.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const sel of [
      ".slot.contested", ".slot.obj-contested", ".slot.dom-well", ".slot.blast",
      ".boss-clock.now", ".token.acting", ".qrow.next", ".hcard.summonable",
      ".spellchip.ready", ".bbtn.spec.ready", ".bbtn.tal.ready",
      ".spellbook-toggle.has-ready", ".st-sp.can-move",
    ]) {
      const at = RULES.indexOf(NL + sel + " {");
      expect(at, `no rule for ${sel}`).toBeGreaterThan(-1);
      const body = RULES.slice(at, RULES.indexOf("}", at));
      expect(body, `${sel} animates itself again`).not.toMatch(/animation\s*:/);
    }
  });

  it("the standing cues pulse on their own layer", () => {
    const kf = keyframes();
    for (const sel of [".slot.contested", ".slot.obj-contested", ".slot.dom-well", ".slot.blast"]) {
      const at = CSS.indexOf(NL + sel + " > .slot-cue {");
      expect(at, `no cue for ${sel}`).toBeGreaterThan(-1);
      const body = CSS.slice(at, CSS.indexOf("}", at));
      const name = /animation:\s*([\w-]+)/.exec(body)?.[1] ?? "";
      expect(kf[name], `${sel}'s cue animates ${name}`).toEqual(["opacity"]);
    }
  });

  it("draws the tile sigil from a raster mask", () => {
    // The SVG was HALF of every battle step's GPU raster time on a full 5x5
    // (vector paths, two of them dashed, re-run for every tile at the screen's
    // full density). A PNG of the same shape costs next to nothing. Pointing
    // the mask back at the SVG would look identical and quietly bring it back.
    const at = CSS.indexOf(NL + ".slot::before {");
    expect(at, "no .slot::before rule").toBeGreaterThan(-1);
    const body = CSS.slice(at, CSS.indexOf("}", at));
    expect(body).toMatch(/mask:\s*url\("\/tile-sigil\.png"\)/);
    expect(body).not.toContain("tile-sigil.svg");
    expect(readdirSync(join(__dirname, "..", "..", "..", "public"))).toContain("tile-sigil.png");
  });
});

describe("a seat's two channels agree", () => {
  // The token shows its owner twice — the suit GLYPH and the tint on the card
  // NAME — and the stylesheet's own comment is about keeping those together:
  // "an orange spade over a red name is two different players as far as a
  // glance is concerned."
  //
  // Suits are dealt per match now, so the glyph follows the DEAL. These rules
  // used to key off the SEAT (`.token.seat-p1 > .tk-name`), which was the same
  // thing only while P1 was always spades — after the deal it put a violet
  // spade over an orange name on the very first hand that moved. Keyed to the
  // suit, both channels read the same fact.
  const SUITS = ["spade", "club", "diamond", "heart"] as const;
  // RULES ONLY. This file is mostly prose, and the comment above quotes the old
  // selector by name — a plain substring search matched its own explanation and
  // reported a stale rule that does not exist. Caught by this test on its first
  // run, which is the argument for stripping rather than for softening it.
  const RULES = CSS.replace(/\/\*[\s\S]*?\*\//g, "");

  it("tints the card name by the SUIT the seat is playing, not by its seat", () => {
    for (const suit of SUITS) {
      expect(RULES, `${suit} name tint`).toContain(`.tk-name.suit-${suit}`);
      expect(RULES, `${suit} glyph tint`).toContain(`.tk-suit.suit-${suit}`);
    }
    // The seat-keyed version must be gone, or a stale rule of equal specificity
    // decides the colour by source order instead.
    for (const seat of ["p1", "p2", "p3", "p4"])
      expect(RULES, `stale seat rule for ${seat}`).not.toContain(`.token.seat-${seat} > .tk-name`);
  });

  it("has an alternate shade for a suit two seats share", () => {
    // A hero is chosen per squad, so two decks can choose the same one and two
    // seats can show the same glyph. The shape has stopped identifying anyone
    // at that point, so the colour has to — every suit needs a second shade,
    // defined once and used by both channels.
    for (const suit of SUITS) {
      expect(RULES, `--suit-${suit}-alt defined`).toContain(`--suit-${suit}-alt:`);
      expect(RULES, `${suit} alt name tint`).toContain(`.tk-name.suit-${suit}-alt`);
      expect(RULES, `${suit} alt glyph tint`).toContain(`.tk-suit.suit-${suit}-alt`);
    }
  });

  it("draws both channels from one variable per suit", () => {
    for (const suit of SUITS) {
      expect(RULES, `--suit-${suit} defined once`).toContain(`--suit-${suit}:`);
      // Both rules read the variable rather than repeating a literal — the
      // whole reason the variables were introduced.
      const uses = RULES.split(`var(--suit-${suit})`).length - 1;
      expect(uses, `--suit-${suit} is used by both channels`).toBeGreaterThanOrEqual(2);
    }
  });
});

// THE ATTACK SPOTLIGHT MAKES NO GPU LAYER BETWEEN TURNS. The card taking its
// turn used to throb — an infinite transform animation on the card itself —
// and the spotlight moves every step, so every turn made a layer for the new
// card and broke the last one's: churn at the moment between actions, the
// usual trigger for a phone's one-frame flicker. Measured on the real Board in
// Edge (damage numbers aside): 25 layers made or broken over six turns before,
// none now. The throb lives on `.board-spot`, one element for the battle.
describe("the attack spotlight holds its layers still", () => {
  const NL = String.fromCharCode(10);
  const rule = (sel: string) => {
    const at = CSS.indexOf(`${NL}${sel} {`);
    expect(at, `no rule for ${sel}`).toBeGreaterThan(-1);
    return CSS.slice(at, CSS.indexOf("}", at));
  };
  const z = (sel: string) => Number(/z-index:\s*(\d+)/.exec(rule(sel))?.[1]);
  const animated = (name: string) => {
    const open = CSS.indexOf("{", CSS.indexOf(`@keyframes ${name}`));
    let depth = 0, end = open;
    for (let i = open; i < CSS.length; i++) {
      if (CSS[i] === "{") depth++;
      else if (CSS[i] === "}" && --depth === 0) { end = i; break; }
    }
    return [...new Set([...CSS.slice(open, end).matchAll(/([a-zA-Z-]+)\s*:/g)].map((m) => m[1]))].sort();
  };

  it("the lifted card holds still", () => {
    expect(rule(".token.attacking")).not.toContain("animation");
    expect(rule(".token.attacking")).toMatch(/[\s;{]scale:\s*1\.\d+/);
  });

  it("the pulse is on the spot, and animates only what the compositor moves", () => {
    expect(rule(".board-spot")).toContain("spotpulse");
    expect(animated("spotpulse")).toEqual(["opacity", "scale"]);
  });

  it("the spot sits over every card and under the numbers", () => {
    // A slot is not a stacking context: a card drawn above a GPU layer it
    // overlaps is pulled onto a layer of its own to stay above it.
    expect(z(".board-spot")).toBeGreaterThan(z(".token.attacking"));
    expect(z(".board-spot")).toBeGreaterThan(z(".token.lunging.fx-up"));
    expect(z(".board-spot")).toBeLessThan(z(".fx-float"));
    expect(z(".board-spot")).toBeLessThan(z(".fx-dmg-stack"));
  });

  it("reduced motion holds the pulse still", () => {
    expect(CSS).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.board-spot\s*\{\s*animation:\s*none;?\s*\}/);
  });
});

// THE HAND CARD'S PLATE IS PLACED, NOT FLOWED. The shared art rule
// `.carded > *:not(.card-art) { position: relative }` out-specifies a bare
// `.hc-plate { position: absolute }`, and for months it dropped the plate, the
// cost gem and the foil mark into the flow: on a phone's 82px card the stat
// row hung out below the card — wrapped, over the action bar and under the
// gold and magic coins. Only a selector that outranks the art rule holds.
describe("the hand card's plate sits on the card", () => {
  it("plate, gem and foil mark are positioned by a selector that outranks .carded > *", () => {
    for (const piece of ["hc-plate", "hc-cost", "foil-tag"])
      expect(CSS, piece).toMatch(new RegExp(`\.hcard\.carded > \.${piece} \{ position: absolute`));
  });

  it("the highlighted-card readout is a phone/tablet element, hidden elsewhere", () => {
    expect(CSS).toMatch(/\n\.hand-readout \{ display: none; \}/);
  });
});

// THE STORY MAP FITS ITS COLUMN. `.story-canvas` was `width: 100%` plus a 24px
// margin, a box wider than the column holding it: the map column scrolled
// sideways (558 wide, 582 of scroll) and could be left scrolled with the map's
// left edge cut off, and on a phone the 16px margin was dead. The width now
// subtracts the gutter on both sides, and both read ONE variable — so a tier
// that sets a bare margin or width moves half of the pair and is refused here.
describe("the story map fits its column", () => {
  // Every rule for exactly `.story-canvas` (not `.story-canvas.arted`), with
  // comments stripped so prose about the old rule cannot satisfy a check.
  const bare = CSS.replace(/\/\*[\s\S]*?\*\//g, "");
  const [base, ...tiers] = [...bare.matchAll(/(?:^|\n)\s*\.story-canvas\s*\{([^}]*)\}/g)].map((m) => m[1]);

  it("is the column less its gutter on both sides, and a tier moves only the gutter", () => {
    expect(tiers.length, "the phone tier's rule").toBeGreaterThan(0);
    expect(base).toMatch(/[\s;]margin:\s*var\(--map-gutter\);/);
    expect(base).toMatch(/[\s;]width:\s*calc\(100% - 2 \* var\(--map-gutter\)\);/);
    for (const tier of tiers) {
      expect(tier).toMatch(/--map-gutter:/);
      expect(tier).not.toMatch(/(?:^|[\s;])(?:margin(?:-left|-right|-inline(?:-start|-end)?)?|width)\s*:/);
    }
  });

  it("never grows: a flex item that grows stretches the painted map out of shape", () => {
    expect(base).toMatch(/[\s;]flex:\s*none;/);
    for (const tier of tiers) expect(tier).not.toMatch(/(?:^|[\s;])flex(?:-grow)?\s*:/);
  });
});

// THE MAP'S ROADS KEEP THEIR WIDTH. The road SVG shares the nodes' percentage
// coordinates through viewBox 0 0 100 100 + preserveAspectRatio="none", which
// SCALES a stroke along with the box: without `vector-effect: non-scaling-stroke`
// a 2-wide trail renders as a ~20px slab. It was learned on a phone once, for
// the old straight edges, and the roads became two new stroked classes — so
// every stroked class under `.story-edges` must carry it on its base rule.
describe("the story map's roads keep their width", () => {
  const RULES = CSS.replace(/\/\*[\s\S]*?\*\//g, "");
  const stroked = [...new Set(
    [...RULES.matchAll(/\.story-edges\s+\.([\w-]+)[^{]*\{[^}]*stroke-width/g)].map((m) => m[1]),
  )];

  it("draws the roads as a casing and a trail", () => {
    expect(stroked).toContain("trail-case");
    expect(stroked).toContain("trail");
  });

  it("every stroked road class holds its width against the viewBox", () => {
    for (const cls of stroked) {
      const base = new RegExp(`\\.story-edges \\.${cls} \\{([^}]*)\\}`).exec(RULES)?.[1];
      expect(base, `no base rule for .story-edges .${cls}`).toBeTruthy();
      expect(base, `.story-edges .${cls}`).toMatch(/vector-effect:\s*non-scaling-stroke/);
    }
  });
});

// A SPELL OR A BIG SUMMON IS NOT A BLACK SCREEN (owner, 2026-12-24: "so many
// black frames in battle make it smooth"). The two full-screen flashes were
// 82-94% black, blurred every frame, and ran their fade while the first frame
// was still being built, so the screen froze and then cut to black.
describe("the full-screen flashes dim the board and fade in", () => {
  const rule = (sel: string) => {
    const at = CSS.search(new RegExp(`(^|\\n)\\${sel} \\{`));
    expect(at, `no rule for ${sel}`).toBeGreaterThan(-1);
    return CSS.slice(at, CSS.indexOf("}", at));
  };

  it("no scrim is darker than 70% black", () => {
    for (const sel of [".castflash", ".announce"]) {
      const blacks = [...rule(sel).matchAll(/rgba\(4,\s*4,\s*8,\s*([\d.]+)\)/g)].map((m) => Number(m[1]));
      expect(blacks.length, sel).toBe(2);
      expect(Math.max(...blacks), sel).toBeLessThanOrEqual(0.7);
    }
  });

  it("nothing on them is blurred, and they wait paused until they can be drawn", () => {
    for (const sel of [".castflash", ".castflash-burst", ".castflash-card", ".announce", ".announce-burst", ".announce-stack"])
      expect(rule(sel), sel).not.toContain("filter:");
    expect(CSS).toMatch(/\.castflash:not\(\.go\), \.castflash:not\(\.go\) \*, \.announce:not\(\.go\), \.announce:not\(\.go\) \* \{ animation-play-state: paused; \}/);
    // Paused at 1%, not 0: a fully clear layer is skipped, and its first real
    // frame would be built during the fade after all.
    for (const k of ["castflash-scrim", "castflash-burst", "castflash-card", "announce-scrim", "announce-in"])
      expect(CSS.slice(CSS.indexOf(`@keyframes ${k} `)), k).toMatch(/^[^}]*?0% \{[^}]*opacity: 0\.01/);
  });
});
