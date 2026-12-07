import { describe, expect, it } from "vitest";
import {
  clampVideoTileWidth,
  formatVideoTime,
  getVideoTileHeight,
  isVideoFileCard,
  isVideoFileExtension,
  normalizeVideoAspectRatio,
} from "../renderer/src/tiles/file/videoFile.js";
import { normalizeCard } from "../renderer/src/lib/workspace.js";

const videoCard = (extra = {}) => ({
  id: "v1",
  type: "file",
  title: "clip.mp4",
  file: { relativePath: "media/clip.mp4", fileName: "clip.mp4", extension: "mp4" },
  x: 0,
  y: 0,
  ...extra,
});

describe("video file tile", () => {
  it("recognises video extensions", () => {
    expect(isVideoFileExtension("MP4")).toBe(true);
    expect(isVideoFileExtension(".webm")).toBe(true);
    expect(isVideoFileExtension("pdf")).toBe(false);
    expect(isVideoFileCard(videoCard())).toBe(true);
    expect(isVideoFileCard({ type: "link" })).toBe(false);
  });

  it("clamps sizes and aspect ratios", () => {
    expect(clampVideoTileWidth(50)).toBe(200);
    expect(clampVideoTileWidth(undefined)).toBe(480);
    expect(getVideoTileHeight(480)).toBe(270);
    expect(getVideoTileHeight(400, 1)).toBe(400);
    expect(normalizeVideoAspectRatio(0)).toBeNull();
    expect(normalizeVideoAspectRatio(100)).toBe(4);
  });

  it("formats times", () => {
    expect(formatVideoTime(83.4)).toBe("1:23");
    expect(formatVideoTime(3723)).toBe("1:02:03");
    expect(formatVideoTime(Number.NaN)).toBe("0:00");
  });

  it("normalizes a video card to the video's proportions", () => {
    const card = normalizeCard(videoCard({ width: 600, height: 10, videoAspectRatio: 9 / 16 }));
    expect(card.width).toBe(600);
    expect(card.height).toBe(Math.round(600 / (9 / 16)));
    expect(card.videoAspectRatio).toBeCloseTo(9 / 16);
    expect(card.fileColor).toBeNull();
  });

  it("keeps other files in the default design", () => {
    const card = normalizeCard(videoCard({
      title: "doc.pdf",
      file: { relativePath: "doc.pdf", fileName: "doc.pdf", extension: "pdf" },
      videoAspectRatio: 2,
    }));
    expect(card.videoAspectRatio).toBeNull();
  });
});
