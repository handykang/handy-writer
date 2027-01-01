import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

import { addCounts, countText, statsOf, type TextCounts, type TextStats } from "@shared/text-stats";

import { perNode } from "./per-node";

const BLOCK = "\n";
/** 링크·그림처럼 글자가 아닌 노드는 한 칸으로 센다. */
const LEAF = " ";

const countsOf = perNode((block) => countText(block.isLeaf ? LEAF : block.textBetween(0, block.content.size, BLOCK, LEAF)));

/** 글 전체의 글자 수·원고지 매수. 맨 위 블록마다 센 값을 더하므로, 글자를 쳐도 고친 블록만 다시 센다. */
export function docStats(doc: ProseMirrorNode): TextStats {
  let total: TextCounts = { chars: 0, charsNoSpace: 0, rows: 0 };
  doc.forEach((block) => {
    total = addCounts(total, countsOf(block));
  });
  return statsOf(total);
}

/** 선택한 범위의 글자 수 */
export const rangeStats = (doc: ProseMirrorNode, from: number, to: number) => statsOf(countText(doc.textBetween(from, to, BLOCK, LEAF)));
