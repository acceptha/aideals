import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Pagination } from "@/components/Pagination.client";
import { requireAdminPage } from "@/lib/admin/requireAdminPage";
import { ADMIN_PAGE_SIZE, getAdminProducts, getStyleOptions } from "@/lib/data/admin";
import { buildPageHref, getTotalPages, parsePageParam } from "@/utils/pagination";
import { firstParam, type PageSearchParams } from "@/utils/searchParams";
import { ProductManager } from "./ProductManager.client";

interface AdminProductsPageProps {
  searchParams: Promise<PageSearchParams>;
}

export default async function AdminProductsPage({ searchParams }: AdminProductsPageProps) {
  await requireAdminPage();
  const params = await searchParams;
  const page = parsePageParam(firstParam(params.page));
  const [products, styleOptions] = await Promise.all([
    getAdminProducts(page),
    getStyleOptions(),
  ]);

  // 마지막 페이지를 넘어선 요청은 마지막 페이지로 보낸다 (totalPages는 최소 1이라 반복되지 않는다)
  const totalPages = getTotalPages(products.total, ADMIN_PAGE_SIZE);
  if (page > totalPages) {
    redirect(buildPageHref("/admin/products", params, totalPages));
  }

  return (
    <div className="flex flex-col gap-6">
      <ProductManager initialData={products.rows} styles={styleOptions} />
      <Suspense>
        <Pagination currentPage={page} totalPages={totalPages} />
      </Suspense>
    </div>
  );
}
