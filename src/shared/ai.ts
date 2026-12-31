import type { DraftBrief } from "./draft";
import type { DraftSource } from "./draft-sources";
import type { TextRange } from "./revise-parts";

export type AiTask = "polish" | "proofread" | "revise" | "continue" | "custom" | "template" | "outline" | "draft";

export interface AiReference {
  name: string;
  content: string;
}

export interface AiRequest {
  /** 렌더러가 만든 실행 ID. 결과 이벤트를 이 ID로 구분한다. */
  runId: string;
  task: AiTask;
  /** 글쓰기 룰(`.handy-writer/rules.md`) 내용 */
  rules: string;
  /** revise: 퇴고 룰(`.handy-writer/revise-rules.md`). 메인 프로세스가 파일에서 읽어 채운다 */
  reviseRules?: string;
  /** revise: 이 글에만 적용하는 퇴고 룰 (글 속성 revise_rules) */
  noteReviseRules?: string;
  /** revise: text가 글 전체가 아니라 고른 부분들을 `<part n="…">`로 감싼 것인지 */
  partial?: boolean;
  /** revise: 2패스 하이브리드 분할 및 줄 범위 계산에 쓰는 원문 전체 */
  reviseMarkdown?: string;
  /** revise: 부분 퇴고 시 고른 원문 범위 (reviseMarkdown 기준) */
  reviseRanges?: TextRange[];
  /** 현재 글의 이름 */
  noteName: string;
  /** 다듬거나 교정할 대상 (continue에서는 쓰지 않는다) */
  text: string;
  /** continue: 커서 앞까지의 글 */
  before: string;
  /** continue: 커서가 있는 문단에서 커서 뒤에 이미 있는 글 (없으면 비어 있다) */
  after?: string;
  /** custom: 사용자의 지시, template: 추가 요청 */
  instruction: string;
  /** template: 입력값이 채워진 사전 프롬프트 */
  templatePrompt: string;
  /** template: 웹 검색(WebSearch, WebFetch)을 허용할지. 다른 작업에서는 항상 꺼진다. */
  web: boolean;
  /** template: 본문과 참고 글에 있는 내용만 쓰게 할지 (웹 검색은 꺼진다) */
  groundedOnly: boolean;
  references: AiReference[];
  /** outline, draft: 초안 기본정보 */
  brief?: DraftBrief;
  /** draft: 초안의 뼈대가 될 목차 (마크다운) */
  outline?: string;
  /** outline, draft: 유튜브 자막과 프로젝트 폴더 같은 자료 */
  sources?: DraftSource[];
}

/** AI를 어디에 연결할지: 컴퓨터의 Claude Code CLI / Anthropic API 키 / OpenAI 호환 주소(Ollama, LM Studio, OpenAI 등) */
export type AiProvider = "claude-cli" | "anthropic" | "openai";

export const AI_PROVIDERS: AiProvider[] = ["claude-cli", "anthropic", "openai"];

/** Claude Code CLI에서 기본으로 고를 수 있는 모델 프리셋 (빈 문자열은 CLI 기본 설정 사용) */
export const CLAUDE_CLI_MODEL_PRESETS = ["", "sonnet", "opus", "haiku"] as const;

export const DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-5-5";
/** Ollama의 기본 주소 */
export const DEFAULT_OPENAI_BASE_URL = "http://localhost:11434/v1";

/** 키를 뺀 연결 설정. 키는 따로 암호화해서 저장하고 화면으로 돌려보내지 않는다. */
export interface AiSettings {
  provider: AiProvider;
  /** Claude Code CLI에 `--model`로 넘길 모델 (비어 있으면 CLI 기본값) */
  claudeModel: string;
  anthropicModel: string;
  openaiBaseUrl: string;
  openaiModel: string;
  /** 저장된 키가 있는지 (값은 알려 주지 않는다) */
  hasAnthropicKey: boolean;
  hasOpenaiKey: boolean;
  /** 키를 안전하게 암호화해 저장할 수 있는 컴퓨터인지 */
  canStoreKeys: boolean;
}

/** 저장할 설정. 키는 `undefined`면 그대로 두고, 빈 문자열이면 지운다. */
export interface AiSettingsInput {
  provider: AiProvider;
  claudeModel?: string;
  anthropicModel: string;
  openaiBaseUrl: string;
  openaiModel: string;
  anthropicKey?: string;
  openaiKey?: string;
}

export interface AiStatus {
  /** 지금 연결된 곳 */
  provider?: AiProvider;
  available: boolean;
  version?: string;
  /** 지금 설정된 모델 이름 (있을 때만) */
  model?: string;
  path?: string;
  /** 사용할 수 없을 때 이유 */
  reason?: string;
  /** 사용할 수 없는 까닭: 설치되지 않음 / 로그인 안 됨 / 그 밖의 실행 오류 */
  problem?: "missing" | "login" | "error" | "setup";
}

export type ReviseSectionStatus = "pending" | "analyzing" | "writing" | "done" | "error";

export interface ReviseSectionProgress {
  index: number;
  title: string;
  startLine: number;
  endLine: number;
  chars: number;
  status: ReviseSectionStatus;
  /** writing 중 원문 길이 대비 생성 비율 (0~99), done이면 100 */
  percent: number;
  /** 이 섹션에서 정리된 고친 점 수 */
  notesCount: number;
  /** Pass 2에서 이 섹션을 맡은 병렬 워커 슬롯 번호(0부터). 커서 슬롯 연속 이동에 쓴다. */
  workerId?: number;
}

export type ReviseTwoPassPhase = "brief" | "sections" | "finalize";

export interface ReviseProgressSnapshot {
  mode: "two-pass";
  phase: ReviseTwoPassPhase;
  /** Pass 1 전체 맥락 브리프 (스트리밍 중이거나 완료된 텍스트) */
  brief: string;
  /** Claude CLI thinking_delta 등에서 추출한 최근 한 줄 요약 */
  thinkingSummary: string;
  sections: ReviseSectionProgress[];
  totalNotes: number;
  totalSuggestions: number;
  /** 현재 스트리밍 중인 섹션의 고친 글 미리보기 */
  livePreview: string;
  liveSectionIndex: number | null;
}

export type AiEvent =
  | { runId: string; type: "delta"; text: string }
  /** 웹 검색 같은 도구를 쓰는 동안 보여줄 상태 ("웹 검색 중…") */
  | { runId: string; type: "status"; text: string }
  /** Claude CLI thinking_delta 등에서 뽑은 최근 사고 요약 */
  | { runId: string; type: "thinking"; text: string }
  /** 2패스 하이브리드 퇴고의 실시간 섹션·줄 범위 진행 스냅샷 */
  | { runId: string; type: "revise_progress"; progress: ReviseProgressSnapshot }
  /** 도구를 쓰기 전의 중간 발화를 지우라는 신호 (새 응답 턴이 시작됐다) */
  | { runId: string; type: "reset" }
  | { runId: string; type: "done"; text: string; spliced?: boolean }
  | { runId: string; type: "error"; message: string };

/** 앱 안에서 Claude Code에 로그인하는 방법: Claude 구독 계정, 또는 API 사용량으로 과금되는 Anthropic Console 계정 */
export type AiLoginKind = "claudeai" | "console";

export type AiLoginEvent =
  /** 브라우저에서 열 로그인 주소 (브라우저가 저절로 열리지 않을 때를 위해 화면에도 보여 준다) */
  | { type: "url"; url: string }
  | { type: "done" }
  | { type: "error"; message: string };
