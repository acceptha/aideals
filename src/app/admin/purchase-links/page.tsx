import { Suspense } from "react";
import { Pagination } from "@/components/Pagination.client";
import { ADMIN_PAGE_SIZE, getAdminLinks, getProductOptions } from "@/lib/data/admin";
import { getTotalPages, parsePageParam } from "@/utils/pagination";
import { LinkManager } from "./LinkManager.client";

interface AdminPurchaseLinksPageProps {
  searchParams: Promise<{ page?: string }>;
}

export default async function AdminPurchaseLinksPage({ searchParams }: AdminPurchaseLinksPageProps) {
  const page = parsePageParam((await searchParams).page);
  const [links, productOptions] = await Promise.all([
    getAdminLinks(page),
    getProductOptions(),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <LinkManager initialData={links.rows} products={productOptions} />
      <Suspense>
        <Pagination currentPage={page} totalPages={getTotalPages(links.total, ADMIN_PAGE_SIZE)} />
      </Suspense>
    </div>
  );
}
