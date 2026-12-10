/**
 * 크롤러가 상품 상세 페이지에서 읽어 오는 값.
 * 크롤러는 구매처의 가격·재고만 갱신하므로 그 두 값만 담는다.
 * (상품명·브랜드 등 쓰지 않는 필드를 필수로 두면 해당 셀렉터만 바뀌어도 가격 갱신이 전부 실패한다)
 */
export interface ScrapedPrice {
  /** 판매가 (원 단위 정수, 0보다 큼) */
  price: number;
  /** 재고 여부 */
  inStock: boolean;
}

/**
 * 크롤러가 지원하는 플랫폼.
 * 실제 응답으로 파서를 검증한 플랫폼만 추가한다 (docs/crawler.md).
 */
export type ScraperPlatform = "wconcept";

/** 플랫폼별 크롤러 인터페이스 */
export interface PlatformScraper {
  /** 플랫폼 식별자 */
  platform: ScraperPlatform;
  /**
   * 크롤러가 요청해도 되는 호스트 (정확히 일치, 소문자). 서브도메인은 자동으로 포함되지 않으므로
   * `www.`·`m.` 등은 실제 응답으로 검증한 것만 각각 적는다. 목록에 없는 호스트의 링크는 요청하지 않는다.
   */
  allowedHosts: string[];
  /** 단일 상품 상세 페이지 HTML에서 가격·재고 파싱. 가격을 읽지 못하면 null */
  parseProductDetail(html: string): ScrapedPrice | null;
}
