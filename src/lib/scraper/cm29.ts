/**
 * 29CM HTML 파서 (Cheerio 기반)
 *
 * 29CM 상품 목록/상세 페이지의 HTML을 파싱하여
 * ScrapedProduct 형태로 변환한다.
 *
 * 검증 상태 (2026-12-10): ⚠️ 미검증.
 * 29CM는 서버에서 보낸 요청을 Cloudflare가 HTTP 403으로 차단하므로 실제 HTML을 받아볼 수 없다.
 * 이 파서와 fixture는 추정한 구조로 작성된 것이라 운영에서 가격을 갱신하지 못한다.
 * 가격 수집이 필요하면 공식/제휴 API를 쓰거나 관리자 화면에서 직접 입력한다. 차단 우회는 하지 않는다.
 */

import * as cheerio from "cheerio";
import type { PlatformScraper, ScrapedProduct } from "@/types/scraper";
import { parsePrice } from "./utils";

/** 상대 경로를 절대 URL로 변환 */
const toAbsoluteUrl = (url: string): string =>
  url.startsWith("http") ? url : `https://www.29cm.co.kr${url}`;

/** 29CM 상품 목록 HTML에서 개별 상품을 추출 */
export const parseCm29ProductList = (html: string): ScrapedProduct[] => {
  const $ = cheerio.load(html);
  const products: ScrapedProduct[] = [];

  $(".product-item").each((_, el) => {
    const $item = $(el);

    const productName = $item.find(".product-item__name").text().trim();
    const brandName = $item.find(".product-item__brand").text().trim();
    const priceStr = $item.find(".product-item__price").text().trim();
    const imageUrl = $item.find(".product-item__thumb img").attr("src") ?? "";
    const productUrl = $item.find(".product-item__link").attr("href") ?? "";

    const isSoldOut =
      $item.hasClass("is-soldout") ||
      $item.find(".product-item__soldout").length > 0;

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

/** 29CM 상품 상세 페이지 HTML에서 상품 정보 추출 */
export const parseCm29ProductDetail = (
  html: string,
): ScrapedProduct | null => {
  const $ = cheerio.load(html);

  const productName =
    $(".product-detail__name").text().trim();

  const brandName =
    $(".product-detail__brand").text().trim();

  const priceStr =
    $(".product-detail__price").text().trim();

  const imageUrl =
    $(".product-detail__img").attr("src") ?? "";

  const isSoldOut =
    $(".product-detail__soldout").length > 0 ||
    $(".product-detail__btn--disabled").length > 0 ||
    $(".product-detail").hasClass("is-soldout");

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

/** 29CM 크롤러 객체 */
export const cm29Scraper: PlatformScraper = {
  platform: "cm29",
  displayName: "29CM",
  parseProductList: parseCm29ProductList,
  parseProductDetail: parseCm29ProductDetail,
};
