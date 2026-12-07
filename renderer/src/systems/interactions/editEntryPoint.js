// Double-clicking a word in a tile that is not being edited yet starts
// editing *on that word*: the word ends up selected, as in any text editor.
//
// Before, the double-click started edit mode and the field then put its
// caret at the end of the text, so the word the browser had just selected
// was deselected straight away.
//
// The double-click (useTileGesture) records the word under the pointer and
// which occurrence of it that is. Whichever field becomes editable next in
// the same tile consumes it:
//   - a contenteditable title: selectEditEntryIn(element)
//   - the shared note editor:  takeEditEntrySelection(host, text) -> {anchor, head}

const MAX_AGE_MS = 1500;
const WORD_CHAR = /[\p{L}\p{N}_'’-]/u;

let pending = null;

function caretAtPoint(x, y) {
  if (typeof document.caretPositionFromPoint === "function") {
    const position = document.caretPositionFromPoint(x, y);
    return position ? { node: position.offsetNode, offset: position.offset } : null;
  }

  if (typeof document.caretRangeFromPoint === "function") {
    const range = document.caretRangeFromPoint(x, y);
    return range ? { node: range.startContainer, offset: range.startOffset } : null;
  }

  return null;
}

export function findWordAt(text, offset) {
  if (typeof text !== "string" || text.length === 0) {
    return null;
  }

  let start = Math.max(0, Math.min(offset, text.length));
  let end = start;

  // Clicking just past a word's last letter still means that word.
  if ((start === text.length || !WORD_CHAR.test(text[start])) && start > 0 && WORD_CHAR.test(text[start - 1])) {
    start -= 1;
    end = start;
  }

  while (start > 0 && WORD_CHAR.test(text[start - 1])) start -= 1;
  while (end < text.length && WORD_CHAR.test(text[end])) end += 1;

  return end > start ? { start, end, word: text.slice(start, end) } : null;
}

function isWholeWordAt(text, index, length) {
  const before = index > 0 ? text[index - 1] : "";
  const after = index + length < text.length ? text[index + length] : "";
  return !(before && WORD_CHAR.test(before)) && !(after && WORD_CHAR.test(after));
}

// Index of the n-th whole-word occurrence (0-based) of word in text, or -1.
export function findOccurrence(text, word, occurrence) {
  if (!word) {
    return -1;
  }

  let seen = 0;
  let from = 0;

  while (from <= text.length) {
    const index = text.indexOf(word, from);
    if (index < 0) {
      return -1;
    }
    if (isWholeWordAt(text, index, word.length)) {
      if (seen === occurrence) {
        return index;
      }
      seen += 1;
    }
    from = index + 1;
  }

  return -1;
}

function countOccurrencesBefore(text, word, endIndex) {
  let count = 0;
  let from = 0;

  while (from < endIndex) {
    const index = text.indexOf(word, from);
    if (index < 0 || index >= endIndex) {
      break;
    }
    if (isWholeWordAt(text, index, word.length)) {
      count += 1;
    }
    from = index + 1;
  }

  return count;
}

// Plain text of root up to (not including) node, so the occurrence index is
// counted in reading order.
function textBefore(root, node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let text = "";
  let current = walker.nextNode();

  while (current && current !== node) {
    text += current.data;
    current = walker.nextNode();
  }

  return text;
}

export function rememberEditEntry(event, mode = "word") {
  pending = null;

  const target = event?.target;
  if (!(target instanceof Element) || !Number.isFinite(event.clientX)) {
    return;
  }

  const card = target.closest(".card");
  const hit = caretAtPoint(event.clientX, event.clientY);

  if (!card || !hit || hit.node?.nodeType !== Node.TEXT_NODE || !card.contains(hit.node)) {
    return;
  }

  const found = findWordAt(hit.node.data, hit.offset);
  if (!found) {
    return;
  }

  // Rendered note text (NoteTextView) is replaced by the editor, so it is
  // matched again by word + occurrence in the editor's markdown source.
  const view = hit.node.parentElement?.closest(".note-text--view") ?? null;
  const root = view ?? hit.node.parentElement;
  const before = textBefore(root, hit.node);
  const occurrence = countOccurrencesBefore(before + hit.node.data, found.word, before.length + found.start);

  pending = {
    card,
    node: hit.node,
    start: found.start,
    end: found.end,
    // Where in the word the click was: a single click that starts editing
    // puts the caret there; a double-click selects the whole word.
    caret: Math.max(0, Math.min(hit.offset, found.end) - found.start),
    mode,
    word: found.word,
    occurrence,
    inView: Boolean(view),
    time: performance.now(),
  };
}

// The second click of a double-click often starts editing on its own (a
// click on an already-selected tile), so by the time the dblclick event
// arrives the entry is in caret mode: this widens it to the whole word.
export function upgradeEditEntryToWord(cardElement) {
  const entry = freshPending();
  if (entry && cardElement && entry.card === cardElement) {
    entry.mode = "word";
    entry.time = performance.now();
    return true;
  }
  return false;
}

function freshPending() {
  if (pending && performance.now() - pending.time > MAX_AGE_MS) {
    pending = null;
  }
  return pending;
}

// True if the pending word sits in this (contenteditable) element. Lets a
// tile focus the field that was double-clicked instead of its default one.
export function hasEditEntryIn(element) {
  const entry = freshPending();
  return Boolean(entry && element && !entry.inView && entry.node.isConnected && element.contains(entry.node));
}

// Selects the pending word inside a contenteditable element that has just
// become editable. Returns true when it did (the caller then skips its own
// caret placement).
export function selectEditEntryIn(element) {
  if (!hasEditEntryIn(element)) {
    return false;
  }

  const entry = pending;
  pending = null;
  const length = entry.node.data.length;
  const range = document.createRange();
  const from = entry.mode === "word" ? entry.start : entry.start + entry.caret;
  const to = entry.mode === "word" ? entry.end : from;
  range.setStart(entry.node, Math.min(from, length));
  range.setEnd(entry.node, Math.min(to, length));
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}

// For the shared note editor: the {anchor, head} of the pending word in the
// editor's source text, if the double-click was on this tile's rendered note.
export function takeEditEntrySelection(host, sourceText) {
  const entry = freshPending();

  if (!entry || !host || !entry.card.contains(host) || typeof sourceText !== "string") {
    return null;
  }

  // Not if the word is in another field of the tile that stays (a title).
  if (!entry.inView && entry.node.isConnected && !host.contains(entry.node)) {
    return null;
  }

  pending = null;
  const index = findOccurrence(sourceText, entry.word, entry.occurrence);
  if (index < 0) {
    return null;
  }
  return entry.mode === "word"
    ? { anchor: index, head: index + entry.word.length }
    : { anchor: index + entry.caret, head: index + entry.caret };
}

export function clearEditEntry() {
  pending = null;
}
