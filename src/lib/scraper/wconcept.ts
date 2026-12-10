/**
 * W컨셉 HTML 파서 (Cheerio 기반)
 *
 * W컨셉 상품 목록/상세 페이지의 HTML을 파싱하여
 * ScrapedProduct 형태로 변환한다.
 *
 * 검증 상태 (2026-12-10):
 * - 상세 파서: 실제 응답으로 검증됨. fixture도 실제 응답 발췌본이다.
 * - 목록 파서: 미검증 · 크롤러에서 미사용. fixture는 손으로 만든 샘플이다.
 *
 * ⚠️ 외부 사이트의 HTML 구조가 변경되면 실제 응답으로 fixture를 교체하고 파서를 맞춘다.
 */

import * as cheerio from "cheerio";
import type { PlatformScraper, ScrapedProduct } from "@/types/scraper";
import { parsePrice } from "./utils";

/** 상대 경로를 절대 URL로 변환 */
const toAbsoluteUrl = (url: string): string =>
  url.startsWith("http") ? url : `https://www.wconcept.co.kr${url}`;

/** W컨셉 상품 목록 HTML에서 개별 상품을 추출 */
export const parseWconceptProductList = (html: string): ScrapedProduct[] => {
  const $ = cheerio.load(html);
  const products: ScrapedProduct[] = [];

  $(".product-list__item").each((_, el) => {
    const $item = $(el);

    const productName = $item.find(".product-list__name").text().trim();
    const brandName = $item.find(".product-list__brand").text().trim();
    const priceStr = $item.find(".product-list__price").text().trim();
    const imageUrl = $item.find(".product-list__img").attr("src") ?? "";
    const productUrl = $item.find(".product-list__link").attr("href") ?? "";

    const isSoldOut =
      $item.hasClass("product-list__item--soldout") ||
      $item.find(".product-list__badge-soldout").length > 0;

    if (productName && brandName && priceStr) {
      products.push({
        productName,
        brandName,
        price: parsePrice(priceStr),
        imageUrl,
        productUrl: productUrl ? toAbsoluteUrl(productUrl) : "",
        inStock: !isSoldOut,
      });
    }
  });

  return products;
};

/**
 * W컨셉 상품 상세 페이지 HTML에서 상품 정보 추출.
 *
 * 셀렉터는 실제 응답(2026-12-10, https://www.wconcept.co.kr/Product/<id>) 기준이다.
 * - 상품명: h3.product (PC/고정 헤더에 2번 나오므로 첫 번째만 사용)
 * - 브랜드: .h_group h2.brand (첫 번째가 한글 브랜드명)
 * - 판매가: .selling_price .offer_price (할인율 .discount_rate는 형제 요소라 섞이지 않는다)
 * - 품절: 구매 버튼 영역(.btn_group)에 "SOLD OUT" 버튼이 있으면 품절
 */
export const parseWconceptProductDetail = (
  html: string,
): ScrapedProduct | null => {
  const $ = cheerio.load(html);

  const productName = $("h3.product").first().text().trim();
  const brandName = $(".h_group h2.brand").first().text().trim();
  const priceStr = $(".selling_price .offer_price").first().text().trim();
  const imageUrl = $('meta[property="og:image"]').attr("content") ?? "";

  const isSoldOut = $(".btn_group button")
    .toArray()
    .some((el) => $(el).text().trim().toUpperCase() === "SOLD OUT");

  if (!productName || !brandName || !priceStr) {
    return null;
  }

  return {
    productName,
    brandName,
    price: parsePrice(priceStr),
    imageUrl,
    productUrl: "",
    inStock: !isSoldOut,
  };
};

/** W컨셉 크롤러 객체 */
export const wconceptScraper: PlatformScraper = {
  platform: "wconcept",
  displayName: "W컨셉",
  parseProductList: parseWconceptProductList,
  parseProductDetail: parseWconceptProductDetail,
};
