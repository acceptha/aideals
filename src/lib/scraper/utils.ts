/**
 * 스크래퍼 공용 유틸리티
 */

/** 천 단위 구분 기호가 있는 숫자("29,900") 또는 구분 기호 없는 숫자("29900") 하나 */
const PRICE_NUMBER_PATTERN = /\d{1,3}(?:,\d{3})+|\d+/;

/**
 * 가격 문자열 ("29,900원", "₩29,900" 등)에서 **첫 번째 가격 숫자**를 추출한다.
 *
 * 문자열의 숫자를 전부 이어 붙이지 않는다. 그렇게 하면 "10,000~20,000원" 같은 범위·복수 가격 표기가
 * 1000020000으로, "12,345.67"이 1234567로 읽혀 그대로 가격으로 저장된다.
 * 숫자가 없으면 0을 반환한다 (호출 측은 0을 파싱 실패로 처리한다).
 */
export const parsePrice = (priceStr: string): number => {
  const match = PRICE_NUMBER_PATTERN.exec(priceStr);
  if (!match) return 0;

  const parsed = parseInt(match[0].replace(/,/g, ""), 10);
  return isNaN(parsed) ? 0 : parsed;
};

/**
 * 상품 상세가 아닌 검색 결과 페이지 URL인지 판별한다.
 * 시드/임시 데이터의 검색 링크를 상세 파서에 넣으면 다른 상품 가격으로 덮어쓸 수 있어 크롤링에서 제외한다.
 */
export const isSearchPageUrl = (url: string): boolean => {
  try {
    const { pathname } = new URL(url);
    return /\/search|searchresult/i.test(pathname);
  } catch {
    return false;
  }
};
