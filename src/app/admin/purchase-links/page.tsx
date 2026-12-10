import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Pagination } from "@/components/Pagination.client";
import { requireAdminPage } from "@/lib/admin/requireAdminPage";
import { ADMIN_PAGE_SIZE, getAdminLinks, getProductOptions } from "@/lib/data/admin";
import { buildPageHref, getTotalPages, parsePageParam } from "@/utils/pagination";
import { firstParam, type PageSearchParams } from "@/utils/searchParams";
import { LinkManager } from "./LinkManager.client";

interface AdminPurchaseLinksPageProps {
  searchParams: Promise<PageSearchParams>;
}

export default async function AdminPurchaseLinksPage({ searchParams }: AdminPurchaseLinksPageProps) {
  await requireAdminPage();
  const params = await searchParams;
  const page = parsePageParam(firstParam(params.page));
  const [links, productOptions] = await Promise.all([
    getAdminLinks(page),
    getProductOptions(),
  ]);

  // 마지막 페이지를 넘어선 요청은 마지막 페이지로 보낸다 (totalPages는 최소 1이라 반복되지 않는다)
  const totalPages = getTotalPages(links.total, ADMIN_PAGE_SIZE);
  if (page > totalPages) {
    redirect(buildPageHref("/admin/purchase-links", params, totalPages));
  }

  return (
    <div className="flex flex-col gap-6">
      <LinkManager initialData={links.rows} products={productOptions} />
      <Suspense>
        <Pagination currentPage={page} totalPages={totalPages} />
      </Suspense>
    </div>
  );
}
