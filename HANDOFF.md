# HANDOFF — 프로젝트 진행 상태

> **작성일:** 2026-03-18
> **최종 수정:** 2026-12-10
> **현재 단계:** Phase 1~4 완료 + 운영 환경 복구 (https://aideals-ten.vercel.app)
> **목표:** 카테고리 선택 → 셀럽 스타일 탐색 → 유사 상품 비교 → 구매처 확인 전체 플로우 완성

---

## 2026-12-10 변경 (코드 리뷰 반영)

> ⚠️ **운영 반영 전 필수**: 마이그레이션 2개(`20261210000000_add_fk_indexes`, `20261210000100_add_link_last_attempted_at`)가 추가됐다. 로컬 DB에는 적용했고 **운영 Supabase에는 아직 적용하지 않았다.** 코드가 `last_attempted_at` 컬럼을 사용하므로, 배포 전에 Supabase URL을 지정해 `npx prisma migrate deploy`를 실행해야 한다.

| 영역 | 변경 |
|------|------|
| 크롤러 | 미검증 무신사·29CM 파서와 미사용 목록 파서 삭제(레지스트리는 검증된 W컨셉만). 실제 사이트 확인 결과 무신사·29CM은 서버 요청이 403으로 차단되고, W컨셉 파서는 실제 HTML과 맞지 않았다. W컨셉 상세 파서를 실제 응답 기준으로 재작성. Cron은 60건·40초 배치로 전환, 플랫폼 3회 연속 실패 시 중단, 품절 전환 시에도 대표가격 재계산. 상세: `docs/crawler.md` |
| 성능 | FK 인덱스 추가. 스타일 목록을 DB 페이지네이션으로 전환(`getStylesPage`). 검색 쿼리 병렬화 |
| 타입 | data 계층 반환값을 직렬화된 형태(날짜 = ISO 문자열)로 통일 — 캐시 히트/미스의 형태가 같아졌다 |
| 관리자 | 목록 3종 페이지네이션(50건). 구매처 추가·수정·삭제 시 대표가격 자동 재계산. Server Action을 `runAdminAction` + FormData 리더로 재작성. 0 입력 가능, 숫자·URL·허용값 검증, DB 에러 구분 |
| UI | FilterBar가 URL 쿼리를 기준으로 동작 (스토어·zustand 제거). 최저가 배지는 재고 있는 링크만 대상 |
| 중복 제거 | `src/lib/domain.ts`(허용값·라벨), `src/utils/format.ts`, `src/utils/season.ts`, `requireAdmin`, `hasValidCronSecret` |
| 보안·SEO | 기본 보안 헤더(X-Frame-Options 등) 추가. 스타일·상품 상세에 페이지별 제목·OG 이미지(`generateMetadata`). 에러 화면은 고정 문구만 표시 |
| 자동화 | `npm test`·`npm run typecheck` 스크립트, GitHub Actions CI, 훅을 `.githooks/`로 버전 관리 (`npm run hooks:install`) |

---

## 운영 환경 (2026-10-20 기준)

| 구성 | 현황 |
|------|------|
| 배포 | Vercel 프로젝트 `aideals` → https://aideals-ten.vercel.app (GitHub `main` push 시 자동 배포) |
| 함수 리전 | `hnd1` (도쿄) — DB와 같은 리전. `vercel.json`의 `regions` |
| DB | Supabase `aideals` (ref `dvhpowmpeziupfciuvyp`, ap-northeast-1). 마이그레이션 5개 적용, public 테이블 9개 RLS 활성화 |
| 캐시 | Upstash Redis 없음 (기존 인스턴스 소멸). Redis 없이 DB 직접 조회로 동작 |
| 이미지 | Cloudinary (`dpemndoq8`) 정상 |
| 인증 | 카카오 OAuth만 활성. Google·Unsplash 키 미발급 |
| 크론 | `/api/cron/crawl` 매일 00:00 UTC (`CRON_SECRET` 인증) |

### Vercel 환경변수

| 키 | 대상 | 비고 |
|----|------|------|
| `DATABASE_URL`, `DIRECT_URL` | 전체 | Supabase pooler (6543 / 5432) |
| `NEXTAUTH_SECRET` | production, preview | 로컬 값과 다름 |
| `NEXTAUTH_URL` | production | `https://aideals-ten.vercel.app` |
| `KAKAO_CLIENT_ID`, `KAKAO_CLIENT_SECRET` | production, preview | |
| `CRON_SECRET` | production, preview | 로컬 값과 다름 |
| `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | 전체 | |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | 전체 | ⚠️ 소멸된 인스턴스를 가리킴 — 삭제 또는 새 값으로 교체 필요 |

### 로컬 개발 DB

- Docker 컨테이너 `aideals-postgres` (postgres:16, 포트 5433, 볼륨 `aideals-pgdata`). 재부팅 후에는 `docker start aideals-postgres`
- `.env`의 `DATABASE_URL`/`DIRECT_URL`이 이 컨테이너를 가리킨다. Supabase 접속 URL은 `.env`에 주석으로 남겨둠
- 운영 DB에 스키마를 반영할 때는 Supabase URL을 지정해 `npx prisma migrate deploy`를 실행한다 (로컬 적용만으로 끝내지 않는다)

---

## 현재 상태 (완료된 것)

### 인프라 / 설정

| 항목 | 파일 |
|------|------|
| Next.js 15 프로젝트 초기 설정 | `next.config.mjs`, `tailwind.config.ts`, `tsconfig.json` |
| Prisma 스키마 (8테이블: 도메인 4 + 인증 4) + 마이그레이션 | `prisma/schema.prisma`, `prisma/migrations/` |
| 환경변수 관리 모듈 | `src/lib/env.ts` |
| 환경변수 검증 스크립트 | `scripts/validate-env.ts` |
| Prisma 싱글턴 | `src/lib/prisma.ts` |
| 구조화 로거 | `src/lib/logger.ts` |
| 커밋 훅 (commit-msg + pre-commit) | `.githooks/` (`npm run hooks:install`) |
| vitest 설치 | `package.json` devDependencies |
| Upstash Redis 싱글턴 (없으면 캐시 스킵, 재시도 1회) | `src/lib/redis.ts` |
| 캐시 유틸 (withCache, buildCacheKey, invalidateCache, CACHE_TTL) + Redis 장애 시 30초 서킷 브레이커 | `src/lib/cache.ts` |
| Supabase RLS 활성화 마이그레이션 (PostgREST 직접 접근 차단) | `prisma/migrations/20261020000000_enable_rls/` |
| Vercel 함수 리전 (hnd1) + Cron 스케줄 | `vercel.json` |
| Cloudinary 싱글턴 (없으면 업로드 비활성) | `src/lib/cloudinary.ts` |
| Cloudinary URL 헬퍼 + next/image loader | `src/lib/image.ts` |
| cloudinary SDK (v2.9) | `package.json` dependencies |
| NextAuth.js v5 설정 (Prisma Adapter, 카카오/구글, 세션 role) | `src/lib/auth.ts` |
| next-auth v5 + @auth/prisma-adapter | `package.json` dependencies |
| NextAuth 세션 타입 확장 (role 필드) | `src/types/next-auth.d.ts` |
| PWA 설정 (@ducanh2912/next-pwa, manifest, 서비스워커) | `next.config.mjs`, `public/manifest.json` |
| PWA 아이콘 (SVG + PNG 192/512 + maskable) | `public/icons/` |

### API 유틸리티

| 항목 | 파일 |
|------|------|
| AppError / NotFoundError / ValidationError | `src/lib/api/errors.ts` |
| 에러 코드 상수 (ERROR_CODES, ERROR_STATUS_MAP) | `src/lib/api/errorCodes.ts` |
| withErrorHandler 래퍼 | `src/lib/api/withErrorHandler.ts` |
| parseQueryParams 파서 | `src/lib/api/parseQueryParams.ts` |

### 공유 타입

| 항목 | 파일 |
|------|------|
| 도메인 엔티티 (Category, CelebStyle, SimilarProduct, PurchaseLink) | `src/types/index.ts` |
| API 요청/응답 (PaginatedResponse, GetStylesParams 등) | `src/types/api.ts` |
| 스크래퍼 타입 | `src/types/scraper.ts` |

### 데이터 접근 계층 (캐싱 포함, API·페이지 공용)

| 모듈 | 함수 | 캐시 TTL | 파일 |
|------|------|----------|------|
| categories | `getCategories()`, `getCategoryById(id)` | CATEGORY (24h) | `src/lib/data/categories.ts` |
| styles | `getStylesPage(params)`, `getStyleById(id)`, `getStyleProducts(styleId, filter)` | LIST (5m) / STYLE_DETAIL (10m) | `src/lib/data/styles.ts` |
| products | `getProductById(id)`, `getProductLinks(productId, sort)` | PRODUCT_DETAIL (10m) / PRICE (3m) | `src/lib/data/products.ts` |
| search | `searchAll(query, type)` | LIST (5m) | `src/lib/data/search.ts` |
| admin | `getDashboardStats()`, `getAdmin*()`, `create*()`, `update*()`, `delete*()` | 없음 (실시간) | `src/lib/data/admin.ts` |

### API Routes (data 계층 호출, 전부 동작 확인 완료)

| 엔드포인트 | 파일 |
|-----------|------|
| `GET /api/categories` | `src/app/api/categories/route.ts` |
| `GET /api/categories/:id/styles` (필터 + 페이지네이션) | `src/app/api/categories/[id]/styles/route.ts` |
| `GET /api/styles` (필터 + 시즌 자동 정렬 + 페이지네이션) | `src/app/api/styles/route.ts` |
| `GET /api/styles/:id` | `src/app/api/styles/[id]/route.ts` |
| `GET /api/styles/:id/products` (유사도/가격/브랜드/가격대 필터) | `src/app/api/styles/[id]/products/route.ts` |
| `GET /api/products/:id` | `src/app/api/products/[id]/route.ts` |
| `GET /api/products/:id/links` (가격순 정렬) | `src/app/api/products/[id]/links/route.ts` |
| `GET /api/search` (통합 검색: celeb/brand/product) | `src/app/api/search/route.ts` |
| `POST /api/admin/upload` (Cloudinary 이미지 업로드, CRON_SECRET 또는 관리자 세션) | `src/app/api/admin/upload/route.ts` |
| `GET /api/admin/images/search` (Unsplash 이미지 검색, 관리자 세션) | `src/app/api/admin/images/search/route.ts` |
| `POST /api/admin/images/import` (외부 이미지 → Cloudinary 복사 + 출처 메타데이터) | `src/app/api/admin/images/import/route.ts` |
| `GET/POST /api/auth/[...nextauth]` (NextAuth.js 인증) | `src/app/api/auth/[...nextauth]/route.ts` |

### 시드 데이터 (DB에 삽입 완료)

| 테이블 | 건수 | 파일 |
|--------|------|------|
| categories | 6개 | `prisma/seed-data/categories.ts` |
| celeb_styles | 20개 | `prisma/seed-data/celebStyles.ts` |
| similar_products | 13개 | `prisma/seed-data/similarProducts.ts` |
| purchase_links | 21개 | `prisma/seed-data/purchaseLinks.ts` (URL은 플랫폼 "브랜드+상품명" 검색 결과로 자동 생성) |
| seed runner | - | `prisma/seed.ts` (upsert 멱등 실행) |

### 컴포넌트

| 컴포넌트 | 타입 | 파일 |
|---------|------|------|
| CategoryGrid | Server | `src/components/CategoryGrid.tsx` |
| StyleCard | Server | `src/components/StyleCard.tsx` |
| FilterBar | Client | `src/components/FilterBar.client.tsx` |
| Pagination | Client | `src/components/Pagination.client.tsx` |
| PriceFilter | Client | `src/components/PriceFilter.client.tsx` |
| ProductSortBar | Client | `src/components/ProductSortBar.client.tsx` |
| ProductCompareCard | Server | `src/components/ProductCompareCard.tsx` |
| PurchaseLinkList | Server | `src/components/PurchaseLinkList.tsx` |
| CloudinaryImage | Client | `src/components/CloudinaryImage.tsx` |
| Badge | Server | `src/components/ui/Badge.tsx` |
| Skeleton | Server | `src/components/ui/Skeleton.tsx` |
| SessionProvider | Client | `src/components/SessionProvider.client.tsx` |
| AuthButton | Client | `src/components/AuthButton.client.tsx` |
| CategoryManager | Client | `src/app/admin/categories/CategoryManager.client.tsx` |
| StyleManager | Client | `src/app/admin/styles/StyleManager.client.tsx` |
| ProductManager | Client | `src/app/admin/products/ProductManager.client.tsx` |
| LinkManager | Client | `src/app/admin/purchase-links/LinkManager.client.tsx` |

### 페이지 (전부 Server Component, data 계층 호출)

| 페이지 | 파일 |
|--------|------|
| 홈 (카테고리 그리드) | `src/app/page.tsx` |
| 스타일 목록 (필터 + 시즌 자동 정렬 + 페이지네이션) | `src/app/styles/page.tsx` |
| 스타일 상세 (유사 상품 비교 + 가격대 필터 + 정렬) | `src/app/styles/[id]/page.tsx` |
| 상품 상세 (구매처 목록, 최저가 하이라이트) | `src/app/products/[id]/page.tsx` |
| 로그인 (카카오/구글 소셜 로그인) | `src/app/login/page.tsx` |
| 관리자 대시보드 (통계 카드) | `src/app/admin/page.tsx` |
| 관리자 카테고리 관리 (CRUD) | `src/app/admin/categories/page.tsx` |
| 관리자 스타일 관리 (CRUD) | `src/app/admin/styles/page.tsx` |
| 관리자 상품 관리 (CRUD) | `src/app/admin/products/page.tsx` |
| 관리자 구매처 관리 (CRUD) | `src/app/admin/purchase-links/page.tsx` |
| 스타일 로딩 스켈레톤 | `src/app/styles/loading.tsx` |
| 스타일 에러 처리 | `src/app/styles/error.tsx` |

### 상태관리

필터·정렬·페이지 상태는 URL 쿼리 파라미터가 기준이다. 전역 스토어는 없다 (2026-12-10 `useFilterStore` 제거).

### 테스트 (183개 전체 통과, 24 파일, data 계층 mock + fixture 기반 — 아래 표의 건수는 2026-10-20 기준)

| 테스트 | 파일 | 건수 |
|--------|------|------|
| AppError / NotFoundError / ValidationError | `src/lib/api/errors.test.ts` | 8 |
| withErrorHandler 래퍼 | `src/lib/api/withErrorHandler.test.ts` | 6 |
| parseQueryParams 파서 | `src/lib/api/parseQueryParams.test.ts` | 16 |
| 캐시 유틸 + 서킷 브레이커 | `src/lib/cache.test.ts` | 5 |
| Cloudinary URL 헬퍼 / loader | `src/lib/image.test.ts` | 6 |
| Unsplash 클라이언트 (SSRF 가드 포함) | `src/lib/unsplash.test.ts` | 7 |
| GET /api/categories | `src/app/api/categories/route.test.ts` | 4 |
| GET /api/categories/:id/styles | `src/app/api/categories/[id]/styles/route.test.ts` | 5 |
| GET /api/styles | `src/app/api/styles/route.test.ts` | 7 |
| GET /api/styles/:id | `src/app/api/styles/[id]/route.test.ts` | 4 |
| GET /api/styles/:id/products | `src/app/api/styles/[id]/products/route.test.ts` | 6 |
| GET /api/products/:id | `src/app/api/products/[id]/route.test.ts` | 4 |
| GET /api/products/:id/links | `src/app/api/products/[id]/links/route.test.ts` | 6 |
| GET /api/search | `src/app/api/search/route.test.ts` | 7 |
| GET /api/cron/crawl | `src/app/api/cron/crawl/route.test.ts` | 5 |
| POST /api/admin/upload | `src/app/api/admin/upload/route.test.ts` | 9 |
| GET /api/admin/images/search | `src/app/api/admin/images/search/route.test.ts` | 5 |
| POST /api/admin/images/import | `src/app/api/admin/images/import/route.test.ts` | 9 |
| W컨셉 스크래퍼 파서 | `src/lib/scraper/wconcept.test.ts` | 14 |
| 크롤링 엔진 (검색 URL 스킵 포함) | `src/lib/scraper/crawl.test.ts` | 17 |
| 스크래퍼 유틸 (parsePrice, isSearchPageUrl) | `src/lib/scraper/utils.test.ts` | 3 |

### 스크래퍼 / 크롤링

| 항목 | 파일 |
|------|------|
| W컨셉 HTML 파서 (Cheerio 기반) | `src/lib/scraper/wconcept.ts` |
| 플랫폼 스크래퍼 레지스트리 | `src/lib/scraper/registry.ts` |
| 공용 유틸 (parsePrice, isSearchPageUrl — 검색 페이지 URL은 크롤링 제외) | `src/lib/scraper/utils.ts` |
| 크롤링 엔진 (플랫폼 간 병렬, 내 순차 + 실패 추적) | `src/lib/scraper/crawl.ts` |
| Vercel Cron 엔드포인트 (매일 00:00 UTC) | `src/app/api/cron/crawl/route.ts` |
| CLI 크롤링 스크립트 (`npm run crawl`) | `scripts/crawl-prices.ts` |
| Vercel Cron 스케줄 설정 | `vercel.json` |
| 스크래퍼 테스트 fixture (HTML 6개) | `src/lib/scraper/__fixtures__/` |

### 기타

| 항목 | 파일 |
|------|------|
| API 응답 `{ data }` 래퍼 통일 (4개 라우트) | `categories`, `search`, `styles/products`, `products/links` |
| 가격 stale 감지 + warning 응답 (PRICE_DATA_STALE) | `src/lib/data/products.ts`, `src/lib/api/errorCodes.ts` |
| 상품 상세 stale 경고 배너 UI | `src/app/products/[id]/page.tsx` |
| withErrorHandler 4xx/5xx 로그 레벨 분리 | `src/lib/api/withErrorHandler.ts` |
| env.ts getter 기반 lazy 평가 + isProduction 중앙화 | `src/lib/env.ts` |
| DIRECT_URL / CRON_SECRET 환경변수 추가 | `src/lib/envRules.ts`, `.env.example` |
| Prisma directUrl 설정 (PgBouncer 우회) | `prisma/schema.prisma` |
| 시드 데이터 플랫폼명 소문자 정규화 | `prisma/seed-data/purchaseLinks.ts` |
| 가격 0원 상품 필터링 (search, styles) | `src/lib/data/search.ts`, `src/lib/data/styles.ts` |
| next/image 외부 도메인 등록 (placehold.co, res.cloudinary.com) | `next.config.mjs` |
| Cloudinary 이미지 업로드 API (인증 + 폴더 분류 + 태깅) | `src/app/api/admin/upload/route.ts` |
| CloudinaryImage 래퍼 (loader + blur placeholder) | `src/components/CloudinaryImage.tsx` |
| Cloudinary URL 변환 헬퍼 (preset별 리사이즈, blur) | `src/lib/image.ts` |
| 시드 이미지 마이그레이션 스크립트 (placehold.co → Cloudinary 일괄 전환) | `scripts/migrate-seed-images.ts` |
| 시드 데이터 이미지 URL Cloudinary 전환 (celebStyles 20건, similarProducts 13건) | `prisma/seed-data/celebStyles.ts`, `prisma/seed-data/similarProducts.ts` |
| 기존 컴포넌트 CloudinaryImage 전환 (Image → CloudinaryImage) | `StyleCard.tsx`, `ProductCompareCard.tsx`, `PurchaseLinkList.tsx` |
| Upload 에러 코드 6개 + AUTH_REQUIRED 활성화 | `src/lib/api/errorCodes.ts`, `PROJECT_RULES.md` |
| env.ts Cloudinary 환경변수 활성화 (주석 해제) | `src/lib/env.ts` |
| withErrorHandler RouteContext 타입 export | `src/lib/api/withErrorHandler.ts` |

### 스크립트

| 항목 | 파일 |
|------|------|
| CLI 크롤링 스크립트 (`npm run crawl`) | `scripts/crawl-prices.ts` |
| 시드 이미지 Cloudinary 마이그레이션 (`npx tsx scripts/migrate-seed-images.ts`) | `scripts/migrate-seed-images.ts` |
| 환경변수 검증 스크립트 | `scripts/validate-env.ts` |
| 관리자 권한 부여/회수 (`npm run set-admin -- <email\|userId>`) | `scripts/set-admin.ts` |

### 현재 src 구조

```
src/
├── app/
│   ├── layout.tsx
│   ├── page.tsx                    ← 홈 (data 계층 → CategoryGrid)
│   ├── globals.css                 ← Tailwind directives만
│   ├── error.tsx                   ← 글로벌 에러 폴백
│   ├── not-found.tsx               ← 글로벌 404
│   ├── fonts/
│   ├── styles/
│   │   ├── page.tsx                ← 스타일 목록 (data 계층, 시즌 자동 정렬, 페이지네이션)
│   │   ├── loading.tsx
│   │   ├── error.tsx
│   │   └── [id]/
│   │       ├── page.tsx            ← 스타일 상세 → 유사 상품 (가격대 필터 + 정렬)
│   │       └── not-found.tsx
│   ├── products/
│   │   └── [id]/
│   │       ├── page.tsx            ← 상품 상세 → 구매처
│   │       ├── loading.tsx
│   │       ├── error.tsx
│   │       └── not-found.tsx
│   ├── login/
│   │   └── page.tsx                ← 소셜 로그인 (카카오/구글)
│   ├── admin/
│   │   ├── layout.tsx              ← 관리자 레이아웃 (role 체크 + 사이드바)
│   │   ├── page.tsx                ← 대시보드 (통계)
│   │   ├── actions.ts              ← Server Actions (CRUD)
│   │   ├── categories/
│   │   │   ├── page.tsx
│   │   │   └── CategoryManager.client.tsx
│   │   ├── styles/
│   │   │   ├── page.tsx
│   │   │   └── StyleManager.client.tsx
│   │   ├── products/
│   │   │   ├── page.tsx
│   │   │   └── ProductManager.client.tsx
│   │   └── purchase-links/
│   │       ├── page.tsx
│   │       └── LinkManager.client.tsx
│   └── api/
│       ├── categories/
│       │   ├── route.ts            (+route.test.ts)
│       │   └── [id]/styles/route.ts (+route.test.ts)
│       ├── styles/
│       │   ├── route.ts            (+route.test.ts)
│       │   └── [id]/
│       │       ├── route.ts        (+route.test.ts)
│       │       └── products/route.ts (+route.test.ts)
│       ├── products/
│       │   └── [id]/
│       │       ├── route.ts        (+route.test.ts)
│       │       └── links/route.ts  (+route.test.ts)
│       ├── search/
│       │   └── route.ts            (+route.test.ts)
│       ├── auth/
│       │   └── [...nextauth]/route.ts ← NextAuth.js 인증 핸들러
│       ├── admin/
│       │   ├── upload/route.ts     ← Cloudinary 이미지 업로드
│       │   └── images/
│       │       ├── search/route.ts ← Unsplash 이미지 검색
│       │       └── import/route.ts ← 외부 이미지 → Cloudinary 복사
│       └── cron/
│           └── crawl/route.ts      (+route.test.ts)  ← Vercel Cron 크롤링
├── components/
│   ├── admin/
│   │   └── ImageSearchModal.client.tsx ← 관리자 Unsplash 검색 모달
│   ├── ui/
│   │   ├── Badge.tsx
│   │   └── Skeleton.tsx
│   ├── CloudinaryImage.tsx          ← Cloudinary loader + blur placeholder 래퍼
│   ├── CategoryGrid.tsx
│   ├── StyleCard.tsx
│   ├── FilterBar.client.tsx
│   ├── Pagination.client.tsx       ← 페이지네이션 UI
│   ├── PriceFilter.client.tsx      ← 가격대 필터
│   ├── ProductSortBar.client.tsx   ← 상품 정렬 바
│   ├── ProductCompareCard.tsx
│   ├── PurchaseLinkList.tsx
│   ├── SessionProvider.client.tsx   ← NextAuth SessionProvider 래퍼
│   └── AuthButton.client.tsx        ← 로그인/로그아웃 버튼
├── lib/
│   ├── api/
│   │   ├── errorCodes.ts
│   │   ├── errors.ts              (+errors.test.ts)
│   │   ├── withErrorHandler.ts    (+withErrorHandler.test.ts)
│   │   ├── parseQueryParams.ts    (+parseQueryParams.test.ts)
│   │   ├── requireAdmin.ts         ← 관리자 API 공용 인증
│   │   └── cronAuth.ts             ← Bearer CRON_SECRET 검증
│   ├── admin/
│   │   └── actionUtils.ts         (+actionUtils.test.ts)  ← runAdminAction, FormData 리더
│   ├── domain.ts                   ← 성별·시즌·이미지 폴더 허용값과 라벨
│   ├── data/                       ← 데이터 접근 계층 (캐싱 포함)
│   │   ├── admin.ts                ← 관리자 CRUD + 대시보드 통계
│   │   ├── categories.ts           ← getCategories, getCategoryById
│   │   ├── styles.ts               ← getStylesPage, getStyleById, getStyleProducts
│   │   ├── products.ts             ← getProductById, getProductLinks
│   │   └── search.ts              ← searchAll
│   ├── auth.ts                      ← NextAuth.js v5 설정 (카카오/구글 + Prisma Adapter)
│   ├── prisma.ts
│   ├── redis.ts                    ← Upstash Redis 싱글턴 (없으면 null)
│   ├── cache.ts                    ← withCache, buildCacheKey, invalidateCache, CACHE_TTL
│   ├── logger.ts
│   ├── cloudinary.ts                ← Cloudinary SDK 싱글턴
│   ├── image.ts                     ← URL 변환 헬퍼 + next/image loader
│   ├── unsplash.ts                  ← Unsplash API 클라이언트 (관리자 이미지 검색)
│   ├── env.ts
│   ├── envRules.ts
│   └── scraper/
│       ├── wconcept.ts             (+wconcept.test.ts)
│       ├── crawl.ts                (+crawl.test.ts)  ← 크롤링 엔진
│       ├── registry.ts             ← 플랫폼 스크래퍼 레지스트리
│       ├── utils.ts                ← parsePrice, isSearchPageUrl
│       └── __fixtures__/           ← HTML fixture 2개 (W컨셉 상세, 실제 응답 발췌)
├── utils/
│   ├── format.ts                   ← formatPrice
│   ├── pagination.ts              (+pagination.test.ts)  ← parsePageParam, getTotalPages
│   └── season.ts                  (+season.test.ts)  ← getPrioritySeasons
└── types/
    ├── index.ts
    ├── api.ts
    ├── next-auth.d.ts              ← NextAuth 세션 타입 확장 (role)
    └── scraper.ts
```

---

## 완료된 작업 (이전 잔여 → 해결)

| 항목 | 상태 | 관련 커밋 |
|------|------|-----------|
| CategoryGrid 아이콘 매핑 (`seed-cat-*`) | ✅ 완료 | `fb30141` |
| lib/api 유틸 단위 테스트 (30개) | ✅ 완료 | `715881e` |
| mockData.ts 삭제 | ✅ 완료 | — |
| Phase 2 API 구현 (products/:id, links, search) | ✅ 완료 | `54e2cab` |
| API Route 핸들러 단위 테스트 (42개, 8개 라우트) | ✅ 완료 | `1963176` |
| 글로벌 error.tsx + products/[id]/loading.tsx 추가 | ✅ 완료 | `4e93345` |
| 페이지네이션 UI (styles 목록, 12개 단위) | ✅ 완료 | `5549537` |
| 가격대 필터 (~3만, 3~5만, 5~10만, 10~20만, 20만~) | ✅ 완료 | `5549537` |
| 상품 정렬 UI (유사도순/가격순/브랜드순) | ✅ 완료 | `5549537` |
| Upstash Redis 연동 + 캐시 유틸 구현 | ✅ 완료 | `545a837` |
| 데이터 접근 계층 추출 (`src/lib/data/` 4파일) | ✅ 완료 | `545a837` |
| API Route 8개 + 페이지 4개 → data 계층 리팩토링 | ✅ 완료 | `545a837` |
| 테스트 Prisma mock → data 계층 mock 전환 | ✅ 완료 | `545a837` |
| 문서 업데이트 (claude.md, PROJECT_RULES.md, README.md) | ✅ 완료 | `545a837` |
| Cheerio 기반 가격 크롤러 (무신사/29CM/W컨셉) + Cron | ✅ 완료 | `4f4b30d` |
| API 응답 `{ data }` 래퍼 통일 + 가격 stale 감지 | ✅ 완료 | `eac4d6e` |
| env.ts lazy 평가 + DIRECT_URL/CRON_SECRET 추가 | ✅ 완료 | `86edf1c` |
| 가격 0원 상품 필터링 + 문서 업데이트 | ✅ 완료 | `1120170` |
| Cloudinary 이미지 파이프라인 (업로드 API + URL 헬퍼 + blur placeholder) | ✅ 완료 | — |
| 시드 이미지 Cloudinary 마이그레이션 (placehold.co → Cloudinary, 33건) | ✅ 완료 | — |
| 기존 컴포넌트 CloudinaryImage 전환 (StyleCard, ProductCompareCard, PurchaseLinkList) | ✅ 완료 | — |
| Upload 에러 코드 추가 + AUTH_REQUIRED 활성화 | ✅ 완료 | — |
| NextAuth.js v5 카카오/구글 소셜 로그인 (Prisma Adapter + 로그인 페이지) | ✅ 완료 | — |
| 인증 테이블 추가 (User, Account, Session, VerificationToken) | ✅ 완료 | — |
| AUTH_TOKEN_EXPIRED, AUTH_FORBIDDEN 에러 코드 활성화 | ✅ 완료 | — |
| SessionProvider + AuthButton 레이아웃 연동 | ✅ 완료 | — |
| 관리자 페이지 (대시보드 + 카테고리/스타일/상품/구매처 CRUD) | ✅ 완료 | — |
| 관리자 권한 체크 (세션 role="admin" 검증) | ✅ 완료 | — |
| Admin 데이터 계층 (CRUD + 캐시 무효화) | ✅ 완료 | — |
| Server Actions 기반 관리자 CRUD | ✅ 완료 | — |
| PWA 설정 (manifest + 서비스워커 + 아이콘 + 메타태그) | ✅ 완료 | `0845d5a` |
| 관리자 Unsplash 이미지 검색 + 스타일 출처 메타데이터 (SSRF 가드) | ✅ 완료 | `02ed08b` |
| DB 없이 빌드 가능 (홈 force-dynamic), viewport 분리, NextAuth trustHost | ✅ 완료 | `da25508` |
| 상세 페이지 CloudinaryImage 통일 (외부 이미지 호스트 에러 방지) | ✅ 완료 | `da25508` |
| 관리자 권한 부여 스크립트 (`npm run set-admin`) + 관리자 링크 admin 전용 노출 | ✅ 완료 | `290c51b` |
| 시드 구매처 링크 404 해결 (플랫폼 검색 URL) + 크롤러 검색 URL 스킵 | ✅ 완료 | `acb8d4c` |
| Redis 장애 시 응답 지연 방지 (재시도 1회 + 서킷 브레이커) | ✅ 완료 | `3a2b2da` |
| 미설정 소셜 로그인 버튼 숨김 | ✅ 완료 | `281d314` |
| Vercel 함수 리전 hnd1 이전 (응답 10초대 → 0.1~0.5초) | ✅ 완료 | `72b0c09` |
| Supabase 전체 테이블 RLS 활성화 | ✅ 완료 | `adb9206` |
| 운영 복구: Supabase restore, 누락 마이그레이션 2개 적용, Vercel 환경변수 4개 추가 | ✅ 완료 | — |

---

## 남은 작업

### 운영 (사용자 조치 필요)

- [ ] **운영 관리자 지정**: https://aideals-ten.vercel.app 에서 카카오 로그인 → Supabase URL로 `npm run set-admin -- --list` 후 `npm run set-admin -- <userId>`. KOE006 오류 시 카카오 콘솔에 Redirect URI `https://aideals-ten.vercel.app/api/auth/callback/kakao` 등록
- [ ] **Vercel Upstash 변수 정리**: 소멸된 인스턴스를 가리키는 `UPSTASH_REDIS_REST_URL/TOKEN` 삭제 또는 새 Upstash 값으로 교체 (현재는 서킷 브레이커로 영향 최소화)
- [ ] **실제 구매처 URL 등록**: 시드 링크는 검색 결과 페이지라 크롤러가 가격을 갱신하지 않음. 관리자 > 구매처에서 실제 상품 상세 URL로 교체해야 가격 크롤링이 동작
- [ ] (선택) `UNSPLASH_ACCESS_KEY` 발급 — 관리자 이미지 검색
- [ ] (선택) Google OAuth 키 발급 — 설정 시 로그인 버튼 자동 노출
- [ ] Supabase 무료 플랜은 장기 미사용 시 프로젝트가 정지됨 — 운영 500 발생 시 먼저 프로젝트 상태 확인

### Phase 4

- ~~NextAuth.js 인증 (카카오/구글 소셜 로그인)~~ ✅
- ~~관리자 페이지~~ ✅
- ~~PWA 설정~~ ✅
- ~~GitHub Actions CI~~ ✅ (2026-12-10)
- [ ] 북마크/찜, 가격 변동 알림

### 기술 부채

- **무신사·29CM 가격 수집 불가**: 서버 요청이 403으로 차단되어 크롤러 대상에서 뺐다. 현재는 관리자 수동 입력. 자동화하려면 공식/제휴 API가 필요하다 (`docs/crawler.md`)
- **검색**: `contains`(ILIKE `%q%`) 풀스캔. 데이터가 수천 건을 넘으면 `pg_trgm` GIN 인덱스 도입. 검색어별 캐시는 적중률이 낮으므로 인기 검색어만 캐싱하는 방식 검토
- **캐시 무효화 방식**: SCAN 패턴 삭제. 키가 많아지면 태그/버전 키 방식으로 전환 검토

---

## 핵심 패턴 / 주의사항

### API Route 템플릿

```typescript
// src/app/api/xxx/route.ts — data 계층 함수를 호출하고, Prisma를 직접 사용하지 않는다
export const GET = withErrorHandler(async (req: NextRequest) => {
  const start = Date.now();
  const params = parseQueryParams<GetStylesParams>(req, { /* rules */ });
  const { styles: data, total } = await getStylesPage(params);
  logger.info("xxx 조회", { context: "api:xxx", duration: Date.now() - start });
  return NextResponse.json({ data, pagination: { page, limit, total, totalPages } });
});
```

### 동적 라우트 템플릿

```typescript
// src/app/api/xxx/[id]/route.ts — data 계층 함수 호출, 캐싱은 data 계층 내부에서 처리
export const GET = withErrorHandler(async (req: NextRequest, ctx: RouteContext) => {
  const { id } = await ctx.params;
  const item = await getXxxById(id);  // src/lib/data/xxx.ts
  if (!item) throw new NotFoundError("xxx", "XXX_NOT_FOUND");
  return NextResponse.json(item);
});
```

### 캐시 무효화 사용 가이드

쓰기 경로는 `src/lib/cache.ts`의 `invalidateCache(pattern)`을 직접 부르지 않는다. 패턴 문자열은 `src/lib/data/cacheInvalidation.ts`에만 있고, 쓰기 경로는 "무엇이 바뀌었는지"를 나타내는 아래 함수를 호출한다:

| 함수 (`src/lib/data/cacheInvalidation.ts`) | 호출 위치 | 무효화 대상 |
|-----------|-----------|------------|
| `invalidateCategory(id)` | 관리자 카테고리 생성·수정·삭제 (`src/lib/data/admin.ts`) | `categories:*`, `category:<id>` |
| `invalidateStyle(id, productIds?)` | 관리자 스타일 생성·수정·삭제 (`admin.ts`). 수정 시에는 속한 상품 id를 함께 넘긴다 | `styles:list*`, `style:<id>*`, (넘긴 상품의) `product:<id>*`, `search:*` |
| `invalidateProduct(productId, styleId)` | 관리자 상품 생성·수정·삭제, 구매처 생성·수정·삭제 (`admin.ts`). 구매처는 쓰기와 대표가격 갱신을 한 트랜잭션으로 묶고 커밋 후 호출한다. 상품의 스타일을 옮기면 이전 스타일에도 한 번 더 호출한다 | `product:<productId>*`, `style:<styleId>:products*`, `search:*` |
| `refreshProductsPricing(productIds, linkChangedProductIds?)` | 크롤러 가격 갱신 (`src/lib/scraper/crawl.ts`) | 대표가격을 다시 계산한 뒤, 구매처 데이터나 대표가격이 실제로 바뀐 상품만 `product:<id>*`. 스타일별 `style:<styleId>:products*`와 `search:*`는 실행당 한 번 |
| `invalidateSearch()` | 현재 직접 호출하는 곳 없음 (위 함수들이 `search:*`를 함께 지운다) | `search:*` |

**원칙:**
- DB에 CUD(Create/Update/Delete) 직후 관련 캐시를 즉시 무효화
- 새 쓰기 경로는 위 함수를 쓰고, 조회 함수의 캐시 키를 바꾸면 `cacheInvalidation.ts`의 `CACHE_PATTERNS`도 함께 맞춘다
- 패턴은 최소 범위로 지정 (`"*"` 전체 삭제보다 영향받는 prefix만)
- 연쇄 무효화 고려 (가격 변경 → 상품 캐시 + 목록 정렬 캐시 함께 무효화)
- 서킷 브레이커는 `withCache`와 `invalidateCache`가 공유한다. Redis 호출이 실패하면 30초간 둘 다 Redis를 건너뛰므로, 그 사이 건너뛴 무효화 대상은 TTL 동안 stale로 남을 수 있다. 서킷 상태는 `GET /api/health`의 `cache` 필드로 확인한다

### 절대 하면 안 되는 것

- `process.env.XXX` 직접 접근 금지 → `import { env } from "@/lib/env"` 사용
- Client Component에서 Prisma import 금지 → 빌드 실패
- API Route / 페이지에서 Prisma 직접 호출 금지 → `src/lib/data/` 계층 함수 사용
- `any` 타입 사용 금지
- `"use client"` 남용 금지 (실제 상호작용 필요한 컴포넌트만)
- 이미지 `<img>` 태그 직접 사용 금지 → `CloudinaryImage` 컴포넌트 사용 (`src/components/CloudinaryImage.tsx`)
- 스키마 변경을 로컬 DB에만 적용하고 끝내기 금지 → 운영 Supabase에도 `prisma migrate deploy` (과거 마이그레이션 2개 누락으로 운영 로그인 불가 상태였음)
- 새 테이블 추가 시 RLS 누락 금지 → 마이그레이션에 `ENABLE ROW LEVEL SECURITY` 포함
- 클라이언트가 보낸 URL을 서버에서 그대로 fetch 금지 → 허용 호스트 검증 (`isUnsplashApiUrl` 참고)

---

## 참고 문서

- `CLAUDE.md` — 코딩 컨벤션, 컴포넌트 패턴, API Route 패턴
- `PROJECT_RULES.md` — 테스트 전략(§1), 환경변수(§2), 커밋 규칙(§3), 응답 포맷(§4), 에러 코드(§5)
- `ideals_design.md` — 프로젝트 전체 설계 문서
- `prisma/schema.prisma` — DB 스키마 (타입 정의의 원본)
