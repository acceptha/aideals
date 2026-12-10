// src/lib/data/admin.ts — 관리자 데이터 접근 레이어
// 대시보드 통계 + 엔티티별 CRUD (캐시 무효화 포함)

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  invalidateCategory,
  invalidateProduct,
  invalidateStyle,
} from "@/lib/data/cacheInvalidation";
import { syncRepresentativePrice } from "@/lib/data/products";

/** 관리자 목록 한 페이지 크기 */
export const ADMIN_PAGE_SIZE = 50;

const pageArgs = (page: number) => ({
  skip: (page - 1) * ADMIN_PAGE_SIZE,
  take: ADMIN_PAGE_SIZE,
});

// ── Dashboard ──

export interface DashboardStats {
  categoryCount: number;
  styleCount: number;
  productCount: number;
  linkCount: number;
  userCount: number;
}

export const getDashboardStats = async (): Promise<DashboardStats> => {
  const [categoryCount, styleCount, productCount, linkCount, userCount] =
    await Promise.all([
      prisma.category.count(),
      prisma.celebStyle.count(),
      prisma.similarProduct.count(),
      prisma.purchaseLink.count(),
      prisma.user.count(),
    ]);
  return { categoryCount, styleCount, productCount, linkCount, userCount };
};

// ── Categories ──

export const getAdminCategories = () =>
  prisma.category.findMany({
    orderBy: { sortOrder: "asc" },
    include: { _count: { select: { styles: true } } },
  });

export const createCategory = async (data: Prisma.CategoryUncheckedCreateInput) => {
  const result = await prisma.category.create({ data });
  await invalidateCategory(result.id);
  return result;
};

export const updateCategory = async (
  id: string,
  data: Prisma.CategoryUncheckedUpdateInput,
) => {
  const result = await prisma.category.update({ where: { id }, data });
  await invalidateCategory(id);
  return result;
};

export const deleteCategory = async (id: string) => {
  await prisma.category.delete({ where: { id } });
  await invalidateCategory(id);
};

// ── Styles ──

export const getAdminStyles = async (page = 1) => {
  const [rows, total] = await Promise.all([
    prisma.celebStyle.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      include: {
        category: { select: { name: true } },
        _count: { select: { products: true } },
      },
      ...pageArgs(page),
    }),
    prisma.celebStyle.count(),
  ]);
  return { rows, total };
};

/** 상품 폼의 스타일 선택 목록 (전체, 최소 필드) */
export const getStyleOptions = () =>
  prisma.celebStyle.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: { id: true, celebName: true },
  });

export const createStyle = async (data: Prisma.CelebStyleUncheckedCreateInput) => {
  const result = await prisma.celebStyle.create({ data });
  await invalidateStyle(result.id);
  return result;
};

export const updateStyle = async (
  id: string,
  data: Prisma.CelebStyleUncheckedUpdateInput,
) => {
  const result = await prisma.celebStyle.update({ where: { id }, data });
  // 상품 상세 캐시가 스타일의 celebName·imageUrl을 담고 있어 속한 상품도 함께 무효화한다
  const products = await prisma.similarProduct.findMany({
    where: { styleId: id },
    select: { id: true },
  });
  await invalidateStyle(id, products.map((product) => product.id));
  return result;
};

export const deleteStyle = async (id: string) => {
  // 상품이 남아 있는 스타일은 FK 제약으로 삭제되지 않으므로 상품 캐시는 대상이 아니다
  await prisma.celebStyle.delete({ where: { id } });
  await invalidateStyle(id);
};

// ── Products ──

export const getAdminProducts = async (page = 1) => {
  const [rows, total] = await Promise.all([
    prisma.similarProduct.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      include: {
        style: { select: { celebName: true } },
        _count: { select: { purchaseLinks: true } },
      },
      ...pageArgs(page),
    }),
    prisma.similarProduct.count(),
  ]);
  return { rows, total };
};

/** 구매처 폼의 상품 선택 목록 (전체, 최소 필드) */
export const getProductOptions = () =>
  prisma.similarProduct.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: { id: true, productName: true, brandName: true },
  });

export const createProduct = async (data: Prisma.SimilarProductUncheckedCreateInput) => {
  const result = await prisma.similarProduct.create({ data });
  await invalidateProduct(result.id, result.styleId);
  return result;
};

export const updateProduct = async (
  id: string,
  data: Prisma.SimilarProductUncheckedUpdateInput,
) => {
  const { result, previousStyleId } = await prisma.$transaction(async (tx) => {
    const previous = await tx.similarProduct.findUnique({
      where: { id },
      select: { styleId: true, _count: { select: { purchaseLinks: true } } },
    });
    const hasLinks = (previous?._count.purchaseLinks ?? 0) > 0;

    // 구매처가 있는 상품의 대표가격은 구매처 최저가가 기준이다.
    // 폼에 입력한 값은 아예 쓰지 않고(undefined = 변경 없음), 최저가로 다시 맞춘다.
    const updated = await tx.similarProduct.update({
      where: { id },
      data: hasLinks ? { ...data, representativePrice: undefined } : data,
    });
    if (hasLinks) await syncRepresentativePrice(id, tx);

    return { result: updated, previousStyleId: previous?.styleId };
  });

  // 캐시 무효화는 커밋 이후에 한다 (롤백된 변경으로 캐시를 지우거나, 커밋 전 값이 다시 캐시되지 않게)
  await invalidateProduct(id, result.styleId);
  // 다른 스타일로 옮겼다면 이전 스타일의 상품 목록에서도 빠져야 한다
  if (previousStyleId && previousStyleId !== result.styleId) {
    await invalidateProduct(id, previousStyleId);
  }
  return result;
};

export const deleteProduct = async (id: string) => {
  const product = await prisma.similarProduct.findUnique({
    where: { id },
    select: { styleId: true },
  });
  await prisma.similarProduct.delete({ where: { id } });
  if (product) await invalidateProduct(id, product.styleId);
  return product;
};

// ── Purchase Links ──

export const getAdminLinks = async (page = 1) => {
  const [rows, total] = await Promise.all([
    prisma.purchaseLink.findMany({
      orderBy: [{ lastCheckedAt: "desc" }, { id: "asc" }],
      include: {
        product: { select: { productName: true, brandName: true } },
      },
      ...pageArgs(page),
    }),
    prisma.purchaseLink.count(),
  ]);
  return { rows, total };
};

/**
 * 구매처 쓰기와 대표가격 갱신을 한 트랜잭션으로 묶는다.
 * 대표가격 갱신이 실패하면 구매처 쓰기도 롤백되어, 재시도해도 구매처가 중복되거나
 * 가격이 어긋난 채 남지 않는다. 캐시 무효화는 커밋 이후에 한다.
 */
const writeLinkAndSyncPrice = async <T extends { productId: string }>(
  write: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> => {
  const { link, styleId } = await prisma.$transaction(async (tx) => {
    const written = await write(tx);
    return {
      link: written,
      styleId: await syncRepresentativePrice(written.productId, tx),
    };
  });
  await invalidateProduct(link.productId, styleId);
  return link;
};

/** 생성 시 lastCheckedAt은 스키마 기본값(now())으로 채워지므로 따로 넣지 않는다 */
export const createLink = (data: Prisma.PurchaseLinkUncheckedCreateInput) =>
  writeLinkAndSyncPrice((tx) => tx.purchaseLink.create({ data }));

/**
 * 관리자가 구매처를 저장하면 그 시점에 가격을 직접 확인한 것으로 보고 lastCheckedAt을 갱신한다.
 * 크롤링되지 않는 플랫폼(무신사·29CM 등)은 이 경로가 유일한 가격 확인 수단이라,
 * 갱신하지 않으면 스테일 경고(PRICE_DATA_STALE)를 해제할 방법이 없다.
 */
export const updateLink = (
  id: string,
  data: Prisma.PurchaseLinkUncheckedUpdateInput,
) =>
  writeLinkAndSyncPrice((tx) =>
    tx.purchaseLink.update({ where: { id }, data: { ...data, lastCheckedAt: new Date() } }),
  );

export const deleteLink = (id: string) =>
  writeLinkAndSyncPrice((tx) =>
    tx.purchaseLink.delete({ where: { id }, select: { productId: true } }),
  );
