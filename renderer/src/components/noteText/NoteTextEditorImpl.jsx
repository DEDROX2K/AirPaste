import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { Crepe } from "@milkdown/crepe";
import { editorViewCtx, remarkStringifyOptionsCtx } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import "@milkdown/crepe/theme/common/style.css";
import "@milkdown/crepe/theme/frame.css";
import { fromEditorMarkdown, toEditorMarkdown } from "../../lib/noteText/editorMarkdown";
import { buildNoteToolbar, inlineMarkPlugins, stringifyHandlers } from "./inlineMarks";
import { takeEditEntrySelection } from "../../systems/interactions/editEntryPoint";
import "./NoteText.css";

// THE text editor for every note in the app (see
// docs/rules/text-editing-rules.md): Milkdown's Crepe editor. Type markdown
// and it renders as you go; a floating toolbar on selection, "/" for blocks,
// lists, checkboxes, quotes, tables and code. The value in and out is one
// markdown string. The host tile owns everything around it (its title field,
// its chrome, when to save). Loaded lazily through NoteText.jsx -- import
// NoteTextEditor from there, not this file.

const { Feature } = Crepe;

// Notes are plain writing: no maths, no image blocks, no top bar, no AI bar,
// and code blocks are plain monospace panels (Crepe's default embeds a whole
// CodeMirror per block, with line numbers and a language picker).
const DISABLED_FEATURES = Object.fromEntries(
  [Feature.Latex, Feature.ImageBlock, Feature.TopBar, Feature.AI, Feature.CodeMirror].filter(Boolean).map((feature) => [feature, false]),
);

// Crepe's floating popups, while shown.
const POPUP_OPEN = [".milkdown-slash-menu", ".milkdown-link-edit", ".milkdown-link-preview"]
  .map((selector) => `${selector}[data-show="true"]`)
  .join(",");

// Plain text of the document with a map from each character back to its
// ProseMirror position, so a word found in the rendered note can be selected.
function buildTextMap(doc) {
  let text = "";
  const positions = [];
  let first = true;
  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      if (!first) {
        text += "\n";
        positions.push(pos);
      }
      first = false;
    }
    if (node.isText) {
      for (let index = 0; index < node.text.length; index += 1) {
        positions.push(pos + index);
      }
      text += node.text;
    }
    return true;
  });
  positions.push(doc.content.size);
  return { text, positions };
}

function resolveSelection(doc, where) {
  const start = TextSelection.atStart(doc);
  const end = TextSelection.atEnd(doc);
  if (where === "all") {
    return TextSelection.create(doc, start.from, end.to);
  }
  if (where === "start") {
    return start;
  }
  if (where && typeof where === "object") {
    const clamp = (value) => Math.max(0, Math.min(doc.content.size, Number(value) || 0));
    const anchor = clamp(where.anchor);
    return TextSelection.between(doc.resolve(anchor), doc.resolve(clamp(where.head ?? anchor)));
  }
  return end;
}

function readSelection(view) {
  const { anchor, head } = view.state.selection;
  return { anchor, head };
}

const NoteTextEditorImpl = forwardRef(function NoteTextEditorImpl({
  initialText = "",
  replacementText,
  initialSelection = "end",
  placeholder = "",
  autoFocus = true,
  className = "",
  style,
  onChange,
  onExit,
  onReady,
  onUiStateChange,
}, ref) {
  const hostRef = useRef(null);
  const crepeRef = useRef(null);
  const viewRef = useRef(null);
  const callbacksRef = useRef({});
  callbacksRef.current = { onChange, onExit, onReady, onUiStateChange };
  // Read once at mount: the editor is uncontrolled after that.
  const mountPropsRef = useRef({ initialText, replacementText, initialSelection, placeholder, autoFocus });

  // What tiles get to see of the editor (never the editor library itself).
  const handleRef = useRef(null);
  if (!handleRef.current) {
    handleRef.current = {
      get view() {
        return viewRef.current;
      },
      get contentHeight() {
        return viewRef.current?.dom.scrollHeight ?? 0;
      },
      getText() {
        return crepeRef.current ? fromEditorMarkdown(crepeRef.current.getMarkdown()) : "";
      },
      getSelection() {
        return viewRef.current ? readSelection(viewRef.current) : null;
      },
      focus(where = "end") {
        const view = viewRef.current;
        if (!view) {
          return;
        }
        view.focus();
        view.dispatch(view.state.tr.setSelection(resolveSelection(view.state.doc, where)).scrollIntoView());
      },
    };
  }

  useImperativeHandle(ref, () => handleRef.current, []);

  useEffect(() => {
    const { initialText: text, replacementText: replacement, initialSelection: selection, placeholder: hint, autoFocus: focusOnMount } = mountPropsRef.current;
    const host = hostRef.current;
    const handle = handleRef.current;
    const startText = typeof replacement === "string" ? replacement : text;
    let lastText = startText;
    let disposed = false;
    let frame = 0;
    let removeListeners = () => {};

    const crepe = new Crepe({
      root: host,
      defaultValue: toEditorMarkdown(startText),
      features: DISABLED_FEATURES,
      featureConfigs: {
        ...(Feature.Placeholder ? { [Feature.Placeholder]: { text: hint, mode: "doc" } } : {}),
        [Feature.Toolbar]: { buildToolbar: buildNoteToolbar },
      },
    });
    crepeRef.current = crepe;
    // Dividers are written as --- (Milkdown's default is ***).
    crepe.editor.config((ctx) => {
      ctx.update(remarkStringifyOptionsCtx, (options) => ({
        ...options,
        rule: "-",
        handlers: { ...options.handlers, ...stringifyHandlers },
      }));
    });
    // ==highlight== and <u>underline</u> as editor marks.
    crepe.editor.use(inlineMarkPlugins);
    let initialDoc = null;
    const publish = (markdown) => {
      if (markdown === lastText) {
        return;
      }
      lastText = markdown;
      callbacksRef.current.onChange?.(markdown, handle);
    };
    // Milkdown reports edits debounced (about 200 ms). A host saves the draft
    // it got from onChange when the note exits, so anything typed in that
    // window is pushed out synchronously before every exit and on unmount.
    // Only when the document really changed: looking at a note must never
    // rewrite it (the serialiser normalises some markdown).
    const flush = () => {
      const view = viewRef.current;
      if (view && initialDoc && !view.state.doc.eq(initialDoc)) {
        publish(fromEditorMarkdown(crepe.getMarkdown()));
      }
    };
    crepe.on((listener) => {
      listener.markdownUpdated((_ctx, markdown) => publish(fromEditorMarkdown(markdown)));
    });

    crepe.create().then(() => {
      if (disposed) {
        void crepe.destroy();
        return;
      }
      const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
      viewRef.current = view;
      initialDoc = view.state.doc;
      // Spellcheck squiggles only while the note is being written.
      view.dom.spellcheck = false;

      // Esc or Mod+Enter finishes editing -- unless the key belongs to one
      // of the editor's popups ("/" menu, link editor): Esc closes that
      // first. Capture phase, so the popup state is read before the editor
      // reacts to the key (it marks Esc as handled either way).
      const handleKeyDown = (event) => {
        if (event.isComposing || host.querySelector(POPUP_OPEN)) {
          return;
        }
        if (event.key === "Escape" || (event.key === "Enter" && (event.ctrlKey || event.metaKey))) {
          event.preventDefault();
          event.stopPropagation();
          flush();
          callbacksRef.current.onExit?.({ reason: "escape" });
        }
      };

      // Focus leaving the editor = the user is done, unless it only moved
      // within it (its own toolbar, menus and link popup live inside the
      // host). The host tile decides what a blur to its own title field means.
      const handleFocusIn = () => {
        view.dom.spellcheck = true;
      };
      const handleFocusOut = (event) => {
        if (event.relatedTarget instanceof Node && host.contains(event.relatedTarget)) {
          return;
        }
        view.dom.spellcheck = false;
        flush();
        callbacksRef.current.onExit?.({ reason: "blur", relatedTarget: event.relatedTarget ?? null });
      };

      // The "/" menu open/closed, for hosts that make room for it.
      let slashOpen = false;
      const reportUi = () => {
        const menu = host.querySelector(".milkdown-slash-menu");
        const open = Boolean(menu && menu.dataset.show === "true");
        if (open !== slashOpen) {
          slashOpen = open;
          callbacksRef.current.onUiStateChange?.({ slash: open });
        }
      };
      const observer = new MutationObserver(reportUi);
      observer.observe(host, { subtree: true, attributes: true, attributeFilter: ["data-show"], childList: true });

      host.addEventListener("keydown", handleKeyDown, true);
      view.dom.addEventListener("focusin", handleFocusIn);
      view.dom.addEventListener("focusout", handleFocusOut);
      removeListeners = () => {
        observer.disconnect();
        host.removeEventListener("keydown", handleKeyDown, true);
        view.dom.removeEventListener("focusin", handleFocusIn);
        view.dom.removeEventListener("focusout", handleFocusOut);
      };

      if (focusOnMount) {
        frame = requestAnimationFrame(() => {
          if (disposed) {
            return;
          }
          view.focus();
          let where = selection;
          if (typeof replacement === "string") {
            where = "end";
          } else if (selection === "end") {
            // Editing started by double-clicking a word: that word is selected.
            const { text: plain, positions } = buildTextMap(view.state.doc);
            const entry = takeEditEntrySelection(host, plain);
            if (entry) {
              where = { anchor: positions[entry.anchor] ?? 0, head: positions[entry.head] ?? positions[entry.anchor] ?? 0 };
            }
          }
          view.dispatch(view.state.tr.setSelection(resolveSelection(view.state.doc, where)).scrollIntoView());
        });
      }
      callbacksRef.current.onReady?.(handle);
    });

    return () => {
      flush();
      disposed = true;
      cancelAnimationFrame(frame);
      removeListeners();
      // A create() still in flight destroys itself when it lands.
      if (viewRef.current) {
        void crepe.destroy();
      }
      viewRef.current = null;
      crepeRef.current = null;
    };
  }, []);

  return <div ref={hostRef} className={`note-text note-text--editor${className ? ` ${className}` : ""}`} style={style} />;
});

export default NoteTextEditorImpl;
