import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import ShellPixelTrail from "./components/ShellPixelTrail";
import AppLaunchSplash from "./components/AppLaunchSplash";
import CanvasSplitLayout from "./components/canvas/CanvasSplitLayout";
import FloatingCanvasWindow from "./components/canvas/FloatingCanvasWindow";
import { DevConsole } from "./components/DevConsole";
import { ErrorBoundary } from "./components/ErrorBoundary";
import PixelScreenTransition from "./components/PixelScreenTransition";
import QuickNote from "./components/QuickNote";
import { ToastStack } from "./components/ToastStack";
import { TopTabBar } from "./components/TopTabBar";
import { useAppContext } from "./context/useAppContext";
import { useLog } from "./hooks/useLog";
import { useTheme } from "./hooks/useTheme";
import { useToast } from "./hooks/useToast";
import { useMediaQuery } from "./hooks/useMediaQuery";
import { desktop } from "./lib/desktop";
import { installNeighbourReact } from "./systems/feel/neighbourReact";
import { ExternalLink } from "./components/ui/icons";

const LAST_POINTER_POSITION_KEY = "__airpasteLastPointerPosition";
const RESIZE_HANDLE_DIRECTIONS = ["n", "e", "s", "w", "ne", "nw", "se", "sw"];
const SCREEN_TRANSITION_DURATION_MS = 920;
// The pixel "cube" screen transition between Home and a canvas is off for
// now; views fade in and out instead (ShellLayers.css, AppProvider.showHome).
const ENABLE_SCREEN_TRANSITION = false;
const loadCanvasWorkspaceView = () => import("./components/CanvasWorkspaceView");
const loadLeftPagesPanel = () => import("./components/LeftPagesPanel");
const CanvasWorkspaceView = lazy(loadCanvasWorkspaceView);
const HomeShell = lazy(() => import("./components/HomeShell"));
const LeftPagesPanel = lazy(loadLeftPagesPanel);

function BootSplash({ label = "Preparing workspace", syncPending = null, onOverrideSyncWait }) {
  const displayLabel = syncPending
    ? "Waiting for this Dome to finish syncing…"
    : (!label || label === "Loading" ? "Preparing workspace" : label);

  // A quiet light screen while the app boots: the launch splash (the photo
  // + file panel) opens on top of it right after.
  return (
    <main className="boot-splash" aria-label="Starting AirPaste">
      <div className="boot-splash__stage">
        <img className="boot-splash__logo" src={`${import.meta.env.BASE_URL}logo.png`} alt="" draggable={false} />
        <div className="boot-splash__bars" aria-hidden="true">
          {Array.from({ length: 12 }, (_, index) => (
            <span key={index} style={{ "--boot-bar-index": index }} />
          ))}
        </div>
      </div>
      <div className="boot-splash__status">
        <span className="boot-splash__message">{displayLabel}</span>
        {syncPending ? (
          <>
            <span className="boot-splash__submessage">
              {syncPending.pending?.length
                ? `Still downloading: ${syncPending.pending.join(", ")}. Opening now risks losing data that hasn't finished syncing.`
                : "Opening now risks losing data that hasn't finished syncing."}
            </span>
            <button
              type="button"
              className="boot-splash__override"
              onClick={onOverrideSyncWait}
            >
              <ExternalLink size={14} aria-hidden="true" /> Open anyway
            </button>
          </>
        ) : null}
      </div>
    </main>
  );
}

function WindowResizeHandles() {
  function beginResize(direction, event) {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const startClientX = event.clientX;
    const startClientY = event.clientY;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    desktop.window.resizeStart?.(direction);

    // One resize per frame: each one is an IPC round trip, and the window's
    // resize then runs every resize listener and observer in the app.
    let pending = null;
    let frame = 0;
    const handlePointerMove = (moveEvent) => {
      pending = [moveEvent.clientX - startClientX, moveEvent.clientY - startClientY];
      if (frame) {
        return;
      }
      frame = requestAnimationFrame(() => {
        frame = 0;
        desktop.window.resizeMove?.(...pending);
      });
    };

    const finishResize = () => {
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
        if (pending) desktop.window.resizeMove?.(...pending);
      }
      desktop.window.resizeEnd?.();
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", finishResize);
      window.removeEventListener("pointercancel", finishResize);
      window.removeEventListener("blur", finishResize);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", finishResize);
    window.addEventListener("pointercancel", finishResize);
    window.addEventListener("blur", finishResize);
  }

  return (
    <div className="window-resize-handles" aria-hidden="true">
      {RESIZE_HANDLE_DIRECTIONS.map((direction) => (
        <div
          key={direction}
          className={`window-resize-handle window-resize-handle--${direction}`}
          onPointerDown={(event) => beginResize(direction, event)}
        />
      ))}
    </div>
  );
}

function AppViewFallback() {
  return (
    <div className="app-shell__view-loading" aria-live="polite">
      <span className="app-shell__view-loading-label">Loading workspace</span>
    </div>
  );
}

export default function App() {
  useTheme();
  const isNarrowDesktop = useMediaQuery("(max-width: 1079px)");
  const [isClosing, setIsClosing] = useState(false);
  const [screenTransition, setScreenTransition] = useState(null);
  const previousEditorKeyRef = useRef(null);
  const transitionTimeoutRef = useRef(0);

  const usesCustomTitlebar = desktop.window.usesCustomTitlebar;
  const usesCustomWindowResize = desktop.window.usesCustomWindowResize;
  const {
    booting,
    bootSyncPending,
    overrideSyncWait,
    currentEditor,
    error,
    flushAllPendingCanvasSaves,
    isLoading,
    loadingLabel,
    setError,
  } = useAppContext();
  const { log } = useLog();
  const { toast } = useToast();
  const currentEditorKey = useMemo(() => (
    currentEditor.kind === "canvas"
      ? `${currentEditor.kind}:${currentEditor.filePath ?? ""}`
      : currentEditor.kind
  ), [currentEditor]);

  const markWindowClosing = useCallback(() => {
    if (isClosing) {
      return;
    }

    setIsClosing(true);
  }, [isClosing]);

  const requestWindowClose = useCallback(() => {
    markWindowClosing();
    desktop.window.close();
  }, [markWindowClosing]);

  const handlePrepareClose = useCallback(() => {
    markWindowClosing();
    // Flush any debounced-but-unsaved canvas edits before the window is
    // allowed to actually close; main.js waits for this acknowledgment
    // (with its own safety-net timeout) rather than closing on a blind timer.
    Promise.resolve(flushAllPendingCanvasSaves?.())
      .catch(() => {})
      .finally(() => desktop.window.notifyReadyToClose?.());
  }, [flushAllPendingCanvasSaves, markWindowClosing]);

  useEffect(() => desktop.window.onPrepareClose(handlePrepareClose), [handlePrepareClose]);

  useEffect(() => () => {
    window.clearTimeout(transitionTimeoutRef.current);
  }, []);

  // Hovering a card nudges the cards around it (see neighbourReact.js).
  useEffect(() => installNeighbourReact(), []);

  useEffect(() => {
    if (booting) {
      previousEditorKeyRef.current = currentEditorKey;
      return undefined;
    }

    const previousEditorKey = previousEditorKeyRef.current;
    previousEditorKeyRef.current = currentEditorKey;

    if (!previousEditorKey || previousEditorKey === currentEditorKey) {
      return undefined;
    }

    if (!ENABLE_SCREEN_TRANSITION) {
      return undefined;
    }

    const previousIsCanvas = previousEditorKey.startsWith("canvas:");
    const currentIsCanvas = currentEditorKey.startsWith("canvas:");

    // Reserve the full-screen effect for entering or leaving a workspace.
    // Moving between pages within an open canvas should feel instantaneous.
    if (previousIsCanvas === currentIsCanvas) {
      return undefined;
    }

    const pointer = window[LAST_POINTER_POSITION_KEY];
    const fallbackOrigin = {
      x: Math.round(window.innerWidth / 2),
      y: Math.round(window.innerHeight / 2),
    };

    setScreenTransition({
      id: Date.now(),
      origin: pointer && Number.isFinite(pointer.x) && Number.isFinite(pointer.y) ? pointer : fallbackOrigin,
      fromLabel: previousIsCanvas ? "canvas" : "home",
      toLabel: currentIsCanvas ? "canvas" : "home",
    });

    window.clearTimeout(transitionTimeoutRef.current);
    transitionTimeoutRef.current = window.setTimeout(() => {
      setScreenTransition(null);
    }, SCREEN_TRANSITION_DURATION_MS);

    return () => window.clearTimeout(transitionTimeoutRef.current);
  }, [booting, currentEditorKey]);

  // While Home is up, fetch the canvas code in the background so opening a
  // canvas doesn't wait on it.
  useEffect(() => {
    if (booting || currentEditor.kind === "canvas") {
      return undefined;
    }

    const prefetch = () => {
      void loadCanvasWorkspaceView();
      void loadLeftPagesPanel();
    };

    if (typeof window.requestIdleCallback === "function") {
      const idleId = window.requestIdleCallback(prefetch, { timeout: 3000 });
      return () => window.cancelIdleCallback(idleId);
    }

    const timeoutId = window.setTimeout(prefetch, 1500);
    return () => window.clearTimeout(timeoutId);
  }, [booting, currentEditor.kind]);

  useEffect(() => {
    const updatePointerPosition = (event) => {
      window[LAST_POINTER_POSITION_KEY] = {
        x: event.clientX,
        y: event.clientY,
      };
    };

    window.addEventListener("pointermove", updatePointerPosition);
    window.addEventListener("pointerdown", updatePointerPosition);

    return () => {
      window.removeEventListener("pointermove", updatePointerPosition);
      window.removeEventListener("pointerdown", updatePointerPosition);
    };
  }, []);

  useEffect(() => {
    if (!error) {
      return;
    }

    log("error", error);
    toast("error", error);
    setError("");
  }, [error, log, setError, toast]);

  if (booting) {
    return (
      <div className="app-shell app-shell--booting">
        <BootSplash
          label={loadingLabel || "Preparing workspace"}
          syncPending={bootSyncPending}
          onOverrideSyncWait={overrideSyncWait}
        />
      </div>
    );
  }

  return (
    <div className={`app-shell app-shell--with-tabs app-shell--ready ${usesCustomTitlebar ? "app-shell--custom-titlebar" : "app-shell--native-frame"} ${isLoading ? "app-shell--loading" : ""} ${isClosing ? "app-shell--closing" : ""}`}>
      {usesCustomTitlebar && usesCustomWindowResize ? <WindowResizeHandles /> : null}
      <div className="app-window">
        <ShellPixelTrail />
        <TopTabBar usesCustomTitlebar={usesCustomTitlebar} onRequestClose={requestWindowClose} />

        <div className="app-shell__view-container">
          <Suspense fallback={<AppViewFallback />}>
            {currentEditor.kind === "canvas" ? (
              <ErrorBoundary
                key={currentEditorKey}
                label="canvas"
                title="This canvas couldn't be displayed"
                description="Your data on disk has not been changed. Try again, or go back to Home and reopen it."
              >
                <div className={`app-shell__workspace-layout${isNarrowDesktop ? " app-shell__workspace-layout--narrow" : ""}`}>
                  <LeftPagesPanel isNarrowDesktop={isNarrowDesktop} />
                  <CanvasSplitLayout CanvasView={CanvasWorkspaceView} />
                </div>
              </ErrorBoundary>
            ) : null}
            {currentEditor.kind === "home" ? (
              <ErrorBoundary
                key={currentEditorKey}
                label="home"
                title="Home couldn't be displayed"
                description="Your files on disk have not been changed. Try again, or restart AirPaste."
              >
                <HomeShell />
              </ErrorBoundary>
            ) : null}
          </Suspense>
          {ENABLE_SCREEN_TRANSITION ? (
            <PixelScreenTransition
              active={Boolean(screenTransition)}
              transitionId={screenTransition?.id ?? 0}
              origin={screenTransition?.origin ?? null}
              fromLabel={screenTransition?.fromLabel ?? "screen"}
              toLabel={screenTransition?.toLabel ?? "screen"}
            />
          ) : null}
        </div>
      </div>

      <ErrorBoundary
        label="floating view"
        title="The floating view couldn't be displayed"
        description="Your data on disk has not been changed. Close it and try again."
      >
        <FloatingCanvasWindow CanvasView={CanvasWorkspaceView} />
      </ErrorBoundary>
      <QuickNote />
      {import.meta.env.DEV && <DevConsole />}
      <AppLaunchSplash />
      {/* Toasts used to speak through the titlebar eye, which is hidden for now. */}
      <ToastStack />
    </div>
  );
}
