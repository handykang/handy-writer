// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { expect, it } from "vitest";

import { textStats } from "@shared/text-stats";

import { createExtensions } from "./create-extensions";
import { docStats, rangeStats } from "./doc-stats";

it("블록마다 세어 더한 값은 글 전체를 한 번에 센 값과 같다", () => {
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: createExtensions({ getNoteNames: () => [], onNavigate: () => {}, isResolved: () => true, onTagClick: () => {}, renderEmbeds: false }),
    content: "# 제목\n\n첫 문단 😀 [[링크]] 뒤.\n\n- 가\n- 나\n  - 다\n\n> 인용 둘\n> 줄\n\n| 가 | 나 |\n| --- | --- |\n| 1 | 2 |\n\n```js\nconst a = 1;\n\nlet b;\n```\n\n---\n\n![[그림.png]]\n\n끝",
    contentType: "markdown",
  });
  const whole = () => textStats(editor.state.doc.textBetween(0, editor.state.doc.content.size, "\n", " "));
  expect(docStats(editor.state.doc)).toEqual(whole());
  editor.commands.insertContentAt(editor.state.doc.content.size, "더 쓴 문단입니다. ".repeat(20));
  expect(docStats(editor.state.doc)).toEqual(whole());
  expect(rangeStats(editor.state.doc, 0, editor.state.doc.content.size)).toEqual(whole());
  editor.destroy();
});
