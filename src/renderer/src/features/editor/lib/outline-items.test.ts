// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createExtensions } from "./create-extensions";
import {
  computeVisibleWindow,
  filterMinimapItems,
  findActivePosByCursor,
  findNearestTickIndex,
  focusEditorItem,
  layoutTickPositions,
  listEditorHeadings,
  listMinimapItems,
  tickWidthForItem,
} from "./outline-items";

let editor: Editor;

function mount(markdown: string) {
  editor = new Editor({
    element: document.createElement("div"),
    extensions: createExtensions({
      getNoteNames: () => [],
      onNavigate: () => {},
      isResolved: () => true,
      onTagClick: () => {},
      renderEmbeds: false,
    }),
    content: markdown,
    contentType: "markdown",
  });
  return editor;
}

function selectText(text: string) {
  let found: { from: number; to: number } | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (found || !node.isText) return;
    const index = node.text?.indexOf(text) ?? -1;
    if (index >= 0) found = { from: pos + index, to: pos + index + text.length };
  });
  if (!found) throw new Error(`텍스트를 못 찾았어요: ${text}`);
  const { from, to } = found as { from: number; to: number };
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)));
}

afterEach(() => editor?.destroy());

describe("outline-items 공용 헬퍼", () => {
  it("헤딩과 바로 아래 본문 1~2줄 미리보기를 뽑고 글 제목과 같은 첫 h1은 제외한다", () => {
    mount(
      [
        "# 회고 노트",
        "",
        "## 들어가며",
        "",
        "첫 번째 문단입니다.",
        "",
        "두 번째 문단도 이어집니다.",
        "",
        "### 세부 항목",
        "",
        "세부 내용입니다.",
        "",
        "## 빈 섹션",
        "",
        "## 마무리",
        "",
        "끝맺음 문장입니다.",
      ].join("\n"),
    );

    const headings = listEditorHeadings(editor, "회고 노트");
    expect(headings.map((h) => [h.level, h.text])).toEqual([
      [2, "들어가며"],
      [3, "세부 항목"],
      [2, "빈 섹션"],
      [2, "마무리"],
    ]);

    const items = listMinimapItems(editor, "회고 노트");
    expect(items.map((item) => ({ kind: item.kind, level: item.level, title: item.title, preview: item.preview }))).toEqual([
      { kind: "heading", level: 2, title: "들어가며", preview: "첫 번째 문단입니다. 두 번째 문단도 이어집니다." },
      { kind: "heading", level: 3, title: "세부 항목", preview: "세부 내용입니다." },
      { kind: "heading", level: 2, title: "빈 섹션", preview: "" },
      { kind: "heading", level: 2, title: "마무리", preview: "끝맺음 문장입니다." },
    ]);
  });

  it("헤딩이 없는 문서에서는 최상위 비어 있지 않은 문단/블록으로 폴백한다", () => {
    mount(
      [
        "첫 문단 첫 문장입니다. 이어지는 두 번째 문장입니다.",
        "",
        "- 목록 항목 하나\n- 목록 항목 둘",
        "",
        "짧은 마지막 메모",
      ].join("\n"),
    );

    expect(listEditorHeadings(editor, "짧은 메모")).toEqual([]);
    const items = listMinimapItems(editor, "짧은 메모");
    expect(items).toHaveLength(3);
    expect(items.every((item) => item.kind === "block")).toBe(true);
    expect(items[0]).toMatchObject({
      title: "첫 문단 첫 문장입니다.",
      preview: "이어지는 두 번째 문장입니다.",
    });
    expect(items[2]).toMatchObject({ title: "짧은 마지막 메모", preview: "" });
  });

  it("커서 위치와 항목 이동(focusEditorItem)이 헤딩·블록 모두에서 동작한다", () => {
    mount("# 첫째 장\n\n첫째 본문\n\n## 둘째 장\n\n둘째 본문");
    const items = listMinimapItems(editor, "문서");

    selectText("첫째 본문");
    expect(findActivePosByCursor(editor, items)).toBe(items[0]?.pos);

    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    expect(focusEditorItem(editor, items[1]!.pos)).toBe(true);
    expect(scrolled).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
    expect(findActivePosByCursor(editor, items)).toBe(items[1]?.pos);
    expect(focusEditorItem(editor, 99999)).toBe(false);
  });

  it("제목이나 미리보기 텍스트로 항목을 대소문자 구분 없이 필터링한다", () => {
    mount("## Alpha\n\nElectron 앱 구조\n\n## Beta\n\nTipTap 에디터 설명");
    const items = listMinimapItems(editor, "테스트");
    expect(filterMinimapItems(items, "")).toHaveLength(2);
    expect(filterMinimapItems(items, "beta").map((i) => i.title)).toEqual(["Beta"]);
    expect(filterMinimapItems(items, "electron").map((i) => i.title)).toEqual(["Alpha"]);
    expect(filterMinimapItems(items, "없는키워드")).toEqual([]);
  });

  it("긴 목록의 보이는 구간과 위·아래 숨겨진 항목 개수를 정확히 계산한다", () => {
    expect(computeVisibleWindow(5, 2, 7)).toEqual({ start: 0, end: 5, hiddenAbove: 0, hiddenBelow: 0 });
    expect(computeVisibleWindow(12, 0, 7)).toEqual({ start: 0, end: 7, hiddenAbove: 0, hiddenBelow: 5 });
    expect(computeVisibleWindow(12, 5, 7)).toEqual({ start: 2, end: 9, hiddenAbove: 2, hiddenBelow: 3 });
    expect(computeVisibleWindow(12, 11, 7)).toEqual({ start: 5, end: 12, hiddenAbove: 5, hiddenBelow: 0 });
  });

  it("눈금 위치 배치 시 겹침을 해소하고 트랙 경계 안에 유지한다", () => {
    const ys = layoutTickPositions([0.01, 0.01, 0.02, 0.99, 1.0], 200, 8);
    expect(ys).toHaveLength(5);
    for (let i = 1; i < ys.length; i++) {
      expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(7.99);
    }
    expect(ys[0]!).toBeGreaterThanOrEqual(0);
    expect(ys[ys.length - 1]!).toBeLessThanOrEqual(200);

    expect(findNearestTickIndex([10, 50, 120], 44)).toBe(1);
    expect(findNearestTickIndex([], 20)).toBe(-1);
  });

  it("상위 헤딩일수록 눈금이 길고 활성 상태에서 가장 굵게 강조된다", () => {
    const h1Idle = tickWidthForItem({ kind: "heading", level: 1 }, 1, "idle");
    const h2Idle = tickWidthForItem({ kind: "heading", level: 2 }, 1, "idle");
    const h3Idle = tickWidthForItem({ kind: "heading", level: 3 }, 1, "idle");
    const h1Active = tickWidthForItem({ kind: "heading", level: 1 }, 1, "active");
    const h1Hovered = tickWidthForItem({ kind: "heading", level: 1 }, 1, "hovered");

    expect(h1Idle).toBeGreaterThan(h2Idle);
    expect(h2Idle).toBeGreaterThan(h3Idle);
    expect(h1Active).toBeGreaterThan(h1Hovered);
    expect(h1Hovered).toBeGreaterThan(h1Idle);
  });
});
