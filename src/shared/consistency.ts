import { mask, type SpellIssue } from "./spellcheck";
import { stem } from "./style-lint";

/**
 * 표기 통일: 같은 말을 띄어쓰기·하이픈·대소문자만 다르게 섞어 쓴 곳을 알려 준다 (웹사이트/웹 사이트, e-mail/email, JavaScript/Javascript).
 * 어느 쪽이 맞는지는 판단하지 않고, 이 글에서 더 많이(같으면 먼저) 쓴 표기로 맞추라고 제안한다.
 * 문단 하나가 아니라 글 전체를 봐야 해서 맞춤법·문장 다듬기와 따로 돈다.
 */

interface Occurrence {
  block: number;
  start: number;
  end: number;
  surface: string;
}

/** 한글 낱말, 영문 낱말(하이픈으로 이은 것 포함) */
const TOKEN = /[가-힣]+|[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*/g;
const MIN_KEY_LENGTH = 3;

/** 띄어쓰기·하이픈·대소문자를 지운 비교 열쇠 */
const keyOf = (surface: string) => surface.replace(/[\s-]/g, "").toLowerCase();

/**
 * 같은 표기끼리 묶는 이름. 영문은 첫 글자만 대문자인 것(문장 맨 앞의 Web)을 소문자와 같은 표기로 본다.
 * 글자 가운데 대문자(JavaScript)가 있으면 다른 표기다.
 */
const variantOf = (surface: string) => (/^[A-Z]?[a-z0-9-]*$/.test(surface) ? surface.toLowerCase() : surface);

/** 문단 하나에서 뽑은 표기 후보: 비교 열쇠 → 나온 자리 (나온 순서대로) */
type Candidates = Map<string, Array<{ start: number; end: number; surface: string; variant: string }>>;

function candidatesOf(text: string): Candidates {
  const found: Candidates = new Map();
  const add = (start: number, end: number, surface: string) => {
    const key = keyOf(surface);
    if ([...key].length < MIN_KEY_LENGTH) return;
    const item = { start, end, surface, variant: variantOf(surface) };
    const list = found.get(key);
    if (list) list.push(item);
    else found.set(key, [item]);
  };

  const masked = mask(text);
  const tokens = [...masked.matchAll(TOKEN)].map((m) => {
    const korean = /^[가-힣]/.test(m[0]);
    // 한글은 끝의 조사를 뗀 낱말 줄기만 본다.
    const word = korean ? stem(m[0]) : m[0];
    return { start: m.index, end: m.index + word.length, word, korean, rawEnd: m.index + m[0].length };
  });
  tokens.forEach((token, i) => {
    add(token.start, token.end, token.word);
    // 바로 뒤에 한 칸 띄고 한글 낱말이 오면 붙여 쓴 표기와 견주려고 둘을 이은 표기도 후보로 둔다 (영문 두 낱말은 그냥 다른 말이 대부분이라 뺀다).
    const next = tokens[i + 1];
    if (next && token.korean && next.korean && masked.slice(token.rawEnd, next.start) === " " && token.end === token.rawEnd) {
      add(token.start, next.end, `${token.word} ${next.word}`);
    }
  });
  return found;
}

/**
 * 글 하나를 고치는 동안 이어서 쓰는 검사기. 지난번과 달라진 문단의 낱말만 다시 세어서, 긴 글에서도 글자마다 전체를 다시 나누지 않는다.
 * 결과는 {@link checkConsistency}와 같다.
 */
export function createConsistencyChecker() {
  let previous: readonly string[] = [];
  let candidates: Candidates[] = [];
  /** 비교 열쇠 → 표기 → 나온 횟수 */
  const counts = new Map<string, Map<string, number>>();
  /** 표기가 둘 이상 섞인 열쇠 */
  const mixed = new Set<string>();

  const count = (block: Candidates, step: 1 | -1) => {
    for (const [key, list] of block) {
      let variants = counts.get(key);
      if (!variants) counts.set(key, (variants = new Map()));
      for (const { variant } of list) {
        const next = (variants.get(variant) ?? 0) + step;
        if (next > 0) variants.set(variant, next);
        else variants.delete(variant);
      }
      if (variants.size >= 2) mixed.add(key);
      else mixed.delete(key);
      if (variants.size === 0) counts.delete(key);
    }
  };

  return (blocks: readonly string[]): Map<number, SpellIssue[]> => {
    let head = 0;
    const shared = Math.min(blocks.length, previous.length);
    while (head < shared && blocks[head] === previous[head]) head++;
    let tail = 0;
    while (tail < shared - head && blocks[blocks.length - 1 - tail] === previous[previous.length - 1 - tail]) tail++;
    const added = blocks.slice(head, blocks.length - tail).map(candidatesOf);
    for (const block of candidates.slice(head, previous.length - tail)) count(block, -1);
    for (const block of added) count(block, 1);
    candidates = [...candidates.slice(0, head), ...added, ...candidates.slice(previous.length - tail)];
    previous = blocks;
    return mixed.size === 0 ? new Map() : report(blocks, groupMixed(candidates, mixed));
  };
}

/** 표기가 섞인 열쇠만 글에 나온 순서대로 모은다. */
function groupMixed(candidates: readonly Candidates[], mixed: ReadonlySet<string>) {
  const groups = new Map<string, { at: number; order: number; variants: Map<string, Occurrence[]>; total: number }>();
  candidates.forEach((block, index) => {
    const keys = mixed.size < block.size ? [...mixed].filter((key) => block.has(key)) : [...block.keys()].filter((key) => mixed.has(key));
    for (const key of keys) {
      let group = groups.get(key);
      if (!group) groups.set(key, (group = { at: index, order: 0, variants: new Map(), total: 0 }));
      for (const { start, end, surface, variant } of block.get(key)!) {
        const occurrence = { block: index, start, end, surface };
        const list = group.variants.get(variant);
        if (list) list.push(occurrence);
        else group.variants.set(variant, [occurrence]);
        group.total++;
      }
    }
  });
  // 같은 문단에서 처음 나온 열쇠들은 그 문단에서 나온 순서를 따른다.
  for (const [key, group] of groups) group.order = [...candidates[group.at]!.keys()].indexOf(key);
  return [...groups].map(([key, group]) => ({ key, ...group })).sort((a, b) => b.total - a.total || a.at - b.at || a.order - b.order);
}

/**
 * 글 전체(문단 글 목록)에서 표기가 섞인 곳을 찾는다. 결과는 문단 번호 → 그 문단의 항목이고,
 * 위치는 문단 글의 글자 위치다 (맞춤법 검사와 같다).
 */
export const checkConsistency = (blocks: readonly string[]) => createConsistencyChecker()(blocks);

function report(blocks: readonly string[], found: Array<{ key: string; variants: Map<string, Occurrence[]> }>): Map<number, SpellIssue[]> {
  const result = new Map<number, SpellIssue[]>();
  const taken = new Map<number, Array<[number, number]>>();

  // 많이 섞인 말부터, 겹치는 자리는 먼저 정한 쪽을 남긴다.
  for (const { key, variants } of found) {
    const ranked = [...variants.values()].sort((a, b) => b.length - a.length || first(a) - first(b));
    const preferred = ranked[0]!;
    const tie = preferred.length === ranked[1]?.length;
    // 많이 쓴 표기 가운데 가장 흔한 글자 모양을 고친 말로 쓴다.
    const right = mostCommon(preferred.map((o) => o.surface));
    for (const variant of ranked.slice(1)) {
      for (const o of variant) {
        const ranges = taken.get(o.block) ?? [];
        if (ranges.some(([s, e]) => o.start < e && o.end > s)) continue;
        ranges.push([o.start, o.end]);
        taken.set(o.block, ranges);
        const text = blocks[o.block]!.slice(o.start, o.end);
        const hint = tie
          ? `‘${text}’와 ‘${right}’를 이 글에서 섞어 썼어요. 먼저 쓴 ‘${right}’로 통일해 보세요.`
          : `‘${text}’ 대신 이 글에서 ${preferred.length}번 쓴 ‘${right}’로 통일해 보세요.`;
        const list = result.get(o.block) ?? [];
        list.push({ start: o.start, end: o.end, text, replacement: right, ruleId: `style:consistency:${key}`, hint, source: "style" });
        result.set(o.block, list);
      }
    }
  }
  for (const list of result.values()) list.sort((a, b) => a.start - b.start);
  return result;
}

/** 표기가 처음 나온 자리 (문단 번호와 글자 위치를 한 수로) */
const first = (list: Occurrence[]) => Math.min(...list.map((o) => o.block * 1e6 + o.start));

function mostCommon(items: string[]) {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
}
