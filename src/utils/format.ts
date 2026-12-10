// src/utils/format.ts — 표시용 포맷 함수

/** 원 단위 정수를 "29,900원" 형태로 변환 */
export const formatPrice = (price: number): string =>
  `${price.toLocaleString("ko-KR")}원`;
