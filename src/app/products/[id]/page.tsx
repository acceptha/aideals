// src/app/products/[id]/page.tsx — 상품 상세 → 구매처 확인

import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CloudinaryImage } from "@/components/CloudinaryImage";
import { PurchaseLinkList } from "@/components/PurchaseLinkList";
import { getProductById, getProductLinks } from "@/lib/data/products";
import { UNAVAILABLE_PRICE_LABEL, formatRepresentativePrice } from "@/utils/format";

interface ProductDetailPageProps {
  params: Promise<{ id: string }>;
}

/** generateMetadata와 페이지가 같은 상품을 두 번 조회하지 않도록 요청 단위로 공유한다 */
const loadProduct = cache(getProductById);

export const generateMetadata = async ({ params }: ProductDetailPageProps): Promise<Metadata> => {
  const { id } = await params;
  const product = await loadProduct(id);
  if (!product) return { title: "상품을 찾을 수 없어요 — aideals" };

  const title = `${product.brandName} ${product.productName} — aideals`;
  // 대표가격 0(구매 가능한 곳 없음)이면 설명에서 가격을 뺀다
  const price = formatRepresentativePrice(product.representativePrice);
  const description = `${[product.brandName, product.productName, price].filter(Boolean).join(" ")} — 구매처별 가격을 비교하세요`;
  return {
    title,
    description,
    openGraph: { title, description, images: [{ url: product.productImageUrl }] },
  };
};

export default async function ProductDetailPage({ params }: ProductDetailPageProps) {
  const { id } = await params;

  // 상품과 구매처는 동시에 조회한다. 없는 상품이면 구매처 조회는 빈 목록을 돌려주므로 404 판정은 그대로다
  const [product, { links, stale }] = await Promise.all([
    loadProduct(id),
    getProductLinks(id, "price"),
  ]);
  if (!product) {
    notFound();
  }

  const scorePercent = Math.round(product.similarityScore * 100);
  // 모든 구매처가 품절이면 대표가격이 0이다. "0원" 대신 안내 문구를 보여준다
  const price = formatRepresentativePrice(product.representativePrice);

  return (
    <div className="flex flex-col gap-6">
      {/* 뒤로가기 */}
      <Link
        href={`/styles/${product.style.id}`}
        className="self-start text-sm text-gray-500 hover:text-gray-900"
      >
        ← {product.style.celebName} 스타일로
      </Link>

      {/* 상품 정보 */}
      <div className="flex flex-col gap-4 md:flex-row md:gap-6">
        <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-gray-100 md:w-72 md:shrink-0">
          <CloudinaryImage
            src={product.productImageUrl}
            alt={`${product.brandName} ${product.productName}`}
            fill
            className="object-cover"
            sizes="(max-width: 768px) 100vw, 288px"
            priority
          />
        </div>
        <div className="flex flex-col gap-3">
          <p className="text-sm font-semibold text-gray-500">{product.brandName}</p>
          <h1 className="text-xl font-bold text-gray-900">{product.productName}</h1>
          {price ? (
            <p className="text-2xl font-bold text-gray-900">{price}</p>
          ) : (
            <p className="text-sm font-medium text-gray-500">{UNAVAILABLE_PRICE_LABEL}</p>
          )}
          <div className="flex items-center gap-2">
            <div className="h-2 w-24 overflow-hidden rounded-full bg-gray-200">
              <div
                className="h-full rounded-full bg-purple-500"
                style={{ width: `${scorePercent}%` }}
              />
            </div>
            <span className="text-sm text-purple-600">유사도 {scorePercent}%</span>
          </div>
        </div>
      </div>

      {/* 구매처 목록 */}
      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-gray-900">구매처</h2>
          <span className="text-sm text-gray-500">{links.length}개 플랫폼</span>
        </div>
        {stale && (
          <p className="rounded-lg bg-yellow-50 px-4 py-3 text-sm text-yellow-800">
            가격 정보가 오래되어 실제와 다를 수 있습니다
          </p>
        )}
        <PurchaseLinkList links={links} />
      </section>
    </div>
  );
}
