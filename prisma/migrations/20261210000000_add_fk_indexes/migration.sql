-- CreateIndex
CREATE INDEX "accounts_user_id_idx" ON "accounts"("user_id");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX "celeb_styles_category_id_created_at_idx" ON "celeb_styles"("category_id", "created_at");

-- CreateIndex
CREATE INDEX "similar_products_style_id_idx" ON "similar_products"("style_id");

-- CreateIndex
CREATE INDEX "purchase_links_product_id_idx" ON "purchase_links"("product_id");
