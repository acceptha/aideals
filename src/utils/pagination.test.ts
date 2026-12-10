import { describe, it, expect } from "vitest";
import { buildPagination, getTotalPages, parsePageParam } from "./pagination";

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

describe("buildPagination", () => {
  it("page·limit·total과 올림한 totalPages를 반환한다", () => {
    expect(buildPagination(2, 20, 58)).toEqual({ page: 2, limit: 20, total: 58, totalPages: 3 });
  });

  it("건수가 페이지 크기로 나누어떨어지면 페이지를 더하지 않는다", () => {
    expect(buildPagination(1, 5, 25).totalPages).toBe(5);
  });

  it("결과가 0건이어도 totalPages는 getTotalPages와 같이 1이다", () => {
    expect(buildPagination(1, 20, 0)).toEqual({ page: 1, limit: 20, total: 0, totalPages: 1 });
  });
});
