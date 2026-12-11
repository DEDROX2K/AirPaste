import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAppContext } from "../../context/useAppContext";
import { CanvasPaneContext } from "../../context/CanvasPaneContext";
import { CanvasFileScope } from "../canvas/CanvasPane";
import { desktop } from "../../lib/desktop";
import { canvasLayoutKey } from "../../lib/homeLayout";
import { getBoardFit, reconcileHomeBoard } from "../../lib/homeBoard";
import { HomeBoardContext } from "./HomeBoardContext";
import "./HomeBoard.css";

const CanvasWorkspaceView = lazy(() => import("../CanvasWorkspaceView"));

// The board's canvas runs in its own pane: compact (no dock), and never the
// "active" pane, so typing, paste and canvas shortcuts on Home don't edit
// it. homeBoard trims its right-click menu to racks and snapping and stops
// double-click text and file drops (CanvasWorkspaceView).
const HOME_BOARD_PANE = Object.freeze({
  paneId: "home",
  isActive: false,
  isSecondary: true,
  splitEnabled: false,
  compact: true,
  toggleSplit: null,
  homeBoard: true,
});

// Home's Files view: a grid of folders, one per canvas file, that you can
// rearrange and put on racks. Underneath it's a canvas (.airpaste/
// home-board.canvas) so dragging and racks are the canvas's own, but it
// reads as a page: folders flow into rows (lib/homeBoard.js re-flows them
// after every change), the wheel only scrolls, and there's no dot grid,
// pan or zoom. A double-click opens a canvas.
export default function HomeBoard({ folderPath, canvases, layout, onOpenCanvas }) {
  const {
    canvasWorkspaces,
    ensureCanvasLoaded,
    setHomeBoardPath,
    updateCanvasWorkspaceForPath,
  } = useAppContext();
  const [boardPath, setBoardPath] = useState(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (!folderPath) return undefined;
    let cancelled = false;
    setBoardPath(null);
    setLoadError("");

    (async () => {
      try {
        const path = await desktop.workspace.ensureHomeBoard(folderPath);
        if (!path) throw new Error("The Home board needs the desktop app.");
        if (cancelled) return;
        // Registered for autosave before it loads, so the layout made right
        // after loading is saved (not taken as the as-loaded state).
        setHomeBoardPath(path);
        await ensureCanvasLoaded(path);
        if (!cancelled) setBoardPath(path);
      } catch (error) {
        if (!cancelled) setLoadError(error?.message || "Couldn't open the Home board.");
      }
    })();

    return () => {
      cancelled = true;
      setHomeBoardPath(null);
    };
  }, [ensureCanvasLoaded, folderPath, setHomeBoardPath]);

  const board = boardPath ? canvasWorkspaces?.[boardPath]?.present ?? null : null;

  // Grid columns that fit the board's width, and the zoom that fills it
  // (re-flows and re-scales on resize).
  const boxRef = useRef(null);
  const [fit, setFit] = useState({ columns: 4, zoom: 0.4 });
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const measure = () => {
      const next = getBoardFit(box.clientWidth);
      setFit((current) => (current.columns === next.columns && current.zoom === next.zoom ? current : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // Folders follow the canvas files. Skipped while the list is still empty
  // (Home loading), which would otherwise clear the board.
  useEffect(() => {
    if (!board || !boardPath || !Array.isArray(canvases) || canvases.length === 0) return;
    if (!reconcileHomeBoard(board, canvases, layout, fit)) return;
    updateCanvasWorkspaceForPath(boardPath, (current) => reconcileHomeBoard(current, canvases, layout, fit) ?? current);
  }, [board, boardPath, canvases, fit, layout, updateCanvasWorkspaceForPath]);

  // Home hands a new function each render; folders get one stable opener.
  const openCanvasRef = useRef(onOpenCanvas);
  openCanvasRef.current = onOpenCanvas;
  const boardContext = useMemo(() => ({
    itemsByKey: new Map((canvases ?? []).map((item) => [canvasLayoutKey(item), item])),
    folderPath,
    openCanvas: (item) => openCanvasRef.current?.(item),
  }), [canvases, folderPath]);

  const loading = <div className="ap-home-board__state">{loadError || "Opening your canvases…"}</div>;

  return (
    <HomeBoardContext.Provider value={boardContext}>
      <div ref={boxRef} className="ap-home-board">
        {boardPath ? (
          <CanvasFileScope filePath={boardPath} name="Home" fallback={loading}>
            <CanvasPaneContext.Provider value={HOME_BOARD_PANE}>
              <Suspense fallback={loading}>
                <CanvasWorkspaceView />
              </Suspense>
            </CanvasPaneContext.Provider>
          </CanvasFileScope>
        ) : loading}
      </div>
    </HomeBoardContext.Provider>
  );
}
