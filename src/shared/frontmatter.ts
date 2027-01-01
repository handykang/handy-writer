export interface SplitNote {
  /** 맨 앞의 `---` 블록(구분선과 마지막 줄바꿈 포함). 없으면 빈 문자열 */
  frontmatter: string;
  body: string;
}

const FRONTMATTER = /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;

/** frontmatter는 에디터가 망가뜨리므로 본문과 분리해 두었다가 저장할 때 그대로 다시 붙인다. */
export function splitFrontmatter(raw: string): SplitNote {
  const match = FRONTMATTER.exec(raw);
  if (!match) return { frontmatter: "", body: raw };
  const frontmatter = match[0].endsWith("\n") ? match[0] : `${match[0]}\n`;
  return { frontmatter, body: raw.slice(match[0].length).replace(/^\r?\n/, "") };
}

/** 글을 고쳐 저장할 때도 지켜야 하는 파일 모양 */
export interface NoteFormat {
  /** 모든 줄이 CRLF로 끝나는 파일 (Windows에서 만든 글) */
  crlf: boolean;
  /** 맨 앞의 BOM */
  bom: boolean;
  /** frontmatter와 본문 사이의 빈 줄 */
  gap: string;
}

export const DEFAULT_FORMAT: NoteFormat = { crlf: false, bom: false, gap: "\n" };

/** 파일을 에디터가 다루는 모양(LF, BOM 없음)으로 읽고, 저장할 때 되돌릴 파일 모양을 함께 돌려준다. */
export function openNote(raw: string): SplitNote & { format: NoteFormat } {
  const bom = raw.startsWith("\uFEFF");
  let text = bom ? raw.slice(1) : raw;
  const crlf = text.includes("\r\n") && !/(?<!\r)\n/.test(text);
  if (crlf) text = text.replaceAll("\r\n", "\n");
  const split = splitFrontmatter(text);
  const rest = text.slice(split.frontmatter.length);
  const gap = split.frontmatter && split.body.trim() ? /^(?:[ \t]*\n)*/.exec(rest)![0] : DEFAULT_FORMAT.gap;
  return { ...split, format: { crlf, bom, gap } };
}

/** 에디터가 만든 마크다운에 frontmatter를 붙여 파일 내용으로 만든다. 본문이 비어 있으면 파일도 비어 있다. */
export function serializeNote(frontmatter: string, markdown: string, format: NoteFormat = DEFAULT_FORMAT) {
  const body = markdown.replace(/\s+$/, "");
  const text = !body ? frontmatter : frontmatter ? `${frontmatter}${format.gap}${body.replace(/^\n+/, "")}\n` : `${body}\n`;
  return (format.bom && text ? "\uFEFF" : "") + (format.crlf ? text.replaceAll("\n", "\r\n") : text);
}
