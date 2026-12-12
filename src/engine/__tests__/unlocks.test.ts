// THE PROGRESSIVE UNLOCK (ui/unlocks.ts) — what a save is shown, derived from
// the save and nothing else. These pin the three milestones, the doors that
// wait for a squad of your own, and the promise that an existing save loses
// nothing: a veteran, a Hard run and "Skip the tutorial" all see everything.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  THRONE_CLEARS, THRONE_NODE, STARTER_NODE, arenaLocks, unlockNote, unlocked, veteran, type Feature,
} from "../../ui/unlocks";
import { HUB_ENTRIES, hubBadge, hubEntries, viewOpen, type HubStatus } from "../../ui/arena-nav";
import { TUT_DONE, TUT_SKIP } from "../../ui/tutorial";
import { CARDS } from "../../data/cards";
import { deckSizeFor, isBuildable } from "../../data/custom-decks";
import { REGIONS, newSave, type StorySave } from "../../data/story";

const ALL: Feature[] = [
  "purses", "daily", "achievements", "shopExtras", "gallery", "draft",
  "tower", "events", "domination", "streak", "gauntlet",
];
const open = (s: StorySave) => ALL.filter((f) => unlocked(s, f));
const cleared = (...ids: string[]): StorySave => ({ ...newSave(), cleared: ids, taught: [TUT_DONE] });
/** A save owning `n` buildable cards. */
const owning = (s: StorySave, n: number): StorySave => ({
  ...s, collection: CARDS.filter((c) => isBuildable(c.id)).slice(0, n).map((c) => c.id),
});

describe("the milestones", () => {
  it("a brand-new save (tutorial played, nothing cleared) opens nothing", () => {
    expect(open({ ...newSave(), taught: [TUT_DONE] })).toEqual([]);
  });

  it("the first story win opens the purses, daily reward, achievements and the Shop's other tabs", () => {
    expect(open(cleared("L1"))).toEqual(["purses", "daily", "achievements", "shopExtras"]);
  });

  it(`${STARTER_NODE.id} adds the Gallery and Draft`, () => {
    expect(open(cleared("L1", STARTER_NODE.id))).toEqual(
      ["purses", "daily", "achievements", "shopExtras", "gallery", "draft"],
    );
  });

  it(`the Throne (${THRONE_NODE.id}) adds the Tower, the events and Domination`, () => {
    const s = cleared("L1", "L2", "L3", "L4", "L5", "L8", "L11", "L12", "L14");
    expect(open(s)).toEqual(ALL.filter((f) => f !== "streak" && f !== "gauntlet"));
  });

  it(`THRONE_CLEARS is the real shortest road to ${THRONE_NODE.id}`, () => {
    // Every node L14 needs, transitively: the fewest clears that reach it. If
    // the map changes, the milestone's count has to move with it.
    const nodes = new Map(REGIONS.flatMap((r) => r.nodes).map((n) => [n.id, n]));
    const need = new Set<string>();
    const walk = (id: string) => {
      if (need.has(id)) return;
      need.add(id);
      for (const r of nodes.get(id)?.requires ?? []) walk(r);
    };
    walk(THRONE_NODE.id);
    expect(need.size).toBe(THRONE_CLEARS);
    expect(nodes.get(STARTER_NODE.id)?.name).toBe(STARTER_NODE.name);
    expect(nodes.get(THRONE_NODE.id)?.name).toBe(THRONE_NODE.name);
  });

  it("Streak and Gauntlet wait for enough cards to build a squad of your own", () => {
    const need = deckSizeFor(4);
    const short = owning(cleared("L1"), need - 1);
    expect(unlocked(short, "streak")).toBe(false);
    expect(unlockNote(short, "gauntlet")).toContain(`You own ${need - 1}`);
    const enough = owning(cleared("L1"), need);
    expect(unlocked(enough, "streak")).toBe(true);
    expect(unlocked(enough, "gauntlet")).toBe(true);
    expect(unlockNote(enough, "streak")).toBeNull();
  });
});

describe("an existing save loses nothing", () => {
  it("a Hard run (cleared emptied, first campaign on the record) keeps every story door", () => {
    const first = ["L1", "L2", "L3", "L4", "L5", "L8", "L11", "L12", "L14"];
    const hard: StorySave = { ...newSave(), cleared: [], firstRunCleared: first, hardRun: 1 };
    for (const f of ["purses", "daily", "tower", "events", "domination", "draft"] as const) {
      expect(unlocked(hard, f), f).toBe(true);
    }
  });

  it("'I've played before. Skip the tutorial.' opens everything", () => {
    expect(open({ ...newSave(), taught: [TUT_SKIP] })).toEqual(ALL);
  });

  it.each<[string, Partial<StorySave>]>([
    ["a scored Arena win", { tally: { arenaWins: 1 } }],
    ["an event beaten", { eventsDone: ["darkest_night"] }],
    ["a tamed boss", { tamed: { x: 2 } }],
    ["a streak", { ladder: { streak: 0, best: 3 } }],
    ["a gauntlet rung cleared", { gauntlet: { cleared: ["easy"] } }],
    ["a draft record", { tally: { draftBest: 2 } }],
    ["a Domination win", { tally: { domWins: 1 } }],
  ])("a save showing %s is a veteran and opens everything", (_, extra) => {
    const s: StorySave = { ...newSave(), taught: [TUT_DONE], ...extra };
    expect(veteran(s)).toBe(true);
    expect(open(s)).toEqual(ALL);
  });

  it("online play is NOT a veteran sign: Play a friend is open on day one", () => {
    const s: StorySave = { ...newSave(), taught: [TUT_DONE], tally: { onlinePlayed: 3, onlineWins: 1 } };
    expect(veteran(s)).toBe(false);
  });
});

describe("the Arena list", () => {
  const base: HubStatus = {
    streak: 0, rung: "Easy", gauntlet: null, draft: null, shards: 0, draftCost: 50, roomOpen: false,
  };

  it("a new save sees Streak, Gauntlet and Draft dimmed with a reason, and no Domination", () => {
    const st: HubStatus = { ...base, ...arenaLocks(cleared("L1")) };
    expect(hubEntries(st).map((e) => e.id)).toEqual(["quick", "streak", "gauntlet", "draft", "friend"]);
    expect(Object.keys(st.locked ?? {}).sort()).toEqual(["draft", "gauntlet", "streak"]);
    expect(st.locked?.draft).toBe(`Opens after ${STARTER_NODE.name}`);
    // A locked row carries its reason, not a price or a rung beside it.
    expect(hubBadge("draft", st)).toBeNull();
    expect(hubBadge("streak", st)).toBeNull();
    // ...and none of their screens can be entered, so a remembered screen falls
    // back to the list. Quick match and both friend screens always can.
    for (const v of ["streak", "gauntlet", "draft", "domination"] as const) expect(viewOpen(v, st), v).toBe(false);
    for (const v of ["hub", "quick", "local", "online"] as const) expect(viewOpen(v, st), v).toBe(true);
  });

  it("a veteran's list is the whole list, with its badges", () => {
    const st: HubStatus = { ...base, ...arenaLocks({ ...newSave(), taught: [TUT_SKIP] }) };
    expect(hubEntries(st)).toEqual(HUB_ENTRIES);
    expect(st.locked).toEqual({});
    expect(hubBadge("draft", st)).toEqual({ tone: "lock", amount: 50 });
  });
});

describe("the screens read the gates", () => {
  // CRLF-normalised (traps.md: a Windows checkout otherwise makes a source
  // check vacuous).
  const read = (f: string) => readFileSync(join(__dirname, "..", "..", "ui", f), "utf8").replace(/\r\n/g, "\n");

  it("Home draws the purses, daily reward, goals, events and the late tiles behind their gates", () => {
    const home = read("HomeScreen.tsx");
    expect(home).toContain("{open.purses && <span className=\"home-purses\">");
    expect(home).toContain("{open.daily && <DailyReward");
    expect(home).toContain("{open.daily && <DailyGoals");
    expect(home).toContain("{open.events && events.length > 0 && (");
    expect(home).toContain("{open.gallery && (\n            <button className=\"home-tile gal\"");
    expect(home).toContain("{open.achievements && (\n            <button className=\"home-tile ach\"");
  });

  it("the Shop hides its other tabs, and the Tower and nav take the lock", () => {
    expect(read("Shop.tsx")).toContain("const tab = extras ? chosenTab : \"packs\";");
    const app = read("App.tsx");
    expect(app).toContain("locked={{ tower: unlockNote(story, \"tower\") }}");
    expect(app).toContain("lockNote={unlockNote(story, \"tower\")}");
    expect(app).toContain("if (!viewOpen(v, arenaLocks(story))) v = \"hub\";");
  });
});
