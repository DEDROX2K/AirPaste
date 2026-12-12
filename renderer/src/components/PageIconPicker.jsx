import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DEFAULT_PAGE_ICON, PAGE_ICONS } from "../lib/pageIcons";
import { getCatalogIconComponent, isCatalogIconKey, loadIconCatalog } from "../lib/iconCatalog";
import { CARD_COLORS } from "../lib/cardColors";
import { Search } from "./ui/icons";
import "./PageIconPicker.css";

const GAP = 8;
const POPULAR = "popular";
const SEARCH_LIMIT = 240;

// Icons (and a colour) for a page or a canvas folder, opened from its icon.
// On top, a row of colour swatches (when onPickColor is given): a colour
// applies straight away and leaves the picker open. Below, every icon in
// the app's icon set, under category tabs ("Popular" is the hand-picked
// set) with a search box across all of them. Picking an icon applies it
// and closes; Escape or a press outside closes without changing anything.
// Arrow keys move through the grid, Enter picks.
export default function PageIconPicker({ anchorRef, value, onPick, onClose, colorValue = null, onPickColor = null }) {
  const popRef = useRef(null);
  const gridRef = useRef(null);
  const searchRef = useRef(null);
  const [pos, setPos] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [query, setQuery] = useState("");
  const current = value || DEFAULT_PAGE_ICON;
  const [category, setCategory] = useState(POPULAR);

  useEffect(() => {
    let live = true;
    loadIconCatalog().then((loaded) => {
      if (!live) return;
      setCatalog(loaded);
      // Open on the tab that holds the current icon.
      if (isCatalogIconKey(current)) {
        const home = loaded.categories.find((entry) => entry.icons.some((icon) => icon.key === current));
        if (home) setCategory(home.id);
      }
    }, () => {});
    return () => {
      live = false;
    };
    // Only on open: later picks close the picker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const pop = popRef.current;
    if (!anchor || !pop) return undefined;

    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const width = pop.offsetWidth;
      const height = pop.offsetHeight;
      // Beside the anchor, top edges lined up; kept on screen.
      const left = Math.min(window.innerWidth - width - GAP, rect.right + GAP);
      const top = Math.max(GAP, Math.min(window.innerHeight - height - GAP, rect.top - 6));
      setPos({ left, top });
    };

    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchorRef]);

  useLayoutEffect(() => {
    searchRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onDown = (event) => {
      if (popRef.current?.contains(event.target) || anchorRef.current?.contains(event.target)) return;
      onClose();
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [anchorRef, onClose]);

  const popular = useMemo(
    () => PAGE_ICONS.map(({ key, label, Icon }) => ({ key, label, Icon })),
    [],
  );

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) {
      const matches = popular.filter((icon) => words.every((word) => icon.label.toLowerCase().includes(word)));
      const seen = new Set(matches.map((icon) => icon.label.toLowerCase()));
      for (const icon of catalog?.all ?? []) {
        if (matches.length >= SEARCH_LIMIT) break;
        if (seen.has(icon.label.toLowerCase())) continue;
        if (words.every((word) => icon.search.includes(word))) matches.push(icon);
      }
      return matches;
    }
    if (category === POPULAR) return popular;
    return catalog?.categories.find((entry) => entry.id === category)?.icons ?? [];
  }, [catalog, category, popular, query]);

  useEffect(() => {
    gridRef.current?.scrollTo?.({ top: 0 });
  }, [category, query]);

  const pick = (key) => {
    onPick(key === DEFAULT_PAGE_ICON ? null : key);
    onClose();
  };

  const handleKeyDown = (event) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      if (query) {
        setQuery("");
        return;
      }
      onClose();
      anchorRef.current?.focus();
      return;
    }

    const buttons = [...(gridRef.current?.querySelectorAll(".page-icon-picker__option") ?? [])];
    if (event.target === searchRef.current) {
      if (event.key === "ArrowDown" || event.key === "Enter") {
        event.preventDefault();
        if (event.key === "Enter" && query && buttons[0]) buttons[0].click();
        else buttons[0]?.focus();
      }
      return;
    }

    const index = buttons.indexOf(document.activeElement);
    if (index < 0) return;
    const columns = getComputedStyle(gridRef.current).gridTemplateColumns.split(" ").filter(Boolean).length || 10;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[event.key];
    if (step) {
      event.preventDefault();
      if (index + step < 0) {
        searchRef.current?.focus();
        return;
      }
      buttons[Math.max(0, Math.min(buttons.length - 1, index + step))]?.focus();
    }
  };

  const tabs = [{ id: POPULAR, label: "Popular" }, ...(catalog?.categories ?? [])];

  return createPortal(
    <div
      ref={popRef}
      className="page-icon-picker"
      role="dialog"
      aria-label="Icon and colour"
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

      <label className="page-icon-picker__search">
        <Search size={14} aria-hidden="true" />
        <input
          ref={searchRef}
          type="text"
          value={query}
          placeholder={catalog ? `Search ${catalog.all.length.toLocaleString()} icons` : "Search icons"}
          aria-label="Search icons"
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>

      {query ? null : (
        <div className="page-icon-picker__tabs" role="tablist" aria-label="Icon categories">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={category === tab.id}
              className={`page-icon-picker__tab${category === tab.id ? " is-selected" : ""}`}
              tabIndex={-1}
              onClick={() => setCategory(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      <div ref={gridRef} className="page-icon-picker__grid" role="radiogroup" aria-label="Icon">
        {shown.map((icon) => {
          const Icon = icon.Icon ?? getCatalogIconComponent(icon.key);
          const selected = icon.key === current;
          return (
            <button
              key={icon.key}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={icon.label}
              title={icon.label}
              tabIndex={-1}
              className={`page-icon-picker__option${selected ? " is-selected" : ""}`}
              onClick={() => pick(icon.key)}
            >
              <Icon size={18} aria-hidden="true" />
            </button>
          );
        })}
        {shown.length === 0 ? (
          <p className="page-icon-picker__empty">{catalog ? "No icons match" : "Loading icons…"}</p>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
