import { Download, FilePlus2, FolderOpen, Minimize2, PanelLeft, PenLine, Settings, Sparkles, Type, Volume2, VolumeX } from "lucide-react";
import { useEffect } from "react";
import { toast } from "sonner";

import { t as translateNow, useT } from "@/shared/i18n/locale-store";
import { useCommandStore } from "@/entities/command/model/use-command-store";
import { useSpellStore } from "@/entities/note/model/use-spell-store";
import { useUiStore } from "@/entities/note/model/use-ui-store";
import { useWorkspaceStore } from "@/entities/note/model/use-workspace-store";
import { useLogStore } from "@/entities/log/model/use-log-store";
import { api } from "@/shared/api/handy-api";
import { flushAll, unsavedPaths } from "@/shared/lib/pending-saves";
import { useSoundSettings } from "@/shared/lib/sound-settings";
import { typewriterToggleSound } from "@/shared/lib/sounds/typewriter";
import { unlockAudioContext } from "@/shared/lib/typewriter-sound";
import { saveAndCommit } from "../model/save-commit";
import { shortcutLabel } from "@/shared/lib/shortcut";
import { DraftDialog } from "@/features/draft/ui/draft-dialog";
import { LogPanel } from "@/features/log/ui/log-panel";
import { NoteEditor } from "@/features/editor/ui/note-editor";
import { ExtractDialog } from "@/features/editor/ui/extract-dialog";
import { StyleSettings } from "@/features/editor/ui/style-settings";
import { HistoryView } from "@/features/history/ui/history-view";
import { RevisionView } from "@/features/ai/ui/revision-view";
import { GraphView } from "@/features/graph/ui/graph-view";
import { Sidebar } from "@/features/note-list/ui/sidebar";
import { OutlinePanel } from "@/features/outline/ui/outline-panel";
import { TemplateDialogs } from "@/features/templates/ui/template-dialogs";
import { CommandPalette } from "@/features/search/ui/command-palette";
import { Button } from "@/shared/ui/button";

import { TabBar, toggleSplit } from "@/features/note-tabs/ui/tab-bar";

import { EditorArea } from "./editor-area";
import { buildCommands } from "../model/commands";
import { OnboardingDialog, wasOnboarded } from "./onboarding-dialog";
import { ManuscriptDialog } from "@/features/manuscript/ui/manuscript-dialog";
import { RightPanel } from "./right-panel";
import { HelpDialog } from "./help-dialog";
import { SettingsDialog } from "./settings-dialog";
import { ShortcutsDialog } from "./shortcuts-dialog";

/** 글을 붙여넣을 수 있는 자리인지 (입력 칸이나 에디터) */
function isEditable(el: Element | null) {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);
}

/** 이보다 좁은 창에서는 오른쪽 패널을 저절로 접는다 */
const NARROW_WINDOW = 1000;

function WelcomeScreen() {
  const t = useT();
  const chooseFolder = useWorkspaceStore((state) => state.chooseFolder);
  const useDefaultFolder = useWorkspaceStore((state) => state.useDefaultFolder);

  return (
    <div className="flex h-screen flex-col items-center justify-center gap-6 px-6 text-center">
      <PenLine className="size-10 text-muted-foreground" />
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">Handy Writer</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          {t("글은 작업 폴더에 마크다운(.md) 파일로 저장돼요. Obsidian 볼트나 git 저장소 폴더를 그대로 선택해도 돼요.")}
        </p>
      </div>
      <div className="flex gap-2">
        <Button onClick={() => void chooseFolder()}>
          <FolderOpen /> {t("작업 폴더 선택")}
        </Button>
        <Button variant="outline" onClick={() => void useDefaultFolder()}>
          {t("문서/HandyWriter 사용")}
        </Button>
      </div>
    </div>
  );
}

function EmptyEditor() {
  const t = useT();
  const createNote = useWorkspaceStore((state) => state.createNote);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-muted-foreground">
      <p className="text-sm">{t("왼쪽에서 글을 고르거나 새 글을 만들어 보세요.")}</p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => void createNote()}>
          <FilePlus2 /> {t("새 글")}
        </Button>
        <Button variant="outline" size="sm" onClick={() => useUiStore.getState().setDraftOpen(true)}>
          <Sparkles /> {t("AI로 초안 만들기")}
        </Button>
        <Button variant="outline" size="sm" onClick={() => useUiStore.getState().setExtract({ mode: "new" })}>
          <Download /> {t("링크에서 가져오기")}
        </Button>
      </div>
    </div>
  );
}

export function AppShell() {
  const t = useT();
  const ready = useWorkspaceStore((state) => state.ready);
  const root = useWorkspaceStore((state) => state.root);
  const activePath = useWorkspaceStore((state) => state.activePath);
  const view = useUiStore((state) => state.view);
  const rightPanelOpen = useUiStore((state) => state.rightPanelOpen);
  const outlineOpen = useUiStore((state) => state.outlineOpen);
  const draftOpen = useUiStore((state) => state.draftOpen);
  const historyTarget = useUiStore((state) => state.historyTarget);
  const extract = useUiStore((state) => state.extract);
  const settingsOpen = useUiStore((state) => state.settingsOpen);
  const shortcutsOpen = useUiStore((state) => state.shortcutsOpen);
  const styleSettingsOpen = useUiStore((state) => state.styleSettingsOpen);
  const onboardingOpen = useUiStore((state) => state.onboardingOpen);
  const manuscriptFolder = useUiStore((state) => state.manuscriptFolder);
  const helpOpen = useUiStore((state) => state.helpOpen);
  const focusMode = useUiStore((state) => state.focusMode && state.view === "editor");
  const lampMode = useUiStore((state) => state.typewriterLampMode && state.view === "editor" && Boolean(activePath));
  const immersive = focusMode || lampMode;
  const sidebarOpen = useUiStore((state) => state.sidebarOpen);
  const logOpen = useLogStore((state) => state.open);
  const activeName = useWorkspaceStore((state) => state.notes.find((note) => note.path === state.activePath)?.name);

  // Cmd/Ctrl+Shift+H로 지금 글의 변경 기록을 연다.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey || event.key.toLowerCase() !== "h") return;
      const { activePath, splitPaths, notes } = useWorkspaceStore.getState();
      // 분할 화면이면 마지막으로 만진 쪽 글의 기록을 연다.
      const focused = useUiStore.getState().focusedPane;
      const target = splitPaths.includes(focused) ? focused : activePath;
      const note = notes.find((n) => n.path === target);
      if (!note) return;
      event.preventDefault();
      useUiStore.getState().setHistoryTarget({ path: note.path, name: note.name });
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // 탭 단축키: Ctrl+Tab(Shift면 거꾸로) 다음 탭, Cmd/Ctrl+1~9 그 순서의 탭(9는 마지막), Cmd/Ctrl+\ 분할 화면.
  // Cmd/Ctrl+W는 기본 메뉴가 창을 닫지 않도록 메인 프로세스가 가로채서 보내 준다.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!useWorkspaceStore.getState().root || useUiStore.getState().historyTarget) return;
      const ws = useWorkspaceStore.getState();
      if (event.ctrlKey && !event.altKey && event.key === "Tab") {
        event.preventDefault();
        void ws.cycleTab(event.shiftKey ? -1 : 1);
        return;
      }
      // Cmd/Ctrl+Alt+[ 왼쪽 사이드바, Cmd/Ctrl+Alt+] 오른쪽 패널 접기·펴기 (Alt를 누르면 글자가 바뀌어서 키 자리로 본다)
      if ((event.metaKey || event.ctrlKey) && event.altKey && !event.shiftKey && (event.code === "BracketLeft" || event.code === "BracketRight")) {
        event.preventDefault();
        if (event.code === "BracketLeft") useUiStore.getState().toggleSidebar();
        else useUiStore.getState().toggleRightPanel();
        return;
      }
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() === "s") {
        // 저장은 늘 저절로 된다. Cmd/Ctrl+S는 지금 글을 커밋해 '여기까지'를 기록에 남긴다.
        event.preventDefault();
        void saveAndCommit();
      } else if (event.key === "\\") {
        event.preventDefault();
        toggleSplit();
      } else if (/^[1-9]$/.test(event.key) && ws.tabs.length > 0) {
        event.preventDefault();
        const index = event.key === "9" ? ws.tabs.length - 1 : Number(event.key) - 1;
        const path = ws.tabs[index];
        if (path) void ws.openNote(path);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    // 창을 닫기 전에 저장할 것을 모두 쓰고, 그래도 못 쓴 글을 메인 프로세스에 알린다.
    const offBeforeClose = api.app.onBeforeClose(() => {
      void flushAll().then(() => api.app.closeReady(unsavedPaths()));
    });
    const offClose = api.onCloseTab(() => {
      const { activePath, closeTab } = useWorkspaceStore.getState();
      if (activePath && !useUiStore.getState().historyTarget) void closeTab(activePath);
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      offClose();
      offBeforeClose();
    };
  }, []);

  // 명령 팔레트와 단축키 안내가 쓰는 명령을 등록한다.
  useEffect(() => useCommandStore.getState().setCommands(buildCommands()), []);

  // 앱 단축키: Cmd/Ctrl+/ 단축키 안내, Cmd/Ctrl+, 설정, Cmd/Ctrl+Shift+P 명령, Cmd/Ctrl+Shift+T 닫은 탭 다시 열기
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || !useWorkspaceStore.getState().root) return;
      const key = event.key.toLowerCase();
      const ui = useUiStore.getState();
      let handled = true;
      if (!event.shiftKey && key === "/") ui.setShortcutsOpen(!ui.shortcutsOpen);
      else if (!event.shiftKey && key === ",") ui.setSettingsOpen(true);
      else if (event.shiftKey && key === "p") ui.setPaletteOpen(true, ">");
      else if (event.shiftKey && key === "t") void useWorkspaceStore.getState().reopenClosedTab();
      else if (event.shiftKey && key === "v" && isEditable(document.activeElement)) void api.app.pasteAsPlainText();
      else if (event.shiftKey && key === "d" && useWorkspaceStore.getState().activePath) ui.toggleFocusMode();
      else if (event.shiftKey && key === "l" && useWorkspaceStore.getState().activePath) {
        unlockAudioContext();
        ui.toggleTypewriterLampMode();
      }
      else handled = false;
      if (handled) event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // 집중 모드: 켜면 안내를 한 번 띄우고, 열린 창이 없을 때 Esc로 나간다.
  useEffect(() => {
    if (!focusMode) return;
    toast(translateNow("집중 모드예요. Esc 또는 {shortcut}로 나가요.", { shortcut: shortcutLabel("Mod+Shift+D") }), { id: "focus-mode", duration: 2500 });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      // 찾기 창·메뉴·대화상자가 열려 있으면 그쪽의 Esc가 먼저다. 그 창이 이 키로 닫히기 전에(캡처 단계) 봐야
      // 닫힌 뒤에 보고 집중 모드까지 꺼 버리지 않는다.
      if (document.querySelector("[role=dialog], [role=menu], [role=search], [role=listbox]")) return;
      useUiStore.getState().setFocusMode(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [focusMode]);

  // 타자기 조명 모드: 켜면 안내를 한 번 띄우고, 열린 창이 없을 때 Esc로 나간다.
  useEffect(() => {
    if (!lampMode) return;
    toast(translateNow("타자기 조명 모드예요. Esc 또는 {shortcut}로 나가요.", { shortcut: shortcutLabel("Mod+Shift+L") }), { id: "typewriter-lamp-mode", duration: 2500 });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      if (document.querySelector("[role=dialog], [role=menu], [role=search], [role=listbox]")) return;
      useUiStore.getState().setTypewriterLampMode(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [lampMode]);

  // F1: 도움말 (다른 창이 열려 있어도 열 수 있게 캡처 단계에서 받는다)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "F1" || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || !useWorkspaceStore.getState().root) return;
      event.preventDefault();
      const ui = useUiStore.getState();
      ui.setHelpOpen(!ui.helpOpen);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // 창이 좁으면 오른쪽 패널을 저절로 접고, 다시 넓어지면 펼친다.
  useEffect(() => {
    const onResize = () => useUiStore.getState().setNarrow(window.innerWidth < NARROW_WINDOW);
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Cmd/Ctrl+K 또는 Cmd/Ctrl+P로 글 검색을 연다. 에디터가 먼저 키를 가져가지 못하게 캡처 단계에서 받는다.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== "k" && event.key.toLowerCase() !== "p") return;
      event.preventDefault();
      const { paletteOpen, setPaletteOpen } = useUiStore.getState();
      if (useWorkspaceStore.getState().root) setPaletteOpen(!paletteOpen);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // 작업 폴더마다 내 표기 사전(.handy-writer/style.md)을 읽는다. 처음 실행이면 시작 안내를 띄운다.
  useEffect(() => {
    if (!root) return;
    void useSpellStore.getState().loadDictionary();
    if (!wasOnboarded()) useUiStore.getState().setOnboardingOpen(true);
  }, [root]);

  if (!ready) return null;
  if (!root) return <WelcomeScreen />;

  return (
    <div className="flex h-screen">
      {!immersive && (sidebarOpen ? <Sidebar /> : <SidebarRail />)}
      <main className="relative flex min-w-0 flex-1 flex-col">
        {focusMode && (
          <button
            type="button"
            aria-label={t("집중 모드 끄기")}
            title={t("집중 모드 끄기 (Esc 또는 {shortcut})", { shortcut: shortcutLabel("Mod+Shift+D") })}
            onClick={() => useUiStore.getState().setFocusMode(false)}
            className="absolute top-3 right-4 z-30 flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground opacity-25 transition-opacity hover:bg-accent hover:opacity-100 focus-visible:opacity-100"
          >
            <Minimize2 className="size-3.5" /> {t("집중 모드 끄기")}
          </button>
        )}
        {lampMode && <TypewriterLampControls />}
        {view === "graph" ? (
          <GraphView />
        ) : (
          <>
            {!immersive && <TabBar />}
            <EditorArea
              main={
                <>
                  {outlineOpen && !immersive && activePath && <OutlinePanel />}
                  {activePath && activeName !== undefined ? <NoteEditor key={activePath} path={activePath} name={activeName} /> : <EmptyEditor />}
                </>
              }
            />
          </>
        )}
        {logOpen && <LogPanel />}
      </main>
      {view === "editor" && rightPanelOpen && !immersive && <RightPanel />}
      <CommandPalette />
      <TemplateDialogs />
      {draftOpen && <DraftDialog />}
      {extract && <ExtractDialog mode={extract.mode} />}
      {settingsOpen && <SettingsDialog />}
      {shortcutsOpen && <ShortcutsDialog />}
      {styleSettingsOpen && <StyleSettings onClose={() => useUiStore.getState().setStyleSettingsOpen(false)} />}
      {onboardingOpen && <OnboardingDialog />}
      {helpOpen && <HelpDialog />}
      {manuscriptFolder !== null && <ManuscriptDialog key={manuscriptFolder} folder={manuscriptFolder} />}
      <RevisionView />
      {historyTarget && <HistoryView key={historyTarget.path} path={historyTarget.path} name={historyTarget.name} />}
    </div>
  );
}

/** 사이드바를 접었을 때 왼쪽에 남는 좁은 줄. 누르면 다시 펼친다. */
function SidebarRail() {
  const t = useT();
  return (
    <div className="flex h-full w-10 shrink-0 flex-col items-center border-r bg-muted/40 py-3">
      <button
        type="button"
        aria-label={t("사이드바 열기")}
        title={t("사이드바 열기 ({shortcut})", { shortcut: shortcutLabel("Mod+Alt+[") })}
        onClick={() => useUiStore.getState().toggleSidebar()}
        className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <PanelLeft className="size-4" />
      </button>
      <button
        type="button"
        aria-label={t("설정")}
        title={t("설정 ({shortcut})", { shortcut: shortcutLabel("Mod+,") })}
        onClick={() => useUiStore.getState().setSettingsOpen(true)}
        className="mt-auto flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <Settings className="size-4" />
      </button>
    </div>
  );
}

/** 타자기 조명 모드 우상단 플로팅 컨트롤: 타자기 서체 · 소리 · 나가기 */
function TypewriterLampControls() {
  const t = useT();
  const lampFont = useUiStore((s) => s.typewriterLampFont);
  const lampTyping = useSoundSettings((s) => s.lampTyping);

  const toggleSound = () => {
    const next = !lampTyping;
    useSoundSettings.getState().setLampTyping(next);
    if (next && unlockAudioContext()) {
      try {
        typewriterToggleSound.play({ volume: 0.55 });
      } catch {
        // 오디오 오류는 조용히 무시한다.
      }
    }
  };

  return (
    <div
      role="toolbar"
      aria-label={t("타자기 조명 모드")}
      className="absolute top-3 right-4 z-30 flex items-center gap-0.5 rounded-full bg-background/60 p-1 text-foreground/80 shadow-[0_2px_12px_rgb(0_0_0/0.12),inset_0_0_0_1px_rgb(128_128_128/0.2)] backdrop-blur-md opacity-60 transition-[opacity,background-color] duration-200 focus-within:bg-background/85 focus-within:opacity-100 hover:bg-background/85 hover:opacity-100 dark:bg-white/8 dark:text-amber-50/85 dark:shadow-[0_2px_12px_rgb(0_0_0/0.35),inset_0_0_0_1px_rgb(255_255_255/0.14)] dark:hover:bg-white/14"
    >
      <button
        type="button"
        aria-label={t("타자기 서체")}
        aria-pressed={lampFont}
        title={lampFont ? t("기본 서체로 바꾸기") : t("타자기 서체로 바꾸기")}
        onClick={() => useUiStore.getState().toggleTypewriterLampFont()}
        className={
          lampFont
            ? "flex size-7 items-center justify-center rounded-full bg-amber-500/20 text-amber-800 transition-transform active:scale-[0.96] dark:bg-amber-400/20 dark:text-amber-200"
            : "flex size-7 items-center justify-center rounded-full text-foreground/65 transition-transform hover:bg-accent/70 hover:text-foreground active:scale-[0.96]"
        }
      >
        <Type className="size-3.5" />
      </button>
      <button
        type="button"
        aria-label={t("타자기 소리")}
        aria-pressed={lampTyping}
        title={lampTyping ? t("타자기 소리 끄기") : t("타자기 소리 켜기")}
        onClick={toggleSound}
        className={
          lampTyping
            ? "flex size-7 items-center justify-center rounded-full bg-amber-500/20 text-amber-800 transition-transform active:scale-[0.96] dark:bg-amber-400/20 dark:text-amber-200"
            : "flex size-7 items-center justify-center rounded-full text-foreground/65 transition-transform hover:bg-accent/70 hover:text-foreground active:scale-[0.96]"
        }
      >
        {lampTyping ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />}
      </button>
      <span aria-hidden className="mx-0.5 h-3.5 w-px bg-border/80" />
      <button
        type="button"
        aria-label={t("타자기 조명 모드 끄기")}
        title={t("타자기 조명 모드 끄기 (Esc 또는 {shortcut})", { shortcut: shortcutLabel("Mod+Shift+L") })}
        onClick={() => useUiStore.getState().setTypewriterLampMode(false)}
        className="flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-foreground/80 transition-transform hover:bg-accent/70 hover:text-foreground active:scale-[0.96]"
      >
        <Minimize2 className="size-3.5" /> {t("나가기")}
      </button>
    </div>
  );
}
