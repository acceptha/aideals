// src/lib/data/styles.ts — 스타일 데이터 접근 레이어

import { Prisma } from "@prisma/client";
import { withCache, buildCacheKey, CACHE_TTL } from "@/lib/cache";
import { prisma } from "@/lib/prisma";
import { getPrioritySeasons } from "@/utils/season";
import type { CelebStyle, SimilarProduct } from "@/types";

const STYLE_SELECT = {
  id: true,
  celebName: true,
  imageUrl: true,
  categoryId: true,
  colors: true,
  gender: true,
  season: true,
  sourceUrl: true,
  photographer: true,
  sourceName: true,
  licenseType: true,
  createdAt: true,
} as const;

const PRODUCT_SELECT = {
  id: true,
  styleId: true,
  brandName: true,
  productName: true,
  productImageUrl: true,
  representativePrice: true,
  similarityScore: true,
  createdAt: true,
} as const;

/**
 * 스타일 목록 정렬.
 * - season: 현재 계절 우선 → 최신순 (기본)
 * - createdAt_desc: 최신순
 * - celebName_asc: 셀럽명 가나다순
 */
export type StyleSort = "season" | "createdAt_desc" | "celebName_asc";

export interface GetStylesPageParams {
  categoryId?: string;
  gender?: string;
  /** 쉼표로 구분한 색상 목록. 하나라도 포함하면 매칭 */
  color?: string;
  sort?: StyleSort;
  page: number;
  limit: number;
}

export interface StylesPage {
  styles: CelebStyle[];
  total: number;
}

/**
 * 현재 계절 우선 정렬로 한 페이지의 id만 조회한다.
 * Prisma orderBy로는 CASE 정렬을 표현할 수 없어 id 조회만 raw SQL로 처리한다.
 */
const findSeasonSortedIds = async (
  params: GetStylesPageParams,
  colors: string[],
): Promise<string[]> => {
  const conditions: Prisma.Sql[] = [];
  if (params.categoryId) conditions.push(Prisma.sql`category_id = ${params.categoryId}`);
  if (params.gender) conditions.push(Prisma.sql`gender = ${params.gender}`);
  if (colors.length > 0) conditions.push(Prisma.sql`colors && ${colors}::text[]`);

  const where = conditions.length > 0
    ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`
    : Prisma.empty;

  // 우선 시즌 목록의 순서가 곧 정렬 가중치다. 목록에 없는 시즌은 맨 뒤로 보낸다.
  const seasons = getPrioritySeasons();
  const seasonRank = seasons.length > 0
    ? Prisma.sql`COALESCE(array_position(${seasons}::text[], season), 99)`
    : Prisma.sql`0`;

  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id
    FROM celeb_styles
    ${where}
    ORDER BY ${seasonRank}, created_at DESC, id
    LIMIT ${params.limit} OFFSET ${(params.page - 1) * params.limit}
  `;
  return rows.map((row) => row.id);
};

/** 스타일 목록 한 페이지 + 총 건수 (필터·정렬·페이지 조건별 캐시) */
export const getStylesPage = (params: GetStylesPageParams): Promise<StylesPage> => {
  const sort = params.sort ?? "season";
  const colors = params.color ? params.color.split(",").filter(Boolean) : [];

  const where: Prisma.CelebStyleWhereInput = {};
  if (params.categoryId) where.categoryId = params.categoryId;
  if (params.gender) where.gender = params.gender;
  if (colors.length > 0) where.colors = { hasSome: colors };

  const cacheKey = buildCacheKey("styles:list", {
    categoryId: params.categoryId,
    gender: params.gender,
    color: colors.join(",") || undefined,
    sort,
    // 계절 우선순위는 달이 바뀌면 달라지므로 키에 포함한다
    seasons: sort === "season" ? getPrioritySeasons().join(",") : undefined,
    page: params.page,
    limit: params.limit,
  });

  return withCache(cacheKey, CACHE_TTL.LIST, async () => {
    const total = await prisma.celebStyle.count({ where });
    if (total === 0) return { styles: [], total };

    if (sort === "season") {
      const ids = await findSeasonSortedIds(params, colors);
      const rows = await prisma.celebStyle.findMany({
        where: { id: { in: ids } },
        select: STYLE_SELECT,
      });
      const byId = new Map(rows.map((row) => [row.id, row]));
      const styles = ids.flatMap((id) => byId.get(id) ?? []);
      return { styles, total };
    }

    const styles = await prisma.celebStyle.findMany({
      where,
      orderBy: sort === "celebName_asc"
        ? [{ celebName: "asc" }, { id: "asc" }]
        : [{ createdAt: "desc" }, { id: "asc" }],
      skip: (params.page - 1) * params.limit,
      take: params.limit,
      select: STYLE_SELECT,
    });
    return { styles, total };
  });
};

/** 스타일 단건 조회 */
export const getStyleById = (id: string): Promise<CelebStyle | null> =>
  withCache(`style:${id}`, CACHE_TTL.STYLE_DETAIL, () =>
    prisma.celebStyle.findUnique({
      where: { id },
      select: STYLE_SELECT,
    }),
  );

export const PRODUCT_SORTS = ["similarity", "price_asc", "price_desc", "brand"] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];

export const isProductSort = (value: string): value is ProductSort =>
  (PRODUCT_SORTS as readonly string[]).includes(value);

const PRODUCT_ORDER_BY: Record<ProductSort, Prisma.SimilarProductOrderByWithRelationInput> = {
  similarity: { similarityScore: "desc" },
  price_asc: { representativePrice: "asc" },
  price_desc: { representativePrice: "desc" },
  brand: { brandName: "asc" },
};

interface GetStyleProductsFilter {
  minPrice?: number;
  maxPrice?: number;
  sort?: ProductSort;
}

/** 스타일의 유사 상품 목록 (대표가격 0 = 구매 가능한 링크 없음 → 제외) */
export const getStyleProducts = (
  styleId: string,
  filter: GetStyleProductsFilter = {},
): Promise<SimilarProduct[]> => {
  const sort = filter.sort ?? "similarity";
  const cacheKey = buildCacheKey(`style:${styleId}:products`, {
    minPrice: filter.minPrice,
    maxPrice: filter.maxPrice,
    sort,
  });

  const where: Prisma.SimilarProductWhereInput = {
    styleId,
    representativePrice: {
      gt: 0,
      ...(filter.minPrice !== undefined && { gte: filter.minPrice }),
      ...(filter.maxPrice !== undefined && { lte: filter.maxPrice }),
    },
  };

  return withCache(cacheKey, CACHE_TTL.LIST, () =>
    prisma.similarProduct.findMany({
      where,
      orderBy: [PRODUCT_ORDER_BY[sort], { id: "asc" }],
      select: PRODUCT_SELECT,
    }),
  );
};
