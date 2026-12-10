import { describe, it, expect } from "vitest";
import { getLowestInStockPrice, isLowestPriceLink } from "./price";

const link = (price: number, inStock = true) => ({ price, inStock });

/** 컴포넌트가 행마다 하는 판정을 그대로 재현한다: 목록에서 최저가를 구한 뒤 각 링크에 적용 */
const lowestFlags = (links: { price: number; inStock: boolean }[]): boolean[] => {
  const lowestPrice = getLowestInStockPrice(links);
  return links.map((l) => isLowestPriceLink(l, lowestPrice));
};

describe("getLowestInStockPrice", () => {
  it("재고 있는 링크 중 가장 낮은 가격을 반환한다", () => {
    expect(getLowestInStockPrice([link(50000), link(42000), link(45000)])).toBe(42000);
  });

  it("가장 싼 링크가 품절이면 재고 있는 링크 중에서 최저가를 고른다", () => {
    expect(getLowestInStockPrice([link(30000, false), link(45000), link(50000)])).toBe(45000);
  });

  it("모든 링크가 품절이면 null을 반환한다", () => {
    expect(getLowestInStockPrice([link(30000, false), link(45000, false)])).toBeNull();
  });

  it("링크가 없으면 null을 반환한다", () => {
    expect(getLowestInStockPrice([])).toBeNull();
  });

  it("재고 있는 링크가 하나뿐이면 그 가격을 반환한다", () => {
    expect(getLowestInStockPrice([link(45000)])).toBe(45000);
  });
});

describe("isLowestPriceLink", () => {
  it("최저가 링크만 강조 대상으로 판정한다", () => {
    expect(lowestFlags([link(50000), link(42000), link(45000)])).toEqual([false, true, false]);
  });

  it("가장 싼 링크가 품절이면 그 링크는 강조하지 않고 재고 있는 최저가를 강조한다", () => {
    expect(lowestFlags([link(30000, false), link(45000), link(50000)])).toEqual([
      false,
      true,
      false,
    ]);
  });

  it("최저가가 같은 링크가 둘이면 둘 다 강조한다", () => {
    expect(lowestFlags([link(42000), link(50000), link(42000)])).toEqual([true, false, true]);
  });

  it("최저가와 가격이 같아도 품절인 링크는 강조하지 않는다", () => {
    expect(lowestFlags([link(42000), link(42000, false)])).toEqual([true, false]);
  });

  it("모든 링크가 품절이면 어떤 링크도 강조하지 않는다", () => {
    expect(lowestFlags([link(30000, false), link(45000, false)])).toEqual([false, false]);
  });
});
