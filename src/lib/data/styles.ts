// src/lib/data/styles.ts — 스타일 데이터 접근 레이어

import { Prisma } from "@prisma/client";
import { withCache, buildCacheKey, CACHE_TTL } from "@/lib/cache";
import {
  DEFAULT_PRODUCT_SORT,
  DEFAULT_STYLE_SORT,
  type ProductSort,
  type StyleSort,
} from "@/lib/domain";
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

export interface GetStylesPageParams {
  categoryId?: string;
  gender?: string;
  /** 쉼표로 구분한 색상 목록. 하나라도 포함하면 매칭 */
  color?: string;
  /** 정렬 값과 의미는 `STYLE_SORTS`(src/lib/domain.ts) 참조. 생략하면 계절 우선 */
  sort?: StyleSort;
  page: number;
  limit: number;
}

export interface StylesPage {
  styles: CelebStyle[];
  total: number;
}

/** raw SQL이 돌려주는 행. 별칭으로 STYLE_SELECT와 같은 필드명을 맞춘다 (createdAt은 Date로 온다) */
interface SeasonSortedRow {
  id: string;
  celebName: string;
  imageUrl: string;
  categoryId: string;
  colors: string[];
  gender: string;
  season: string;
  sourceUrl: string | null;
  photographer: string | null;
  sourceName: string | null;
  licenseType: string | null;
  createdAt: Date;
}

/** 쉼표 구분 색상을 정렬·중복 제거한다. 순서만 다른 요청이 같은 캐시 키와 같은 쿼리를 쓰게 한다 */
const normalizeColors = (color: string | undefined): string[] =>
  color ? [...new Set(color.split(",").filter(Boolean))].sort() : [];

/**
 * 현재 계절 우선 정렬로 한 페이지를 조회한다.
 * Prisma orderBy로는 CASE 정렬을 표현할 수 없어 raw SQL로 처리한다.
 * SELECT 목록은 STYLE_SELECT와 같은 필드·같은 이름을 유지해야 한다 (컬럼명은 schema.prisma의 @map 기준).
 */
const findSeasonSortedStyles = (
  params: GetStylesPageParams,
  colors: string[],
  seasons: string[],
): Promise<SeasonSortedRow[]> => {
  const conditions: Prisma.Sql[] = [];
  if (params.categoryId) conditions.push(Prisma.sql`category_id = ${params.categoryId}`);
  if (params.gender) conditions.push(Prisma.sql`gender = ${params.gender}`);
  if (colors.length > 0) conditions.push(Prisma.sql`colors && ${colors}::text[]`);

  const where = conditions.length > 0
    ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`
    : Prisma.empty;

  // 우선 시즌 목록의 순서가 곧 정렬 가중치다. 목록에 없는 시즌은 맨 뒤로 보낸다.
  const seasonRank = seasons.length > 0
    ? Prisma.sql`COALESCE(array_position(${seasons}::text[], season), 99)`
    : Prisma.sql`0`;

  return prisma.$queryRaw<SeasonSortedRow[]>`
    SELECT
      id,
      celeb_name AS "celebName",
      image_url AS "imageUrl",
      category_id AS "categoryId",
      colors,
      gender,
      season,
      source_url AS "sourceUrl",
      photographer,
      source_name AS "sourceName",
      license_type AS "licenseType",
      created_at AS "createdAt"
    FROM celeb_styles
    ${where}
    ORDER BY ${seasonRank}, created_at DESC, id
    LIMIT ${params.limit} OFFSET ${(params.page - 1) * params.limit}
  `;
};

/** 스타일 목록 한 페이지 + 총 건수 (필터·정렬·페이지 조건별 캐시) */
export const getStylesPage = (params: GetStylesPageParams): Promise<StylesPage> => {
  const sort = params.sort ?? DEFAULT_STYLE_SORT;
  const colors = normalizeColors(params.color);
  // 캐시 키와 쿼리가 같은 시즌 목록을 쓰도록 한 번만 계산한다
  const seasons = sort === "season" ? getPrioritySeasons() : [];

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
    seasons: sort === "season" ? seasons.join(",") : undefined,
    page: params.page,
    limit: params.limit,
  });

  // 건수와 페이지 조회는 서로 독립이라 동시에 보낸다 (캐시 미스 시 DB 왕복 1회 분량)
  return withCache(cacheKey, CACHE_TTL.LIST, async () => {
    if (sort === "season") {
      const [total, styles] = await Promise.all([
        prisma.celebStyle.count({ where }),
        findSeasonSortedStyles(params, colors, seasons),
      ]);
      return { styles, total };
    }

    const [total, styles] = await Promise.all([
      prisma.celebStyle.count({ where }),
      prisma.celebStyle.findMany({
        where,
        orderBy: sort === "celebName_asc"
          ? [{ celebName: "asc" }, { id: "asc" }]
          : [{ createdAt: "desc" }, { id: "asc" }],
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        select: STYLE_SELECT,
      }),
    ]);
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

const PRODUCT_ORDER_BY: Record<ProductSort, Prisma.SimilarProductOrderByWithRelationInput> = {
  similarity: { similarityScore: "desc" },
  price_asc: { representativePrice: "asc" },
  price_desc: { representativePrice: "desc" },
  brand: { brandName: "asc" },
};

interface GetStyleProductsFilter {
  /** 하한 (포함) */
  minPrice?: number;
  /** 상한 (미포함). 경계 가격이 두 구간에 동시에 잡히지 않도록 [minPrice, maxPrice)로 본다 */
  maxPrice?: number;
  sort?: ProductSort;
}

/** 스타일의 유사 상품 목록 (대표가격 0 = 구매 가능한 링크 없음 → 제외) */
export const getStyleProducts = (
  styleId: string,
  filter: GetStyleProductsFilter = {},
): Promise<SimilarProduct[]> => {
  const sort = filter.sort ?? DEFAULT_PRODUCT_SORT;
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
      ...(filter.maxPrice !== undefined && { lt: filter.maxPrice }),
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
