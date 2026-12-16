import { HotkeysProvider, useHotkey } from "@tanstack/react-hotkeys";
import { useId, type ReactNode } from "react";

/**
 * 대화상자의 단축키 범위. 안에서 등록한 단축키는 이 창이 떠 있는 동안만 산다.
 * - 창마다 범위가 따로라서, 창이 겹치면 맨 위 창만 Esc를 받는다 (아래 창은 잠시 쉰다).
 * - 앱 전체 단축키(`global`: 검색, 설정, 도움말 등)는 창이 떠 있어도 그대로 쓴다.
 * - 포커스가 범위 없는 다른 창(명령 팔레트 등)에 있으면 그 창의 Esc를 가로채지 않는다.
 * - 한글 조합 중의 Esc는 라이브러리가 건너뛴다.
 */
export function DialogHotkeys({ onEscape, children }: { onEscape: () => void; children: ReactNode }) {
  const scope = `dialog${useId()}`;
  return (
    <HotkeysProvider scope={scope} exclusive={{ allow: ["global"] }}>
      <div data-hotkey-scope={scope} className="contents">
        <EscapeHotkey onEscape={onEscape} />
        {children}
      </div>
    </HotkeysProvider>
  );
}

function EscapeHotkey({ onEscape }: { onEscape: () => void }) {
  useHotkey("Escape", () => onEscape(), {
    // 안쪽 메뉴·입력 칸이 Esc를 먼저 처리했으면 (preventDefault) 창은 그대로 둔다.
    ignoreDefaultPrevented: true,
    enabled: () => {
      const active = document.activeElement;
      // 포커스가 없거나, 범위가 있는 창 안이면 범위가 정한다 (겹치면 맨 위 창만 살아 있다).
      if (!active || active === document.body || active.closest("[data-hotkey-scope]")) return true;
      // 범위가 없는 다른 창·메뉴(명령 팔레트 등)에 포커스가 있으면 그쪽의 Esc다.
      return !active.closest("[role=dialog], [role=menu], [role=listbox], [role=search]");
    },
  });
  return null;
}
