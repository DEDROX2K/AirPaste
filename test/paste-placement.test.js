import { describe, expect, it } from "vitest";
import { getPasteZone, pickPastePoint } from "../renderer/src/systems/canvas/pastePlacement.js";

const view = { left: 0, top: 0, right: 1000, bottom: 600 };

describe("paste placement", () => {
  it("keeps the zone inside the middle of the view", () => {
    expect(getPasteZone(view, 0.2)).toEqual({ left: 200, top: 120, right: 800, bottom: 480 });
  });

  it("lands the whole item inside the zone at the extremes of the random range", () => {
    const size = { width: 200, height: 100 };
    const low = pickPastePoint(view, size, () => 0, 0.2);
    const high = pickPastePoint(view, size, () => 0.999999, 0.2);
    expect(low).toEqual({ x: 300, y: 170 });
    expect(high.x).toBeLessThanOrEqual(700);
    expect(high.y).toBeLessThanOrEqual(430);
  });

  it("scatters repeated pastes", () => {
    const points = new Set(Array.from({ length: 20 }, () => JSON.stringify(pickPastePoint(view, { width: 100, height: 100 }))));
    expect(points.size).toBeGreaterThan(5);
  });

  it("centres an item bigger than the zone", () => {
    expect(pickPastePoint(view, { width: 900, height: 900 }, () => 0.3, 0.2)).toEqual({ x: 500, y: 300 });
  });

  it("returns null with nothing measured", () => {
    expect(pickPastePoint(null)).toBeNull();
    expect(pickPastePoint({ left: 0, top: 0, right: 0, bottom: 0 })).toBeNull();
  });
});
