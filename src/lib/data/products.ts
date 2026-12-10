// src/lib/data/products.ts — 상품 데이터 접근 레이어

import type { Prisma } from "@prisma/client";
import { withCache, buildCacheKey, CACHE_TTL } from "@/lib/cache";
import { prisma } from "@/lib/prisma";
import type { PurchaseLink } from "@/types";

/** 대표가격 동기화가 잠금 문장에서 읽는 행 (갱신 전 대표가격) */
interface LockedProductRow {
  previousPrice: number;
}

/** 대표가격 동기화의 RETURNING 결과 행 */
interface SyncedProductRow {
  styleId: string;
  price: number;
}

/** 대표가격 동기화 결과 */
export interface RepresentativePriceSync {
  /** 상품이 속한 스타일 id (캐시 무효화용) */
  styleId: string;
  /** 이번 동기화로 대표가격이 실제로 바뀌었는지 */
  priceChanged: boolean;
}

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
 * 상품 행을 먼저 잠근 뒤 최저가 조회와 갱신을 한 문장으로 처리한다.
 * READ COMMITTED에서는 문장의 스냅샷이 시작 시점에 고정되므로, 잠금 없이 UPDATE만 실행하면
 * 행 잠금을 기다린 뒤에도 다른 쓰기(크롤러·관리자)가 커밋하기 전의 최저가를 기록할 수 있다.
 * 잠금을 얻은 다음 문장에서 계산하면 같은 상품에 대한 동기화가 직렬화되어 마지막 동기화가
 * 항상 커밋된 구매처 전체를 본다.
 * 테이블·컬럼명은 prisma/schema.prisma의 @@map/@map과 맞춘다.
 *
 * @param client - 구매처 쓰기와 같은 트랜잭션에서 실행하려면 트랜잭션 클라이언트를 넘긴다.
 *                 생략하면 자체 트랜잭션을 연다
 * @returns 스타일 id와, 대표가격이 실제로 바뀌었는지 (갱신 전 값은 잠금 문장에서 함께 읽는다)
 * @throws 상품이 없으면 에러 (트랜잭션 안이라면 함께 롤백된다)
 */
export const syncRepresentativePriceDetailed = async (
  productId: string,
  client?: Prisma.TransactionClient,
): Promise<RepresentativePriceSync> => {
  if (!client) {
    return prisma.$transaction((tx) => syncRepresentativePriceDetailed(productId, tx));
  }

  const locked = await client.$queryRaw<LockedProductRow[]>`
    SELECT "representative_price" AS "previousPrice"
    FROM "similar_products" WHERE "id" = ${productId} FOR UPDATE
  `;

  const rows = await client.$queryRaw<SyncedProductRow[]>`
    UPDATE "similar_products"
    SET "representative_price" = COALESCE(
      (
        SELECT MIN("price")
        FROM "purchase_links"
        WHERE "product_id" = ${productId} AND "in_stock"
      ),
      0
    )
    WHERE "id" = ${productId}
    RETURNING "style_id" AS "styleId", "representative_price" AS "price"
  `;

  const product = rows[0];
  if (!product) throw new Error(`대표가격을 갱신할 상품을 찾을 수 없습니다: ${productId}`);
  return {
    styleId: product.styleId,
    priceChanged: locked[0]?.previousPrice !== product.price,
  };
};

/**
 * syncRepresentativePriceDetailed와 같은 동기화를 수행하고 스타일 id만 반환한다.
 * 대표가격이 바뀌었는지 알 필요가 없는 쓰기 경로(관리자 CUD, 시드)에서 쓴다.
 *
 * @returns 상품이 속한 스타일 id (캐시 무효화용)
 */
export const syncRepresentativePrice = async (
  productId: string,
  client?: Prisma.TransactionClient,
): Promise<string> => (await syncRepresentativePriceDetailed(productId, client)).styleId;
