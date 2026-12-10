/**
 * W컨셉 HTML 파서 (Cheerio 기반)
 *
 * W컨셉 상품 상세 페이지의 HTML을 파싱하여 ScrapedProduct 형태로 변환한다.
 *
 * 검증 상태 (2026-12-10): 실제 응답으로 검증됨. fixture도 실제 응답 발췌본이다.
 *
 * ⚠️ 외부 사이트의 HTML 구조가 변경되면 실제 응답으로 fixture를 교체하고 파서를 맞춘다.
 */

import * as cheerio from "cheerio";
import type { PlatformScraper, ScrapedProduct } from "@/types/scraper";
import { parsePrice } from "./utils";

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
  parseProductDetail: parseWconceptProductDetail,
};
