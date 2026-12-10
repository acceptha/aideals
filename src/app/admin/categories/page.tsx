import { requireAdminPage } from "@/lib/admin/requireAdminPage";
import { getAdminCategories } from "@/lib/data/admin";
import { CategoryManager } from "./CategoryManager.client";

export default async function AdminCategoriesPage() {
  await requireAdminPage();
  const categories = await getAdminCategories();
  return <CategoryManager initialData={categories} />;
}
