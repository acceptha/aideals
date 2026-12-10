/**
 * 플랫폼 스크래퍼 레지스트리
 *
 * platformName(DB 저장값) → PlatformScraper 인스턴스 매핑.
 * 새 플랫폼 추가 시 이 파일에 등록하면 크롤러 엔진이 자동으로 인식한다.
 *
 * 실제 응답으로 파서를 검증한 플랫폼만 등록한다.
 * 무신사·29CM은 서버 요청이 HTTP 403으로 차단되어 등록하지 않는다 (docs/crawler.md).
 * 등록되지 않은 플랫폼의 링크는 크롤링 대상에서 제외되고, 가격은 관리자가 직접 관리한다.
 */

import type { PlatformScraper } from "@/types/scraper";
import { wconceptScraper } from "./wconcept";

/** platformName → PlatformScraper 매핑 (키는 모두 소문자) */
const scraperMap = new Map<string, PlatformScraper>([
  ["w컨셉", wconceptScraper],
  ["wconcept", wconceptScraper],
]);

/** platformName으로 해당 플랫폼의 스크래퍼를 조회한다. 입력값은 소문자로 정규화된다. 없으면 null. */
export const getScraperByPlatform = (platformName: string): PlatformScraper | null =>
  scraperMap.get(platformName.trim().toLowerCase()) ?? null;

/** 크롤링 가능한 platformName 목록 (DB 조회 필터용, 소문자) */
export const getSupportedPlatforms = (): string[] =>
  Array.from(scraperMap.keys());
