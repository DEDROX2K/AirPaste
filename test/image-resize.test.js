import { describe, expect, it } from "vitest";
import {
  IMAGE_RESIZE_HANDLES,
  IMAGE_TILE_MIN_WIDTH,
  getImageResizeBox,
  getImageTileRatio,
} from "../renderer/src/tiles/link/imageResize.js";

const handle = (key) => IMAGE_RESIZE_HANDLES.find((item) => item.key === key);
const start = { x: 100, y: 100, width: 400, height: 200 };

describe("image tile resize", () => {
  it("uses the recorded aspect ratio, else the box", () => {
    expect(getImageTileRatio({ mediaAspectRatio: 1.5, width: 10, height: 10 })).toBe(1.5);
    expect(getImageTileRatio({ width: 400, height: 200 })).toBe(2);
    expect(getImageTileRatio({})).toBe(1);
  });

  it("a side handle changes the width, keeps the ratio and stays vertically centred", () => {
    const box = getImageResizeBox(start, handle("e"), 100, 0, 2);
    expect(box).toEqual({ width: 500, height: 250, x: 100, y: 75 });
    const west = getImageResizeBox(start, handle("w"), -100, 0, 2);
    expect(west).toEqual({ width: 500, height: 250, x: 0, y: 75 });
  });

  it("a corner keeps the opposite corner fixed", () => {
    const se = getImageResizeBox(start, handle("se"), 100, 0, 2);
    expect(se).toMatchObject({ width: 500, height: 250, x: 100, y: 100 });
    const nw = getImageResizeBox(start, handle("nw"), -100, 0, 2);
    expect(nw).toMatchObject({ width: 500, height: 250, x: 0, y: 50 });
  });

  it("a corner follows the bigger of the two drags", () => {
    const box = getImageResizeBox(start, handle("se"), 10, 100, 2);
    expect(box.width).toBe(600); // (200 + 100) * 2
  });

  it("never gets smaller than the minimum", () => {
    expect(getImageResizeBox(start, handle("e"), -9999, 0, 2).width).toBe(IMAGE_TILE_MIN_WIDTH);
  });
});
