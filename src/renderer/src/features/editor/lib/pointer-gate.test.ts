// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { trackPointerSelection } from "./pointer-gate";

const fire = (target: EventTarget, type: string, init: PointerEventInit = {}) => target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, ...init }));

describe("trackPointerSelection", () => {
  afterEach(() => vi.useRealTimers());

  it("에디터에서 누르고 있는 동안만 isDown이고, 떼면 한 번 알린다", () => {
    vi.useFakeTimers();
    const dom = document.createElement("div");
    document.body.append(dom);
    const onRelease = vi.fn();
    const gate = trackPointerSelection(dom, onRelease);

    expect(gate.isDown()).toBe(false);
    fire(dom, "pointerdown");
    expect(gate.isDown()).toBe(true);
    fire(window, "pointerup");
    expect(gate.isDown()).toBe(false);
    expect(onRelease).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(onRelease).toHaveBeenCalledTimes(1);

    fire(window, "pointerup");
    vi.runAllTimers();
    expect(onRelease).toHaveBeenCalledTimes(1);
    gate.destroy();
  });

  it("에디터 밖에서 누른 것이나 오른쪽 버튼은 무시한다", () => {
    vi.useFakeTimers();
    const dom = document.createElement("div");
    const outside = document.createElement("div");
    document.body.append(dom, outside);
    const onRelease = vi.fn();
    const gate = trackPointerSelection(dom, onRelease);

    fire(outside, "pointerdown");
    expect(gate.isDown()).toBe(false);
    fire(dom, "pointerdown", { button: 2 });
    expect(gate.isDown()).toBe(false);
    fire(window, "pointerup");
    vi.runAllTimers();
    expect(onRelease).not.toHaveBeenCalled();
    gate.destroy();
  });

  it("destroy 뒤에는 반응하지 않는다", () => {
    const dom = document.createElement("div");
    const gate = trackPointerSelection(dom, () => {});
    gate.destroy();
    fire(dom, "pointerdown");
    expect(gate.isDown()).toBe(false);
  });
});
