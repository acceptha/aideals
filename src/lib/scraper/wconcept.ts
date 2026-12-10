/**
 * W컨셉 HTML 파서 (Cheerio 기반)
 *
 * W컨셉 상품 상세 페이지의 HTML에서 가격·재고(ScrapedPrice)를 읽는다.
 *
 * 검증 상태 (2026-12-10): 실제 응답으로 검증됨. fixture도 실제 응답 발췌본이다.
 *
 * ⚠️ 외부 사이트의 HTML 구조가 변경되면 실제 응답으로 fixture를 교체하고 파서를 맞춘다.
 */

import * as cheerio from "cheerio";
import type { PlatformScraper, ScrapedPrice } from "@/types/scraper";
import { parsePrice } from "./utils";

/**
 * W컨셉 상품 상세 페이지 HTML에서 가격·재고 추출.
 *
 * 셀렉터는 실제 응답(2026-12-10, https://www.wconcept.co.kr/Product/<id>) 기준이다.
 * - 판매가: .selling_price .offer_price (할인율 .discount_rate는 형제 요소라 섞이지 않는다)
 * - 품절: 구매 버튼 영역(.btn_group)에 "SOLD OUT" 버튼이 있으면 품절
 *
 * 실패(null) 조건은 가격뿐이다. 크롤러가 쓰지 않는 상품명·브랜드 요소는 읽지 않으므로
 * 그쪽 마크업이 바뀌어도 가격 갱신은 계속된다.
 */
export const parseWconceptProductDetail = (
  html: string,
): ScrapedPrice | null => {
  const $ = cheerio.load(html);

  const price = parsePrice($(".selling_price .offer_price").first().text());
  if (price <= 0) return null;

  const isSoldOut = $(".btn_group button")
    .toArray()
    .some((el) => $(el).text().trim().toUpperCase() === "SOLD OUT");

  return { price, inStock: !isSoldOut };
};

/** W컨셉 크롤러 객체 */
export const wconceptScraper: PlatformScraper = {
  platform: "wconcept",
  // 실제 응답으로 검증한 상품 상세 호스트만 둔다 (fixture 출처: https://www.wconcept.co.kr/Product/<id>).
  // m.·display.(검색) 등 다른 서브도메인은 검증하지 않았으므로 넣지 않는다.
  allowedHosts: ["www.wconcept.co.kr"],
  parseProductDetail: parseWconceptProductDetail,
};
