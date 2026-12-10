// src/lib/data/cacheInvalidation.ts — 쓰기 경로용 캐시 무효화
//
// 캐시 키는 data 계층의 각 조회 함수가 만든다. 쓰기 경로(관리자 CUD, 크롤러)는 패턴 문자열을
// 직접 쓰지 않고 이 파일의 "무엇이 바뀌었는지"를 나타내는 함수만 호출한다.
// 조회 함수의 키를 바꾸면 아래 CACHE_PATTERNS도 함께 맞춘다.
//
//   키                                    만드는 곳
//   categories:all                        categories.ts getCategories
//   category:<id>                         categories.ts getCategoryById
//   styles:list:<params>                  styles.ts getStylesPage
//   style:<id>                            styles.ts getStyleById
//   style:<id>:products:<params>          styles.ts getStyleProducts
//   product:<id>                          products.ts getProductById (부모 스타일의 celebName·imageUrl 포함)
//   product:<id>:links:<params>           products.ts getProductLinks
//   search:<params>                       search.ts searchAll (스타일·상품을 모두 담는다)

import { invalidateCache } from "@/lib/cache";
import { syncRepresentativePriceDetailed } from "@/lib/data/products";

/** 여러 상품의 대표가격 갱신 중 실패한 건 */
export interface PricingRefreshFailure {
  productId: string;
  error: string;
}

const CACHE_PATTERNS = {
  categoryList: "categories:*",
  category: (id: string) => `category:${id}`,
  styleLists: "styles:list*",
  /** 스타일 상세 + 그 스타일의 유사 상품 목록 */
  style: (id: string) => `style:${id}*`,
  styleProducts: (styleId: string) => `style:${styleId}:products*`,
  /** 상품 상세 + 구매처 목록 */
  product: (id: string) => `product:${id}*`,
  search: "search:*",
} as const;

const invalidateAll = async (patterns: string[]): Promise<void> => {
  await Promise.all(patterns.map((pattern) => invalidateCache(pattern)));
};

/** 검색 결과 캐시 전체. 검색어별로 키가 갈려 있어 특정 스타일·상품만 골라 지울 수 없다 */
export const invalidateSearch = (): Promise<void> =>
  invalidateCache(CACHE_PATTERNS.search);

/** 카테고리 생성·수정·삭제 후 */
export const invalidateCategory = (id: string): Promise<void> =>
  invalidateAll([CACHE_PATTERNS.categoryList, CACHE_PATTERNS.category(id)]);

/**
 * 스타일 생성·수정·삭제 후.
 * 스타일 목록, 해당 스타일 상세·유사 상품 목록, 검색을 무효화한다.
 *
 * @param productIds - 이 스타일에 속한 상품 id. 상품 상세 캐시가 스타일의 celebName·imageUrl을
 *   담고 있으므로 스타일을 수정할 때는 넘겨야 한다. (생성·삭제 시점에는 속한 상품이 없다)
 */
export const invalidateStyle = (id: string, productIds: string[] = []): Promise<void> =>
  invalidateAll([
    CACHE_PATTERNS.styleLists,
    CACHE_PATTERNS.style(id),
    ...productIds.map(CACHE_PATTERNS.product),
    CACHE_PATTERNS.search,
  ]);

/**
 * 상품 생성·수정·삭제 후.
 * 상품 상세·구매처 목록, 부모 스타일의 유사 상품 목록, 검색을 무효화한다.
 * (스타일 목록·상세 캐시는 상품 정보를 담지 않으므로 대상이 아니다)
 */
export const invalidateProduct = (productId: string, styleId: string): Promise<void> =>
  invalidateAll([
    CACHE_PATTERNS.product(productId),
    CACHE_PATTERNS.styleProducts(styleId),
    CACHE_PATTERNS.search,
  ]);

/**
 * 여러 상품의 대표가격을 한꺼번에 다시 계산한다 (크롤러용).
 * 한 상품의 실패가 나머지를 막지 않도록 개별 처리하고, 실패 목록을 반환한다.
 * 스타일별 유사 상품 목록은 스타일당 한 번, 검색은 전체에서 한 번만 무효화한다.
 * (관리자 구매처 CUD는 구매처 쓰기와 대표가격 갱신을 한 트랜잭션으로 묶어야 하므로
 *  admin.ts에서 직접 처리하고, 커밋 후 invalidateProduct를 호출한다)
 *
 * @param productIds - 대표가격을 다시 계산할 상품. 전부 동기화한다
 * @param linkChangedProductIds - 구매처 데이터(가격·재고)가 바뀐 상품. 넘기면 이 집합에 있거나
 *   동기화로 대표가격이 실제로 바뀐 상품만 캐시를 무효화한다 (바뀐 게 없는 상품의 캐시는 그대로 둔다).
 *   생략하면 동기화한 상품 전부를 무효화한다
 */
export const refreshProductsPricing = async (
  productIds: Iterable<string>,
  linkChangedProductIds?: ReadonlySet<string>,
): Promise<PricingRefreshFailure[]> => {
  const failures: PricingRefreshFailure[] = [];
  const styleIds = new Set<string>();

  for (const productId of productIds) {
    try {
      const { styleId, priceChanged } = await syncRepresentativePriceDetailed(productId);
      const unchanged =
        linkChangedProductIds !== undefined &&
        !linkChangedProductIds.has(productId) &&
        !priceChanged;
      if (unchanged) continue;

      styleIds.add(styleId);
      await invalidateCache(CACHE_PATTERNS.product(productId));
    } catch (err) {
      failures.push({
        productId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (styleIds.size > 0) {
    await invalidateAll([
      ...Array.from(styleIds, CACHE_PATTERNS.styleProducts),
      CACHE_PATTERNS.search,
    ]);
  }

  return failures;
};
