"use server";

// src/app/admin/actions.ts — 관리자 Server Actions
// 모든 액션은 runAdminAction으로 감싸 admin 권한 확인·입력 검증·에러 변환을 통일한다.
// 생성/수정은 같은 parse 함수를 써서 검증 규칙이 어긋나지 않게 한다.

import { revalidatePath } from "next/cache";
import {
  runAdminAction,
  requiredText,
  optionalText,
  requiredUrl,
  optionalUrl,
  numberField,
  oneOf,
  text,
  type ActionResult,
} from "@/lib/admin/actionUtils";
import {
  createCategory,
  updateCategory,
  deleteCategory,
  createStyle,
  updateStyle,
  deleteStyle,
  createProduct,
  updateProduct,
  deleteProduct,
  createLink,
  updateLink,
  deleteLink,
} from "@/lib/data/admin";
import { GENDERS, SEASONS } from "@/lib/domain";

// ── Categories ──

const parseCategory = (formData: FormData) => ({
  name: requiredText(formData, "name", "카테고리명"),
  iconUrl: optionalText(formData, "iconUrl"),
  sortOrder: numberField(formData, "sortOrder", "정렬순서", { integer: true, fallback: 0 }),
});

export async function createCategoryAction(formData: FormData): Promise<ActionResult> {
  return runAdminAction("createCategory", async () => {
    await createCategory(parseCategory(formData));
    revalidatePath("/admin/categories");
  });
}

export async function updateCategoryAction(id: string, formData: FormData): Promise<ActionResult> {
  return runAdminAction("updateCategory", async () => {
    await updateCategory(id, parseCategory(formData));
    revalidatePath("/admin/categories");
  });
}

export async function deleteCategoryAction(id: string): Promise<ActionResult> {
  return runAdminAction("deleteCategory", async () => {
    await deleteCategory(id);
    revalidatePath("/admin/categories");
  });
}

// ── Styles ──

const parseStyle = (formData: FormData) => ({
  celebName: requiredText(formData, "celebName", "셀럽명"),
  imageUrl: requiredUrl(formData, "imageUrl", "이미지 URL"),
  categoryId: requiredText(formData, "categoryId", "카테고리"),
  gender: oneOf(formData, "gender", "성별", GENDERS),
  season: oneOf(formData, "season", "시즌", SEASONS),
  colors: text(formData, "colors")
    .split(",")
    .map((color) => color.trim())
    .filter(Boolean),
  sourceUrl: optionalUrl(formData, "sourceUrl", "출처 URL"),
  photographer: optionalText(formData, "photographer"),
  sourceName: optionalText(formData, "sourceName"),
  licenseType: optionalText(formData, "licenseType"),
});

export async function createStyleAction(formData: FormData): Promise<ActionResult> {
  return runAdminAction("createStyle", async () => {
    await createStyle(parseStyle(formData));
    revalidatePath("/admin/styles");
  });
}

export async function updateStyleAction(id: string, formData: FormData): Promise<ActionResult> {
  return runAdminAction("updateStyle", async () => {
    await updateStyle(id, parseStyle(formData));
    revalidatePath("/admin/styles");
  });
}

export async function deleteStyleAction(id: string): Promise<ActionResult> {
  return runAdminAction("deleteStyle", async () => {
    await deleteStyle(id);
    revalidatePath("/admin/styles");
  });
}

// ── Products ──

const parseProduct = (formData: FormData) => ({
  brandName: requiredText(formData, "brandName", "브랜드명"),
  productName: requiredText(formData, "productName", "상품명"),
  productImageUrl: requiredUrl(formData, "productImageUrl", "이미지 URL"),
  representativePrice: numberField(formData, "representativePrice", "대표가격", { integer: true, min: 0 }),
  similarityScore: numberField(formData, "similarityScore", "유사도", { min: 0, max: 1, fallback: 0 }),
});

export async function createProductAction(formData: FormData): Promise<ActionResult> {
  return runAdminAction("createProduct", async () => {
    await createProduct({
      styleId: requiredText(formData, "styleId", "스타일"),
      ...parseProduct(formData),
    });
    revalidatePath("/admin/products");
  });
}

export async function updateProductAction(id: string, formData: FormData): Promise<ActionResult> {
  return runAdminAction("updateProduct", async () => {
    await updateProduct(id, parseProduct(formData));
    revalidatePath("/admin/products");
  });
}

export async function deleteProductAction(id: string): Promise<ActionResult> {
  return runAdminAction("deleteProduct", async () => {
    await deleteProduct(id);
    revalidatePath("/admin/products");
  });
}

// ── Purchase Links ──

const parseLink = (formData: FormData) => ({
  platformName: requiredText(formData, "platformName", "플랫폼명"),
  platformLogoUrl: optionalUrl(formData, "platformLogoUrl", "로고 URL"),
  price: numberField(formData, "price", "가격", { integer: true, min: 1 }),
  productUrl: requiredUrl(formData, "productUrl", "상품 URL"),
  inStock: text(formData, "inStock") !== "false",
});

export async function createLinkAction(formData: FormData): Promise<ActionResult> {
  return runAdminAction("createLink", async () => {
    await createLink({
      productId: requiredText(formData, "productId", "상품"),
      ...parseLink(formData),
    });
    revalidatePath("/admin/purchase-links");
  });
}

export async function updateLinkAction(id: string, formData: FormData): Promise<ActionResult> {
  return runAdminAction("updateLink", async () => {
    await updateLink(id, parseLink(formData));
    revalidatePath("/admin/purchase-links");
  });
}

export async function deleteLinkAction(id: string): Promise<ActionResult> {
  return runAdminAction("deleteLink", async () => {
    await deleteLink(id);
    revalidatePath("/admin/purchase-links");
  });
}
