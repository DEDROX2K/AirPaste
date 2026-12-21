import { describe, expect, it } from "vitest";
import { fromEditorMarkdown, toEditorMarkdown } from "../renderer/src/lib/noteText/editorMarkdown.js";

describe("editorMarkdown: stored note <-> Milkdown", () => {
  it("leaves ordinary notes alone", () => {
    const note = "# Title\n\nSome **bold** text\n\n- [ ] one\n- [x] two";
    expect(toEditorMarkdown(note)).toBe(note);
    expect(fromEditorMarkdown(note)).toBe(note);
  });

  it("turns extra blank lines into empty paragraphs and back", () => {
    expect(toEditorMarkdown("a\n\n\nb")).toBe("a\n\n<br />\n\nb");
    expect(toEditorMarkdown("a\n\n\n\nb")).toBe("a\n\n<br />\n\n<br />\n\nb");
    expect(fromEditorMarkdown("a\n\n<br />\n\nb\n")).toBe("a\n\n\nb");
    expect(fromEditorMarkdown("a\n\n<br />\n\n<br />\n\nb\n")).toBe("a\n\n\n\nb");
  });

  it("round-trips spacing", () => {
    for (const note of ["a\n\n\nb", "a\n\n\n\n\nb", "x\n\ny\n\n\nz"]) {
      expect(fromEditorMarkdown(toEditorMarkdown(note))).toBe(note);
    }
  });

  it("never touches blank lines inside fenced code", () => {
    const note = "intro\n\n```js\nconst a = 1;\n\n\nconst b = 2;\n```\n\n\nafter";
    const forEditor = toEditorMarkdown(note);
    expect(forEditor).toContain("const a = 1;\n\n\nconst b = 2;");
    expect(forEditor).toContain("```\n\n<br />\n\nafter");
    expect(fromEditorMarkdown(forEditor)).toBe(note);
    expect(fromEditorMarkdown("```\n<br />\n```")).toBe("```\n<br />\n```");
  });

  it("keeps ==highlight== unescaped", () => {
    expect(fromEditorMarkdown("\\==marked== and ==more==\n")).toBe("==marked== and ==more==");
    expect(fromEditorMarkdown("- \\==in a list==\n")).toBe("- ==in a list==");
    expect(fromEditorMarkdown("> \\==quoted==\n")).toBe("> ==quoted==");
  });

  it("handles empty and non-string input", () => {
    expect(toEditorMarkdown("")).toBe("");
    expect(toEditorMarkdown(undefined)).toBe("");
    expect(fromEditorMarkdown("")).toBe("");
    expect(fromEditorMarkdown(null)).toBe("");
  });

  it("normalises Windows line endings on the way in", () => {
    expect(toEditorMarkdown("a\r\n\r\nb")).toBe("a\n\nb");
  });
});
