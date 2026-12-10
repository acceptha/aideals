// src/utils/priceRange.test.ts
import { describe, it, expect } from "vitest";
import { parsePriceRange } from "./priceRange";

// toStrictEqual을 쓴다: { minPrice: undefined }와 {}를 구분해 "값이 없음"과 "경계 무시"를 따로 고정한다.
describe("parsePriceRange", () => {
  describe("정상 형식", () => {
    it("30000-50000은 하한과 상한을 모두 숫자로 돌려준다", () => {
      expect(parsePriceRange("30000-50000")).toStrictEqual({ minPrice: 30000, maxPrice: 50000 });
    });

    it("200000-처럼 상한이 비면 하한만 돌려준다", () => {
      expect(parsePriceRange("200000-")).toStrictEqual({ minPrice: 200000, maxPrice: undefined });
    });

    it("-50000처럼 하한이 비면 상한만 돌려준다", () => {
      expect(parsePriceRange("-50000")).toStrictEqual({ minPrice: undefined, maxPrice: 50000 });
    });

    it("0-30000의 하한 0은 버리지 않고 0으로 돌려준다", () => {
      expect(parsePriceRange("0-30000")).toStrictEqual({ minPrice: 0, maxPrice: 30000 });
    });

    it("구분자 없이 숫자만 오면 하한으로 본다", () => {
      expect(parsePriceRange("30000")).toStrictEqual({ minPrice: 30000, maxPrice: undefined });
    });
  });

  describe("값이 없는 경우", () => {
    it("빈 문자열이면 빈 객체를 돌려준다", () => {
      expect(parsePriceRange("")).toStrictEqual({});
    });

    it("null이면 빈 객체를 돌려준다", () => {
      expect(parsePriceRange(null)).toStrictEqual({});
    });

    it("구분자만 오면 두 경계 모두 무시한다", () => {
      expect(parsePriceRange("-")).toStrictEqual({ minPrice: undefined, maxPrice: undefined });
    });
  });

  describe("숫자가 아닌 경계", () => {
    it("abc-1은 숫자가 아닌 하한만 무시하고 상한 1은 쓴다", () => {
      expect(parsePriceRange("abc-1")).toStrictEqual({ minPrice: undefined, maxPrice: 1 });
    });

    it("1-abc는 숫자가 아닌 상한만 무시한다", () => {
      expect(parsePriceRange("1-abc")).toStrictEqual({ minPrice: 1, maxPrice: undefined });
    });

    it.each(["1.5-2.5", "1e3-2e3", " 100- 200", "0x10-0x20", "Infinity-NaN"])(
      "%s처럼 숫자만으로 이뤄지지 않은 경계는 모두 무시한다",
      (range) => {
        expect(parsePriceRange(range)).toStrictEqual({ minPrice: undefined, maxPrice: undefined });
      },
    );
  });

  describe("현재 동작을 고정하는 경계 사례", () => {
    // 아래 사례는 검증이 아니라 "지금 이렇게 동작한다"는 기록이다. 바꾸려면 의도를 정한 뒤 테스트와 함께 바꾼다.
    it("하한이 상한보다 커도 뒤집거나 버리지 않고 그대로 돌려준다 (조회 결과는 0건이 된다)", () => {
      expect(parsePriceRange("50000-30000")).toStrictEqual({ minPrice: 50000, maxPrice: 30000 });
    });

    it("음수 하한 -100-200은 부호가 구분자로 읽혀 상한 100으로 해석된다", () => {
      expect(parsePriceRange("-100-200")).toStrictEqual({ minPrice: undefined, maxPrice: 100 });
    });

    it("음수 상한 100--200은 상한이 비어 하한 100만 남는다", () => {
      expect(parsePriceRange("100--200")).toStrictEqual({ minPrice: 100, maxPrice: undefined });
    });

    it("세 번째 이후 구간은 무시한다", () => {
      expect(parsePriceRange("100-200-300")).toStrictEqual({ minPrice: 100, maxPrice: 200 });
    });
  });
});
