import { describe, it, expect } from "vitest";
import { getTotalPages, parsePageParam } from "./pagination";

describe("parsePageParam", () => {
  it("유효한 숫자를 그대로 반환한다", () => {
    expect(parsePageParam("3")).toBe(3);
  });

  it("없거나 잘못된 값이면 1을 반환한다", () => {
    expect(parsePageParam(undefined)).toBe(1);
    expect(parsePageParam("abc")).toBe(1);
    expect(parsePageParam("0")).toBe(1);
    expect(parsePageParam("-2")).toBe(1);
  });
});

describe("getTotalPages", () => {
  it("건수를 페이지 크기로 올림한다", () => {
    expect(getTotalPages(25, 12)).toBe(3);
    expect(getTotalPages(24, 12)).toBe(2);
  });

  it("데이터가 없어도 최소 1페이지다", () => {
    expect(getTotalPages(0, 12)).toBe(1);
  });
});
