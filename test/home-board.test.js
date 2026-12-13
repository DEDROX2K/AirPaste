import { describe, expect, it } from "vitest";
import { reconcileHomeBoard } from "../renderer/src/lib/homeBoard.js";
import { createEmptyWorkspace, getWorkspaceActivePage, normalizeWorkspace } from "../renderer/src/lib/workspace.js";

const canvas = (id, name) => ({ id, name, path: `${name}.canvas`, filePath: `C:/ws/${name}.canvas` });
const cardsOf = (workspace) => getWorkspaceActivePage(normalizeWorkspace(workspace)).cards;
const folders = (workspace) => cardsOf(workspace).filter((card) => card.type === "canvas-folder");

describe("Home board", () => {
  it("lays out one folder per canvas the first time, with room between them", () => {
    const board = reconcileHomeBoard(createEmptyWorkspace(), [canvas("a", "A"), canvas("b", "B"), canvas("c", "C")]);
    const placed = folders(board);
    expect(placed.map((card) => card.title).sort()).toEqual(["A", "B", "C"]);
    const [first, second] = [...placed].sort((left, right) => left.x - right.x);
    expect(second.x - (first.x + first.width)).toBeGreaterThanOrEqual(64);
  });

  it("turns an old Home group into a rack holding its canvases", () => {
    const layout = { order: [], groups: [{ id: "g1", name: "Work", members: ["a", "b"], starred: false }] };
    const board = reconcileHomeBoard(createEmptyWorkspace(), [canvas("a", "A"), canvas("b", "B"), canvas("c", "C")], layout);
    const cards = cardsOf(board);
    const rack = cards.find((card) => card.type === "rack");
    expect(rack.title).toBe("Work");
    const racked = folders(board).filter((card) => card.parentRackId === rack.id).map((card) => card.title).sort();
    expect(racked).toEqual(["A", "B"]);
  });

  it("adds new canvases, drops deleted ones and follows renames", () => {
    const first = normalizeWorkspace(reconcileHomeBoard(createEmptyWorkspace(), [canvas("a", "A"), canvas("b", "B")]));
    const next = reconcileHomeBoard(first, [canvas("a", "Renamed"), canvas("c", "C")]);
    expect(folders(next).map((card) => card.title).sort()).toEqual(["C", "Renamed"]);
    expect(reconcileHomeBoard(normalizeWorkspace(next), [canvas("a", "Renamed"), canvas("c", "C")])).toBeNull();
  });
});

describe("canvas folder icon", () => {
  it("keeps a folder's icon through normalizing, and drops a blank one", async () => {
    const { normalizeCard } = await import("../renderer/src/lib/workspace.js");
    expect(normalizeCard({ id: "f", type: "canvas-folder", canvasKey: "a", icon: "car" }).icon).toBe("car");
    expect(normalizeCard({ id: "f", type: "canvas-folder", canvasKey: "a", icon: "  " }).icon).toBeNull();
  });
});

describe("Home board grid", () => {
  it("re-flows folders into rows in the order they sit, so a drop between two moves it there", async () => {
    const { layoutBoardGrid } = await import("../renderer/src/lib/homeBoard.js");
    const { normalizeCard } = await import("../renderer/src/lib/workspace.js");
    const folder = (id, x, y) => normalizeCard({ id, type: "canvas-folder", canvasKey: id, x, y });
    const laidOut = layoutBoardGrid([folder("a", 56, 56), folder("b", 400, 56), folder("c", 744, 56)], 3);
    const xs = Object.fromEntries(laidOut.map((card) => [card.id, card.x]));
    // drop "c" just right of "a" on the same row
    const dropped = laidOut.map((card) => (card.id === "c" ? normalizeCard({ ...card, x: xs.a + 60, y: card.y + 10 }) : card));
    const reflowed = layoutBoardGrid(dropped, 3);
    const order = [...reflowed].sort((left, right) => left.x - right.x).map((card) => card.id);
    expect(order).toEqual(["a", "c", "b"]);
    expect(new Set(reflowed.map((card) => card.y)).size).toBe(1);
  });
});

describe("racks on Home's board", () => {
  it("dropping one folder on another puts both on a new rack", async () => {
    const { rackTilesTogether: rackFoldersTogether } = await import("../renderer/src/tiles/rack/rackTogether.js");
    const { normalizeCard } = await import("../renderer/src/lib/workspace.js");
    const folder = (id, x) => normalizeCard({ id, type: "canvas-folder", canvasKey: id, x, y: 60 });
    const result = rackFoldersTogether([folder("a", 60), folder("b", 800)], "b", "a");
    const rack = result.cards.find((card) => card.id === result.rackId);
    expect(rack.type).toBe("rack");
    expect(rack.tileIds).toEqual(["a", "b"]);
    expect(rackFoldersTogether(result.cards, "a", "b")).toBeNull();
  });

  it("a rack takes 1 space for 1 folder, then one more for every two", async () => {
    const { getRackGridSpan } = await import("../renderer/src/lib/homeBoard.js");
    expect([1, 2, 3, 4, 5, 6, 7].map((count) => getRackGridSpan(count, 6))).toEqual([1, 2, 2, 3, 3, 4, 4]);
    expect(getRackGridSpan(9, 3)).toBe(3);
  });

  it("lays a rack out across its spaces, scaled to fill them", async () => {
    const { layoutBoardGrid } = await import("../renderer/src/lib/homeBoard.js");
    const { rackTilesTogether } = await import("../renderer/src/tiles/rack/rackTogether.js");
    const { normalizeCard } = await import("../renderer/src/lib/workspace.js");
    const folder = (id, x) => normalizeCard({ id, type: "canvas-folder", canvasKey: id, x, y: 60 });
    const { cards } = rackTilesTogether([folder("a", 60), folder("b", 800), folder("c", 1600)], "b", "a");
    const laid = layoutBoardGrid(cards, 4);
    const rack = laid.find((card) => card.type === "rack");
    const loose = laid.find((card) => card.id === "c");
    // Two folders take two spaces: the next folder starts in the third.
    expect(rack.boardScale).toBeGreaterThan(1);
    expect(loose.x).toBeCloseTo(rack.x + (rack.width * rack.boardScale) + 96, 0);
  });

  it("fits the grid to the window: wider windows get more columns", async () => {
    const { getBoardFit } = await import("../renderer/src/lib/homeBoard.js");
    expect(getBoardFit(1200).columns).toBe(4);
    expect(getBoardFit(600).columns).toBe(2);
    expect(getBoardFit(1200).zoom).toBeLessThan(1);
  });
});
