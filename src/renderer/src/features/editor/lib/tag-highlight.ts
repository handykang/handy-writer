import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { createInlineTagRegex } from "@shared/note-parser";

import { perNode } from "./per-node";

export interface TagHighlightOptions {
  onTagClick: (tag: string) => void;
}

const LEAF = "￼";

/** 문단 안의 태그 자리 (문단 안 글자 위치). 코드 서식이 입혀진 글자는 태그가 아니다. */
const tagsIn = perNode((block) => {
  const codeMark = block.type.schema.marks["code"];
  // 위키링크 같은 inline 노드는 한 글자로 바꿔서 글자 위치와 문서 위치를 맞춘다.
  const text = block.textBetween(0, block.content.size, undefined, LEAF);
  return [...text.matchAll(createInlineTagRegex())]
    .map((match) => ({ from: match.index, to: match.index + match[0].length, tag: match[1] ?? "" }))
    .filter(({ from, to }) => !(codeMark && block.rangeHasMark(from, to, codeMark)));
});

const decorationsOf = perNode((doc) => {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (!node.type.spec.code) for (const { from, to, tag } of tagsIn(node)) decorations.push(Decoration.inline(pos + 1 + from, pos + 1 + to, { class: "note-tag", "data-tag": tag }));
    return false;
  });
  return DecorationSet.create(doc, decorations);
});

/** 본문의 `#태그`를 칩처럼 보여주고 누르면 태그 목록으로 보낸다. 문서 내용은 바꾸지 않는다. */
export const TagHighlight = Extension.create<TagHighlightOptions>({
  name: "tagHighlight",

  addOptions() {
    return { onTagClick: () => {} };
  },

  addProseMirrorPlugins() {
    const { options } = this;
    return [
      new Plugin({
        key: new PluginKey("tagHighlight"),
        props: {
          decorations: ({ doc }) => decorationsOf(doc),
          handleDOMEvents: {
            click: (_view, event) => {
              const el = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-tag]");
              if (!el) return false;
              options.onTagClick(el.dataset["tag"] ?? "");
              return true;
            },
          },
        },
      }),
    ];
  },
});
