import { describe, it, expect } from "vitest";
import {
  MAX_PAGE,
  buildPageHref,
  buildPagination,
  getTotalPages,
  parsePageParam,
} from "./pagination";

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

  it("상한까지는 그대로 반환한다", () => {
    expect(parsePageParam(String(MAX_PAGE))).toBe(MAX_PAGE);
  });

  it("상한을 넘는 값은 상한으로 자른다", () => {
    expect(parsePageParam(String(MAX_PAGE + 1))).toBe(MAX_PAGE);
    expect(parsePageParam("99999999999999999999")).toBe(MAX_PAGE);
    expect(parsePageParam("9".repeat(400))).toBe(MAX_PAGE);
  });
});

describe("buildPageHref", () => {
  it("다른 쿼리는 유지하고 page만 바꾼다", () => {
    const href = buildPageHref(
      "/styles",
      { categoryId: "cat-1", gender: "female", color: "블랙,화이트", sort: "season", page: "999" },
      2,
    );
    const [pathname, queryString] = href.split("?");
    const query = new URLSearchParams(queryString);

    expect(pathname).toBe("/styles");
    expect(Object.fromEntries(query)).toEqual({
      categoryId: "cat-1",
      gender: "female",
      color: "블랙,화이트",
      sort: "season",
      page: "2",
    });
  });

  it("1페이지는 page를 생략한다", () => {
    expect(buildPageHref("/styles", { gender: "male", page: "999" }, 1)).toBe("/styles?gender=male");
  });

  it("남는 쿼리가 없으면 경로만 반환한다", () => {
    expect(buildPageHref("/admin/styles", { page: "999" }, 1)).toBe("/admin/styles");
  });

  it("반복된 파라미터와 값이 없는 키를 그대로 다룬다", () => {
    expect(buildPageHref("/styles", { color: ["a", "b"], gender: undefined, page: ["5", "6"] }, 3)).toBe(
      "/styles?color=a&color=b&page=3",
    );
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
