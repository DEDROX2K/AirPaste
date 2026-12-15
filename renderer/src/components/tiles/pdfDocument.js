// Reads a PDF for the PDF tile. pdf.js is heavy, so it is only imported the
// first time a PDF tile needs it (its own chunk), and its worker runs off the
// main thread.

let pdfjsPromise = null;

function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]).then(([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    });
    // A failed load (offline dev server) may be retried by the next tile.
    pdfjsPromise.catch(() => {
      pdfjsPromise = null;
    });
  }

  return pdfjsPromise;
}

// Opens the PDF at `url`. Resolves { doc, aspects, destroy }: `aspects` is the
// width / height of every page (as shown, so rotation is respected).
export async function openPdf(url) {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ url });
  const destroy = () => {
    void task.destroy().catch(() => {});
  };

  try {
    const doc = await task.promise;
    const aspects = await Promise.all(Array.from({ length: doc.numPages }, async (_, index) => {
      const page = await doc.getPage(index + 1);
      const viewport = page.getViewport({ scale: 1 });
      page.cleanup();
      return viewport.width / viewport.height;
    }));

    return { doc, aspects, destroy };
  } catch (error) {
    destroy();
    throw error;
  }
}
