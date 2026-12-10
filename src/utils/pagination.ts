// src/utils/pagination.ts — 페이지 번호 계산

import type { Pagination } from "@/types/api";
import type { PageSearchParams } from "@/utils/searchParams";

/**
 * URL로 받을 수 있는 page의 상한.
 * 이보다 큰 값은 DB에 도달하기 전에 잘라낸다 (OFFSET이 정수 범위를 넘어 쿼리가 실패하는 것을 막는다).
 */
export const MAX_PAGE = 10_000;

/** URL의 page 쿼리를 1 이상 MAX_PAGE 이하의 정수로 변환한다. 없거나 잘못된 값이면 1 */
export const parsePageParam = (value: string | undefined): number => {
  const page = Number.parseInt(value ?? "", 10);
  if (Number.isNaN(page) || page < 1) return 1;
  // 자릿수가 매우 길면 Infinity가 되는데, 이것도 상한으로 자른다
  return Math.min(page, MAX_PAGE);
};

/** 전체 건수로 총 페이지 수를 구한다 (최소 1) */
export const getTotalPages = (total: number, pageSize: number): number =>
  Math.max(1, Math.ceil(total / pageSize));

/**
 * 다른 쿼리는 그대로 두고 page만 바꾼 경로를 만든다. 1페이지는 page를 생략한다.
 * 마지막 페이지를 넘어선 요청을 마지막 페이지로 redirect할 때 쓴다.
 */
export const buildPageHref = (
  pathname: string,
  searchParams: PageSearchParams,
  page: number,
): string => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (key === "page" || value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      query.append(key, item);
    }
  }
  if (page > 1) query.set("page", String(page));

  const queryString = query.toString();
  return queryString ? `${pathname}?${queryString}` : pathname;
};

/** 목록 API 응답의 pagination 객체를 만든다. 결과가 0건이어도 totalPages는 1이다 */
export const buildPagination = (page: number, limit: number, total: number): Pagination => ({
  page,
  limit,
  total,
  totalPages: getTotalPages(total, limit),
});
