// src/lib/data/admin.ts — 관리자 데이터 접근 레이어
// 대시보드 통계 + 엔티티별 CRUD (캐시 무효화 포함)

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { invalidateCache } from "@/lib/cache";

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

export const getAdminStyles = () =>
  prisma.celebStyle.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      category: { select: { name: true } },
      _count: { select: { products: true } },
    },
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

export const getAdminProducts = () =>
  prisma.similarProduct.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      style: { select: { celebName: true } },
      _count: { select: { purchaseLinks: true } },
    },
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

export const getAdminLinks = () =>
  prisma.purchaseLink.findMany({
    orderBy: { lastCheckedAt: "desc" },
    include: {
      product: { select: { productName: true, brandName: true } },
    },
  });

export const createLink = async (data: Prisma.PurchaseLinkUncheckedCreateInput) => {
  const result = await prisma.purchaseLink.create({ data });
  await invalidateCache(`product:${data.productId}:links*`);
  return result;
};

export const updateLink = async (
  id: string,
  data: Prisma.PurchaseLinkUncheckedUpdateInput,
) => {
  const result = await prisma.purchaseLink.update({ where: { id }, data });
  await invalidateCache(`product:${result.productId}:links*`);
  return result;
};

export const deleteLink = async (id: string) => {
  const link = await prisma.purchaseLink.findUnique({
    where: { id },
    select: { productId: true },
  });
  await prisma.purchaseLink.delete({ where: { id } });
  if (link) await invalidateCache(`product:${link.productId}:links*`);
  return link;
};
