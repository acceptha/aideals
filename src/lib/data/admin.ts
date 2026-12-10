// src/lib/data/admin.ts — 관리자 데이터 접근 레이어
// 대시보드 통계 + 엔티티별 CRUD (캐시 무효화 포함)

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { invalidateCache } from "@/lib/cache";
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
  await invalidateCache("categories:*");
  return result;
};

export const updateCategory = async (
  id: string,
  data: Prisma.CategoryUncheckedUpdateInput,
) => {
  const result = await prisma.category.update({ where: { id }, data });
  await invalidateCache("categories:*");
  await invalidateCache(`category:${id}`);
  return result;
};

export const deleteCategory = async (id: string) => {
  await prisma.category.delete({ where: { id } });
  await invalidateCache("categories:*");
  await invalidateCache(`category:${id}`);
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
  await invalidateCache("styles:*");
  return result;
};

export const updateStyle = async (
  id: string,
  data: Prisma.CelebStyleUncheckedUpdateInput,
) => {
  const result = await prisma.celebStyle.update({ where: { id }, data });
  await invalidateCache("styles:*");
  await invalidateCache(`style:${id}*`);
  return result;
};

export const deleteStyle = async (id: string) => {
  await prisma.celebStyle.delete({ where: { id } });
  await invalidateCache("styles:*");
  await invalidateCache(`style:${id}*`);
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
  await invalidateCache(`style:${data.styleId}:products*`);
  await invalidateCache("styles:*");
  return result;
};

export const updateProduct = async (
  id: string,
  data: Prisma.SimilarProductUncheckedUpdateInput,
) => {
  const result = await prisma.similarProduct.update({ where: { id }, data });
  // 구매처가 있는 상품의 대표가격은 구매처 최저가가 기준이다 (폼에 입력한 값으로 덮어쓰지 않는다)
  const linkCount = await prisma.purchaseLink.count({ where: { productId: id } });
  if (linkCount > 0) await syncRepresentativePrice(id);
  await invalidateCache(`product:${id}*`);
  await invalidateCache(`style:${result.styleId}:products*`);
  return result;
};

export const deleteProduct = async (id: string) => {
  const product = await prisma.similarProduct.findUnique({
    where: { id },
    select: { styleId: true },
  });
  await prisma.similarProduct.delete({ where: { id } });
  await invalidateCache(`product:${id}*`);
  if (product) await invalidateCache(`style:${product.styleId}:products*`);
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

/** 구매처가 바뀐 상품의 대표가격을 다시 계산하고 관련 캐시를 무효화한다 */
const refreshProductPricing = async (productId: string): Promise<void> => {
  const styleId = await syncRepresentativePrice(productId);
  await invalidateCache(`product:${productId}*`);
  await invalidateCache(`style:${styleId}:products*`);
};

export const createLink = async (data: Prisma.PurchaseLinkUncheckedCreateInput) => {
  const result = await prisma.purchaseLink.create({ data });
  await refreshProductPricing(result.productId);
  return result;
};

export const updateLink = async (
  id: string,
  data: Prisma.PurchaseLinkUncheckedUpdateInput,
) => {
  const result = await prisma.purchaseLink.update({ where: { id }, data });
  await refreshProductPricing(result.productId);
  return result;
};

export const deleteLink = async (id: string) => {
  const link = await prisma.purchaseLink.delete({
    where: { id },
    select: { productId: true },
  });
  await refreshProductPricing(link.productId);
  return link;
};
