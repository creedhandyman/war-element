// A FULL HOME ROW STILL SAYS WHAT YOU CAN PAY FOR. Owner, 2026-12-20: "move up
// the home row full text to not cover the card cost and leave a indicator of
// the card being affordable". Under the full-row veil every card used to wear
// the same `noroom` class, so a card you could afford and one you could not
// looked identical. Each now also carries `payable` or `nogold` (styles.css
// gives the first its gold ring and the second the unaffordable red one).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Hand } from "../../ui/Hand";
import { effectiveSummonCost } from "../index";
import type { GameState } from "../types";
import { place, prepState } from "./helpers";

function fullRow(): GameState {
  const s = prepState();
  for (const [col, id] of ["dusk_crow", "dusk_haunt", "dusk_rip", "dusk_doom"].entries())
    place(s, id, "P1", 3, col);
  s.players.P1.hand = [
    { handId: "cheap", defId: "pyro_flamehound" },
    { handId: "dear", defId: "aqua_hydrogon" },
  ] as GameState["players"]["P1"]["hand"];
  s.players.P1.gold = effectiveSummonCost(s, "P1", "pyro_flamehound");
  return s;
}

function render(s: GameState, homeRowOpen: boolean): string {
  return renderToStaticMarkup(
    createElement(Hand, {
      game: s, player: "P1", summonableHandIds: new Set<string>(), homeRowOpen,
      selectedHandId: null, onPick: () => {}, cue: false,
    }),
  );
}

/** The class list on the hand card with this hand id. */
function classesOf(html: string, handId: string): string[] {
  const at = html.indexOf(`data-hid="${handId}"`);
  const open = html.lastIndexOf("<div", at);
  const cls = /class="([^"]*)"/.exec(html.slice(open, at))?.[1] ?? "";
  return cls.split(" ");
}

describe("a full Home row keeps the affordability mark", () => {
  it("a card you can pay for is `payable`, one you cannot is `nogold`", () => {
    const s = fullRow();
    expect(effectiveSummonCost(s, "P1", "aqua_hydrogon")).toBeGreaterThan(s.players.P1.gold);
    const html = render(s, false);
    expect(classesOf(html, "cheap")).toEqual(expect.arrayContaining(["noroom", "payable"]));
    expect(classesOf(html, "cheap")).not.toContain("nogold");
    expect(classesOf(html, "dear")).toEqual(expect.arrayContaining(["noroom", "nogold"]));
    expect(classesOf(html, "dear")).not.toContain("payable");
    expect(html).toContain("Home row full");
  });

  it("with a free slot neither mark appears — the ordinary locks say it", () => {
    const html = render(fullRow(), true);
    for (const id of ["cheap", "dear"]) {
      expect(classesOf(html, id)).not.toContain("payable");
      expect(classesOf(html, id)).not.toContain("nogold");
    }
    expect(html).not.toContain("Home row full");
  });
});
