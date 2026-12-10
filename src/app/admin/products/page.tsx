import { Suspense } from "react";
import { Pagination } from "@/components/Pagination.client";
import { ADMIN_PAGE_SIZE, getAdminProducts, getStyleOptions } from "@/lib/data/admin";
import { getTotalPages, parsePageParam } from "@/utils/pagination";
import { ProductManager } from "./ProductManager.client";

interface AdminProductsPageProps {
  searchParams: Promise<{ page?: string }>;
}

export default async function AdminProductsPage({ searchParams }: AdminProductsPageProps) {
  const page = parsePageParam((await searchParams).page);
  const [products, styleOptions] = await Promise.all([
    getAdminProducts(page),
    getStyleOptions(),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <ProductManager initialData={products.rows} styles={styleOptions} />
      <Suspense>
        <Pagination currentPage={page} totalPages={getTotalPages(products.total, ADMIN_PAGE_SIZE)} />
      </Suspense>
    </div>
  );
}
