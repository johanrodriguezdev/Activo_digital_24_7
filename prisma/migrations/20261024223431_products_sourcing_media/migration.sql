-- CreateEnum
CREATE TYPE "ProductSourcing" AS ENUM ('OWN', 'DROPSHIPPING', 'MADE_TO_ORDER', 'DIGITAL');

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "adCostPerSale" DECIMAL(14,2),
ADD COLUMN     "leadTimeMaxDays" INTEGER,
ADD COLUMN     "leadTimeMinDays" INTEGER,
ADD COLUMN     "lowStockThreshold" INTEGER,
ADD COLUMN     "paymentFeePct" DECIMAL(5,2),
ADD COLUMN     "shipsFromCountry" VARCHAR(2),
ADD COLUMN     "sourcing" "ProductSourcing",
ADD COLUMN     "supplierCostCheckedAt" TIMESTAMP(3),
ADD COLUMN     "supplierSku" TEXT;

-- AlterTable
ALTER TABLE "ProductAsset" ADD COLUMN     "altText" TEXT,
ADD COLUMN     "externalUrl" TEXT,
ADD COLUMN     "position" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Supplier" ADD COLUMN     "country" VARCHAR(2),
ADD COLUMN     "defaultLeadTimeMaxDays" INTEGER,
ADD COLUMN     "defaultLeadTimeMinDays" INTEGER,
ADD COLUMN     "website" TEXT;

-- CreateTable
CREATE TABLE "ProductSupplierLink" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "label" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductSupplierLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductSupplierLink_productId_idx" ON "ProductSupplierLink"("productId");

-- CreateIndex
CREATE INDEX "ProductAsset_productId_position_idx" ON "ProductAsset"("productId", "position");

-- AddForeignKey
ALTER TABLE "ProductSupplierLink" ADD CONSTRAINT "ProductSupplierLink_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
