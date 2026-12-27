// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createExtensions } from "./create-extensions";
import {
  filterMinimapItems,
  findActivePosByCursor,
  focusEditorItem,
  listEditorHeadings,
  listMinimapItems,
  RAIL_MAX_TICKS,
  RAIL_TICK_PITCH_PX,
  railTickCapacity,
  railWheelDepth,
  railWheelHeight,
  railWheelY,
  selectRailTicks,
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

  it("제목이나 미리보기에서 검색어와 일치하는 범위(match)를 돌려준다", () => {
    mount("## Alpha\n\nElectron 앱 구조\n\n## Beta\n\nTipTap 에디터 설명");
    const items = listMinimapItems(editor, "테스트");
    expect(filterMinimapItems(items, "")).toHaveLength(2);

    const titleHit = filterMinimapItems(items, "beta");
    expect(titleHit).toHaveLength(1);
    expect(titleHit[0]?.item.title).toBe("Beta");
    expect(titleHit[0]?.titleMatch).toEqual({ start: 0, end: 4 });

    const previewHit = filterMinimapItems(items, "electron");
    expect(previewHit).toHaveLength(1);
    expect(previewHit[0]?.item.title).toBe("Alpha");
    expect(previewHit[0]?.previewMatch).toEqual({ start: 0, end: 8 });

    expect(filterMinimapItems(items, "없는키워드")).toEqual([]);
  });

  it("Orca 원통 휠 간격(11px)과 샘플링 규칙이 양 끝과 활성 항목을 보존한다", () => {
    expect(railTickCapacity(800)).toBe(RAIL_MAX_TICKS);
    expect(railTickCapacity(100)).toBe(6);
    expect(railWheelHeight(10)).toBe(10 * RAIL_TICK_PITCH_PX);

    // 양 끝은 0과 height, 가운데가 가장 깊고(1에 가까움) 가장자리로 갈수록 작아진다.
    expect(railWheelY(0, 10)).toBeCloseTo(0, 4);
    expect(railWheelY(10, 10)).toBeCloseTo(railWheelHeight(10), 4);
    expect(railWheelDepth(4, 10)).toBeGreaterThan(railWheelDepth(0, 10));

    const many = Array.from({ length: 35 }, (_, i) => ({
      pos: i * 10,
      kind: "heading" as const,
      level: 2,
      title: `장 ${i + 1}`,
      preview: "",
    }));
    const sampled = selectRailTicks(many, [many[13]!.pos], 12);
    expect(sampled).toHaveLength(12);
    expect(sampled[0]!.pos).toBe(many[0]!.pos);
    expect(sampled.at(-1)!.pos).toBe(many.at(-1)!.pos);
    expect(sampled.some((item) => item.pos === many[13]!.pos)).toBe(true);
  });

  it("상위 헤딩일수록 눈금이 길고 선택·활성 상태에서 더 길게 강조된다", () => {
    const h1Idle = tickWidthForItem({ kind: "heading", level: 1 }, 1, "idle");
    const h2Idle = tickWidthForItem({ kind: "heading", level: 2 }, 1, "idle");
    const h3Idle = tickWidthForItem({ kind: "heading", level: 3 }, 1, "idle");
    const h1Active = tickWidthForItem({ kind: "heading", level: 1 }, 1, "active");
    const h1Selected = tickWidthForItem({ kind: "heading", level: 1 }, 1, "selected");

    expect(h1Idle).toBeGreaterThan(h2Idle);
    expect(h2Idle).toBeGreaterThan(h3Idle);
    expect(h1Selected).toBeGreaterThan(h1Active);
    expect(h1Active).toBeGreaterThan(h1Idle);
  });
});
