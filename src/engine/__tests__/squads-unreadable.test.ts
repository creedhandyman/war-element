// SAVED SQUADS THAT CANNOT BE READ ARE KEPT, NOT REPLACED. The same fault the
// campaign save had (story-unreadable.test.ts), one key over: every squad save
// reads the list, changes one entry and writes it back, so a list that read as
// empty came back holding the one new squad and nothing else.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadCustomDecks, saveCustomDeck } from "../../data/custom-decks";
import { absorbLegacy, deleteSquad, legacyPending, loadSquads, saveSquad } from "../../data/squads";
import { loadHistory, saveMatch, type MatchSummary } from "../../data/match-history";
import { loadStory, newSave, saveStory } from "../../data/story";
import { CLOUD_BASE_KEY, dismissSaveNotice, keptSaves, saveNotice } from "../../data/save-rescue";
import { applyBundle, autosaveStep, localBundle, noteSynced } from "../../net/account";
import { SaveNotice } from "../../ui/SaveNotice";

const SQUADS = "we_squads_v1", DECKS = "we_custom_decks_v1", STORY = "we_story_v1";
const g = globalThis as { localStorage?: unknown };
const prior = g.localStorage;
let store: Map<string, string>;
/** Keys that refuse a write: a full disk, as each test needs it. */
let refuses: (k: string) => boolean;

beforeEach(() => {
  store = new Map();
  refuses = () => false;
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (refuses(k)) throw new Error("QuotaExceededError");
      store.set(k, v);
    },
    removeItem: (k: string) => void store.delete(k),
  };
  loadStory(); loadSquads(); loadCustomDecks(); // clean reads: nothing carried over from the last test
});
afterEach(() => { g.localStorage = prior; });

const squad = (id: string, name: string, cards = ["leaf_alpha", "pyro_baboom"]) => ({ id, name, cards });
const good = () => JSON.stringify({ v: 1, squads: [squad("a", "Alpha"), squad("b", "Bravo")] });
const torn = () => good().slice(0, -20);
const names = () => loadSquads().map((s) => s.name);

describe("saved squads that cannot be read", () => {
  for (const [what, raw] of [
    ["torn JSON", torn()],
    ["a bare null", "null"],
    ["squads that are not a list", '{"v":1,"squads":"lost"}'],
    ["one entry that is not a squad", JSON.stringify({ v: 1, squads: [squad("a", "Alpha"), { id: "b", name: "Bravo" }] })],
    ["a squad made only of cards this build has never heard of",
      JSON.stringify({ v: 1, squads: [squad("a", "Alpha"), squad("b", "Bravo", ["zzz_one", "zzz_two"])] })],
  ] as const) {
    it(`keeps ${what}, byte for byte, through the next save`, () => {
      store.set(SQUADS, raw);
      loadSquads();
      saveSquad({ name: "New", cards: ["leaf_alpha"] });
      expect(names()).toContain("New");
      expect(keptSaves("squads")).toEqual([raw]);
    });
  }

  it("keeps it through a delete as well", () => {
    store.set(SQUADS, torn());
    deleteSquad("a");
    expect(keptSaves("squads")).toEqual([torn()]);
  });

  it("the squads that do read are still there", () => {
    store.set(SQUADS, JSON.stringify({ v: 1, squads: [squad("a", "Alpha"), null] }));
    expect(names()).toEqual(["Alpha"]);
  });

  it("is not triggered by good squads, none, or a single retired card", () => {
    for (const raw of [good(), '{"v":1,"squads":[]}',
      JSON.stringify({ v: 1, squads: [squad("a", "Alpha", ["leaf_alpha", "zzz_retired"]), squad("e", "Empty", [])] })]) {
      store.set(SQUADS, raw);
      loadSquads();
    }
    store.delete(SQUADS);
    loadSquads();
    expect(keptSaves("squads")).toEqual([]);
    expect(saveNotice()).toBeNull();
  });

  it("with no room for a copy, writes nothing until the player has chosen to go on, then does", () => {
    store.set(SQUADS, torn());
    refuses = (k) => k.includes("unreadable");
    saveSquad({ name: "New", cards: ["leaf_alpha"] });
    expect(store.get(SQUADS)).toBe(torn());
    expect(saveNotice()).toMatchObject({ what: "squads", raw: torn(), kept: false });
    // Every squad save reads the file again first. Having answered once has to
    // be enough, or no squad could be saved again this session.
    dismissSaveNotice("squads");
    saveSquad({ name: "New", cards: ["leaf_alpha"] });
    expect(names()).toEqual(["New"]);
  });

  it("the campaign is kept and told apart from the squads", () => {
    store.set(SQUADS, torn());
    store.set(STORY, "{broken");
    loadStory(); loadSquads();
    expect(keptSaves("story")).toEqual(["{broken"]);
    expect(keptSaves("squads")).toEqual([torn()]);
    expect(saveNotice()?.what).toBe("story");
    dismissSaveNotice("story");
    expect(saveNotice()?.what).toBe("squads");
    dismissSaveNotice("squads");
    expect(saveNotice()).toBeNull();
  });

  it("broken squads do not stop the campaign being saved", () => {
    refuses = (k) => k.includes("unreadable");
    store.set(SQUADS, torn());
    loadSquads();
    saveStory(newSave());
    expect(store.get(STORY)).toBe(JSON.stringify(newSave()));
  });
});

describe("the cloud copy of squads this device lost", () => {
  const story = () => JSON.stringify({ ...newSave(), collection: ["leaf_alpha", "pyro_baboom"], cleared: ["L1"], levelSeen: 1 });
  const step = (cloud: ReturnType<typeof localBundle>) => autosaveStep(localBundle(), cloud, store.get(CLOUD_BASE_KEY) ?? null);

  it("is not overwritten by autosave, before or after a new squad is saved", () => {
    store.set(STORY, story()); store.set(SQUADS, good());
    const cloud = localBundle();
    noteSynced(cloud);
    store.set(SQUADS, torn());
    loadSquads();
    // The campaign is intact and still continues the cloud's, which on its own
    // is enough for autosave to push without asking.
    expect(step(cloud)).toBe("conflict");
    saveSquad({ name: "New", cards: ["leaf_alpha"] });
    expect(step(cloud)).toBe("conflict");
  });

  it("autosave works again once the player has settled it", () => {
    store.set(STORY, story()); store.set(SQUADS, torn());
    loadSquads(); dismissSaveNotice("squads");
    const cloud = localBundle();
    noteSynced(cloud); // "keep this device"
    loadSquads();      // next launch, the same unread text still on disk
    store.set(STORY, JSON.stringify({ ...JSON.parse(story()), cleared: ["L1", "L2"] }));
    expect(step(cloud)).toBe("push");
  });
});

describe("the old deck library", () => {
  it("is kept when it cannot be read, rather than migrated as empty", () => {
    store.set(DECKS, "[{torn");
    expect(legacyPending()).toBe(true);
    absorbLegacy(loadCustomDecks(), []);
    saveCustomDeck({ name: "New", cards: ["leaf_alpha"] });
    expect(keptSaves("decks")).toEqual(["[{torn"]);
    expect(saveNotice()?.what).toBe("decks");
  });

  it("is not read again once it has been folded into the squads", () => {
    store.set(SQUADS, good());
    expect(legacyPending()).toBe(false);
  });
});

describe("restoring a cloud save", () => {
  it("that does not fit puts everything back and says so", () => {
    store.set(STORY, "old story"); store.set(SQUADS, "old squads");
    refuses = (k) => k === SQUADS && store.get(STORY) === "cloud story";
    expect(applyBundle({ keys: { we_story_v1: "cloud story", we_squads_v1: "cloud squads" }, savedAt: "" })).toBe(false);
    expect(store.get(STORY)).toBe("old story");
    expect(store.get(SQUADS)).toBe("old squads");
  });
  it("that fits says so too", () => {
    expect(applyBundle({ keys: { we_story_v1: "x" }, savedAt: "" })).toBe(true);
  });
});

describe("match history", () => {
  const m = (id: string): MatchSummary => ({ id, at: 1, mode: "Arena", names: {}, me: "P1", winner: "P1", by: "capture", rounds: 3, replayable: false });
  it("an entry that is not a match cannot stop the next one being saved", () => {
    store.set("we_match_history_v1", JSON.stringify([null, m("a"), 7]));
    saveMatch(m("b"), null);
    expect(loadHistory().map((x) => x.id)).toEqual(["b", "a"]);
  });
});

describe("what the player sees", () => {
  const drawn = () => renderToStaticMarkup(createElement(SaveNotice, {}));
  it("says it is squads, that the campaign is fine, and that a copy is kept", () => {
    store.set(SQUADS, torn());
    loadSquads();
    expect(drawn()).toContain("saved squads");
    expect(drawn()).toContain("campaign and cards are not affected");
    expect(drawn()).toContain("a copy is kept on this device");
  });
  it("does not claim a copy when there was no room", () => {
    refuses = (k) => k.includes("unreadable");
    store.set(SQUADS, torn());
    loadSquads();
    expect(drawn()).not.toContain("a copy is kept");
    expect(drawn()).toContain("Download");
  });
});
