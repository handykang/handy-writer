/**
 * 서식 막대 안에서 좌우 화살표·Home·End로 옮길 다음 칸의 번호. 해당하지 않는 키면 null.
 * 지금 칸(index)이 -1이면(막대 자체에 포커스) 방향에 따라 처음이나 끝 칸으로 간다.
 */
export function nextToolbarIndex(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "ArrowRight") return index < 0 ? 0 : (index + 1) % count;
  if (key === "ArrowLeft") return index < 0 ? count - 1 : (index + count - 1) % count;
  return null;
}
