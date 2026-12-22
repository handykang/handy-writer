export interface PointerGate {
  /** 에디터 안에서 누른 포인터가 아직 눌려 있는가 (끌어서 고르는 중) */
  isDown: () => boolean;
  destroy: () => void;
}

/**
 * 에디터 안에서 포인터를 누른 동안을 추적한다. 끌어서 글자를 고르는 도중에는 선택이 계속 바뀌므로
 * 서식 막대를 띄우지 않고, 손을 뗀 뒤(onRelease)에 한 번만 띄우게 하려는 용도다.
 */
export function trackPointerSelection(dom: HTMLElement, onRelease: () => void): PointerGate {
  let down = false;
  const onDown = (event: PointerEvent) => {
    if (event.button === 0) down = true;
  };
  const onUp = () => {
    if (!down) return;
    down = false;
    // 브라우저가 마지막 선택 위치를 반영한 다음에 알린다.
    setTimeout(onRelease, 0);
  };
  dom.addEventListener("pointerdown", onDown, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onUp, true);
  return {
    isDown: () => down,
    destroy: () => {
      dom.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
    },
  };
}
