import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { loadCanvasTileEntries } from "../../systems/home/homeTiles";
import { getSerendipityKind, isSerendipityCard } from "../../lib/serendipity";
import { peekTileShot, useTileShotsReady } from "../../lib/tileShots";
import HomeTileCard from "./HomeTileCard";
import "./HomeFiles.css";

// The folder object drawn for a canvas on Home: a grey folder with a few of
// the canvas's real tiles tucked inside. Hovering the folder's hover root
// (.ap-fo, or a canvas-folder tile) tips the frosted front forward and the
// tiles rise out. Used by the canvas-folder tile on Home's board
// (components/tiles/CanvasFolderTile.jsx).
//
// The folder shape is two 6-point outlines (back and frosted front) with
// rounded corners, drawn as clip-paths. Closed and open use the same vertex
// count, so the browser morphs one into the other on hover.

const KF_W = 372;
const KF_BACK_C = [[34.7, 21.6, 8], [152, 21.6, 6], [168.5, 46.1, 6], [345.7, 46.1, 8], [345.7, 247.6, 8], [34.7, 247.6, 8]];
const KF_BACK_O = [[85.8, 0, 7], [161.5, 0, 6], [174.5, 24.5, 6], [302.4, 24.5, 7], [346, 247.6, 8], [36, 247.6, 8]];
const KF_FRONT_C = [[24, 51.2, 8], [290, 51.2, 6], [309, 16.4, 6], [356.4, 16.4, 8], [350.8, 247.6, 8], [32, 247.6, 8]];
const KF_FRONT_O = [[0, 120.1, 8], [310, 120.1, 6], [348, 97.6, 6], [394.5, 97.6, 8], [348, 247.6, 8], [36, 247.6, 8]];

function roundedPath(points, ox = 4, oy = 8) {
  const n = points.length;
  const f = (v) => v.toFixed(1);
  let d = "";
  points.forEach((P, i) => {
    const A = points[(i - 1 + n) % n];
    const B = points[(i + 1) % n];
    const da = Math.hypot(A[0] - P[0], A[1] - P[1]);
    const db = Math.hypot(B[0] - P[0], B[1] - P[1]);
    const r1 = Math.min(P[2], da / 2) / da;
    const r2 = Math.min(P[2], db / 2) / db;
    const p1 = [P[0] + (A[0] - P[0]) * r1 + ox, P[1] + (A[1] - P[1]) * r1 + oy];
    const p2 = [P[0] + (B[0] - P[0]) * r2 + ox, P[1] + (B[1] - P[1]) * r2 + oy];
    d += `${i ? "L" : "M"}${f(p1[0])} ${f(p1[1])}Q${f(P[0] + ox)} ${f(P[1] + oy)} ${f(p2[0])} ${f(p2[1])}`;
  });
  return `${d}Z`;
}

// The clip-paths are computed once and shared by every folder.
let shapesInjected = false;
function injectFolderShapes() {
  if (shapesInjected || typeof document === "undefined") return;
  shapesInjected = true;
  const style = document.createElement("style");
  style.dataset.apHomeFiles = "";
  style.textContent = `
.ap-kf__back{clip-path:path("${roundedPath(KF_BACK_C)}")}
.ap-kf__front{clip-path:path("${roundedPath(KF_FRONT_C)}")}
.ap-fo:hover .ap-kf__back,.ap-fo:focus-within .ap-kf__back,.rack-slot--hover .ap-kf__back,.ap-kf--open .ap-kf__back{clip-path:path("${roundedPath(KF_BACK_O)}")}
.ap-fo:hover .ap-kf__front,.ap-fo:focus-within .ap-kf__front,.rack-slot--hover .ap-kf__front,.ap-kf--open .ap-kf__front{clip-path:path("${roundedPath(KF_FRONT_O)}")}`;
  document.head.appendChild(style);
}

function hashString(value) {
  let h = 1779033703 ^ value.length;
  for (let i = 0; i < value.length; i += 1) {
    h = Math.imul(h ^ value.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}

function seededRandom(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A canvas: its real tiles (up to MAX_FOLDER_TILES) tucked in the folder,
// read from the canvas file the first time the folder scrolls into view
// (loadCanvasTileEntries caches by path + last edit). They lie in a messy,
// overlapping heap, each at its own angle; a few poke out over the front when
// closed and the rest fill the folder, seen through its frosted front. On
// hover the whole heap rises out a little larger.
const MAX_FOLDER_TILES = 14;
// The tiles' area inside the 404 x 262 folder drawing (.ap-kf__tiles), px.
const TILE_AREA_W = 299;

function layoutFolderTiles(count, seed) {
  if (count <= 0) return [];
  const r = seededRandom(seed);
  // Roughly bell-shaped, so the heap bunches in the middle.
  const bell = () => (r() + r() + r()) / 3 - 0.5;
  // The first few (drawn on top) poke out when closed.
  const peeking = Math.min(count, count <= 3 ? count : 4);
  const order = Array.from({ length: count }, (_, i) => i);
  return order.map((i) => {
    const widthPx = Math.round(Math.min(150, Math.max(88, (count <= 2 ? 140 : 118) + bell() * 44)));
    const widthPct = (widthPx / TILE_AREA_W) * 100;
    // Centre point: spread across the folder but crowding the middle.
    const cx = 50 + bell() * (count <= 2 ? 30 : 76);
    const left = Math.max(-4, Math.min(104 - widthPct, cx - widthPct / 2));
    // Peeking tiles sit high; the rest lie lower, behind the front.
    const top = i < peeking ? 4 + Math.abs(bell()) * 30 : 26 + Math.abs(bell()) * 50;
    const rot = bell() * 56;
    const shown = i < peeking;
    return {
      width: widthPx,
      style: {
        "--x": `${left.toFixed(1)}%`,
        "--y": `${top.toFixed(1)}%`,
        "--r": `${rot.toFixed(1)}deg`,
        "--r2": `${(rot * 1.2 + bell() * 14).toFixed(1)}deg`,
        // Out of the folder: most of the tile clears the front on hover.
        "--rise": `${(-(48 + r() * 46)).toFixed(1)}%`,
        "--nx": `${(bell() * 14).toFixed(1)}%`,
        "--s0": shown ? 1 : 0.94,
        "--o0": 1,
        "--d": `${shown ? Math.round(r() * 40) : 50 + Math.round((i - peeking) * 22)}ms`,
        // Shuffled stacking: the heap overlaps in no particular order, but
        // the peeking ones stay above the rest.
        zIndex: shown ? 100 - i : Math.round(r() * 60),
      },
    };
  });
}

function hasFolderFace(entry) {
  return getSerendipityKind(entry.card) !== "link" || Boolean(entry.card?.image);
}

function useInView(ref) {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || inView) return undefined;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver((records) => {
      if (records.some((record) => record.isIntersecting)) setInView(true);
    }, { rootMargin: "300px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [inView, ref]);
  return inView;
}

// A tile can go in the folder if it has a real screenshot, or failing that,
// a drawn face with a picture (a link with no preview image would be an
// empty card).
function canShowInFolder(entry, folderPath) {
  if (peekTileShot(folderPath, entry.canvasFilePath, entry.card)?.url) return true;
  return isSerendipityCard(entry.card) && hasFolderFace(entry);
}

export function TileContents({ item, folderPath }) {
  const areaRef = useRef(null);
  const inView = useInView(areaRef);
  const [allEntries, setAllEntries] = useState(null);

  useEffect(() => {
    if (!inView) return undefined;
    let cancelled = false;
    loadCanvasTileEntries(item).then((list) => {
      if (!cancelled) setAllEntries(list);
    });
    return () => {
      cancelled = true;
    };
  }, [inView, item]);

  const tileIds = useMemo(() => allEntries?.map((entry) => entry.card.id) ?? null, [allEntries]);
  const shotsReady = useTileShotsReady(folderPath, item.filePath, tileIds);
  const entries = useMemo(() => {
    if (!allEntries || !shotsReady) return null;
    // Screenshots first: they look like the real thing.
    const usable = allEntries.filter((entry) => canShowInFolder(entry, folderPath));
    const withShot = usable.filter((entry) => peekTileShot(folderPath, entry.canvasFilePath, entry.card)?.url);
    const drawn = usable.filter((entry) => !withShot.includes(entry));
    return [...withShot, ...drawn].slice(0, MAX_FOLDER_TILES);
  }, [allEntries, folderPath, shotsReady]);

  const placed = useMemo(
    () => layoutFolderTiles(entries?.length ?? 0, hashString(item.filePath || item.name || "canvas")),
    [entries, item.filePath, item.name],
  );

  return (
    <span ref={areaRef} className="ap-kf__tiles">
      {entries?.map((entry, index) => (
        <span key={entry.key} className="ap-fo__it ap-fo__it--tile" style={placed[index].style}>
          <HomeTileCard entry={entry} folderPath={folderPath} width={placed[index].width} />
        </span>
      ))}
    </span>
  );
}

// The kraft folder itself, scaled to its box (designed at 372 wide).
export function KraftFolder({ open = false, variant = "folder", children, label = null }) {
  const boxRef = useRef(null);

  useLayoutEffect(() => {
    injectFolderShapes();
    const box = boxRef.current;
    if (!box) return undefined;
    const apply = () => box.style.setProperty("--k", (box.clientWidth / KF_W).toFixed(4));
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={boxRef} className="ap-fo__box">
      <div className={`ap-kf${open ? " ap-kf--open" : ""}${variant === "file" ? " ap-kf--file" : ""}`}>
        <div className="ap-kf__back" />
        <div className="ap-kf__in">{children}</div>
        <div className="ap-kf__front">
          {variant === "file" ? (
            <>
              {/* Frosted glass without backdrop-filter: the tiles again,
                  blurred, under a veil (HomeFiles.css). */}
              <div className="ap-kf__frost" aria-hidden="true">{children}</div>
              <div className="ap-kf__veil" />
            </>
          ) : null}
          {label}
        </div>
      </div>
      <svg className="ap-fo__dash" viewBox="0 0 320 200" preserveAspectRatio="none" aria-hidden="true">
        <path style={{ "--k": 0 }} d="M262 2l14-12" />
        <path style={{ "--k": 1 }} d="M282 8l18-10" />
        <path style={{ "--k": 2 }} d="M50 4l-10-12" />
        <path style={{ "--k": 3 }} d="M34 12l-14-8" />
        <path style={{ "--k": 2 }} d="M326 70h12" />
        <path style={{ "--k": 3 }} d="M326 80h8" />
      </svg>
    </div>
  );
}
