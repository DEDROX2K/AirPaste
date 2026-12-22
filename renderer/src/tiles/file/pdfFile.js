// An imported PDF (.pdf) shows in the PDF tile (components/tiles/PdfTile.jsx)
// instead of as a default file. Two states:
//
//   minimized  the default: a white title pill with an Expand button, and the
//              first page in a grey frame below it (the pill sits above the
//              frame, not over it).
//   expanded   the same pill with Minimize, every page stacked in the frame
//              (portrait or landscape), and a second Minimize pill hanging
//              under the frame so it is in reach at the bottom too.
//
// The tile's height follows from its width, the page proportions and the
// state, so it is computed here and never stored on its own. The page
// proportions (width / height, one per page) are saved on the card once the
// document has been read.

export const PDF_FILE_EXTENSIONS = Object.freeze(["pdf"]);

export const PDF_TILE_MIN_WIDTH = 260;
export const PDF_TILE_MAX_WIDTH = 1400;
export const PDF_TILE_DEFAULT_WIDTH = 362;

// Layout, in canvas px (the tile's width is the only free dimension).
export const PDF_HEADER_HEIGHT = 46; // the white title pill
export const PDF_PILL_GAP = 4; // between the pill (or dock) and the frame
export const PDF_BODY_TOP = PDF_HEADER_HEIGHT + PDF_PILL_GAP; // the frame starts under the pill
export const PDF_BODY_PAD_TOP = 11; // frame edge -> pages, all round
export const PDF_BODY_PAD = 11;
export const PDF_PAGE_GAP = 10;
export const PDF_DOCK_PILL_HEIGHT = 40; // the bottom Minimize pill
export const PDF_DOCK_HEIGHT = PDF_DOCK_PILL_HEIGHT + PDF_PILL_GAP; // pill plus its gap

const FALLBACK_PAGE_ASPECT = 210 / 297; // A4 portrait, until the pages are known
const MIN_PAGE_ASPECT = 0.1;
const MAX_PAGE_ASPECT = 10;
const MAX_STORED_PAGES = 1000;
// The minimized preview frame: portrait pages are cropped to a square (the
// top of the page), landscape ones show up to 3:2 before the sides are cut.
const PREVIEW_MIN_ASPECT = 1;
const PREVIEW_MAX_ASPECT = 1.5;

export function isPdfFileExtension(extension) {
  const normalized = String(extension ?? "").trim().replace(/^\.+/, "").toLowerCase();
  return PDF_FILE_EXTENSIONS.includes(normalized);
}

// An imported file card (type "file") that is a PDF.
export function isPdfFileCard(card) {
  if (card?.type !== "file") {
    return false;
  }

  return isPdfFileExtension(card.file?.extension || String(card.file?.fileName ?? "").split(".").pop());
}

export function clampPdfTileWidth(width) {
  return Math.round(Math.max(
    PDF_TILE_MIN_WIDTH,
    Math.min(PDF_TILE_MAX_WIDTH, Number.isFinite(width) ? width : PDF_TILE_DEFAULT_WIDTH),
  ));
}

// The saved page proportions: finite, clamped, three decimals, bounded.
export function normalizePdfPageAspects(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((aspect) => Number.isFinite(aspect) && aspect > 0)
    .slice(0, MAX_STORED_PAGES)
    .map((aspect) => Math.round(Math.min(MAX_PAGE_ASPECT, Math.max(MIN_PAGE_ASPECT, aspect)) * 1000) / 1000);
}

// width / height of the minimized preview frame.
export function getPdfPreviewAspect(pageAspects) {
  const first = normalizePdfPageAspects(pageAspects)[0] ?? 1;
  return Math.min(PREVIEW_MAX_ASPECT, Math.max(PREVIEW_MIN_ASPECT, first));
}

// Width of a page (and of the preview frame): the tile inside the frame padding.
export function getPdfPageWidth(width) {
  return Math.max(1, clampPdfTileWidth(width) - (PDF_BODY_PAD * 2));
}

export function getPdfPageHeight(width, aspect) {
  return Math.round(getPdfPageWidth(width) / (aspect > 0 ? aspect : FALLBACK_PAGE_ASPECT));
}

export function getPdfPreviewHeight(width, pageAspects) {
  return Math.round(getPdfPageWidth(width) / getPdfPreviewAspect(pageAspects));
}

export function getPdfTileHeight(width, pageAspects, expanded) {
  const pages = normalizePdfPageAspects(pageAspects);

  if (!expanded) {
    return PDF_BODY_TOP + PDF_BODY_PAD_TOP + getPdfPreviewHeight(width, pages) + PDF_BODY_PAD;
  }

  const list = pages.length > 0 ? pages : [FALLBACK_PAGE_ASPECT];
  const pagesHeight = list.reduce((sum, aspect) => sum + getPdfPageHeight(width, aspect), 0)
    + (PDF_PAGE_GAP * (list.length - 1));

  return PDF_BODY_TOP + PDF_BODY_PAD_TOP + pagesHeight + PDF_BODY_PAD + PDF_DOCK_HEIGHT;
}
