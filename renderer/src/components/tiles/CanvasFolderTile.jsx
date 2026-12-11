import { memo, useContext } from "react";
import { useTileGesture } from "../../systems/interactions/useTileGesture";
import { HomeBoardContext } from "../home/HomeBoardContext";
import { KraftFolder, TileContents } from "../home/CanvasFolderArt";
import { PAGE_ICONS } from "../../lib/pageIcons";
import { useCardColors } from "../../lib/cardColors";
import { Star } from "../ui/icons";
import TileShell from "./TileShell";
import "./CanvasFolderTile.css";

// A canvas on Home's board (HomeBoard): the folder drawing with a few of the
// canvas's tiles peeking out, and its name below. A tile like any other: it
// drags, snaps, selects and goes on racks through the canvas's own systems.
// Double-click opens the canvas. Its saved state is which canvas it stands
// for (canvasKey), the name it last showed (title), and the icon drawn on
// its front (icon; right-click > Folder icon).
const FOLDER_ICON_BY_KEY = new Map(PAGE_ICONS.map((entry) => [entry.key, entry.Icon]));
function CanvasFolderTile({
  card,
  tileMeta,
  renderHint,
  onBeginDrag,
  onContextMenu,
  onHoverChange,
  onFocusIn,
  onFocusOut,
  onPressStart,
}) {
  const board = useContext(HomeBoardContext);
  const item = board?.itemsByKey?.get(card.canvasKey) ?? null;
  const name = item?.name || card.title || "Canvas";
  const isStaticPreview = Boolean(renderHint?.isStaticPreview);
  const FolderIcon = card.icon ? FOLDER_ICON_BY_KEY.get(card.icon) ?? null : null;
  // Its colour mark lives with the canvas (lib/cardColors.js, by the same
  // key Home's other views use), so a colour set anywhere shows here.
  const colorId = useCardColors()[card.canvasKey] ?? null;
  const openCanvas = item && board?.openCanvas ? () => board.openCanvas(item) : undefined;
  const gesture = useTileGesture({
    card,
    onDragStart: onBeginDrag,
    onPressStart,
    onDoubleActivate: openCanvas,
  });

  return (
    <TileShell
      card={card}
      tileMeta={tileMeta}
      className="card--canvas-folder"
      renderHint={renderHint}
      onContextMenu={onContextMenu}
      onHoverChange={onHoverChange}
      onFocusIn={onFocusIn}
      onFocusOut={onFocusOut}
    >
      <div
        className="ap-fo ap-fo--board"
        data-card-color={colorId ?? undefined}
        title={isStaticPreview ? undefined : `${name} (double-click to open)`}
        {...(isStaticPreview ? {} : gesture)}
      >
        <KraftFolder
          variant="file"
          label={FolderIcon ? (
            <span className="ap-fo__icon" aria-hidden="true">
              <FolderIcon size={64} />
            </span>
          ) : null}
        >
          {item && board?.folderPath ? <TileContents item={item} folderPath={board.folderPath} /> : null}
        </KraftFolder>
        <span className="ap-fo__tag">
          <span className="ap-fo__name">
            {item?.starred ? <Star size={12} fill="currentColor" aria-hidden="true" className="ap-fo__star" /> : null}
            {name}
          </span>
        </span>
      </div>
    </TileShell>
  );
}

export default memo(CanvasFolderTile);
