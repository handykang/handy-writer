/**
 * 대화상자가 뜰 때 한 번만 포커스를 준다. `ref={focusOnMount}`로 쓴다.
 * `ref={(el) => el?.focus()}`처럼 그 자리에서 만든 함수는 다시 그릴 때마다 불려서, 안에서 쓰던 컨트롤의 포커스를 빼앗는다.
 */
export function focusOnMount(element: HTMLElement | null) {
  element?.focus({ preventScroll: true });
}
