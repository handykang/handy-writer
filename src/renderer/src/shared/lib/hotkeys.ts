/**
 * 앱 단축키를 한곳에 모은다. 등록(`useHotkeys`)과 표시(`shortcutLabel`)가 같은 값을 쓴다.
 *
 * 표기는 TanStack Hotkeys 문법을 따른다.
 * - `Mod`는 맥에서 ⌘, 그 밖에서 Ctrl이다.
 * - `[BracketLeft]`처럼 대괄호로 쓰면 글자가 아니라 키 자리로 맞춘다. Alt를 누르면 글자가 바뀌는 키에 쓴다.
 * - 한글 자판처럼 라틴 글자가 아닌 자판에서는 라이브러리가 키 자리로 맞춰 준다.
 *
 * 에디터 안의 서식 단축키(TipTap 키맵)는 여기 두지 않는다.
 */
export const APP_HOTKEYS = {
  search: "Mod+K",
  searchAlt: "Mod+P",
  commands: "Mod+Shift+P",
  history: "Mod+Shift+H",
  commit: "Mod+S",
  reopenTab: "Mod+Shift+T",
  nextTab: "Control+Tab",
  prevTab: "Control+Shift+Tab",
  split: "Mod+\\",
  focusMode: "Mod+Shift+D",
  lampMode: "Mod+Shift+L",
  pastePlain: "Mod+Shift+V",
  sidebar: "Mod+Alt+[BracketLeft]",
  rightPanel: "Mod+Alt+[BracketRight]",
  settings: "Mod+,",
  shortcuts: "Mod+/",
  help: "F1",
} as const;

export type AppHotkeyId = keyof typeof APP_HOTKEYS;

/** Cmd/Ctrl+1 ~ 9: 그 순서의 탭 (9는 마지막 탭) */
export const TAB_INDEX_HOTKEYS = ["Mod+1", "Mod+2", "Mod+3", "Mod+4", "Mod+5", "Mod+6", "Mod+7", "Mod+8", "Mod+9"] as const;
