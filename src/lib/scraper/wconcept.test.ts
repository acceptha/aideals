import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import {
  parseWconceptProductDetail,
  wconceptScraper,
} from "./wconcept";

const readFixture = (filename: string): string =>
  readFileSync(resolve(__dirname, "__fixtures__", filename), "utf-8");

/**
 * 실제 fixture에서 정규식에 해당하는 요소를 잘라낸다.
 * "사이트에서 그 요소만 사라진 경우"를 새 HTML을 지어내지 않고 재현하기 위한 것이다.
 * 잘라낼 대상이 없으면(= fixture가 바뀌어 테스트가 의미를 잃으면) 바로 실패시킨다.
 */
const removeElement = (html: string, pattern: RegExp): string => {
  const removed = html.replace(pattern, "");
  if (removed === html) throw new Error(`fixture에서 ${pattern} 요소를 찾지 못함`);
  return removed;
};

const PRODUCT_NAME_ELEMENT = /<h3 class="product[^"]*">[\s\S]*?<\/h3>/;
const BRAND_ELEMENT = /<h2 class="brand">[\s\S]*?<\/h2>/;
const OFFER_PRICE_ELEMENT = /<span class="offer_price">[\s\S]*?<\/span>\s*<\/span>/;
/** 판매가 요소 안의 숫자 부분 ("31,146") */
const OFFER_PRICE_DIGITS = /(<span class="offer_price">\s*)[\d,]+/;

// ─── parseWconceptProductDetail ───

// fixture는 실제 W컨셉 응답에서 발췌한 것이다 (__fixtures__ 파일 상단 주석 참고)
describe("parseWconceptProductDetail", () => {
  const html = readFixture("wconcept-product-detail.html");
  const soldOutHtml = readFixture("wconcept-product-detail-soldout.html");

  it("판매 중인 상품의 가격과 재고를 추출한다", () => {
    expect(parseWconceptProductDetail(html)).toEqual({ price: 31146, inStock: true });
  });

  it("할인율이 아닌 판매가를 가격으로 읽는다", () => {
    // 품절 fixture: 정가 128,000 / 할인율 56% / 판매가 56,320
    expect(parseWconceptProductDetail(soldOutHtml)!.price).toBe(56320);
  });

  it("SOLD OUT 버튼이 있으면 inStock을 false로 반환한다", () => {
    expect(parseWconceptProductDetail(soldOutHtml)).toEqual({ price: 56320, inStock: false });
  });

  it("상품명 요소가 없어도 가격을 읽을 수 있으면 성공한다", () => {
    const withoutName = removeElement(html, PRODUCT_NAME_ELEMENT);

    expect(parseWconceptProductDetail(withoutName)).toEqual({ price: 31146, inStock: true });
  });

  it("브랜드 요소가 없어도 가격을 읽을 수 있으면 성공한다", () => {
    const withoutBrand = removeElement(html, BRAND_ELEMENT);

    expect(parseWconceptProductDetail(withoutBrand)).toEqual({ price: 31146, inStock: true });
  });

  it("가격 요소가 없으면 null을 반환한다", () => {
    const withoutPrice = removeElement(html, OFFER_PRICE_ELEMENT);

    expect(parseWconceptProductDetail(withoutPrice)).toBeNull();
  });

  it("가격 요소에 숫자가 없으면 null을 반환한다", () => {
    // 실제 fixture의 판매가 숫자만 지운다 (요소와 '원' 단위는 그대로 남는다)
    const withoutDigits = html.replace(OFFER_PRICE_DIGITS, "$1");
    if (withoutDigits === html) throw new Error("fixture에서 판매가 숫자를 찾지 못함");

    // 정가(<del>69,600원</del>)나 할인율(55%)을 대신 읽어 가격으로 돌려주면 안 된다
    expect(parseWconceptProductDetail(withoutDigits)).toBeNull();
  });

  it("가격 요소가 없는 HTML이면 null을 반환한다", () => {
    expect(parseWconceptProductDetail("<div>empty</div>")).toBeNull();
  });

  it("빈 HTML이면 null을 반환한다", () => {
    expect(parseWconceptProductDetail("")).toBeNull();
  });
});

// ─── wconceptScraper 객체 ───

describe("wconceptScraper", () => {
  it("platform이 'wconcept'이다", () => {
    expect(wconceptScraper.platform).toBe("wconcept");
  });
});
