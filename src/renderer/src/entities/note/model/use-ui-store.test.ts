// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import { useUiStore } from "./use-ui-store";

describe("useUiStore 타자기 조명 모드", () => {
  beforeEach(() => {
    localStorage.clear();
    useUiStore.setState({
      focusMode: false,
      typewriterLampMode: false,
      typewriterLampFont: true,
    });
  });

  it("타자기 조명 모드를 켜고 끌 때 localStorage에 저장한다", () => {
    useUiStore.getState().setTypewriterLampMode(true);
    expect(useUiStore.getState().typewriterLampMode).toBe(true);
    expect(localStorage.getItem("handy-writer:typewriter-lamp-mode")).toBe("1");

    useUiStore.getState().toggleTypewriterLampMode();
    expect(useUiStore.getState().typewriterLampMode).toBe(false);
    expect(localStorage.getItem("handy-writer:typewriter-lamp-mode")).toBe("0");
  });

  it("집중 모드와 타자기 조명 모드는 서로 배타적으로 전환된다", () => {
    useUiStore.getState().setFocusMode(true);
    expect(useUiStore.getState().focusMode).toBe(true);
    expect(useUiStore.getState().typewriterLampMode).toBe(false);

    useUiStore.getState().setTypewriterLampMode(true);
    expect(useUiStore.getState().typewriterLampMode).toBe(true);
    expect(useUiStore.getState().focusMode).toBe(false);

    useUiStore.getState().toggleFocusMode();
    expect(useUiStore.getState().focusMode).toBe(true);
    expect(useUiStore.getState().typewriterLampMode).toBe(false);
    expect(localStorage.getItem("handy-writer:typewriter-lamp-mode")).toBe("0");
  });

  it("타자기 서체 옵션은 독립적으로 전환되고 기억된다", () => {
    useUiStore.getState().toggleTypewriterLampFont();
    expect(useUiStore.getState().typewriterLampFont).toBe(false);
    expect(localStorage.getItem("handy-writer:typewriter-lamp-font")).toBe("0");

    useUiStore.getState().setTypewriterLampFont(true);
    expect(useUiStore.getState().typewriterLampFont).toBe(true);
    expect(localStorage.getItem("handy-writer:typewriter-lamp-font")).toBe("1");
  });
});
