// A Story fight is painted as its region (owner, 2026-10-03). The board gets
// `data-ground` from the region's element and styles.css maps each one to its
// battlefield and the painting behind it. A region whose element had no rule
// would silently fall back to the stone, so pin the set.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REGIONS } from "../../data/story";

const root = join(__dirname, "..", "..", "..");
const css = readFileSync(join(root, "src", "ui", "styles.css"), "utf8");
const fields = readdirSync(join(root, "public", "field"));
const scenes = readdirSync(join(root, "public", "maps", "thumb"));

describe("every story region fights on its own ground", () => {
  for (const region of REGIONS) {
    const el = region.element.toLowerCase();
    it(`${region.element}: a rule, a battlefield and a backdrop`, () => {
      expect(css).toContain(`.board-area[data-ground="${el}"] { --field: url("/field/${el}.webp"); --scene: url("/maps/thumb/${el}.webp"); }`);
      expect(fields).toContain(`${el}.webp`);
      expect(scenes).toContain(`${el}.webp`);
    });
  }

  it("a match with no element stands on the stone circle", () => {
    expect(css).toContain('.board-area { --field: url("/field/stone.webp"); --scene: url("/field/stone.webp"); }');
    expect(fields).toContain("stone.webp");
  });

  it("the board passes the region's element through", () => {
    const app = readFileSync(join(root, "src", "ui", "App.tsx"), "utf8");
    expect(app).toContain("ground={(storyNode ? regionOfNode(storyNode.id)?.element : game.ground)?.toLowerCase()}");
  });
});
