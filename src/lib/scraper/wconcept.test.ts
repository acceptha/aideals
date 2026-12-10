import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import {
  parseWconceptProductDetail,
  wconceptScraper,
} from "./wconcept";

const readFixture = (filename: string): string =>
  readFileSync(resolve(__dirname, "__fixtures__", filename), "utf-8");

// ─── parseWconceptProductDetail ───

// fixture는 실제 W컨셉 응답에서 발췌한 것이다 (__fixtures__ 파일 상단 주석 참고)
describe("parseWconceptProductDetail", () => {
  const html = readFixture("wconcept-product-detail.html");
  const soldOutHtml = readFixture("wconcept-product-detail-soldout.html");

  it("판매 중인 상품의 정보를 추출한다", () => {
    const product = parseWconceptProductDetail(html);

    expect(product).toEqual({
      productName: "[한정특가/26년형] 지티스 변색없는 접이식 전기포트 라면 여행용 캠핑 햇반",
      brandName: "지티스",
      price: 31146,
      imageUrl:
        "https://product-image.wconcept.co.kr/productimg/image/img2/00/307500000_OP90503.jpg",
      productUrl: "",
      inStock: true,
    });
  });

  it("할인율이 아닌 판매가를 가격으로 읽는다", () => {
    // 품절 fixture: 정가 128,000 / 할인율 56% / 판매가 56,320
    expect(parseWconceptProductDetail(soldOutHtml)!.price).toBe(56320);
  });

  it("SOLD OUT 버튼이 있으면 inStock을 false로 반환한다", () => {
    const product = parseWconceptProductDetail(soldOutHtml);

    expect(product!.productName).toBe("P_LABEL 스웨트 팬츠 MW2SL024_BEG");
    expect(product!.brandName).toBe("플레이블");
    expect(product!.inStock).toBe(false);
  });

  it("필수 필드가 누락되면 null을 반환한다", () => {
    expect(parseWconceptProductDetail("<div>empty</div>")).toBeNull();
  });

  it("빈 HTML이면 null을 반환한다", () => {
    expect(parseWconceptProductDetail("")).toBeNull();
  });
});

// ─── wconceptScraper 객체 ───

describe("wconceptScraper", () => {
  it("platform이 'wconcept'이다", () => {
    expect(wconceptScraper.platform).toBe("wconcept");
  });

  it("displayName이 'W컨셉'이다", () => {
    expect(wconceptScraper.displayName).toBe("W컨셉");
  });
});
