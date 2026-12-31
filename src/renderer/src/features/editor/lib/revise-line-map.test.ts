// @vitest-environment jsdom
import { planTwoPassChunks } from "@shared/revise-parts";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createExtensions } from "./create-extensions";
import { createEditorBridge } from "./editor-bridge";
import { REVISE_HIGHLIGHT_META } from "./revise-highlight";
import { buildReviseLineMap, pickActiveBlock, resolveSectionBlocks, resolveVisibleBlockTarget } from "./revise-line-map";

let editor: Editor;

function mount(markdown: string, noteName = "테스트 글") {
  editor = new Editor({
    element: document.createElement("div"),
    extensions: createExtensions({
      getNoteNames: () => [],
      onNavigate: () => {},
      isResolved: () => true,
      onTagClick: () => {},
      getTitle: () => noteName,
      renderEmbeds: false,
    }),
    content: markdown,
    contentType: "markdown",
  });
  return { editor, bridge: createEditorBridge(editor, () => noteName) };
}

afterEach(() => editor?.destroy());

describe("revise-line-map", () => {
  it("2패스 청크의 startLine/endLine을 ProseMirror 최상위 블록에 정확히 매핑한다", () => {
    const para = (tag: string) => `${tag} 문단입니다. `.repeat(45).trim();
    const doc = [`## 첫째`, "", para("도입"), "", `## 둘째`, "", para("전개"), "", `## 셋째`, "", para("마무리")].join("\n");
    const { bridge } = mount(doc);
    const context = bridge.getContext();
    const chunks = planTwoPassChunks(context.text)!;
    expect(chunks).toHaveLength(3);

    const map = buildReviseLineMap(editor, context);
    expect(map.entries).toHaveLength(6);

    const sec0 = resolveSectionBlocks(map, chunks[0]!);
    const sec1 = resolveSectionBlocks(map, chunks[1]!);
    const sec2 = resolveSectionBlocks(map, chunks[2]!);

    expect(sec0.map((b) => b.headingText || "body")).toEqual(["첫째", "body"]);
    expect(sec1.map((b) => b.headingText || "body")).toEqual(["둘째", "body"]);
    expect(sec2.map((b) => b.headingText || "body")).toEqual(["셋째", "body"]);
    expect(sec0[1]!.endPos).toBeLessThanOrEqual(sec1[0]!.pos);
    expect(sec1[1]!.endPos).toBeLessThanOrEqual(sec2[0]!.pos);
  });

  it("splitOversized로 같은 제목이 여러 조각으로 나뉘어도 줄 번호로 서로 다른 블록에 매핑한다", () => {
    const longPara = (tag: string) => `${tag} `.repeat(320).trim();
    const doc = [`## 긴 장`, "", longPara("첫문단"), "", longPara("둘째문단"), "", longPara("셋째문단"), "", `## 짧은 마무리`, "", longPara("끝문단")].join("\n");
    const { bridge } = mount(doc);
    const context = bridge.getContext();
    const chunks = planTwoPassChunks(context.text, undefined, { maxChunkChars: 1800, minChunkChars: 200, minTotalChars: 400 })!;
    const sameTitleChunks = chunks.filter((c) => c.title === "긴 장");
    expect(sameTitleChunks.length).toBeGreaterThanOrEqual(2);

    const map = buildReviseLineMap(editor, context);
    const firstPart = resolveSectionBlocks(map, sameTitleChunks[0]!);
    const secondPart = resolveSectionBlocks(map, sameTitleChunks[1]!);
    expect(firstPart[0]!.pos).not.toBe(secondPart[0]!.pos);
    expect(firstPart[firstPart.length - 1]!.endPos).toBeLessThanOrEqual(secondPart[0]!.pos);
  });

  it("짧은 이웃 섹션이 하나로 병합돼도 병합 범위의 모든 블록을 반환한다", () => {
    const doc = [`## 짧은 A`, "", "짧은 본문 A입니다.", "", `## 짧은 B`, "", "짧은 본문 B입니다.", "", `## 긴 C`, "", "긴 본문 문장입니다. ".repeat(90).trim()].join("\n");
    const { bridge } = mount(doc);
    const context = bridge.getContext();
    const chunks = planTwoPassChunks(context.text)!;
    expect(chunks[0]!.title).toBe("짧은 A · 짧은 B");

    const map = buildReviseLineMap(editor, context);
    const mergedBlocks = resolveSectionBlocks(map, chunks[0]!);
    expect(mergedBlocks.filter((b) => b.isHeading).map((b) => b.headingText)).toEqual(["짧은 A", "짧은 B"]);
  });

  it("선택 영역 부분 퇴고(hasSelection)에서는 선택한 범위와 겹치는 블록만 매핑한다", () => {
    const doc = ["첫 번째 문단입니다.", "", "두 번째 문단입니다.", "", "세 번째 문단입니다."].join("\n");
    const { bridge } = mount(doc);
    // 두 번째 문단만 선택
    const firstSize = editor.state.doc.child(0).nodeSize;
    const secondSize = editor.state.doc.child(1).nodeSize;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, firstSize + 1, firstSize + secondSize - 1)));

    const context = bridge.getContext();
    expect(context.hasSelection).toBe(true);

    const map = buildReviseLineMap(editor, context);
    expect(map.hasSelection).toBe(true);
    expect(map.entries).toHaveLength(1);
    expect(map.entries[0]!.pos).toBe(firstSize);
  });

  it("TitleEcho로 숨겨진 첫 h1(height === 0)을 건너뛰고 실제 보이는 다음 블록을 반환한다", () => {
    const { bridge } = mount("# 내 글\n\n보이는 첫 본문 문단입니다.", "내 글");
    const context = bridge.getContext();
    const map = buildReviseLineMap(editor, context);
    expect(map.entries).toHaveLength(2);

    const hiddenDom = editor.view.nodeDOM(map.entries[0]!.pos) as HTMLElement;
    const visibleDom = editor.view.nodeDOM(map.entries[1]!.pos) as HTMLElement;
    hiddenDom.classList.add("title-echo");
    vi.spyOn(hiddenDom, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}),
    } as DOMRect);
    vi.spyOn(visibleDom, "getBoundingClientRect").mockReturnValue({
      x: 20, y: 120, left: 20, top: 120, right: 620, bottom: 152, width: 600, height: 32, toJSON: () => ({}),
    } as DOMRect);

    const resolved = resolveVisibleBlockTarget(editor, map.entries, 0);
    expect(resolved?.entry.pos).toBe(map.entries[1]!.pos);
    expect(resolved?.rect.top).toBe(120);
  });

  it("pickActiveBlock이 상태와 percent에 따라 섹션 내 문단을 순서대로 고른다", () => {
    const { bridge } = mount("## 장\n\n문단 1\n\n문단 2\n\n문단 3");
    const map = buildReviseLineMap(editor, bridge.getContext());
    expect(pickActiveBlock(map.entries, "analyzing", 0)?.index).toBe(0);
    expect(pickActiveBlock(map.entries, "writing", 10)?.index).toBe(0);
    expect(pickActiveBlock(map.entries, "writing", 55)?.index).toBe(2);
    expect(pickActiveBlock(map.entries, "writing", 95)?.index).toBe(3);
    expect(pickActiveBlock(map.entries, "done", 100)?.index).toBe(3);
  });

  it("ReviseHighlight 플러그인이 블록 장식을 붙이고 null 메타로 깔끔히 지운다", () => {
    const { bridge } = mount("## 첫째\n\n첫 본문\n\n## 둘째\n\n둘째 본문");
    const map = buildReviseLineMap(editor, bridge.getContext());
    editor.view.dispatch(
      editor.state.tr.setMeta(REVISE_HIGHLIGHT_META, [
        { pos: map.entries[0]!.pos, endPos: map.entries[0]!.endPos, tone: "worker-0", active: false },
        { pos: map.entries[1]!.pos, endPos: map.entries[1]!.endPos, tone: "worker-0", active: true },
      ]),
    );
    expect(editor.view.dom.querySelectorAll(".ai-revise-block")).toHaveLength(2);
    expect(editor.view.dom.querySelectorAll(".ai-revise-block.ai-revise-active")).toHaveLength(1);

    editor.view.dispatch(editor.state.tr.setMeta(REVISE_HIGHLIGHT_META, null));
    expect(editor.view.dom.querySelectorAll(".ai-revise-block")).toHaveLength(0);
  });
});
