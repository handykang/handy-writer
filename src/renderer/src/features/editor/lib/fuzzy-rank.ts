const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;
const CHOSEONG = ["ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];

/** 완성형 한글 한 글자의 초성. 한글이 아니면 그대로 돌려준다. */
export function choseongOf(char: string): string {
  const code = char.charCodeAt(0);
  if (code < HANGUL_START || code > HANGUL_END) return char;
  return CHOSEONG[Math.floor((code - HANGUL_START) / 588)] ?? char;
}

const isChoseong = (char: string) => CHOSEONG.includes(char);

/** 검색어 글자(query)가 글(text)의 글자(at)와 맞는가. 검색어가 초성이면 그 글자의 초성만 본다. */
function sameChar(query: string, text: string): boolean {
  return query === text || (isChoseong(query) && choseongOf(text) === query);
}

const isWordStart = (text: string, index: number) => index === 0 || /[\s\-_./]/.test(text[index - 1] ?? "");

export interface FuzzyMatch {
  score: number;
  /** text에서 맞은 글자 위치 (강조용) */
  indices: number[];
}

/**
 * query의 글자들이 text 안에서 차례대로 나타나면 점수와 위치를 돌려준다. 없으면 null.
 * 앞에서부터 이어 붙은 글자, 단어 첫머리, 글 맨 앞에 가산점을 주고, 중간에 벌어진 만큼 깎는다.
 * 검색어에 초성(ㄱㅅ)이 섞여 있으면 완성형 한글의 초성과도 맞춘다.
 */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = [...query.toLowerCase().replace(/\s+/g, "")];
  const lower = text.toLowerCase();
  if (q.length === 0) return { score: 0, indices: [] };

  let best: FuzzyMatch | null = null;
  // 시작 위치마다 탐욕적으로 맞춰 보고 가장 점수가 높은 것을 쓴다.
  for (let start = 0; start < lower.length; start++) {
    if (!sameChar(q[0] ?? "", lower[start] ?? "")) continue;
    const indices: number[] = [];
    let cursor = start;
    for (const ch of q) {
      while (cursor < lower.length && (lower[cursor] === " " || !sameChar(ch, lower[cursor] ?? ""))) cursor++;
      if (cursor >= lower.length) break;
      indices.push(cursor++);
    }
    if (indices.length !== q.length) continue;

    let score = 0;
    indices.forEach((position, i) => {
      score += 1;
      if (isWordStart(lower, position)) score += 6;
      if (i > 0) {
        const gap = position - (indices[i - 1] ?? 0) - 1;
        score += gap === 0 ? 5 : -Math.min(gap, 4);
      }
    });
    if (indices[0] === 0) score += 10;
    if (indices.length === lower.length) score += 10;
    if (!best || score > best.score) best = { score, indices };
  }
  return best;
}
