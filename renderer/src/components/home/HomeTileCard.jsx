import { memo } from "react";
import { ConstellationFace } from "../constellation/ConstellationFaces";
import { useTilePreviewSource } from "../../systems/canvas/useTilePreviewSource";
import { useTileShot } from "../../lib/tileShots";
import "../constellation/ConstellationFaces.css";
import "./HomeTiles.css";

// One saved tile, for the Home reel, the canvas peek and the Files view.
// Shows the tile's real screenshot (lib/tileShots.js) once it has been seen
// on its canvas; until then, a drawn stand-in: Constellation's face for the
// tile, laid out at its natural size and scaled down with `zoom` (so text,
// padding and corners all shrink together).
const FACE_WIDTH = 360;

function TileShotImage({ shot, width }) {
  return (
    <img
      className="ap-home-tile__shot"
      src={shot.url}
      alt=""
      draggable={false}
      decoding="async"
      style={{
        aspectRatio: shot.aspect > 0 ? String(shot.aspect) : undefined,
        borderRadius: shot.radius > 0 ? `${(shot.radius * width).toFixed(1)}px` : undefined,
      }}
    />
  );
}

function DrawnFace({ entry, folderPath }) {
  const { src } = useTilePreviewSource({
    card: entry.card,
    folderPath,
    previewTier: "medium",
    devicePixelRatio: typeof window !== "undefined" ? window.devicePixelRatio : 1,
  });
  return <ConstellationFace card={entry.card} imageSrc={src || ""} />;
}

function HomeTileCard({ entry, folderPath, width = 180, className = "", style, onClick, tabIndex }) {
  const shot = useTileShot(folderPath, entry.canvasFilePath, entry.card);
  const Element = onClick ? "button" : "div";
  const hasShot = Boolean(shot?.url);

  return (
    <Element
      type={onClick ? "button" : undefined}
      className={`ap-home-tile${hasShot ? " ap-home-tile--shot" : ""} ${className}`}
      style={{ ...style, "--ap-home-tile-w": `${width}px` }}
      onClick={onClick}
      tabIndex={tabIndex}
      title={onClick ? `Open in ${entry.canvasName}` : undefined}
    >
      {hasShot ? (
        <TileShotImage shot={shot} width={width} />
      ) : (
        <span className="ap-home-tile__face" style={{ width: FACE_WIDTH, zoom: width / FACE_WIDTH }}>
          <DrawnFace entry={entry} folderPath={folderPath} />
        </span>
      )}
    </Element>
  );
}

export default memo(HomeTileCard);
