import { useHotkeys, type UseHotkeyCommonOptions, type UseHotkeyDefinition } from "@tanstack/react-hotkeys";

import { useUiStore } from "@/entities/note/model/use-ui-store";
import { useWorkspaceStore } from "@/entities/note/model/use-workspace-store";
import { toggleSplit } from "@/features/note-tabs/ui/tab-bar";
import { api } from "@/shared/api/handy-api";
import { APP_HOTKEYS, TAB_INDEX_HOTKEYS } from "@/shared/lib/hotkeys";
import { unlockAudioContext } from "@/shared/lib/typewriter-sound";

import { saveAndCommit } from "./save-commit";

const ui = () => useUiStore.getState();
const ws = () => useWorkspaceStore.getState();

/** 작업 폴더가 열려 있을 때만 */
const hasRoot = () => ws().root !== null;
/** 변경 기록 화면이 덮고 있지 않을 때만 (탭·패널 단축키) */
const tabsFree = () => hasRoot() && !ui().historyTarget;

/** 글을 붙여넣을 수 있는 자리인지 (입력 칸이나 에디터) */
function isEditable(el: Element | null) {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);
}

/** 변경 기록을 열 글: 분할 화면이면 마지막으로 만진 쪽 */
function historyNote() {
  const { activePath, splitPaths, notes } = ws();
  const focused = ui().focusedPane;
  const target = splitPaths.includes(focused) ? focused : activePath;
  return notes.find((note) => note.path === target);
}

/** 찾기 창·메뉴·대화상자가 열려 있으면 그쪽의 Esc가 먼저다 */
const overlayOpen = () => document.querySelector("[role=dialog], [role=menu], [role=search], [role=listbox]") !== null;

/** 집중 모드가 화면에 켜져 있는지 */
const focusOn = () => ui().focusMode && ui().view === "editor";
/** 타자기 조명 모드가 화면에 켜져 있는지 (app-shell의 lampMode와 같은 조건) */
const lampOn = () => ui().typewriterLampMode && ui().view === "editor" && ws().activePath !== null;

const togglePalette = () => ui().setPaletteOpen(!ui().paletteOpen);

/**
 * 앱 전체 단축키. 함수는 누를 때마다 스토어를 읽으므로 목록은 한 번만 만든다.
 * `enabled`가 거짓이면 키를 건드리지 않고 그대로 흘려보낸다 (예전처럼 조건이 맞을 때만 기본 동작을 막는다).
 */
const HOTKEYS: UseHotkeyDefinition[] = [
  // 글 검색, 명령
  { hotkey: APP_HOTKEYS.search, callback: togglePalette, options: { enabled: hasRoot } },
  { hotkey: APP_HOTKEYS.searchAlt, callback: togglePalette, options: { enabled: hasRoot } },
  { hotkey: APP_HOTKEYS.commands, callback: () => ui().setPaletteOpen(true, ">"), options: { enabled: hasRoot } },
  // 지금 글의 변경 기록
  {
    hotkey: APP_HOTKEYS.history,
    callback: () => {
      const note = historyNote();
      if (note) ui().setHistoryTarget({ path: note.path, name: note.name });
    },
    options: { enabled: () => historyNote() !== undefined },
  },
  // 저장은 늘 저절로 된다. Cmd/Ctrl+S는 지금 글을 커밋해 '여기까지'를 기록에 남긴다.
  { hotkey: APP_HOTKEYS.commit, callback: () => void saveAndCommit(), options: { enabled: tabsFree } },
  // 탭: Ctrl+Tab(Shift면 거꾸로), Cmd/Ctrl+\ 분할 화면, Cmd/Ctrl+1~9 그 순서의 탭(9는 마지막)
  { hotkey: APP_HOTKEYS.nextTab, callback: () => void ws().cycleTab(1), options: { enabled: tabsFree } },
  { hotkey: APP_HOTKEYS.prevTab, callback: () => void ws().cycleTab(-1), options: { enabled: tabsFree } },
  { hotkey: APP_HOTKEYS.split, callback: () => toggleSplit(), options: { enabled: tabsFree } },
  ...TAB_INDEX_HOTKEYS.map(
    (hotkey, i): UseHotkeyDefinition => ({
      hotkey,
      callback: () => {
        const { tabs, openNote } = ws();
        const path = tabs[i === 8 ? tabs.length - 1 : i];
        if (path) void openNote(path);
      },
      options: { enabled: () => tabsFree() && ws().tabs.length > 0 },
    }),
  ),
  // 왼쪽 사이드바, 오른쪽 패널 (Alt를 누르면 글자가 바뀌어서 키 자리로 본다)
  { hotkey: APP_HOTKEYS.sidebar, callback: () => ui().toggleSidebar(), options: { enabled: tabsFree } },
  { hotkey: APP_HOTKEYS.rightPanel, callback: () => ui().toggleRightPanel(), options: { enabled: tabsFree } },
  // 앱 창들
  { hotkey: APP_HOTKEYS.shortcuts, callback: () => ui().setShortcutsOpen(!ui().shortcutsOpen), options: { enabled: hasRoot } },
  { hotkey: APP_HOTKEYS.settings, callback: () => ui().setSettingsOpen(true), options: { enabled: hasRoot } },
  { hotkey: APP_HOTKEYS.help, callback: () => ui().setHelpOpen(!ui().helpOpen), options: { enabled: hasRoot } },
  { hotkey: APP_HOTKEYS.reopenTab, callback: () => void ws().reopenClosedTab(), options: { enabled: hasRoot } },
  { hotkey: APP_HOTKEYS.pastePlain, callback: () => void api.app.pasteAsPlainText(), options: { enabled: () => hasRoot() && isEditable(document.activeElement) } },
  { hotkey: APP_HOTKEYS.focusMode, callback: () => ui().toggleFocusMode(), options: { enabled: () => hasRoot() && ws().activePath !== null } },
  {
    hotkey: APP_HOTKEYS.lampMode,
    callback: () => (unlockAudioContext(), ui().toggleTypewriterLampMode()),
    options: { enabled: () => hasRoot() && ws().activePath !== null },
  },
  // 집중 모드·타자기 조명 모드에서 Esc로 나간다. 다른 창이 그 Esc로 닫히기 전에(캡처 단계) 봐야 닫힌 뒤에 모드까지 꺼 버리지 않는다.
  {
    hotkey: "Escape",
    callback: () => {
      if (focusOn()) ui().setFocusMode(false);
      if (lampOn()) ui().setTypewriterLampMode(false);
    },
    options: { enabled: () => (focusOn() || lampOn()) && !overlayOpen(), preventDefault: false },
  },
];

/**
 * 창(window)의 캡처 단계에서 받아 에디터(ProseMirror)가 키를 먼저 가져가지 못하게 한다.
 * 다른 곳의 키 처리를 막지 않도록 전파는 멈추지 않는다.
 */
const COMMON: UseHotkeyCommonOptions = { target: window, capture: true, stopPropagation: false };

export function useAppHotkeys() {
  useHotkeys(HOTKEYS, COMMON);
}
