// src/utils/pagination.ts — 페이지 번호 계산

/** URL의 page 쿼리를 1 이상의 정수로 변환한다. 없거나 잘못된 값이면 1 */
export const parsePageParam = (value: string | undefined): number => {
  const page = Number.parseInt(value ?? "", 10);
  return Number.isFinite(page) && page >= 1 ? page : 1;
};

/** 전체 건수로 총 페이지 수를 구한다 (최소 1) */
export const getTotalPages = (total: number, pageSize: number): number =>
  Math.max(1, Math.ceil(total / pageSize));
