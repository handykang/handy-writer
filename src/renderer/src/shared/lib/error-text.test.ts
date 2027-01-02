import { expect, it } from "vitest";

import { errorText } from "./error-text";

it("메인 프로세스 오류의 머리말을 떼고 나머지는 그대로 둔다", () => {
  expect(errorText(new Error("Error invoking remote method 'notes:write': Error: 디스크가 가득 찼어요"))).toBe("디스크가 가득 찼어요");
  expect(errorText(new Error("Error invoking remote method 'ai:run': TypeError: x"))).toBe("TypeError: x");
  expect(errorText(new Error("그냥 오류"))).toBe("그냥 오류");
  expect(errorText("문자열")).toBe("문자열");
});
