// src/utils/priceRange.ts — 가격대 쿼리 값 파싱

/**
 * "30000-50000", "200000-" 형태의 가격대를 파싱한다. 숫자가 아니면 해당 경계는 무시한다.
 * 하한은 포함, 상한은 미포함이다 (getStyleProducts 참조)
 */
export const parsePriceRange = (range: string | null): { minPrice?: number; maxPrice?: number } => {
  if (!range) return {};
  const [minStr = "", maxStr = ""] = range.split("-");
  const toPrice = (value: string): number | undefined =>
    /^\d+$/.test(value) ? Number(value) : undefined;
  return { minPrice: toPrice(minStr), maxPrice: toPrice(maxStr) };
};
