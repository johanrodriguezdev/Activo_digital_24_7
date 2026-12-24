-- Ofertas complementarias (order bump, upsell y downsell). Migración solo aditiva: tipos y tabla nuevos,
-- índices y claves foráneas desde la tabla nueva, y valores nuevos en SalesPageKind y SectionType.
-- Los valores añadidos con ADD VALUE van al final y no se usan en esta migración (ni en DEFAULT, CHECK,
-- índices ni datos): PostgreSQL no permite usarlos hasta confirmar la transacción.

-- CreateEnum
CREATE TYPE "ComplementaryOfferKind" AS ENUM ('ORDER_BUMP', 'UPSELL', 'DOWNSELL');

-- CreateEnum
CREATE TYPE "ComplementaryOfferStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "ComplementaryOffer" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "offerId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "kind" "ComplementaryOfferKind" NOT NULL,
    "status" "ComplementaryOfferStatus" NOT NULL DEFAULT 'DRAFT',
    "name" TEXT NOT NULL,
    "includes" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "priceProposed" BOOLEAN NOT NULL DEFAULT false,
    "approvedPrice" DECIMAL(14,2),
    "currency" VARCHAR(3) NOT NULL,
    "priceNote" TEXT,
    "checkoutUrl" TEXT,
    "bumpHeadline" TEXT,
    "bumpValueLine" TEXT,
    "imageBrief" TEXT,
    "imagePrompt" TEXT,
    "salesPageId" TEXT,
    "flowId" TEXT,
    "agentRunId" TEXT,
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "createdByType" "ActorType" NOT NULL,
    "createdById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ComplementaryOffer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ComplementaryOffer_salesPageId_key" ON "ComplementaryOffer"("salesPageId");

-- CreateIndex
CREATE INDEX "ComplementaryOffer_organizationId_offerId_idx" ON "ComplementaryOffer"("organizationId", "offerId");

-- CreateIndex
CREATE INDEX "ComplementaryOffer_organizationId_status_idx" ON "ComplementaryOffer"("organizationId", "status");

-- CreateIndex
CREATE INDEX "ComplementaryOffer_organizationId_flowId_idx" ON "ComplementaryOffer"("organizationId", "flowId");

-- AddForeignKey
ALTER TABLE "ComplementaryOffer" ADD CONSTRAINT "ComplementaryOffer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplementaryOffer" ADD CONSTRAINT "ComplementaryOffer_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplementaryOffer" ADD CONSTRAINT "ComplementaryOffer_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplementaryOffer" ADD CONSTRAINT "ComplementaryOffer_salesPageId_fkey" FOREIGN KEY ("salesPageId") REFERENCES "SalesPage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplementaryOffer" ADD CONSTRAINT "ComplementaryOffer_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "SalesPageFlow"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterEnum (valores nuevos, sin uso en esta migración)
ALTER TYPE "SalesPageKind" ADD VALUE 'UPSELL';
ALTER TYPE "SalesPageKind" ADD VALUE 'DOWNSELL';
ALTER TYPE "SectionType" ADD VALUE 'DECLINE';
