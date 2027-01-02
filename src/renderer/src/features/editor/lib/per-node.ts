import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

/**
 * 노드에서 계산한 값을 노드마다 기억한다. ProseMirror 노드는 바뀌지 않고 고친 문단만 새 노드가 되므로,
 * 글자를 하나 칠 때 그 문단만 다시 계산하고 나머지는 기억한 값을 쓴다. 노드가 버려지면 값도 함께 사라진다.
 */
export function perNode<T>(compute: (node: ProseMirrorNode) => T): (node: ProseMirrorNode) => T {
  const cache = new WeakMap<ProseMirrorNode, { value: T }>();
  return (node) => {
    let hit = cache.get(node);
    if (!hit) cache.set(node, (hit = { value: compute(node) }));
    return hit.value;
  };
}
