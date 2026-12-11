import { createContext } from "react";

// What a canvas-folder tile needs from Home: the workspace's canvases by
// their Home layout key (lib/homeLayout.js canvasLayoutKey), the workspace
// folder (for the tiles peeking out of each folder), and how to open one.
// Provided by HomeBoard around the board's canvas view.
export const HomeBoardContext = createContext(null);
