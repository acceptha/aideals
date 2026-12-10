// src/lib/domain.ts
// 도메인 허용값과 표시 라벨 (성별, 시즌, 이미지 폴더, 정렬).
// 클라이언트 컴포넌트도 import하므로 서버 전용 모듈(Prisma 등)을 import하지 않는다.
// DB 컬럼은 String이므로, 쓰기 경로(관리자 액션·API)에서 이 목록으로 검증한다.

export const GENDERS = ["male", "female"] as const;
export type Gender = (typeof GENDERS)[number];

export const SEASONS = ["spring", "summer", "fall", "winter"] as const;
export type Season = (typeof SEASONS)[number];

/** 스타일 색상. 필터(FilterBar)와 관리자 입력이 같은 목록을 써야 필터가 매칭된다. 값이 곧 표시 라벨이다 */
export const COLORS = [
  "블랙", "화이트", "베이지", "그레이", "네이비",
  "브라운", "레드", "블루", "그린", "핑크",
] as const;
export type Color = (typeof COLORS)[number];

export const IMAGE_FOLDERS = ["styles", "products", "platforms", "categories"] as const;
export type ImageFolder = (typeof IMAGE_FOLDERS)[number];

// 라벨은 허용값 외의 레거시 값(unisex, all)도 표시할 수 있도록 string 키로 둔다
export const GENDER_LABEL: Record<string, string> = {
  male: "남성",
  female: "여성",
  unisex: "공용",
};

export const SEASON_LABEL: Record<string, string> = {
  spring: "봄",
  summer: "여름",
  fall: "가을",
  winter: "겨울",
  all: "사계절",
};

/**
 * 스타일 목록 정렬.
 * - season: 현재 계절 우선 → 최신순 (기본값. API에서는 sort를 생략했을 때만 적용된다)
 * - createdAt_desc: 최신순
 * - celebName_asc: 셀럽명 가나다순
 */
export const STYLE_API_SORTS = ["createdAt_desc", "celebName_asc"] as const;
export type StyleApiSort = (typeof STYLE_API_SORTS)[number];

export const DEFAULT_STYLE_SORT = "season";
export const STYLE_SORTS = [DEFAULT_STYLE_SORT, ...STYLE_API_SORTS] as const;
export type StyleSort = (typeof STYLE_SORTS)[number];

/** 유사 상품 정렬 (data 계층·페이지 URL의 sort 값) */
export const PRODUCT_SORTS = ["similarity", "price_asc", "price_desc", "brand"] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];

export const DEFAULT_PRODUCT_SORT: ProductSort = "similarity";

export const PRODUCT_SORT_LABEL: Record<ProductSort, string> = {
  similarity: "유사도순",
  price_asc: "낮은 가격순",
  price_desc: "높은 가격순",
  brand: "브랜드순",
};

/** GET /api/styles/:id/products 가 받는 sort 값 (페이지와 달리 가격은 오름차순 price 하나뿐이다) */
export const PRODUCT_API_SORTS = ["price", "brand", "similarity"] as const;
export type ProductApiSort = (typeof PRODUCT_API_SORTS)[number];

/** API의 sort 값 → 유사 상품 정렬 키 */
export const PRODUCT_API_SORT_MAP: Record<ProductApiSort, ProductSort> = {
  price: "price_asc",
  brand: "brand",
  similarity: "similarity",
};

export const isGender = (value: string): value is Gender =>
  (GENDERS as readonly string[]).includes(value);

export const isProductSort = (value: string): value is ProductSort =>
  (PRODUCT_SORTS as readonly string[]).includes(value);

export const isColor = (value: string): value is Color =>
  (COLORS as readonly string[]).includes(value);

export const isImageFolder = (value: string): value is ImageFolder =>
  (IMAGE_FOLDERS as readonly string[]).includes(value);

/** http(s) URL만 허용한다 (javascript:, data: 등이 href로 렌더링되는 것을 막는다) */
export const isHttpUrl = (value: string): boolean => {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
};
