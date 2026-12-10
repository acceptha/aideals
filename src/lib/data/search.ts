// src/lib/data/search.ts — 검색 데이터 접근 레이어

import { withCache, buildCacheKey, CACHE_TTL } from "@/lib/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

interface SearchResult {
  celebStyles: { id: string; celebName: string; imageUrl: string; categoryId: string }[];
  products: { id: string; brandName: string; productName: string; productImageUrl: string; representativePrice: number }[];
}

/** 타입별 최대 결과 수 */
const MAX_RESULTS = 20;

/** 통합 검색 (셀럽 + 브랜드/상품) */
export const searchAll = (query: string, type?: "celeb" | "brand" | "product") => {
  // 검색은 대소문자를 구분하지 않으므로(mode: "insensitive") 키도 정규화해 같은 결과를 공유한다.
  // 쿼리에는 원래 검색어를 그대로 쓴다. 앞뒤 공백은 호출 측(API Route)이 이미 제거한다.
  const cacheKey = buildCacheKey("search", { q: query.trim().toLowerCase(), type });

  const searchCelebs = !type || type === "celeb";
  const productConditions: Prisma.SimilarProductWhereInput[] = [];
  if (!type || type === "brand") {
    productConditions.push({ brandName: { contains: query, mode: "insensitive" } });
  }
  if (!type || type === "product") {
    productConditions.push({ productName: { contains: query, mode: "insensitive" } });
  }

  return withCache(cacheKey, CACHE_TTL.LIST, async (): Promise<SearchResult> => {
    // 셀럽·상품 검색은 서로 독립이므로 동시에 실행한다
    const [celebStyles, products] = await Promise.all([
      searchCelebs
        ? prisma.celebStyle.findMany({
            where: { celebName: { contains: query, mode: "insensitive" } },
            select: { id: true, celebName: true, imageUrl: true, categoryId: true },
            orderBy: [{ createdAt: "desc" }, { id: "asc" }],
            take: MAX_RESULTS,
          })
        : [],
      productConditions.length > 0
        ? prisma.similarProduct.findMany({
            where: { OR: productConditions, representativePrice: { gt: 0 } },
            select: {
              id: true,
              brandName: true,
              productName: true,
              productImageUrl: true,
              representativePrice: true,
            },
            orderBy: [{ similarityScore: "desc" }, { id: "asc" }],
            take: MAX_RESULTS,
          })
        : [],
    ]);

    return { celebStyles, products };
  });
};
