import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { renderNoteMarkdown } from "../renderer/src/lib/noteText/render.jsx";

// The read-only render (NoteTextView). The editor itself is Milkdown and is
// covered by note-text-editor-mount.test.js / note-text-editor-markdown.test.js.

describe("paper note canvas render", () => {
  const sample = [
    "# Title",
    "A **bold _nested_** ==hl== <u>u</u> `code` [link](https://x.dev) ~~s~~",
    "- one",
    "  - two",
    "- [ ] todo",
    "- [x] done",
    "1. first",
    "",
    "---",
    "",
    "```",
    "raw **not bold**",
    "```",
    "> quoted",
  ].join("\n");

  it("renders styled markdown with no raw markup", () => {
    const html = renderToStaticMarkup(renderNoteMarkdown(sample));
    const text = html.replace(/<pre[^>]*>.*?<\/pre>/gs, "").replace(/<[^>]+>/g, "");
    for (const raw of ["# ", "**", "==", "&lt;u&gt;", "](", "~~", "- [", "> "]) {
      expect(text).not.toContain(raw);
    }
    expect(html).toContain("raw **not bold**");
    for (const className of [
      "nt-h1", "nt-bold", "nt-italic", "nt-highlight", "nt-underline",
      "nt-code", "nt-link", "nt-strike", "nt-bullet", "nt-checkbox--checked",
      "nt-ordinal", "nt-hr", "nt-codeblock", "nt-quote",
    ]) {
      expect(html).toContain(className);
    }
  });

  it("flattens nested lists into depth-indented rows like the editor does", () => {
    const html = renderToStaticMarkup(renderNoteMarkdown("- a\n  - b"));
    expect(html).toContain("--nt-li-depth:1");
    expect(html).toContain("--nt-li-depth:2");
  });

  it("keeps blank source lines as blank space", () => {
    const html = renderToStaticMarkup(renderNoteMarkdown("a\n\n\nb"));
    expect(html.match(/nt-gap/g)).toHaveLength(2);
  });

});
