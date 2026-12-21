import { commandsCtx, editorViewCtx } from "@milkdown/kit/core";
import { isMarkActive, markRule } from "@milkdown/kit/prose";
import { toggleMark } from "@milkdown/kit/prose/commands";
import { $command, $inputRule, $markSchema, $remark, $useKeymap } from "@milkdown/kit/utils";

// ==highlight== and <u>underline</u> as real editor marks, so they render while
// you write and keep the stored dialect (see lib/noteText/markdown.js).
//
//   parse     a remark transform turns `==a==` (text spanning siblings, so
//             `==a **b** c==` works) and `<u>`..`</u>` (html siblings) into
//             `highlight` / `underline` nodes before Milkdown sees the tree
//   write     remark-stringify handlers (`stringifyHandlers`) print them back
//   edit      toolbar buttons, Mod+Shift+H / Mod+U, and a `==text==` input rule

const MARK = "==";

function isSpace(char) {
  return !char || /\s/.test(char);
}

// Splits text children on "==" and pairs the markers within one parent.
function pairHighlights(children) {
  const tokens = [];
  for (const child of children) {
    if (child.type !== "text" || !child.value.includes(MARK)) {
      tokens.push({ node: child });
      continue;
    }
    child.value.split(MARK).forEach((piece, index) => {
      if (index > 0) {
        tokens.push({ marker: true });
      }
      if (piece) {
        tokens.push({ node: { ...child, value: piece, position: undefined } });
      }
    });
  }

  const nextChar = (i) => {
    const next = tokens[i + 1];
    return next?.node?.type === "text" ? next.node.value[0] : next?.node ? "x" : "";
  };
  const previousChar = (i) => {
    const previous = tokens[i - 1];
    return previous?.node?.type === "text" ? previous.node.value.at(-1) : previous?.node ? "x" : "";
  };

  let open = null;
  const pairs = [];
  tokens.forEach((token, i) => {
    if (!token.marker) {
      return;
    }
    const canOpen = !isSpace(nextChar(i));
    const canClose = !isSpace(previousChar(i));
    if (open !== null && canClose && i > open + 1) {
      pairs.push([open, i]);
      open = null;
    } else if (canOpen) {
      open = i;
    }
  });
  if (pairs.length === 0) {
    return children;
  }

  const out = [];
  const literal = (text) => ({ type: "text", value: text });
  let cursor = 0;
  const emit = (from, to) => {
    for (let i = from; i < to; i += 1) {
      out.push(tokens[i].marker ? literal(MARK) : tokens[i].node);
    }
  };
  for (const [from, to] of pairs) {
    emit(cursor, from);
    out.push({ type: "highlight", children: tokens.slice(from + 1, to).map((t) => t.node) });
    cursor = to + 1;
  }
  emit(cursor, tokens.length);
  return mergeText(out);
}

function mergeText(nodes) {
  const merged = [];
  for (const node of nodes) {
    const last = merged.at(-1);
    if (node.type === "text" && last?.type === "text") {
      last.value += node.value;
    } else {
      merged.push(node.type === "text" ? { ...node } : node);
    }
  }
  return merged;
}

function pairUnderlines(children) {
  const out = [];
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (child.type === "html" && child.value.trim().toLowerCase() === "<u>") {
      const close = children.findIndex((c, j) => j > i && c.type === "html" && c.value.trim().toLowerCase() === "</u>");
      if (close > i + 1) {
        out.push({ type: "underline", children: children.slice(i + 1, close) });
        i = close;
        continue;
      }
    }
    out.push(child);
  }
  return out;
}

function transform(node) {
  if (!Array.isArray(node.children) || node.type === "code" || node.type === "inlineCode") {
    return;
  }
  node.children.forEach(transform);
  node.children = pairHighlights(pairUnderlines(node.children));
  // Pairing made new parents; their content may hold more of either mark.
  node.children.forEach((child) => {
    if (child.type === "highlight" || child.type === "underline") {
      child.children = child.type === "highlight" ? pairUnderlines(child.children) : pairHighlights(child.children);
    }
  });
}

const remarkNoteInlineMarks = $remark("noteInlineMarks", () => () => (tree) => transform(tree));

// remark-stringify handlers for the two node types above.
export const stringifyHandlers = {
  highlight: (node, _parent, state, info) => `${MARK}${state.containerPhrasing(node, info)}${MARK}`,
  underline: (node, _parent, state, info) => `<u>${state.containerPhrasing(node, info)}</u>`,
};

function markSchema(name, tag, className) {
  return $markSchema(name, () => ({
    parseDOM: [{ tag }],
    toDOM: () => [tag, { class: className }],
    parseMarkdown: {
      match: (node) => node.type === name,
      runner: (state, node, markType) => {
        state.openMark(markType);
        state.next(node.children);
        state.closeMark(markType);
      },
    },
    toMarkdown: {
      match: (mark) => mark.type.name === name,
      runner: (state, mark) => {
        state.withMark(mark, name);
      },
    },
  }));
}

const highlightSchema = markSchema("highlight", "mark", "nt-highlight");
const underlineSchema = markSchema("underline", "u", "nt-underline");

export const toggleHighlightCommand = $command("ToggleNoteHighlight", (ctx) => () => toggleMark(highlightSchema.type(ctx)));
export const toggleUnderlineCommand = $command("ToggleNoteUnderline", (ctx) => () => toggleMark(underlineSchema.type(ctx)));

const keymap = $useKeymap("noteInlineMarks", {
  ToggleHighlight: {
    shortcuts: "Mod-Shift-h",
    command: (ctx) => {
      const commands = ctx.get(commandsCtx);
      return () => commands.call(toggleHighlightCommand.key);
    },
  },
  ToggleUnderline: {
    shortcuts: "Mod-u",
    command: (ctx) => {
      const commands = ctx.get(commandsCtx);
      return () => commands.call(toggleUnderlineCommand.key);
    },
  },
});

const highlightRule = $inputRule((ctx) => markRule(/(?:==)([^=\s](?:[^=]*[^=\s])?)(?:==)$/, highlightSchema.type(ctx)));

export const inlineMarkPlugins = [
  remarkNoteInlineMarks,
  highlightSchema,
  underlineSchema,
  toggleHighlightCommand,
  toggleUnderlineCommand,
  keymap,
  highlightRule,
].flat();

const HIGHLIGHT_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M15.2 3.6l5.2 5.2-8.1 8.1-5.2-5.2 8.1-8.1zM6.2 12.4l5.4 5.4-1.6 1.6H5.4l-1.7-1.7 2.5-5.3zM3 21h18v1.5H3z"/></svg>`;
const UNDERLINE_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M12 17.5c-3.3 0-5.5-2.1-5.5-5.6V4.5H8v7.4c0 2.5 1.5 4.1 4 4.1s4-1.600 4-4.100V4.500h1.500v7.400c0 3.500-2.200 5.600-5.500 5.600zM5 19.500h14V21H5z"/></svg>`;

// Adds the two buttons to Crepe's "formatting" group, after strikethrough.
export function buildNoteToolbar(builder) {
  const markActive = (ctx, schema) => isMarkActive(ctx.get(editorViewCtx).state, schema.type(ctx));
  builder.getGroup("formatting")
    .addItem("highlight", {
      icon: HIGHLIGHT_ICON,
      label: "Highlight",
      active: (ctx) => markActive(ctx, highlightSchema),
      onRun: (ctx) => ctx.get(commandsCtx).call(toggleHighlightCommand.key),
    })
    .addItem("underline", {
      icon: UNDERLINE_ICON,
      label: "Underline",
      active: (ctx) => markActive(ctx, underlineSchema),
      onRun: (ctx) => ctx.get(commandsCtx).call(toggleUnderlineCommand.key),
    });
}
