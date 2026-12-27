// Pictures are files under .airpaste/images, not text inside the canvas.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import workspaceService from "../workspace-service.js";
import imageStore from "../main/imageStore.js";

const { createCanvas, loadCanvas, saveCanvas } = workspaceService;
const bytes = randomBytes(64 * 1024);
const picture = `data:image/png;base64,${bytes.toString("base64")}`;
const tile = { id: "a", type: "link", url: "https://a.test", image: picture, x: 0, y: 0, width: 200, height: 100 };

let root;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "airpaste-images-"));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

// A canvas written the old way, with its picture inline.
async function inlineCanvas() {
  const { filePath, workspace } = await createCanvas(root, "Old");
  const raw = JSON.parse(await fs.readFile(filePath, "utf8"));
  const page = { ...workspace.pages[0], tiles: [tile] };
  raw.airpaste = { ...raw.airpaste, pages: [page] };
  raw.nodes = [{ id: "a", type: "link", url: tile.url, x: 0, y: 0, width: 200, height: 100, airpaste: { card: tile } }];
  await fs.writeFile(filePath, JSON.stringify(raw), "utf8");
  return filePath;
}

describe("picture store", () => {
  it("moves pictures out on save, keeping the bytes and a backup", async () => {
    const filePath = await inlineCanvas();
    const before = await fs.readFile(filePath, "utf8");

    const loaded = await loadCanvas(filePath);
    const url = loaded.workspace.pages[0].tiles[0].image;
    const name = imageStore.nameFromUrl(url);
    expect(name).toMatch(/\.png$/);
    expect(await fs.readFile(path.join(root, ".airpaste", "images", name))).toEqual(bytes);
    // Opening alone leaves the file as it was.
    expect(await fs.readFile(filePath, "utf8")).toBe(before);

    await saveCanvas(filePath, { pages: loaded.workspace.pages }, { returnWorkspace: false });
    const after = await fs.readFile(filePath, "utf8");
    expect(after).not.toContain("data:image");
    expect(after).toContain(url);
    const backup = path.join(root, ".airpaste", "backups", "before-picture-move", path.relative(root, filePath));
    expect(await fs.readFile(backup, "utf8")).toBe(before);
  });

  it("puts pictures back inline for files that leave the workspace", async () => {
    const stored = await imageStore.externalizeImages(root, { tiles: [tile] });
    expect((await imageStore.inlineImages(stored)).tiles[0].image).toBe(picture);
  });

  it("leaves small pictures and ordinary text alone", async () => {
    const value = { favicon: "data:image/png;base64,AAAA", text: "hello" };
    expect(await imageStore.externalizeImages(root, value)).toBe(value);
  });
});
