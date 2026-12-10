// src/app/styles/[id]/page.tsx — 스타일 상세 → 유사 상품 비교

import { cache, Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CloudinaryImage } from "@/components/CloudinaryImage";
import { Badge } from "@/components/ui/Badge";
import { PriceFilter } from "@/components/PriceFilter.client";
import { ProductCompareCard } from "@/components/ProductCompareCard";
import { ProductSortBar } from "@/components/ProductSortBar.client";
import { getStyleById, getStyleProducts } from "@/lib/data/styles";
import { DEFAULT_PRODUCT_SORT, GENDER_LABEL, SEASON_LABEL, isProductSort } from "@/lib/domain";
import { formatPrice } from "@/utils/format";
import { firstParam, type PageSearchParams } from "@/utils/searchParams";

interface StyleDetailPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<PageSearchParams>;
}

/**
 * "30000-50000", "200000-" 형태의 가격대를 파싱한다. 숫자가 아니면 해당 경계는 무시한다.
 * 하한은 포함, 상한은 미포함이다 (getStyleProducts 참조)
 */
const parsePriceRange = (range: string | null): { minPrice?: number; maxPrice?: number } => {
  if (!range) return {};
  const [minStr = "", maxStr = ""] = range.split("-");
  const toPrice = (value: string): number | undefined =>
    /^\d+$/.test(value) ? Number(value) : undefined;
  return { minPrice: toPrice(minStr), maxPrice: toPrice(maxStr) };
};

/** generateMetadata와 페이지가 같은 스타일을 두 번 조회하지 않도록 요청 단위로 공유한다 */
const loadStyle = cache(getStyleById);

export const generateMetadata = async ({ params }: StyleDetailPageProps): Promise<Metadata> => {
  const { id } = await params;
  const style = await loadStyle(id);
  if (!style) return { title: "스타일을 찾을 수 없어요 — aideals" };

  const title = `${style.celebName} 스타일 — aideals`;
  const description = `${style.celebName} 착용 스타일과 유사한 상품을 브랜드·가격별로 비교하세요`;
  return {
    title,
    description,
    openGraph: { title, description, images: [{ url: style.imageUrl }] },
  };
};

export default async function StyleDetailPage({ params, searchParams }: StyleDetailPageProps) {
  const { id } = await params;
  const query = await searchParams;
  // 같은 키가 반복되면 배열로 오므로 첫 값만 쓴다 (PriceFilter·ProductSortBar가 읽는 값과 같다)
  const sortParam = firstParam(query.sort);
  const sort = sortParam && isProductSort(sortParam) ? sortParam : DEFAULT_PRODUCT_SORT;
  const priceRange = firstParam(query.priceRange) ?? null;

  // 스타일과 상품 목록은 동시에 조회한다. 없는 스타일이면 상품 조회는 빈 배열을 돌려주므로 404 판정은 그대로다
  const [style, products] = await Promise.all([
    loadStyle(id),
    getStyleProducts(id, { ...parsePriceRange(priceRange), sort }),
  ]);
  if (!style) {
    notFound();
  }

  const prices = products.map((product) => product.representativePrice);

  return (
    <div className="flex flex-col gap-6">
      {/* 뒤로가기 */}
      <Link
        href={`/styles?categoryId=${style.categoryId}`}
        className="self-start text-sm text-gray-500 hover:text-gray-900"
      >
        ← 목록으로
      </Link>

      {/* 셀럽 스타일 정보 */}
      <div className="flex flex-col gap-4 md:flex-row md:gap-6">
        <div className="relative aspect-[4/5] w-full overflow-hidden rounded-xl bg-gray-100 md:w-80 md:shrink-0">
          <CloudinaryImage
            src={style.imageUrl}
            alt={`${style.celebName} 스타일`}
            fill
            className="object-cover"
            sizes="(max-width: 768px) 100vw, 320px"
            priority
          />
        </div>
        <div className="flex flex-col gap-3">
          <h1 className="text-xl font-bold text-gray-900">{style.celebName}</h1>
          <div className="flex flex-wrap gap-1.5">
            <Badge label={GENDER_LABEL[style.gender] ?? style.gender} variant="gender" />
            <Badge label={SEASON_LABEL[style.season] ?? style.season} variant="season" />
            {style.colors.map((color) => (
              <Badge key={color} label={color} variant="tag" />
            ))}
          </div>
          {style.photographer && style.sourceName && (
            <p className="text-xs text-gray-400">
              Photo:{" "}
              {style.sourceUrl ? (
                <a
                  href={style.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline hover:text-gray-600"
                >
                  {style.photographer} / {style.sourceName}
                </a>
              ) : (
                <span>
                  {style.photographer} / {style.sourceName}
                </span>
              )}
            </p>
          )}
        </div>
      </div>

      {/* 유사 상품 비교 */}
      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-gray-900">유사 상품</h2>
          <span className="text-sm text-gray-500">{products.length}개</span>
        </div>

        {/* 가격대 필터 + 정렬 */}
        <div className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-14 shrink-0 text-xs font-semibold text-gray-500">가격대</span>
            <Suspense>
              <PriceFilter currentRange={priceRange} />
            </Suspense>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-14 shrink-0 text-xs font-semibold text-gray-500">정렬</span>
            <Suspense>
              <ProductSortBar currentSort={sort} />
            </Suspense>
          </div>
        </div>

        {products.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-16 text-gray-400">
            <span className="text-4xl">👕</span>
            <p className="text-sm">
              {priceRange ? "해당 가격대의 상품이 없어요" : "유사 상품이 아직 등록되지 않았어요"}
            </p>
          </div>
        ) : (
          <>
            {/* 가격 범위 요약 */}
            <p className="text-sm text-gray-500">
              {formatPrice(Math.min(...prices))} ~ {formatPrice(Math.max(...prices))}
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
              {products.map((product) => (
                <ProductCompareCard key={product.id} product={product} />
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
