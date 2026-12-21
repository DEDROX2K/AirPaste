// Translates between a note's stored markdown (the app's own dialect, see
// markdown.js and the read-only render) and the markdown Milkdown works with.
// Two things differ, and both would otherwise leak into the saved file:
//
//   1. Blank lines. In a stored note every blank line is a visible line (the
//      read-only render draws one gap per blank line). Milkdown has no such
//      thing as a blank line: paragraphs are separated implicitly, and an
//      empty paragraph (Enter pressed twice) is written as a `<br />` line.
//      So extra blank lines become `<br />` paragraphs on the way in, and
//      `<br />` paragraphs become extra blank lines on the way out.
//   2. `==highlight==`. Milkdown doesn't know it and escapes a leading `==`
//      as `\==`; the escape is removed so the highlight survives an edit.
//
// Fenced code is left alone in both directions (blank lines inside code are
// code). Pure functions, no editor imports: see test/note-text.test.js.

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const EMPTY_PARAGRAPH = "<br />";

// Calls visit(line, inFence) for every line; fence lines themselves count as
// in-fence so a run of blank lines never straddles one.
function mapLines(markdown, visit) {
  const lines = markdown.split("\n");
  let fence = null;
  return lines.map((line, index) => {
    const match = FENCE.exec(line);
    let inFence = fence !== null;
    if (match) {
      if (fence === null) {
        fence = match[1];
        inFence = true;
      } else if (match[1][0] === fence[0] && match[1].length >= fence.length) {
        fence = null;
        inFence = true;
      }
    }
    return visit(line, inFence, index);
  });
}

// Stored markdown -> what the editor is created with.
export function toEditorMarkdown(markdown) {
  if (typeof markdown !== "string" || markdown === "") {
    return "";
  }

  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const flags = mapLines(markdown.replace(/\r\n?/g, "\n"), (_line, inFence) => inFence);
  const out = [];
  let index = 0;

  while (index < lines.length) {
    if (lines[index] !== "" || flags[index]) {
      out.push(lines[index]);
      index += 1;
      continue;
    }

    let end = index;
    while (end < lines.length && lines[end] === "" && !flags[end]) {
      end += 1;
    }
    const run = end - index;
    const isEdge = index === 0 || end === lines.length;

    if (isEdge) {
      // Leading/trailing blank lines carry no paragraph to separate.
      out.push(...Array(run).fill(""));
    } else {
      out.push("");
      for (let extra = 1; extra < run; extra += 1) {
        out.push(EMPTY_PARAGRAPH, "");
      }
    }
    index = end;
  }

  return out.join("\n");
}

// What the editor serialised -> the markdown that is stored.
export function fromEditorMarkdown(markdown) {
  if (typeof markdown !== "string" || markdown === "") {
    return "";
  }

  const lines = markdown.split("\n");
  const flags = mapLines(markdown, (_line, inFence) => inFence);
  const out = [];

  lines.forEach((line, index) => {
    if (flags[index]) {
      out.push(line);
      return;
    }
    if (line === EMPTY_PARAGRAPH) {
      // Its surrounding blank lines stay: together they are the extra gap.
      return;
    }
    out.push(line.replace(/^(\s*(?:[-*+] |\d+[.)] |> )*)\\(==)/, "$1$2"));
  });

  return out.join("\n").replace(/\n+$/, "");
}
