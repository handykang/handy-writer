import { describe, expect, it } from "vitest";

import { createMainWindowOptions, isE2eHiddenWindow } from "./e2e-window";

describe("isE2eHiddenWindow", () => {
  it("일반 실행(프로덕션·dev)에서는 false를 돌려준다", () => {
    expect(isE2eHiddenWindow({})).toBe(false);
    expect(isE2eHiddenWindow({ NODE_ENV: "development" })).toBe(false);
    expect(isE2eHiddenWindow({ HANDY_WRITER_E2E: "0" })).toBe(false);
  });

  it("E2E 실행에서는 기본으로 true를 돌려준다", () => {
    expect(isE2eHiddenWindow({ HANDY_WRITER_E2E: "1" })).toBe(true);
    expect(isE2eHiddenWindow({ HANDY_WRITER_E2E: "1", HANDY_WRITER_E2E_SHOW: "0" })).toBe(true);
  });

  it("HANDY_WRITER_E2E_SHOW=1을 주면 창을 보이도록 false를 돌려준다", () => {
    expect(isE2eHiddenWindow({ HANDY_WRITER_E2E: "1", HANDY_WRITER_E2E_SHOW: "1" })).toBe(false);
  });
});

describe("createMainWindowOptions", () => {
  it("일반 실행 옵션은 숨김 전용 속성을 넣지 않는다", () => {
    const opts = createMainWindowOptions("/preload/index.cjs", false);
    expect(opts.show).toBe(false);
    expect(opts.focusable).toBeUndefined();
    expect(opts.paintWhenInitiallyHidden).toBeUndefined();
    expect(opts.webPreferences?.backgroundThrottling).toBeUndefined();
    expect(opts.webPreferences?.preload).toBe("/preload/index.cjs");
    expect(opts.webPreferences?.sandbox).toBe(true);
    expect(opts.webPreferences?.contextIsolation).toBe(true);
  });

  it("E2E 숨김 모드에서는 포커스를 뺏지 않고 숨긴 채 그리도록 설정한다", () => {
    const opts = createMainWindowOptions("/preload/index.cjs", true);
    expect(opts.show).toBe(false);
    expect(opts.focusable).toBe(false);
    expect(opts.paintWhenInitiallyHidden).toBe(true);
    expect(opts.webPreferences?.backgroundThrottling).toBe(false);
    expect(opts.webPreferences?.sandbox).toBe(true);
    expect(opts.webPreferences?.contextIsolation).toBe(true);
  });
});
