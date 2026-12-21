// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { filterSlashEntries, rankSlashEntries } from "./slash-command";

const templateEntry = (name: string, id: string) => ({ title: name, description: "템플릿 블록", keywords: [id, "template", "템플릿"], icon: null, run: () => {} });

describe("filterSlashEntries", () => {
  const extra = [templateEntry("더 알아보기", "more-info"), templateEntry("용어 풀이", "glossary"), templateEntry("생각해 볼 질문", "questions")];

  it("검색어가 없으면 기본 블록 뒤에 템플릿을 모두 보여준다", () => {
    const all = filterSlashEntries("", extra);
    expect(all.length).toBe(filterSlashEntries("").length + extra.length);
    expect(all.at(-1)?.title).toBe("생각해 볼 질문");
  });

  it("공백이 들어간 템플릿 이름도 끝까지 입력해서 찾는다", () => {
    expect(filterSlashEntries("더 알아보기", extra).map((e) => e.title)).toEqual(["더 알아보기"]);
    expect(filterSlashEntries("용어 풀", extra).map((e) => e.title)).toEqual(["용어 풀이"]);
  });

  it("템플릿 ID와 '템플릿' 키워드로도 찾는다", () => {
    expect(filterSlashEntries("glossary", extra).map((e) => e.title)).toEqual(["용어 풀이"]);
    expect(filterSlashEntries("템플릿", extra)).toHaveLength(extra.length);
  });

  it("템플릿을 넘기지 않으면 기본 블록만 나온다", () => {
    expect(filterSlashEntries("tip").some((e) => e.title === "Tip")).toBe(false);
    expect(filterSlashEntries("콜").map((e) => e.title)).toEqual(["콜아웃"]);
  });
});

describe("rankSlashEntries", () => {
  it("제목이 검색어와 똑같은 항목이 더 긴 제목보다 앞에 온다", () => {
    const titles = rankSlashEntries("표").map((r) => r.entry.title);
    expect(titles[0]).toBe("표");
    expect(titles).toContain("표 번호");
  });

  it("영어 키워드로도 찾고 정확히 맞은 키워드를 먼저 둔다", () => {
    expect(rankSlashEntries("h2")[0]?.entry.title).toBe("제목 2");
    expect(rankSlashEntries("code")[0]?.entry.title).toBe("코드 블록");
  });

  it("초성만 입력해도 찾는다", () => {
    expect(rankSlashEntries("ㅋㅇ")[0]?.entry.title).toBe("콜아웃");
    expect(rankSlashEntries("ㅋㄷㅂㄹ").map((r) => r.entry.title)).toContain("코드 블록");
  });

  it("흩어진 글자도 맞추되 단어 첫머리가 이어진 것을 먼저 둔다", () => {
    const extra = [templateEntry("용어 풀이", "glossary")];
    expect(rankSlashEntries("ㅇㅍ", extra).map((r) => r.entry.title)).toContain("용어 풀이");
    expect(rankSlashEntries("용풀", extra)[0]?.entry.title).toBe("용어 풀이");
  });

  it("제목에서 맞은 글자 위치를 돌려준다", () => {
    const hit = rankSlashEntries("콜").find((r) => r.entry.title === "콜아웃");
    expect(hit?.highlight).toEqual([0]);
  });

  it("아무 것도 맞지 않으면 빈 목록이다", () => {
    expect(rankSlashEntries("zzzqqq")).toEqual([]);
  });

  it("검색어가 없으면 원래 순서를 지킨다", () => {
    expect(rankSlashEntries("").map((r) => r.entry.title)).toEqual(filterSlashEntries("").map((e) => e.title));
  });
});
