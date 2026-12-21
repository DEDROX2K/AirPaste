// Home's tile screenshots are stored per canvas + tile id, so a tile id that
// repeats across canvases can't show another canvas's picture.
// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

const store = {};
vi.mock("../renderer/src/lib/desktop", () => ({
  desktop: {
    workspace: {
      getTileShots: vi.fn(async (_folder, ids) => Object.fromEntries(ids.map((id) => [id, store[id] ?? null]))),
    },
  },
}));

const { peekTileShot, requestTileShots, scopedShotId } = await import("../renderer/src/lib/tileShots.js");

async function load(folder, ids) {
  requestTileShots(folder, ids);
  await new Promise((resolve) => { setTimeout(resolve, 60); });
}

describe("tile shot scoping", () => {
  it("gives the same tile id a different shot id on each canvas", () => {
    expect(scopedShotId("C:\\d\\A.canvas", "t1")).not.toBe(scopedShotId("C:\\d\\B.canvas", "t1"));
    expect(scopedShotId("C:\\d\\A.canvas", "t1")).toBe(scopedShotId("c:/d/a.canvas", "t1"));
  });

  it("shows only this canvas's shot, not another canvas's of the same tile id", async () => {
    const a = "/d/A.canvas";
    const b = "/d/B.canvas";
    store[scopedShotId(a, "t1")] = { url: "a.jpg", capturedAt: "2026-01-02T00:00:00Z" };
    const card = { id: "t1", updatedAt: "2026-01-01T00:00:00Z" };
    await load("/d", [scopedShotId(a, "t1"), "t1", scopedShotId(b, "t1")]);

    expect(peekTileShot("/d", a, card)?.url).toBe("a.jpg");
    expect(peekTileShot("/d", b, card)).toBeNull();
  });

  it("uses an old bare-id shot only if the tile hasn't been edited since", async () => {
    const c = "/d/C.canvas";
    store.old1 = { url: "old.jpg", capturedAt: "2026-01-02T00:00:00Z" };
    await load("/d2", [scopedShotId(c, "old1"), "old1"]);

    expect(peekTileShot("/d2", c, { id: "old1", updatedAt: "2026-01-01T00:00:00Z" })?.url).toBe("old.jpg");
    expect(peekTileShot("/d2", c, { id: "old1", updatedAt: "2026-02-01T00:00:00Z" })).toBeNull();
  });
});
