// prisma/seed.ts
// upsert 사용 (멱등 실행)
// 실행: npx prisma db seed
//
// 대표가격(representativePrice)은 재고 있는 구매처의 최저가라는 규칙을 시드도 따른다.
// 시드 데이터의 값을 손으로 맞추지 않고, 구매처를 쓴 뒤 앱과 같은 syncRepresentativePrice로 다시 계산한다.

// src/lib 모듈(env 검증)이 import 시점에 DATABASE_URL을 읽으므로 가장 먼저 .env를 로드한다
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { syncRepresentativePrice } from "../src/lib/data/products";
import { SEED_CATEGORIES } from "./seed-data/categories";
import { SEED_CELEB_STYLES } from "./seed-data/celebStyles";
import { SEED_SIMILAR_PRODUCTS } from "./seed-data/similarProducts";
import { SEED_PURCHASE_LINKS } from "./seed-data/purchaseLinks";

const prisma = new PrismaClient();

/** 시드 구매처가 있는 상품 — 대표가격은 구매처에서 파생되므로 시드 값으로 덮어쓰지 않는다 */
const PRODUCT_IDS_WITH_LINKS = new Set(SEED_PURCHASE_LINKS.map((link) => link.productId));

async function main() {
  console.log("🌱 시드 데이터 삽입 시작...\n");

  // 1. 카테고리
  for (const cat of SEED_CATEGORIES) {
    await prisma.category.upsert({
      where: { id: cat.id },
      update: { name: cat.name, iconUrl: cat.iconUrl, sortOrder: cat.sortOrder },
      create: cat,
    });
  }
  console.log(`✅ 카테고리: ${SEED_CATEGORIES.length}개`);

  // 2. 셀럽 스타일
  for (const style of SEED_CELEB_STYLES) {
    await prisma.celebStyle.upsert({
      where: { id: style.id },
      update: {
        celebName: style.celebName,
        imageUrl: style.imageUrl,
        categoryId: style.categoryId,
        colors: style.colors,
        gender: style.gender,
        season: style.season,
      },
      create: style,
    });
  }
  console.log(`✅ 셀럽 스타일: ${SEED_CELEB_STYLES.length}개`);

  // 3. 유사 상품
  for (const prod of SEED_SIMILAR_PRODUCTS) {
    await prisma.similarProduct.upsert({
      where: { id: prod.id },
      update: {
        styleId: prod.styleId,
        brandName: prod.brandName,
        productName: prod.productName,
        productImageUrl: prod.productImageUrl,
        // 구매처가 있는 상품은 재시드해도 대표가격을 되돌리지 않는다 (5단계에서 최저가로 맞춘다)
        ...(!PRODUCT_IDS_WITH_LINKS.has(prod.id) && {
          representativePrice: prod.representativePrice,
        }),
        similarityScore: prod.similarityScore,
      },
      create: prod,
    });
  }
  console.log(`✅ 유사 상품: ${SEED_SIMILAR_PRODUCTS.length}개`);

  // 4. 구매 링크
  for (const link of SEED_PURCHASE_LINKS) {
    await prisma.purchaseLink.upsert({
      where: { id: link.id },
      update: {
        productId: link.productId,
        platformName: link.platformName,
        platformLogoUrl: link.platformLogoUrl,
        price: link.price,
        currency: link.currency,
        productUrl: link.productUrl,
        inStock: link.inStock,
      },
      create: link,
    });
  }
  console.log(`✅ 구매 링크: ${SEED_PURCHASE_LINKS.length}개`);

  // 5. 대표가격 동기화 — 구매처가 있는 상품을 재고 있는 구매처의 최저가로 맞춘다
  // 시드의 클라이언트로 연 트랜잭션을 넘겨, 앱 싱글턴 클라이언트로 별도 연결을 열지 않는다
  for (const productId of PRODUCT_IDS_WITH_LINKS) {
    await prisma.$transaction((tx) => syncRepresentativePrice(productId, tx));
  }
  console.log(`✅ 대표가격 동기화: ${PRODUCT_IDS_WITH_LINKS.size}개 상품`);

  console.log("\n🎉 시드 데이터 삽입 완료!");
}

main()
  .catch((e) => {
    console.error("❌ 시드 실패:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
