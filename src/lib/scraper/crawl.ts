/**
 * 가격 크롤러 엔진
 *
 * PurchaseLink를 "가장 오래전에 시도한 것부터" 배치로 가져와 각 플랫폼에서
 * 최신 가격/재고를 수집하고 DB를 업데이트한다.
 * Vercel Cron(/api/cron/crawl)과 수동 스크립트(scripts/crawl-prices.ts) 양쪽에서 호출한다.
 *
 * 흐름:
 *   배치 조회(lastAttemptedAt 오름차순) → 플랫폼별 그룹핑
 *   → productUrl이 그 플랫폼의 허용 호스트(https)인지 확인 → HTML fetch → 파서로 가격/재고 추출 → PurchaseLink update
 *   → 이번 실행에서 실제로 처리한 링크에만 시도 시각 기록
 *   → 크롤링에 성공한 상품의 representativePrice 동기화 (링크 변경 여부 무관)
 *   → 링크 또는 대표가격이 실제로 바뀐 상품의 캐시만 무효화
 *   → 요약 반환 (건너뛴 사유별 건수, 중단된 플랫폼, 실행 상태 ok/partial/failed/empty)
 *
 * 시간 제한:
 *   서버리스 함수는 실행 시간이 제한되므로 deadline을 넘기면 새 요청을 시작하지 않고,
 *   그때까지의 결과로 마무리(대표가격 갱신·캐시 무효화)한다. 못 돈 링크는 시도 시각을 남기지 않으므로
 *   큐 앞에 그대로 남아 다음 실행에서 먼저 처리된다.
 */

import { prisma } from "@/lib/prisma";
import { refreshProductsPricing } from "@/lib/data/cacheInvalidation";
import { logger } from "@/lib/logger";
import { AppError } from "@/lib/api/errors";
import type { ErrorCode } from "@/lib/api/errorCodes";
import { getScraperByPlatform, getSupportedPlatforms } from "./registry";
import { isSearchPageUrl } from "./utils";

/**
 * 요청하지 않고 건너뛴 사유.
 * - searchUrl: 상품 상세가 아닌 검색 결과 페이지 URL
 * - unsupportedPlatform: 레지스트리에 파서가 없는 플랫폼
 * - urlNotAllowed: 요청할 수 없는 URL (https 아님·허용 호스트 아님·포트/인증 정보 포함·해석 불가)
 * - platformHalted: 같은 플랫폼이 연속 실패해 이번 실행에서 중단된 뒤 남은 링크
 * - timeBudget: 시간 예산을 넘겨 요청하지 못한 링크
 */
export type CrawlSkipReason =
  | "searchUrl"
  | "unsupportedPlatform"
  | "urlNotAllowed"
  | "platformHalted"
  | "timeBudget";

/**
 * 실행 상태. 시도한 요청(success + failed) 기준으로 정한다.
 * - ok: 성공이 1건 이상이고 실패·중단된 플랫폼이 없음
 * - partial: 성공과 실패가 섞였거나, 성공은 있지만 중단된 플랫폼이 있음
 * - failed: 요청을 시도했지만 한 건도 성공하지 못함
 * - empty: 시도한 요청이 없음 (대상 없음, 또는 전부 요청 없이 건너뜀)
 */
export type CrawlRunStatus = "ok" | "partial" | "failed" | "empty";

/** 크롤링 결과 단건 */
export interface CrawlLinkResult {
  linkId: string;
  productId: string;
  platform: string;
  success: boolean;
  oldPrice: number;
  newPrice: number | null;
  /** 가격 또는 재고 상태가 바뀌었는지 (성공한 경우에만 의미 있음) */
  changed: boolean;
  error?: string;
  /** 요청했지만 실패한 경우에만 있다 (failed로 집계) */
  errorCode?: ErrorCode;
  /** 요청하지 않고 건너뛴 경우에만 있다 (skipped로 집계) */
  skipReason?: CrawlSkipReason;
}

/** 전체 크롤링 결과 요약 */
export interface CrawlSummary {
  /** 이번 배치에 포함된 링크 수 */
  total: number;
  success: number;
  failed: number;
  /** 요청하지 않고 건너뛴 링크 수. 항상 skippedByReason의 합과 같다 */
  skipped: number;
  /** 건너뛴 사유별 건수 */
  skippedByReason: Record<CrawlSkipReason, number>;
  /** 연속 실패 임계치에 도달해 이번 실행에서 중단된 플랫폼 (정렬된 플랫폼 키) */
  haltedPlatforms: string[];
  /** 시간 예산 때문에 요청하지 못한 링크가 있는지 (skippedByReason.timeBudget > 0) */
  stoppedByTimeBudget: boolean;
  status: CrawlRunStatus;
  duration: number;
  results: CrawlLinkResult[];
}

export interface CrawlOptions {
  /** 한 번에 처리할 최대 링크 수. 미지정 시 전체 */
  limit?: number;
  /** 새 요청을 시작할 수 있는 시간 예산(ms). 미지정 시 제한 없음 */
  timeBudgetMs?: number;
  /** 테스트용 fetch 교체 */
  fetchFn?: FetchHtml;
  /** 같은 플랫폼 요청 사이 딜레이(ms). 테스트에서 0으로 줄인다 */
  platformDelayMs?: number;
}

type FetchHtml = (url: string) => Promise<string>;

interface LinkRow {
  id: string;
  productId: string;
  platformName: string;
  productUrl: string;
  price: number;
  inStock: boolean;
}

/** 플랫폼별 연속 실패 횟수 */
type FailureCounter = Map<string, number>;

/** 같은 플랫폼에서 이 횟수만큼 연속 실패하면 차단/장애로 보고 이번 실행에서 그 플랫폼을 중단한다 */
const CONSECUTIVE_FAILURE_THRESHOLD = 3;

/** 같은 플랫폼 요청 사이 기본 딜레이 (ms). Cron 배치 크기 계산에도 쓰인다 */
export const PLATFORM_DELAY_MS = 1500;

/**
 * 실행 전체 실패 시 error 레벨로 남기는 고정 메시지.
 * 알림 채널이 연결되기 전까지 Vercel 로그에서 이 문자열로 검색한다 (docs/crawler.md). 문구를 바꾸면 문서도 함께 바꾼다.
 */
export const CRAWL_RUN_FAILED_LOG = "[CRAWL_RUN_FAILED] 크롤링 실행 전체 실패";

/** 일부 실패(또는 플랫폼 중단) 시 warn 레벨로 남기는 고정 메시지 */
export const CRAWL_RUN_PARTIAL_LOG = "[CRAWL_RUN_PARTIAL] 크롤링 실행 일부 실패";

const FETCH_TIMEOUT_MS = 10_000;

/** 응답 본문 상한 (바이트). 상품 상세 HTML은 이보다 훨씬 작다. 넘으면 읽기를 멈추고 실패로 처리한다 */
const MAX_BODY_BYTES = 2 * 1024 * 1024;

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 같은 사이트를 가리키는 platformName 표기("w컨셉", "wconcept")를 하나의 키로 묶는다.
 * 요청 간격과 연속 실패 횟수는 사이트 단위로 관리해야 하기 때문이다.
 */
const platformKey = (platformName: string): string =>
  getScraperByPlatform(platformName)?.platform ?? platformName.trim().toLowerCase();

const toMessage = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

/** URL의 호스트만 꺼낸다 (로그·에러 메시지용 — 경로·쿼리는 남기지 않는다). 파싱할 수 없으면 null */
const hostOf = (url: string): string | null => {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
};

/**
 * productUrl이 서버에서 요청해도 되는 주소인지 확인한다. 요청할 수 없으면 사유를 반환한다.
 *
 * productUrl은 DB에 저장된 값이라, 구매처를 쓸 수 있는 사람이 platformName만 등록 플랫폼으로 두고
 * 내부망·임의 호스트 주소를 넣으면 Cron이 그 주소로 서버 측 요청을 보내게 된다 (SSRF).
 * https이고, 기본 포트이며, 호스트가 플랫폼의 allowedHosts와 정확히 일치할 때만 요청한다.
 * IP 리터럴·다른 서브도메인·인증 정보가 붙은 URL은 모두 거부된다.
 */
const fetchTargetProblem = (productUrl: string, allowedHosts: string[]): string | null => {
  let url: URL;
  try {
    url = new URL(productUrl);
  } catch {
    return "URL을 해석할 수 없음";
  }

  if (url.protocol !== "https:") return `https가 아닌 URL (${url.protocol}//${url.hostname})`;
  if (url.username !== "" || url.password !== "") return `인증 정보가 포함된 URL (${url.hostname})`;
  if (url.port !== "") return `기본 포트가 아닌 URL (${url.hostname}:${url.port})`;
  if (!allowedHosts.includes(url.hostname)) return `허용되지 않은 호스트 (${url.hostname})`;
  return null;
};

/** 실패 결과 생성 — 요청했지만 실패한 링크 (failed로 집계) */
const failure = (
  link: LinkRow,
  error: string,
  errorCode: ErrorCode,
  newPrice: number | null = null,
): CrawlLinkResult => ({
  linkId: link.id,
  productId: link.productId,
  platform: link.platformName,
  success: false,
  oldPrice: link.price,
  newPrice,
  changed: false,
  error,
  errorCode,
});

/** 스킵 결과 생성 — 요청하지 않고 건너뛴 링크 (skipped로 집계, 사유 필수) */
const skip = (link: LinkRow, skipReason: CrawlSkipReason, error: string): CrawlLinkResult => ({
  linkId: link.id,
  productId: link.productId,
  platform: link.platformName,
  success: false,
  oldPrice: link.price,
  newPrice: null,
  changed: false,
  error,
  skipReason,
});

/** 요약 수치로 실행 상태를 정한다 (CrawlRunStatus 참고) */
const toRunStatus = (success: number, failed: number, haltedCount: number): CrawlRunStatus => {
  if (success + failed === 0) return "empty";
  if (success === 0) return "failed";
  if (failed > 0 || haltedCount > 0) return "partial";
  return "ok";
};

/** 플랫폼 연속 실패 추적 + 로깅 */
const trackFailure = (
  counter: FailureCounter,
  link: LinkRow,
  errorMessage: string,
): void => {
  const key = platformKey(link.platformName);
  const count = (counter.get(key) ?? 0) + 1;
  counter.set(key, count);

  if (count >= CONSECUTIVE_FAILURE_THRESHOLD) {
    logger.error(`${link.platformName} ${count}회 연속 크롤링 실패 — 차단 또는 플랫폼 장애 가능성`, {
      context: "scraper:crawl",
      data: { platform: link.platformName, count, linkId: link.id, error: errorMessage },
    });
  } else {
    logger.warn("크롤링 단건 실패", {
      context: "scraper:crawl",
      data: { linkId: link.id, platform: link.platformName, error: errorMessage },
    });
  }
};

/**
 * 요청 없이 건너뛸 링크면 스킵 결과를 반환한다 (요청할 링크면 null).
 * 건너뛴 링크는 errorCode 대신 skipReason을 가져 skipped로 집계되고, 플랫폼 연속 실패 횟수에도 들어가지 않는다.
 */
const skipWithoutRequest = (link: LinkRow): CrawlLinkResult | null => {
  // 검색 페이지는 첫 상품 가격으로 덮어쓸 위험이 있어 크롤링하지 않는다
  if (isSearchPageUrl(link.productUrl)) {
    return skip(link, "searchUrl", `상품 상세가 아닌 검색 페이지 URL: ${link.productUrl}`);
  }

  const scraper = getScraperByPlatform(link.platformName);
  if (!scraper) {
    return skip(link, "unsupportedPlatform", `지원하지 않는 플랫폼: ${link.platformName}`);
  }

  const problem = fetchTargetProblem(link.productUrl, scraper.allowedHosts);
  if (problem) {
    logger.warn("요청할 수 없는 구매처 URL — 크롤링하지 않고 건너뜀", {
      context: "scraper:crawl",
      data: { linkId: link.id, platform: link.platformName, host: hostOf(link.productUrl), reason: problem },
    });
    return skip(link, "urlNotAllowed", `요청할 수 없는 구매처 URL: ${problem}`);
  }

  return null;
};

/**
 * 본문을 상한(MAX_BODY_BYTES)까지만 읽어 문자열로 반환한다.
 * Content-Length는 서버가 보낸 값일 뿐이라(없거나 틀릴 수 있다) 실제로 읽은 바이트도 함께 센다.
 */
const readBodyWithLimit = async (res: Response): Promise<string> => {
  const tooLarge = (): Error =>
    new Error(`응답 본문이 상한(${MAX_BODY_BYTES}바이트)을 넘음`);

  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    await res.body?.cancel();
    throw tooLarge();
  }
  if (!res.body) return "";

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = "";

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;

    received += value.byteLength;
    if (received > MAX_BODY_BYTES) {
      await reader.cancel();
      throw tooLarge();
    }
    text += decoder.decode(value, { stream: true });
  }

  return text + decoder.decode();
};

/**
 * URL에서 HTML을 가져온다.
 * 테스트에서 교체할 수 있도록 별도 함수로 분리.
 *
 * - 리다이렉트는 따라가지 않는다. 허용 호스트 검사는 요청 전 URL에만 적용되므로, 자동으로 따라가면
 *   응답 한 번으로 다른 호스트·내부망에 요청하게 된다. 등록 플랫폼의 상품 상세는 리다이렉트 없이 200으로 응답한다.
 * - 본문은 MAX_BODY_BYTES까지만 읽는다.
 * - 타임아웃은 헤더와 본문 읽기 전체에 적용된다.
 */
export const fetchHtml: FetchHtml = async (url) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "manual",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "ko-KR,ko;q=0.9",
      },
    });

    if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) {
      const target = hostOf(res.headers.get("location") ?? "") ?? "같은 호스트 또는 알 수 없음";
      await res.body?.cancel();
      throw new Error(`HTTP ${res.status} — 리다이렉트는 따라가지 않음 (대상 호스트: ${target})`);
    }
    if (res.status === 403 || res.status === 429) {
      throw new Error(`HTTP ${res.status} — 사이트가 자동 요청을 차단함`);
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }

    return await readBodyWithLimit(res);
  } finally {
    clearTimeout(timeoutId);
  }
};

/**
 * PurchaseLink 단건 크롤링.
 * 플랫폼 파서가 없거나 URL이 요청 대상이 아니면 요청 없이 건너뛰고, fetch/파싱 실패 시 에러를 기록한다.
 *
 * @param failureCounter - 플랫폼별 연속 실패 카운터. 미전달 시 매번 새 Map을 생성하여
 *   단독 호출 시 이전 실행의 잔존 상태가 남지 않도록 한다.
 */
export const crawlLink = async (
  link: LinkRow,
  fetchFn: FetchHtml = fetchHtml,
  failureCounter: FailureCounter = new Map(),
): Promise<CrawlLinkResult> => {
  // 검색 페이지·미지원 플랫폼·허용되지 않은 호스트는 요청하지 않는다 (실패 카운트에도 미포함)
  const skipped = skipWithoutRequest(link);
  if (skipped) return skipped;

  const scraper = getScraperByPlatform(link.platformName);
  if (!scraper) {
    return skip(link, "unsupportedPlatform", `지원하지 않는 플랫폼: ${link.platformName}`);
  }

  // 1단계: HTML fetch
  let html: string;
  try {
    html = await fetchFn(link.productUrl);
  } catch (err) {
    const appError = AppError.fromCode(
      "SCRAPER_TARGET_UNREACHABLE",
      `${link.platformName} 접근 실패: ${toMessage(err)}`,
      { target: link.productUrl },
    );
    trackFailure(failureCounter, link, appError.message);
    return failure(link, appError.message, appError.code);
  }

  // 2단계: 가격·재고 파싱 (가격이 0이면 셀렉터가 엉뚱한 요소를 읽은 것이므로 실패로 처리한다)
  const parsed = scraper.parseProductDetail(html);
  if (!parsed || parsed.price <= 0) {
    const appError = AppError.fromCode(
      "SCRAPER_PARSE_FAILED",
      `${link.platformName} HTML 파싱 실패`,
      { target: link.productUrl, parser: scraper.platform },
    );
    trackFailure(failureCounter, link, appError.message);
    return failure(link, appError.message, appError.code);
  }

  // 3단계: DB 업데이트
  try {
    await prisma.purchaseLink.update({
      where: { id: link.id },
      data: {
        price: parsed.price,
        inStock: parsed.inStock,
        lastCheckedAt: new Date(),
      },
    });
  } catch (err) {
    const errorMessage = toMessage(err);
    logger.error("크롤링 DB 업데이트 실패", {
      context: "scraper:crawl",
      data: { linkId: link.id, error: errorMessage },
    });
    return failure(link, `DB 업데이트 실패: ${errorMessage}`, "INTERNAL_SERVER_ERROR", parsed.price);
  }

  // 성공 — 연속 실패 카운터 리셋
  failureCounter.set(platformKey(link.platformName), 0);

  return {
    linkId: link.id,
    productId: link.productId,
    platform: link.platformName,
    success: true,
    oldPrice: link.price,
    newPrice: parsed.price,
    changed: parsed.price !== link.price || parsed.inStock !== link.inStock,
  };
};

/**
 * 단일 플랫폼 그룹을 순차 크롤링 (요청 간 딜레이 포함).
 * 시간 예산을 넘겼거나 연속 실패 임계치에 도달하면 남은 링크는 건너뛴다.
 *
 * @param handledIds - 요청을 시작한 링크의 id를 여기에 담는다. 시간 제한·플랫폼 중단으로
 *   건너뛴 링크는 담지 않는다 (시도 시각을 남기지 않아야 다음 실행에서 먼저 처리된다).
 */
const crawlPlatformGroup = async (
  links: LinkRow[],
  fetchFn: FetchHtml,
  failureCounter: FailureCounter,
  deadline: number,
  platformDelayMs: number,
  handledIds: Set<string>,
): Promise<CrawlLinkResult[]> => {
  const results: CrawlLinkResult[] = [];

  for (let i = 0; i < links.length; i++) {
    const link = links[i];

    if (Date.now() >= deadline) {
      results.push(skip(link, "timeBudget", "시간 제한으로 이번 실행에서 건너뜀"));
      continue;
    }
    const failures = failureCounter.get(platformKey(link.platformName)) ?? 0;
    if (failures >= CONSECUTIVE_FAILURE_THRESHOLD) {
      results.push(skip(link, "platformHalted", `${link.platformName} 연속 실패로 이번 실행에서 건너뜀`));
      continue;
    }

    if (i > 0 && platformDelayMs > 0) await delay(platformDelayMs);
    // 요청 전에 담는다 — 처리 중 예외가 나도 그 링크는 "시도한 링크"로 남아 큐 맨 앞을 계속 막지 않는다
    handledIds.add(link.id);
    results.push(await crawlLink(link, fetchFn, failureCounter));
  }

  return results;
};

/**
 * 이번 실행에서 실제로 처리한 링크에만 시도 시각을 남긴다 (쓰기 쿼리 1회).
 * 배치 전체가 아니라 처리한 링크만 기록해야, 시간 제한으로 못 돈 링크가 다음 실행에서 앞 순서를 유지한다.
 */
const recordAttempts = async (handledIds: Set<string>): Promise<void> => {
  if (handledIds.size === 0) return;

  await prisma.purchaseLink.updateMany({
    where: { id: { in: Array.from(handledIds) } },
    data: { lastAttemptedAt: new Date() },
  });
};

/**
 * 크롤링에 성공한 상품의 대표가격을 다시 맞추고, 실제로 바뀐 상품의 캐시만 무효화한다.
 *
 * 링크가 바뀐 상품만 동기화하면, 링크 갱신 뒤 동기화가 실패하거나 함수가 중단된 상품은
 * 다음 실행에서 "변경 없음"으로 판정되어 대표가격이 영영 어긋난 채 남는다.
 * 그래서 변경 여부와 무관하게 성공한 링크의 상품은 모두 동기화한다 (어긋난 상품은 다음 실행에서 복구된다).
 * 한 상품의 실패가 나머지 갱신을 막지 않으며, 검색 캐시는 실행당 한 번만 무효화된다.
 *
 * @param crawledProductIds - 이번 실행에서 링크를 하나라도 성공적으로 크롤링한 상품
 * @param changedProductIds - 그중 링크의 가격·재고가 바뀐 상품
 */
const applyPriceChanges = async (
  crawledProductIds: Set<string>,
  changedProductIds: Set<string>,
): Promise<void> => {
  const failures = await refreshProductsPricing(crawledProductIds, changedProductIds);

  for (const { productId, error } of failures) {
    logger.error("대표가격 갱신 실패", {
      context: "scraper:crawl",
      data: { productId, error },
    });
  }
};

/**
 * PurchaseLink 크롤링 실행.
 * 지원 플랫폼의 링크를 오래전에 시도한 순으로 limit개 가져와,
 * 서로 다른 플랫폼은 동시에, 같은 플랫폼 내에서는 딜레이를 두고 순차 실행한다.
 */
export const crawlAll = async (options: CrawlOptions = {}): Promise<CrawlSummary> => {
  const start = Date.now();
  const {
    limit,
    timeBudgetMs,
    fetchFn = fetchHtml,
    platformDelayMs = PLATFORM_DELAY_MS,
  } = options;
  const deadline = timeBudgetMs !== undefined ? start + timeBudgetMs : Infinity;

  logger.info("크롤러 작업 시작", { context: "scraper:crawl", data: { limit, timeBudgetMs } });

  // 크롤링 대상 조회 — 한 번도 시도하지 않은 링크(null)가 가장 먼저 온다
  const links: LinkRow[] = await prisma.purchaseLink.findMany({
    where: { platformName: { in: getSupportedPlatforms(), mode: "insensitive" } },
    orderBy: [{ lastAttemptedAt: { sort: "asc", nulls: "first" } }, { id: "asc" }],
    ...(limit !== undefined && { take: limit }),
    select: {
      id: true,
      productId: true,
      platformName: true,
      productUrl: true,
      price: true,
      inStock: true,
    },
  });

  // 시도 시각을 남길 링크 — 요청을 시작했거나(성공·실패 무관), 영구적인 사유로 건너뛴 링크.
  // 시간 제한·플랫폼 연속 실패로 건너뛴 링크는 넣지 않는다. 배치 전체에 미리 기록하면 못 돈 링크도
  // 같은 시각을 받아, 다음 실행에서 id 순으로 다시 앞쪽 링크만 돌고 뒤쪽은 영영 차례가 오지 않는다.
  const handledIds = new Set<string>();

  // 플랫폼별 그룹핑 (검색 페이지 URL·허용되지 않은 호스트는 요청 없이 스킵)
  const skippedResults: CrawlLinkResult[] = [];
  const platformGroups = new Map<string, LinkRow[]>();

  for (const link of links) {
    const skipped = skipWithoutRequest(link);
    if (skipped) {
      // 다음에도 크롤링하지 않을 링크다. 시도한 것으로 남겨 큐 앞을 막지 않게 한다
      handledIds.add(link.id);
      skippedResults.push(skipped);
      continue;
    }
    const key = platformKey(link.platformName);
    platformGroups.set(key, [...(platformGroups.get(key) ?? []), link]);
  }

  // 플랫폼별 병렬 실행, 같은 플랫폼 내에서는 딜레이 포함 순차 실행
  const failureCounter: FailureCounter = new Map();
  // allSettled: 한 그룹이 예외로 끝나도 나머지 그룹이 끝난 뒤에 시도 시각을 한 번에 기록하기 위함
  const settled = await Promise.allSettled(
    Array.from(platformGroups.values()).map((group) =>
      crawlPlatformGroup(group, fetchFn, failureCounter, deadline, platformDelayMs, handledIds),
    ),
  );

  // 시도 시각 기록이 실패해도 이미 반영된 가격 변경의 마무리(대표가격·캐시)는 끝낸 뒤에 다시 던진다
  let recordError: unknown;
  try {
    await recordAttempts(handledIds);
  } catch (err) {
    recordError = err;
  }

  const groupResults: CrawlLinkResult[][] = [];
  for (const outcome of settled) {
    if (outcome.status === "rejected") throw outcome.reason;
    groupResults.push(outcome.value);
  }

  // 결과 집계 — 성공이 아닌 결과는 errorCode(요청했지만 실패) 또는 skipReason(요청하지 않음) 중 하나를 가진다
  const results = [...skippedResults, ...groupResults.flat()];
  const success = results.filter((r) => r.success).length;
  const failed = results.filter((r) => !r.success && r.errorCode).length;
  const skipped = results.length - success - failed;

  const skippedByReason: Record<CrawlSkipReason, number> = {
    searchUrl: 0,
    unsupportedPlatform: 0,
    urlNotAllowed: 0,
    platformHalted: 0,
    timeBudget: 0,
  };
  for (const r of results) {
    if (!r.success && !r.errorCode && r.skipReason) skippedByReason[r.skipReason] += 1;
  }

  // 임계치에 도달한 플랫폼은 그 뒤로 요청하지 않으므로 카운터가 다시 내려가지 않는다.
  // 마지막 링크에서 임계치에 도달해 건너뛴 링크가 없더라도 "중단된 플랫폼"으로 본다 (차단/장애 신호는 같다)
  const haltedPlatforms = Array.from(failureCounter.entries())
    .filter(([, count]) => count >= CONSECUTIVE_FAILURE_THRESHOLD)
    .map(([key]) => key)
    .sort();
  const stoppedByTimeBudget = skippedByReason.timeBudget > 0;
  const status = toRunStatus(success, failed, haltedPlatforms.length);

  const succeeded = results.filter((r) => r.success);
  const crawledProductIds = new Set(succeeded.map((r) => r.productId));
  const changedProductIds = new Set(
    succeeded.filter((r) => r.changed).map((r) => r.productId),
  );
  await applyPriceChanges(crawledProductIds, changedProductIds);

  if (recordError !== undefined) throw recordError;

  const duration = Date.now() - start;

  logger.info("크롤러 작업 완료", {
    context: "scraper:crawl",
    duration,
    data: {
      total: links.length,
      success,
      failed,
      skipped,
      skippedByReason,
      haltedPlatforms,
      stoppedByTimeBudget,
      status,
      syncedProducts: crawledProductIds.size,
      changedProducts: changedProductIds.size,
      platforms: Array.from(platformGroups.keys()),
    },
  });

  return {
    total: links.length,
    success,
    failed,
    skipped,
    skippedByReason,
    haltedPlatforms,
    stoppedByTimeBudget,
    status,
    duration,
    results,
  };
};
