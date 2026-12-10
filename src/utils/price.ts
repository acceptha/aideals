// src/utils/price.ts — 구매처 가격 비교용 순수 함수

import type { PurchaseLink } from "@/types";

type PricedLink = Pick<PurchaseLink, "price" | "inStock">;

/**
 * 구매 가능한(재고 있는) 링크 중 최저가를 반환한다.
 * 재고 있는 링크가 하나도 없으면 null.
 */
export const getLowestInStockPrice = (links: PricedLink[]): number | null => {
  const inStockPrices = links.filter((link) => link.inStock).map((link) => link.price);
  return inStockPrices.length > 0 ? Math.min(...inStockPrices) : null;
};

/**
 * 해당 링크가 최저가로 강조할 대상인지 판별한다.
 * 품절 링크는 가격이 같아도 최저가로 보지 않는다. 같은 최저가의 링크가 여럿이면 모두 해당한다.
 */
export const isLowestPriceLink = (link: PricedLink, lowestPrice: number | null): boolean =>
  link.inStock && link.price === lowestPrice;
