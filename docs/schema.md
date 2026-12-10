# 데이터 모델 상세

> DB 관련 작업 시 이 문서와 `prisma/schema.prisma`(원본)를 함께 참조한다.
> 스키마 구조는 반드시 `prisma/schema.prisma`를 기준으로 한다 (이 문서에 스키마를 복사하지 않는다).

---

## 핵심 엔티티 & 관계

```
Category ──1:N──▶ CelebStyle ──1:N──▶ SimilarProduct ──1:N──▶ PurchaseLink
```

- Category는 대분류 6개(아우터, 상의, 하의, 원피스/스커트, 신발, 가방)만 존재. 세부 카테고리(소분류) 없음.

---

## 비즈니스 규칙

- `gender` 허용 값: `"male"` | `"female"`
- `season` 허용 값: `"spring"` | `"summer"` | `"fall"` | `"winter"` (시즌 자동 정렬용, 필터 UI 노출 안 함)
- `colors`는 문자열 배열 (예: `["블랙", "화이트", "베이지"]`)
- `currency` 기본값: `"KRW"`
- `similarityScore` 범위: 0~1
- `inStock` 기본값: `true`
- `sortOrder`는 카테고리 표시 순서 (낮을수록 먼저 표시)
- CelebStyle 출처 메타데이터(`sourceUrl`, `photographer`, `sourceName`, `licenseType`)는 모두 nullable. `photographer`와 `sourceName`이 둘 다 있을 때만 스타일 상세에 "Photo: 작가 / 소스"로 표기
- User `role` 허용 값: `"user"`(기본) | `"admin"`. 관리자 지정은 `npm run set-admin`
- PurchaseLink `productUrl`이 검색 결과 페이지(`/search`, `searchResult`)면 크롤러가 가격을 갱신하지 않는다 (`isSearchPageUrl`)
- PurchaseLink `lastCheckedAt`은 **가격을 실제로 확인한 시각**(스테일 경고 기준)으로, 크롤러가 가격을 읽었을 때와 관리자가 구매처를 추가·수정했을 때 갱신된다. `lastAttemptedAt`은 크롤러가 **시도한 시각**(성공 여부 무관, 배치 순환용)이다
- SimilarProduct `representativePrice`는 재고 있는 구매처의 최저가. 크롤러, 관리자 구매처 추가·수정·삭제, 시드(`prisma/seed.ts`)가 모두 `syncRepresentativePrice`로 다시 계산한다 (구매처가 아직 없는 상품만 폼·시드 입력값을 쓴다). 크롤러는 링크 변경 여부와 무관하게 크롤링에 성공한 상품을 매번 다시 맞춘다. 재고 있는 구매처가 없으면 0이고, 0인 상품은 목록·검색에 노출되지 않는다
- 허용값(gender, season 등)은 DB 제약이 아니라 쓰기 경로에서 검증한다. 목록은 `src/lib/domain.ts`
- 관리자 입력 URL(`imageUrl`, `productImageUrl`, `productUrl`, `platformLogoUrl`, `sourceUrl`)은 http(s)만 허용

---

## 테이블 매핑

| 모델 | DB 테이블명 |
|------|------------|
| Category | `categories` |
| CelebStyle | `celeb_styles` |
| SimilarProduct | `similar_products` |
| PurchaseLink | `purchase_links` |
| User / Account / Session / VerificationToken | `users` / `accounts` / `sessions` / `verification_tokens` (NextAuth Prisma Adapter) |

---

## 인덱스

PostgreSQL은 외래키에 인덱스를 자동으로 만들지 않으므로 스키마에 명시한다.

| 테이블 | 인덱스 | 용도 |
|--------|--------|------|
| `celeb_styles` | `(category_id, created_at)` | 카테고리별 목록 + 최신순 |
| `similar_products` | `(style_id)` | 스타일의 유사 상품 |
| `purchase_links` | `(product_id)`, `(last_attempted_at)` | 상품의 구매처 / 크롤러 배치 순서 |
| `accounts`, `sessions` | `(user_id)` | 인증 어댑터 조회 |

---

## 보안 (RLS)

- public 스키마의 모든 테이블은 RLS가 켜져 있고 정책은 없다 → Supabase REST API(anon/publishable 키)로는 읽기·쓰기 모두 불가
- 앱은 Prisma로 테이블 소유자(`postgres`) 계정을 사용해 RLS 영향을 받지 않는다
- 새 테이블을 추가하는 마이그레이션에는 `ALTER TABLE "<table>" ENABLE ROW LEVEL SECURITY;`를 함께 넣는다
