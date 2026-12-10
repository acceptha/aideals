import { describe, it, expect } from "vitest";
import { formatPrice, formatRepresentativePrice } from "./format";

describe("formatPrice", () => {
  it("천 단위 구분 기호와 원을 붙인다", () => {
    expect(formatPrice(29900)).toBe("29,900원");
    expect(formatPrice(0)).toBe("0원");
  });

  it("백만 단위 이상은 구분 기호를 세 자리마다 넣는다", () => {
    expect(formatPrice(1234567)).toBe("1,234,567원");
  });
});

describe("formatRepresentativePrice", () => {
  it("대표가격이 있으면 formatPrice와 같은 문자열을 반환한다", () => {
    expect(formatRepresentativePrice(129000)).toBe("129,000원");
  });

  it("대표가격이 0이면 0원 대신 null을 반환한다", () => {
    expect(formatRepresentativePrice(0)).toBeNull();
  });

  it("음수처럼 잘못된 값도 가격으로 표시하지 않는다", () => {
    expect(formatRepresentativePrice(-1)).toBeNull();
  });
});
