-- Reversión de 20261024223431_products_sourcing_media (solo referencia: Prisma no ejecuta este archivo).
-- Ejecutarla BORRA los datos introducidos después en estas columnas y tablas: requiere autorización.
-- Los archivos de imágenes subidas en FILE_STORAGE_DIR no se borran con este SQL.
DROP TABLE IF EXISTS "ProductSupplierLink";
DROP INDEX IF EXISTS "ProductAsset_productId_position_idx";
ALTER TABLE "ProductAsset" DROP COLUMN "position", DROP COLUMN "altText", DROP COLUMN "externalUrl";
ALTER TABLE "Supplier" DROP COLUMN "defaultLeadTimeMaxDays", DROP COLUMN "defaultLeadTimeMinDays", DROP COLUMN "country", DROP COLUMN "website";
ALTER TABLE "Product" DROP COLUMN "lowStockThreshold", DROP COLUMN "adCostPerSale", DROP COLUMN "paymentFeePct",
  DROP COLUMN "supplierCostCheckedAt", DROP COLUMN "shipsFromCountry", DROP COLUMN "leadTimeMaxDays",
  DROP COLUMN "leadTimeMinDays", DROP COLUMN "supplierSku", DROP COLUMN "sourcing";
DROP TYPE IF EXISTS "ProductSourcing";
