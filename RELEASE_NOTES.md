# AirPaste v1.0.0 Beta 11

Version `1.0.0-beta.11` · Windows and macOS · December 2026

## Listing

**Title:** AirPaste

**Subtitle:** Your desktop canvas for everything you save

**Short description (≤ 80 chars):** Paste links, images, files and notes onto one infinite, local-first canvas.

**Description:**
AirPaste is a local-first desktop canvas for everything you save. Paste links, images, files and notes, then arrange them freely on an infinite board. Group them, stick notes on them, tie them together and flip between pages. Your canvases stay as plain files on your computer: private, offline and yours.

**Keywords:** AirPaste, infinite canvas, visual bookmarks, link saver, moodboard, whiteboard, sticky notes, research board, inspiration board, spatial notes, local-first, offline, desktop app, productivity

## New in Beta 11

- **Big canvases are fast again.** Link and image previews are now separate full-quality files in your workspace (`.airpaste/images`) instead of being stored inside each canvas file. Canvas files become far smaller, so panning and editing no longer freeze the app.
- **Lighter on graphics memory.** Very large pictures are shown at screen size. Copying and sharing still use the original.

**Before you update:** each canvas converts the first time you open and save it, with a short one-time pause. A copy of the old file is kept in `.airpaste/backups/before-picture-move`. If you sync a workspace between computers, update all of them first: earlier versions cannot show the moved pictures. A `.canvas` file copied on its own no longer carries its pictures; use Share to send one.

## New in Beta 10

- **Drag to scroll.** In Files view, drag a canvas to the top or bottom edge and the view scrolls with it.
- **Calmer folders.** Hovering a canvas folder lifts its tiles without the extra strokes.
- **Long PDFs.** Expanding them is lighter on memory and graphics.
- **X profiles.** Profile links load again.
- **Files view.** Fixes an error that could stop it opening.

## New in Beta 9

- **Sticky notes.** A new rounded sticky note, from the right-click menu or the add menu, with colours, sizes and corner handles.
- **PDFs.** Drop a PDF to get a tile you can expand into all its pages, with resize handles on pasted images too.
- **Bigger link and image cards.** New cards are larger, and Open and Copy are icon buttons above the card. YouTube cards fit the video.
- **Longer rack names.** A rack's name can be as long as the rack.
- **Connections.** Ropes draw as solid lines, and their end circles no longer look bigger as you zoom out.
- **A calmer window.** A larger logo button, performance moved under the theme button, a restyled 3D view switch, no tilt while dragging, and softer focus outlines.
- **New splash art.**

## New in Beta 8

- **A Files view you arrange.** Home's Files view is a grid of folders you can drag into any order. Tap a folder to open it. It scrolls like a native list, with soft fades at the edges, and stops at the last row.
- **Racks by dropping.** Drop one file on another to put them on a rack, on Home and on any canvas (this replaces the old merged groups). On Home a rack takes grid spaces as it fills: one file takes one space, two or three take two, four or five take three, so racked files stay a good size. Files on a rack keep their names, and a tap opens them.
- **Search finds racked files.** Searching in the Files view shows just the matching canvases, out of their racks.
- **Any icon, any colour.** A big icon picker with search and categories (over 1,400 icons) for pages and folders, and pages can now have a colour too.
- **Smoother drawing.** Pen strokes follow the cursor with no lag, circles stay round, a dot appears the moment you press, and canvases with drawings pan faster.
- **Checklists.** Drag a task's text up or down to reorder it, in checklist tiles and the quick note. A checklist tile deletes cleanly, its date can't be edited by accident, an empty heading makes room for the tasks, and it uses the standard tile shadow.
- **Tidier snapping.** Magnetic snap always leaves the same gap between tiles.
- **Frosted folders.** Folders have a see-through frosted front again, and take on your app theme's colour.
- **Also:** the Theme button sits under the map button on a canvas, and the window can be dragged by its top bar in full screen.

## Beta 7

- **Video tile.** Drop an mp4, mov, m4v, webm or ogv file onto a canvas and it plays in place: play and pause, seek, mute and full screen. The tile keeps the video's shape when you resize it.
- **Icons everywhere.** A new two-tone icon set (Kubai Icons) that animates on hover. Menus, dialogs and tile buttons that were text only now carry icons, and every item in the Create menu has its own.
- **New resize handles.** Tiles with handles show a thin frame with a dot on the left and right. Drag a side dot to change the width; the tile stays centred.
- **Rounder corners.** Every corner is a smooth squircle, and tiles share one hover and selected look.
- **Text editing fixes.** Double-click selects a word (even to start editing), drag-select works, clicking around no longer drops focus, and Create > Quick text opens ready to type.
- **Scattered pastes.** Pasted tiles land in a loose spread around the middle of the view.

## Beta 6

- **On Mac.** AirPaste now comes for macOS too, for Apple Silicon and Intel Macs. It isn't notarised by Apple yet: the first time, right-click the app and choose Open.
- **No more blank canvases.** Fixed a bug where panning or editing while a large canvas was still loading could save an empty canvas over it. Saves that would drop pages or most tiles now always keep a Version History copy first.
- **Loading tiles.** A canvas tab shows a looping loading tile in each tile's spot the moment it opens, instead of "Canvas is empty", until the file has loaded.
- **Real tile pictures on Home.** Home shows real screenshots of your tiles, taken quietly as you work on a canvas, so text and custom tiles look like themselves. Every tile type can now appear.
- **Messy folders.** In the Files view, a canvas's tiles rise out of its folder in a loose, overlapping heap.
- **Folder colours.** Right-click a folder to colour it; eight colours, also shown in Cards and List.
- **Crisper icons.** Small icons are drawn with a little more weight so thin lines don't vanish on laptop screens.

## Beta 5

- **Code tile, rebuilt.** Paste or type code and the badge detects the language (JS, TS, Python, HTML, CSS, SQL, Go, Rust and more); click it to pick one yourself. Full editor with syntax colours, line-by-line selection bands, copy and text size buttons.
- **Height that fits.** The code tile grows with its code, then scrolls. Drag the lime bar on the bottom edge to set a height; double-click it to fit again.
- **Rope tethers.** Tethers run from edge to edge with round end caps and sag like rope: slack ones droop, taut ones pull straight.
- **Top bar.** Curved view is now a switch, and tabs use all the free space between the side buttons.
- **Quick note.** The launcher joins the window frame cleanly.

## Beta 4

- **Drawing tools.** Line, Ink pen and Highlighter in the dock, with colours and sizes. Strokes are saved with the canvas and work with undo.
- **3D stacks.** Select tiles and press G: they fly into a 3D pile you can move as one. Double-click or Shift+G to unstack.
- **Curved view.** A toggle next to Home bends the canvas like a shallow dome, with a soft blurred rim.
- **Files view on Home.** A third view next to List and Cards: every canvas is a folder holding its real tiles, and folders spread their canvases out when opened.
- **Pixel trail.** A small trail of fading pixels follows the pointer over the grey window frame.
- **Cleaner top bar.** Borderless buttons. Home opens in Cards view.
- **New installer.** A minimal, Apple-style setup window.
- **Copy image.** Right-click a link tile → Copy image puts its full-size picture on the clipboard.
- **Double-click to type.** Double-clicking empty canvas starts a quick text (it used to make a sticky).
- **Paste lands in the middle.** Copied or cut tiles, links and images paste at the centre of the view, also across files.
- **Pages panel in the frame.** The pages list is a cut-out of the window frame, identical on both sides of split screen.
- **Quick checklist.** Grows with its tasks, scrolls past a height, and the add box stays pinned at the bottom.
- **Grow-pop animations.** Tiles pop in when created or first shown; big canvases show a placeholder for each tile while they load.
- **Top bar.** Home, Curved view and Theme are matching buttons side by side; curved view is remembered per page and per split pane.
- **Fixes.** Smooth when scrolling and zooming at once; closing a tab with many tiles is instant; no more "changed elsewhere" save prompts; no focus border around text boxes; curved view no longer bends huge tiles when zoomed far in.

## Known limitations

- Beta software: keep backups of canvases you care about.
- Windows only for this beta.
- The installer is not code-signed yet, so Windows SmartScreen may warn on first run ("More info" → "Run anyway").

## Install

Run `AirPaste-Setup-1.0.0-beta.5.exe`. It installs to `%LOCALAPPDATA%\Programs\AirPaste`. Uninstall from Windows Settings → Apps, or Start → Uninstall AirPaste. Your canvases are kept.

Report bugs: https://github.com/DEDROX2K/AirPaste/issues
