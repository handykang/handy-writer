import type { OnlineTypo } from "../../shared/online-spell";
import type { SpellTransport } from "./online-speller";

type Hanspell = typeof import("hanspell");

const TIMEOUT_MS = 8000;

/**
 * hanspell(다음·네이버 웹 서비스를 이용)을 Promise로 감싼다.
 * 긴 글은 hanspell이 나눠서 보내고 조각마다 결과를 부르므로 모아서 돌려준다.
 * 일부 조각만 실패하면 받은 결과만 쓰고, 전부 실패하면 던진다.
 */
function wrap(run: (hanspell: Hanspell, sentence: string, timeout: number, check: (typos: OnlineTypo[]) => void, end: () => void, error: (e: unknown) => void) => void) {
  return async (text: string) => {
    // CommonJS 패키지라 기본 내보내기로 읽는다. 온라인 검사를 처음 할 때만 불러온다.
    const { default: hanspell } = (await import("hanspell")) as unknown as { default: Hanspell };
    return new Promise<OnlineTypo[]>((resolve, reject) => {
      const typos: OnlineTypo[] = [];
      let failure: unknown = null;
      run(
        hanspell,
        text,
        TIMEOUT_MS,
        (found) => typos.push(...found),
        () => (failure && typos.length === 0 ? reject(failure) : resolve(typos)),
        (e) => (failure ??= e),
      );
    });
  };
}

export const hanspellTransport: SpellTransport = {
  daum: wrap((hanspell, s, t, c, e, err) => hanspell.spellCheckByDAUM(s, t, c as never, e, err)),
  naver: wrap((hanspell, s, t, c, e, err) => hanspell.spellCheckByNAVER(s, t, c as never, e, err)),
};
