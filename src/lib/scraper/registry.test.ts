import { describe, it, expect } from "vitest";
import { getScraperByPlatform, getSupportedPlatforms } from "./registry";
import { wconceptScraper } from "./wconcept";

describe("getScraperByPlatform", () => {
  it("W컨셉은 한글·영문 표기 모두 같은 스크래퍼로 연결된다", () => {
    expect(getScraperByPlatform("w컨셉")).toBe(wconceptScraper);
    expect(getScraperByPlatform("wconcept")).toBe(wconceptScraper);
  });

  it("대소문자가 달라도 같은 스크래퍼를 찾는다", () => {
    expect(getScraperByPlatform("W컨셉")).toBe(wconceptScraper);
    expect(getScraperByPlatform("WConcept")).toBe(wconceptScraper);
    expect(getScraperByPlatform("WCONCEPT")).toBe(wconceptScraper);
  });

  it("앞뒤 공백이 있어도 같은 스크래퍼를 찾는다", () => {
    expect(getScraperByPlatform(" wconcept ")).toBe(wconceptScraper);
    expect(getScraperByPlatform("\tW컨셉\n")).toBe(wconceptScraper);
  });

  // 회귀 방지: 서버 요청을 차단(403)하는 사이트는 레지스트리에 등록하지 않는다 (CLAUDE.md 주의사항, docs/crawler.md)
  it("서버 요청을 차단하는 무신사·29CM은 등록되어 있지 않다", () => {
    for (const name of ["무신사", "musinsa", "MUSINSA", "29CM", "29cm", "이십구센티미터"]) {
      expect(getScraperByPlatform(name), name).toBeNull();
    }
  });

  it("파서가 없는 플랫폼과 빈 문자열은 null을 반환한다", () => {
    expect(getScraperByPlatform("쿠팡")).toBeNull();
    expect(getScraperByPlatform("")).toBeNull();
    expect(getScraperByPlatform("   ")).toBeNull();
  });
});

describe("allowedHosts", () => {
  it("등록된 모든 스크래퍼는 소문자 호스트 이름만 담은 허용 목록을 가진다", () => {
    for (const name of getSupportedPlatforms()) {
      const hosts = getScraperByPlatform(name)?.allowedHosts ?? [];

      expect(hosts.length, name).toBeGreaterThan(0);
      for (const host of hosts) {
        // 스킴·경로·포트·와일드카드 없이 호스트 이름 그대로여야 URL의 hostname과 정확히 비교된다
        expect(new URL(`https://${host}`).hostname, host).toBe(host);
        expect(host, host).toMatch(/^[a-z0-9.-]+\.[a-z]+$/);
      }
    }
  });

  it("W컨셉은 실제 응답으로 검증한 상품 상세 호스트만 허용한다", () => {
    expect(wconceptScraper.allowedHosts).toEqual(["www.wconcept.co.kr"]);
  });
});

describe("getSupportedPlatforms", () => {
  it("목록의 모든 이름은 소문자이고 스크래퍼로 연결된다", () => {
    const platforms = getSupportedPlatforms();

    expect(platforms.length).toBeGreaterThan(0);
    for (const name of platforms) {
      expect(name).toBe(name.trim().toLowerCase());
      expect(getScraperByPlatform(name), name).not.toBeNull();
    }
  });

  it("W컨셉 표기를 포함하고 무신사·29CM 표기는 포함하지 않는다", () => {
    const platforms = getSupportedPlatforms();

    expect(platforms).toEqual(expect.arrayContaining(["w컨셉", "wconcept"]));
    expect(platforms.filter((name) => /무신사|musinsa|29cm/.test(name))).toEqual([]);
  });
});
