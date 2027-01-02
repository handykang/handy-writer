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
import { useAppHotkeys } from "../model/use-app-hotkeys";
import { APP_HOTKEYS } from "@/shared/lib/hotkeys";
import { lazyView } from "@/shared/lib/lazy-view";
import { useSoundSettings } from "@/shared/lib/sound-settings";
import { typewriterToggleSound } from "@/shared/lib/sounds/typewriter";
import { unlockAudioContext } from "@/shared/lib/typewriter-sound";
import { shortcutLabel } from "@/shared/lib/shortcut";
import { LogPanel } from "@/features/log/ui/log-panel";
import { NoteEditor } from "@/features/editor/ui/note-editor";
import { RevisionView } from "@/features/ai/ui/revision-view";
import { Sidebar } from "@/features/note-list/ui/sidebar";
import { OutlinePanel } from "@/features/outline/ui/outline-panel";
import { TemplateDialogs } from "@/features/templates/ui/template-dialogs";
import { CommandPalette } from "@/features/search/ui/command-palette";
import { Button } from "@/shared/ui/button";

import { TabBar } from "@/features/note-tabs/ui/tab-bar";

import { EditorArea } from "./editor-area";
import { buildCommands } from "../model/commands";
import { OnboardingDialog, wasOnboarded } from "./onboarding-dialog";
import { RightPanel } from "./right-panel";

// 자주 열지 않는 화면은 열 때 불러온다.
const DraftDialog = lazyView(() => import("@/features/draft/ui/draft-dialog").then((m) => m.DraftDialog));
const ExtractDialog = lazyView(() => import("@/features/editor/ui/extract-dialog").then((m) => m.ExtractDialog));
const StyleSettings = lazyView(() => import("@/features/editor/ui/style-settings").then((m) => m.StyleSettings));
const HistoryView = lazyView(() => import("@/features/history/ui/history-view").then((m) => m.HistoryView));
const GraphView = lazyView(() => import("@/features/graph/ui/graph-view").then((m) => m.GraphView));
const ManuscriptDialog = lazyView(() => import("@/features/manuscript/ui/manuscript-dialog").then((m) => m.ManuscriptDialog));
const HelpDialog = lazyView(() => import("./help-dialog").then((m) => m.HelpDialog));
const SettingsDialog = lazyView(() => import("./settings-dialog").then((m) => m.SettingsDialog));
const ShortcutsDialog = lazyView(() => import("./shortcuts-dialog").then((m) => m.ShortcutsDialog));

/** 이보다 좁은 창에서는 오른쪽 패널을 저절로 접는다 */
const NARROW_WINDOW = 1000;

function WelcomeScreen() {
  const t = useT();
  const chooseFolder = useWorkspaceStore((state) => state.chooseFolder);
  const useDefaultFolder = useWorkspaceStore((state) => state.useDefaultFolder);
  const missingRoot = useWorkspaceStore((state) => state.missingRoot);

  return (
    <div className="flex h-screen flex-col items-center justify-center gap-6 px-6 text-center">
      <PenLine className="size-10 text-muted-foreground" />
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">Handy Writer</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          {t("글은 작업 폴더에 마크다운(.md) 파일로 저장돼요. Obsidian 볼트나 git 저장소 폴더를 그대로 선택해도 돼요.")}
        </p>
      </div>
      {missingRoot && (
        <div role="alert" className="max-w-md rounded-lg border bg-muted/50 px-4 py-3 text-sm">
          <p>{t("지난번에 쓰던 작업 폴더를 찾지 못했어요. 옮겼다면 다시 고르고, 외장 디스크에 있다면 연결한 뒤 앱을 다시 켜 주세요.")}</p>
          <p className="mt-1 break-all text-muted-foreground">{missingRoot}</p>
        </div>
      )}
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

  // 앱 단축키 (탭·창·검색·집중 모드 등). 정의는 shared/lib/hotkeys.ts
  useAppHotkeys();

  // Cmd/Ctrl+W는 기본 메뉴가 창을 닫지 않도록 메인 프로세스가 가로채서 보내 준다.
  useEffect(() => {
    // 창을 닫기 전에 저장할 것을 모두 쓰고, 그래도 못 쓴 글을 메인 프로세스에 알린다.
    const offBeforeClose = api.app.onBeforeClose(() => {
      void flushAll().then(() => api.app.closeReady(unsavedPaths()));
    });
    const offClose = api.onCloseTab(() => {
      const { activePath, closeTab } = useWorkspaceStore.getState();
      if (activePath && !useUiStore.getState().historyTarget) void closeTab(activePath);
    });
    return () => {
      offClose();
      offBeforeClose();
    };
  }, []);

  // 명령 팔레트와 단축키 안내가 쓰는 명령을 등록한다.
  useEffect(() => useCommandStore.getState().setCommands(buildCommands()), []);

  // 집중 모드: 켜면 안내를 한 번 띄운다. (Esc로 나가는 것은 useAppHotkeys)
  useEffect(() => {
    if (!focusMode) return;
    toast(translateNow("집중 모드예요. Esc 또는 {shortcut}로 나가요.", { shortcut: shortcutLabel(APP_HOTKEYS.focusMode) }), { id: "focus-mode", duration: 2500 });
  }, [focusMode]);

  // 타자기 조명 모드: 켜면 안내를 한 번 띄운다. (Esc로 나가는 것은 useAppHotkeys)
  useEffect(() => {
    if (!lampMode) return;
    toast(translateNow("타자기 조명 모드예요. Esc 또는 {shortcut}로 나가요.", { shortcut: shortcutLabel(APP_HOTKEYS.lampMode) }), { id: "typewriter-lamp-mode", duration: 2500 });
  }, [lampMode]);

  // 창이 좁으면 오른쪽 패널을 저절로 접고, 다시 넓어지면 펼친다.
  useEffect(() => {
    const onResize = () => useUiStore.getState().setNarrow(window.innerWidth < NARROW_WINDOW);
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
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
            title={t("집중 모드 끄기 (Esc 또는 {shortcut})", { shortcut: shortcutLabel(APP_HOTKEYS.focusMode) })}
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
        title={t("사이드바 열기 ({shortcut})", { shortcut: shortcutLabel(APP_HOTKEYS.sidebar) })}
        onClick={() => useUiStore.getState().toggleSidebar()}
        className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <PanelLeft className="size-4" />
      </button>
      <button
        type="button"
        aria-label={t("설정")}
        title={t("설정 ({shortcut})", { shortcut: shortcutLabel(APP_HOTKEYS.settings) })}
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
