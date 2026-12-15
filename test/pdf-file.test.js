import { describe, expect, it } from "vitest";
import {
  PDF_TILE_DEFAULT_WIDTH,
  clampPdfTileWidth,
  getPdfPreviewAspect,
  getPdfTileHeight,
  isPdfFileCard,
  isPdfFileExtension,
  normalizePdfPageAspects,
} from "../renderer/src/tiles/file/pdfFile.js";
import { normalizeCard } from "../renderer/src/lib/workspace.js";

const pdfCard = (extra = {}) => ({
  id: "p1",
  type: "file",
  title: "Pitch.pdf",
  file: { relativePath: "docs/Pitch.pdf", fileName: "Pitch.pdf", extension: "pdf" },
  x: 0,
  y: 0,
  ...extra,
});

describe("pdf file tile", () => {
  it("recognises pdf files", () => {
    expect(isPdfFileExtension("PDF")).toBe(true);
    expect(isPdfFileExtension(".pdf")).toBe(true);
    expect(isPdfFileExtension("mp4")).toBe(false);
    expect(isPdfFileCard(pdfCard())).toBe(true);
    expect(isPdfFileCard({ type: "link" })).toBe(false);
  });

  it("clamps width and cleans page proportions", () => {
    expect(clampPdfTileWidth(10)).toBe(260);
    expect(clampPdfTileWidth(undefined)).toBe(PDF_TILE_DEFAULT_WIDTH);
    expect(normalizePdfPageAspects([0.7071067, -1, "x", 100, 1.5])).toEqual([0.707, 10, 1.5]);
    expect(normalizePdfPageAspects("nope")).toEqual([]);
  });

  it("crops portrait previews to a square and keeps landscape ones", () => {
    expect(getPdfPreviewAspect([0.7])).toBe(1);
    expect(getPdfPreviewAspect([1.33])).toBe(1.33);
    expect(getPdfPreviewAspect([3])).toBe(1.5);
    expect(getPdfPreviewAspect([])).toBe(1);
  });

  it("is 410 tall minimized at the default width, matching the design", () => {
    expect(getPdfTileHeight(362, [0.7], false)).toBe(26 + 32 + 340 + 11);
  });

  it("grows with every page when expanded", () => {
    const aspects = [1.5, 1.5, 1.5, 1.5];
    const minimized = getPdfTileHeight(362, aspects, false);
    const expanded = getPdfTileHeight(362, aspects, true);
    // 4 pages of 340 / 1.5 = 227, three 10px gaps, plus the dock.
    expect(expanded).toBe(26 + 32 + (4 * 227) + 30 + 11 + 38);
    expect(expanded).toBeGreaterThan(minimized);
  });

  it("normalizeCard sizes a pdf card from its state", () => {
    const mini = normalizeCard(pdfCard({ width: 362, pdfPages: [0.7, 0.7] }));
    expect(mini.width).toBe(362);
    expect(mini.height).toBe(getPdfTileHeight(362, [0.7, 0.7], false));
    expect(mini.pdfExpanded).toBe(false);

    const open = normalizeCard(pdfCard({ width: 362, pdfPages: [0.7, 0.7], pdfExpanded: true, height: 1 }));
    expect(open.pdfExpanded).toBe(true);
    expect(open.height).toBe(getPdfTileHeight(362, [0.7, 0.7], true));
  });

  it("leaves other files alone", () => {
    const video = normalizeCard({ ...pdfCard(), file: { relativePath: "a.mp4", fileName: "a.mp4", extension: "mp4" } });
    expect(video.pdfExpanded).toBe(false);
    expect(video.pdfPages).toEqual([]);
  });
});
