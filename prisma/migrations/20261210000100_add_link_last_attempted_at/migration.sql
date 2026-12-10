-- AlterTable
ALTER TABLE "purchase_links" ADD COLUMN     "last_attempted_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "purchase_links_last_attempted_at_idx" ON "purchase_links"("last_attempted_at");

