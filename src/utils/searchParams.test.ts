import { describe, it, expect } from "vitest";
import { firstParam } from "./searchParams";

describe("firstParam", () => {
  it("문자열은 그대로 반환한다", () => {
    expect(firstParam("블랙,화이트")).toBe("블랙,화이트");
    expect(firstParam("")).toBe("");
  });

  it("값이 없으면 undefined를 반환한다", () => {
    expect(firstParam(undefined)).toBeUndefined();
  });

  it("반복된 파라미터는 첫 번째 값만 쓴다", () => {
    expect(firstParam(["a", "b"])).toBe("a");
  });

  it("빈 배열이면 undefined를 반환한다", () => {
    expect(firstParam([])).toBeUndefined();
  });

  it("URLSearchParams.get과 같은 값을 고른다", () => {
    const query = new URLSearchParams("color=블랙&color=화이트");
    expect(firstParam(query.getAll("color"))).toBe(query.get("color") ?? undefined);
  });
});
