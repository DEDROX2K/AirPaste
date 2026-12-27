// Home's folders read a slim copy of each canvas (loadCanvasPreview) instead
// of the whole file: link tiles keep their preview picture inline as a data:
// URL, which makes a real canvas tens of MB.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import workspaceService from "../workspace-service.js";

const { createCanvas, saveCanvas, loadCanvasPreview } = workspaceService;

let root;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "airpaste-preview-"));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

function tilesOf(preview) {
  return preview.workspace.pages.flatMap((page) => page.tiles ?? []);
}

async function canvasWith(cards, existing = null) {
  const created = existing ?? await createCanvas(root, "Preview Canvas");
  const page = created.workspace.pages[0];
  await saveCanvas(created.filePath, { pages: [{ ...page, tiles: cards }], activePageId: page.id });
  return created;
}

describe("loadCanvasPreview", () => {
  it("keeps small tiles and links big pictures instead of carrying them", async () => {
    const small = `data:image/png;base64,${"A".repeat(2000)}`;
    const huge = `data:image/png;base64,${"B".repeat(900 * 1024)}`;
    const { filePath } = await canvasWith([
      { id: "note", type: "canvas-text", text: "hello", x: 0, y: 0, width: 200, height: 100 },
      { id: "small", type: "link", url: "https://a.test", image: small, x: 0, y: 0, width: 200, height: 100 },
      { id: "huge", type: "link", url: "https://b.test", image: huge, x: 0, y: 0, width: 200, height: 100 },
    ]);

    const preview = await loadCanvasPreview(filePath);
    const byId = Object.fromEntries(tilesOf(preview).map((tile) => [tile.id, tile]));

    expect(byId.note.text).toBe("hello");
    expect(byId.small.image).toBe(small);
    expect(byId.huge.url).toBe("https://b.test");
    expect(byId.huge.image).toMatch(/^airpaste-image:\/\/local\/[a-f0-9]{40}\.png$/);
    expect(JSON.stringify(preview).length).toBeLessThan(100 * 1024);
  });

  it("stops keeping inline data once the budget is spent", async () => {
    // Not a picture type the store moves out, so it stays inline.
    const picture = `data:application/octet-stream;base64,${"C".repeat(300 * 1024)}`;
    const cards = Array.from({ length: 40 }, (_, index) => ({
      id: `link-${index}`, type: "link", url: `https://t${index}.test`, image: picture, x: 0, y: 0, width: 200, height: 100,
    }));
    const { filePath } = await canvasWith(cards);
    const preview = await loadCanvasPreview(filePath);

    const kept = tilesOf(preview).filter((tile) => tile.image).length;
    expect(tilesOf(preview)).toHaveLength(40);
    expect(kept).toBeGreaterThan(0);
    expect(kept).toBeLessThan(40);
    expect(JSON.stringify(preview).length).toBeLessThan(8 * 1024 * 1024);
  });

  it("is cached in memory and on disk, and refreshed when the canvas is edited", async () => {
    const made = await canvasWith([{ id: "a", type: "canvas-text", text: "one", x: 0, y: 0, width: 200, height: 100 }]);
    const filePath = made.filePath;
    const first = await loadCanvasPreview(filePath);
    expect(await loadCanvasPreview(filePath)).toBe(first);

    const cacheDir = path.join(root, ".airpaste", "folder-previews");
    expect(await fs.readdir(cacheDir)).toHaveLength(1);

    await canvasWith([{ id: "b", type: "canvas-text", text: "two", x: 0, y: 0, width: 200, height: 100 }], made);
    const edited = await loadCanvasPreview(filePath);
    expect(tilesOf(edited).map((tile) => tile.id)).toContain("b");
  });

  it("returns null for a missing or non-canvas path", async () => {
    expect(await loadCanvasPreview(path.join(root, "nope.canvas"))).toBeNull();
    expect(await loadCanvasPreview(path.join(root, "note.md"))).toBeNull();
  });
});
