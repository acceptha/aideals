// src/utils/format.ts — 표시용 포맷 함수

/** 원 단위 정수를 "29,900원" 형태로 변환 */
export const formatPrice = (price: number): string =>
  `${price.toLocaleString("ko-KR")}원`;

/** 대표가격이 0(재고 있는 구매처 없음)일 때 가격 대신 보여주는 문구 */
export const UNAVAILABLE_PRICE_LABEL = "현재 구매 가능한 곳이 없어요";

/**
 * 대표가격을 표시용 문자열로 변환한다.
 * 대표가격 0은 "0원"이 아니라 구매 가능한 곳이 없다는 뜻이므로 null을 돌려준다.
 * 호출 측은 null이면 가격을 생략하거나 UNAVAILABLE_PRICE_LABEL을 보여준다.
 */
export const formatRepresentativePrice = (price: number): string | null =>
  price > 0 ? formatPrice(price) : null;
