// src/utils/searchParams.ts — 페이지 searchParams 정규화

/** Next.js가 넘겨주는 쿼리 값. 같은 키가 반복되면(?a=1&a=2) 배열로 온다 */
export type SearchParamValue = string | string[] | undefined;

/** 페이지 컴포넌트의 searchParams 형태 */
export type PageSearchParams = Record<string, SearchParamValue>;

/**
 * 반복된 쿼리 파라미터에서 첫 번째 값만 꺼낸다.
 * 클라이언트의 `URLSearchParams.get()`과 같은 규칙이라 FilterBar 등이 읽는 값과 항상 일치한다.
 */
export const firstParam = (value: SearchParamValue): string | undefined =>
  Array.isArray(value) ? value[0] : value;
