import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DEFAULT_PAGE_ICON, PAGE_ICONS } from "../lib/pageIcons";
import { CARD_COLORS } from "../lib/cardColors";
import "./PageIconPicker.css";

const GAP = 8;

// A grid of icons for a page, opened from the page's icon in the pages
// panel. Picking one applies it straight away and closes; Escape or a press
// outside closes without changing anything. Arrow keys move through the
// grid, Enter picks.
//
// With onPickColor it also shows a row of colour swatches on top (a canvas
// folder's colour mark); a colour applies straight away and leaves the
// picker open, so an icon can be picked too.
export default function PageIconPicker({ anchorRef, value, onPick, onClose, colorValue = null, onPickColor = null }) {
  const popRef = useRef(null);
  const [pos, setPos] = useState(null);
  const current = value || DEFAULT_PAGE_ICON;

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const pop = popRef.current;
    if (!anchor || !pop) return undefined;

    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const width = pop.offsetWidth;
      const height = pop.offsetHeight;
      // Beside the panel, top edges lined up; kept on screen.
      const left = Math.min(window.innerWidth - width - GAP, rect.right + GAP);
      const top = Math.max(GAP, Math.min(window.innerHeight - height - GAP, rect.top - 6));
      setPos({ left, top });
    };

    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchorRef]);

  useLayoutEffect(() => {
    popRef.current?.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onDown = (event) => {
      if (popRef.current?.contains(event.target) || anchorRef.current?.contains(event.target)) return;
      onClose();
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [anchorRef, onClose]);

  const handleKeyDown = (event) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      anchorRef.current?.focus();
      return;
    }

    const buttons = [...(popRef.current?.querySelectorAll(".page-icon-picker__option") ?? [])];
    const index = buttons.indexOf(document.activeElement);
    if (index < 0) return;
    const columns = getComputedStyle(popRef.current).gridTemplateColumns.split(" ").filter(Boolean).length || 8;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[event.key];
    if (step) {
      event.preventDefault();
      buttons[Math.max(0, Math.min(buttons.length - 1, index + step))]?.focus();
    }
  };

  return createPortal(
    <div
      ref={popRef}
      className="page-icon-picker"
      role="radiogroup"
      aria-label="Page icon"
      style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden" }}
      onKeyDown={handleKeyDown}
      onPointerDown={(event) => event.stopPropagation()}
      // Rendered in a portal but still inside the page row in React's tree:
      // without this a pick would also open that page.
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      {onPickColor ? (
        <div className="page-icon-picker__colors" role="group" aria-label="Colour">
          {[{ id: null, label: "No colour", swatch: null }, ...CARD_COLORS].map((color) => (
            <button
              key={color.id ?? "none"}
              type="button"
              className={`page-icon-picker__color${color.id ? "" : " page-icon-picker__color--none"}${(colorValue ?? null) === color.id ? " is-selected" : ""}`}
              style={color.swatch ? { "--swatch": color.swatch } : undefined}
              aria-label={color.label}
              aria-pressed={(colorValue ?? null) === color.id}
              title={color.label}
              tabIndex={-1}
              onClick={() => onPickColor(color.id)}
            />
          ))}
        </div>
      ) : null}
      {PAGE_ICONS.map(({ key, label, Icon }) => {
        const selected = key === current;
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={label}
            title={label}
            tabIndex={selected ? 0 : -1}
            className={`page-icon-picker__option${selected ? " is-selected" : ""}`}
            onClick={() => {
              onPick(key === DEFAULT_PAGE_ICON ? null : key);
              onClose();
            }}
          >
            <Icon size={18} aria-hidden="true" />
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
