import { Extension, type Editor, type Range } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion from "@tiptap/suggestion";
import {
  Code2,
  Download,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Info,
  LayoutTemplate,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Superscript,
  Table2,
} from "lucide-react";

import { attachFromDialog } from "@/entities/note/model/attach-files";
import { useUiStore } from "@/entities/note/model/use-ui-store";
import { useTemplateDialogStore } from "@/entities/template/model/use-template-dialog-store";
import { useTemplateStore } from "@/entities/template/model/use-template-store";
import { t } from "@/shared/i18n/locale-store";

import { choseongOf, fuzzyMatch } from "./fuzzy-rank";
import { createSuggestionRender, type SuggestionItem } from "./suggestion-render";

type Run = (editor: Editor, range: Range) => void;

interface SlashEntry {
  title: string;
  description: string;
  keywords: string[];
  /** true면 제목·설명이 사용자가 쓴 글자라 번역하지 않는다 (템플릿 이름 등) */
  literal?: boolean;
  icon: SuggestionItem<Run>["icon"];
  run: Run;
}

const ENTRIES: SlashEntry[] = [
  {
    title: "텍스트",
    description: "일반 문단",
    keywords: ["text", "paragraph", "문단", "본문"],
    icon: <Pilcrow className="size-4" />,
    run: (editor, range) => editor.chain().focus().deleteRange(range).setParagraph().run(),
  },
  {
    title: "제목 1",
    description: "큰 제목",
    keywords: ["h1", "heading", "title", "제목"],
    icon: <Heading1 className="size-4" />,
    run: (editor, range) => editor.chain().focus().deleteRange(range).setNode("heading", { level: 1 }).run(),
  },
  {
    title: "제목 2",
    description: "중간 제목",
    keywords: ["h2", "heading", "title", "제목"],
    icon: <Heading2 className="size-4" />,
    run: (editor, range) => editor.chain().focus().deleteRange(range).setNode("heading", { level: 2 }).run(),
  },
  {
    title: "제목 3",
    description: "작은 제목",
    keywords: ["h3", "heading", "title", "제목"],
    icon: <Heading3 className="size-4" />,
    run: (editor, range) => editor.chain().focus().deleteRange(range).setNode("heading", { level: 3 }).run(),
  },
  {
    title: "글머리 기호 목록",
    description: "순서 없는 목록",
    keywords: ["bullet", "list", "ul", "목록", "리스트"],
    icon: <List className="size-4" />,
    run: (editor, range) => editor.chain().focus().deleteRange(range).toggleBulletList().run(),
  },
  {
    title: "번호 목록",
    description: "순서 있는 목록",
    keywords: ["number", "ordered", "ol", "목록", "리스트"],
    icon: <ListOrdered className="size-4" />,
    run: (editor, range) => editor.chain().focus().deleteRange(range).toggleOrderedList().run(),
  },
  {
    title: "할 일 목록",
    description: "체크박스 목록",
    keywords: ["todo", "task", "check", "체크", "할일"],
    icon: <ListChecks className="size-4" />,
    run: (editor, range) => editor.chain().focus().deleteRange(range).toggleTaskList().run(),
  },
  {
    title: "인용",
    description: "인용문 블록",
    keywords: ["quote", "blockquote", "인용"],
    icon: <Quote className="size-4" />,
    run: (editor, range) => editor.chain().focus().deleteRange(range).toggleBlockquote().run(),
  },
  {
    title: "콜아웃",
    description: "강조 상자 (Obsidian 호환)",
    keywords: ["callout", "note", "tip", "admonition", "강조", "노트"],
    icon: <Info className="size-4" />,
    run: (editor, range) => editor.chain().focus().deleteRange(range).insertCallout("note").run(),
  },
  {
    title: "코드 블록",
    description: "코드를 입력해요",
    keywords: ["code", "codeblock", "코드"],
    icon: <Code2 className="size-4" />,
    run: (editor, range) => editor.chain().focus().deleteRange(range).toggleCodeBlock().run(),
  },
  {
    title: "이미지·영상·파일",
    description: "파일을 골라 첨부해요",
    keywords: ["image", "img", "video", "file", "attach", "photo", "pdf", "이미지", "사진", "영상", "첨부", "파일"],
    icon: <ImagePlus className="size-4" />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).run();
      void attachFromDialog();
    },
  },
  {
    title: "각주",
    description: "커서 자리에 각주 번호를, 글 끝에 내용 줄을 만들어요",
    keywords: ["footnote", "note", "각주", "주석", "출처"],
    icon: <Superscript className="size-4" />,
    run: (editor, range) => editor.chain().focus().deleteRange(range).insertFootnote().run(),
  },
  {
    title: "링크에서 가져오기",
    description: "웹 글·유튜브 주소의 본문을 여기에 넣어요",
    keywords: ["link", "url", "import", "extract", "web", "링크", "주소", "가져오기", "추출", "웹"],
    icon: <Download className="size-4" />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).run();
      useUiStore.getState().setExtract({ mode: "insert" });
    },
  },
  {
    title: "그림 번호",
    description: "그림 아래에 ‘그림 N.’ 캡션을 달아요. [[#로 참조해요",
    keywords: ["figure", "caption", "fig", "그림", "캡션", "번호"],
    icon: <ImagePlus className="size-4" />,
    run: (editor, range) => editor.chain().focus().deleteRange(range).insertCaption("fig").run(),
  },
  {
    title: "표 번호",
    description: "표 아래에 ‘표 N.’ 캡션을 달아요. [[#로 참조해요",
    keywords: ["table", "caption", "tbl", "표", "캡션", "번호"],
    icon: <Table2 className="size-4" />,
    run: (editor, range) => editor.chain().focus().deleteRange(range).insertCaption("tbl").run(),
  },
  {
    title: "구분선",
    description: "가로 줄",
    keywords: ["divider", "hr", "rule", "line", "separator", "구분"],
    icon: <Minus className="size-4" />,
    run: (editor, range) => editor.chain().focus().deleteRange(range).setHorizontalRule().run(),
  },
  {
    title: "표",
    description: "3×3 표",
    keywords: ["table", "표"],
    icon: <Table2 className="size-4" />,
    run: (editor, range) =>
      editor.chain().focus().deleteRange(range).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
];

/** 저장된 템플릿을 슬래시 메뉴 항목으로 만든다. 고르면 입력 창이 열린다. */
function templateEntries(): SlashEntry[] {
  return useTemplateStore.getState().templates.map((template) => ({
    title: template.name,
    description: `${t("템플릿 블록")}${template.description ? ` · ${template.description}` : ""}`,
    literal: true,
    keywords: [template.id.toLowerCase(), "template", "템플릿", "블록"],
    icon: <LayoutTemplate className="size-4" />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).run();
      useTemplateDialogStore.getState().openNew(template.id);
    },
  }));
}

export interface RankedSlashEntry {
  entry: SlashEntry;
  /** 화면에 보이는 제목에서 검색어와 맞은 글자 위치 (강조용) */
  highlight: number[];
}

const displayTitle = (entry: SlashEntry) => (entry.literal ? entry.title : t(entry.title));

/** 키워드는 흩어진 글자가 아니라 이어진 낱말로만 맞춘다. 초성만 쓴 검색어는 키워드의 초성 앞부분과도 맞춘다. */
function keywordScore(keyword: string, needle: string): number {
  if (keyword === needle) return 40;
  if (keyword.startsWith(needle)) return 30;
  if (keyword.includes(needle)) return 16;
  const initials = [...keyword].map(choseongOf).join("");
  if ([...needle].every((ch) => /[ㄱ-ㅎ]/.test(ch)) && initials.startsWith(needle)) return 20;
  return 0;
}

/** 검색어로 항목을 걸러 점수순으로 늘어놓는다. 점수가 같으면 원래 순서를 지킨다. 검색어가 없으면 원래 순서 그대로. */
export function rankSlashEntries(query: string, extra: SlashEntry[] = []): RankedSlashEntry[] {
  const all = [...ENTRIES, ...extra];
  const needle = query.trim().toLowerCase();
  if (!needle) return all.map((entry) => ({ entry, highlight: [] }));

  const ranked: { item: RankedSlashEntry; score: number; order: number }[] = [];
  all.forEach((entry, order) => {
    const shown = fuzzyMatch(needle, displayTitle(entry));
    const raw = entry.literal ? null : fuzzyMatch(needle, entry.title);
    const titleScore = Math.max(shown?.score ?? 0, raw?.score ?? 0) * 2;
    const keyword = Math.max(0, ...entry.keywords.map((k) => keywordScore(k, needle)));
    const score = Math.max(titleScore, keyword);
    if (score === 0) return;
    ranked.push({ item: { entry, highlight: shown?.indices ?? [] }, score, order });
  });
  return ranked.sort((x, y) => y.score - x.score || x.order - y.order).map((r) => r.item);
}

export function filterSlashEntries(query: string, extra: SlashEntry[] = []) {
  return rankSlashEntries(query, extra).map((r) => r.entry);
}

export const SlashCommand = Extension.create({
  name: "slashCommand",

  addProseMirrorPlugins() {
    return [
      Suggestion<SuggestionItem<Run>, SuggestionItem<Run>>({
        editor: this.editor,
        pluginKey: new PluginKey("slashCommandSuggestion"),
        char: "/",
        // 템플릿 이름에는 공백이 있다(더 알아보기). 다만 `/ 구분`처럼 슬래시 바로 뒤에 공백이 오면 메뉴가 아니라 일반 글이다.
        allowSpaces: true,
        allow: ({ state, range }) =>
          !state.selection.$from.parent.type.spec.code && !/^\/\s/.test(state.doc.textBetween(range.from, range.to, "\n", "\uFFFC")),
        items: ({ query }) =>
          rankSlashEntries(query, templateEntries()).map(({ entry, highlight }) => ({
            id: `${entry.title}:${entry.description}`,
            title: displayTitle(entry),
            highlight,
            description: entry.literal ? entry.description : t(entry.description),
            icon: entry.icon,
            payload: entry.run,
          })),
        command: ({ editor, range, props }) => props.payload(editor, range),
        render: createSuggestionRender<Run>(),
      }),
    ];
  },
});
