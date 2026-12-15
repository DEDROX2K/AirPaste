import { memo, useEffect, useRef, useState } from "react";

// One PDF page drawn on a canvas. A page is only painted while it is within
// reach of the viewport (so a 200-page PDF doesn't hold 200 bitmaps) and is
// repainted when the tile's width changes.

const NEAR_MARGIN = "900px 0px";
// Pixels drawn per CSS pixel of page width, and the most pixels across.
// Compressed is light on memory; hi-res stays sharp when zoomed in.
const QUALITY = {
  compressed: { density: 1.25, maxWide: 1400 },
  hires: { density: 3, maxWide: 4000 },
};

function PdfPageCanvas({ doc, pageNumber, cssWidth, className = "", fit = "fill", hiRes = false }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const [isNear, setNear] = useState(false);

  useEffect(() => {
    const node = wrapRef.current;

    if (!node || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => setNear(entries.some((entry) => entry.isIntersecting)),
      { rootMargin: NEAR_MARGIN },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;

    if (!canvas || !doc) {
      return undefined;
    }

    if (!isNear) {
      // Out of reach: give the bitmap back.
      canvas.width = 0;
      canvas.height = 0;
      return undefined;
    }

    let cancelled = false;
    let renderTask = null;

    (async () => {
      try {
        const page = await doc.getPage(pageNumber);

        if (cancelled) {
          return;
        }

        const base = page.getViewport({ scale: 1 });
        const quality = hiRes ? QUALITY.hires : QUALITY.compressed;
        const density = Math.max(1, window.devicePixelRatio || 1) * quality.density;
        const pixelsWide = Math.min(quality.maxWide, Math.round(cssWidth * density));
        const viewport = page.getViewport({ scale: pixelsWide / base.width });
        // Paint off screen, then swap, so a repaint never shows a blank page.
        const buffer = document.createElement("canvas");
        buffer.width = Math.ceil(viewport.width);
        buffer.height = Math.ceil(viewport.height);
        renderTask = page.render({
          canvas: buffer,
          canvasContext: buffer.getContext("2d"),
          viewport,
          background: "#ffffff",
        });
        await renderTask.promise;

        if (cancelled) {
          return;
        }

        canvas.width = buffer.width;
        canvas.height = buffer.height;
        canvas.getContext("2d").drawImage(buffer, 0, 0);
        page.cleanup();
      } catch {
        // A cancelled render rejects; a broken page just stays blank.
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [doc, pageNumber, cssWidth, isNear, hiRes]);

  return (
    <div ref={wrapRef} className={`pdf-page ${className}`.trim()}>
      <canvas ref={canvasRef} className={`pdf-page__canvas pdf-page__canvas--${fit}`} />
    </div>
  );
}

export default memo(PdfPageCanvas);
