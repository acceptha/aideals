// src/types/index.ts
// 도메인 엔티티 공유 타입 (data 계층이 반환하는 직렬화된 형태)
// Single Source of Truth: prisma/schema.prisma
//
// 날짜 필드는 ISO 문자열이다. data 계층은 withCache를 거치며 JSON 직렬화된 값을 반환한다.
// gender/season은 DB 컬럼이 String이라 string으로 두고, 허용값은 src/lib/domain.ts에서 검증한다.

export type { Gender, Season, ImageFolder } from "@/lib/domain";

export interface Category {
  id: string;
  name: string;
  iconUrl: string | null;
  sortOrder: number;
}

export interface CelebStyle {
  id: string;
  celebName: string;
  imageUrl: string;
  categoryId: string;
  colors: string[];
  gender: string;
  season: string;
  sourceUrl: string | null;
  photographer: string | null;
  sourceName: string | null;
  licenseType: string | null;
  createdAt: string;
}

export interface SimilarProduct {
  id: string;
  styleId: string;
  brandName: string;
  productName: string;
  productImageUrl: string;
  representativePrice: number;
  similarityScore: number;
  createdAt: string;
}

export interface PurchaseLink {
  id: string;
  productId: string;
  platformName: string;
  platformLogoUrl: string | null;
  price: number;
  currency: string;
  productUrl: string;
  inStock: boolean;
  lastCheckedAt: string;
}
