/**
 * 펼친 선택창(select)에서 Esc를 누르면 목록만 닫는다.
 * 목록이 문서 안에 그려져서, 막지 않으면 같은 Esc에 바깥 대화상자까지 닫힌다. 목록을 닫는 것은 브라우저가 한다.
 */
export function keepEscapeInOpenSelect() {
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && document.querySelector("select:open")) event.stopImmediatePropagation();
    },
    { capture: true },
  );
}
