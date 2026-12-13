import { canvasLayoutKey } from "../../lib/homeLayout";
import { useCardColors } from "../../lib/cardColors";
import { Star } from "../ui/icons";
import { KraftFolder, TileContents } from "./CanvasFolderArt";
import "./HomeFiles.css";

// Home's Files view while searching: the canvases that match, each as its
// folder in a plain grid, out of any rack they sit on (the board itself,
// HomeBoard, always shows everything as you arranged it). A tap opens one.
export default function HomeFileResults({ folderPath, canvases, onOpenCanvas }) {
  const colors = useCardColors();

  if (!canvases?.length) {
    return <div className="ap-home-file-results__empty">No canvases match your search.</div>;
  }

  return (
    <div className="ap-home-file-results">
      {canvases.map((item, index) => {
        const colorId = colors[canvasLayoutKey(item)] ?? null;
        return (
          <button
            key={item.filePath || canvasLayoutKey(item)}
            type="button"
            className="ap-fo ap-home-file-results__item"
            data-card-color={colorId ?? undefined}
            style={{ "--ap-stagger": Math.min(index, 12) }}
            title={item.name}
            onClick={() => onOpenCanvas?.(item)}
          >
            <KraftFolder variant="file">
              <TileContents item={item} folderPath={folderPath} />
            </KraftFolder>
            <span className="ap-fo__tag">
              <span className="ap-fo__name">
                {item.starred ? <Star size={12} fill="currentColor" aria-hidden="true" className="ap-fo__star" /> : null}
                {item.name}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
