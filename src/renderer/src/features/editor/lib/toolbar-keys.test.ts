import { describe, expect, it } from "vitest";

import { nextToolbarIndex } from "./toolbar-keys";

describe("nextToolbarIndex", () => {
  it("오른쪽·왼쪽 화살표는 끝에서 반대쪽으로 돈다", () => {
    expect(nextToolbarIndex("ArrowRight", 0, 3)).toBe(1);
    expect(nextToolbarIndex("ArrowRight", 2, 3)).toBe(0);
    expect(nextToolbarIndex("ArrowLeft", 0, 3)).toBe(2);
  });

  it("Home·End는 처음과 끝 칸으로 간다", () => {
    expect(nextToolbarIndex("Home", 2, 5)).toBe(0);
    expect(nextToolbarIndex("End", 0, 5)).toBe(4);
  });

  it("막대 자체에 포커스가 있으면 방향에 따라 처음이나 끝 칸으로 간다", () => {
    expect(nextToolbarIndex("ArrowRight", -1, 4)).toBe(0);
    expect(nextToolbarIndex("ArrowLeft", -1, 4)).toBe(3);
  });

  it("다른 키나 빈 막대는 null", () => {
    expect(nextToolbarIndex("a", 0, 3)).toBeNull();
    expect(nextToolbarIndex("ArrowRight", 0, 0)).toBeNull();
  });
});
