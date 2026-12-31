import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export type ReviseHighlightTone = "brief" | "worker-0" | "worker-1" | "single" | "done";

export interface ReviseHighlightRange {
  pos: number;
  endPos: number;
  tone: ReviseHighlightTone;
  /** 현재 AI 커서가 머무는 핵심 문단이면 true (한 단계 진한 강조) */
  active?: boolean;
}

/** 퇴고 진행 하이라이트를 갱신하거나 지울 때 쓰는 트랜잭션 메타 */
export const REVISE_HIGHLIGHT_META = "reviseHighlight";

function buildDecorations(state: EditorState, ranges: readonly ReviseHighlightRange[]): DecorationSet {
  if (ranges.length === 0) return DecorationSet.empty;
  const docSize = state.doc.content.size;
  const decorations: Decoration[] = [];
  for (const range of ranges) {
    if (range.pos < 0 || range.endPos > docSize || range.endPos <= range.pos) continue;
    const node = state.doc.nodeAt(range.pos);
    if (!node || range.pos + node.nodeSize !== range.endPos) continue;
    const classes = ["ai-revise-block", `ai-revise-${range.tone}`];
    if (range.active) classes.push("ai-revise-active");
    decorations.push(
      Decoration.node(range.pos, range.endPos, {
        class: classes.join(" "),
        "data-revise-tone": range.tone,
        ...(range.active ? { "data-revise-active": "true" } : {}),
      }),
    );
  }
  return decorations.length > 0 ? DecorationSet.create(state.doc, decorations) : DecorationSet.empty;
}

/**
 * 퇴고 진행 중인 섹션과 현재 문단을 ProseMirror 블록 장식으로 강조한다.
 * 문서 내용은 건드리지 않고 DOM 클래스만 붙여 스크롤·리사이즈·줄 간격 변화와 100% 동기화된다.
 */
export const ReviseHighlight = Extension.create({
  name: "reviseHighlight",

  addProseMirrorPlugins() {
    const key = new PluginKey<DecorationSet>("reviseHighlight");
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, value, _old, state) => {
            const meta = tr.getMeta(REVISE_HIGHLIGHT_META) as ReviseHighlightRange[] | null | undefined;
            if (meta === null) return DecorationSet.empty;
            if (Array.isArray(meta)) return buildDecorations(state, meta);
            return tr.docChanged ? value.map(tr.mapping, tr.doc) : value;
          },
        },
        props: {
          decorations: (state) => key.getState(state),
        },
      }),
    ];
  },
});
