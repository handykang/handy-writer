import { describe, expect, it } from "vitest";

import {
  CARRIAGE_RETURN_DELTA_PX,
  LAMP_CARET_ABOVE_RAIL_PX,
  LAMP_RAIL_BOTTOM_RATIO,
  LAMP_RAIL_EDGE_PADDING_PX,
  clampCarriageX,
  computeCarriageMotion,
  computeRailScrollDelta,
  resolveCaretViewportX,
} from "./typewriter-lamp";

describe("clampCarriageX", () => {
  it("여백 안의 좌표는 반올림해 그대로 돌려준다", () => {
    expect(clampCarriageX(420.6, 1280)).toBe(421);
  });

  it("왼쪽·오른쪽 바깥으로 나가면 여백 안으로 제한한다", () => {
    expect(clampCarriageX(-50, 1280)).toBe(LAMP_RAIL_EDGE_PADDING_PX);
    expect(clampCarriageX(2000, 1280)).toBe(1280 - LAMP_RAIL_EDGE_PADDING_PX);
  });

  it("아주 좁은 화면이나 잘못된 값도 안전하게 처리한다", () => {
    expect(clampCarriageX(10, 60, 40)).toBe(30);
    expect(clampCarriageX(Number.NaN, 1000, 40)).toBe(500);
    expect(clampCarriageX(100, 0, 40)).toBe(40);
  });
});

describe("computeCarriageMotion", () => {
  it("첫 배치이거나 동작 줄이기 설정이면 instant다", () => {
    expect(computeCarriageMotion(null, 300, false)).toBe("instant");
    expect(computeCarriageMotion(600, 200, true)).toBe("instant");
  });

  it("왼쪽으로 크게 돌아가면 return, 그 외에는 typing이다", () => {
    expect(computeCarriageMotion(500, 500 - CARRIAGE_RETURN_DELTA_PX, false)).toBe("return");
    expect(computeCarriageMotion(500, 500 - (CARRIAGE_RETURN_DELTA_PX - 1), false)).toBe("typing");
    expect(computeCarriageMotion(300, 320, false)).toBe("typing");
  });
});

describe("computeRailScrollDelta", () => {
  it("커서 하단이 레일 바로 위(22px)에 오도록 보정량을 계산한다", () => {
    const scrollerHeight = 800;
    const scrollerTop = 0;
    const railTop = scrollerHeight * (1 - LAMP_RAIL_BOTTOM_RATIO); // 608
    const targetCaretBottom = railTop - LAMP_CARET_ABOVE_RAIL_PX; // 586

    expect(computeRailScrollDelta(targetCaretBottom, scrollerTop, scrollerHeight)).toBe(0);
    expect(computeRailScrollDelta(targetCaretBottom + 44, scrollerTop, scrollerHeight)).toBe(44);
    expect(computeRailScrollDelta(targetCaretBottom - 30, scrollerTop, scrollerHeight)).toBe(-30);
  });

  it("스크롤 컨테이너 높이가 0 이하면 0을 돌려준다", () => {
    expect(computeRailScrollDelta(300, 0, 0)).toBe(0);
  });
});

describe("resolveCaretViewportX", () => {
  it("coordsAtPos로 컨테이너 기준 X좌표를 구한다", () => {
    const view = {
      coordsAtPos: () => ({ left: 410, right: 422 }),
      state: { selection: { from: 12 } },
    };
    expect(resolveCaretViewportX(view, 100)).toBe(322);
  });

  it("한글 IME 조합 중 유효한 DOM rect가 있으면 점프 없이 우선 사용한다", () => {
    const view = {
      coordsAtPos: () => ({ left: 0, right: 0 }),
      state: { selection: { from: 5 } },
    };
    expect(
      resolveCaretViewportX(view, 100, {
        isComposing: true,
        fallbackX: 250,
        domSelectionRect: { left: 320, right: 334, width: 14, height: 22 },
      }),
    ).toBe(234);
  });

  it("조합 중 DOM rect가 비정상(0)이면 coordsAtPos 또는 직전 위치로 폴백한다", () => {
    const failingView = {
      coordsAtPos: () => {
        throw new Error("pos out of range");
      },
      state: { selection: { from: 99 } },
    };
    expect(
      resolveCaretViewportX(failingView, 100, {
        isComposing: true,
        fallbackX: 275,
        domSelectionRect: { left: 0, right: 0, width: 0, height: 0 },
      }),
    ).toBe(275);
  });
});
