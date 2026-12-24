// A SAVE THAT CANNOT BE READ IS NOT A NEW PLAYER. `loadStory` used to answer
// any failure with a fresh campaign, and the first thing that saved after that
// (opening a pack is enough) wrote the fresh one over the only copy of the old
// one. These pin the whole path: a copy is kept, it is kept byte for byte, it
// is never replaced by a later one, and the cloud copy is not lost either.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addShards, loadStory, newSave, saveStory } from "../../data/story";
import { CLOUD_BASE_KEY, MAX_KEPT, dismissSaveNotice, keptSaves, saveNotice } from "../../data/save-rescue";
import { autosaveStep, fingerprint, localBundle, noteSynced } from "../../net/account";
import { SaveNotice } from "../../ui/SaveNotice";

const KEY = "we_story_v1";
const g = globalThis as { localStorage?: unknown };
const prior = g.localStorage;
let store: Map<string, string>;
/** Set to refuse writes to any key but the save itself: a full disk. */
let full = false;

beforeEach(() => {
  store = new Map();
  full = false;
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full && k !== KEY) throw new Error("QuotaExceededError");
      store.set(k, v);
    },
    removeItem: (k: string) => void store.delete(k),
  };
  loadStory(); // a clean load, so no test inherits the last one's state
});
afterEach(() => { g.localStorage = prior; });

const real = () => JSON.stringify({ ...newSave(), collection: ["leaf_alpha", "pyro_baboom"], cleared: ["L1", "L2"], levelSeen: 1 });
/** What a write cut off half way leaves behind. */
const torn = () => real().slice(0, -40);

describe("a story save that cannot be read", () => {
  for (const [what, raw] of [
    ["torn JSON", torn()],
    ["a bare null", "null"],
    ["a list", "[1,2,3]"],
    ["a string", '"hello"'],
    ["a save whose collection is not a list", '{"cleared":["L1"],"collection":"lost"}'],
    ["a save of cards this build has never heard of", '{"cleared":["L1"],"collection":["zzz_future_card"]}'],
  ] as const) {
    it(`keeps ${what}, byte for byte, through the next save`, () => {
      store.set(KEY, raw);
      const fresh = loadStory();
      saveStory(addShards(fresh, 5));
      expect(store.get(KEY)).not.toBe(raw); // the game goes on
      expect(keptSaves()).toEqual([raw]);
    });
  }

  it("keeps one copy however many times the app reads it at boot", () => {
    store.set(KEY, torn());
    loadStory(); loadStory(); loadStory();
    expect(keptSaves()).toEqual([torn()]);
  });

  it("a second bad save does not replace the first", () => {
    store.set(KEY, torn());
    loadStory();
    store.set(KEY, "null");
    loadStory();
    expect(keptSaves()).toEqual([torn(), "null"]);
  });

  it("is not triggered by a good save, a new player, or an empty collection", () => {
    for (const raw of [real(), JSON.stringify(newSave()), '{"cleared":[],"collection":[]}']) {
      store.set(KEY, raw);
      loadStory();
    }
    store.delete(KEY);
    loadStory();
    expect(keptSaves()).toEqual([]);
    expect(saveNotice()).toBeNull();
  });

  it("does not write over the save when there is no room to keep a copy", () => {
    store.set(KEY, torn());
    full = true;
    saveStory(addShards(loadStory(), 5));
    expect(store.get(KEY)).toBe(torn());
    expect(saveNotice()).toEqual({ what: "story", raw: torn(), kept: false });
    // Told, and choosing to go on, is what lets the new campaign be saved.
    dismissSaveNotice();
    // Said once per launch. The app reads the save again in the middle of a
    // session (`recordAiMatch`), and asking a second time there would have
    // stopped the campaign saving with nothing on screen to say so.
    loadStory();
    saveStory(newSave());
    expect(store.get(KEY)).toBe(JSON.stringify(newSave()));
  });

  it("stops keeping copies at a limit, and stops writing with it", () => {
    for (let i = 0; i < MAX_KEPT; i++) { store.set(KEY, `torn ${i}`); loadStory(); }
    store.set(KEY, "one too many");
    saveStory(loadStory());
    expect(keptSaves()).toHaveLength(MAX_KEPT);
    expect(store.get(KEY)).toBe("one too many");
  });

  it("tells the player once, and only about what they have not been told", () => {
    store.set(KEY, torn());
    saveStory(loadStory());
    expect(saveNotice()).toEqual({ what: "story", raw: torn(), kept: true });
    loadStory(); // the next launch, on the new save, before they have answered
    expect(saveNotice()).toEqual({ what: "story", raw: torn(), kept: true });
    dismissSaveNotice();
    expect(saveNotice()).toBeNull();
    store.set(KEY, "null");
    loadStory();
    expect(saveNotice()?.raw).toBe("null");
  });

  it("does not let autosave push the replacement over the good cloud copy", () => {
    // Synced, then the local copy went bad. The cloud still holds exactly what
    // this device last synced, which is the one case autosave pushes without
    // asking, so the starter save would have replaced the real one there too.
    store.set(KEY, real());
    const cloud = localBundle();
    noteSynced(cloud);
    expect(store.get(CLOUD_BASE_KEY)).toBe(fingerprint(cloud));
    store.set(KEY, torn());
    saveStory(addShards(loadStory(), 5));
    expect(autosaveStep(localBundle(), cloud, store.get(CLOUD_BASE_KEY) ?? null)).toBe("conflict");
  });
});

describe("what the player sees", () => {
  const drawn = (onAccount?: () => void) => renderToStaticMarkup(createElement(SaveNotice, { onAccount }));

  it("nothing at all on a good save, or on a first launch", () => {
    expect(drawn()).toBe("");
    store.set(KEY, real());
    loadStory();
    expect(drawn()).toBe("");
  });

  it("the old save is safe, how to take it out, and where another copy may be", () => {
    store.set(KEY, torn());
    loadStory();
    expect(drawn()).toContain("a copy is kept on this device");
    expect(drawn()).toContain("Download old save");
    expect(drawn(), "no accounts in this build").not.toContain("Cloud save");
    expect(drawn(() => {})).toContain("Cloud save");
  });

  it("does not claim a copy was kept when there was no room for one", () => {
    full = true;
    store.set(KEY, torn());
    loadStory();
    expect(drawn()).not.toContain("a copy is kept");
    expect(drawn()).toContain("Download it now");
  });
});
