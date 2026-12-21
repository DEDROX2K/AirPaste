// The shared note editor (NoteTextEditor) is lazy-loaded: Milkdown (Crepe) is
// one of the heaviest dependency trees in the canvas bundle, so it only loads
// the first time a note is edited. This mounts the real implementation module
// in a DOM -- the way every note tile does -- to catch a broken import path or
// a wiring mistake that only a rendered editor would surface.
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement, createRef } from "react";
import { createRoot } from "react-dom/client";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no layout; ProseMirror plugins ask ranges for their rects.
const emptyRect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {} };
const { Range, KeyboardEvent } = globalThis;
Range.prototype.getClientRects ??= () => [];
Range.prototype.getBoundingClientRect ??= () => emptyRect;

let root = null;
let host = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

async function mountEditor(props) {
  const { default: NoteTextEditorImpl } = await import("../renderer/src/components/noteText/NoteTextEditorImpl.jsx");
  host = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(host);
  root = createRoot(host);
  const ref = createRef();
  await act(async () => {
    root.render(createElement(NoteTextEditorImpl, { ref, autoFocus: false, ...props }));
  });
  // Crepe creates its editor asynchronously.
  await vi_waitFor(() => Boolean(ref.current?.view));
  return ref;
}

async function vi_waitFor(check, timeout = 4000) {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeout) {
      throw new Error("editor did not become ready");
    }
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
}

describe("NoteTextEditor", () => {
  it("mounts a real Milkdown editor and keeps the note as markdown", async () => {
    const ref = await mountEditor({ initialText: "# Hi\n\n- [ ] task" });

    expect(host.querySelector(".note-text.note-text--editor .milkdown .ProseMirror")).toBeTruthy();
    expect(host.querySelector(".ProseMirror h1")?.textContent).toBe("Hi");
    expect(ref.current.getText()).toContain("# Hi");
    expect(ref.current.getText()).toMatch(/- \[ \] task/);
  });

  it("reports edits through onChange as markdown", async () => {
    const changes = [];
    const ref = await mountEditor({ initialText: "", onChange: (text) => changes.push(text) });

    await act(async () => {
      const { view } = ref.current;
      view.dispatch(view.state.tr.insertText("hello"));
    });

    // Milkdown debounces its own update event.
    await vi_waitFor(() => changes.length > 0);
    expect(changes.at(-1)?.trim()).toBe("hello");
  });

  it("flushes the latest text before onExit, ahead of the debounce", async () => {
    const changes = [];
    const exits = [];
    const ref = await mountEditor({
      initialText: "",
      onChange: (text) => changes.push(text),
      onExit: (info) => exits.push({ ...info, saved: changes.at(-1) }),
    });

    await act(async () => {
      const { view } = ref.current;
      view.dispatch(view.state.tr.insertText("fast"));
      host.querySelector(".note-text").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });

    expect(exits).toHaveLength(1);
    expect(exits[0].reason).toBe("escape");
    expect(exits[0].saved?.trim()).toBe("fast");
  });

  it("Esc closes an open popup first and only then leaves the note", async () => {
    const exits = [];
    await mountEditor({ initialText: "x", onExit: (info) => exits.push(info.reason) });
    const noteText = host.querySelector(".note-text");
    const menu = globalThis.document.createElement("div");
    menu.className = "milkdown-slash-menu";
    menu.dataset.show = "true";
    noteText.appendChild(menu);

    const press = () => noteText.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await act(async () => press());
    expect(exits).toEqual([]);

    menu.dataset.show = "false";
    await act(async () => press());
    expect(exits).toEqual(["escape"]);
  });

  it("does not rewrite a note that was only looked at", async () => {
    const changes = [];
    const ref = await mountEditor({
      initialText: "intro\n- [ ] ship\nafter\n\n\nend",
      onChange: (text) => changes.push(text),
      onExit: () => {},
    });
    await act(async () => {
      host.querySelector(".note-text").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(changes).toEqual([]);
    // ...while the text the editor would save keeps the note's own spacing.
    expect(ref.current.getText()).toContain("after\n\n\nend");
  });

  it("edits ==highlight== and <u>underline</u> as real marks and saves them unchanged", async () => {
    const note = "==marked== and <u>under</u> and ==a **b** c== plus a == b == c and ==";
    const ref = await mountEditor({ initialText: note });
    const marks = [...host.querySelectorAll(".ProseMirror mark, .ProseMirror u")].map((el) => `${el.tagName.toLowerCase()}:${el.textContent}`);
    expect(marks).toEqual(["mark:marked", "u:under", "mark:a ", "mark:b", "mark: c"]);
    expect(ref.current.getText()).toBe(note);
  });

  it("uses replacementText (type-to-edit) instead of the saved text", async () => {
    const ref = await mountEditor({ initialText: "saved", replacementText: "k" });
    expect(ref.current.getText().trim()).toBe("k");
  });

  it("exposes a selection and content height to tiles", async () => {
    const ref = await mountEditor({ initialText: "one two" });
    ref.current.focus("start");
    expect(ref.current.getSelection()).toEqual({ anchor: 1, head: 1 });
    expect(typeof ref.current.contentHeight).toBe("number");
  });
});
