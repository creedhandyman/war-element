// Owner, 2026-12-18: "Too many kobras in the hard mode bore story, she's in
// each node. Check the other regions for the same issues."
//
// Every filler pool in `buildFormation` was taken in one fixed order, so every
// node of a region reached for the same first card of each band: Kobra stood in
// 11 of BORE's 14 Hard fights, BOLT's Jack Arc in 11 of 14, AQUA's Piranha in 12
// of 16 first-run fights. `varyFiller` now recasts the filler node by node
// within each (rarity, cost) group. These pin both halves: the faces vary, and
// the strength does not move.

import { describe, expect, it } from "vitest";
import {
  REGIONS, TRIBE_KEYED_RARITIES, buildFormation, newSave, nodeById, regionOfNode,
  type StoryNode, type StoryRegion, type StorySave,
} from "../../data/story";
import { getDef } from "../../data/cards";

/** Every node you must have beaten to stand at `id`: its prerequisites, the
 *  first gate into its region, and theirs. The save a player arrives with. */
function walkedTo(id: string, seen = new Set<string>()): Set<string> {
  const n = nodeById(id);
  const r = regionOfNode(id);
  if (!n || !r) return seen;
  for (const req of [...n.requires, ...(r.requires ?? []).slice(0, 1)])
    if (!seen.has(req)) { seen.add(req); walkedTo(req, seen); }
  return seen;
}

const RUNS = ["first run", "Hard"] as const;
const tribes = (id: string): string[] => {
  const t = getDef(id).tribe;
  return t == null ? [] : Array.isArray(t) ? t : [t];
};
const saveAt = (node: StoryNode, run: (typeof RUNS)[number]): StorySave => ({
  ...newSave(), cleared: [...walkedTo(node.id)], ...(run === "Hard" ? { hardRun: 1 } : {}),
});
/** The fights a run builds a filled formation for: a Hard border is held by a
 *  Void Tower boss instead, and a first run's opening battle fields only its own
 *  roster (a Hard run's opener is a full fight). */
const fights = (r: StoryRegion, run: (typeof RUNS)[number]) =>
  r.nodes.filter((n) => run === "Hard" ? n.kind !== "gate" : n.id !== r.opening.node);

/** Where `id` stood in a region's fights as a CHOICE: outside its own node, with
 *  a twin left unused — a card of the region with the same rarity and cost, not
 *  fielded there (for a Rare or Epic at a tribed node, one on the same side of
 *  the tribe), which `varyFiller` could have cast instead. A card with no unused
 *  twin is not a choice: a Throne takes every Legendary, a Hard squad nearly
 *  every cheap Rare. */
function pickedOverATwin(r: StoryRegion, run: (typeof RUNS)[number]): Map<string, string[]> {
  const placed = [...new Set(r.nodes.flatMap((n) => n.roster))];
  const picked = new Map<string, string[]>();
  for (const n of fights(r, run)) {
    const f = buildFormation(saveAt(n, run), r, n);
    const own = new Set([...n.roster, ...(n.overflow ?? []), ...n.adds]);
    for (const id of new Set(f)) {
      if (own.has(id)) continue;
      const d = getDef(id);
      const keyed = n.tribe != null && TRIBE_KEYED_RARITIES.has(d.rarity ?? "");
      const twin = placed.some((t) => t !== id && !f.includes(t) && !own.has(t)
        && getDef(t).rarity === d.rarity && getDef(t).cost === d.cost
        && (!keyed || tribes(t).includes(n.tribe!) === tribes(id).includes(n.tribe!)));
      if (twin) picked.set(id, [...(picked.get(id) ?? []), n.id]);
    }
  }
  return picked;
}


describe("story formations vary from node to node", () => {
  for (const run of RUNS)
    it(`no region picks the same filler card again and again while a twin sits unused (${run})`, () => {
      // The fixed-order fill picked the same first card of a cost tier at
      // almost every fight: DUSK's Zhunk over an unused twin at 10 of 12 first-run
      // fights and 10 of 13 on Hard. The bound is two thirds, not a half: a tier
      // of three cards that a fight needs two of fields each about two thirds of
      // the time by chance alone (DUSK's Pumpkin, 7 of 12, is that).
      const over: string[] = [];
      for (const r of REGIONS) {
        const n = fights(r, run).length;
        for (const [id, at] of pickedOverATwin(r, run))
          if (at.length > (n * 2) / 3) over.push(`${r.id}: ${id} over a twin at ${at.length} of ${n} (${at.join(" ")})`);
      }
      expect(over).toEqual([]);
    });

  for (const run of RUNS)
    it(`the recast changes faces only: same size, rarities and costs at every node (${run})`, () => {
      // The quotas, the cheap floor and the muster's heaviest-first order are
      // what a node's strength was tuned on. Recasting one card as another of
      // the same rarity and cost, copy for copy, leaves all three exactly as
      // they were.
      const profile = (f: string[]) =>
        f.map((id) => `${getDef(id).rarity}:${getDef(id).cost}`).sort().join(",");
      let changed = 0;
      for (const r of REGIONS)
        for (const n of r.nodes) {
          const save = saveAt(n, run);
          const varied = buildFormation(save, r, n);
          const fixed = buildFormation(save, r, n, { sameFaces: true });
          expect(profile(varied), `${r.id}/${n.id}`).toBe(profile(fixed));
          // The node's own cards and adds are never recast.
          for (const id of [...n.roster, ...n.adds])
            expect(varied.filter((x) => x === id).length, `${r.id}/${n.id} ${id}`)
              .toBe(fixed.filter((x) => x === id).length);
          if (varied.join() !== fixed.join()) changed++;
        }
      // ...and it does something: a refactor that recast nothing passes the
      // loop above trivially.
      expect(changed).toBeGreaterThan(40);
    });

  it("is fixed per node: the same save meets the same squad every visit", () => {
    for (const r of REGIONS)
      for (const n of r.nodes) {
        const save = saveAt(n, "Hard");
        expect(buildFormation(save, r, n), `${r.id}/${n.id}`).toEqual(buildFormation(save, r, n));
      }
  });

  it("does not keep casting Kobra across BORE's Hard fights", () => {
    // The report itself, by name. She stood in 11 of the 14, and at 7 of them
    // over a cost-7 Legendary left on the bench. The four Landmarks and Thrones
    // still field her (they take every BORE Legendary); as a choice she is now
    // one of three cost-7 Legendaries, and should land about a third of the time.
    const bore = REGIONS.find((r) => r.id === "bore")!;
    const at = pickedOverATwin(bore, "Hard").get("bore_kobra") ?? [];
    expect(at.length, at.join(" ")).toBeLessThanOrEqual(fights(bore, "Hard").length / 3);
  });
});
