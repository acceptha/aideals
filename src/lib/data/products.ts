// src/lib/data/products.ts — 상품 데이터 접근 레이어

import { withCache, buildCacheKey, CACHE_TTL } from "@/lib/cache";
import { prisma } from "@/lib/prisma";
import type { PurchaseLink } from "@/types";

/** 가격 데이터 스테일 판정 기준 (6시간) */
const STALE_THRESHOLD_MS = 6 * 60 * 60 * 1000;

const PRODUCT_DETAIL_SELECT = {
  id: true,
  styleId: true,
  brandName: true,
  productName: true,
  productImageUrl: true,
  representativePrice: true,
  similarityScore: true,
  createdAt: true,
  style: {
    select: {
      id: true,
      celebName: true,
      imageUrl: true,
      categoryId: true,
    },
  },
} as const;

const LINK_SELECT = {
  id: true,
  productId: true,
  platformName: true,
  platformLogoUrl: true,
  price: true,
  currency: true,
  productUrl: true,
  inStock: true,
  lastCheckedAt: true,
} as const;

/** 상품 단건 조회 (스타일 정보 포함) */
export const getProductById = (id: string) =>
  withCache(`product:${id}`, CACHE_TTL.PRODUCT_DETAIL, () =>
    prisma.similarProduct.findUnique({
      where: { id },
      select: PRODUCT_DETAIL_SELECT,
    }),
  );

/** 구매처 목록 + 스테일 여부 */
export interface ProductLinksResult {
  links: PurchaseLink[];
  stale: boolean;
  /** 가장 오래전에 확인된 링크의 확인 시각 (ISO). 링크가 없으면 null */
  oldestCheckedAt: string | null;
}

/** 상품 구매처 목록 (스테일 감지 포함) */
export const getProductLinks = async (
  productId: string,
  sort: "price" | "recent" = "recent",
): Promise<ProductLinksResult> => {
  const cacheKey = buildCacheKey(`product:${productId}:links`, { sort });

  const orderBy = sort === "price"
    ? { price: "asc" as const }
    : { lastCheckedAt: "desc" as const };

  const links = await withCache(cacheKey, CACHE_TTL.PRICE, () =>
    prisma.purchaseLink.findMany({
      where: { productId },
      orderBy: [{ inStock: "desc" }, orderBy],
      select: LINK_SELECT,
    }),
  );

  if (links.length === 0) return { links, stale: false, oldestCheckedAt: null };

  // lastCheckedAt 기반 스테일 감지
  const oldestMs = Math.min(...links.map((link) => new Date(link.lastCheckedAt).getTime()));

  return {
    links,
    stale: Date.now() - oldestMs > STALE_THRESHOLD_MS,
    oldestCheckedAt: new Date(oldestMs).toISOString(),
  };
};

/**
 * SimilarProduct의 representativePrice를 재고 있는 PurchaseLink 최저가로 맞춘다.
 * 재고 있는 링크가 없으면 0 (목록·검색에서 제외됨).
 * 구매처가 바뀌는 모든 경로(크롤러, 관리자 CUD)에서 호출해 대표가격의 기준을 하나로 유지한다.
 *
 * @returns 상품이 속한 스타일 id (캐시 무효화용)
 */
export const syncRepresentativePrice = async (productId: string): Promise<string> => {
  const cheapest = await prisma.purchaseLink.findFirst({
    where: { productId, inStock: true },
    select: { price: true },
    orderBy: { price: "asc" },
  });

  const product = await prisma.similarProduct.update({
    where: { id: productId },
    data: { representativePrice: cheapest?.price ?? 0 },
    select: { styleId: true },
  });
  return product.styleId;
};
