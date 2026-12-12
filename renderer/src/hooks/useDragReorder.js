import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";

// Press on a row's text and drag up or down: the row lifts and follows the
// pointer, the others slide to make room, and on release the list is
// reordered. A press that moves sideways first stays a normal text press
// (caret, selection), so editing is untouched.
//
// Works inside the zoomed canvas: offsets are measured on screen and
// converted to the row's own (unscaled) pixels.

const START_PX = 6;
const SLIDE = "transform 160ms cubic-bezier(0.2, 0, 0, 1)";

export function useDragReorder(listRef, { rowSelector, handleSelector, onReorder, enabled = true }) {
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  useEffect(() => {
    const list = listRef.current;
    if (!list || !enabled) return undefined;

    let press = null;
    let drag = null;

    const rowsOf = () => [...list.children].filter((node) => node.matches?.(rowSelector));

    function stopListening() {
      window.removeEventListener("pointermove", handleMove, true);
      window.removeEventListener("pointerup", handleUp, true);
      window.removeEventListener("pointercancel", handleCancel, true);
    }

    function clearStyles() {
      if (!drag) return;
      for (const row of drag.rows) {
        row.style.transform = "";
        row.style.transition = "";
        row.style.zIndex = "";
        row.style.position = "";
        row.classList.remove("is-reorder-dragging");
      }
      list.classList.remove("is-reordering");
      document.documentElement.classList.remove("ap-reordering");
    }

    function finish(commit) {
      stopListening();
      const current = drag;
      press = null;
      if (!current) return;
      if (commit && current.to !== current.from) {
        // Re-render in the new order before the offsets are dropped, so the
        // rows never flash back to where they started.
        flushSync(() => onReorderRef.current?.(current.from, current.to));
      }
      clearStyles();
      drag = null;
    }

    function begin() {
      const rows = rowsOf();
      const from = rows.indexOf(press.row);
      if (from < 0 || rows.length < 2) return false;

      const rects = rows.map((row) => row.getBoundingClientRect());
      const fromRect = rects[from];
      const scale = fromRect.height / (press.row.offsetHeight || fromRect.height) || 1;
      // How far a neighbour moves to fill the gap: the row plus its spacing.
      const shift = from < rows.length - 1
        ? rects[from + 1].top - fromRect.top
        : fromRect.bottom - rects[from - 1].bottom;

      const active = document.activeElement;
      if (active instanceof HTMLElement && press.row.contains(active)) active.blur();
      window.getSelection?.()?.removeAllRanges();

      rows.forEach((row, index) => {
        row.style.transition = index === from ? "none" : SLIDE;
      });
      press.row.style.position = "relative";
      press.row.style.zIndex = "2";
      press.row.classList.add("is-reorder-dragging");
      list.classList.add("is-reordering");
      document.documentElement.classList.add("ap-reordering");

      drag = { rows, rects, from, to: from, scale, shift, startY: press.y };
      return true;
    }

    function handleMove(event) {
      if (!press || event.pointerId !== press.pointerId) return;

      if (!drag) {
        const dx = event.clientX - press.x;
        const dy = event.clientY - press.y;
        if (Math.abs(dx) > START_PX && Math.abs(dx) >= Math.abs(dy)) {
          // Sideways first: this is text selection, not a reorder.
          finish(false);
          return;
        }
        if (Math.abs(dy) < START_PX) return;
        if (!begin()) {
          finish(false);
          return;
        }
      }

      event.preventDefault();
      const { rows, rects, from, scale, shift } = drag;
      const dy = event.clientY - drag.startY;
      const center = rects[from].top + rects[from].height / 2 + dy;
      let to = 0;
      rects.forEach((rect, index) => {
        if (index !== from && rect.top + rect.height / 2 < center) to += 1;
      });
      drag.to = to;

      rows.forEach((row, index) => {
        if (index === from) {
          row.style.transform = `translateY(${dy / scale}px)`;
          return;
        }
        let offset = 0;
        if (from < to && index > from && index <= to) offset = -shift;
        if (to < from && index >= to && index < from) offset = shift;
        row.style.transform = offset ? `translateY(${offset / scale}px)` : "";
      });
    }

    function handleUp(event) {
      if (!press || event.pointerId !== press.pointerId) return;
      // The release point decides, not the last move before it.
      if (drag) handleMove(event);
      finish(true);
    }

    function handleCancel(event) {
      if (press && event.pointerId === press.pointerId) finish(false);
    }

    function handleDown(event) {
      if (event.button !== 0 || press) return;
      const handle = event.target instanceof Element ? event.target.closest(handleSelector) : null;
      const row = handle?.closest(rowSelector);
      if (!row || row.parentElement !== list) return;
      press = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, row };
      window.addEventListener("pointermove", handleMove, true);
      window.addEventListener("pointerup", handleUp, true);
      window.addEventListener("pointercancel", handleCancel, true);
    }

    // Capture: the row's text field stops its own pointerdown from
    // reaching the canvas, which must not hide it from this list.
    list.addEventListener("pointerdown", handleDown, true);
    return () => {
      list.removeEventListener("pointerdown", handleDown, true);
      finish(false);
    };
  }, [enabled, handleSelector, listRef, rowSelector]);
}

export function moveItem(items, from, to) {
  if (from === to || from < 0 || from >= items.length) return items;
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item);
  return next;
}
