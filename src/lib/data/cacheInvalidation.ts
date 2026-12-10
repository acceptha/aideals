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
import { syncRepresentativePrice } from "@/lib/data/products";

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

/** 구매처가 바뀐 상품의 대표가격을 다시 계산하고 관련 캐시를 무효화한다 */
export const refreshProductPricing = async (productId: string): Promise<void> => {
  const styleId = await syncRepresentativePrice(productId);
  await invalidateProduct(productId, styleId);
};

/**
 * 여러 상품의 대표가격을 한꺼번에 다시 계산한다 (크롤러용).
 * 한 상품의 실패가 나머지를 막지 않도록 개별 처리하고, 실패 목록을 반환한다.
 * 스타일별 유사 상품 목록은 스타일당 한 번, 검색은 전체에서 한 번만 무효화한다.
 */
export const refreshProductsPricing = async (
  productIds: Iterable<string>,
): Promise<PricingRefreshFailure[]> => {
  const failures: PricingRefreshFailure[] = [];
  const styleIds = new Set<string>();

  for (const productId of productIds) {
    try {
      styleIds.add(await syncRepresentativePrice(productId));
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
