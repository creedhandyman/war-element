/** The fixed mid-match boards tools/bench.mjs measures: the same seeds, so the
 *  same fight every time. `npx vite-node tools/bench-states.ts <out.json>` */
import { writeFileSync } from "node:fs";
import { CORES } from "../src/data/cards";
import { DOMINATION_7X7, newDomination } from "../src/data/domination";
import { advance, createInitialState, type GameState } from "../src/engine";

const deck = (id: string) => CORES.find((c) => c.id === id)!.cards;
/** Play AI against AI to the start of `round`, then stop at a Prep. */
function playTo(s: GameState, round: number): GameState {
  for (let i = 0; i < 4000 && s.phase !== "gameover"; i++) {
    if (s.round >= round && s.phase === "prep") return s;
    s = advance(s);
  }
  throw new Error("the match ended before the board filled: pick another seed");
}
const none: GameState["humans"] = [];
function domination(): GameState {
  const s = createInitialState(1009, deck("pyro"), deck("aqua"), none, undefined, undefined, 7, undefined, undefined, undefined,
    [{ id: "P3", deck: deck("dawn") }, { id: "P4", deck: deck("bolt") }]);
  s.domination = newDomination(DOMINATION_7X7);
  return s;
}
const out = {
  battle4: playTo(createInitialState(1009, deck("pyro"), deck("aqua"), none, undefined, undefined, 4), 4),
  battle5: playTo(createInitialState(1009, deck("leaf"), deck("dusk"), none, undefined, undefined, 5), 5),
  domination: playTo(domination(), 5),
};
writeFileSync(process.argv[2], JSON.stringify(out));
for (const [k, s] of Object.entries(out)) console.log(k, "round", s.round, "cards", Object.values(s.cards).filter((c) => c.pos).length);
