# CLAUDE.md — aideals 프로젝트 가이드

> 이 파일은 Claude Code가 이 프로젝트를 이해하고 작업할 때 참조하는 문서입니다.

---

## 프로젝트 개요

aideals는 패션 비교 플랫폼이다. 사용자가 의류 카테고리를 선택하면 해당 아이템을 착용한 셀럽/인플루언서 사진을 탐색하고, 유사 상품을 브랜드·가격별로 비교한 뒤, 구매 가능한 플랫폼까지 확인할 수 있는 모바일 우선(Mobile-First) 웹 애플리케이션이다.

### 핵심 사용자 플로우

```
카테고리 선택 → 셀럽 스타일 탐색 → 유사 상품 비교 → 구매처 확인
```

1. **카테고리 선택**: 대분류 6개(아우터, 상의, 하의, 원피스/스커트, 신발, 가방) 선택. 세부 카테고리(소분류) 없음
2. **셀럽 스타일 탐색**: 선택 카테고리에 해당하는 착용 사진 그리드 노출. 성별·색상 필터 지원. 시즌은 현재 계절 기준 자동 정렬
3. **유사 상품 비교**: 사진 선택 시 유사 상품 카드 리스트 표시 (이미지, 브랜드, 상품명, 가격). 가격대 필터 + 가격순·브랜드순·유사도순 정렬
4. **구매처 확인**: 상품 선택 시 판매 플랫폼 목록(무신사, 29CM, W컨셉, 쿠팡 등) + 가격 표시. 클릭 시 외부 링크 이동

---

## 기술 스택

| 영역 | 기술 | 버전 |
|------|------|------|
| 프레임워크 | Next.js (App Router) | 15.x |
| 언어 | TypeScript | 5.x |
| UI 라이브러리 | React | 19.x |
| 스타일링 | TailwindCSS | 3.x |
| 클라이언트 상태 | URL 쿼리 파라미터 (`useSearchParams`) | - |
| ORM | Prisma | 5.x |
| DB | PostgreSQL (Supabase) | - |
| 캐시 | Redis (Upstash) | - |
| 인증 | NextAuth.js (Auth.js) | 5.x beta |
| 이미지 CDN | Cloudinary | - |
| PWA | next-pwa | - |
| 크롤링 | Cheerio (정적 HTML 파싱) | - |
| 배포 | Vercel | - |
| CI/CD | GitHub Actions (`.github/workflows/ci.yml`: lint · typecheck · test · build) | - |

---

## 데이터 모델

- **스키마 원본 (Single Source of Truth)**: `prisma/schema.prisma`
- **비즈니스 규칙·테이블 매핑**: `docs/schema.md`
- **핵심 엔티티**: Category, CelebStyle, SimilarProduct, PurchaseLink
- **관계 요약**: Category → CelebStyle 1:N → SimilarProduct 1:N → PurchaseLink 1:N
- DB 관련 작업 시 `prisma/schema.prisma`를 먼저 읽고, 비즈니스 규칙은 `docs/schema.md` 참조

---

## API 엔드포인트

### 카테고리

| 메서드 | 경로 | 설명 | 쿼리 파라미터 |
|--------|------|------|---------------|
| GET | `/api/categories` | 카테고리 목록 조회 (대분류 6개) | - |
| GET | `/api/categories/:id/styles` | 특정 카테고리의 셀럽 스타일 목록 | `gender`, `color`, `page`, `limit` |

### 셀럽 스타일

| 메서드 | 경로 | 설명 | 쿼리 파라미터 |
|--------|------|------|---------------|
| GET | `/api/styles` | 스타일 목록 (필터링, 기본은 현재 계절 우선 정렬) | `categoryId`, `gender`, `color`, `page`, `limit`, `sort` (createdAt_desc, celebName_asc) |
| GET | `/api/styles/:id` | 스타일 상세 정보 | - |
| GET | `/api/styles/:id/products` | 해당 스타일의 유사 상품 목록 | `sort` (price, brand, similarity) |

### 상품

| 메서드 | 경로 | 설명 | 쿼리 파라미터 |
|--------|------|------|---------------|
| GET | `/api/products/:id` | 상품 상세 정보 | - |
| GET | `/api/products/:id/links` | 구매 가능 플랫폼 목록 | `sort` (price) |

### 검색

| 메서드 | 경로 | 설명 | 쿼리 파라미터 |
|--------|------|------|---------------|
| GET | `/api/search` | 통합 검색 | `q` (검색어), `type` (celeb, brand, product) |

### 관리자 / 운영

`/api/admin/upload`, `/api/admin/images/search`, `/api/admin/images/import`, `/api/cron/crawl` — 인증 방식과 파라미터는 `docs/api.md`, 크롤러 동작과 플랫폼별 상태는 `docs/crawler.md` 참조. 관리자 CRUD는 Server Actions(`src/app/admin/actions.ts`)로 처리한다.

---

## 주요 컴포넌트 명세

### CategoryGrid

- 카테고리 아이콘을 그리드로 표시
- 모바일: 3열, 데스크톱: 6열
- 대분류 6개 클릭 시 해당 카테고리의 스타일 목록(`/styles?categoryId=`)으로 이동
- 단순 이동이므로 Server Component + `<Link>`로 렌더링한다 (버튼 + `router.push`를 쓰지 않는다)

### StyleCard

- 셀럽 착용 사진 + 이름 + 태그 배지
- next/image 사용, lazy loading 필수
- 클릭 시 `/styles/[id]`로 이동

### ProductCompareCard

- 상품 이미지 + 브랜드명 + 상품명 + 가격
- 유사도 점수 시각적 표시 (프로그레스 바 등)
- 클릭 시 `/products/[id]`로 이동

### PurchaseLinkList

- 플랫폼 로고 + 이름 + 가격 + 재고 상태
- 최저가 하이라이트
- 클릭 시 외부 URL 새 탭 오픈 (`target="_blank"`, `rel="noopener noreferrer"`)

### FilterBar

- 성별(남/여) 단일 선택(선택 해제 시 전체), 색상(블랙, 화이트 등) 다중 선택
- 필터 상태의 기준은 URL 쿼리(`gender`, `color`)다. `useSearchParams`로 읽고 `router.push`로 갱신한다
- 별도 스토어를 두지 않는다 (직접 진입·새로고침·뒤로가기에서 버튼 상태와 결과가 어긋나지 않게)

---

## 코딩 컨벤션

### 일반 규칙

- 모든 코드는 TypeScript로 작성한다. `any` 사용을 금지한다.
- `src/types/index.ts`에 공유 타입을 정의하고, 프론트엔드와 API 양쪽에서 import한다.
- 컴포넌트는 함수형 컴포넌트 + Arrow Function으로 작성한다.
- 파일명은 컴포넌트는 PascalCase, 유틸/라이브러리는 camelCase를 사용한다.

### Next.js App Router

- 페이지 컴포넌트는 기본적으로 Server Component로 작성한다.
- 클라이언트 상호작용이 필요한 컴포넌트만 `"use client"` 지시어를 사용한다.
- API Route에서는 `NextRequest`/`NextResponse`를 사용한다.
- 데이터 페칭은 Server Component에서 직접 Prisma를 호출하거나, 클라이언트에서는 `fetch` + SWR 패턴을 사용한다.

### 스타일링 (TailwindCSS)

- Mobile-First로 작성한다: 기본 스타일이 모바일, `md:`, `lg:` 접두사로 확장한다.
- 커스텀 CSS 파일은 사용하지 않는다. 모든 스타일은 Tailwind 유틸리티 클래스로 처리한다.
- 반복되는 스타일 조합은 컴포넌트로 추출하되, `@apply`는 사용하지 않는다.
- 색상, 간격 등의 디자인 토큰은 `tailwind.config.ts`의 `theme.extend`에 정의한다.

### 클라이언트 상태

- 필터·정렬·페이지처럼 공유 가능한 화면 상태는 URL 쿼리 파라미터에 둔다. 같은 값을 스토어에 중복 보관하지 않는다.
- 컴포넌트 내부에서만 쓰는 상태는 `useState`로 충분하다.
- 현재 전역 스토어는 없다. URL로 표현할 수 없는 전역 클라이언트 상태(예: 찜 목록)가 생기면 그때 Zustand를 도입하고 `src/stores/use[Name]Store.ts` 형식으로 작성한다.
- 서버 데이터(API 응답)는 스토어에 넣지 않는다. Server Component에서 직접 패칭한다.

### 도메인 허용값·공용 유틸

- 성별·시즌·이미지 폴더의 허용값과 표시 라벨은 `src/lib/domain.ts`에만 정의한다. 컴포넌트·라우트에 문자열 배열을 다시 쓰지 않는다.
- 가격 표시는 `src/utils/format.ts`의 `formatPrice`, 계절 우선순위는 `src/utils/season.ts`, 페이지 번호 계산은 `src/utils/pagination.ts`를 쓴다.
- `representativePrice`는 재고 있는 구매처의 최저가에서 파생되는 값이다. 구매처를 바꾸는 코드는 `syncRepresentativePrice`(`src/lib/data/products.ts`)를 호출한다.
- data 계층(`src/lib/data/`)이 반환하는 값은 JSON 직렬화된 형태다. **날짜 필드는 ISO 문자열**이므로 `src/types/index.ts`의 타입을 쓰고, Date가 필요하면 소비 측에서 `new Date()`로 변환한다.

### Prisma

- Prisma 클라이언트는 `src/lib/prisma.ts`에서 싱글턴으로 관리한다.
- 쿼리 시 `select`나 `include`를 명시하여 필요한 필드만 가져온다.
- 스키마 변경 후에는 반드시 `npx prisma migrate dev --name <설명>`을 실행한다.
- 시드 데이터는 `prisma/seed.ts`에 작성한다.

### 이미지

- 모든 이미지는 `next/image`의 `<Image>` 컴포넌트를 사용한다.
- `width`, `height` 또는 `fill` 속성을 반드시 지정하여 레이아웃 시프트를 방지한다.
- 외부 이미지 도메인은 `next.config.mjs`의 `images.remotePatterns`에 등록한다.

### 에러 처리

- 에러는 `ERROR_CODES`(`src/lib/api/errorCodes.ts`)에 정의된 코드를 사용한다. 상태 코드를 직접 입력하지 않고 `AppError.fromCode()` 또는 서브클래스(`NotFoundError`, `ValidationError`)를 사용한다.
- API 에러 응답은 항상 `{ status, code, message, details? }` 구조다. `details`는 Validation/크롤러 등 추가 정보가 필요한 경우에만 포함한다.
- 페이지에는 `error.tsx`와 `loading.tsx`를 배치하여 에러/로딩 상태를 처리한다.
- 크롤러가 실패한 링크는 DB의 기존 가격을 그대로 두고, `lastCheckedAt`이 6시간을 넘으면 구매처 API가 `PRICE_DATA_STALE` 경고를 함께 반환한다.

> 에러 코드 목록, 응답 포맷, 구현 패턴 상세는 **[PROJECT_RULES.md > 5. 에러 코드 체계](./PROJECT_RULES.md#5-에러-코드-체계)** 를 참고한다.

---

## 코드 패턴 가이드

> 이 섹션은 프로젝트 전체에서 일관된 코드 스타일을 유지하기 위한 패턴 레퍼런스다.
> 새 파일을 생성하거나 기존 코드를 수정할 때 반드시 이 패턴을 따른다.

---

### 1. 파일 내부 코드 순서

모든 `.tsx` / `.ts` 파일은 아래 순서를 따른다:

```
1. "use client" 지시어 (필요한 경우만)
2. 외부 라이브러리 import
3. 내부 모듈 import (components, lib, stores, types 순)
4. interface / type 정의
5. 상수 정의
6. 헬퍼 함수 (컴포넌트 밖)
7. 메인 컴포넌트 or 핸들러 함수
8. 서브 컴포넌트 (같은 파일 내에서만 쓰이는 경우)
```

---

### 2. 타입 정의 규칙

- **Props, API 요청/응답 등 객체 형태**는 `interface`를 사용한다.
- **유니온, 유틸리티 타입 조합**만 `type`을 사용한다.
- 공유 타입은 `src/types/index.ts`에, 특정 도메인 타입은 `src/types/<domain>.ts`에 정의한다.

---

### 3. 컴포넌트 패턴

#### 3.1 Server Component (기본)

페이지 컴포넌트와 데이터 패칭이 필요한 컴포넌트는 Server Component로 작성한다. `"use client"` 지시어 없이 `async` 함수로 선언하며, Prisma 호출이나 시크릿 접근을 직접 수행한다.

#### 3.2 Client Component

사용자 상호작용(클릭, 입력, 상태 변경)이 필요한 컴포넌트에만 `"use client"`를 파일 최상단에 붙인다. Hook(useState, useEffect 등)이나 이벤트 핸들러가 필요한 경우가 해당된다.

#### 3.3 Server / Client 컴포넌트 분리 기준

| 기준 | Server Component | Client Component |
|------|-----------------|------------------|
| 데이터 패칭 (Prisma, fetch) | ✅ | ❌ |
| DB/시크릿 접근 | ✅ | ❌ |
| 단순 표시 (props만 받아서 렌더링) | ✅ | ❌ |
| onClick, onChange 등 이벤트 | ❌ | ✅ |
| useState, useEffect 등 Hook | ❌ | ✅ |
| URL 파라미터 읽기/쓰기 (useSearchParams) | ❌ | ✅ |

**패턴:** Server Component가 데이터를 패칭하고, Client Component에 props로 내려준다.

```
ServerPage (데이터 패칭)
  └─ ClientFilterBar (사용자 입력)
  └─ ServerStyleCard (표시만)
       └─ ClientBookmarkButton (클릭 이벤트)
```

---

### 4. API Route 패턴

#### 4.1 기본 구조

모든 API Route 핸들러는 `withErrorHandler` 래퍼로 감싸서 에러 처리를 통일한다.

```typescript
// src/app/api/styles/route.ts
export const GET = withErrorHandler(async (req: NextRequest) => {
  const params = parseQueryParams<GetStylesParams>(req, { /* 규칙 */ });
  const { styles, total } = await getStylesPage(params);   // 정렬·페이지네이션은 DB에서 처리
  return NextResponse.json({ data: styles, pagination: { ... } });
});
```

#### 4.2 동적 라우트 (단건 조회)

```typescript
// src/app/api/styles/[id]/route.ts
export const GET = withErrorHandler(async (req: NextRequest, ctx: RouteContext) => {
  const { id } = await ctx.params;
  const style = await getStyleById(id);
  if (!style) throw new NotFoundError("스타일", "STYLE_NOT_FOUND");
  return NextResponse.json(style);
});
```

> API Route는 Prisma를 직접 호출하지 않고, `src/lib/data/` 계층의 함수를 사용한다. 캐싱은 data 계층 내부에서 처리된다.

#### 4.3 API 응답 포맷

```
성공 (단건):  200 { id, name, ... }                          ← 데이터 직접 반환
성공 (목록):  200 { data: [...], pagination }                 ← data 배열 + 페이지네이션
에러:        4xx/5xx { status, code, message, details? }     ← 에러 코드 체계 (PROJECT_RULES.md §4)
```

---

### 5. 에러 처리 (중앙 집중)

- 에러 코드는 `src/lib/api/errorCodes.ts`의 `ERROR_CODES` 상수를 사용한다.
- 에러를 throw할 때 상태 코드를 직접 입력하지 않는다. `AppError.fromCode(code, message, details?)` 또는 서브클래스를 사용하면 `ERROR_STATUS_MAP`에서 상태 코드가 자동 결정된다.
- `withErrorHandler` 래퍼가 `{ status, code, message, details? }` 형태로 응답을 통일한다.

> 에러 클래스, 핸들러 래퍼, 응답 타입, 에러 코드 목록 등 **전체 구현 패턴은 [PROJECT_RULES.md > 5. 에러 코드 체계](./PROJECT_RULES.md#5-에러-코드-체계)** 를 참고한다.

---

### 6. 파라미터 검증

#### 6.1 쿼리 파라미터 파서 (GET)

```typescript
// src/lib/api/parseQueryParams.ts — 핵심 구조
export const parseQueryParams = <T>(req: NextRequest, rules: ParamRules): T => {
  // searchParams에서 값 추출 → rules 기반 타입 변환/검증 → 실패 시 ValidationError throw
};

// 사용: parseQueryParams<GetStylesParams>(req, {
//   gender: { type: "string", enum: ["male", "female"] },
//   page:   { type: "number", default: 1, min: 1, max: MAX_PAGE, integer: true },
//   limit:  { type: "number", default: 20, min: 1, max: 100, integer: true },
// });
```

ParamRule 인터페이스: `{ type, required?, default?, enum?, min?, max?, integer?, maxLength? }` — `page`·`limit`처럼 DB `skip`/`take`로 가는 number에는 `integer: true`를 붙이고, `page`에는 `max: MAX_PAGE`를 준다

#### 6.2 Request Body 검증 (POST/PUT/PATCH)

현재 쓰기 경로는 두 종류다:

- **관리자 Server Actions** (`src/app/admin/actions.ts`): 반드시 `runAdminAction`으로 감싸고, FormData는 `src/lib/admin/actionUtils.ts`의 리더(`requiredText`, `numberField`, `requiredUrl`, `oneOf` 등)로 읽는다. `formData.get(...) as string`이나 `Number(x) || undefined` 같은 직접 변환은 쓰지 않는다 (0을 입력 못 하고, 잘못된 값이 조용히 무시된다).
- **관리자 API Route** (`/api/admin/*`): JSON Body는 공용 파서 `src/lib/api/parseBody.ts`의 `parseJsonBody`와 리더(`requiredString`, `optionalString`, `requiredHttpUrl`, `stringArray`, `oneOf` 등)로 읽는다. `(await req.json()) as T`처럼 단언해서 쓰지 않는다 (타입이 다른 값이 500이 된다). multipart 등 그 외 입력은 라우트 안에서 검증하고 `ValidationError`를 throw한다.

외부에 링크로 노출되는 URL(상품 URL, 이미지 URL)은 `isHttpUrl`로 http(s)만 허용한다.

#### 6.3 관리자 인증

- 관리자 API Route는 `requireAdmin()`(`src/lib/api/requireAdmin.ts`)을 호출한다. 비로그인 401, 일반 사용자 403.
- 관리자 페이지(`src/app/admin/**/page.tsx`)와 레이아웃은 맨 위에서 `requireAdminPage()`(`src/lib/admin/requireAdminPage.ts`)를 호출한다. 비로그인은 `/login`, 일반 사용자는 `/`로 보낸다. 레이아웃 검사만 믿지 않는다 (레이아웃은 탐색마다 다시 실행되지 않는다).
- Cron·운영 스크립트용 Bearer 토큰은 `hasValidCronSecret(req)`(`src/lib/api/cronAuth.ts`)로 검증한다.

---

### 7. 프로젝트 구조 규칙

```
src/
├── app/                          # Next.js App Router (페이지 + API)
│   ├── api/                      # API Route 핸들러
│   └── (pages)/                  # 페이지 컴포넌트
├── components/
│   ├── ui/                       # 범용 UI (Button, Card, Modal, Skeleton)
│   ├── [ComponentName].tsx       # 도메인 컴포넌트 (CategoryGrid, StyleCard 등)
│   └── [ComponentName].client.tsx # 같은 이름의 Client 분리본 (필요 시)
├── lib/
│   ├── api/                      # API 유틸리티 (에러, 파서, 핸들러 래퍼, requireAdmin, cronAuth)
│   ├── admin/                    # 관리자 Server Action 유틸 (runAdminAction, FormData 리더)
│   ├── domain.ts                 # 도메인 허용값·라벨 (성별, 시즌, 이미지 폴더)
│   ├── data/                     # 데이터 접근 계층 (캐싱 포함, API·페이지 공용)
│   │   ├── categories.ts         # getCategories, getCategoryById
│   │   ├── styles.ts             # getStylesPage, getStyleById, getStyleProducts
│   │   ├── products.ts           # getProductById, getProductLinks
│   │   └── search.ts             # searchAll
│   ├── prisma.ts                 # Prisma 클라이언트 싱글턴
│   ├── redis.ts                  # Upstash Redis 클라이언트 싱글턴
│   ├── cache.ts                  # 캐시 유틸 (withCache, buildCacheKey, CACHE_TTL)
│   └── scraper/                  # 크롤러 모듈
├── utils/                        # 순수 함수 (formatPrice, getPrioritySeasons)
├── types/                        # 공유 타입 정의
│   ├── index.ts                  # 도메인 엔티티 타입
│   └── api.ts                    # API 요청/응답 타입
```

### 배치 규칙

- **한 곳에서만 쓰이는 타입**: 해당 파일 내부에 정의
- **2곳 이상에서 쓰이는 타입**: `src/types/`로 이동
- **컴포넌트와 1:1 대응되는 Client 분리**: `ComponentName.client.tsx` 네이밍
- **API 유틸리티**: 반드시 `src/lib/api/` 아래에 배치
- **데이터 접근 함수 (캐싱 포함)**: `src/lib/data/` 아래에 배치
- **순수 함수 (날짜 포맷, 가격 포맷 등)**: `src/utils/`에 배치
- **도메인 허용값·라벨**: `src/lib/domain.ts`에 배치

---

### 8. Export 규칙

| 대상 | 방식 | 이유 |
|------|------|------|
| 페이지 컴포넌트 (page.tsx) | `export default` | Next.js App Router 요구사항 |
| 일반 컴포넌트 | `export { ComponentName }` | 명시적 named export, barrel export 가능 |
| 라이브러리/유틸 함수 | `export const fn = ...` | named export |
| 타입/인터페이스 | `export interface ...` | named export |

---

## 검증 명령

코드를 수정한 뒤에는 아래 세 가지를 통과시킨다. CI(`.github/workflows/ci.yml`)도 push·PR마다 같은 명령을 실행하고, 마지막에 `npm run build`로 빌드까지 확인한다.

```bash
npm run lint        # ESLint
npm run typecheck   # tsc --noEmit
npm test            # vitest run
```

---

## Git 커밋 규칙

```
<type>(<scope>): <subject>

[body]

[footer]
```

- **Type**: feat, fix, refactor, style, design, docs, test, chore, init, db, perf, ci, deploy, revert
- **Scope**: category, style, product, purchase, search, ui, layout, auth, prisma, cache, scraper, image, pwa, store, api, config, deps, cicd
- **Subject**: 한글, 50자 이내, 마침표 없이, 명령형
- **Body** (선택): Subject와 빈 줄 1개로 구분, `-`로 시작, 72자 이내
- **Footer** (선택): `Phase: 1~4`, `Breaking: 내용`

`.githooks/commit-msg`가 형식을 자동 검증하며, 위반 시 커밋이 거부된다. 훅은 저장소에 포함되어 있고, 클론 후 `npm run hooks:install`을 한 번 실행하면 적용된다.
커밋 전 반드시 사용자에게 커밋 메시지를 보여주고 승인을 받은 후 실행한다.
파일이나 커밋 이력을 삭제하는 git 명령은 사용하지 않는다.

> 상세 규칙은 **[PROJECT_RULES.md > 3. 브랜치 전략 및 Git 커밋 규칙](./PROJECT_RULES.md#3-브랜치-전략-및-git-커밋-규칙)** 를 참고한다.

---

## 환경 변수

- **`process.env` 직접 접근 금지.** 반드시 `src/lib/env.ts`에서 export한 값을 import하여 사용한다.
- **`NEXT_PUBLIC_` 접두사는 시크릿에 절대 붙이지 않는다.** 이 접두사가 붙으면 빌드 시 브라우저 번들에 인라인되어 누구나 볼 수 있다.
- **환경 변수 추가 시 5곳을 한 세트로 업데이트한다:** `src/lib/env.ts` → `src/lib/envRules.ts`의 `ENV_RULES` → `.env.example` → `.env.local` → `PROJECT_RULES.md` 변수 목록 테이블

### 환경 변수 검증 타이밍

환경 변수는 **두 시점**에 자동 검증된다:

1. **Git 커밋 전 (pre-commit hook)**: 순수 shell — `.env` 커밋 방지, 필수 키 동기화, `NEXT_PUBLIC_` 시크릿 유출 감지. 위반 시 커밋 거부.
2. **`npm run dev` / `npm run build` 전 (predev/prebuild)**: `validate-env.ts` full 모드 — 키 존재 + 값 형식 검증 + DB 연결 테스트. 실패 시 앱 시작 차단.

수동 실행:
- `npm run validate-env` — full 모드 (키 + 형식 + DB)
- `npm run validate-env:skip-db` — full 모드에서 DB 연결만 건너뜀

> 변수 목록, 환경 파일 구분, 검증 로직 패턴, 유출 대응 절차 등 상세 규칙은 **[PROJECT_RULES.md > 2. 환경 변수 관리](./PROJECT_RULES.md#2-환경-변수-관리)** 를 참고한다.

---

## 주의사항

- Prisma 클라이언트를 Server Component나 API Route에서만 사용한다. 클라이언트 컴포넌트에서 직접 import하면 빌드가 실패한다.
- `"use client"` 지시어는 실제로 브라우저 상호작용이 필요한 컴포넌트에만 붙인다. 남용하면 Server Components의 성능 이점을 잃는다.
- 크롤러 레지스트리에는 실제 응답으로 검증한 플랫폼만 등록한다. 파서는 반드시 **실제 응답에서 발췌한 fixture**로 검증한다. 추정한 HTML로 fixture를 만들면 테스트는 통과해도 운영에서는 동작하지 않는다. 플랫폼별 검증 상태는 `docs/crawler.md` 참조.
- 무신사·29CM처럼 서버 요청을 차단(403)하는 사이트는 차단을 우회하지 않는다. 공식/제휴 API 또는 관리자 수동 입력으로 해결한다.
- Cron 크롤링은 함수 실행 시간 제한이 있으므로 전체를 한 번에 돌지 않는다. `crawlAll({ limit, timeBudgetMs })`로 배치 처리한다.
- 목록 조회는 DB에서 페이지네이션한다. 전체를 읽어 메모리에서 `slice`하지 않는다.
- 외래키 컬럼에는 `@@index`를 명시한다 (PostgreSQL은 FK에 인덱스를 자동으로 만들지 않는다).
- 외부 플랫폼 링크에는 반드시 `rel="noopener noreferrer"`를 추가한다.
- 이미지 도메인을 추가할 때는 `next.config.mjs`의 `images.remotePatterns`를 업데이트한다.
