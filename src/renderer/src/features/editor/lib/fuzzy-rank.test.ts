import { describe, expect, it } from "vitest";

import { choseongOf, fuzzyMatch } from "./fuzzy-rank";

describe("choseongOf", () => {
  it("완성형 한글의 초성을 돌려준다", () => {
    expect([..."한글"].map(choseongOf).join("")).toBe("ㅎㄱ");
  });
  it("한글이 아니면 그대로 둔다", () => {
    expect(choseongOf("a")).toBe("a");
  });
});

describe("fuzzyMatch", () => {
  it("글자가 차례로 나오지 않으면 null", () => {
    expect(fuzzyMatch("ba", "abc")).toBeNull();
  });
  it("맞은 위치를 돌려준다", () => {
    expect(fuzzyMatch("hd", "Heading")?.indices).toEqual([0, 3]);
  });
  it("이어 붙은 글자가 흩어진 글자보다 점수가 높다", () => {
    expect(fuzzyMatch("head", "heading")!.score).toBeGreaterThan(fuzzyMatch("head", "hxexaxd")!.score);
  });
  it("단어 첫머리에 맞으면 점수가 높다", () => {
    expect(fuzzyMatch("bl", "code block")!.score).toBeGreaterThan(fuzzyMatch("bl", "emblem")!.score);
  });
  it("초성으로 한글 글자와 맞춘다", () => {
    expect(fuzzyMatch("ㄱㅂ", "코드 블록")).toBeNull();
    expect(fuzzyMatch("ㅋㅂ", "코드 블록")?.indices).toEqual([0, 3]);
  });
});
