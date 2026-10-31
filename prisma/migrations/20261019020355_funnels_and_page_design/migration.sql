-- CreateEnum
CREATE TYPE "SalesPageKind" AS ENUM ('SALES', 'OPTIN', 'THANK_YOU');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "SectionType" ADD VALUE 'STEPS';
ALTER TYPE "SectionType" ADD VALUE 'LEAD_FORM';
ALTER TYPE "SectionType" ADD VALUE 'IMAGE';
ALTER TYPE "SectionType" ADD VALUE 'VIDEO';
ALTER TYPE "SectionType" ADD VALUE 'GUARANTEE';
ALTER TYPE "SectionType" ADD VALUE 'BONUSES';

-- AlterTable
ALTER TABLE "AnalyticsEvent" ADD COLUMN     "funnelId" TEXT;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "privacyPolicyUrl" TEXT;

-- AlterTable
ALTER TABLE "SalesPage" ADD COLUMN     "design" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "funnelId" TEXT,
ADD COLUMN     "funnelStep" INTEGER,
ADD COLUMN     "kind" "SalesPageKind" NOT NULL DEFAULT 'SALES',
ADD COLUMN     "ogImageUrl" TEXT,
ADD COLUMN     "seoDescription" TEXT,
ADD COLUMN     "seoTitle" TEXT;

-- CreateTable
CREATE TABLE "Funnel" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "productId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Funnel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateLimitBucket" (
    "key" TEXT NOT NULL,
    "organizationId" TEXT,
    "count" INTEGER NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "Funnel_organizationId_createdAt_idx" ON "Funnel"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "RateLimitBucket_expiresAt_idx" ON "RateLimitBucket"("expiresAt");

-- CreateIndex
CREATE INDEX "AnalyticsEvent_salesPageId_type_occurredAt_idx" ON "AnalyticsEvent"("salesPageId", "type", "occurredAt");

-- CreateIndex
CREATE INDEX "AnalyticsEvent_funnelId_type_occurredAt_idx" ON "AnalyticsEvent"("funnelId", "type", "occurredAt");

-- CreateIndex
CREATE INDEX "SalesPage_funnelId_funnelStep_idx" ON "SalesPage"("funnelId", "funnelStep");

-- AddForeignKey
ALTER TABLE "SalesPage" ADD CONSTRAINT "SalesPage_funnelId_fkey" FOREIGN KEY ("funnelId") REFERENCES "Funnel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Funnel" ADD CONSTRAINT "Funnel_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Funnel" ADD CONSTRAINT "Funnel_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalyticsEvent" ADD CONSTRAINT "AnalyticsEvent_funnelId_fkey" FOREIGN KEY ("funnelId") REFERENCES "Funnel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RateLimitBucket" ADD CONSTRAINT "RateLimitBucket_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
