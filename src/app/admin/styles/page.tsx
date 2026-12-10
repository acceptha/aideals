import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Pagination } from "@/components/Pagination.client";
import { requireAdminPage } from "@/lib/admin/requireAdminPage";
import { ADMIN_PAGE_SIZE, getAdminCategories, getAdminStyles } from "@/lib/data/admin";
import { buildPageHref, getTotalPages, parsePageParam } from "@/utils/pagination";
import { firstParam, type PageSearchParams } from "@/utils/searchParams";
import { StyleManager } from "./StyleManager.client";

interface AdminStylesPageProps {
  searchParams: Promise<PageSearchParams>;
}

export default async function AdminStylesPage({ searchParams }: AdminStylesPageProps) {
  await requireAdminPage();
  const params = await searchParams;
  const page = parsePageParam(firstParam(params.page));
  const [styles, categories] = await Promise.all([
    getAdminStyles(page),
    getAdminCategories(),
  ]);

  // 마지막 페이지를 넘어선 요청은 마지막 페이지로 보낸다 (totalPages는 최소 1이라 반복되지 않는다)
  const totalPages = getTotalPages(styles.total, ADMIN_PAGE_SIZE);
  if (page > totalPages) {
    redirect(buildPageHref("/admin/styles", params, totalPages));
  }

  const categoryOptions = categories.map((c) => ({ id: c.id, name: c.name }));
  return (
    <div className="flex flex-col gap-6">
      <StyleManager initialData={styles.rows} categories={categoryOptions} />
      <Suspense>
        <Pagination currentPage={page} totalPages={totalPages} />
      </Suspense>
    </div>
  );
}
