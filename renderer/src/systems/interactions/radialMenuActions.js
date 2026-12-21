const CANVAS_ACTION_ORDER = [
  "refresh-failed-previews",
  "update-home-previews",
  "snapping",
  "magnet-snapping",
  "text",
  "sticky-note",
  "checklist",
  "paper-note",
  "rack",
  "link",
];

const TILE_ACTION_ORDER = [
  "edit-text",
  "link-note",
  "link-note-variant",
  "file-color",
  "copy-image",
  "refresh-preview",
  "webclip",
  "article",
  "copy-preview-diagnostics",
  "copy-codex-report",
  "rack-style",
  "folder-icon",
  "stack",
  "unmerge",
  "tether",
  "untether",
  "rack",
  "link",
  "delete",
];

const GROUP_ACTION_ORDER = [
  "delete",
];

export function buildRadialMenuActions({
  menu,
  snapEnabled,
  magnetEnabled = false,
  deleteDisabled,
  failedPreviewRefreshCount = 0,
  singlePreviewRefreshDisabled = false,
  showSinglePreviewRefresh = false,
  showWebclip = false,
  isWebclipActive = false,
  webclipPending = false,
  isArticleActive = false,
  articlePending = false,
  showCopyPreviewDiagnostics = false,
  showCopyCodexReport = false,
  // A link tile with a picture: offers Copy image.
  showCopyImage = false,
  showEditText = false,
  showFileColor = false,
  linkNoteState = null,
  // The merged group the tile is in (or is the frame of): offers Unmerge.
  mergeFrameId = null,
  // "long" | "short": the open note's variant (only read when it's open).
  linkNoteVariant = "long",
  showTether = false,
  tetherCount = 0,
  showUntether = false,
  // "stacked": the tile sits in a stack (its menu is only Ungroup);
  // "can-stack": two or more tiles are selected (offers Group).
  stackState = null,
  // A single rack right-clicked: offers Rack style.
  showRackStyle = false,
  // A canvas folder on Home's board right-clicked: offers Folder icon.
  showFolderIcon = false,
  // Offers "Update Home previews" (screenshots of tiles not yet seen).
  showHomePreviews = false,
  handlers,
}) {
  const selectionCount = menu?.selectionIds?.length ?? 0;

  if (menu?.kind === "tile" && stackState === "stacked") {
    return [{
      id: "unstack",
      label: "Ungroup",
      kind: "action",
      onTrigger: handlers.onUnstack,
    }];
  }
  const actionOrder = menu?.kind === "canvas"
    ? CANVAS_ACTION_ORDER
    : menu?.kind === "group"
      ? GROUP_ACTION_ORDER
      : TILE_ACTION_ORDER;
  const deleteLabel = menu?.kind === "group"
    ? (selectionCount > 1 ? `Delete ${selectionCount} groups` : "Delete group")
    : (selectionCount > 1 ? `Delete ${selectionCount} tiles` : "Delete tile");

  // Extend this switch with new ids as the canvas command surface grows.
  return actionOrder.map((id) => {
    if (id === "refresh-failed-previews") {
      return {
        id,
        label: "Refresh failed previews",
        kind: "action",
        isDisabled: failedPreviewRefreshCount === 0,
        activeLabel: failedPreviewRefreshCount > 0 ? `${failedPreviewRefreshCount} recoverable` : "",
        onTrigger: handlers.onRefreshFailedPreviews,
      };
    }

    if (id === "update-home-previews") {
      if (!showHomePreviews) {
        return null;
      }

      return {
        id,
        label: "Update Home previews",
        kind: "action",
        onTrigger: handlers.onUpdateHomePreviews,
      };
    }

    if (id === "copy-image") {
      if (!showCopyImage) {
        return null;
      }

      return {
        id,
        label: "Copy image",
        kind: "action",
        onTrigger: handlers.onCopyImage,
      };
    }

    if (id === "refresh-preview") {
      if (!showSinglePreviewRefresh) {
        return null;
      }

      return {
        id,
        label: "Refresh preview",
        kind: "action",
        isDisabled: singlePreviewRefreshDisabled,
        activeLabel: singlePreviewRefreshDisabled ? "Loading" : "",
        onTrigger: handlers.onRefreshPreview,
      };
    }

    if (id === "webclip") {
      if (!showWebclip) {
        return null;
      }

      return {
        id,
        label: isWebclipActive ? "Standard preview" : "Webclip",
        kind: "toggle",
        placement: "pill",
        isActive: isWebclipActive,
        isDisabled: webclipPending,
        activeLabel: webclipPending ? "Capturing" : "",
        onTrigger: handlers.onToggleWebclip,
      };
    }

    // Reader view sits beside Webclip and shows for the same links.
    if (id === "article") {
      if (!showWebclip) {
        return null;
      }

      return {
        id,
        label: isArticleActive ? "Standard preview" : "Read article",
        kind: "toggle",
        placement: "pill",
        isActive: isArticleActive,
        isDisabled: articlePending,
        activeLabel: articlePending ? "Reading" : "",
        onTrigger: handlers.onToggleArticle,
      };
    }

    if (id === "copy-preview-diagnostics") {
      if (!showCopyPreviewDiagnostics) {
        return null;
      }

      return {
        id,
        label: "Copy preview diagnostics",
        kind: "action",
        onTrigger: handlers.onCopyPreviewDiagnostics,
      };
    }

    if (id === "copy-codex-report") {
      if (!showCopyCodexReport) {
        return null;
      }

      return {
        id,
        label: "Copy Codex report",
        kind: "action",
        onTrigger: handlers.onCopyCodexReport,
      };
    }

    if (id === "snapping") {
      return {
        id,
        label: snapEnabled ? "Turn off grid snap" : "Snap to grid",
        kind: "toggle",
        placement: "pill",
        activeLabel: snapEnabled ? "Grid On" : "Grid Off",
        isActive: snapEnabled,
        onTrigger: handlers.onToggleSnapping,
      };
    }

    if (id === "magnet-snapping") {
      return {
        id,
        label: magnetEnabled ? "Turn off magnetic snap" : "Magnetic snap",
        kind: "toggle",
        placement: "pill",
        activeLabel: magnetEnabled ? "Magnet On" : "Magnet Off",
        isActive: magnetEnabled,
        onTrigger: handlers.onToggleMagnetSnapping,
      };
    }

    if (id === "text") {
      return {
        id,
        label: "Add quick text",
        kind: "action",
        activeLabel: "Label",
        onTrigger: handlers.onCreateText,
      };
    }

    // linkNoteState: "closed" offers Add note, "open" offers Remove note.
    if (id === "link-note") {
      if (!linkNoteState) {
        return null;
      }

      return {
        id,
        label: linkNoteState === "open" ? "Remove note" : "Add note",
        kind: "action",
        onTrigger: handlers.onToggleLinkNote,
      };
    }

    // Closed: "Add short note". Open: switch between long and short.
    if (id === "link-note-variant") {
      if (!linkNoteState) {
        return null;
      }

      const label = linkNoteState !== "open"
        ? "Add short note"
        : linkNoteVariant === "short" ? "Make long note" : "Make short note";

      return {
        id,
        label,
        kind: "action",
        onTrigger: handlers.onLinkNoteVariant,
      };
    }

    if (id === "unmerge") {
      if (!mergeFrameId) {
        return null;
      }

      return {
        id,
        label: "Unmerge",
        kind: "action",
        onTrigger: handlers.onUnmerge,
      };
    }

    if (id === "file-color") {
      if (!showFileColor) {
        return null;
      }

      return {
        id,
        label: "Change colour",
        kind: "action",
        onTrigger: handlers.onChangeFileColor,
      };
    }

    if (id === "edit-text") {
      if (!showEditText) {
        return null;
      }

      return {
        id,
        label: "Edit text",
        kind: "action",
        activeLabel: "Enter",
        onTrigger: handlers.onEditText,
      };
    }

    if (id === "sticky-note") {
      return {
        id,
        label: "Add sticky note",
        kind: "action",
        activeLabel: "Note",
        onTrigger: handlers.onCreateStickyNote,
      };
    }

    if (id === "checklist") {
      return {
        id,
        label: "Add checklist",
        kind: "action",
        activeLabel: "Note",
        onTrigger: handlers.onCreateChecklist,
      };
    }

    if (id === "paper-note") {
      return {
        id,
        label: "Add paper note",
        kind: "action",
        activeLabel: "Note",
        onTrigger: handlers.onCreatePaperNote,
      };
    }

    if (id === "folder") {
      return {
        id,
        label: "Folder",
        kind: "action",
        activeLabel: selectionCount > 0 ? "Group" : "Create",
        onTrigger: handlers.onCreateFolder,
      };
    }

    if (id === "delete") {
      return {
        id,
        label: deleteLabel,
        kind: "action",
        isDisabled: deleteDisabled,
        tone: "danger",
        activeLabel: selectionCount > 1 ? `${selectionCount} selected` : "",
        onTrigger: handlers.onDeleteSelection,
      };
    }

    if (id === "tether") {
      if (!showTether) {
        return null;
      }

      return {
        id,
        label: `Tether ${tetherCount} tiles`,
        kind: "action",
        activeLabel: "Float",
        onTrigger: handlers.onTether,
      };
    }

    if (id === "untether") {
      if (!showUntether) {
        return null;
      }

      return {
        id,
        label: "Cut tethers",
        kind: "action",
        onTrigger: handlers.onUntether,
      };
    }

    if (id === "stack") {
      if (stackState !== "can-stack") {
        return null;
      }

      return {
        id,
        label: `Group ${selectionCount} tiles`,
        kind: "action",
        activeLabel: "G",
        onTrigger: handlers.onStack,
      };
    }

    if (id === "folder-icon") {
      if (!showFolderIcon) {
        return null;
      }

      return {
        id,
        label: "Icon & colour",
        kind: "action",
        onTrigger: handlers.onOpenFolderIcon,
      };
    }

    if (id === "rack-style") {
      if (!showRackStyle) {
        return null;
      }

      return {
        id,
        label: "Rack style",
        kind: "action",
        onTrigger: handlers.onOpenRackStyle,
      };
    }

    if (id === "rack") {
      return {
        id,
        label: "Rack",
        kind: "action",
        onTrigger: handlers.onCreateRack,
      };
    }

    return {
      id,
      label: "Link",
      kind: "action",
      activeLabel: "Clipboard",
      onTrigger: handlers.onCreateLink,
    };
  });
}
