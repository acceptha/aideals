import { describe, it, expect } from "vitest";
import { isSearchPageUrl, parsePrice } from "./utils";

describe("parsePrice", () => {
  it("가격 문자열에서 숫자만 추출한다", () => {
    expect(parsePrice("29,900원")).toBe(29900);
    expect(parsePrice("₩1,234")).toBe(1234);
    expect(parsePrice("가격 없음")).toBe(0);
  });

  it("천 단위 구분 기호가 있는 가격을 읽는다", () => {
    expect(parsePrice("189,000원")).toBe(189000);
    expect(parsePrice("1,234,567원")).toBe(1234567);
  });

  it("구분 기호가 없는 가격도 읽는다", () => {
    expect(parsePrice("29900원")).toBe(29900);
    expect(parsePrice("900")).toBe(900);
  });

  it("숫자와 단위 사이에 공백·줄바꿈이 있어도 읽는다", () => {
    // W컨셉 실제 응답의 .offer_price 텍스트 형태 (숫자와 '원'이 서로 다른 줄에 있다)
    expect(parsePrice("\n    31,146\n    원\n")).toBe(31146);
  });

  it("범위 표기는 숫자를 이어 붙이지 않고 첫 번째 가격만 읽는다", () => {
    expect(parsePrice("10,000~20,000원")).toBe(10000);
    expect(parsePrice("10,000원 ~ 20,000원")).toBe(10000);
  });

  it("가격이 여러 개 들어 있으면 첫 번째 가격만 읽는다", () => {
    expect(parsePrice("69,600원 31,146원")).toBe(69600);
  });

  it("소수점 아래 숫자를 가격에 이어 붙이지 않는다", () => {
    expect(parsePrice("12,345.67")).toBe(12345);
  });

  it("숫자가 없으면 0을 반환한다", () => {
    expect(parsePrice("원")).toBe(0);
    expect(parsePrice("")).toBe(0);
    expect(parsePrice("   ")).toBe(0);
  });
});

describe("isSearchPageUrl", () => {
  it("플랫폼 검색 결과 URL을 판별한다", () => {
    expect(isSearchPageUrl("https://www.musinsa.com/search/goods?keyword=a")).toBe(true);
    expect(isSearchPageUrl("https://www.29cm.co.kr/store/search?keyword=a")).toBe(true);
    expect(isSearchPageUrl("https://display.wconcept.co.kr/search?kwd=a")).toBe(true);
    expect(isSearchPageUrl("https://www.coupang.com/np/search?q=a")).toBe(true);
    expect(isSearchPageUrl("https://www.cos.com/ko-kr/dpo/searchResult.html?searchQuery=a")).toBe(true);
  });

  it("상품 상세 URL은 검색 페이지로 보지 않는다", () => {
    expect(isSearchPageUrl("https://www.musinsa.com/app/goods/12345")).toBe(false);
    expect(isSearchPageUrl("https://www.29cm.co.kr/products/12345")).toBe(false);
    expect(isSearchPageUrl("https://www.wconcept.co.kr/Product/12345?keyword=a")).toBe(false);
    expect(isSearchPageUrl("not a url")).toBe(false);
  });
});
